"""Tạo CA nội bộ + chứng chỉ máy chủ cho bridge (HTTPS/WSS trong LAN).

    python -m fotobooth.tools.make_cert [--out data/tls] [--host 192.168.1.20 --host booth.local]

Kết quả:
  ca.crt      cài vào thiết bị khách (Windows: "Trusted Root"; iPhone/iPad: cài hồ sơ rồi bật tin cậy đầy đủ)
  ca.key      GIỮ BÍ MẬT, không chia sẻ (chỉ cần để cấp lại chứng chỉ)
  server.crt / server.key   dùng cho FB_TLS_CERT / FB_TLS_KEY
Chứng chỉ máy chủ ≤ 397 ngày vì iOS/Safari từ chối chứng chỉ dài hơn.
"""
from __future__ import annotations

import argparse
import datetime as dt
import ipaddress
import socket
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID


def _local_ips() -> list[str]:
    ips = {"127.0.0.1"}
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ips)


def _write_key(path: Path, key) -> None:
    path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    try:
        path.chmod(0o600)
    except OSError:
        pass


def make(out: Path, hosts: list[str], days: int = 397) -> dict[str, Path]:
    out.mkdir(parents=True, exist_ok=True)
    now = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)
    ca_crt, ca_key_p = out / "ca.crt", out / "ca.key"
    if ca_crt.exists() and ca_key_p.exists():  # tái sử dụng CA để thiết bị đã tin cậy không phải cài lại
        ca_key = serialization.load_pem_private_key(ca_key_p.read_bytes(), None)
        ca_cert = x509.load_pem_x509_certificate(ca_crt.read_bytes())
    else:
        ca_key = ec.generate_private_key(ec.SECP256R1())
        name = x509.Name([x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Fotobooth Studio"),
                          x509.NameAttribute(NameOID.COMMON_NAME, f"Fotobooth Studio Local CA ({socket.gethostname()})")])
        ca_cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(ca_key.public_key())
                   .serial_number(x509.random_serial_number()).not_valid_before(now).not_valid_after(now + dt.timedelta(days=3650))
                   .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
                   .add_extension(x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key()), critical=False)
                   .add_extension(x509.KeyUsage(digital_signature=True, key_cert_sign=True, crl_sign=True, content_commitment=False,
                                                key_encipherment=False, data_encipherment=False, key_agreement=False,
                                                encipher_only=False, decipher_only=False), critical=True)
                   .sign(ca_key, hashes.SHA256()))
        ca_crt.write_bytes(ca_cert.public_bytes(serialization.Encoding.PEM))
        _write_key(ca_key_p, ca_key)

    sans: list[x509.GeneralName] = []
    seen: set[str] = set()
    for h in ["localhost", socket.gethostname(), *hosts, *_local_ips()]:
        if not h or h in seen:
            continue
        seen.add(h)
        try:
            sans.append(x509.IPAddress(ipaddress.ip_address(h)))
        except ValueError:
            sans.append(x509.DNSName(h))
    key = ec.generate_private_key(ec.SECP256R1())
    cert = (x509.CertificateBuilder()
            .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Fotobooth Bridge")]))
            .issuer_name(ca_cert.subject).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now).not_valid_after(now + dt.timedelta(days=min(days, 397)))
            .add_extension(x509.SubjectAlternativeName(sans), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .sign(ca_key, hashes.SHA256()))
    (out / "server.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM) + ca_cert.public_bytes(serialization.Encoding.PEM))
    _write_key(out / "server.key", key)
    return {"ca": ca_crt, "cert": out / "server.crt", "key": out / "server.key", "sans": sorted(seen)}  # type: ignore[dict-item]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="data/tls")
    ap.add_argument("--host", action="append", default=[], help="IP hoặc tên máy bổ sung (có thể lặp lại)")
    a = ap.parse_args()
    r = make(Path(a.out), a.host)
    print("Đã tạo chứng chỉ:")
    for k in ("ca", "cert", "key"):
        print(f"  {k:5} {r[k]}")
    print("Chứng chỉ hợp lệ cho:", ", ".join(r["sans"]))
    print("\nBật HTTPS: đặt FB_TLS_CERT và FB_TLS_KEY (Start-Bridge.bat tự làm khi thấy data\\tls), và FB_PORT=8443.")
    print("Cài ca.crt lên thiết bị khách trước khi dùng (xem DEPLOYMENT.md).")


if __name__ == "__main__":
    main()
