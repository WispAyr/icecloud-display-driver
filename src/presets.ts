export interface DisplayLine {
  line: number;
  text: string;
  color: 'red' | 'green' | 'yellow';
  duration: number;
}

export interface Preset {
  name: string;
  description: string;
  lines: DisplayLine[];
}

export const PRESETS: Record<string, Preset> = {
  default: {
    name: 'default',
    description: 'Default idle display — shown on startup',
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
      { line: 1, text: 'CAR PARK FULL', color: 'red', duration: 0 },
      { line: 2, text: 'Please Wait', color: 'red', duration: 0 },
    ],
  },
  entry: {
    name: 'entry',
    description: 'Entry point display',
    lines: [
      { line: 1, text: '5 MPH', color: 'yellow', duration: 0 },
      { line: 2, text: 'ANPR Active', color: 'green', duration: 0 },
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
  closed: {
    name: 'closed',
    description: 'Car park closed',
    lines: [
      { line: 1, text: 'CAR PARK CLOSED', color: 'red', duration: 0 },
    ],
  },
};

/** Generate a plate-specific preset */
export function platePreset(reg: string): Preset {
  return {
    name: `plate:${reg}`,
    description: `Welcome display for plate ${reg}`,
    lines: [
      { line: 1, text: 'WELCOME', color: 'green', duration: 10 },
      { line: 2, text: reg.toUpperCase(), color: 'yellow', duration: 10 },
    ],
  };
}
