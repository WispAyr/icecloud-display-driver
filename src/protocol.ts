/**
 * IceCloud ANPR Bollard — LED Display Serial Protocol
 *
 * Builds RS-485 serial packets for use in webhook serialData payloads.
 * These packets are sent to the LED card via the bollard's pushPlateResult endpoint.
 *
 * Packet format:
 *   Header(2) | Seq(1) | Address(1) | Reserved(1) | Cmd(1) | Length(2) | Data(N) | CRC16(2) | Terminator(1)
 */

// ── Constants ──────────────────────────────────────────────────────────

export const HEADER = Buffer.from([0xaa, 0x55]);
export const TERMINATOR = 0xaf;
export const DEFAULT_ADDRESS = 0x64;

export enum Color {
  Red = 1,
  Green = 2,
  Yellow = 3,
}

export const COLOR_MAP: Record<string, Color> = {
  red: Color.Red,
  green: Color.Green,
  yellow: Color.Yellow,
};

// ── CRC-16/MODBUS ──────────────────────────────────────────────────────

export function crc16modbus(buf: Buffer): number {
  let crc = 0xffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      if (crc & 1) {
        crc = (crc >> 1) ^ 0xa001;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc & 0xffff;
}

// ── Packet Builder ─────────────────────────────────────────────────────

let sequenceCounter = 0;

export function buildPacket(
  cmd: number,
  data: Buffer = Buffer.alloc(0),
  address: number = DEFAULT_ADDRESS,
  seq?: number
): Buffer {
  if (seq === undefined) {
    seq = sequenceCounter++ & 0xff;
  }

  const length = data.length;
  const payload = Buffer.alloc(8 + length);
  payload[0] = 0xaa;
  payload[1] = 0x55;
  payload[2] = seq;
  payload[3] = address;
  payload[4] = 0x00; // reserved
  payload[5] = cmd;
  payload[6] = (length >> 8) & 0xff;
  payload[7] = length & 0xff;
  if (length > 0) {
    data.copy(payload, 8);
  }

  const crcData = payload.subarray(2);
  const crc = crc16modbus(crcData);

  const packet = Buffer.alloc(payload.length + 3);
  payload.copy(packet);
  packet[payload.length] = (crc >> 8) & 0xff;
  packet[payload.length + 1] = crc & 0xff;
  packet[payload.length + 2] = TERMINATOR;

  return packet;
}

// ── Response Parser ────────────────────────────────────────────────────

export interface ParsedPacket {
  seq: number;
  address: number;
  cmd: number;
  data: Buffer;
  valid: boolean;
}

export function parsePacket(buf: Buffer): ParsedPacket | null {
  if (buf.length < 11) return null;
  if (buf[0] !== 0xaa || buf[1] !== 0x55) return null;
  if (buf[buf.length - 1] !== TERMINATOR) return null;

  const seq = buf[2];
  const address = buf[3];
  const cmd = buf[5];
  const length = (buf[6] << 8) | buf[7];
  if (buf.length < 11 + length) return null;

  const data = buf.subarray(8, 8 + length);
  const crcData = buf.subarray(2, 8 + length);
  const expectedCrc = crc16modbus(crcData);
  const receivedCrc = (buf[8 + length] << 8) | buf[8 + length + 1];

  return { seq, address, cmd, data, valid: expectedCrc === receivedCrc };
}

// ── Command Builders ───────────────────────────────────────────────────

/** 0x27 — Load Temporary Display (PRIMARY COMMAND) */
export function loadTempDisplay(
  line: number,
  duration: number,
  color: Color | string,
  text: string,
  address?: number
): Buffer {
  const colorVal = typeof color === 'string' ? (COLOR_MAP[color.toLowerCase()] ?? Color.Red) : color;
  const textBuf = Buffer.from(text, 'utf8').subarray(0, 60);
  const data = Buffer.alloc(4 + textBuf.length);
  data[0] = Math.max(1, Math.min(4, line));
  data[1] = Math.max(0, Math.min(255, Math.round(duration)));
  data[2] = colorVal;
  data[3] = 0x00;
  textBuf.copy(data, 4);
  return buildPacket(0x27, data, address);
}

/** 0x21 — Cancel Temporary Display */
export function cancelTempDisplay(lines: number[] = [1, 2, 3, 4], address?: number): Buffer {
  let bitmask = 0;
  for (const line of lines) {
    if (line >= 1 && line <= 4) bitmask |= 1 << (line - 1);
  }
  return buildPacket(0x21, Buffer.from([bitmask]), address);
}

/** 0x12 — Traffic Light Control */
export function trafficLight(on: boolean, address?: number): Buffer {
  return buildPacket(0x12, Buffer.from([on ? 1 : 0]), address);
}

/** 0x13 — Traffic Light Timed */
export function trafficLightTimed(seconds: number, address?: number): Buffer {
  const s = Math.max(1, Math.min(255, Math.round(seconds)));
  return buildPacket(0x13, Buffer.from([s]), address);
}

/** 0x22 — Play Voice */
export function playVoice(voiceIds: number[], address?: number): Buffer {
  return buildPacket(0x22, Buffer.from(voiceIds.slice(0, 100)), address);
}

/** 0x01 — Query Version */
export function queryVersion(address?: number): Buffer {
  return buildPacket(0x01, Buffer.alloc(0), address);
}

/** 0xF0 — Set Volume */
export function setVolume(level: number, address?: number): Buffer {
  const v = Math.max(0, Math.min(255, Math.round(level)));
  return buildPacket(0xf0, Buffer.from([v]), address);
}

// ── Serial Data Builder (for webhook responses) ────────────────────────

export interface DisplayLine {
  line: number;
  text: string;
  color: Color | string;
  duration: number;
}

/**
 * Build serialData array for webhook Response_AlarmInfoPlate.
 * Each display line becomes a separate serial packet.
 */
export function buildSerialData(lines: DisplayLine[]): Array<{ serialChannel: number; data: string; dataLen: number }> {
  return lines.map((l) => {
    const packet = loadTempDisplay(l.line, l.duration, l.color, l.text);
    return {
      serialChannel: 0,
      data: packet.toString('base64'),
      dataLen: packet.length,
    };
  });
}

export const DANGEROUS_COMMANDS = new Set([0x25, 0x56]);
