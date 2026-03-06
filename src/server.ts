import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import * as protocol from './protocol';
import { SerialTransport, TcpTransport, Transport } from './transport';
import { PRESETS, platePreset } from './presets';
import { displayForEvent } from './sentryflow';

const app = express();
app.use(cors());
app.use(express.json());

// ── Transport Setup ────────────────────────────────────────────────────

let transport: Transport;
const address = parseInt(process.env.DISPLAY_ADDRESS ?? '0x64', 16);

function createTransport(): Transport {
  const tcpHost = process.env.TCP_HOST;
  const tcpPort = process.env.TCP_PORT ? parseInt(process.env.TCP_PORT) : undefined;

  if (tcpHost && tcpPort) {
    console.log(`[Transport] TCP mode: ${tcpHost}:${tcpPort}`);
    return new TcpTransport({ host: tcpHost, port: tcpPort, address });
  }

  const serialPath = process.env.SERIAL_PORT ?? '/dev/ttyUSB0';
  const baudRate = parseInt(process.env.SERIAL_BAUD ?? '9600');
  console.log(`[Transport] Serial mode: ${serialPath} @ ${baudRate}`);
  return new SerialTransport({ path: serialPath, baudRate, address });
}

// ── Routes ─────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    connected: transport.isConnected,
    transport: process.env.TCP_HOST ? 'tcp' : 'serial',
    address: `0x${address.toString(16)}`,
  });
});

app.get('/version', async (_req, res) => {
  try {
    const packet = protocol.queryVersion(address);
    const resp = await transport.send(packet, 0x01);
    res.json({
      success: true,
      response: resp ? { data: resp.data.toString('hex'), valid: resp.valid } : null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/display', async (req, res) => {
  try {
    const { line = 1, text = '', duration = 10, color = 'green' } = req.body;
    const packet = protocol.loadTempDisplay(line, duration, color, text, address);
    const resp = await transport.send(packet, 0x27);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/display/clear', async (req, res) => {
  try {
    const { lines = [1, 2, 3, 4] } = req.body;
    const packet = protocol.cancelTempDisplay(lines, address);
    const resp = await transport.send(packet, 0x21);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/display/ad', async (req, res) => {
  // ⚠️ Manual only — dangerous command
  try {
    const { line = 1, text = '', color = 'red' } = req.body;
    console.warn('[WARNING] Advertisement command sent — manual trigger only');
    const packet = protocol.loadAdvertisement(line, color, text, address);
    const resp = await transport.send(packet, 0x25);
    res.json({ success: true, warning: 'Advertisement command — use with caution', response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/voice/play', async (req, res) => {
  try {
    const { ids = [] } = req.body;
    const packet = protocol.playVoice(ids, address);
    const resp = await transport.send(packet, 0x22);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/voice/cache', async (req, res) => {
  try {
    const { ids = [] } = req.body;
    const packet = protocol.cacheVoice(ids, address);
    const resp = await transport.send(packet, 0x32);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/traffic-light', async (req, res) => {
  try {
    const { state = 'red', duration } = req.body;
    let packet: Buffer;
    if (duration && duration > 0) {
      packet = protocol.trafficLightTimed(duration, address);
      const resp = await transport.send(packet, 0x13);
      res.json({ success: true, response: resp?.valid ?? null });
    } else {
      packet = protocol.trafficLight(state === 'green', address);
      const resp = await transport.send(packet, 0x12);
      res.json({ success: true, response: resp?.valid ?? null });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/qr', async (req, res) => {
  try {
    const { data = '' } = req.body;
    const packet = protocol.loadQRCode(data, address);
    const resp = await transport.send(packet, 0x28);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/volume', async (req, res) => {
  try {
    const { level = 50 } = req.body;
    const packet = protocol.setVolume(level, address);
    const resp = await transport.send(packet, 0xf0);
    res.json({ success: true, response: resp?.valid ?? null });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/display/presets', (_req, res) => {
  const list = Object.values(PRESETS).map((p) => ({
    name: p.name,
    description: p.description,
    lines: p.lines,
  }));
  list.push({
    name: 'plate:{REG}',
    description: 'Welcome display for detected plate — use POST /display/preset/plate:AB12CDE',
    lines: [
      { line: 1, text: 'WELCOME', color: 'green', duration: 10 },
      { line: 2, text: '{REG}', color: 'yellow', duration: 10 },
    ],
  });
  res.json(list);
});

app.post('/display/preset/:name', async (req, res) => {
  try {
    const name = req.params.name;
    let preset;

    if (name.startsWith('plate:')) {
      const reg = name.substring(6);
      if (!reg) return res.status(400).json({ error: 'Missing plate number' });
      preset = platePreset(reg);
    } else {
      preset = PRESETS[name];
    }

    if (!preset) return res.status(404).json({ error: `Preset "${name}" not found` });

    for (const line of preset.lines) {
      const packet = protocol.loadTempDisplay(line.line, line.duration, line.color, line.text, address);
      await transport.send(packet, 0x27);
    }

    res.json({ success: true, preset: preset.name, lines: preset.lines.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// SentryFlow webhook endpoint
app.post('/sentryflow/event', async (req, res) => {
  try {
    const { eventType, data } = req.body;
    await displayForEvent(transport, eventType, data);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Start ──────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.HTTP_PORT ?? '3950');

async function loadDefaultPreset(): Promise<void> {
  const preset = PRESETS['default'];
  if (!preset) return;
  console.log('[Startup] Loading default idle display...');
  for (const line of preset.lines) {
    const packet = protocol.loadTempDisplay(line.line, line.duration, line.color, line.text, address);
    await transport.send(packet, 0x27);
  }
  console.log('[Startup] Default display loaded');
}

async function main() {
  transport = createTransport();

  transport.on('connected', () => console.log('[Transport] Connected'));
  transport.on('disconnected', () => console.log('[Transport] Disconnected'));
  transport.on('error', (err) => console.error('[Transport] Error:', err.message));

  try {
    await transport.connect();
    // Load default idle display on startup
    await loadDefaultPreset();
  } catch (err: any) {
    console.error(`[Transport] Initial connection failed: ${err.message}`);
    console.log('[Transport] Will retry in background...');
    // Load default when reconnected
    transport.once('connected', () => loadDefaultPreset().catch(console.error));
  }

  app.listen(PORT, () => {
    console.log(`[IceCloud Display Driver] HTTP API on port ${PORT}`);
  });
}

main().catch(console.error);

export { transport, displayForEvent };
