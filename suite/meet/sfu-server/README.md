# Frappe Meet SFU Server

Mediasoup-based Selective Forwarding Unit (SFU) for Frappe Meet.

## Speech-to-Text (Captions)

Real-time captions use an OpenAI-compatible Realtime transcription gateway (such as Grove / Pathway).

### Local Development

Set `STT_SERVER_URL` to a gateway that implements `GET /v1/models` and the OpenAI Realtime transcription endpoint at `/v1/realtime`.

### Docker Compose

Set `STT_SERVER_URL`, `STT_API_KEY`, and optionally `STT_MODEL` to point at your gateway. The SFU deployment does not start an STT sidecar.

### SFU Environment Variables

| Variable | Description | Default |
|---|---|---|
| `STT_SERVER_URL` | Base URL for the OpenAI-compatible STT gateway | — |
| `STT_API_KEY` | Bearer token sent to the STT gateway | — |
| `STT_MODEL` | Model ID checked on `/v1/models` and passed on `/v1/realtime?intent=transcription&model=` | `morph/transcribe-live` |
| `STT_LANGUAGE` | Optional language hint; leave unset for auto-detect | — |
| `STT_SILENCE_MS` | Silence duration before finalizing an utterance | `500` |
| `STT_MIN_SPEECH_MS` | Minimum speech duration before normal silence final | `600` |
| `STT_MIN_TAIL_MS` | Minimum speech duration for short utterance final | `200` |
| `STT_SHORT_UTTERANCE_SILENCE_MS` | Silence duration before finalizing short utterances | `700` |
| `STT_PRE_ROLL_MS` | Real audio retained before speech detection; explicit override (0–14900 ms) | `2000` |

The SFU pools Realtime connections per room (keeping at most 1 warm idle socket, opening an extra socket only during simultaneous crosstalk, and closing idle sockets after 30s of room silence) and finalizes continuous speech every 15 seconds. If a Realtime stream exceeds that utterance limit, queues more than 1 MiB of outbound WebSocket data, or leaves eight committed utterances unacknowledged, the SFU closes that stream and recreates its ingester while captions remain subscribed.

When `METRICS_TOKEN` is configured, `/metrics` exports aggregate
`meet_sfu_stt_audio_sent_seconds_total` and `meet_sfu_resources` counts for
captioned rooms, subscribers, producer ingesters, and Realtime streams. These
metrics have no room or participant labels and help compare browser-visible
caption delay with SFU audio delivery and isolated STT load measurements.

Captions use Silero VAD on the SFU CPU, with separate state per producer.
Startup caches the model; audio is processed only for rooms with captions enabled.
Only detector audio is resampled to 16 kHz; the gateway receives the original
24 kHz PCM. Two seconds of pre-roll preserve soft onsets. During Opus DTX,
idle time finalizes buffered audio; fragments shorter than `STT_MIN_TAIL_MS`
are discarded locally without restarting capture. Quiet gaps clear old detector context.

The MIT model, license and pinned revision/checksum are in `assets/silero-vad/`.
Startup verifies the checksum. The SFU `.npmrc` selects the bundled CPU
runtime without optional GPU-provider downloads.
Model or runtime failures surface through startup/recovery; there is no fallback.

### Private caption diagnostics

Capture is off by default. Set `STT_DIAGNOSTICS_DIR` to an absolute private
path and `STT_DIAGNOSTICS_ROOM_ID` to the exact internal `<site>::<meetingId>`.
`STT_DIAGNOSTICS_ROOM_IDS` accepts up to 20 comma-separated IDs and takes
precedence when nonempty; wildcards and malformed IDs disable capture.

For Compose, use `STT_DIAGNOSTICS_DIR=/data/stt-diagnostics` to retain captures
in the existing private data volume. Copy them out with `docker cp`.

Each capture directory (`0700`) contains files (`0600`): `metadata.json`,
`before-vad.pcm`, `stt-sent.pcm`, and `events.jsonl`. PCM is mono s16le at 24 kHz.
Events include timestamps, byte offsets, queued commits/session settings,
transcripts and safe RTP counters. STT sends mean queued, not acknowledged.
Artifacts include private audio, names and transcripts; keep them out of git.
Authentication headers and server error messages are excluded.

Captures are bounded to 60 seconds, 2.88 MB per PCM file, 1 MiB of events and
256 KiB of pending writes. There are 10 attempts per process;
`STT_DIAGNOSTICS_MAX_SESSIONS` may raise this to 20. Limits and I/O failures
end capture without interrupting captions. Wait for closed files and
`capture.end` before analysis; missing termination indicates an incomplete slice.

## Development Setup

From the Suite app directory, install the SFU dependencies and create a local environment file:

```bash
cd suite/meet/sfu-server
yarn install
cp .env.example .env
```

Set `JWT_SECRET` in `.env` to a development secret. The default host, signaling port, and WebRTC settings in `.env.example` are suitable for local development.

From your bench directory, configure the Frappe site with the local SFU URL and the same secret:

```bash
bench --site suite.localhost set-config sfu_server_url http://localhost:3000
bench --site suite.localhost set-config sfu_secret your_jwt_secret_here
```

Replace `suite.localhost` with your site name, then return to `apps/suite/suite/meet/sfu-server` and start the SFU:

```bash
yarn dev
```

The signaling server runs at `http://localhost:3000`. Check `http://localhost:3000/health` to verify that it is ready, then run the Frappe development server with `bench start` in a separate terminal.

## Production Deployment

### Prerequisites

- A server with Docker and Docker Compose v2 installed
- A domain pointing to the server (e.g., `sfu.example.com`)
- Ports open: `80/tcp`, `443/tcp`, and the SFU media UDP ports. By default this starts at `40000/udp` and uses one port per mediasoup worker.

### Quick Start

```bash
# Install on the server (downloads deploy files to /opt/meet-sfu)
curl -fsSL https://raw.githubusercontent.com/frappe/suite/develop/suite/meet/sfu-server/deploy/install.sh | bash

# Configure
cd /opt/meet-sfu
nano .env
```

Set the required values in `.env`:

| Variable | Description | Example |
|---|---|---|
| `JWT_SECRET` | Shared secret with Frappe (generate: `openssl rand -base64 32`) | `a1B2c3D4...` |
| `WEBRTC_LISTEN_IP` | Local interface IP for SFU media sockets; leave blank to auto-detect | `10.0.1.12` |
| `WEBRTC_ANNOUNCED_IP` | Required in production; server's public IP (find: `curl -4 ifconfig.me`) | `203.0.113.10` |
| `WEBRTC_SERVER_PORT` | First UDP port for WebRTC media | `40000` |
| `MEDIASOUP_NUM_WORKERS` | Number of mediasoup workers; media uses one UDP port per worker | `4` |
| `SOCKET_PING_TIMEOUT` | Socket.IO timeout in milliseconds | `60000` |
| `SOCKET_PING_INTERVAL` | Socket.IO ping interval in milliseconds | `25000` |
| `DOMAIN` | Domain pointing to this server | `sfu.example.com` |
| `SSL_EMAIL` | Email for Let's Encrypt notifications | `admin@example.com` |
| `METRICS_TOKEN` | Optional bearer token enabling the Prometheus `/metrics` endpoint | `openssl rand -hex 32` |
| `SENTRY_DSN` | Optional Sentry DSN for unexpected SFU failures | Sentry project DSN |

The SFU validates all environment values before startup. Missing required values,
partial numbers such as `3000junk`, unknown log levels, and invalid port ranges
are reported together and stop the process.

Then run setup:

```bash
./deploy.sh setup
```

This pulls the SFU image, provisions an SSL certificate, and starts the stack.
Recording grant consumption is stored in the persistent `sfu-grants` volume.
Back up that volume. Recording requires the separate
[recorder deployment](../recorder-server/README.md).

### Frappe Configuration

Add to your Frappe site's `site_config.json`:

```json
{
  "sfu_server_url": "https://sfu.example.com",
  "sfu_secret": "<same JWT_SECRET from .env>"
}
```

Configure `recorder_server_url` and `recorder_secret` from the separate recorder
deployment. The recorder does not mint or recover Recording Grants. Frappe
remains required to issue every proof-bound grant.

### Management Commands

```bash
./deploy.sh start      # Start all services
./deploy.sh stop       # Stop all services
./deploy.sh restart    # Restart all services
./deploy.sh update     # Pull and recreate the SFU
./deploy.sh logs       # Tail logs (use: ./deploy.sh logs sfu)
./deploy.sh status     # Show health and container status
./deploy.sh ssl-renew  # Force SSL certificate renewal
```

### Updating

When new changes are pushed to `develop`, GitHub Actions builds and pushes the
SFU image. Update it with:

```bash
cd /opt/meet-sfu
./deploy.sh update
```

Before updating an older co-located deployment, let active Recording Sessions
finish, deploy the standalone recorder, and point Frappe at its HTTPS endpoint.
Then remove the old `suite-recorder` container. The existing `recorder-data`
volume is retained for backup or deliberate cleanup.

### UDP receive buffers (Linux host)

Each mediasoup WebRTC UDP listener requests an 8 MiB receive buffer to absorb
short traffic bursts and scheduling delays. Before the first deployment, or
before updating an existing host to this version, run from `deploy/`:

```bash
sudo bash deploy.sh tune-host
```

This persists `net.core.rmem_max` in `/etc/sysctl.d/60-meet-sfu.conf` and applies
only that file. It preserves a higher current host limit. It does not change
`rmem_default`, backlog settings, or restart any service. Hosts managed through
cloud-init/Ansible should provision the same minimum ceiling there. Check for
later sysctl overrides in your provisioning to ensure the limit survives reboot.
Compose uses host networking, so this is a host setting, not an image setting.

Existing sockets do not resize when the ceiling changes. Schedule an SFU update
or restart after provisioning and deploying the new image; **restarting the SFU
disconnects active meetings**. Confirm actual listener buffers with
`sudo ss -uanmp` (Linux normally reports roughly twice the requested size for
accounting overhead) and compare per-socket drop-counter deltas and
`UdpRcvbufErrors` under comparable traffic before and after rollout.

8 MiB is a starting point to validate, not a bandwidth increase or capacity
guarantee. Larger buffers cannot fix sustained overload and can allow more
queueing latency. To roll back, restore the prior host ceiling and previous SFU
image during a maintenance window; changing the ceiling alone does not shrink
existing sockets. Preserve any pre-existing sysctl configuration.

### Firewall Rules

| Port | Protocol | Purpose |
|---|---|---|
| 80 | TCP | HTTP / ACME challenges |
| 443 | TCP | HTTPS |
| 40000 to 40000 + workers - 1 | UDP | WebRTC media, one fixed UDP port per mediasoup worker |

### Observability

Set `METRICS_TOKEN` to enable Prometheus metrics. The endpoint returns `404` when the variable is unset and requires a bearer token when enabled:

```bash
curl -H "Authorization: Bearer $METRICS_TOKEN" https://sfu.example.com/metrics
```

Metrics include process health, authenticated socket connections, bounded disconnect reasons, room join/rejoin outcomes and latency, WebRTC transport operations, current SFU resource counts, and sampled browser outcomes for first remote media, receive stalls, and recovery success. Browser sampling is fixed at 5%. Lifecycle logs are emitted as JSON without meeting, participant, socket, or transport identifiers.

Set `SENTRY_DSN` to report unexpected process failures and mediasoup worker deaths. `SENTRY_ENVIRONMENT` defaults to `production`; set `SENTRY_RELEASE` to the deployed image or commit version. Expected authentication, client-state, and WebRTC operation failures remain in metrics and logs rather than being reported as Sentry issues.

## Saved transcription capture

Set `TRANSCRIPTION_RECORDER_ORIGIN` to the exact trusted recorder origin to enable
new durable audio captures; blank disables them. The backend reserves recorder
source space before sending `POST /v1/transcriptions/:capture/start` with JSON
`{recorder_origin,source_token,max_duration_ms}`. It stops with POST to `/stop` (202 acknowledges asynchronous source flush/sealing) and
queries with GET on the base path. These endpoints require HS256 control tokens
signed with the SFU JWT secret, `typ=meet-transcription-command+jwt`, audience
`meet-transcription-control`, issuer equal to the exact site origin, and claims
`site`, `origin`, `room`, `capture`, `operation` (`start`, `stop`, `query`), `iat`,
`exp` (maximum 120-second validity). Only the backend mints these tokens.

The SFU rejects encrypted rooms, missing participants, a second active capture in
the room, changed capture configuration, durations above four hours and recorder
URLs outside the configured origin. Per-producer capture has its own decoder and
CPU speech detector. It never opens an ASR stream and is independent of caption
subscribers or caption inference availability. It attaches new microphone
producers, stops when the last human leaves or the duration expires, and emits
`transcription:state` room events on state changes or interruption. The backend's
durable recording/capture state remains the participant-facing source of truth.

Source PCM, timing, authentication, storage, retry and cleanup contracts are
specified in the [recorder README](../recorder-server/README.md#durable-transcription-sources).
On shutdown the SFU flushes speech and seals a partial capture before mediasoup
cleanup. Hard SFU failure is recovered by the backend polling its durable recorder
manifest; no capture automatically resumes after a service restart. Source upload
failures stop the capture and preserve acknowledged segments with marked gaps.
