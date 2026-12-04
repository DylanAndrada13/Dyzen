// The PC side of "use Dyzen from anywhere": keep the PC awake while Dyzen runs,
// reach it through Tailscale (HTTPS, only your devices), start with Windows,
// and turn the screen off or lock the PC from the phone.
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { db } from './db.js';
import { chatNetwork, openChat } from './chats.js';
import { isLocal, lanAddress, pairingKey, currentPairCode, newPairCode } from './access.js';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.DYZEN_PORT || 4317);

const setting = (k, fallback) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? fallback;
const save = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

/* ── Keep awake: Windows won't sleep on its own while Dyzen runs (the screen still can turn off) ── */

let awake = null;
function keepAwake(on) {
  if (!on) { awake?.kill(); awake = null; return; }
  if (awake) return;
  // A tiny PowerShell holds ES_CONTINUOUS | ES_SYSTEM_REQUIRED and exits by itself when Dyzen dies.
  const script = `
Add-Type -Name P -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[W.P]::SetThreadExecutionState([uint32]2147483649) | Out-Null
while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 20 }`;
  awake = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'ignore', windowsHide: true });
  awake.unref();
  awake.on('exit', () => { awake = null; });
}
keepAwake(setting('despierta', '1') === '1');
process.on('exit', () => awake?.kill());

/* ── Start with Windows (current user only, no admin) ── */

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const startCommand = () => `conhost.exe --headless cmd.exe /c "cd /d "${root}" && npm start >> "${join(root, 'data', 'dyzen.log')}" 2>&1"`;

async function autostart() {
  try { await run('reg.exe', ['query', RUN_KEY, '/v', 'Dyzen'], { windowsHide: true }); return true; } catch { return false; }
}
async function setAutostart(on) {
  if (on) await run('reg.exe', ['add', RUN_KEY, '/v', 'Dyzen', '/t', 'REG_SZ', '/d', startCommand(), '/f'], { windowsHide: true });
  else await run('reg.exe', ['delete', RUN_KEY, '/v', 'Dyzen', '/f'], { windowsHide: true }).catch(() => {});
}

/* ── Web links from Dyzen open in Zen (the default browser if Zen isn't there) ── */

const zenExe = () => [
  join(process.env.ProgramFiles || 'C:\\Program Files', 'Zen Browser', 'zen.exe'),
  join(process.env.LOCALAPPDATA || '', 'Zen Browser', 'zen.exe'),
  join(process.env.LOCALAPPDATA || '', 'Programs', 'Zen Browser', 'zen.exe'),
].find((p) => existsSync(p)) || null;

export function openUrl(url) {
  const zen = zenExe();
  if (zen) spawn(zen, [url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/* ── Tailscale ── */

// Checked each time: Tailscale may get installed while Dyzen is running.
const tsExe = () => ['C:\\Program Files\\Tailscale\\tailscale.exe', 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe'].find((p) => existsSync(p)) || null;

export async function tailscale() {
  const exe = tsExe();
  if (!exe) return { installed: false };
  try {
    const { stdout } = await run(exe, ['status', '--json'], { windowsHide: true, timeout: 8000 });
    const s = JSON.parse(stdout);
    const dns = String(s.Self?.DNSName || '').replace(/\.$/, '');
    let serving = false;
    let funnel = false;
    try {
      const { stdout: sv } = await run(exe, ['serve', 'status', '--json'], { windowsHide: true, timeout: 8000 });
      const cfg = JSON.parse(sv || '{}');
      serving = JSON.stringify(cfg.Web || {}).includes(`:${PORT}`);
      funnel = serving && Object.values(cfg.AllowFunnel || {}).some(Boolean);
    } catch {}
    return {
      installed: true,
      state: s.BackendState, // Running | NeedsLogin | Stopped | NoState
      loginUrl: s.AuthURL || null,
      dns: dns || null,
      ip: s.Self?.TailscaleIPs?.find((x) => x.includes('.')) || null,
      serving,
      funnel,
      url: serving && dns ? `https://${dns}` : null,
    };
  } catch (e) {
    return { installed: true, state: 'Stopped', error: String(e.stderr || e.message).trim().slice(0, 300) };
  }
}

/** Publish Dyzen inside the tailnet over HTTPS (only your own devices can open it). */
async function serve() {
  const exe = tsExe();
  try {
    const { stdout, stderr } = await run(exe, ['serve', '--bg', `http://127.0.0.1:${PORT}`], { windowsHide: true, timeout: 8000 });
    return { ok: true, out: `${stdout}${stderr}` };
  } catch (e) {
    const out = `${e.stdout || ''}${e.stderr || ''}${e.message || ''}`;
    // First time, Tailscale asks to turn on HTTPS for the tailnet: it prints a link.
    const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0] || null;
    return { ok: false, link, out: out.trim().slice(0, 600) };
  }
}

/**
 * Open Dyzen to the internet with Tailscale Funnel, so the app hosted on Vercel
 * can reach it from any phone. Every request still needs the pairing key.
 */
async function openFunnel() {
  const exe = tsExe();
  try {
    const { stdout, stderr } = await run(exe, ['funnel', '--bg', `http://127.0.0.1:${PORT}`], { windowsHide: true, timeout: 12000 });
    const ts = await tailscale();
    if (ts.dns) save('pc_url', `https://${ts.dns}`);
    return { ok: true, out: `${stdout}${stderr}` };
  } catch (e) {
    const out = `${e.stdout || ''}${e.stderr || ''}${e.message || ''}`;
    // First time Tailscale asks to allow Funnel (and HTTPS) for this PC: it prints a link.
    const link = out.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0] || null;
    return { ok: false, link, out: out.trim().slice(0, 600) };
  }
}

/** The address the phone should open, best first. */
export async function phoneUrls() {
  const ts = await tailscale().catch(() => ({}));
  const key = pairingKey();
  const lan = lanAddress();
  const web = setting('web_url', '');
  return {
    web: web || null,
    remote: web && ts.funnel ? `${web}/?k=${key}#inicio` : ts.url ? `${ts.url}/?k=${key}#inicio` : null,
    lan: lan ? `http://${lan}:${PORT}/?k=${key}#inicio` : null,
    tailscale: ts,
  };
}

/* ── Routes ── */

export const sistema = express.Router();
const pcOnly = (req, res, next) => (isLocal(req) ? next() : res.status(403).json({ error: 'Esto solo se puede cambiar desde la compu.' }));

sistema.get('/', async (req, res) => {
  const local = isLocal(req);
  const body = { local, despierta: setting('despierta', '1') === '1' };
  if (local) {
    body.autoarranque = await autostart();
    Object.assign(body, await phoneUrls());
  }
  res.json(body);
});

sistema.post('/despierta', pcOnly, (req, res) => {
  const on = Boolean(req.body?.on);
  save('despierta', on ? '1' : '0');
  keepAwake(on);
  res.json({ despierta: on });
});

sistema.post('/autoarranque', pcOnly, async (req, res) => {
  try { await setAutostart(Boolean(req.body?.on)); res.json({ autoarranque: await autostart() }); }
  catch (e) { res.status(500).json({ error: `No pude cambiarlo: ${e.message}` }); }
});

sistema.post('/tailscale/serve', pcOnly, async (req, res) => {
  if (!tsExe()) return res.status(400).json({ error: 'Tailscale no está instalado.' });
  const r = await serve();
  res.json({ ...r, tailscale: await tailscale() });
});

sistema.post('/tailscale/funnel', pcOnly, async (req, res) => {
  if (!tsExe()) return res.status(400).json({ error: 'Tailscale no está instalado.' });
  const r = await openFunnel();
  res.json({ ...r, tailscale: await tailscale() });
});

/** The address Vercel gave the app, e.g. https://dyzen.vercel.app. */
sistema.put('/web', pcOnly, (req, res) => {
  const raw = String(req.body?.url || '').trim();
  if (!raw) { save('web_url', ''); return res.json({ web: null }); }
  let url;
  try { url = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`); } catch { return res.status(400).json({ error: 'Esa dirección no parece válida.' }); }
  if (url.protocol !== 'https:') return res.status(400).json({ error: 'La dirección de Vercel empieza con https://' });
  save('web_url', url.origin);
  res.json({ web: url.origin });
});

/** The code to type in the Home Screen app (PC only). */
sistema.get('/codigo', pcOnly, (req, res) => res.json(req.query.nuevo ? newPairCode() : currentPairCode()));

/** A link clicked in Dyzen on this PC: chats in the WhatsApp app or the chats window, the rest in Zen. */
sistema.post('/abrir', pcOnly, async (req, res) => {
  let url;
  try { url = new URL(String(req.body?.url || '')); } catch { return res.status(400).json({ error: 'Link inválido.' }); }
  if (!/^https?:$/.test(url.protocol)) return res.status(400).json({ error: 'Solo abro links web.' });
  if (chatNetwork(url.href)) {
    try { return res.json({ ok: true, via: await openChat(url.href) }); } catch { /* no window: fall back to Zen */ }
  }
  openUrl(url.href);
  res.json({ ok: true, zen: Boolean(zenExe()) });
});

/** Open the Tailscale app so the user signs in themself. */
sistema.post('/tailscale/abrir', pcOnly, async (req, res) => {
  const ts = await tailscale();
  if (ts.loginUrl) openUrl(ts.loginUrl);
  else if (tsExe()) spawn(tsExe(), ['up'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  res.json({ ok: true });
});

// From the phone too: the PC keeps working with the screen off or locked.
sistema.post('/pantalla', (req, res) => {
  const ps = `Add-Type -Name M -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern int PostMessage(int h, int m, int w, int l);'; [W.M]::PostMessage(0xffff, 0x0112, 0xF170, 2) | Out-Null`;
  spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true });
  res.json({ ok: true });
});
sistema.post('/bloquear', (req, res) => {
  spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { stdio: 'ignore', windowsHide: true });
  res.json({ ok: true });
});
