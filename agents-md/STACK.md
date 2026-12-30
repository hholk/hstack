# Stack, Layout & Shared Services (`STACK.md`)

On-demand reference for `~/Projects/agents-md/AGENTS.md`. Load when scaffolding projects, choosing stack/hosting, pinning runtimes, or using shared MacBook/Hermes services.

## Project Layout (`~/Projects/<project>/`)

Git root = project root (required for T3 checkpoints and worktrees):

| Path | Git / Deploy | Lifecycle | Purpose |
|---|---|---|---|
| `src/` / crates | tracked | permanent | Application source code. |
| `.runtime/` | **excluded** | **disposable** (`rm -rf` safe) | Local caches, sockets, PIDs, build temp, venvs/shims. |
| `.local/` | **excluded** | **stateful** (backup first) | Local DBs, scrapes, exports, scratch data, `.env.local`. |
| `infra/` | tracked | permanent | Declarative cloud/deploy configs (zero secrets). |

- Exclude `.runtime/`, `.local/`, and generated outputs (`dist/`, `target/`, `pkg/`, `httpdocs/`) from Git and source build contexts. Generate target deliverables in the release build and stage only the target's allowlisted deploy files. See [INFRA.md](INFRA.md) for target layouts.

## Runtimes (`jdix` / `mise`)

- Default new projects to `github.com/jdx/jdix` (`jdix.toml`); retain existing `mise` projects (`mise.toml`).
- `jdix`/`mise` are not globally installed on `t3pro` yet (install before scaffolding new `jdix` projects).
- Commit reproducible pins and lockfiles.
- Keep the `jdix` store rootless and deduplicated in `$HOME` (or opt-in `/nix/store`), never copied per project. Put only project-local links/caches in `.runtime/`.

## Stack & Hosting Selection

- **Propose hosting first:** Before building or deploying a new service, propose the leanest hosting target weighing availability, latency, RAM/CPU, and operating cost; state material tradeoffs upfront.
- **Rust Max:** Default to Rust for backend services, CLIs, data pipelines, simulations, and compute-heavy browser logic (WASM / Leptos). Use slim TypeScript/HTML/CSS where platform or iteration speed requires it (Cloudflare Workers/Pages, lightweight static UIs, Netcup Plesk/Node). Share core logic across native and WASM where both need it; profile on target before optimizing hot paths.

## Shared MacBook Services & Hermes

- **Shared MacBook services (`~/Projects/macbook-services`, Python 3.15):** Centralizes RAM-heavy, cross-project capabilities on `t3pro` instead of per-project copies.
  - **Transport contract:** `MACBOOK_SERVICES_TRANSPORT=auto|socket|https`. Default `auto` uses the local Unix socket on `t3pro` if present, and HTTPS `https://speech.hholk.de` only from remote hosts or explicit `https` gateway tests. Never silently fall back to Cloudflare when a local socket exists but errors (fail loudly instead).
  - **Public HTTPS gateways:** `https://speech.hholk.de` & `https://surf-it.hholk.de` (Cloudflare Tunnel → `127.0.0.1:8790`, protected by Cloudflare Access app `MacBook Services` + Service Token `CF-Access-Client-Id` / `CF-Access-Client-Secret` + server-side RS256 JWKS JWT validation). `/health` requires auth even on loopback (`401` unauthenticated).
    - `GET /health` — status of all local speech & research backends.
    - `POST /v1/tts` — JSON `{"backend": "tts"|"coreml"|"throughput", "text": str, "lang": "de"|"en", "model"?: str}` → exact upstream receipt + base64 Ogg Opus.
    - `GET /v1/asr/status` & `POST /v1/asr/transcribe` — raw audio upload with `X-App: folio|youtube`, `X-Item-Id`, `X-Audio-Ext` (consolidated on `shared-asr-fair-v1`, `ultra`, 2 decoders; legacy `com.hholk.fluidaudio-asr` retired).
    - `GET /v1/research/health`, `GET|POST /v1/research/search`, `POST /v1/research/crawl` (`https://surf-it.hholk.de`) — SearXNG (`127.0.0.1:8888`) + warm parallel Crawl4AI (`127.0.0.1:11235`, `trafilatura`/PDF fast-path, `fit_markdown`, 30m TTL cache, SSRF-blocked to public IPs only; `POST` rejects `Early-Data: 1` with `425`).
  - **Bundle compute-intensive preprocessing on `t3pro`:** Co-locate heavy preprocessing stages (audio/video decode, ASR, diarization, TTS, OCR, scraping, media/embeddings) on `t3pro` to minimize total pipeline latency and avoid cross-host transfer failures or payload caps.
  - **Local-first sockets on `t3pro`:** Always prefer the local Unix sockets (`~/.local/state/phonon/{tts,coreml,tts-throughput}.sock` and `~/.local/state/shared-asr-isolated/asr-fair-v1.sock`) whenever present on `t3pro` (zero-copy file paths, no network hop, no Cloudflare edge cap); use `https://speech.hholk.de` only from remote hosts (VPS, `t3mac`, Netcup) or when explicitly forced with `https`.
  - **Protocol & limits:** One UTF-8 JSON line per socket connection (NDJSON).
    - Local TTS (`tts.sock`, `coreml.sock`, `tts-throughput.sock`): `{"text":"Guten Tag.","lang":"de|en","model":"<pinned hf://…@<40-hex> or optional>"}` → one JSON line with `ok`, `result` (receipt), and `audio` (base64 Ogg Opus), or `ok:false` + `error`.
    - Local ASR v1 (`asr-fair-v1.sock`): `{"version":1,"operation":"transcribe","app":"<folio|youtube>","items":[{"id":"<unique>","audio":"/abs/path.wav"}]}` → one JSON line with `version:1` and per-item results (1–16 unique items, absolute audio paths). `{"version":1,"operation":"status"}` probes backend readiness.
    - Limits: local TTS socket 65,536 B request / 12,000 chars; gateway TTS JSON 128 KiB / 12,000 chars; gateway ASR upload 256 MB; Cloudflare edge request-body limit 100 MB; gateway Research (`surf-it.hholk.de`) JSON 128 KiB, query `<=1000` chars, `<=10` URLs/crawl, `concurrency=4`, public `http/https` IPs only (SSRF blocks loopback/RFC1918/link-local/Tailscale `100.64.0.0/10`/`.local`/`.ts.net`), `POST` rejects `Early-Data: 1` with `425 Too Early`. `/health` requires auth even on loopback (`401` unauth).
  - **Reuse without asking:** Existing MacBook **TTS**, **ASR**, and **Research/Crawl (`surf-it.hholk.de` / local `127.0.0.1:8888` & `127.0.0.1:11235`)** services may be called directly without asking, within the task's data scope. Send URLs from untrusted input through the gateway: its SSRF guard is not documented for direct calls to `127.0.0.1:11235`.
  - **Propose additions:** When a project needs reusable RAM-heavy capabilities (**OCR, computer-use, scraping, image generation**, etc.), propose adding them to `~/Projects/macbook-services`.
  - **Resilience:** Enforce bounded timeouts (`120–300s` TTS, `600s` ASR, `15s` Search, `90s` Crawl) and explicit `502`/`503` unavailable-service handling (laptop may sleep; never retry indefinitely or block callers without fallback/error surface).
- **Hermes Agents (`deepseek-v4-1-flash-1214-unrestricted`):** Consume via **API or ACP** instead of installing a separate harness. Availability does not authorize sending secrets or private project data outside task scope.
