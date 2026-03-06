/**
 * Display Presets — idle and real-time display configurations
 */

import type { DisplayLine } from './protocol';
import type { IdleTextConfig } from './transport';

export interface Preset {
  name: string;
  description: string;
  lines: DisplayLine[];
}

// ── Idle Presets (set via CGI set.cgi) ──────────────────────────────────

export const DEFAULT_IDLE: IdleTextConfig = {
  line2: { text: 'Kyle Rise', color: 1 },   // green
  line3: { text: 'Car Park', color: 1 },     // green
  line4: { text: '5 MPH', color: 0 },        // red
};

export const EXIT_IDLE: IdleTextConfig = {
  line2: { text: 'Kyle Rise', color: 1 },
  line3: { text: 'GIVE WAY', color: 0 },
  line4: { text: 'Thank You', color: 1 },
};

// ── Real-time Presets (sent via pushPlateResult) ────────────────────────

export const PRESETS: Record<string, Preset> = {
  default: {
    name: 'default',
    description: 'Default idle display',
    lines: [
      { line: 1, text: 'Kyle Rise', color: 'green', duration: 0 },
      { line: 2, text: 'Car Park', color: 'green', duration: 0 },
      { line: 3, text: '5 MPH', color: 'red', duration: 0 },
      { line: 4, text: 'Welcome', color: 'green', duration: 0 },
    ],
  },
  welcome: {
    name: 'welcome',
    description: 'Welcome message for arriving vehicles',
    lines: [
      { line: 1, text: 'WELCOME', color: 'green', duration: 15 },
      { line: 2, text: 'Please Drive Slowly', color: 'yellow', duration: 15 },
    ],
  },
  full: {
    name: 'full',
    description: 'Car park full warning',
    lines: [
      { line: 1, text: 'CAR PARK', color: 'red', duration: 0 },
      { line: 2, text: 'FULL', color: 'red', duration: 0 },
      { line: 3, text: 'Please Wait', color: 'red', duration: 0 },
    ],
  },
  denied: {
    name: 'denied',
    description: 'Access denied',
    lines: [
      { line: 1, text: 'NO ENTRY', color: 'red', duration: 10 },
      { line: 2, text: 'Access Denied', color: 'red', duration: 10 },
    ],
  },
  closed: {
    name: 'closed',
    description: 'Car park closed',
    lines: [
      { line: 1, text: 'CAR PARK', color: 'red', duration: 0 },
      { line: 2, text: 'CLOSED', color: 'red', duration: 0 },
    ],
  },
  exit: {
    name: 'exit',
    description: 'Exit point display',
    lines: [
      { line: 1, text: 'GIVE WAY', color: 'red', duration: 0 },
      { line: 2, text: 'Thank You', color: 'green', duration: 0 },
    ],
  },
};

/** Generate entry preset with plate */
export function entryPreset(plate: string): Preset {
  return {
    name: `entry:${plate}`,
    description: `Welcome display for ${plate}`,
    lines: [
      { line: 1, text: 'WELCOME', color: 'green', duration: 10 },
      { line: 2, text: plate.toUpperCase(), color: 'yellow', duration: 10 },
    ],
  };
}

/** Generate exit preset with plate */
export function exitPreset(plate: string): Preset {
  return {
    name: `exit:${plate}`,
    description: `Goodbye display for ${plate}`,
    lines: [
      { line: 1, text: 'GOODBYE', color: 'green', duration: 8 },
      { line: 2, text: plate.toUpperCase(), color: 'yellow', duration: 8 },
    ],
  };
}

/** Generate plate preset (backwards compat) */
export function platePreset(reg: string): Preset {
  return entryPreset(reg);
}
