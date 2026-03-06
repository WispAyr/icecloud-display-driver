/**
 * SentryFlow Integration
 *
 * Functions for SentryFlow to call when vehicle events occur.
 * Also exports a webhook response builder for serialData payloads.
 */

import * as protocol from './protocol';
import { pushPlateResult, setIdleText, PushPlateOptions } from './transport';
import { DEFAULT_IDLE, EXIT_IDLE, entryPreset, exitPreset, PRESETS } from './presets';
import { BOLLARDS } from './bollards';
import type { DisplayLine } from './protocol';

// ── Event Handlers ─────────────────────────────────────────────────────

export async function onPlateDetected(bollardId: string, plate: string, allowed: boolean): Promise<void> {
  const preset = allowed ? entryPreset(plate) : PRESETS.denied;
  const content = allowed ? `Welcome ${plate}` : 'No Entry';
  const serialData = protocol.buildSerialData(preset.lines);

  await pushPlateResult(bollardId, {
    content,
    serialData,
    openDoor: allowed,
  });
  console.log(`[SentryFlow] Plate ${plate} at ${bollardId}: ${allowed ? 'ALLOWED' : 'DENIED'}`);
}

export async function onVehicleExit(bollardId: string, plate: string): Promise<void> {
  const preset = exitPreset(plate);
  const content = `Goodbye ${plate}`;
  const serialData = protocol.buildSerialData(preset.lines);

  await pushPlateResult(bollardId, {
    content,
    serialData,
    openDoor: true,
  });
  console.log(`[SentryFlow] Exit ${plate} at ${bollardId}`);
}

export async function onBarrierOpen(bollardId: string): Promise<void> {
  const packet = protocol.trafficLightTimed(30);
  await pushPlateResult(bollardId, {
    content: '',
    serialData: [{ serialChannel: 0, data: packet.toString('base64'), dataLen: packet.length }],
    openDoor: true,
  });
}

export async function onBarrierClose(bollardId: string): Promise<void> {
  const packet = protocol.trafficLight(false);
  await pushPlateResult(bollardId, {
    content: '',
    serialData: [{ serialChannel: 0, data: packet.toString('base64'), dataLen: packet.length }],
  });
}

export async function applyDefaults(bollardId: string): Promise<void> {
  const direction = BOLLARDS[bollardId]?.direction;
  const idle = direction === 'exit' ? EXIT_IDLE : DEFAULT_IDLE;
  await setIdleText(bollardId, idle);
  console.log(`[SentryFlow] Applied default idle text to ${bollardId}`);
}

// ── Webhook Response Builder ───────────────────────────────────────────

export interface WebhookDisplayResponse {
  Response_AlarmInfoPlate: {
    info: string;
    content: string;
    is_pay: string;
    serialData: Array<{ serialChannel: number; data: string; dataLen: number }>;
  };
}

/**
 * Build a Response_AlarmInfoPlate payload for SentryFlow webhook responses.
 * This is what SentryFlow should return when a plate event arrives at the bollard.
 */
export function buildWebhookDisplayResponse(
  plate: string,
  allowed: boolean,
  displayLines?: DisplayLine[]
): WebhookDisplayResponse {
  const lines = displayLines || (allowed
    ? [
        { line: 1, text: 'WELCOME', color: 'green' as const, duration: 10 },
        { line: 2, text: plate.toUpperCase(), color: 'yellow' as const, duration: 10 },
      ]
    : [
        { line: 1, text: 'NO ENTRY', color: 'red' as const, duration: 10 },
        { line: 2, text: 'Access Denied', color: 'red' as const, duration: 10 },
      ]);

  const serialData = protocol.buildSerialData(lines);
  const content = allowed ? `Welcome ${plate}` : 'No Entry';

  return {
    Response_AlarmInfoPlate: {
      info: 'ok',
      content,
      is_pay: allowed ? 'true' : 'false',
      serialData,
    },
  };
}

/**
 * Build exit webhook response
 */
export function buildExitWebhookResponse(plate: string): WebhookDisplayResponse {
  const lines: DisplayLine[] = [
    { line: 1, text: 'THANK YOU', color: 'green', duration: 8 },
    { line: 2, text: plate.toUpperCase(), color: 'yellow', duration: 8 },
  ];

  return {
    Response_AlarmInfoPlate: {
      info: 'ok',
      content: `Thank You ${plate}`,
      is_pay: 'true',
      serialData: protocol.buildSerialData(lines),
    },
  };
}

// Legacy compat
export interface EventData {
  plate?: string;
  [key: string]: any;
}

export async function displayForEvent(
  _transport: any, // kept for API compat but unused
  eventType: string,
  data: EventData & { bollard?: string } = {}
): Promise<void> {
  const bollardId = data.bollard || 'krs-entry';

  switch (eventType) {
    case 'entry':
      if (data.plate) await onPlateDetected(bollardId, data.plate, true);
      break;
    case 'exit':
      if (data.plate) await onVehicleExit(bollardId, data.plate);
      break;
    case 'denied':
      if (data.plate) await onPlateDetected(bollardId, data.plate, false);
      break;
    case 'barrier-open':
      await onBarrierOpen(bollardId);
      break;
    case 'barrier-close':
      await onBarrierClose(bollardId);
      break;
    default:
      console.warn(`[SentryFlow] Unknown event type: ${eventType}`);
  }
}
