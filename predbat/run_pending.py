#!/usr/bin/env python3
"""Replay every inbox/<date>.json that has no outbox/<date>.json yet, or whose efficiency has changed since, and write the results. Run by the GitHub Action."""
import json, os, sys, glob
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
sys.path.insert(0, here)
import predbat_replay as pr

inbox, outbox = os.path.join(root, "inbox"), os.path.join(root, "outbox")
os.makedirs(outbox, exist_ok=True)
done = 0
for f in sorted(glob.glob(os.path.join(inbox, "*.json"))):
    date = os.path.basename(f)[:-5]
    out = os.path.join(outbox, date + ".json")
    data = json.load(open(f))
    eta = round(float(data["params"].get("etaCharge", 0.95)), 4)
    if os.path.exists(out):
        try:
            old = json.load(open(out))
            if abs(float(old.get("etaUsed", -1)) - eta) < 0.0005 and old.get("setup") == pr.SETUP:
                continue          # already replayed on this machine; a changed efficiency (a recalibrated day) is replayed again
        except Exception:
            pass
    res = pr.replay(data)
    json.dump({"date": date, "costP": round(res["costP"], 3), "socEnd": res["socEnd"], "socPathKwh": res["socPathKwh"],
               "predbatVersion": res["predbatVersion"], "etaUsed": eta, "setup": pr.SETUP, "labels": [r["label"] for r in res["rows"]]}, open(out, "w"))
    print("replayed", date, round(res["costP"], 1), "p")
    done += 1
print("done", done)
