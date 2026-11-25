"""READ-ONLY: ask the Tapo cloud to pass Tapo-format read requests to each plug. Only get_* methods. Nothing is changed."""
import os, json, re, base64
from tplinkcloud.client import TPLinkApi
email, pw = os.environ["TAPO_EMAIL"], os.environ["TAPO_PASSWORD"]
READ = ["get_device_info", "get_current_power", "get_energy_usage"]
def mask(o):
    s = o if isinstance(o, str) else json.dumps(o, default=str)
    s = re.sub(r'([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}', 'XX:XX:XX', s)
    s = re.sub(r'"(deviceId|hwId|fwId|oemId|ip|ssid|mac|latitude|longitude|token|accountId|appServerUrl)"\s*:\s*"[^"]*"', r'"\1":"<hidden>"', s)
    return s.replace(email, "<email>")
api = TPLinkApi(cloud_type="tapo")
r = api.login(email, pw); tok = (r or {}).get("token"); print("token:", bool(tok))
if not tok: raise SystemExit
api._query_params["appVer"] = "3.13.818"
lst = api._request_post_v2(api.host, "/api/v2/common/getDeviceListByPage", {"index": 0, "limit": 100}, token=tok)
print("list error:", lst.error_code, lst.msg)
devs = (lst.result or {}).get("deviceList") or []
print("devices:", len(devs))
for d in devs:
    nm = d.get("alias") or ""
    try: nm = base64.b64decode(nm).decode()
    except Exception: pass
    model = str(d.get("deviceModel") or d.get("deviceName") or "")
    if not re.search(r"P1\d\d|TP11|P11", model): continue
    print("\n[" + nm + "]", model, "| status:", d.get("status"), "| platform:", d.get("accessPlatform"))
    base = d.get("appServerUrl") or api.host
    for m in READ:
        try:
            rq = {"deviceId": d["deviceId"], "requestData": json.dumps({"method": m})}
            rs = api._request_post_v2(base, "/api/v2/common/passthrough", rq, token=tok)
            print("  ", m, "->", rs.error_code, rs.msg, mask(rs.result)[:400])
        except Exception as e:
            print("  ", m, "ERROR", type(e).__name__, str(e)[:120])
