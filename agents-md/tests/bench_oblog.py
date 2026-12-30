"""Synthetic matched load: identical work with logging off, off again (noise), on, and in a failure storm.
Work is a fixed hash loop, not a real service. CPU includes the log worker thread."""
import hashlib, json, pathlib, statistics, sys, tempfile, time

ROOT = pathlib.Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "reference")); sys.dont_write_bytecode = True
import oblog  # noqa: E402

REG = json.loads((ROOT / "contracts/example-event-registry.json").read_text())
DATA, N, ROUNDS = b"x" * 400_000, 1500, 6
VARIANTS = {"off": (False, "ok"), "off_again": (False, "ok"), "on_normal": (True, "ok"), "on_storm": (True, "error")}


def once(enabled, outcome, path):
    log = oblog.Logger(path, REG, comp="svc", ver="1", build="d867dae", env="test", enabled=enabled, ok_sample=20, snapshot_s=1)
    log.start(0.05)
    lat, cpu = [], time.process_time()
    for _ in range(N):
        t = time.perf_counter_ns(); hashlib.sha256(DATA).digest()
        log.event("http.request", outcome, corr=oblog.new_corr(), dur_ms=1, err=None if outcome == "ok" else "unavailable", ctx={"route": "search", "status": 200})
        lat.append(time.perf_counter_ns() - t)
    log.close(); cpu = (time.process_time() - cpu) * 1e6 / N
    size = path.stat().st_size if path.exists() else 0
    if enabled and outcome != "ok":
        assert oblog.summarize(path.read_text().splitlines(), REG)["findings"][0]["count"] == N, "storm count is not exact"
    return lat, cpu, size


with tempfile.TemporaryDirectory() as d:
    lat, cpu, disk, k = {v: [] for v in VARIANTS}, {v: [] for v in VARIANTS}, {}, 0
    for r in range(ROUNDS):
        for v in list(VARIANTS)[r % 4:] + list(VARIANTS)[:r % 4]:  # rotate order to cancel drift
            k += 1; a, c, disk[v] = once(*VARIANTS[v], pathlib.Path(d) / str(k)); lat[v] += a; cpu[v].append(c)
print(f"n={N * ROUNDS} requests per variant")
for v in VARIANTS:
    q = statistics.quantiles(lat[v], n=100)
    print(f"{v:10} p50={q[49]/1000:7.1f}us p95={q[94]/1000:7.1f}us  cpu/request median={statistics.median(cpu[v]):6.1f}us range={min(cpu[v]):.1f}-{max(cpu[v]):.1f}  disk={disk[v]} B per {N} requests")
