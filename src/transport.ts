/**
 * Transport layer — serial (RS-485) and TCP socket
 */

import { EventEmitter } from 'events';
import net from 'net';
import { parsePacket, ParsedPacket, TERMINATOR, DANGEROUS_COMMANDS } from './protocol';

export interface TransportOptions {
  address?: number;
  responseTimeoutMs?: number;
}

interface QueuedCommand {
  packet: Buffer;
  cmd: number;
  resolve: (p: ParsedPacket | null) => void;
  reject: (err: Error) => void;
}

abstract class BaseTransport extends EventEmitter {
  protected address: number;
  protected responseTimeoutMs: number;
  protected connected = false;
  private queue: QueuedCommand[] = [];
  private processing = false;
  private rxBuffer = Buffer.alloc(0);

  constructor(opts: TransportOptions = {}) {
    super();
    this.address = opts.address ?? 0x64;
    this.responseTimeoutMs = opts.responseTimeoutMs ?? 3000;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  protected abstract writeRaw(data: Buffer): void;
  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;

  protected onData(chunk: Buffer): void {
    this.rxBuffer = Buffer.concat([this.rxBuffer, chunk]);
    // Look for terminator
    let idx: number;
    while ((idx = this.rxBuffer.indexOf(TERMINATOR)) !== -1) {
      const frame = this.rxBuffer.subarray(0, idx + 1);
      this.rxBuffer = this.rxBuffer.subarray(idx + 1);
      const parsed = parsePacket(frame);
      if (parsed) {
        this.emit('response', parsed);
      }
    }
    // Prevent buffer growing forever
    if (this.rxBuffer.length > 1024) {
      this.rxBuffer = Buffer.alloc(0);
    }
  }

  async send(packet: Buffer, cmd: number): Promise<ParsedPacket | null> {
    return new Promise((resolve, reject) => {
      this.queue.push({ packet, cmd, resolve, reject });
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      try {
        const result = await this.sendOne(item.packet, item.cmd);
        item.resolve(result);
      } catch (err) {
        item.reject(err as Error);
      }
    }

    this.processing = false;
  }

  private sendOne(packet: Buffer, cmd: number): Promise<ParsedPacket | null> {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        return reject(new Error('Not connected'));
      }

      const timeout = setTimeout(() => {
        this.removeListener('response', handler);
        resolve(null); // timeout = no response
      }, this.responseTimeoutMs);

      const handler = (parsed: ParsedPacket) => {
        clearTimeout(timeout);
        this.removeListener('response', handler);

        // Add spacing for dangerous commands
        if (DANGEROUS_COMMANDS.has(cmd)) {
          setTimeout(() => resolve(parsed), 50);
        } else {
          resolve(parsed);
        }
      };

      this.once('response', handler);

      try {
        this.writeRaw(packet);
      } catch (err) {
        clearTimeout(timeout);
        this.removeListener('response', handler);
        reject(err);
      }
    });
  }
}

// ── Serial Transport ───────────────────────────────────────────────────

export interface SerialTransportOptions extends TransportOptions {
  path: string;
  baudRate?: number;
}

export class SerialTransport extends BaseTransport {
  private path: string;
  private baudRate: number;
  private port: any = null; // SerialPort instance
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: SerialTransportOptions) {
    super(opts);
    this.path = opts.path;
    this.baudRate = opts.baudRate ?? 9600;
  }

  protected writeRaw(data: Buffer): void {
    if (this.port && this.port.isOpen) {
      this.port.write(data);
    }
  }

  async connect(): Promise<void> {
    const { SerialPort } = await import('serialport');
    return new Promise((resolve, reject) => {
      this.port = new SerialPort({
        path: this.path,
        baudRate: this.baudRate,
        dataBits: 8,
        parity: 'none',
        stopBits: 1,
      });

      this.port.on('open', () => {
        this.connected = true;
        this.emit('connected');
        resolve();
      });

      this.port.on('data', (chunk: Buffer) => this.onData(chunk));

      this.port.on('error', (err: Error) => {
        this.emit('error', err);
        if (!this.connected) reject(err);
      });

      this.port.on('close', () => {
        this.connected = false;
        this.emit('disconnected');
        this.scheduleReconnect();
      });
    });
  }

  async disconnect(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    return new Promise((resolve) => {
      if (this.port && this.port.isOpen) {
        this.port.close(() => {
          this.connected = false;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      try {
        await this.connect();
        console.log('[Serial] Reconnected');
      } catch {
        console.log('[Serial] Reconnect failed, retrying in 5s...');
        this.scheduleReconnect();
      }
    }, 5000);
  }
}

// ── TCP Transport ──────────────────────────────────────────────────────

export interface TcpTransportOptions extends TransportOptions {
  host: string;
  port: number;
}

export class TcpTransport extends BaseTransport {
  private host: string;
  private port: number;
  private socket: net.Socket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: TcpTransportOptions) {
    super(opts);
    this.host = opts.host;
    this.port = opts.port;
  }

  protected writeRaw(data: Buffer): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.write(data);
    }
  }

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket = new net.Socket();

      this.socket.connect(this.port, this.host, () => {
        this.connected = true;
        this.emit('connected');
        resolve();
      });

      this.socket.on('data', (chunk: Buffer) => this.onData(chunk));

      this.socket.on('error', (err: Error) => {
        this.emit('error', err);
        if (!this.connected) reject(err);
      });

      this.socket.on('close', () => {
        this.connected = false;
        this.emit('disconnected');
        this.scheduleReconnect();
      });
    });
  }

  async disconnect(): Promise<void> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
      this.connected = false;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      try {
        await this.connect();
        console.log('[TCP] Reconnected');
      } catch {
        console.log('[TCP] Reconnect failed, retrying in 5s...');
        this.scheduleReconnect();
      }
    }, 5000);
  }
}

export type Transport = SerialTransport | TcpTransport;
