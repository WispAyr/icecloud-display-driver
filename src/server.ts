import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import * as protocol from './protocol';
import * as transport from './transport';
import { BOLLARDS, getAllBollardIds, getBollard } from './bollards';
import { PRESETS, entryPreset, exitPreset, DEFAULT_IDLE, EXIT_IDLE } from './presets';
import { displayForEvent, onPlateDetected, onVehicleExit, applyDefaults, buildWebhookDisplayResponse, buildExitWebhookResponse } from './sentryflow';

const app = express();
app.use(cors());
app.use(express.json());

// ── Health ─────────────────────────────────────────────────────────────

app.get('/health', async (_req, res) => {
  const health = await transport.checkAllHealth();
  const allOk = Object.values(health).every((h) => h.ok);
  res.json({ status: allOk ? 'ok' : 'degraded', bollards: health });
});

// ── Bollards ───────────────────────────────────────────────────────────

app.get('/bollards', async (_req, res) => {
  const health = await transport.checkAllHealth();
  const list = getAllBollardIds().map((id) => ({
    id,
    ...BOLLARDS[id],
    status: health[id],
  }));
  res.json(list);
});

app.get('/bollards/:id/config', async (req, res) => {
  try {
    const config = await transport.getConfig(req.params.id, 'led');
    res.json(config);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/bollards/:id/apply-defaults', async (req, res) => {
  try {
    await applyDefaults(req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Display ────────────────────────────────────────────────────────────

app.post('/display', async (req, res) => {
  try {
    const { bollard = 'krs-entry', line = 1, text = '', duration = 10, color = 'green' } = req.body;
    const lines: protocol.DisplayLine[] = [{ line, text, color, duration }];
    const serialData = protocol.buildSerialData(lines);
    await transport.pushPlateResult(bollard, { content: text, serialData });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/display/idle', async (req, res) => {
  try {
    const { bollard = 'krs-entry', line2, line3, line4 } = req.body;
    const config: transport.IdleTextConfig = {};
    if (line2) config.line2 = { text: line2.text || line2, color: line2.color ?? 1 };
    if (line3) config.line3 = { text: line3.text || line3, color: line3.color ?? 1 };
    if (line4) config.line4 = { text: line4.text || line4, color: line4.color ?? 0 };
    await transport.setIdleText(bollard, config);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/display/clear', async (req, res) => {
  try {
    const { bollard = 'krs-entry' } = req.body;
    // Send cancel temp display packet via pushPlateResult
    const cancelPacket = protocol.cancelTempDisplay([1, 2, 3, 4]);
    await transport.pushPlateResult(bollard, {
      content: '',
      serialData: [{ serialChannel: 0, data: cancelPacket.toString('base64'), dataLen: cancelPacket.length }],
    });
    res.json({ success: true });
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
  res.json(list);
});

app.post('/display/preset/:name', async (req, res) => {
  try {
    const name = req.params.name;
    const { bollard = 'krs-entry' } = req.body;
    let preset;

    if (name.startsWith('entry:')) {
      preset = entryPreset(name.substring(6));
    } else if (name.startsWith('exit:')) {
      preset = exitPreset(name.substring(5));
    } else {
      preset = PRESETS[name];
    }

    if (!preset) return res.status(404).json({ error: `Preset "${name}" not found` });

    const serialData = protocol.buildSerialData(preset.lines);
    const content = preset.lines.map((l) => l.text).join(' ');
    await transport.pushPlateResult(bollard, { content, serialData });
    res.json({ success: true, preset: preset.name, lines: preset.lines.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Voice ──────────────────────────────────────────────────────────────

app.post('/voice', async (req, res) => {
  try {
    const { bollard = 'krs-entry', ids = [] } = req.body;
    const packet = protocol.playVoice(ids);
    await transport.pushPlateResult(bollard, {
      content: '',
      serialData: [{ serialChannel: 0, data: packet.toString('base64'), dataLen: packet.length }],
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Traffic Light ──────────────────────────────────────────────────────

app.post('/traffic-light', async (req, res) => {
  try {
    const { bollard = 'krs-entry', state = 'red', duration } = req.body;
    let packet: Buffer;
    if (duration && duration > 0) {
      packet = protocol.trafficLightTimed(duration);
    } else {
      packet = protocol.trafficLight(state === 'green');
    }
    await transport.pushPlateResult(bollard, {
      content: '',
      serialData: [{ serialChannel: 0, data: packet.toString('base64'), dataLen: packet.length }],
      openDoor: state === 'green',
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── SentryFlow Event Endpoint ──────────────────────────────────────────

app.post('/sentryflow/event', async (req, res) => {
  try {
    const { eventType, data } = req.body;
    await displayForEvent(null, eventType, data);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Webhook Response Builder Endpoint ──────────────────────────────────

app.post('/webhook/build-response', (req, res) => {
  try {
    const { plate, allowed, direction = 'entry' } = req.body;
    const response = direction === 'exit'
      ? buildExitWebhookResponse(plate)
      : buildWebhookDisplayResponse(plate, allowed);
    res.json(response);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ── Start ──────────────────────────────────────────────────────────────

const PORT = parseInt(process.env.HTTP_PORT ?? '3950');

async function applyStartupDefaults(): Promise<void> {
  console.log('[Startup] Applying default idle text to all bollards...');
  for (const id of getAllBollardIds()) {
    try {
      await applyDefaults(id);
      console.log(`[Startup] ✅ ${id} defaults applied`);
    } catch (err: any) {
      console.error(`[Startup] ❌ ${id} failed: ${err.message}`);
    }
  }
}

async function main() {
  // Login to all bollards on startup
  for (const id of getAllBollardIds()) {
    try {
      await transport.login(id);
      console.log(`[Startup] ✅ Logged in to ${id}`);
    } catch (err: any) {
      console.error(`[Startup] ❌ Login failed for ${id}: ${err.message}`);
    }
  }

  // Apply default idle text
  await applyStartupDefaults();

  app.listen(PORT, () => {
    console.log(`[IceCloud Display Driver] HTTP API on port ${PORT}`);
    console.log(`[IceCloud Display Driver] Transport: HTTP/CGI (no serial)`);
    console.log(`[IceCloud Display Driver] Bollards: ${getAllBollardIds().join(', ')}`);
  });
}

main().catch(console.error);
