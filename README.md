# IceCloud Display Driver

Node.js driver and HTTP API for controlling IceCloud ANPR bollard LED display screens via RS-485 serial protocol.

## Setup

```bash
npm install
npm run build
```

## Configuration

Copy `.env` and configure:

| Variable | Default | Description |
|----------|---------|-------------|
| `SERIAL_PORT` | `/dev/ttyUSB0` | Serial port path |
| `SERIAL_BAUD` | `9600` | Baud rate |
| `DISPLAY_ADDRESS` | `0x64` | RS-485 device address |
| `TCP_HOST` | - | TCP bridge host (overrides serial) |
| `TCP_PORT` | - | TCP bridge port |
| `HTTP_PORT` | `3950` | HTTP API port |

## Transport Modes

- **Serial:** Direct USB-to-RS485 adapter — set `SERIAL_PORT`
- **TCP:** RS485-to-TCP bridge — set `TCP_HOST` and `TCP_PORT`

TCP mode takes priority if both `TCP_HOST` and `TCP_PORT` are set.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Service status + connection state |
| `GET` | `/version` | Query display firmware version (heartbeat) |
| `POST` | `/display` | Load temporary display on a line |
| `POST` | `/display/clear` | Cancel temporary display |
| `POST` | `/display/ad` | ⚠️ Load advertisement (manual only) |
| `POST` | `/voice/play` | Immediate voice playback |
| `POST` | `/voice/cache` | Queue voice for playback |
| `POST` | `/traffic-light` | Relay/barrier control |
| `POST` | `/qr` | Load QR code |
| `POST` | `/volume` | Set speaker volume |
| `GET` | `/display/presets` | List available presets |
| `POST` | `/display/preset/:name` | Apply a named preset |
| `POST` | `/sentryflow/event` | SentryFlow integration webhook |

### Display

```bash
# Show text on line 1
curl -X POST http://localhost:3950/display \
  -H 'Content-Type: application/json' \
  -d '{"line": 1, "text": "WELCOME", "duration": 10, "color": "green"}'

# Clear all lines
curl -X POST http://localhost:3950/display/clear

# Apply a preset
curl -X POST http://localhost:3950/display/preset/default

# Show a plate number
curl -X POST http://localhost:3950/display/preset/plate:AB12CDE
```

### Traffic Light / Barrier

```bash
# Green for 30 seconds (auto-returns to red)
curl -X POST http://localhost:3950/traffic-light \
  -H 'Content-Type: application/json' \
  -d '{"state": "green", "duration": 30}'

# Manual red
curl -X POST http://localhost:3950/traffic-light \
  -H 'Content-Type: application/json' \
  -d '{"state": "red"}'
```

### SentryFlow Integration

```bash
curl -X POST http://localhost:3950/sentryflow/event \
  -H 'Content-Type: application/json' \
  -d '{"eventType": "entry", "data": {"plate": "AB12CDE"}}'
```

Events: `entry`, `exit`, `barrier-open`, `barrier-close`

## Presets

| Name | Description |
|------|-------------|
| `default` | Idle display: Kyle Rise / Car Park / 5 MPH / Welcome |
| `welcome` | Welcome + Please Drive Slowly |
| `full` | CAR PARK FULL |
| `entry` | 5 MPH + ANPR Active |
| `exit` | GIVE WAY + Thank You |
| `closed` | CAR PARK CLOSED |
| `plate:{REG}` | Welcome + plate number |

The `default` preset is automatically loaded on startup.

## PM2

```bash
pm2 start ecosystem.config.js
```

## ⚠️ Safety

- **Never** auto-send `0x25` (advertisement) commands — risk of permanent hardware damage
- The `/display/ad` endpoint exists for manual use only
- Dangerous commands (0x25, 0x56) enforce 50ms spacing automatically

## Protocol

See `docs/icecloud-led-display-protocol.md` for full serial protocol reference.

Packet format: `AA 55 [seq] [addr] [reserved] [cmd] [len-hi] [len-lo] [data...] [crc-hi] [crc-lo] AF`
