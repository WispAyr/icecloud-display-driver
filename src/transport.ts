/**
 * IceCloud HTTP/CGI Transport
 *
 * Replaces RS-485 serial transport with HTTP CGI calls to the bollard.
 * - Login via /cgi-bin/login.cgi with MD5 hashed password
 * - Cookie-based session management
 * - getConfig/setConfig via CGI for idle text
 * - pushPlateResult via port 80 for real-time LED updates
 */

import http from 'http';
import { createHash } from 'crypto';
import { BollardConfig, BOLLARDS, getAllBollardIds } from './bollards';

export interface IceCloudSession {
  bollardId: string;
  config: BollardConfig;
  cookie: string | null;
  loggedIn: boolean;
  lastLogin: number;
}

const sessions: Map<string, IceCloudSession> = new Map();

function getSession(bollardId: string): IceCloudSession {
  let session = sessions.get(bollardId);
  if (!session) {
    const config = BOLLARDS[bollardId];
    if (!config) throw new Error(`Unknown bollard: ${bollardId}`);
    session = { bollardId, config, cookie: null, loggedIn: false, lastLogin: 0 };
    sessions.set(bollardId, session);
  }
  return session;
}

function httpRequest(
  options: { hostname: string; port: number; path: string; method?: string; headers?: Record<string, string> },
  body?: string
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: options.hostname,
        port: options.port,
        path: options.path,
        method: options.method || 'GET',
        headers: {
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body).toString() } : {}),
          ...options.headers,
        },
        timeout: 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          // Capture set-cookie
          const setCookie = res.headers['set-cookie'];
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    if (body) req.write(body);
    req.end();
  });
}

function httpRequestJson(
  options: { hostname: string; port: number; path: string; method?: string; headers?: Record<string, string> },
  jsonBody?: any
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  const bodyStr = jsonBody ? JSON.stringify(jsonBody) : undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: options.hostname,
        port: options.port,
        path: options.path,
        method: options.method || 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr).toString() } : {}),
          ...options.headers,
        },
        timeout: 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timeout')); });
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// ── Login ──────────────────────────────────────────────────────────────

export async function login(bollardId: string): Promise<void> {
  const session = getSession(bollardId);
  const { config } = session;
  const md5pass = createHash('md5').update(config.password).digest('hex');
  const body = `username=${config.username}&passwd=${md5pass}`;

  const res = await httpRequest(
    { hostname: config.host, port: config.port, path: '/cgi-bin/login.cgi', method: 'POST' },
    body
  );

  // Extract cookie from set-cookie header
  const setCookies = res.headers['set-cookie'];
  if (setCookies && setCookies.length > 0) {
    session.cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  }
  session.loggedIn = true;
  session.lastLogin = Date.now();
  console.log(`[Transport] Logged in to ${config.name} (${config.host})`);
}

async function ensureLoggedIn(bollardId: string): Promise<IceCloudSession> {
  const session = getSession(bollardId);
  // Re-login if never logged in or session older than 10 minutes
  if (!session.loggedIn || Date.now() - session.lastLogin > 10 * 60 * 1000) {
    await login(bollardId);
  }
  return session;
}

async function authedRequest(
  bollardId: string,
  path: string,
  method: string = 'GET',
  body?: string,
  retry = true
): Promise<string> {
  const session = await ensureLoggedIn(bollardId);
  const { config } = session;
  const headers: Record<string, string> = {};
  if (session.cookie) headers['Cookie'] = session.cookie;

  const res = await httpRequest(
    { hostname: config.host, port: config.port, path, method, headers },
    body
  );

  // If unauthorized, re-login and retry once
  if (res.status === 401 && retry) {
    session.loggedIn = false;
    return authedRequest(bollardId, path, method, body, false);
  }

  return res.body;
}

// ── Config Operations ──────────────────────────────────────────────────

export async function getConfig(bollardId: string, key: string = 'led'): Promise<any> {
  const body = await authedRequest(bollardId, `/cgi-bin/get.cgi?key=${key}`);
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

export async function setConfig(bollardId: string, params: Record<string, string | number>): Promise<boolean> {
  const encoded = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  const body = await authedRequest(bollardId, '/cgi-bin/set.cgi', 'POST', encoded);
  return body.trim() === '0';
}

// ── Push Plate Result (Real-time LED) ──────────────────────────────────

export interface PushPlateOptions {
  content: string;
  serialData?: Array<{ serialChannel: number; data: string; dataLen: number }>;
  openDoor?: boolean;
}

export async function pushPlateResult(bollardId: string, options: PushPlateOptions): Promise<boolean> {
  const session = getSession(bollardId);
  const { config } = session;

  const payload = {
    Response_AlarmInfoPlate: {
      info: 'ok',
      content: options.content,
      is_pay: options.openDoor ? 'true' : 'false',
      ...(options.serialData ? { serialData: options.serialData } : {}),
    },
  };

  try {
    const res = await httpRequestJson(
      { hostname: config.host, port: config.webPort, path: '/pushPlateResult', method: 'POST' },
      payload
    );
    return res.status === 200;
  } catch (err: any) {
    console.error(`[Transport] pushPlateResult failed for ${bollardId}: ${err.message}`);
    return false;
  }
}

// ── Health Check ───────────────────────────────────────────────────────

export async function checkHealth(bollardId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureLoggedIn(bollardId);
    const config = await getConfig(bollardId, 'device_param');
    return { ok: !!config };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export async function checkAllHealth(): Promise<Record<string, { ok: boolean; error?: string }>> {
  const results: Record<string, { ok: boolean; error?: string }> = {};
  for (const id of getAllBollardIds()) {
    results[id] = await checkHealth(id);
  }
  return results;
}

// ── Idle Text (via CGI set.cgi) ────────────────────────────────────────

export interface IdleTextConfig {
  line2?: { text: string; color: number }; // color: 0=red, 1=green
  line3?: { text: string; color: number };
  line4?: { text: string; color: number };
}

export async function setIdleText(bollardId: string, config: IdleTextConfig): Promise<boolean> {
  // First get current config to build flat payload
  const ledConfig = await getConfig(bollardId, 'led');
  const led = ledConfig?.led || ledConfig;
  if (!led || !led.rule) throw new Error('Failed to read LED config');

  // Build flat params from current config
  const flat: Record<string, string | number> = {};
  flat['key'] = 'led';

  // Copy non-rule fields
  for (const [k, v] of Object.entries(led)) {
    if (k !== 'rule') flat[k] = v as string | number;
  }

  // Flatten rules
  for (let i = 0; i < led.rule.length; i++) {
    const n = i + 1;
    for (const [field, val] of Object.entries(led.rule[i])) {
      flat[`${field}${n}`] = val as string | number;
    }
  }

  // Apply line changes
  const direction = BOLLARDS[bollardId]?.direction || 'entrance';
  for (const [lineKey, lineConfig] of Object.entries(config)) {
    if (!lineConfig) continue;
    const n = lineKey === 'line2' ? 2 : lineKey === 'line3' ? 3 : 4;

    for (const prefix of ['entrance_idle_custom', 'entrance_busy_custom', 'exit_idle_custom', 'exit_busy_custom']) {
      flat[`${prefix}${n}`] = lineConfig.text;
    }
    for (const prefix of ['entrance_idle_enable', 'entrance_busy_enable', 'exit_idle_enable', 'exit_busy_enable']) {
      flat[`${prefix}${n}`] = lineConfig.text ? 1 : 0;
    }
    for (const prefix of ['entrance_color', 'exit_color', 'entrance_temp_color', 'exit_temp_color', 'entrance_card_color', 'exit_card_color']) {
      flat[`${prefix}${n}`] = lineConfig.color;
    }
  }

  return setConfig(bollardId, flat);
}
