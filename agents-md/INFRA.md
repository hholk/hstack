# Infrastructure & Deployment Reference (`INFRA.md`)

On-demand operational reference for `~/Projects/agents-md/AGENTS.md`. Load before provisioning, deploying, cross-building, exposing endpoints, or modifying DNS/Access. Private inventory: do not copy hostnames, addresses or paths into public repositories or issues.

## Canonical Cross-Connection Standard (Fixed Defaults)

Do not invent ad-hoc tunnels or mix transports. Use the single most robust path per purpose:

| Purpose | Standard Transport | Rule |
|---|---|---|
| **Production / general operation** (web UIs, APIs, webhooks, QNAP S3 `https://s3.hholk.de`) | **Cloudflare Tunnel** (`cloudflared` / `vps-cloudflared@.service`) | Free-Tier edge TLS with zero inbound firewall ports. Use Cloudflare Access for protected web apps and bucket-scoped S3 credentials with SigV4 for QNAP. |
| **Internal tools** | **Loopback or Tailscale** | No Cloudflare route needed. Publish only what outside users need; leave existing routes as they are. |
| **Dev mode & direct internal links** (local services, ad-hoc admin, direct S3 fallback) | **Tailscale** (Tailnet IP / `tailscale0` / `ts-serve-local`) | Useful in dev and for private direct links, but avoid as a sole production dependency (clients may require periodic re-auth). Known exception: the VPS → QNAP leg behind `s3.hholk.de`; monitor it through backup success. |
| **Admin shell & deploy transfers** | **SSH** (`ssh v60346`, `ssh stitchcraft-netcup`) | Deterministic and scriptable. An agent may start an approved deploy script; T3/ACP must not be the transport for the artifact. |
| **Interactive dev & cross-machine agent delegation** | **T3 Code** (`t3mac`, `t3pro` via `t3_environment_links` / `t3_thread_handoff`) | Lightweight dev/orchestration layer (easier than raw ACP). **Dev only** — never a production service transport. |

## Host Topology

| Machine | T3 Name (Dev) | Tailscale / SSH | Role |
|---|---|---|---|
| **1blu VPS** | — | `henrik-control` (`100.127.136.15`) / `ssh v60346` | Primary low-overhead Linux x86-64 host (`systemd`, `vps-cloudflared@.service`). |
| **Mac Mini** | `t3mac` | `mac-mini-von-henrik` (`100.65.16.58`) | Always-on local macOS host (except OS updates) for persistent local services & tunnels. |
| **MacBook Pro** | `t3pro` | `macbook-pro-von-henrik` (`100.85.27.11`) | Heavy compute, ML, shared TTS/ASR (`~/Projects/macbook-services`), batch pipelines (may sleep). |
| **QNAP NAS** | — | `datengarage-1` (`100.90.62.67`) | S3 object storage (`:8010`) & internal services (e.g. Trilium `:8088`). |
| **Netcup Web4000** | — | `ssh stitchcraft-netcup` (Plesk + Passenger) | Static, PHP, or Node.js web frontends only. |

## 1blu VPS (`ssh v60346` / `v60346.1blu.de`)

- **Runtime:** Native Linux x86-64 binaries managed as `systemd` units (avoid container overhead). Bind internal-only listeners to loopback; add `tailscale0` (`100.127.136.15:<port>`) only when another host needs them; never `0.0.0.0`.
- **Release layout:** Atomic symlink swap `/opt/<app>/current -> releases/<sha12>`; keep persistent state outside releases in `/var/lib/<app>`.
- **Cross-build from macOS:** Apple Container (`container run --platform linux/amd64 --rosetta ... docker.io/library/rust:1-bookworm`), build `--release --locked`, verify ELF x86-64.
- **Deploy & rollback:** Stage with `SHA256SUMS`, verify checksums, swap `current`, restart `systemd` unit, run health probes, and roll back automatically on failure.
- **Tunnels:** Existing documented VPS routes (`vps-cloudflared@trilium.service` for S3, the vault and other services, and `vps-cloudflared@mail.service` for mail) are preserved; see the referenced entries below and in [SECRETS.md](SECRETS.md). For a new service, use only the approved existing architecture, preferring loopback or Tailscale when no public route is needed.

## Mac Mini (`t3mac` · `100.65.16.58`)

- Always-on local macOS host except during OS updates.
- Configure persistent services (`launchd`) for automatic restart recovery after reboots/updates.

## MacBook Pro (`t3pro` · `100.85.27.11`)

- Heavy compute, ML, batch pipelines, backups, and shared services (`~/Projects/macbook-services`, Python 3.15).
- **Active LaunchAgents:** `com.hholk.phonon-coreml`, `com.hholk.phonon-tts`, `com.hholk.phonon-tts-throughput`, `com.hholk.shared-asr-fair-v1` (legacy `com.hholk.fluidaudio-asr` retired), `com.hholk.local-searxng` (`127.0.0.1:8888`), `com.hholk.local-crawl4ai` (`127.0.0.1:11235`), `com.hholk.macbook-services-gateway` (`127.0.0.1:8790`, RS256 JWKS validation of `Cf-Access-Jwt-Assertion`), and `com.hholk.macbook-services-tunnel` (named tunnel `macbook-services`, ID `18cf696b-9142-4d22-8aec-321bdc7970dc`, `~/.cloudflared/macbook-services.yml`, `--post-quantum` with `X25519MLKEM768`).
- **Public endpoints:** `https://speech.hholk.de` (TTS/ASR) and `https://surf-it.hholk.de` (SearXNG search + warm Crawl4AI with SSRF guard) protected by Cloudflare Access app `MacBook Services` (owner `ADMIN_EMAIL` + Service Token `macbook-services-clients`). Use Tailscale (`ts-serve-local <port>` or Tailnet IP) for dev and direct internal access. Callers on VPS/Netcup/Mac Mini must enforce bounded timeouts and graceful degradation (laptop may sleep).

## QNAP NAS (`datengarage-1` · `100.90.62.67`)

- **S3 Endpoint (QuObjects):** Default for general operation is **`https://s3.hholk.de`** (`AWS_DEFAULT_REGION=us-east-1`, Cloudflare Tunnel/TLS).
- **Public S3 origin:** The existing 1blu `vps-cloudflared@trilium.service` connects directly to `https://100.90.62.67:8010`. The S3 ingress rule uses `originServerName: hholk.myqnapcloud.com`, `caPool: /etc/vps-cloudflared/qnap-s3-ca.pem`, and `noTLSVerify: false`. Preserve the client Host and path for SigV4. For a public `502`, check the connector log and verify the private QNAP HTTPS endpoint using that CA. Folio reaches QNAP directly over Tailscale.
- **Dev / direct Tailscale fallback:** `https://100.90.62.67:8010` — requires validating against the private QNAP root CA (`hholk QNAP Internal Root CA 2026`, e.g. `AWS_CA_BUNDLE=/opt/folio-reader/qnap-ca.pem` on VPS); never disable TLS verification.
- **Bucket isolation:** Give each new client/service its **own dedicated QNAP S3 bucket** with scoped credentials (legacy services like Folio may still use a shared bucket + prefix such as `agents` / `vps/reader`). In QNAP QuObjects, S3 keys are scoped per Storage Space (`<StorageSpace>:<keyId>`), so provisioning a project-isolated service user requires QTS administrator access (the non-admin host keys in `hholk/grokbot` only cover their existing shared Storage Space).
- **Project backups:** Schedule them to `https://s3.hholk.de`. Use a project-dedicated bucket, scoped credentials, and client-side encryption. Cloudflare rejects request bodies over 100 MB with `413`, so upload in multipart parts of at most 64 MB. Keep recovery keys separately, and never only in the system being backed up. Verify a download and isolated restore before switching an existing job, then test restores periodically.

## Netcup Web4000 (`ssh stitchcraft-netcup`, Plesk + Passenger)

- Host static sites, PHP apps, or Node.js apps supported by Passenger. Keep compute workers on their designated hosts.
- **Paths (chroot):** SSH lands in `/`. Use the configured app root inside the domain tree, with `httpdocs/` as the document root within the served release. For Node.js, keep `package.json` and the Passenger startup file in the release app root.
- **Release assembly:** Build for the Plesk runtime off-host. Stage the generated `httpdocs/` site, the compiled server and production dependencies required at startup, and the explicit runtime files. Build a versioned archive from that staging directory. Keep `.git/`, `.runtime/`, `.local/`, persistent app data, and credentials outside the archive. Pass runtime secrets through the protected deployment environment.
- **Transfer and activation:** Use the project's configured SSH-family transfer (SCP, SFTP, or `tar` over SSH) with pinned host verification. The Web4000 host has no `rsync`. Activate via the configured Passenger release workflow and verify HTTPS health, expected release ID, database readiness, and static assets. Keep the prior verified release available for rollback.
- **Project settings:** Record the deployed runtime, app/document root mapping, persistent paths, workflow and secret names, and publication commands in the repository's deployment runbook. Preserve verified production settings when applying this standard.
- **macOS routing:** When VPN/tunnel routes time out to Netcup, bind the verified active physical interface for SSH and HTTPS (`ssh -B en0`, `curl --interface en0` on Wi-Fi).

## Cloudflare (`hholk.de`, `henrikholkenbrink.de`)

- **Cost default:** Optimize for the **Cloudflare Free Tier** (Workers, Pages, D1, KV, Tunnels, Access); no paid add-ons without explicit approval.
- **CLIs:** Default to **`cf`** (unified Cloudflare CLI via Homebrew `cloudflare-cli`) for DNS, Zones, Access, API operations, and new Vite/TS Workers (`cloudflare.config.ts`). Use **`wrangler`** only as fallback for Rust/Python/esbuild Workers or unmigrated `wrangler.toml`/`.jsonc` projects (never run `cf deploy` on an unmigrated Wrangler repo without `cf migrate` first); `wrangler` is optional and not globally installed, so pin it as a project devDependency and run the locked version (`npx --no-install wrangler`). Use **`cloudflared`** for Tunnels.
- **Efficient `cf` workflow:** Discover commands via `cf cli search "<anonymous task>" -q` (never chain nested `--help`; never include domains, emails, IDs, or tokens in search queries), inspect API payloads via `cf schema <command>`, query docs via `cf docs search "<question>"`, use `-q` for compact JSON, and preview mutations with `--dry-run`. Watch `cf` limits: no Bun support, narrower `--local` emulation, and raw resource IDs required on many API commands (use `-z <zone|domain>` where supported). Auth: local OAuth profile (`cf auth whoami`) interactively, or `CLOUDFLARE_API_TOKEN` (e.g. `~/.config/cloudflare/hholk.env`, `0600`) for unattended/scoped runs.
- **Cloudflare Access (Zero Trust):** Team domain `flat-voice-93a6.cloudflareaccess.com`, central `ADMIN_EMAIL` (`henrikholkenbrink@gmail.com`). Always validate `Cf-Access-Jwt-Assertion` server-side (JWKS signature, issuer, `AUD`, expiry) before granting permissions.
- **Transport & TLS baseline (Cloudflare zones):** These are zone-wide settings: a change affects every hostname, so check them per project but change them only as an approved zone change. HSTS `includeSubDomains` needs HTTPS on every subdomain; TLS 1.3 minimum excludes older devices. Default: **HTTP/3 (QUIC)** (`http3=on`), **TLS 1.3 minimum** (`min_tls_version=1.3`, `tls_1_3=on`), **Full (Strict) SSL** (`ssl=strict`), **Always Use HTTPS** (`always_use_https=on`), **HSTS** (`max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`), **Brotli** (`brotli=on`), **0-RTT** (`0rtt=on`), and **Early Hints** (`early_hints=on`). Keep 0-RTT enabled on Cloudflare zones, but endpoints accepting Early Data must be idempotent/read-only or return `425 Too Early`. Route public user traffic through Cloudflare (`*.hholk.de`, e.g. `https://tube.hholk.de`) rather than direct Netcup hostnames (`*.netcup.net`, HTTP/2 only). Note: macOS system `/usr/bin/curl` (LibreSSL/nghttp2) does not include HTTP/3 and falls back to HTTP/2 even when Cloudflare advertises `alt-svc: h3=":443"`.

## Central secrets service (1blu VPS)

Moved to [SECRETS.md](SECRETS.md): OpenBao login and recovery mechanics, automation roles, and the per-project `secret/projects/` registry.

## Central Mail Service (Stalwart on 1blu VPS)

- **Runtime:** Native Rust x86-64 binary **Stalwart Mail Server** (`/opt/stalwart/bin/stalwart`, systemd unit `stalwart-mail.service`, user `stalwart`, config `/etc/stalwart/config.json`, RocksDB store `/var/lib/stalwart/data`).
- **Network isolation:** Listens strictly on loopback + Tailscale (`127.0.0.1:8080`, `100.127.136.15:8080` for JMAP/Admin UI; `127.0.0.1:587`, `100.127.136.15:587` for SMTP Submission). Zero public mail ports open; inbound mail for `hholk.de` stays on Cloudflare Email Routing.
- **Public HTTPS sending API:** Exposed via Cloudflare Tunnel `mail` (`vps-cloudflared@mail.service`) at **`https://mail-api.hholk.de`** with a strict path allowlist (`^/jmap/?$` and `^/jmap/session$` only; Admin UI returns `404` publicly and is Tailscale-only). Apps and Cloudflare Workers send transactional mail via JMAP (`Email/set` + `EmailSubmission/set` with `onSuccessDestroyEmail: ["#sub1"]`) using Basic Auth (`einladung@hholk.de` or dedicated per-app accounts).
- **Outbound DNS / deliverability:** Direct outbound Port 25 from `178.254.37.240` (`smtp.hholk.de`, `A` DNS-only). Verified FCrDNS (`PTR 178.254.37.240 → smtp.hholk.de.`), `hholk.de` SPF includes `ip4:178.254.37.240`, dual DKIM (`v1-ed25519-20261227._domainkey.hholk.de` + `v1-rsa-20261227._domainkey.hholk.de`), and DMARC (`_dmarc.hholk.de`, `p=quarantine`).

## Release Verification

Before reporting a deployment done: verify artifact checksums + target arch/runtime, confirm health probes and live HTTP status/assets, and confirm the artifact listing equals the allowlist (no `.local/`, `.runtime/`, `.git/`, caches or credentials). Confirm the previous release can read data written by the new one before relying on rollback.
