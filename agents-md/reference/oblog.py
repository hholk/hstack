"""Reference for contracts/log-event.schema.json: bounded local JSONL log + summarizer.
Not a mandatory library. Other stacks implement the same contract and run the same
adversarial cases. Principle: allowlist, not redaction. Callers cannot store free text;
strings must be members of an enum in the event registry.
"""
import collections, datetime, hashlib, json, os, pathlib, queue, re, secrets, sys, threading, time, traceback

import minischema

SCHEMA = json.loads((pathlib.Path(__file__).parents[1] / "contracts/log-event.schema.json").read_text())
PROPS = SCHEMA["properties"]
LEVELS = {name: i for i, name in enumerate(PROPS["sev"]["enum"])}
OUTCOMES, ERRS = set(PROPS["outcome"]["enum"]), set(PROPS["err"]["enum"])
UNREGISTERED = "obs.unregistered"
OVERFLOW = "obs.overflow"
# Schema caps: counts maxProperties 1000, hist maxProperties 200, drops maxProperties 16.
# Exact identities stop at these limits; remaining events go to explicit aggregates.
MAX_COUNT_KEYS = 900
MAX_HIST_CODES = 199
MAX_WINDOW_KEYS = 900
DROP_KEYS = {"below_level", "sampled", "burst", "queue_full", "write_error", "invalid"}
CORR = re.compile(PROPS["corr"]["pattern"])
BUCKETS = (1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000)  # ms, then +inf


def utc(t):
    d = datetime.datetime.fromtimestamp(t, datetime.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def new_corr():
    return "r_" + secrets.token_hex(8)


def fingerprint(exc):
    """Type and code location only. str(exc) is never read: messages carry user data."""
    frames = [f"{f.f_globals.get('__name__')}:{f.f_code.co_name}" for f, _ in traceback.walk_tb(exc.__traceback__)]
    return hashlib.sha256("|".join([type(exc).__name__, *frames[-3:]]).encode()).hexdigest()[:12]


MASKS = (re.compile(r"(?i)\b(pass\w*|secret|token|key|auth\w*|cookie|otp|pin|iban)\b\s*[:=]?\s*\S+(\s+\S+)?"),
         re.compile(r"\S+@\S+"), re.compile(r"\S*\d[\d .,-]{2,}\d\S*"), re.compile(r"[A-Za-z0-9+/_=.-]{20,}"))


def debug_note(text, env, stream=None):
    """Developer aid, not logging: needs OBLOG_DEBUG=1, a local/dev env and an interactive terminal,
    so it cannot end up in a service's stderr file. Masking is best effort; that is why it is never stored."""
    stream = stream or sys.stderr
    if os.environ.get("OBLOG_DEBUG") != "1" or env not in ("local", "dev") or not stream.isatty():
        return False
    text = "".join(c if c.isprintable() else " " for c in str(text)[:2000])
    for mask in MASKS:
        text = mask.sub("[masked]", text)
    stream.write(f"debug: {text[:160]}\n")
    return True


class Logger:
    """event() never blocks, never raises, never does I/O. drain() runs on a worker."""

    def __init__(self, path, registry, *, comp, ver, build, env, enabled=True, level="info",
                 max_bytes=1_000_000, files=4, queue_size=1000, burst=5, window_s=60,
                 ok_sample=1, snapshot_s=60, clock=time.time, mono=time.monotonic):
        self.path, self.registry, self.enabled = pathlib.Path(path), registry if isinstance(registry, dict) else {}, enabled
        self.level, self.max_bytes, self.files = LEVELS[level], max_bytes, max(1, files)
        self.burst, self.window_s, self.ok_sample, self.snapshot_s = burst, window_s, ok_sample, snapshot_s
        self.clock, self.mono, self.q = clock, mono, queue.Queue(max(1, queue_size))
        self.static = {"v": 1, "comp": comp, "ver": ver, "build": build, "env": env, "boot": "b_" + secrets.token_hex(6)}
        self.since, self.last_snap = utc(clock()), mono()
        self.offered, self.written = 0, 0
        self.counts, self.drops, self.hist = collections.Counter(), collections.Counter(), {}
        self._count_keys = self._hist_codes = self._window_keys = 0
        self.ctx_rejected = self.corr_missing = 0
        self.windows, self.lock, self.fd, self.size = {}, threading.Lock(), None, 0
        self.stop = threading.Event()
        self.thread = None

    # ---- hot path
    def event(self, code, outcome="ok", *, corr=None, dur_ms=None, err=None, exc=None, retry=None, ctx=None):
        if not self.enabled:
            return
        try:
            with self.lock:
                self.offered += 1
                reason = self._offer(code, outcome, corr, dur_ms, err, exc, retry, ctx or {})
                if reason:
                    self.drops[reason] += 1
        except Exception:
            self.drops["invalid"] += 1  # a logging defect must not break the caller

    def _count(self, code, outcome, err):
        key = f"{code}|{outcome}|{err or '-'}"
        if key in self.counts:
            self.counts[key] += 1
        elif code != OVERFLOW and self._count_keys < MAX_COUNT_KEYS:
            self.counts[key] = 1
            self._count_keys += 1
        else:
            okey = f"{OVERFLOW}|{outcome}|{err or '-'}"
            self.counts[okey] = self.counts.get(okey, 0) + 1

    def _offer(self, code, outcome, corr, dur_ms, err, exc, retry, ctx):
        # Bad metadata is replaced or removed and counted. The event itself survives, so a
        # typo in instrumentation cannot hide a real failure.
        spec = self.registry.get(code) if isinstance(code, str) else None
        if spec is None:
            code, spec = UNREGISTERED, {"sev": "warn", "ctx": {}}
        if not (isinstance(outcome, str) and outcome in OUTCOMES):
            outcome, self.ctx_rejected = "error", self.ctx_rejected + 1
        if err is not None and not (isinstance(err, str) and err in ERRS):
            err, self.ctx_rejected = "bug", self.ctx_rejected + 1
        if not isinstance(ctx, dict):
            ctx, self.ctx_rejected = {}, self.ctx_rejected + 1
        good = {k: v for k, v in ctx.items() if self._ctx_ok(spec["ctx"].get(k), v)}
        self.ctx_rejected += len(ctx) - len(good)
        ctx = good
        if dur_ms is not None and not (type(dur_ms) in (int, float) and 0 <= dur_ms <= 86_400_000):
            dur_ms, self.ctx_rejected = None, self.ctx_rejected + 1
        if retry is not None and not (type(retry) is int and 0 <= retry <= 20):
            retry, self.ctx_rejected = None, self.ctx_rejected + 1
        corr = corr if isinstance(corr, str) and CORR.fullmatch(corr) else None
        self.corr_missing += corr is None and spec.get("corr") is True
        # Count before sampling, so rates stay exact whatever is dropped later.
        self._count(code, outcome, err)
        if dur_ms is not None:
            row = self.hist.get(code) if code != OVERFLOW else None
            if row is None and code != OVERFLOW and self._hist_codes < MAX_HIST_CODES:
                row = self.hist[code] = [0] * (len(BUCKETS) + 1)
                self._hist_codes += 1
            if row is None:
                row = self.hist.setdefault(OVERFLOW, [0] * (len(BUCKETS) + 1))
            row[next((i for i, b in enumerate(BUCKETS) if dur_ms <= b), len(BUCKETS))] += 1
        bad = outcome != "ok"
        sev = "error" if bad and LEVELS[spec["sev"]] < LEVELS["error"] else spec["sev"]
        if LEVELS[sev] < self.level:
            return "below_level"
        if not bad and self.ok_sample > 1:  # whole requests are kept or dropped together
            key = int(corr[2:], 16) if corr else self.offered
            if key % self.ok_sample:
                return "sampled"
        now, key = self.mono(), (code, outcome, err)
        if key not in self.windows:
            if code != OVERFLOW and self._window_keys < MAX_WINDOW_KEYS:
                self._window_keys += 1
            else:
                key = (OVERFLOW, outcome, err)
        start, n = self.windows.get(key, (now, 0))
        if now - start >= self.window_s:
            start, n = now, 0
        self.windows[key] = (start, n + 1)
        if n >= self.burst:
            return "burst"
        if not bad and self.q.qsize() >= self.q.maxsize * 0.8:
            return "queue_full"  # last 20% is reserved for failures
        record = {**self.static, "ts": utc(self.clock()), "sev": sev, "code": code, "outcome": outcome}
        for name, value in (("corr", corr), ("dur_ms", dur_ms), ("err", err), ("retry", retry), ("ctx", dict(ctx) or None)):
            if value is not None:
                record[name] = value
        if exc is not None:
            record["fp"] = fingerprint(exc)
        try:
            self.q.put_nowait(record)
        except queue.Full:
            return "queue_full"

    @staticmethod
    def _ctx_ok(rule, value):
        if isinstance(rule, dict):
            return type(value) in (int, float) and rule["min"] <= value <= rule["max"]
        if rule == "bool":
            return type(value) is bool
        return isinstance(rule, list) and isinstance(value, str) and value in rule

    # ---- worker
    def drain(self, final=False):
        if not self.enabled:
            return 0
        batch = []
        while len(batch) < 500:
            try:
                batch.append(self.q.get_nowait())
            except queue.Empty:
                break
        if batch and not self._write(batch):
            with self.lock:
                self.drops["write_error"] += len(batch)
        elif batch:
            self.written += len(batch)
        if final or self.mono() - self.last_snap >= self.snapshot_s:
            with self.lock:
                snap = {"since": self.since, "counts": dict(self.counts), "drops": dict(self.drops),
                        "final": final, "ctx_rejected": self.ctx_rejected, "corr_missing": self.corr_missing,
                        "hist": {k: list(v) for k, v in self.hist.items()}}
            # Cumulative since boot: a lost snapshot is repaired by the next one.
            if self._write([{**self.static, "ts": utc(self.clock()), "sev": "info", "code": "obs.snapshot", "outcome": "ok", "snap": snap}]):
                self.last_snap = self.mono()
        return len(batch)

    def _write(self, records):
        data = b"".join(json.dumps(r, separators=(",", ":"), allow_nan=False).encode() + b"\n" for r in records)
        try:
            if self.fd is not None and self.size + len(data) > self.max_bytes:
                self._rotate()
            if self.fd is None:
                self.fd = os.open(self.path, os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
                self.size = os.fstat(self.fd).st_size
                if self.size and os.pread(self.fd, 1, self.size - 1) != b"\n":
                    data = b"\n" + data  # seal a line torn by a crash or full disk
            self.size += len(data)
            while data:
                data = data[self._os_write(self.fd, data):]
            return True
        except OSError:
            if self.fd is not None:
                os.close(self.fd)
                self.fd = None
            return False

    _os_write = staticmethod(os.write)

    def _rotate(self):
        os.close(self.fd)
        self.fd = None
        if self.files <= 1:
            os.unlink(self.path)
            return
        for i in range(self.files - 1, 0, -1):
            src = self.path if i == 1 else self.path.with_name(f"{self.path.name}.{i - 1}")
            if src.exists():
                os.replace(src, self.path.with_name(f"{self.path.name}.{i}"))

    def start(self, interval_s=0.5):
        def loop():
            while not self.stop.wait(interval_s):
                self.drain()
        self.thread = threading.Thread(target=loop, daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=2)
        while self.drain():
            pass
        self.drain(final=True)
        if self.fd is not None:
            os.close(self.fd)
            self.fd = None


# ---- diagnostics: deterministic, local, read-only
ACTIONS = {
    "timeout": "Compare the duration histogram with the configured timeout; check dependency health.",
    "unavailable": "Check the dependency's health endpoint and whether its host was asleep.",
    "rate_limited": "Check caller concurrency and backoff before raising any limit.",
    "resource": "Check disk, memory and queue depth at the listed times.",
    "auth": "Check credential expiry and scope. Do not log or print the credential.",
}
DEFAULT_ACTION = "No known signature: reproduce from the cited lines before proposing a cause."


def quantile(row, q):
    """Upper bound of the bucket holding the q-quantile; None means above the last bound."""
    need, seen = q * sum(row), 0
    for i, n in enumerate(row):
        seen += n
        if n and seen >= need:
            return BUCKETS[i] if i < len(BUCKETS) else None


def _parse_counts(raw, registry):
    counts, totals = {}, collections.Counter()
    for key, n in raw.items():
        if not isinstance(key, str) or type(n) is not int or n < 0:
            return None, None
        parts = key.split("|")
        if len(parts) != 3:
            return None, None
        code, outcome, err = parts
        if code not in registry or outcome not in OUTCOMES or not (err == "-" or err in ERRS):
            return None, None
        counts[(code, outcome, err)] = n
        totals[code] += n
    return counts, totals


def _parse_hist(raw, totals, registry):
    hist = {}
    for code, row in raw.items():
        if code not in registry or not isinstance(row, list) or len(row) != len(BUCKETS) + 1:
            return None
        if not all(type(n) is int and n >= 0 for n in row):
            return None
        if sum(row) > totals.get(code, 0):
            return None
        hist[code] = list(row)
    return hist


def _snap_view(rec, no, registry):
    snap = rec["snap"]
    if not isinstance(snap, dict):
        return None
    counts, by_code = _parse_counts(snap["counts"], registry)
    if counts is None:
        return None
    hist = _parse_hist(snap["hist"], by_code, registry)
    if hist is None:
        return None
    drops = snap["drops"]
    if not isinstance(drops, dict) or any(k not in DROP_KEYS or type(v) is not int or v < 0 for k, v in drops.items()):
        return None
    return {"line": no, "ts": rec["ts"], "ver": rec["ver"], "final": snap["final"],
            "counts": counts, "totals": by_code, "hist": hist, "drops": dict(drops),
            "ctx_rejected": snap["ctx_rejected"], "corr_missing": snap["corr_missing"]}


def _nondecreasing(prev, cur):
    if prev["ver"] != cur["ver"]:
        return False
    for key in set(prev["counts"]) | set(cur["counts"]):
        if cur["counts"].get(key, 0) < prev["counts"].get(key, 0):
            return False
    for key in ("drops",):
        if any(cur[key].get(k, 0) < v for k, v in prev[key].items()):
            return False
    for key in ("ctx_rejected", "corr_missing"):
        if cur[key] < prev[key]:
            return False
    for code in set(prev["hist"]) | set(cur["hist"]):
        zero = [0] * (len(BUCKETS) + 1)
        a, b = prev["hist"].get(code, zero), cur["hist"].get(code, zero)
        if any(y < x for x, y in zip(a, b)):
            return False
    return True


def summarize(lines, registry):
    """Every number in the result is counted from `lines`; nothing is inferred.
    A final snapshot counts as exact only when its boot is internally consistent, no
    event of that boot lies after it, every same-version boot is equally complete, and
    the log has no malformed or unknown-version line. Otherwise counts and totals are lower bounds."""
    malformed = unregistered = unsupported = 0
    base = registry if isinstance(registry, dict) else {}
    registry = {**base, "obs.snapshot": {}, UNREGISTERED: {}, OVERFLOW: {}}
    boots, stamps = {}, []
    for no, line in enumerate(lines, 1):
        if not line.strip():
            continue
        try:
            rec = json.loads(line)
        except (ValueError, RecursionError):
            malformed += 1
            continue
        if isinstance(rec, dict) and type(rec.get("v")) is int and rec["v"] != 1:
            unsupported += 1  # written by a newer or older producer: say so, do not guess
            continue
        if minischema.errors(rec, SCHEMA):
            malformed += 1
            continue
        if rec["code"] not in registry:
            unregistered += 1
            continue
        stamps.append(rec["ts"])
        boot = boots.setdefault(rec["boot"], {"snaps": [], "events": [], "meta": set()})
        boot["meta"].add((rec["ver"], rec["comp"], rec["env"]))
        if "snap" in rec:
            boot["snaps"].append((no, rec))
        else:
            boot["events"].append((no, rec))
    counts, totals, exact_flags, evidence = collections.Counter(), collections.Counter(), {}, {}
    ver_incomplete, code_incomplete = {}, {}
    drops, hist = collections.Counter(), {}
    ctx_rejected = corr_missing = 0
    for boot in boots.values():
        snaps, bad_snap = [], False
        for no, rec in boot["snaps"]:
            view = _snap_view(rec, no, registry)
            if view is None:
                malformed += 1  # semantically broken snapshot: safe to count, never quote
                bad_snap = True
            else:
                snaps.append(view)
        snaps.sort(key=lambda v: (v["ts"], v["line"]))
        contradiction = bad_snap or len(boot["meta"]) > 1
        for prev, cur in zip(snaps, snaps[1:]):
            if not _nondecreasing(prev, cur) or prev["final"]:
                contradiction = True
        last = snaps[-1] if snaps else None
        obs_all, obs_total, ev_lines = collections.Counter(), collections.Counter(), {}
        for no, rec in boot["events"]:
            key = (rec["ver"], rec["code"], rec["outcome"], rec.get("err", "-"))
            obs_all[key] += 1
            obs_total[(key[0], key[1])] += 1
            if rec["outcome"] != "ok":
                ev_lines.setdefault(key, []).append((no, rec))
        snap_all, snap_total = collections.Counter(), collections.Counter()
        explicit_codes, overflow_sigs = set(), collections.Counter()
        if last is not None:
            for (code, outcome, err), n in last["counts"].items():
                snap_all[(last["ver"], code, outcome, err)] += n
                snap_total[(last["ver"], code)] += n
                explicit_codes.add(code)
                if code == OVERFLOW:
                    overflow_sigs[(outcome, err)] += n
            drops.update(last["drops"])
            ctx_rejected += last["ctx_rejected"]
            corr_missing += last["corr_missing"]
            for code, row in last["hist"].items():
                old = hist.get((last["ver"], code), [0] * len(row))
                hist[(last["ver"], code)] = [a + b for a, b in zip(old, row)]
        # A snapshot is complete only if it is final, consistent, and no event of this boot
        # follows it (time, then writer order within the same millisecond).
        consistent = bool(last is not None and last["final"] and not contradiction and len(boot["meta"]) == 1)
        if consistent:
            pos = (last["ts"], last["line"])
            if any((rec["ts"], no) > pos for no, rec in boot["events"]):
                consistent = False
        # Version-level completeness: every boot seen for a version must be complete,
        # even one that only observed successes or other signatures. Overflow aggregates
        # may cover unmatched observed signatures, but never explicit-code conflicts.
        version_covered = consistent
        if version_covered:
            deficit = collections.Counter()
            for sig, n in obs_all.items():
                v, code, outcome, err = sig
                if v != last["ver"]:
                    version_covered = False
                    break
                short = n - snap_all.get(sig, 0)
                if short > 0:
                    if code in explicit_codes or code == OVERFLOW:
                        version_covered = False
                        break
                    deficit[(outcome, err)] += short
            if version_covered and any(d > overflow_sigs.get(k, 0) for k, d in deficit.items()):
                version_covered = False
        for v, _comp, _env in boot["meta"]:
            if not version_covered or last is None or last["ver"] != v:
                ver_incomplete[v] = True
        for v, code in set(obs_total) | set(snap_total):
            good = bool(consistent and last is not None and v == last["ver"])
            if good and obs_total.get((v, code), 0) > 0:
                if code not in explicit_codes and code != OVERFLOW:
                    good = False  # only an overflow aggregate may cover this identity
                else:
                    for sig, n in obs_all.items():
                        if sig[0] == v and sig[1] == code and n > snap_all.get(sig, 0):
                            good = False
                            break
            if not good:
                code_incomplete[(v, code)] = True
        sig_max = collections.Counter()
        for sig in set(obs_all) | set(snap_all):
            v, code, outcome, err = sig
            n = max(obs_all.get(sig, 0), snap_all.get(sig, 0))
            if n:
                sig_max[(v, code)] += n
                if outcome != "ok":
                    counts[sig] += n
                    ok = consistent and obs_all.get(sig, 0) <= snap_all.get(sig, 0)
                    exact_flags[sig] = exact_flags.get(sig, True) and ok
        for key in set(obs_total) | set(snap_total) | set(sig_max):
            totals[key] += max(obs_total.get(key, 0), snap_total.get(key, 0), sig_max.get(key, 0))
        for key, rows in ev_lines.items():
            evidence.setdefault(key, []).extend(rows)
    lost = drops["queue_full"] + drops["write_error"] + drops["invalid"]
    window_exact = malformed == 0 and unsupported == 0
    findings = []
    for key in sorted(counts):
        ver, code, outcome, err = key
        seen, total, count = evidence.get(key, []), totals.get((ver, code)), counts[key]
        version_ok = not ver_incomplete.get(ver, False)
        exact = exact_flags.get(key, False) and version_ok and window_exact
        total_exact = version_ok and window_exact and not code_incomplete.get((ver, code), False)
        confidence = "low" if count < 5 else "medium" if lost or malformed or unsupported or not exact or not total_exact or count < 30 else "high"
        findings.append({
            "signature": f"{code}|{outcome}|{err}", "ver": ver, "count": count, "total": total,
            "count_is": "exact" if exact else "lower_bound",
            "total_is": "exact" if total_exact else "lower_bound",
            "severity": max((r["sev"] for _, r in seen), key=LEVELS.get, default="error"), "cause": "UNKNOWN until reproduced",
            "first": seen[0][1]["ts"] if seen else None, "last": seen[-1][1]["ts"] if seen else None,
            "evidence_lines": [no for no, _ in seen[:3]], "fingerprints": sorted({r["fp"] for _, r in seen if "fp" in r})[:5],
            "confidence": confidence, "action": ACTIONS.get(err, DEFAULT_ACTION)})
    latency = [{"ver": v, "code": c, "n": sum(row), "p50_le_ms": quantile(row, 0.5), "p95_le_ms": quantile(row, 0.95)}
               for (v, c), row in sorted(hist.items())]
    return {"latency": latency, "window": {"first": min(stamps, default=None), "last": max(stamps, default=None)},
            "malformed": malformed, "unsupported_version": unsupported, "unregistered": unregistered, "boots": len(boots),
            "ctx_rejected": ctx_rejected, "corr_missing": corr_missing,
            "drops": dict(drops), "findings": findings}


def check_claims(claims, report):
    """Claims are {signature, ver, field, value}. Returns those the report does not contain.
    A numeric count/total claim is rejected while that value is only a lower bound.
    Prose is rendered from checked claims; scanning free text for numbers is not proof."""
    index = {(f["signature"], f["ver"]): f for f in report["findings"]}
    out = []
    for c in claims:
        f = index.get((c.get("signature"), c.get("ver")))
        field = c.get("field")
        if f is None or field not in f or f[field] != c.get("value"):
            out.append(c)
        elif field in ("count", "total") and f.get(field + "_is") != "exact":
            out.append(c)
    return out


def wilson(k, n, z=1.96):
    p, d = k / n, 1 + z * z / n
    mid, half = (p + z * z / (2 * n)) / d, z * ((p * (1 - p) + z * z / (4 * n)) / n) ** 0.5 / d
    return mid - half, mid + half


def compare(k_before, n_before, k_after, n_after, min_n=100, *, exact=True):
    """Before/after failure rates. Says so when the evidence cannot decide.
    Pass exact=False when either count or denominator is only a lower bound."""
    if not exact or min(n_before, n_after) < min_n:
        return "INSUFFICIENT_DATA"
    (lo_b, hi_b), (lo_a, hi_a) = wilson(k_before, n_before), wilson(k_after, n_after)
    return "IMPROVED" if hi_a < lo_b else "REGRESSED" if lo_a > hi_b else "NO_EVIDENCE_OF_CHANGE"
