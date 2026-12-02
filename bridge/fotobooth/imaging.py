"""Render ảnh ghép khung ĐỘC LẬP độ phân giải màn hình: từ ảnh gốc + định nghĩa khung → JPEG theo pixel/DPI in.

Định nghĩa khung (JSON):
{
  "name": "...", "width_px": 1200, "height_px": 1800, "dpi": 300,
  "background": "#ffffff",
  "slots": [{"x":..,"y":..,"w":..,"h":..,"radius":0,"fit":"cover"}],   # theo thứ tự ảnh
  "overlay_png": "tên file PNG trong suốt (tuỳ chọn, đặt trên cùng)",
  "elements": [{"type":"text","text":"{event_name}","x":..,"y":..,"w":..,"size":..,"color":"#000","align":"center"}]
}
Biến trong text: {event_name} {date} {session_id}.
Ảnh gốc không bao giờ bị sửa: mọi xử lý tạo ảnh mới.
"""
from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

FONT_DIR = Path(__file__).resolve().parent / "assets" / "fonts"
MAX_PIXELS = 100_000_000


def _font(size: int, bold: bool = True):
    return ImageFont.truetype(str(FONT_DIR / ("BeVietnamPro-700.ttf" if bold else "BeVietnamPro-400.ttf")), size)


def validate_frame(defn: dict) -> dict:
    from .errors import AppError
    try:
        w, h = int(defn["width_px"]), int(defn["height_px"])
        dpi = int(defn.get("dpi", 300))
        slots = defn.get("slots", [])
    except (KeyError, ValueError, TypeError):
        raise AppError("FRAME_INVALID", "Khung ảnh thiếu kích thước hợp lệ")
    if not (100 <= w <= 10000 and 100 <= h <= 10000) or w * h > MAX_PIXELS:
        raise AppError("FRAME_INVALID", "Kích thước khung ngoài giới hạn")
    if not (1 <= len(slots) <= 8):
        raise AppError("FRAME_INVALID", "Khung cần từ 1 đến 8 vùng ảnh")
    for s in slots:
        if not all(k in s for k in ("x", "y", "w", "h")) or s["w"] <= 0 or s["h"] <= 0:
            raise AppError("FRAME_INVALID", "Vùng ảnh không hợp lệ")
        if s["x"] < 0 or s["y"] < 0 or s["x"] + s["w"] > w or s["y"] + s["h"] > h:
            raise AppError("FRAME_INVALID", "Vùng ảnh nằm ngoài khung")
    return {**defn, "width_px": w, "height_px": h, "dpi": dpi}


def _cover(img: Image.Image, w: int, h: int, fit: str) -> Image.Image:
    if fit == "contain":
        return ImageOps.pad(img, (w, h), Image.LANCZOS, color=(0, 0, 0, 0))
    return ImageOps.fit(img, (w, h), Image.LANCZOS)


def render_frame(defn: dict, photos: list[bytes], variables: dict, overlay_png: bytes | None = None) -> bytes:
    defn = validate_frame(defn)
    W, H = defn["width_px"], defn["height_px"]
    canvas = Image.new("RGB", (W, H), defn.get("background", "#ffffff"))
    slots = defn["slots"]
    for i, s in enumerate(slots):
        if i >= len(photos):
            break
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(photos[i]))).convert("RGB")
        fitted = _cover(im, int(s["w"]), int(s["h"]), s.get("fit", "cover"))
        mask = None
        r = int(s.get("radius", 0))
        if r:
            mask = Image.new("L", fitted.size, 0)
            ImageDraw.Draw(mask).rounded_rectangle([0, 0, fitted.size[0] - 1, fitted.size[1] - 1], r, fill=255)
        canvas.paste(fitted, (int(s["x"]), int(s["y"])), mask)
    if overlay_png:
        ov = Image.open(io.BytesIO(overlay_png)).convert("RGBA")
        if ov.size != (W, H):
            ov = ov.resize((W, H), Image.LANCZOS)
        canvas.paste(ov, (0, 0), ov)
    d = ImageDraw.Draw(canvas)
    for el in defn.get("elements", []):
        if el.get("type") != "text":
            continue
        text = str(el.get("text", ""))
        for k, v in variables.items():
            text = text.replace("{" + k + "}", str(v))
        f = _font(int(el.get("size", 48)), el.get("bold", True))
        box_w = int(el.get("w", W - int(el.get("x", 0))))
        tw = d.textlength(text, font=f)
        x = int(el.get("x", 0))
        al = el.get("align", "center")
        x += int((box_w - tw) / 2) if al == "center" else (box_w - int(tw) if al == "right" else 0)
        d.text((x, int(el.get("y", 0))), text, font=f, fill=el.get("color", "#000000"))
    buf = io.BytesIO()
    canvas.save(buf, "JPEG", quality=95, dpi=(defn["dpi"], defn["dpi"]), subsampling=0)
    return buf.getvalue()


def make_thumb(data: bytes, max_side: int = 640, quality: int = 80) -> tuple[bytes, int, int]:
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    ow, oh = im.size
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=quality)
    return buf.getvalue(), ow, oh


def image_size(data: bytes) -> tuple[int, int]:
    return Image.open(io.BytesIO(data)).size


def _mm(inch: float, dpi=300) -> int:
    return int(round(inch * dpi))


def builtin_frames() -> list[dict]:
    """Khung dựng sẵn (tên tiếng Việt). Kích thước pixel theo 300 DPI: 4×6 = 1200×1800, 2×6 = 600×1800."""
    out = []
    # 4x6 dọc: 1 ảnh lớn
    out.append({"name": "4×6 · 1 ảnh", "width_px": 1200, "height_px": 1800, "dpi": 300, "background": "#ffffff",
                "slots": [{"x": 60, "y": 60, "w": 1080, "h": 1380, "radius": 0}],
                "elements": [{"type": "text", "text": "{event_name}", "x": 0, "y": 1500, "w": 1200, "size": 72,
                              "color": "#1b1b1f"},
                             {"type": "text", "text": "{date}", "x": 0, "y": 1620, "w": 1200, "size": 40,
                              "color": "#6b6b73", "bold": False}]})
    # 4x6 dọc: 2 ảnh
    out.append({"name": "4×6 · 2 ảnh", "width_px": 1200, "height_px": 1800, "dpi": 300, "background": "#fff7ef",
                "slots": [{"x": 60, "y": 60, "w": 1080, "h": 720, "radius": 24},
                          {"x": 60, "y": 810, "w": 1080, "h": 720, "radius": 24}],
                "elements": [{"type": "text", "text": "{event_name}", "x": 0, "y": 1580, "w": 1200, "size": 64,
                              "color": "#1b1b1f"}]})
    # 2x6 photo strip 4 ảnh
    out.append({"name": "2×6 · Photo strip 4 ảnh", "width_px": 600, "height_px": 1800, "dpi": 300,
                "background": "#111114",
                "slots": [{"x": 30, "y": 30 + i * 400, "w": 540, "h": 370, "radius": 0} for i in range(4)],
                "elements": [{"type": "text", "text": "{event_name}", "x": 0, "y": 1650, "w": 600, "size": 40,
                              "color": "#ffd166"}]})
    # 4x6 dọc ghép hai strip (để cắt tay)
    out.append({"name": "4×6 · 2 strip (cắt đôi)", "width_px": 1200, "height_px": 1800, "dpi": 300,
                "background": "#ffffff",
                "slots": [{"x": 30 + c * 600, "y": 30 + i * 400, "w": 540, "h": 370} for c in range(2)
                          for i in range(4)],
                "elements": [{"type": "text", "text": "{event_name}", "x": c * 600, "y": 1650, "w": 600,
                              "size": 40, "color": "#1b1b1f"} for c in range(2)]})
    return out
