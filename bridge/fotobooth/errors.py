"""Lỗi có cấu trúc: mã kỹ thuật cho R&D + thông báo tiếng Việt + hướng xử lý."""
from __future__ import annotations


class AppError(Exception):
    def __init__(self, code: str, message: str, hint: str = "", status: int = 400, retryable: bool = False):
        super().__init__(message)
        self.code, self.message, self.hint, self.status, self.retryable = code, message, hint, status, retryable

    def to_dict(self, correlation_id: str = "") -> dict:
        return {"error": {"code": self.code, "message": self.message, "hint": self.hint,
                          "retryable": self.retryable, "correlation_id": correlation_id}}


def not_found(what: str) -> AppError:
    return AppError("NOT_FOUND", f"Không tìm thấy {what}", status=404)


def forbidden(msg: str = "Bạn không có quyền thực hiện thao tác này") -> AppError:
    return AppError("FORBIDDEN", msg, "Đăng nhập bằng mã PIN vận hành", status=403)


class CameraError(AppError):
    def __init__(self, code: str, message: str, hint: str = "", status: int = 503, retryable: bool = False):
        super().__init__(code, message, hint, status, retryable)
