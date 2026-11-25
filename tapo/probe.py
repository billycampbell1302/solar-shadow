"""One-off READ-ONLY probe of the TP-Link clouds for Dad's Tapo plugs. Prints masked results to the run log. Sends no switching commands."""
import os, json, re, asyncio, base64
from tplinkcloud import TPLinkDeviceManager
from tplinkcloud.client import TPLinkApi

email, pw = os.environ["TAPO_EMAIL"], os.environ["TAPO_PASSWORD"]

def mask(o):
    s = o if isinstance(o, str) else json.dumps(o, default=str)
    s = re.sub(r'([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}', 'XX:XX:XX', s)
    s = re.sub(r'"(deviceId|device_id|hwId|fwId|oemId|ip|ssid|mac|nickname|avatar|latitude|longitude|region|token|refreshToken|accountId|appServerUrl)"\s*:\s*"[^"]*"', r'"\1":"<hidden>"', s)
    return s.replace(email, "<email>")

def alias(a):
    try: return base64.b64decode(a).decode()
    except Exception: return a

print("== 1. Tapo cloud login (the part that failed silently before)")
tapo_tok = None
try:
    api = TPLinkApi(cloud_type="tapo")
    r = api.login(email, pw)
    tapo_tok = (r or {}).get("token")
    print("Tapo login returned:", mask(r)[:300] if r else r)
    print("token present:", bool(tapo_tok))
except Exception as e:
    print("Tapo login FAILED:", type(e).__name__, "error_code=", getattr(e, "error_code", None), "|", mask(str(e))[:300])

READ = ["get_device_info", "get_current_power", "get_energy_usage"]

async def main():
    if not tapo_tok:
        print("no Tapo token, stopping"); return
    print("\n== 2. Devices on the TAPO cloud itself")
    lst = api.get_device_info_list(tapo_tok)
    print("count:", len(lst))
    for x in lst:
        print(" -", alias(x.get("alias", "")), "|", x.get("deviceModel") or x.get("deviceName"), "| status:", x.get("status"), "| keys:", sorted(x.keys())[:30] if x is lst[0] else "")
    from tplinkcloud.device_client import TPLinkDeviceClient
    from tplinkcloud.signing import TAPO_ACCESS_KEY, TAPO_SECRET_KEY
    plugs = [x for x in lst if "TP11" in str(x.get("deviceModel", "")) or "P1" in str(x.get("deviceModel", ""))]
    for x in plugs:
        print("\n== 3. Reading plug:", alias(x.get("alias", "")), "| server:", mask({"appServerUrl": x.get("appServerUrl")})[:60])
        c = TPLinkDeviceClient(x.get("appServerUrl") or api.host, tapo_tok, access_key=TAPO_ACCESS_KEY, secret_key=TAPO_SECRET_KEY, app_name="TP-Link_Tapo_Android", cloud_type="tapo")
        for m in READ:
            try:
                r = await c._request_post({"deviceId": x["deviceId"], "requestData": json.dumps({"method": m})}, url_path="/api/v2/common/passthrough")
                print(f"[tapo-path {m}]", mask(r._response)[:600])
            except Exception as e:
                print(f"[tapo-path {m}] ERROR", type(e).__name__, mask(str(e))[:200])

asyncio.run(main())
