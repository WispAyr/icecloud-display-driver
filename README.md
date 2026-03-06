# IceCloud Display Driver v2

HTTP API (port 3950) for controlling IceCloud ANPR bollard LED displays via CGI/HTTP transport.

## Architecture

**v1** used RS-485 serial → **v2** uses HTTP/CGI to the bollard directly.

- **Idle text** (default display) → CGI `set.cgi` on port 8000
- **Real-time display** (on events) → `pushPlateResult` POST to port 80 with `serialData`
- **Protocol packets** still built for `serialData` field in webhook responses

## Bollards

| ID | IP | Name | Direction |
|----|-----|------|-----------|
| krs-entry | 10.10.10.200 | Entry | entrance |
| krs-exit | 10.10.10.201 | Exit | exit |
| krs-combo | 10.10.10.203 | Combo | entrance |

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Check all bollard connectivity |
| GET | `/bollards` | List all bollards with status |
| GET | `/bollards/:id/config` | Get full LED config |
| POST | `/bollards/:id/apply-defaults` | Push default idle config |
| POST | `/display` | Real-time temp display via pushPlateResult |
| POST | `/display/idle` | Set idle text via CGI |
| POST | `/display/clear` | Cancel temp display |
| GET | `/display/presets` | List available presets |
| POST | `/display/preset/:name` | Apply preset |
| POST | `/voice` | Trigger voice playback |
| POST | `/traffic-light` | Relay/barrier control |
| POST | `/sentryflow/event` | SentryFlow event handler |
| POST | `/webhook/build-response` | Build webhook response payload |

## SentryFlow Integration

The driver exports `buildWebhookDisplayResponse()` and `buildExitWebhookResponse()` for SentryFlow to use in its webhook responses. These build properly formatted `Response_AlarmInfoPlate` payloads with `serialData` containing RS-485 packets.

## Setup

```bash
npm install
npm run build
npm start
```

PM2: `pm2 start ecosystem.config.js`
