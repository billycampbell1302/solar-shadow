"""READ-ONLY. Tries every remaining cloud request shape for the plugs. Only get_* / emeter read calls. Nothing is changed."""
import os, json, re, base64, requests
from tplinkcloud.client import TPLinkApi
from tplinkcloud.certs import get_ca_cert_path
email, pw = os.environ["TAPO_EMAIL"], os.environ["TAPO_PASSWORD"]
def mask(o):
    s = o if isinstance(o, str) else json.dumps(o, default=str)
    s = re.sub(r'([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}', 'XX:XX:XX', s)
    s = re.sub(r'"(deviceId|hwId|fwId|oemId|ip|ssid|mac|latitude|longitude|token|accountId|appServerUrl|thingName)"\s*:\s*"[^"]*"', r'"\1":"<hidden>"', s)
    return s.replace(email, "<email>")[:300]
def dn(a):
    try: return base64.b64decode(a).decode()
    except Exception: return a or ""
api = TPLinkApi(cloud_type="tapo"); r = api.login(email, pw); tok = (r or {}).get("token"); print("tapo token:", bool(tok))
api._query_params["appVer"] = "3.13.818"
lst = api._request_post_v2(api.host, "/api/v2/common/getDeviceListByPage", {"index": 0, "limit": 100}, token=tok)
devs = [d for d in (lst.result or {}).get("deviceList", []) if re.search(r"P1|TP11", str(d.get("deviceModel")))]
print("plugs:", len(devs))
d = next((x for x in devs if "Airfryer" in dn(x.get("alias"))), devs[0])
print("target:", dn(d.get("alias")), "| keys:", sorted(d.keys()))
base = d.get("appServerUrl") or api.host
shapes = {
 "A method": {"method": "get_energy_usage"},
 "B bare": {"get_energy_usage": {}},
 "C params": {"method": "get_energy_usage", "params": {}},
 "D multiple": {"method": "multipleRequest", "params": {"requests": [{"method": "get_energy_usage"}, {"method": "get_current_power"}]}},
 "E emeter": {"emeter": {"get_realtime": {}}},
 "F system": {"system": {"get_sysinfo": {}}},
}
for host in sorted({base, api.host}):
    for path in ("/api/v2/common/passthrough",):
        for k, v in shapes.items():
            for form in ("str", "obj"):
                try:
                    rq = {"deviceId": d["deviceId"], "requestData": json.dumps(v) if form == "str" else v}
                    rs = api._request_post_v2(host, path, rq, token=tok)
                    print(re.sub(r"https?://[a-z0-9-]*", "<h>", host), k, form, "->", rs.error_code, rs.msg, mask(rs.result)[:120])
                except Exception as e:
                    print(k, form, "ERR", type(e).__name__, str(e)[:80])
# other services for IoT devices
svc = api._request_post_v2(api.host, "/api/v2/common/getAppServiceUrlByCloudUserName", {"cloudUserName": email, "serviceIds": ["nbu.iot-app-server.app-v2", "nbu.iot-cloud-gateway.app-v2"]}, token=tok)
print("services:", [(s.get("serviceId"), re.sub(r"https?://[a-z0-9-]*", "<h>", s.get("serviceUrl", ""))) for s in (svc.result or {}).get("serviceList", [])])
# Kasa cloud, same account
try:
    ka = TPLinkApi(cloud_type="kasa"); kr = ka.login(email, pw); kt = (kr or {}).get("token"); print("kasa token:", bool(kt))
    if kt:
        kd = ka.get_device_list() if hasattr(ka, "get_device_list") else None
        print("kasa devices:", len(kd or []))
except Exception as e:
    print("kasa ERR", type(e).__name__, str(e)[:100])
