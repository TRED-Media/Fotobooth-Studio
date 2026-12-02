// fb_sony_helper: điều khiển máy ảnh Sony qua Camera Remote SDK v2.02, giao tiếp dòng lệnh với bridge.
// Mỗi dòng stdin là một lệnh, mỗi phản hồi là MỘT dòng JSON trên stdout. Không in gì khác ra stdout.
//   list                 -> {"ok":true,"cameras":[{"index":0,"model":"ILCE-7M4"}]}
//   connect <index>      -> {"ok":true,"model":"..."}
//   lv                   -> {"ok":true,"jpeg_b64":"..."}
//   shoot <dir>          -> {"ok":true,"files":["C:\\...\\FB00001.JPG"]}  (AF + chụp + chờ file về máy tính)
//   status               -> {"ok":true,"connected":true,"battery":null}
//   disconnect | quit
// Luồng gọi dựa trên các mẫu SimpleCli/afShooting.cpp và getLiveViewAndOSD.cpp của Sony.
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#if defined(_WIN32)
#include <windows.h>
#endif

#include "CameraRemote_SDK.h"
#include "CrDeviceProperty.h"
#include "IDeviceCallback.h"

namespace SDK = SCRSDK;

#if defined(_WIN32)
static std::string to_utf8(const wchar_t* w) {
    if (!w) return "";
    int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
    std::string s(n > 0 ? n - 1 : 0, '\0');
    if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, s.data(), n, nullptr, nullptr);
    return s;
}
static std::wstring from_utf8(const std::string& s) {
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    std::wstring w(n > 0 ? n - 1 : 0, L'\0');
    if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), n);
    return w;
}
using CrStr = std::wstring;
#else
static std::string to_utf8(const char* s) { return s ? s : ""; }
static std::string from_utf8(const std::string& s) { return s; }
using CrStr = std::string;
#endif

static std::string json_escape(const std::string& s) {
    std::string o;
    for (char c : s) {
        switch (c) {
            case '"': o += "\\\""; break;
            case '\\': o += "\\\\"; break;
            case '\n': o += "\\n"; break;
            case '\r': break;
            default: o += c;
        }
    }
    return o;
}

static std::string b64(const unsigned char* d, size_t n) {
    static const char* t = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string o;
    o.reserve(((n + 2) / 3) * 4);
    for (size_t i = 0; i < n; i += 3) {
        unsigned v = d[i] << 16 | (i + 1 < n ? d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
        o += t[(v >> 18) & 63];
        o += t[(v >> 12) & 63];
        o += i + 1 < n ? t[(v >> 6) & 63] : '=';
        o += i + 2 < n ? t[v & 63] : '=';
    }
    return o;
}

static void reply(const std::string& json) {
    std::cout << json << "\n";
    std::cout.flush();
}
static void fail(const std::string& code, const std::string& msg) {
    reply("{\"ok\":false,\"code\":\"" + code + "\",\"error\":\"" + json_escape(msg) + "\"}");
}

struct State {
    std::mutex m;
    std::condition_variable cv;
    bool connected = false;
    bool conn_event = false;
    CrInt32u conn_error = 0;
    bool focused = false;
    std::vector<std::string> downloaded;
};
static State g;
static SDK::CrDeviceHandle g_handle = 0;
static SDK::ICrEnumCameraObjectInfo* g_enum = nullptr;

static bool get_prop(CrInt32u code, SDK::CrDeviceProperty* out) {
    CrInt32 n = 0;
    SDK::CrDeviceProperty* list = nullptr;
    SDK::CrError err = SDK::GetSelectDeviceProperties(g_handle, 1, &code, &list, &n);
    bool ok = !err && list && n >= 1;
    if (ok) *out = list[0];
    if (list) SDK::ReleaseDeviceProperties(g_handle, list);
    return ok;
}

class Callback : public SDK::IDeviceCallback {
public:
    void OnConnected(SDK::DeviceConnectionVersioin) override {
        std::lock_guard<std::mutex> l(g.m);
        g.connected = true; g.conn_event = true; g.cv.notify_all();
    }
    void OnDisconnected(CrInt32u error) override {
        std::lock_guard<std::mutex> l(g.m);
        g.connected = false; g.conn_event = true; g.conn_error = error; g.cv.notify_all();
    }
    void OnError(CrInt32u error) override {
        std::lock_guard<std::mutex> l(g.m);
        g.conn_event = true; g.conn_error = error; g.cv.notify_all();
    }
    void OnCompleteDownload(CrChar* filename, CrInt32u) override {
        std::lock_guard<std::mutex> l(g.m);
        g.downloaded.push_back(to_utf8(filename)); g.cv.notify_all();
    }
    void OnPropertyChangedCodes(CrInt32u num, CrInt32u* codes) override {
        for (CrInt32u i = 0; i < num; ++i) {
            if (codes[i] != SDK::CrDeviceProperty_FocusIndication) continue;
            SDK::CrDeviceProperty p;
            if (!get_prop(codes[i], &p)) continue;
            auto v = p.GetCurrentValue();
            if (v == SDK::CrFocusIndicator_Focused_AF_S || v == SDK::CrFocusIndicator_Focused_AF_C) {
                std::lock_guard<std::mutex> l(g.m);
                g.focused = true; g.cv.notify_all();
            }
        }
    }
};
static Callback g_cb;

static void cmd_list() {
    if (g_enum) { g_enum->Release(); g_enum = nullptr; }
    SDK::CrError err = SDK::EnumCameraObjects(&g_enum, 3);
    if (err || !g_enum) { reply("{\"ok\":true,\"cameras\":[]}"); return; }
    std::ostringstream o;
    o << "{\"ok\":true,\"cameras\":[";
    for (CrInt32u i = 0; i < g_enum->GetCount(); ++i) {
        auto* info = g_enum->GetCameraObjectInfo(i);
        if (i) o << ",";
        o << "{\"index\":" << i << ",\"model\":\"" << json_escape(to_utf8(info->GetModel())) << "\",\"conn\":\""
          << json_escape(to_utf8(info->GetConnectionTypeName())) << "\"}";
    }
    o << "]}";
    reply(o.str());
}

static void cmd_connect(int idx) {
    if (!g_enum || idx < 0 || (CrInt32u)idx >= g_enum->GetCount()) { fail("NOT_FOUND", "camera index"); return; }
    auto* info = const_cast<SDK::ICrCameraObjectInfo*>(g_enum->GetCameraObjectInfo(idx));
    {
        std::lock_guard<std::mutex> l(g.m);
        g.conn_event = false; g.conn_error = 0;
    }
    SDK::CrError err = SDK::Connect(info, &g_cb, &g_handle, SDK::CrSdkControlMode_Remote, SDK::CrReconnecting_ON);
    if (err) { fail("CONNECT", "Connect error " + std::to_string(err)); return; }
    std::unique_lock<std::mutex> l(g.m);
    g.cv.wait_for(l, std::chrono::seconds(15), [] { return g.conn_event; });
    if (!g.connected) { fail("CONNECT", "connect failed " + std::to_string(g.conn_error)); return; }
    l.unlock();
    // ảnh chụp lưu về máy tính
    SDK::CrDeviceProperty p;
    if (get_prop(SDK::CrDeviceProperty_StillImageStoreDestination, &p)) {
        p.SetCurrentValue(SDK::CrStillImageStoreDestination_HostPCAndMemoryCard);
        SDK::SetDeviceProperty(g_handle, &p);
    }
    reply("{\"ok\":true,\"model\":\"" + json_escape(to_utf8(info->GetModel())) + "\"}");
}

static void cmd_lv() {
    SDK::CrImageInfo info;
    if (SDK::GetLiveViewImageInfo(g_handle, &info)) { fail("LV", "info"); return; }
    CrInt32u size = info.GetBufferSize();
    if (!size) { fail("LV", "size"); return; }
    std::vector<CrInt8u> buf(size);
    SDK::CrImageDataBlock blk;
    blk.SetData(buf.data());
    blk.SetSize(size);
    if (SDK::GetLiveViewImage(g_handle, &blk) || blk.GetImageSize() == 0) { fail("LV", "not ready"); return; }
    reply("{\"ok\":true,\"jpeg_b64\":\"" + b64(blk.GetImageData(), blk.GetImageSize()) + "\"}");
}

static void set_s1(bool lock) {
    SDK::CrDeviceProperty p;
    if (!get_prop(SDK::CrDeviceProperty_S1, &p)) return;
    p.SetCurrentValue(lock ? SDK::CrLockIndicator_Locked : SDK::CrLockIndicator_Unlocked);
    SDK::SetDeviceProperty(g_handle, &p);
}

static void cmd_shoot(const std::string& dir) {
    CrStr wdir = from_utf8(dir);
    SDK::CrError err = SDK::SetSaveInfo(g_handle, const_cast<CrChar*>(wdir.c_str()),
#if defined(_WIN32)
                                        const_cast<CrChar*>(L"FB"),
#else
                                        const_cast<CrChar*>("FB"),
#endif
                                        -1);
    if (err) { fail("SAVEINFO", "SetSaveInfo " + std::to_string(err)); return; }
    {
        std::lock_guard<std::mutex> l(g.m);
        g.focused = false; g.downloaded.clear();
    }
    set_s1(true);
    bool focused;
    {
        std::unique_lock<std::mutex> l(g.m);
        focused = g.cv.wait_for(l, std::chrono::milliseconds(2500), [] { return g.focused; });
    }
    if (!focused) { set_s1(false); fail("AF", "focus timeout"); return; }
    err = SDK::SendCommand(g_handle, SDK::CrCommandId_Release, SDK::CrCommandParam_Down);
    std::this_thread::sleep_for(std::chrono::milliseconds(35));
    SDK::SendCommand(g_handle, SDK::CrCommandId_Release, SDK::CrCommandParam_Up);
    set_s1(false);
    if (err) { fail("RELEASE", "Release " + std::to_string(err)); return; }
    std::unique_lock<std::mutex> l(g.m);
    if (!g.cv.wait_for(l, std::chrono::seconds(20), [] { return !g.downloaded.empty(); })) {
        fail("TRANSFER_TIMEOUT", "no file"); return;
    }
    // RAW+JPEG: chờ thêm file thứ hai trong thời gian ngắn
    g.cv.wait_for(l, std::chrono::milliseconds(1500), [] { return g.downloaded.size() >= 2; });
    std::ostringstream o;
    o << "{\"ok\":true,\"files\":[";
    for (size_t i = 0; i < g.downloaded.size(); ++i) o << (i ? "," : "") << "\"" << json_escape(g.downloaded[i]) << "\"";
    o << "]}";
    reply(o.str());
}

static void cmd_status() {
    std::string bat = "null";
    SDK::CrDeviceProperty p;
    if (g.connected && get_prop(SDK::CrDeviceProperty_BatteryRemain, &p)) {
        long long v = (long long)p.GetCurrentValue();
        if (v >= 0 && v <= 100) bat = std::to_string(v);
    }
    reply(std::string("{\"ok\":true,\"connected\":") + (g.connected ? "true" : "false") + ",\"battery\":" + bat + "}");
}

static void cmd_disconnect() {
    if (g_handle) {
        {
            std::lock_guard<std::mutex> l(g.m);
            g.conn_event = false;
        }
        SDK::Disconnect(g_handle);
        std::unique_lock<std::mutex> l(g.m);
        g.cv.wait_for(l, std::chrono::seconds(3), [] { return g.conn_event; });
        l.unlock();
        SDK::ReleaseDevice(g_handle);
        g_handle = 0;
    }
    reply("{\"ok\":true}");
}

int main() {
    std::ios::sync_with_stdio(false);
    if (!SDK::Init()) { fail("INIT", "SCRSDK::Init failed"); return 1; }
    reply("{\"ok\":true,\"ready\":true,\"sdk_version\":" + std::to_string(SDK::GetSDKVersion()) + "}");
    std::string line;
    while (std::getline(std::cin, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        std::istringstream in(line);
        std::string cmd;
        in >> cmd;
        try {
            if (cmd == "list") cmd_list();
            else if (cmd == "connect") { int i = 0; in >> i; cmd_connect(i); }
            else if (cmd == "lv") cmd_lv();
            else if (cmd == "shoot") { std::string rest; std::getline(in >> std::ws, rest); cmd_shoot(rest); }
            else if (cmd == "status") cmd_status();
            else if (cmd == "disconnect") cmd_disconnect();
            else if (cmd == "quit") { reply("{\"ok\":true}"); break; }
            else fail("UNKNOWN", "unknown command");
        } catch (const std::exception& e) {
            fail("EXCEPTION", e.what());
        }
    }
    if (g_handle) { SDK::Disconnect(g_handle); SDK::ReleaseDevice(g_handle); }
    if (g_enum) g_enum->Release();
    SDK::Release();
    return 0;
}
