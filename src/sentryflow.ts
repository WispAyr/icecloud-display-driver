/**
 * SentryFlow Integration Hook
 *
 * Provides displayForEvent() for SentryFlow to call when
 * vehicle events occur at ANPR bollards.
 */

import * as protocol from './protocol';
import type { Transport } from './transport';

export interface EventData {
  plate?: string;
  [key: string]: any;
}

export async function displayForEvent(
  transport: Transport,
  eventType: string,
  data: EventData = {}
): Promise<void> {
  switch (eventType) {
    case 'entry':
      if (data.plate) {
        const p1 = protocol.loadTempDisplay(1, 10, 'green', 'WELCOME');
        const p2 = protocol.loadTempDisplay(2, 10, 'yellow', data.plate.toUpperCase());
        await transport.send(p1, 0x27);
        await transport.send(p2, 0x27);
      }
      break;

    case 'exit':
      if (data.plate) {
        const p1 = protocol.loadTempDisplay(1, 8, 'green', 'THANK YOU');
        const p2 = protocol.loadTempDisplay(2, 8, 'yellow', data.plate.toUpperCase());
        await transport.send(p1, 0x27);
        await transport.send(p2, 0x27);
      }
      break;

    case 'barrier-open': {
      const p = protocol.trafficLightTimed(30);
      await transport.send(p, 0x13);
      break;
    }

    case 'barrier-close': {
      const p = protocol.trafficLight(false); // red / release
      await transport.send(p, 0x12);
      break;
    }

    default:
      console.warn(`[SentryFlow] Unknown event type: ${eventType}`);
  }
}
