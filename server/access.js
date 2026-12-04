// Who may use Dyzen. The PC itself always can. Another device on the Wi-Fi
// (the iPhone) needs the pairing key, which the PC shows as a QR code. The key
// arrives once as ?k=… and then lives in a cookie.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { db } from './db.js';

const COOKIE = 'dyzen_k';

function loadKey() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'llave'").get();
  if (row?.value) return row.value;
  const key = randomBytes(18).toString('base64url');
  db.prepare("INSERT INTO settings (key, value) VALUES ('llave', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key);
  return key;
}
let KEY = loadKey();

export function rotateKey() {
  db.prepare("DELETE FROM settings WHERE key = 'llave'").run();
  KEY = loadKey();
  return KEY;
}

const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(KEY);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Someone sitting at this PC. Tailscale Serve also connects from 127.0.0.1, but
 * it marks proxied requests with forwarding / identity headers: those are the
 * phone, so they still need the pairing key.
 */
export function isLocal(req) {
  const ip = req.socket.remoteAddress || '';
  const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  const proxied = req.headers['x-forwarded-for'] || req.headers['tailscale-user-login'] || req.headers['tailscale-headers-info'];
  return loopback && !proxied;
}

function cookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

const OPEN_PATHS = new Set(['/manifest.webmanifest', '/sw.js', '/offline.html', '/brand/apple-touch-icon.png', '/brand/icon-192.png', '/brand/icon-512.png',
  '/brand/icon-maskable-192.png', '/brand/icon-maskable-512.png', '/brand/favicon-32.png', '/brand/logo-d.svg']);

export function guard(req, res, next) {
  if (isLocal(req) || OPEN_PATHS.has(req.path)) return next();
  const fromUrl = req.query?.k;
  if (fromUrl && same(fromUrl)) {
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(KEY)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
    return next();
  }
  if (same(cookie(req, COOKIE)) || same(req.headers['x-dyzen-key'])) return next();
  res.status(401);
  if (req.path.startsWith('/api')) return res.json({ error: 'Este celular no está vinculado. Escaneá el código QR que muestra Dyzen en la compu.' });
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;min-height:100dvh;display:grid;place-items:center;background:#050303;color:#e6e6e6;font:16px/1.5 system-ui;text-align:center;padding:24px">
<p>Este celular todavía no está vinculado.<br>En la compu abrí Dyzen → Fotos y escaneá el código con la cámara.</p></body>`);
}

/** The PC's address on the home network (skips virtual adapters). */
export function lanAddress() {
  const found = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (/vEthernet|VirtualBox|VMware|Hyper-V|WSL|Loopback|Tailscale|ZeroTier/i.test(name)) continue;
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const score = a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : 3;
      found.push({ address: a.address, score });
    }
  }
  found.sort((a, b) => a.score - b.score);
  return found[0]?.address || null;
}

export const pairingKey = () => KEY;
export const hasKey = (req) => same(req.query?.k) || same(cookie(req, COOKIE)) || same(req.headers['x-dyzen-key']);
