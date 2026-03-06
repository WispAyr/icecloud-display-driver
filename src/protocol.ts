/**
 * IceCloud ANPR Bollard — LED Display Serial Protocol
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
  // Header(2) + Seq(1) + Addr(1) + Reserved(1) + Cmd(1) + Length(2) + Data(N)
  const payload = Buffer.alloc(8 + length);
  payload[0] = 0xaa;
  payload[1] = 0x55;
  payload[2] = seq;
  payload[3] = address;
  payload[4] = 0x00; // reserved
  payload[5] = cmd;
  payload[6] = (length >> 8) & 0xff; // length high
  payload[7] = length & 0xff; // length low
  if (length > 0) {
    data.copy(payload, 8);
  }

  // CRC over everything from seq onward (excluding header)
  const crcData = payload.subarray(2);
  const crc = crc16modbus(crcData);

  const packet = Buffer.alloc(payload.length + 3); // +CRC(2) +Terminator(1)
  payload.copy(packet);
  packet[payload.length] = (crc >> 8) & 0xff; // CRC high
  packet[payload.length + 1] = crc & 0xff; // CRC low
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
  // Minimum packet: header(2)+seq(1)+addr(1)+res(1)+cmd(1)+len(2)+crc(2)+term(1) = 11
  if (buf.length < 11) return null;
  if (buf[0] !== 0xaa || buf[1] !== 0x55) return null;
  if (buf[buf.length - 1] !== TERMINATOR) return null;

  const seq = buf[2];
  const address = buf[3];
  const cmd = buf[5];
  const length = (buf[6] << 8) | buf[7];

  if (buf.length < 11 + length) return null;

  const data = buf.subarray(8, 8 + length);

  // Verify CRC
  const crcData = buf.subarray(2, 8 + length);
  const expectedCrc = crc16modbus(crcData);
  const receivedCrc = (buf[8 + length] << 8) | buf[8 + length + 1];

  return { seq, address, cmd, data, valid: expectedCrc === receivedCrc };
}

// ── Command Builders ───────────────────────────────────────────────────

/** 0x01 — Query Version / Heartbeat */
export function queryVersion(address?: number): Buffer {
  return buildPacket(0x01, Buffer.alloc(0), address);
}

/** 0x10 — Set Date & Time */
export function setDateTime(date: Date = new Date(), address?: number): Buffer {
  const data = Buffer.from([
    date.getFullYear() % 100,
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
  ]);
  return buildPacket(0x10, data, address);
}

/** 0x12 — Traffic Light Control (no delay) */
export function trafficLight(on: boolean, address?: number): Buffer {
  return buildPacket(0x12, Buffer.from([on ? 1 : 0]), address);
}

/** 0x13 — Traffic Light Control (with delay, auto-release) */
export function trafficLightTimed(seconds: number, address?: number): Buffer {
  const s = Math.max(1, Math.min(255, Math.round(seconds)));
  return buildPacket(0x13, Buffer.from([s]), address);
}

/** 0x21 — Cancel Temporary Display */
export function cancelTempDisplay(lines: number[] = [1, 2, 3, 4], address?: number): Buffer {
  let bitmask = 0;
  for (const line of lines) {
    if (line >= 1 && line <= 4) bitmask |= 1 << (line - 1);
  }
  return buildPacket(0x21, Buffer.from([bitmask]), address);
}

/** 0x22 — Play Voice (immediate, interrupts current) */
export function playVoice(voiceIds: number[], address?: number): Buffer {
  const data = Buffer.from(voiceIds.slice(0, 100));
  return buildPacket(0x22, data, address);
}

/** 0x32 — Cache Voice (FIFO queue, doesn't interrupt) */
export function cacheVoice(voiceIds: number[], address?: number): Buffer {
  const data = Buffer.from(voiceIds.slice(0, 100));
  return buildPacket(0x32, data, address);
}

/**
 * 0x27 — Load Temporary Display (PRIMARY COMMAND)
 * @param line     Line number 1-4
 * @param duration Seconds (0 = permanent until cancelled)
 * @param color    Color enum or string
 * @param text     Up to 60 bytes
 */
export function loadTempDisplay(
  line: number,
  duration: number,
  color: Color | string,
  text: string,
  address?: number
): Buffer {
  const colorVal = typeof color === 'string' ? (COLOR_MAP[color.toLowerCase()] ?? Color.Red) : color;
  const textBuf = Buffer.from(text, 'ascii').subarray(0, 60);
  const data = Buffer.alloc(4 + textBuf.length);
  data[0] = Math.max(1, Math.min(4, line));
  data[1] = Math.max(0, Math.min(255, Math.round(duration)));
  data[2] = colorVal;
  data[3] = 0x00; // reserved
  textBuf.copy(data, 4);
  return buildPacket(0x27, data, address);
}

/** 0x28 — Load QR Code */
export function loadQRCode(qrData: string, address?: number): Buffer {
  const textBuf = Buffer.from(qrData, 'ascii').subarray(0, 200);
  return buildPacket(0x28, textBuf, address);
}

/** 0xF0 — Set Volume */
export function setVolume(level: number, address?: number): Buffer {
  const v = Math.max(0, Math.min(255, Math.round(level)));
  return buildPacket(0xf0, Buffer.from([v]), address);
}

/**
 * 0x25 — Load Advertisement (⚠️ DANGEROUS — manual only)
 * Requires 50ms spacing. Auto-send risks permanent hardware damage.
 */
export function loadAdvertisement(
  line: number,
  color: Color | string,
  text: string,
  address?: number
): Buffer {
  const colorVal = typeof color === 'string' ? (COLOR_MAP[color.toLowerCase()] ?? Color.Red) : color;
  const textBuf = Buffer.from(text, 'ascii').subarray(0, 60);
  const data = Buffer.alloc(3 + textBuf.length);
  data[0] = Math.max(1, Math.min(4, line));
  data[1] = colorVal;
  data[2] = 0x00; // reserved
  textBuf.copy(data, 3);
  return buildPacket(0x25, data, address);
}

// Commands that require 50ms spacing (dangerous)
export const DANGEROUS_COMMANDS = new Set([0x25, 0x56]);
