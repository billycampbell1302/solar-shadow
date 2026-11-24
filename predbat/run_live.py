#!/usr/bin/env python3
"""Replay live/in.json (today so far) and write live/out.json. Run by the GitHub Action. Skips work already done."""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
sys.path.insert(0, here)
import predbat_replay as pr

src, dst = os.path.join(root, "live", "in.json"), os.path.join(root, "live", "out.json")
if not os.path.exists(src):
    print("no live input"); sys.exit(0)
data = json.load(open(src))
if os.path.exists(dst):
    old = json.load(open(dst))
    if old.get("date") == data.get("date") and old.get("endMs") == data.get("endMs"):
        print("live already replayed"); sys.exit(0)
res = pr.replay(data)
json.dump({"date": data.get("date"), "endMs": data.get("endMs"), "costP": round(res["costP"], 3), "socEnd": res["socEnd"],
           "socPathKwh": res["socPathKwh"], "predbatVersion": res["predbatVersion"]}, open(dst, "w"))
print("live replay", data.get("date"), data.get("endMs"), round(res["costP"], 1), "p")
