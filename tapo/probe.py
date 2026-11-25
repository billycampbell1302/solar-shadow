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

print("\n== 4. Shadow (device-reported state) and details for each plug")
import urllib.parse
for t in things:
    m = str(t.get("model") or t.get("deviceModel") or "")
    if not re.search(r"TP11|P1\d\d|L9", m): continue
    host = (t.get("appServerUrlV2") or app).rstrip("/")
    tid = t.get("thingName") or t.get("deviceId")
    nm = alias(t.get("nickname") or t.get("alias"))
    for label, url in (("shadow", host + "/v1/things/shadows?" + urllib.parse.urlencode({"thingNames": tid})), ("details", host + "/v1/things/" + tid + "/details")):
        try:
            r2 = get(url)
            txt = mask(r2.text)
            print("\n[", nm, label, "] HTTP", r2.status_code, "len", len(r2.text))
            print(re.sub(r'"(ssid|ip|localIp|bssid)"\s*:\s*"[^"]*"', r'"\1":"<hidden>"', txt)[:1800 if nm.strip() == "Kettle" else 500])
        except Exception as e:
            print("[", nm, label, "] ERROR", type(e).__name__)
