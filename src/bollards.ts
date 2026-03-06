/**
 * Bollard Registry — all IceCloud ANPR bollards on the network
 */

export interface BollardConfig {
  host: string;
  port: number;
  webPort: number;
  name: string;
  direction: 'entrance' | 'exit';
  username: string;
  password: string;
}

export const BOLLARDS: Record<string, BollardConfig> = {
  'krs-entry': {
    host: '10.10.10.200',
    port: 8000,
    webPort: 80,
    name: 'Entry',
    direction: 'entrance',
    username: 'admin',
    password: '123456',
  },
  'krs-exit': {
    host: '10.10.10.201',
    port: 8000,
    webPort: 80,
    name: 'Exit',
    direction: 'exit',
    username: 'admin',
    password: '123456',
  },
  'krs-combo': {
    host: '10.10.10.203',
    port: 8000,
    webPort: 80,
    name: 'Combo',
    direction: 'entrance',
    username: 'admin',
    password: '123456',
  },
};

export function getBollard(id: string): BollardConfig | undefined {
  return BOLLARDS[id];
}

export function getAllBollardIds(): string[] {
  return Object.keys(BOLLARDS);
}
