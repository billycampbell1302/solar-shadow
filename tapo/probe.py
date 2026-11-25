"""READ-ONLY probe of TP-Link's "Thing API" (what the Tapo app uses for plugs on the IoT platform). Only GET requests after login.
Request shapes follow the public analysis in github.com/yude/tplink-tapo-power-grafana-cloud (MIT-style, read for the API shape only)."""
import os, json, re, base64
import requests
from tplinkcloud.client import TPLinkApi
from tplinkcloud.certs import get_ca_cert_path

email, pw = os.environ["TAPO_EMAIL"], os.environ["TAPO_PASSWORD"]
CA = get_ca_cert_path()
APPVER = "3.13.818"

def mask(o):
    s = o if isinstance(o, str) else json.dumps(o, default=str)
    s = re.sub(r'([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}', 'XX:XX:XX', s)
    s = re.sub(r'"(deviceId|thingName|hwId|fwId|oemId|ip|ssid|mac|latitude|longitude|token|refreshToken|accountId|serviceUrl|appServerUrl|appServerUrlV2)"\s*:\s*"[^"]*"', r'"\1":"<hidden>"', s)
    return s.replace(email, "<email>")

def alias(a):
    try: return base64.b64decode(a).decode()
    except Exception: return a or ""

print("== 1. Login")
api = TPLinkApi(cloud_type="tapo")
r = api.login(email, pw)
tok = (r or {}).get("token")
print("token:", bool(tok), "| MFA needed:", (r or {}).get("errorCode") == "-20677")
if not tok: raise SystemExit("no token")
term = api._term_id

print("\n== 2. Find the Thing API server")
api._query_params["appVer"] = APPVER
body = {"cloudUserName": email, "serviceIds": ["nbu.iot-app-server.app-v2", "nbu.iot-cloud-gateway.app-v2", "nbu.iot-security.appdevice-v2"]}
resp = api._request_post_v2(api.host, "/api/v2/common/getAppServiceUrlByCloudUserName", body, token=tok)
print("error_code:", resp.error_code, "| msg:", resp.msg)
app = None
for it in (resp.result or {}).get("serviceList", []):
    if it.get("serviceId") == "nbu.iot-app-server.app-v2": app = it.get("serviceUrl")
print("app server found:", bool(app), re.sub(r'^https?://[a-z0-9-]*', '<region>', app or ""))
if not app: raise SystemExit("no app server")

H = {"Authorization": "ut|" + tok, "app-cid": "app:TP-Link_Tapo_Android:" + term, "x-app-name": "TP-Link_Tapo_Android",
     "x-app-version": APPVER, "x-term-id": term, "x-ospf": "Android 15", "x-net-type": "wifi", "x-strict": "0",
     "x-locale": "en_US", "x-app-brand": "TPLINK", "Accept": "application/json", "Content-Type": "application/json; charset=UTF-8",
     "User-Agent": "TP-Link_Tapo_Android/" + APPVER + "(Probe/;Android 15)"}

def get(url):
    return requests.get(url, headers=H, verify=CA, timeout=20)

print("\n== 3. List things")
q = "page=0&pageSize=100&includeKasaShareDevices=false&includePcDevice=false&includeMatterDevice=false&includeExternalVendorDeviceInfo=false"
rr = get(app.rstrip("/") + "/v2/things?" + q)
print("HTTP", rr.status_code)
try: j = rr.json()
except Exception: print(rr.text[:300]); raise SystemExit
things = j.get("data") or []
print("count:", len(things), "| error_code:", j.get("error_code"), j.get("msg"))
for t in things:
    print(" -", alias(t.get("nickname") or t.get("alias")), "|", t.get("model") or t.get("deviceModel"), "| status:", t.get("status"))
if things: print("keys:", sorted(things[0].keys()))

print("\n== 4. What is the cloud gateway? (TLS handshake, ALPN, first bytes)")
import socket, ssl
t = next(t for t in things if str(t.get("model")) == "TP11")
host = re.sub(r'^wss?://', '', t.get("newCloudGatewayUrlV2") or "").strip("/")
print("host fields present:", bool(host))
def probe(port, alpn, send=None):
    ctx = ssl.create_default_context(cafile=CA)
    try: ctx.set_alpn_protocols(alpn)
    except Exception: pass
    try:
        raw = socket.create_connection((host, port), timeout=8)
        s = ctx.wrap_socket(raw, server_hostname=host)
        cert = s.getpeercert()
        sans = [v for k, v in cert.get("subjectAltName", [])][:3]
        print(f"port {port} alpn={alpn}: TLS OK {s.version()} | negotiated ALPN: {s.selected_alpn_protocol()} | cert names: {sans}")
        s.settimeout(5)
        if send: s.sendall(send)
        try:
            d = s.recv(600)
            print("   bytes back:", repr(d[:300]))
        except socket.timeout:
            print("   (silent for 5s)")
        s.close()
    except Exception as e:
        print(f"port {port} alpn={alpn}: FAILED {type(e).__name__} {str(e)[:120]}")
for port in (443, 8883, 8443):
    probe(port, ["http/1.1"])
probe(443, ["h2", "http/1.1"])
probe(443, ["mqtt"])
up = ("GET / HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n" % host).encode()
probe(443, ["http/1.1"], up)
probe(443, ["http/1.1"], b"GET / HTTP/1.1\r\nHost: " + host.encode() + b"\r\n\r\n")
probe(8883, ["mqtt"], bytes([0x10, 0x0c, 0x00, 0x04]) + b"MQTT" + bytes([0x04, 0x02, 0x00, 0x3c, 0x00, 0x00]))
