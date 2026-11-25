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
    print("\n== 2. Devices via the account")
    mgr = TPLinkDeviceManager(email, pw, include_tapo=True)
    devs = await mgr.get_devices()
    for d in devs:
        i = d.device_info
        print(" -", alias(d.get_alias()), "|", getattr(i, "device_model", "?"), "| listed via", getattr(d, "cloud_type", "?"), "| cloud status:", getattr(i, "status", "?"), "| fields:", sorted(vars(i).keys()) if d is devs[0] else "")
    plugs = [d for d in devs if "TP11" in str(getattr(d.device_info, "device_model", ""))]
    if not plugs:
        print("no TP11 found"); return
    for d in plugs:
      print("\n== 3. Reading plug:", alias(d.get_alias()))
      for m in READ:
          if m not in READ: continue
          # (a) the way the Kasa cloud passes requests through
          body = {"method": "passthrough", "params": {"deviceId": d.device_id, "requestData": json.dumps({"method": m})}}
          try:
              r = await d._client._request_post(body)
              print(f"[kasa-path {m}]", mask(r._response)[:500])
          except Exception as e:
              print(f"[kasa-path {m}] ERROR", type(e).__name__, mask(str(e))[:200])
          # (b) the Tapo cloud way, using the Tapo token if we got one
          if tapo_tok:
              from tplinkcloud.device_client import TPLinkDeviceClient
              from tplinkcloud.signing import TAPO_ACCESS_KEY, TAPO_SECRET_KEY
              c = TPLinkDeviceClient(d.device_info.app_server_url, tapo_tok, access_key=TAPO_ACCESS_KEY, secret_key=TAPO_SECRET_KEY, app_name="TP-Link_Tapo_Android", cloud_type="tapo")
              try:
                  r = await c._request_post({"deviceId": d.device_id, "requestData": json.dumps({"method": m})}, url_path="/api/v2/common/passthrough")
                  print(f"[tapo-path {m}]", mask(r._response)[:500])
              except Exception as e:
                  print(f"[tapo-path {m}] ERROR", type(e).__name__, mask(str(e))[:200])

asyncio.run(main())
