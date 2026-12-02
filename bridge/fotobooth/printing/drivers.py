"""Driver in. Chỉ báo "đã gửi vào hàng đợi của Windows" — KHÔNG khẳng định bản in vật lý đã hoàn tất
nếu driver không xác minh được."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass
class PrinterInfo:
    name: str
    default: bool = False
    status: str = "unknown"       # ready | offline | error | unknown
    simulated: bool = False


class PrintError(Exception):
    def __init__(self, message: str, definite: bool, hint: str = ""):
        """definite=True: chắc chắn CHƯA in (an toàn để thử lại). False: không rõ (cần người kiểm tra)."""
        super().__init__(message)
        self.message, self.definite, self.hint = message, definite, hint


class PrinterDriver(ABC):
    name = "base"
    simulated = False

    @abstractmethod
    def list_printers(self) -> list[PrinterInfo]: ...

    @abstractmethod
    def submit(self, printer: str, jpeg_path: str, copies: int, width_in: float, height_in: float) -> int | None:
        """Gửi job. Trả về spooler job id (nếu biết). Raise PrintError."""

    def job_state(self, printer: str, spooler_id: int | None) -> str:
        """'pending' | 'printing' | 'done' | 'error' | 'unknown' — 'done' chỉ khi driver xác minh được."""
        return "unknown"


class SimulatedPrinter(PrinterDriver):
    name = "simulator"
    simulated = True

    def __init__(self, seconds: float = 2.0):
        self.seconds, self.fail_next, self.unknown_next = seconds, 0, 0
        self.online = True
        self.printed: list[tuple[str, str, int]] = []
        self._jobs: dict[int, float] = {}
        self._seq = 100

    def list_printers(self):
        return [PrinterInfo("Máy in mô phỏng 4×6", True, "ready" if self.online else "offline", True)]

    def submit(self, printer, jpeg_path, copies, width_in, height_in):
        if not self.online:
            raise PrintError("Máy in đang offline", True, "Bật máy in, kiểm tra giấy và cáp")
        if self.fail_next > 0:
            self.fail_next -= 1
            raise PrintError("Máy in từ chối job (mô phỏng)", True)
        if self.unknown_next > 0:
            self.unknown_next -= 1
            raise PrintError("Mất liên lạc với trình spool khi gửi (mô phỏng)", False)
        self._seq += 1
        self._jobs[self._seq] = time.time() + self.seconds
        self.printed.append((printer, jpeg_path, copies))
        return self._seq

    def job_state(self, printer, spooler_id):
        t = self._jobs.get(spooler_id or -1)
        if t is None:
            return "unknown"
        return "done" if time.time() >= t else "printing"


class WindowsPrinter(PrinterDriver):
    """In qua driver chính thức của Windows (Epson L8050 / DNP DS-RX1HS) bằng spooler, KHÔNG dùng window.print().

    Dùng PowerShell + System.Drawing.Printing để in file JPEG thẳng tới máy in đã chọn, đặt đúng khổ giấy và
    căn khít trang (không lề). Trạng thái: Implemented — Pending Hardware Verification (Epson, DNP).
    Lưu ý DNP RX1HS: chọn đúng media 4×6 (hoặc 2×6 nếu đã cài) trong Printing Preferences của driver; bridge chỉ gửi
    ảnh đúng tỷ lệ, không tự bật cắt strip.
    """
    name = "windows"

    PS_LIST = ("Get-Printer | Select-Object Name,PrinterStatus,Default=($_.Name -eq (Get-CimInstance Win32_Printer | "
               "Where-Object Default).Name) | ConvertTo-Json -Compress")
    PS_PRINT = r"""
param([string]$Printer,[string]$File,[int]$Copies,[double]$W,[double]$H)
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($File)
$pd = New-Object System.Drawing.Printing.PrintDocument
$pd.PrinterSettings.PrinterName = $Printer
if (-not $pd.PrinterSettings.IsValid) { Write-Error "INVALID_PRINTER"; exit 2 }
$pd.PrinterSettings.Copies = [int16]$Copies
$pd.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0,0,0,0)
$pd.OriginAtMargins = $false
$ps = $null
foreach ($s in $pd.PrinterSettings.PaperSizes) {
  if ([math]::Abs($s.Width - $W*100) -lt 8 -and [math]::Abs($s.Height - $H*100) -lt 8) { $ps = $s; break }
}
if ($ps -ne $null) { $pd.DefaultPageSettings.PaperSize = $ps }
$pd.add_PrintPage({ param($sender,$e)
  $e.Graphics.DrawImage($img, 0, 0, $e.PageBounds.Width, $e.PageBounds.Height); $e.HasMorePages = $false })
$pd.Print()
$img.Dispose()
Write-Output "OK"
"""

    def _ps(self, args: list[str], timeout=60) -> subprocess.CompletedProcess:
        return subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"] + args,
                              capture_output=True, text=True, timeout=timeout, encoding="utf-8")

    def list_printers(self):
        if sys.platform != "win32":
            return []
        import json
        try:
            r = self._ps(["-Command", self.PS_LIST], 20)
            data = json.loads(r.stdout or "[]")
        except Exception:  # noqa: BLE001
            return []
        if isinstance(data, dict):
            data = [data]
        st = {0: "ready", 1: "paused", 2: "error", 3: "pending", 4: "error", 5: "error", 6: "error", 7: "offline"}
        return [PrinterInfo(d["Name"], bool(d.get("Default")), st.get(d.get("PrinterStatus", 0), "unknown"))
                for d in data]

    def submit(self, printer, jpeg_path, copies, width_in, height_in):
        if sys.platform != "win32":
            raise PrintError("In thật chỉ hỗ trợ Windows", True)
        script = os.path.join(tempfile.gettempdir(), "fb_print.ps1")
        with open(script, "w", encoding="utf-8") as f:
            f.write(self.PS_PRINT)
        try:
            r = self._ps(["-File", script, "-Printer", printer, "-File", jpeg_path, "-Copies", str(copies),
                          "-W", str(width_in), "-H", str(height_in)], 90)
        except subprocess.TimeoutExpired:
            raise PrintError("Hết thời gian chờ khi gửi lệnh in", False, "Kiểm tra hàng đợi in của Windows trước khi in lại")
        if r.returncode == 2:
            raise PrintError("Không tìm thấy máy in đã chọn", True, "Chọn lại máy in trong Cài đặt & Thiết bị")
        if r.returncode != 0 or "OK" not in r.stdout:
            raise PrintError("Lệnh in thất bại: " + (r.stderr or r.stdout)[:200], False,
                             "Kiểm tra hàng đợi in của Windows trước khi in lại")
        return None   # PrintDocument không trả job id; trạng thái vật lý không xác minh được
