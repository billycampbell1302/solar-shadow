#!/usr/bin/env python3
"""Replay every inbox/<date>.json that has no outbox/<date>.json yet, and write the results. Run by the GitHub Action."""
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
    if os.path.exists(out):
        continue
    data = json.load(open(f))
    res = pr.replay(data)
    json.dump({"date": date, "costP": round(res["costP"], 3), "socEnd": res["socEnd"], "socPathKwh": res["socPathKwh"],
               "predbatVersion": res["predbatVersion"], "labels": [r["label"] for r in res["rows"]]}, open(out, "w"))
    print("replayed", date, round(res["costP"], 1), "p")
    done += 1
print("done", done)
