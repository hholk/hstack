#!/usr/bin/env python3
"""check_quality.py quality.json --commit SHA [--today YYYY-MM-DD]
Exit 0 READY, 3 READY WITH WAIVERS, 2 NOT READY, 1 INVALID."""
import argparse, datetime, json, pathlib, sys

import minischema

SCHEMA = json.loads((pathlib.Path(__file__).parents[1] / "contracts/quality-profile.schema.json").read_text())
NO_WAIVER = {"secrets", "access", "effects", "data_integrity", "restore"}  # leaks, wrong actions and lost data cannot be undone


def required(f):
    """Which gates apply follows from facts, so nobody can declare one inapplicable."""
    gates = {"behavior", "secrets"}
    if f["exposure"] != "local": gates.add("access")
    if f["effects"] != "none": gates.add("effects")
    if f["state"] != "none": gates.add("data_integrity")
    if f["state"] == "durable": gates.add("restore")
    if f["remote_calls"] or f["recurring"]: gates.add("failure")
    if f["deployed"]: gates.add("rollback")
    if f["recurring"]: gates.add("observability")
    return gates


def check(p, today, commit):
    bad = minischema.errors(p, SCHEMA)
    if bad:
        return bad, [], []
    open_, waived = [], {}
    if sum(p["weights"].values()) != 10:
        bad.append("weights must share exactly 10 points")
    need = required(p["facts"])
    for i, e in enumerate(p["exceptions"]):
        try:
            expires = datetime.date.fromisoformat(e["expires"])
        except ValueError:
            bad.append(f"exceptions[{i}]: invalid date"); continue
        if e["rule"] in NO_WAIVER:
            bad.append(f"exceptions[{i}]: {e['rule']} cannot be waived")
        elif e["approved_by"] != "owner":
            bad.append(f"exceptions[{i}]: only the owner may waive a gate")
        elif expires < today:
            open_.append(f"exception for {e['rule']} expired {expires}")
        elif e["rule"] in need:
            waived[e["rule"]] = f"{e['rule']} until {expires} ({e['approval_ref']})"
    for name in sorted(need):
        g = p["gates"].get(name)
        if g is None: why = "not evaluated"
        elif g["status"] != "pass": why = g["status"]
        elif not g["command"].strip() or not g["observed"].strip(): why = "pass without evidence"
        elif not g.get("env", "").strip(): why = "pass without environment"
        elif g.get("exit") != 0: why = "pass without exit code 0"
        elif g.get("cases", 0) < 1: why = "pass with zero cases"
        elif g.get("commit") != commit: why = f"evidence is for {g.get('commit', 'no commit')}, not {commit}"
        else: why = None
        if why is None: waived.pop(name, None)
        elif name not in waived: open_.append(f"gate {name}: {why}")
    for b in p["budgets"]:
        m = b["metric"]
        if m.endswith("p95") and b["samples"] < 200:
            bad.append(f"budget {m}: p95 needs 200 samples; report median and maximum instead")
        if "current" not in b: open_.append(f"budget {m}: not measured")
        elif b["current"] > b["limit"]: open_.append(f"budget {m}: {b['current']} over {b['limit']} {b['unit']}")
        elif b.get("claim") == "improved" and b["baseline"] - b["current"] <= b["noise"]:
            bad.append(f"budget {m}: claimed improvement is within noise")
    return bad, open_, sorted(waived.values())


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("file"); a.add_argument("--commit", required=True); a.add_argument("--today")
    a = a.parse_args()
    today = datetime.date.fromisoformat(a.today) if a.today else datetime.date.today()
    try:
        bad, open_, waived = check(json.loads(pathlib.Path(a.file).read_text()), today, a.commit)
    except (OSError, ValueError) as exc:
        bad, open_, waived = [type(exc).__name__], [], []
    for tag, rows in (("INVALID", bad), ("OPEN", open_), ("WAIVED", waived)):
        for row in rows: print(tag, row)
    result = ("INVALID", 1) if bad else ("NOT READY", 2) if open_ else ("READY WITH WAIVERS", 3) if waived else ("READY", 0)
    print(result[0]); sys.exit(result[1])
