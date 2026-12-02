"""Canon EDSDK adapter (Windows x64) qua ctypes.

Phát triển tiếp từ wrapper `cinebot/canon_edsdk.py` (dự án Glambot của Fotobooth.vn), bổ sung CHỤP ẢNH TĨNH
và nhận file gốc về máy tính. Hằng số đã đối chiếu với EDSDKTypes.h / EDSDK.h bản 13.21.10:
  kEdsCameraCommand_PressShutterButton = 0x4, ShutterButton_Completely = 0x3, _OFF = 0x0
  kEdsPropID_SaveTo = 0x0B, kEdsSaveTo_Host = 2
  kEdsObjectEvent_DirItemRequestTransfer = 0x208, kEdsStateEvent_Shutdown = 0x301
  EdsCapacity {Int32 numberOfFreeClusters; Int32 bytesPerSector; Bool reset}
EDSDK trên Windows yêu cầu mọi lệnh chạy trên CÙNG MỘT luồng có COM (STA) → tất cả dồn vào luồng `_worker`.
Trạng thái: Implemented — Pending Hardware Verification (R50 / R100 / R6 Mark II).
"""
from __future__ import annotations

import ctypes as C
import os
import queue
import sys
import threading
import time

from .base import CameraAdapter, CameraStatus, Capabilities, CaptureResult
from ..errors import CameraError

PROP_PRODUCT_NAME, PROP_BATTERY, PROP_SAVE_TO = 0x02, 0x08, 0x0B
PROP_AEMODE, PROP_ISO, PROP_AV, PROP_TV, PROP_EXPCOMP, PROP_AVAIL_SHOTS = 0x400, 0x402, 0x405, 0x406, 0x407, 0x40A
PROP_WB = 0x106
PROP_EVF_OUTPUT = 0x500
EVF_OUT_TFT, EVF_OUT_PC = 1, 2
CMD_PRESS_SHUTTER = 0x4
SHUTTER_OFF, SHUTTER_COMPLETELY, SHUTTER_COMPLETELY_NON_AF = 0x0, 0x3, 0x10003
SAVE_TO_HOST = 2
EV_OBJ_ALL, EV_DIR_ITEM_REQUEST_TRANSFER = 0x200, 0x208
EV_STATE_ALL, EV_STATE_SHUTDOWN = 0x300, 0x301
ERR_NOT_READY, ERR_BUSY, ERR_DISCONNECTED, ERR_AF_FAIL = 0xA102, 0x81, 0xC1, 0x8D01

ERR_NAMES = {0x2: "lỗi nội bộ", 0x7: "không hỗ trợ", 0x60: "sai tham số", 0x81: "máy bận",
             0xC0: "cổng USB đang bị phần mềm khác dùng (tắt EOS Utility)", 0xC1: "mất kết nối USB",
             0x2003: "chưa mở phiên", 0xA102: "live view chưa sẵn sàng", 0x8D01: "lấy nét thất bại",
             0x8D07: "thẻ nhớ lỗi hoặc không có thẻ", 0x8D08: "thẻ nhớ bị khoá"}

AV = {1.2: 0x0C, 1.4: 0x10, 1.6: 0x13, 1.8: 0x14, 2.0: 0x18, 2.2: 0x1B, 2.5: 0x1C, 2.8: 0x20, 3.2: 0x23,
      3.5: 0x24, 4.0: 0x28, 4.5: 0x2B, 5.0: 0x2D, 5.6: 0x30, 6.3: 0x33, 7.1: 0x35, 8.0: 0x38, 9.0: 0x3B,
      10: 0x3D, 11: 0x40, 13: 0x43, 14: 0x45, 16: 0x48, 18: 0x4B, 20: 0x4D, 22: 0x50}
ISO = {100: 0x48, 125: 0x4B, 160: 0x4D, 200: 0x50, 250: 0x53, 320: 0x55, 400: 0x58, 500: 0x5B, 640: 0x5D,
       800: 0x60, 1000: 0x63, 1250: 0x65, 1600: 0x68, 2000: 0x6B, 2500: 0x6D, 3200: 0x70, 4000: 0x73,
       5000: 0x75, 6400: 0x78, 8000: 0x7B, 10000: 0x7D, 12800: 0x80}
TV = {30: 0x60, 40: 0x63, 50: 0x65, 60: 0x68, 80: 0x6B, 100: 0x6D, 125: 0x70, 160: 0x73, 200: 0x75,
      250: 0x78, 320: 0x7B, 400: 0x7D, 500: 0x80, 640: 0x83, 800: 0x85, 1000: 0x88, 1250: 0x8B, 1600: 0x8D,
      2000: 0x90, 4000: 0x98, 8000: 0xA0}


def _err(code: int) -> str:
    return f"0x{code:X}" + (f" ({ERR_NAMES[code]})" if code in ERR_NAMES else "")


def _decode(table, code):
    for k, v in table.items():
        if v == code:
            return k
    return None


def dll_arch(path: str):
    try:
        with open(path, "rb") as f:
            head = f.read(4096)
        pe = int.from_bytes(head[0x3C:0x40], "little")
        if head[pe:pe + 4] != b"PE\0\0":
            return None
        return {0x8664: "x64", 0x14C: "x86"}.get(int.from_bytes(head[pe + 4:pe + 6], "little"))
    except OSError:
        return None


class EdsDeviceInfo(C.Structure):
    _fields_ = [("szPortName", C.c_char * 256), ("szDeviceDescription", C.c_char * 256),
                ("deviceSubType", C.c_uint32), ("reserved", C.c_uint32)]


class EdsDirectoryItemInfo(C.Structure):
    _fields_ = [("size", C.c_uint64), ("isFolder", C.c_int32), ("groupID", C.c_uint32), ("option", C.c_uint32),
                ("szFileName", C.c_char * 256), ("format", C.c_uint32), ("dateTime", C.c_uint32)]


class EdsCapacity(C.Structure):
    _fields_ = [("numberOfFreeClusters", C.c_int32), ("bytesPerSector", C.c_int32), ("reset", C.c_int32)]


class EdsPropertyDesc(C.Structure):
    _fields_ = [("form", C.c_int32), ("access", C.c_int32), ("numElements", C.c_int32),
                ("propDesc", C.c_int32 * 128)]


_FN = C.WINFUNCTYPE if sys.platform == "win32" else C.CFUNCTYPE
OBJ_CB = _FN(C.c_uint32, C.c_uint32, C.c_void_p, C.c_void_p)
STATE_CB = _FN(C.c_uint32, C.c_uint32, C.c_uint32, C.c_void_p)


class CanonCamera(CameraAdapter):
    driver = "canon"

    def __init__(self, sdk_dir: str, model_hint: str = ""):
        if sys.platform != "win32":
            raise CameraError("CANON_PLATFORM", "Canon EDSDK chỉ chạy trên Windows x64",
                              "Chạy bridge trên máy Windows nối máy ảnh, hoặc dùng chế độ mô phỏng")
        dll = os.path.join(sdk_dir, "EDSDK.dll")
        if not os.path.isfile(dll):
            raise CameraError("CANON_SDK_MISSING", f"Không thấy {dll}",
                              "Chép EDSDK.dll và EdsImage.dll từ EDSDK_64/Dll vào thư mục SDK đã cấu hình")
        if dll_arch(dll) == "x86":
            raise CameraError("CANON_SDK_ARCH", "EDSDK.dll là bản 32-bit", "Dùng bản trong Windows/EDSDK_64/Dll")
        self.sdk_dir, self.model_hint = sdk_dir, model_hint
        self.model, self.error = "", ""
        self.cam = C.c_void_p()
        self.connected = threading.Event()
        self._q: queue.Queue = queue.Queue()
        self._lv_on = False
        self._pending: list = []
        self._capture_box: dict | None = None     # nơi nhận file gốc cho lần chụp đang chờ
        self._capture_lock = threading.Lock()
        self._obj_cb = OBJ_CB(self._on_object)
        self._state_cb = STATE_CB(self._on_state)
        self._ready = threading.Event()
        self._boot_err = None
        self._t = threading.Thread(target=self._worker, args=(dll,), daemon=True, name="edsdk")
        self._t.start()
        self._ready.wait(10)
        if self._boot_err:
            raise CameraError("CANON_SDK_INIT", self._boot_err)

    # ---------- luồng SDK ----------
    def _worker(self, dll):
        try:
            C.windll.ole32.CoInitializeEx(None, 0x2)
            os.add_dll_directory(self.sdk_dir)
            d = self.d = C.WinDLL(dll)
            P, U32 = C.c_void_p, C.c_uint32
            for name, args in {
                "EdsInitializeSDK": [], "EdsTerminateSDK": [], "EdsGetEvent": [],
                "EdsGetCameraList": [C.POINTER(P)], "EdsGetChildCount": [P, C.POINTER(U32)],
                "EdsGetChildAtIndex": [P, C.c_int32, C.POINTER(P)],
                "EdsGetDeviceInfo": [P, C.POINTER(EdsDeviceInfo)],
                "EdsOpenSession": [P], "EdsCloseSession": [P], "EdsRelease": [P],
                "EdsSetPropertyData": [P, U32, C.c_int32, C.c_int32, P],
                "EdsGetPropertyData": [P, U32, C.c_int32, C.c_int32, P],
                "EdsGetPropertyDesc": [P, U32, C.POINTER(EdsPropertyDesc)],
                "EdsSendCommand": [P, U32, C.c_int32],
                "EdsSetCapacity": [P, EdsCapacity],
                "EdsCreateMemoryStream": [C.c_uint64, C.POINTER(P)], "EdsCreateEvfImageRef": [P, C.POINTER(P)],
                "EdsDownloadEvfImage": [P, P], "EdsGetPointer": [P, C.POINTER(P)],
                "EdsGetLength": [P, C.POINTER(C.c_uint64)],
                "EdsSetObjectEventHandler": [P, U32, OBJ_CB, P],
                "EdsSetCameraStateEventHandler": [P, U32, STATE_CB, P],
                "EdsGetDirectoryItemInfo": [P, C.POINTER(EdsDirectoryItemInfo)],
                "EdsDownload": [P, C.c_uint64, P], "EdsDownloadComplete": [P],
            }.items():
                f = getattr(d, name)
                f.argtypes, f.restype = args, U32
            err = d.EdsInitializeSDK()
            if err:
                time.sleep(1.0)
                err = d.EdsInitializeSDK()
            if err:
                raise RuntimeError(f"EdsInitializeSDK lỗi {_err(err)}")
        except Exception as e:  # noqa: BLE001
            self._boot_err = f"Nạp Canon EDSDK thất bại: {e}"
            self._ready.set()
            return
        self._ready.set()
        t_ev = 0.0
        while True:
            # EdsGetEvent phải gọi đều đặn, nếu không máy ngừng gửi live view và sự kiện chuyển file
            if time.time() - t_ev > 0.03:
                self.d.EdsGetEvent()
                t_ev = time.time()
                self._do_downloads()
            try:
                fn, args, box, done = self._q.get(timeout=0.03)
            except queue.Empty:
                continue
            if fn is None:
                break
            try:
                box.append(fn(*args))
            except Exception as e:  # noqa: BLE001
                box.append(e)
            done.set()
        self.d.EdsTerminateSDK()

    def _call(self, fn, *args, timeout=15):
        box, done = [], threading.Event()
        self._q.put((fn, args, box, done))
        if not done.wait(timeout):
            raise CameraError("CANON_TIMEOUT", "Máy ảnh Canon không phản hồi", "Tắt/bật lại máy ảnh, kiểm tra cáp USB")
        if isinstance(box[0], Exception):
            raise box[0]
        return box[0]

    def _set_u32(self, prop, val):
        v = C.c_uint32(val)
        return self.d.EdsSetPropertyData(self.cam, prop, 0, 4, C.byref(v))

    def _get_u32(self, prop):
        v = C.c_uint32(0)
        return None if self.d.EdsGetPropertyData(self.cam, prop, 0, 4, C.byref(v)) else v.value

    def _desc(self, prop):
        d = EdsPropertyDesc()
        if self.d.EdsGetPropertyDesc(self.cam, prop, C.byref(d)):
            return []
        return [d.propDesc[i] & 0xFFFFFFFF for i in range(min(d.numElements, 128))]

    def _connect(self):
        d, lst, n = self.d, C.c_void_p(), C.c_uint32(0)
        d.EdsGetCameraList(C.byref(lst))
        d.EdsGetChildCount(lst, C.byref(n))
        cams = []
        for i in range(n.value):
            c, info = C.c_void_p(), EdsDeviceInfo()
            d.EdsGetChildAtIndex(lst, i, C.byref(c))
            d.EdsGetDeviceInfo(c, C.byref(info))
            cams.append((c, info.szDeviceDescription.decode(errors="replace")))
        d.EdsRelease(lst)
        if not cams:
            raise CameraError("CAMERA_NOT_FOUND", "Không tìm thấy máy ảnh Canon",
                              "Cắm USB, bật máy, tắt Wi-Fi trên máy ảnh và đóng EOS Utility rồi thử lại")
        want = self.model_hint.lower()
        pick = next((x for x in cams if want and want in x[1].lower()), cams[0])
        for c, _ in cams:
            if c is not pick[0]:
                d.EdsRelease(c)
        self.cam, self.model = pick[0], pick[1]
        err = d.EdsOpenSession(self.cam)
        if err:
            raise CameraError("CAMERA_OPEN_FAILED", f"Mở kết nối {self.model} thất bại {_err(err)}",
                              "Đóng phần mềm khác đang dùng máy ảnh (EOS Utility) rồi thử lại")
        d.EdsSetObjectEventHandler(self.cam, EV_OBJ_ALL, self._obj_cb, None)
        d.EdsSetCameraStateEventHandler(self.cam, EV_STATE_ALL, self._state_cb, None)
        # ảnh chụp chuyển thẳng về máy tính (không phụ thuộc thẻ nhớ)
        self._set_u32(PROP_SAVE_TO, SAVE_TO_HOST)
        d.EdsSetCapacity(self.cam, EdsCapacity(0x7FFFFFFF, 0x1000, 1))
        err = self._set_u32(PROP_EVF_OUTPUT, EVF_OUT_TFT | EVF_OUT_PC)
        if err:
            err = self._set_u32(PROP_EVF_OUTPUT, EVF_OUT_PC)
        self._lv_on = not err
        self.error = ""
        self.connected.set()
        return self.model

    def _on_state(self, event, param, ctx):
        if event == EV_STATE_SHUTDOWN:
            self.connected.clear()
            self.error = "Máy ảnh đã mất kết nối"
        return 0

    def _on_object(self, event, ref, ctx):
        try:
            if ref and event == EV_DIR_ITEM_REQUEST_TRANSFER:
                self._pending.append(ref)
            elif ref:
                self.d.EdsRelease(ref)
        except Exception:  # noqa: BLE001
            pass
        return 0

    def _do_downloads(self):
        while self._pending:
            ref = self._pending.pop(0)
            box = self._capture_box
            try:
                info = EdsDirectoryItemInfo()
                if self.d.EdsGetDirectoryItemInfo(ref, C.byref(info)) or info.isFolder:
                    continue
                st = C.c_void_p()
                err = self.d.EdsCreateMemoryStream(info.size, C.byref(st))
                data = b""
                if not err:
                    try:
                        err = self.d.EdsDownload(ref, info.size, st)
                        if not err:
                            err = self.d.EdsDownloadComplete(ref)
                        if not err:
                            p, n = C.c_void_p(), C.c_uint64(0)
                            self.d.EdsGetPointer(st, C.byref(p))
                            self.d.EdsGetLength(st, C.byref(n))
                            data = C.string_at(p, n.value) if p.value and n.value else b""
                    finally:
                        self.d.EdsRelease(st)
                name = info.szFileName.decode(errors="replace")
                if box is not None:
                    if err or not data:
                        box["error"] = f"Nhận file ảnh từ máy lỗi {_err(err) if err else '(rỗng)'}"
                    else:
                        box.setdefault("files", []).append((name, data))
                    box["event"].set()
            finally:
                self.d.EdsRelease(ref)

    def _press(self, non_af: bool):
        err = self.d.EdsSendCommand(self.cam, CMD_PRESS_SHUTTER,
                                    SHUTTER_COMPLETELY_NON_AF if non_af else SHUTTER_COMPLETELY)
        self.d.EdsSendCommand(self.cam, CMD_PRESS_SHUTTER, SHUTTER_OFF)
        return err

    def _close(self):
        if self.cam:
            self._set_u32(PROP_EVF_OUTPUT, 0)
            self.d.EdsCloseSession(self.cam)
            self.d.EdsRelease(self.cam)
            self.cam = C.c_void_p()
        self.connected.clear()

    def _liveview(self):
        if not self._lv_on:
            return None
        d, st, ev = self.d, C.c_void_p(), C.c_void_p()
        if d.EdsCreateMemoryStream(0, C.byref(st)):
            return None
        try:
            if d.EdsCreateEvfImageRef(st, C.byref(ev)):
                return None
            err = d.EdsDownloadEvfImage(self.cam, ev)
            d.EdsRelease(ev)
            if err:
                if err == ERR_DISCONNECTED:
                    self.connected.clear()
                    self.error = "Máy ảnh đã mất kết nối"
                return None
            p, n = C.c_void_p(), C.c_uint64(0)
            d.EdsGetPointer(st, C.byref(p))
            d.EdsGetLength(st, C.byref(n))
            return C.string_at(p, n.value) if p.value and n.value else None
        finally:
            d.EdsRelease(st)

    # ---------- API CameraAdapter ----------
    def connect(self) -> str:
        return self._call(self._connect)

    def disconnect(self) -> None:
        try:
            self._call(self._close)
        except CameraError:
            pass

    def shutdown(self) -> None:
        self.disconnect()
        self._q.put((None, (), [], threading.Event()))
        self._t.join(3)

    def status(self) -> CameraStatus:
        battery = shots = None
        if self.connected.is_set():
            try:
                battery = self._call(self._get_u32, PROP_BATTERY, timeout=3)
                shots = self._call(self._get_u32, PROP_AVAIL_SHOTS, timeout=3)
            except CameraError:
                pass
        return CameraStatus(driver=self.driver, connected=self.connected.is_set(), model=self.model,
                            battery=battery if battery is not None and battery <= 100 else None,
                            shots_available=shots, liveview=self._lv_on and self.connected.is_set(),
                            error=self.error)

    def capabilities(self) -> Capabilities:
        if not self.connected.is_set():
            return Capabilities(liveview=False, capture_still=False)
        av, iso, tv = (self._call(self._desc, p) for p in (PROP_AV, PROP_ISO, PROP_TV))
        dec = lambda tb, codes: sorted({k for k in (_decode(tb, c) for c in codes) if k is not None})  # noqa: E731
        return Capabilities(liveview=self._lv_on, capture_still=True, autofocus=True, movie=False,
                            props={"aperture": dec(AV, av), "iso": (["Auto"] if 0 in iso else []) + dec(ISO, iso),
                                   "shutter": [f"1/{t}" for t in dec(TV, tv)]})

    def liveview_jpeg(self) -> bytes | None:
        if not self.connected.is_set():
            return None
        try:
            return self._call(self._liveview, timeout=3)
        except CameraError:
            return None

    def capture(self, timeout: float = 20.0) -> CaptureResult:
        if not self.connected.is_set():
            raise CameraError("CAMERA_DISCONNECTED", "Máy ảnh đã mất kết nối", "Kiểm tra cáp USB và bật lại máy ảnh")
        with self._capture_lock:   # tuyệt đối một lệnh chụp tại một thời điểm
            box = {"event": threading.Event()}
            self._capture_box = box
            try:
                err = self._call(self._press, False)
                if err == ERR_AF_FAIL:
                    raise CameraError("CAMERA_AF_FAILED", "Máy ảnh không lấy nét được",
                                      "Đứng gần hơn, thêm ánh sáng, hoặc chuyển ống kính sang MF", retryable=True)
                if err == ERR_BUSY:
                    raise CameraError("CAMERA_BUSY", "Máy ảnh đang bận", "Chờ 1–2 giây rồi chụp lại", retryable=True)
                if err:
                    raise CameraError("CAMERA_CAPTURE_FAILED", f"Chụp ảnh thất bại {_err(err)}")
                if not box["event"].wait(timeout):
                    # KHÔNG tự chụp lại: có thể máy đã chụp nhưng file chưa về → để người vận hành quyết định
                    raise CameraError("CAMERA_TRANSFER_TIMEOUT", "Chưa nhận được file ảnh từ máy ảnh",
                                      "Kiểm tra máy ảnh rồi bấm chụp lại", status=504)
                # RAW+JPEG: đợi thêm chút để nhận đủ cả hai file
                time.sleep(0.3)
                if box.get("error") and not box.get("files"):
                    raise CameraError("CAMERA_TRANSFER_FAILED", box["error"])
                files = box["files"]
                jpg = next((f for f in files if f[0].lower().endswith((".jpg", ".jpeg"))), None)
                if not jpg:
                    raise CameraError("CAMERA_NO_JPEG", "Máy ảnh chỉ gửi file RAW",
                                      "Đặt chất lượng ảnh trên máy là JPEG hoặc RAW+JPEG")
                return CaptureResult(jpg[1], ".jpg", "image/jpeg", "canon-edsdk", jpg[0])
            finally:
                self._capture_box = None

    def set_property(self, name: str, value) -> None:
        def nearest(tb, v):
            k = min(tb, key=lambda x: abs(x - v))
            return tb[k]
        if name == "aperture":
            code, prop = nearest(AV, float(value)), PROP_AV
        elif name == "iso":
            code, prop = (0 if str(value).lower() == "auto" else nearest(ISO, int(value))), PROP_ISO
        elif name == "shutter":
            code, prop = nearest(TV, float(str(value).split("/")[-1])), PROP_TV
        else:
            return super().set_property(name, value)
        err = self._call(self._set_u32, prop, code)
        if err:
            raise CameraError("CAMERA_PROP_FAILED", f"Không đặt được {name} {_err(err)}",
                              "Kiểm tra vòng chế độ trên máy ảnh (M/Av/Tv) cho phép chỉnh thông số này", status=400)
