import { describe, expect, it } from "vitest";
import { mixedContentProblem, normalizeBridgeInput, wsUrl } from "./bridge";

describe("normalizeBridgeInput", () => {
  it("thêm scheme theo trang và cổng mặc định", () => {
    expect(normalizeBridgeInput("192.168.1.20", "http:")).toEqual({ ok: true, origin: "http://192.168.1.20:8080" });
    expect(normalizeBridgeInput("192.168.1.20", "https:")).toEqual({ ok: true, origin: "https://192.168.1.20:8443" });
    expect(normalizeBridgeInput("booth.local:9000", "http:")).toEqual({ ok: true, origin: "http://booth.local:9000" });
    expect(normalizeBridgeInput("https://10.0.0.5:8443/abc?x=1", "http:")).toEqual({ ok: true, origin: "https://10.0.0.5:8443" });
  });
  it("chấp nhận wss:// và bỏ khoảng trắng", () => {
    expect(normalizeBridgeInput("  wss://10.0.0.5:8443 ", "http:")).toEqual({ ok: true, origin: "https://10.0.0.5:8443" });
  });
  it("từ chối đầu vào xấu", () => {
    expect(normalizeBridgeInput("", "http:").ok).toBe(false);
    expect(normalizeBridgeInput("http://u:p@host", "http:").ok).toBe(false);
    expect(normalizeBridgeInput("http://", "http:").ok).toBe(false);
  });
});

describe("mixedContentProblem", () => {
  it("HTTPS → HTTP LAN bị chặn, localhost và HTTPS thì không", () => {
    expect(mixedContentProblem("http://192.168.1.20:8080", "https:")).toBe(true);
    expect(mixedContentProblem("http://localhost:8080", "https:")).toBe(false);
    expect(mixedContentProblem("http://127.0.0.1:8080", "https:")).toBe(false);
    expect(mixedContentProblem("https://192.168.1.20:8443", "https:")).toBe(false);
    expect(mixedContentProblem("http://192.168.1.20:8080", "http:")).toBe(false);
    expect(mixedContentProblem("", "https:")).toBe(false);
  });
});

describe("wsUrl", () => {
  const loc = { protocol: "https:", host: "fb.example" } as Location;
  it("dùng ws/wss theo origin", () => {
    expect(wsUrl("/api/v1/ws", "a b", "http://10.0.0.5:8080", loc)).toBe("ws://10.0.0.5:8080/api/v1/ws?t=a%20b");
    expect(wsUrl("/api/v1/ws", null, "https://10.0.0.5:8443", loc)).toBe("wss://10.0.0.5:8443/api/v1/ws");
    expect(wsUrl("/api/v1/ws", "x", "", loc)).toBe("wss://fb.example/api/v1/ws?t=x");
  });
});
