// Photos from the iPhone to this PC. The phone streams each file straight to
// disk (no size limit, no temp copy in memory) into <carpeta>/<YYYY-MM-DD>/.
import express from 'express';
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, utimesSync } from 'node:fs';
import { basename, extname, isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import QRCode from 'qrcode';
import { db } from './db.js';
import { isLocal, rotateKey } from './access.js';
import { phoneUrls } from './sistema.js';

const IMAGE = new Set(['.jpg', '.jpeg', '.heic', '.heif', '.png', '.gif', '.webp', '.avif', '.dng', '.tif', '.tiff']);
const VIDEO = new Set(['.mov', '.mp4', '.m4v', '.3gp', '.hevc']);
const SHOWABLE = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif']);

export const fotosDir = () =>
  db.prepare("SELECT value FROM settings WHERE key = 'fotos_dir'").get()?.value || join(homedir(), 'Pictures', 'Dyzen');

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function safeName(raw) {
  const name = basename(String(raw || '')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 140);
  return name || `foto-${Date.now()}.jpg`;
}

function kind(name) {
  const ext = extname(name).toLowerCase();
  return IMAGE.has(ext) ? 'foto' : VIDEO.has(ext) ? 'video' : null;
}

function recent(limit = 60) {
  const root = fotosDir();
  if (!existsSync(root)) return [];
  const days = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name)).map((d) => d.name).sort().reverse();
  const out = [];
  for (const day of days) {
    for (const name of readdirSync(join(root, day))) {
      const k = kind(name);
      if (!k || name.endsWith('.part')) continue;
      const st = statSync(join(root, day, name));
      out.push({ day, name, kind: k, size: st.size, at: st.ctimeMs, showable: SHOWABLE.has(extname(name).toLowerCase()) });
    }
    if (out.length >= limit * 2) break;
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}

const qrSvg = (text) => QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b0707', light: '#f2ecea' } });

export const fotos = express.Router();

// QR for the pairing link (PC only: it contains the key).
fotos.get('/qr', async (req, res) => {
  if (!isLocal(req)) return res.status(403).json({ error: 'Solo desde la compu.' });
  const u = String(req.query.u || '');
  if (!/^https?:\/\//.test(u) || u.length > 400) return res.status(400).json({ error: 'Link inválido.' });
  res.json({ qr: await qrSvg(u) });
});

fotos.get('/', async (req, res) => {
  const local = isLocal(req);
  const items = recent();
  const day = today();
  const body = { local, dir: fotosDir(), hoy: items.filter((i) => i.day === day).length, items };
  if (local) {
    // Through Tailscale when it's ready (works anywhere), else the home Wi-Fi.
    const urls = await phoneUrls();
    body.phoneUrl = (urls.remote || urls.lan)?.replace('#inicio', '#fotos') || null;
    body.remote = Boolean(urls.remote);
    body.qr = body.phoneUrl ? await qrSvg(body.phoneUrl) : null;
  }
  res.json(body);
});

// PUT /api/fotos/subir?name=IMG_0001.JPG&mtime=1733300000000  body = the file
fotos.put('/subir', async (req, res) => {
  const name = safeName(req.query.name);
  if (!kind(name)) return res.status(415).json({ error: `${name}: solo fotos y videos.` });
  const dir = join(fotosDir(), today());
  mkdirSync(dir, { recursive: true });
  const part = join(dir, `.${randomBytes(6).toString('hex')}.part`);
  try {
    await pipeline(req, createWriteStream(part));
  } catch {
    try { unlinkSync(part); } catch {}
    return res.status(499).json({ error: `${name}: se cortó la subida.` });
  }
  const size = statSync(part).size;
  if (!size) { unlinkSync(part); return res.status(400).json({ error: `${name}: llegó vacía.` }); }

  // Same name and same size already here: it's the same photo sent twice.
  let target = join(dir, name);
  if (existsSync(target) && statSync(target).size === size) {
    unlinkSync(part);
    return res.json({ name, skipped: true });
  }
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 2; existsSync(target); i++) target = join(dir, `${stem} (${i})${ext}`);
  renameSync(part, target);
  const mtime = Number(req.query.mtime);
  if (mtime > 946684800000 && mtime < Date.now() + 86400000) {
    try { utimesSync(target, new Date(), new Date(mtime)); } catch {}
  }
  res.json({ name: basename(target), size, skipped: false });
});

fotos.get('/archivo/:day/:name', (req, res) => {
  const { day, name } = req.params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || name !== basename(name) || !kind(name)) return res.status(404).end();
  const file = join(fotosDir(), day, name);
  if (!existsSync(file)) return res.status(404).end();
  res.sendFile(file, { maxAge: '1h' });
});

// The PC-only actions below never run for the phone.
const pcOnly = (req, res, next) => (isLocal(req) ? next() : res.status(403).json({ error: 'Esto solo se puede hacer desde la compu.' }));

fotos.post('/abrir', pcOnly, (req, res) => {
  const dir = fotosDir();
  mkdirSync(dir, { recursive: true });
  spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
  res.json({ ok: true });
});

fotos.put('/carpeta', pcOnly, (req, res) => {
  const dir = String(req.body?.dir || '').trim();
  if (!dir || !isAbsolute(dir)) return res.status(400).json({ error: 'Escribí la ruta completa de la carpeta, por ejemplo D:\\Fotos.' });
  try { mkdirSync(dir, { recursive: true }); } catch { return res.status(400).json({ error: 'No pude crear esa carpeta.' }); }
  db.prepare("INSERT INTO settings (key, value) VALUES ('fotos_dir', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(dir);
  res.json({ dir });
});

// Unlink every phone: a new key makes old QR codes and cookies useless.
fotos.post('/nuevo-codigo', pcOnly, (req, res) => { rotateKey(); res.json({ ok: true }); });
