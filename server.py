#!/usr/bin/env python3
"""
Local & Mobile-Ready Server for SpeakScene 100 (Gemini Live English Coach).
Zero external dependencies — uses Python 3 standard library + system openssl.

Features:
- Listens on 0.0.0.0 so smartphones on the same Wi-Fi can connect directly.
- Auto-generates a self-signed HTTPS certificate (required by iOS Safari / Android Chrome
  for microphone access over LAN IP).

Usage:
  python3 server.py              # HTTPS on 0.0.0.0:8765 (recommended for smartphone + PC)
  python3 server.py --http       # HTTP only (for localhost or Cloudflare Tunnel / ngrok)
  python3 server.py --port 8765
"""
import argparse
import base64
import json
import os
import re
import socket
import ssl
import subprocess
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCENES_DIR = ROOT / "assets" / "scenes"
CERT_DIR = ROOT / ".certs"


def get_lan_ip() -> str:
    """Detect this machine's primary LAN IPv4 address."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        try:
            return socket.gethostbyname(socket.gethostname())
        except Exception:
            return "127.0.0.1"


def ensure_self_signed_cert(lan_ip: str) -> tuple[Path, Path]:
    """Generate (or reuse) a self-signed cert valid for localhost, 127.0.0.1, and lan_ip."""
    CERT_DIR.mkdir(parents=True, exist_ok=True)
    cert_file = CERT_DIR / "server.crt"
    key_file = CERT_DIR / "server.key"
    meta_file = CERT_DIR / "cert_ip.txt"

    if cert_file.exists() and key_file.exists() and meta_file.exists():
        if meta_file.read_text(encoding="utf-8").strip() == lan_ip:
            return cert_file, key_file

    cnf_content = f"""[req]
default_bits = 2048
prompt = no
default_md = sha256
x509_extensions = v3_req
distinguished_name = dn

[dn]
CN = SpeakScene100 Local

[v3_req]
subjectAltName = @alt_names
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth

[alt_names]
DNS.1 = localhost
IP.1 = 127.0.0.1
IP.2 = {lan_ip}
"""
    with tempfile.NamedTemporaryFile("w", suffix=".cnf", delete=False) as tf:
        tf.write(cnf_content)
        cnf_path = tf.name

    try:
        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-nodes",
                "-days",
                "365",
                "-newkey",
                "rsa:2048",
                "-keyout",
                str(key_file),
                "-out",
                str(cert_file),
                "-config",
                cnf_path,
                "-extensions",
                "v3_req",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        meta_file.write_text(lan_ip, encoding="utf-8")
    finally:
        try:
            os.unlink(cnf_path)
        except OSError:
            pass

    return cert_file, key_file


def load_env_api_key() -> str:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if key:
        return key
    env_file = ROOT / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and line.startswith("GEMINI_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


SERVER_INFO = {
    "scheme": "https",
    "lanIp": "127.0.0.1",
    "port": 8765,
}


class SpeakSceneHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def _send_json(self, data: dict, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/scene-images":
            ai_images = {}
            if SCENES_DIR.exists():
                for p in SCENES_DIR.iterdir():
                    m = re.match(r"^scene_(\d{3})\.(jpg|jpeg|png|webp)$", p.name)
                    if m:
                        ai_images[m.group(1)] = f"assets/scenes/{p.name}"
            self._send_json({
                "aiImages": ai_images,
                "aiCount": len(ai_images),
                "hasEnvApiKey": bool(load_env_api_key()),
            })
            return

        if self.path == "/api/server-info":
            scheme = SERVER_INFO["scheme"]
            lan_ip = SERVER_INFO["lanIp"]
            port = SERVER_INFO["port"]
            self._send_json({
                "scheme": scheme,
                "lanIp": lan_ip,
                "port": port,
                "publicUrl": "https://macbook-air15.tail09ec68.ts.net/",
                "mobileUrl": f"{scheme}://{lan_ip}:{port}",
                "localUrl": f"{scheme}://127.0.0.1:{port}",
            })
            return

        if self.path == "/api/env-key":
            # Only serve env key to direct localhost browser requests (never over external proxy/Funnel)
            is_proxied = bool(
                self.headers.get("X-Forwarded-For")
                or self.headers.get("Tailscale-Funnel-Request")
            )
            client_ip = self.client_address[0] if self.client_address else ""
            if is_proxied or client_ip not in ("127.0.0.1", "::1"):
                self._send_json({"apiKey": ""})
                return
            self._send_json({"apiKey": load_env_api_key()})
            return

        super().do_GET()

    def do_POST(self):
        if self.path == "/api/save-scene-image":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 8 * 1024 * 1024:
                    self._send_json({"error": "Payload size out of bounds"}, status=413)
                    return
                raw = self.rfile.read(length)
                payload = json.loads(raw.decode("utf-8"))
                padded_id = str(payload.get("paddedId", ""))
                b64_data = str(payload.get("base64", ""))
                if not re.match(r"^\d{3}$", padded_id) or not (1 <= int(padded_id) <= 100) or not b64_data:
                    self._send_json({"error": "Invalid paddedId or base64"}, status=400)
                    return

                img_bytes = base64.b64decode(b64_data)
                SCENES_DIR.mkdir(parents=True, exist_ok=True)
                out_path = SCENES_DIR / f"scene_{padded_id}.jpg"
                out_path.write_bytes(img_bytes)
                self._send_json({
                    "ok": True,
                    "path": f"assets/scenes/scene_{padded_id}.jpg",
                    "size": len(img_bytes),
                })
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=500)
            return

        if self.path == "/api/save-vault":
            # Localhost-only endpoint to write encrypted AES-GCM vault JSON (never plaintext key)
            is_proxied = bool(
                self.headers.get("X-Forwarded-For")
                or self.headers.get("Tailscale-Funnel-Request")
            )
            client_ip = self.client_address[0] if self.client_address else ""
            if is_proxied or client_ip not in ("127.0.0.1", "::1"):
                self._send_json({"error": "Forbidden"}, status=403)
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > 16384:
                    self._send_json({"error": "Invalid size"}, status=400)
                    return
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                for req_field in ("v", "salt", "iv", "ct"):
                    if req_field not in payload:
                        self._send_json({"error": f"Missing {req_field}"}, status=400)
                        return
                vault_out = {
                    "v": int(payload["v"]),
                    "iter": int(payload.get("iter", 120000)),
                    "salt": str(payload["salt"]),
                    "iv": str(payload["iv"]),
                    "ct": str(payload["ct"]),
                }
                assets_dir = ROOT / "assets"
                assets_dir.mkdir(parents=True, exist_ok=True)
                (assets_dir / "vault.json").write_text(
                    json.dumps(vault_out, indent=2) + "\n", encoding="utf-8"
                )
                self._send_json({"ok": True})
            except Exception as exc:
                self._send_json({"error": str(exc)}, status=500)
            return

        self._send_json({"error": "Not found"}, status=404)


def main():
    parser = argparse.ArgumentParser(description="SpeakScene 100 local & mobile server")
    parser.add_argument("--host", default="0.0.0.0", help="Bind address (default: 0.0.0.0 for LAN/mobile)")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--http", action="store_true", help="Use plain HTTP instead of HTTPS (useful behind ngrok/cloudflared)")
    args = parser.parse_args()

    lan_ip = get_lan_ip()
    use_https = not args.http
    scheme = "https" if use_https else "http"

    SERVER_INFO["scheme"] = scheme
    SERVER_INFO["lanIp"] = lan_ip
    SERVER_INFO["port"] = args.port

    server = ThreadingHTTPServer((args.host, args.port), SpeakSceneHandler)

    if use_https:
        cert_file, key_file = ensure_self_signed_cert(lan_ip)
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
        server.socket = ctx.wrap_socket(server.socket, server_side=True)

    print("=" * 60)
    print("  SpeakScene 100 — Gemini Live 英会話スタジオ")
    print("=" * 60)
    print(f"  💻 PC からアクセス     : {scheme}://127.0.0.1:{args.port}")
    print(f"  📱 スマホからアクセス  : {scheme}://{lan_ip}:{args.port}")
    if use_https:
        print("")
        print("  ※ 同じ Wi-Fi に接続したスマホのブラウザで上記 URL を開いてください。")
        print("  ※ 初回のみ「この接続は安全ではありません」と表示されますが、")
        print("     ローカル自己署名証明書のため「詳細」→「続行」で進んでOKです。")
    print("=" * 60)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
