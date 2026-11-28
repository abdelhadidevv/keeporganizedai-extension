import {
  decode, Fault, inputs, MAX_BYTES, readOnly, transcript, type Frame
} from './protocol';
import {
  SETTINGS, STATUS, settingsSchema, type Session
} from './settings';
import { dispatch } from './dispatcher';

const alarm = 'local-mcp-reconnect';
interface PendingApproval {
  hash: string;
  finish: (approved: boolean, error?: Fault) => void;
}
let current: WebSocket | undefined;
let generation = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let attempts = 0;
let cancel: AbortController | undefined;
const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const status = (state: string) => chrome.storage.session.set({ [STATUS]: state });

async function connect(): Promise<void> {
  generation += 1;
  const epoch = generation;
  clearTimeout(retry);
  cancel?.abort();
  current?.close();
  current = undefined;
  const stored = await chrome.storage.local.get(SETTINGS);
  if (epoch !== generation) return;
  const parsed = settingsSchema.safeParse(stored[SETTINGS]);
  if (!parsed.success || !parsed.data.enabled) {
    await chrome.alarms.clear(alarm);
    await status('disabled');
    return;
  }
  const config = parsed.data;
  const major = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent)?.[1];
  if (!major || Number(major) < 116) {
    await status('error — MCP requires Chromium 116 or newer');
    return;
  }
  const socket = new WebSocket(`ws://127.0.0.1:${config.port}/`);
  current = socket;
  const controller = new AbortController();
  cancel = controller;
  const active = () => (
    generation === epoch && socket.readyState === WebSocket.OPEN && !controller.signal.aborted
  );
  const session: Session = {
    active, writes: config.writes, signal: controller.signal,
  };
  const send = (f: Frame) => {
    const text = JSON.stringify(f);
    if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Fault('INVALID_INPUT', 'Result too large; narrow the request.');
    if (active()) socket.send(text);
  };
  const approvals = new Map<string, PendingApproval>();
  const cancelApprovals = (error: Fault) => {
    approvals.forEach((entry) => entry.finish(false, error));
  };
  const abortApprovals = () => cancelApprovals(new Fault('NOT_CONNECTED'));
  controller.signal.addEventListener('abort', abortApprovals, { once: true });
  function requestApproval(id: string, summary: string, hash: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (approvals.has(id)) {
        reject(new Fault('CONFLICT'));
        return;
      }
      let timer: ReturnType<typeof setTimeout>;
      const entry: PendingApproval = {
        hash,
        finish: (approved: boolean, error?: Fault) => {
          if (approvals.get(id) !== entry) return;
          approvals.delete(id);
          clearTimeout(timer);
          if (error) reject(error);
          else if (approved) resolve();
          else reject(new Fault('USER_DENIED'));
        },
      };
      approvals.set(id, entry);
      timer = setTimeout(() => entry.finish(false, new Fault('TIMEOUT')), 60_000);
      try {
        send({
          v: 1,
          type: 'approval_request',
          id,
          hash,
          summary,
        });
      } catch (error) {
        entry.finish(false, error instanceof Fault ? error : new Fault('INTERNAL_ERROR'));
      }
    });
  }
  let state: 'challenge' | 'checking' | 'ready' | 'connected' = 'challenge';
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let seen = Date.now();
  const deadline = setTimeout(() => socket.close(), 6000);
  const client = hex(crypto.getRandomValues(new Uint8Array(32)));
  const recent = new Map<string, number>();
  let pending = 0;
  let burst = 0;
  let burstStart = Date.now();
  status('pairing');
  socket.onopen = () => send({ v: 1, type: 'hello', client });
  socket.onmessage = async ({ data }) => {
    try {
      if (!active() || typeof data !== 'string') throw Error();
      if (Date.now() - burstStart >= 1000) {
        burst = 0;
        burstStart = Date.now();
      }
      burst += 1;
      if (burst > 60) throw Error();
      const f = decode(data);
      if (state === 'challenge' && f.type === 'challenge') {
        state = 'checking';
        const key = await crypto.subtle.importKey(
          'raw',
          bytes(config.secret),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign', 'verify']
        );
        const text = (role: 'server' | 'extension') => new TextEncoder().encode(transcript(role, client, f.server));
        if (!(await crypto.subtle.verify('HMAC', key, bytes(f.proof), text('server')))) throw Error();
        const proof = hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, text('extension'))));
        state = 'ready';
        send({
          v: 1, type: 'proof', proof, writes: config.writes
        });
      } else if (state === 'ready' && f.type === 'ready') {
        clearTimeout(deadline);
        state = 'connected';
        attempts = 0;
        await status('connected');
        if (!active()) return;
        heartbeat = setInterval(() => {
          if (Date.now() - seen > 50_000) socket.close();
          else send({ v: 1, type: 'heartbeat' });
        }, 20_000);
      } else if (state === 'connected' && f.type === 'heartbeat') seen = Date.now();
      else if (state === 'connected' && f.type === 'approval_decision') {
        const entry = approvals.get(f.id);
        if (!entry || entry.hash !== f.hash) throw Error();
        entry.finish(f.approved);
      } else if (state === 'connected' && f.type === 'request') {
        pending += 1;
        try {
          if (pending > 16) throw new Fault('CONFLICT');
          const input = inputs[f.method].safeParse(f.params);
          if (!input.success) throw new Fault('INVALID_INPUT');
          if (!readOnly.has(f.method)) {
            if (!session.writes) throw new Fault('PERMISSION_DENIED');
            recent.forEach((expiry, id) => { if (Date.now() >= expiry) recent.delete(id); });
            if (recent.has(f.id) || recent.size >= 256) throw new Fault('CONFLICT');
            recent.set(f.id, Date.now() + 120_000);
          }
          const requestSession: Session = {
            ...session,
            requestApproval: (summary, hash) => requestApproval(f.id, summary, hash),
          };
          send({
            v: 1,
            type: 'result',
            id: f.id,
            result: await dispatch(f.method, input.data, requestSession),
          });
        } catch (e) {
          const fault = e instanceof Fault ? e : new Fault('INTERNAL_ERROR');
          send({
            v: 1, type: 'error', id: f.id, code: fault.code, message: fault.message
          });
        } finally {
          pending -= 1;
        }
      } else throw Error();
    } catch {
      socket.close();
    }
  };
  socket.onclose = () => {
    clearTimeout(deadline);
    clearInterval(heartbeat);
    controller.abort();
    cancelApprovals(new Fault('NOT_CONNECTED'));
    if (epoch !== generation) return;
    current = undefined;
    status(
      state === 'connected' ? 'disconnected' : 'disconnected — check port, secret and profile ID'
    );
    const delay = Math.min(60_000, 2000 * 2 ** Math.min(attempts, 5)) + Math.random() * 1000;
    attempts += 1;
    // eslint-disable-next-line no-use-before-define -- Deferred reconnect.
    retry = setTimeout(wake, delay);
    chrome.alarms.create(alarm, { delayInMinutes: 1 });
  };
}
function wake(): void {
  if (!current) connect().catch(() => status('error'));
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS in changes) connect().catch(() => status('error'));
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === alarm) wake();
});
chrome.runtime.onStartup.addListener(wake);
wake();
