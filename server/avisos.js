// Notifications on the iPhone (Web Push). iOS only allows them for Dyzen added
// to the Home Screen and opened over HTTPS, which is what Tailscale gives us.
// The content is encrypted end to end: Apple's push service only relays it.
import express from 'express';
import * as webpush from 'web-push';
import { db } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  sub TEXT NOT NULL,
  device TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

function vapid() {
  const get = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;
  let pub = get('vapid_public');
  let priv = get('vapid_private');
  if (!pub || !priv) {
    const keys = webpush.generateVAPIDKeys();
    pub = keys.publicKey;
    priv = keys.privateKey;
    const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    up.run('vapid_public', pub);
    up.run('vapid_private', priv);
  }
  return { pub, priv };
}
const keys = vapid();
webpush.setVapidDetails('mailto:dyzen@example.com', keys.pub, keys.priv);

/** Send to every subscribed phone. Never throws. */
export async function notify({ title, body, url = '/#inicio', tag }) {
  const subs = db.prepare('SELECT endpoint, sub FROM push_subs').all();
  const payload = JSON.stringify({ title, body, url, tag });
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(JSON.parse(s.sub), payload, { TTL: 3600, urgency: 'high' });
    } catch (e) {
      // Gone or expired subscription: forget it.
      if (e.statusCode === 404 || e.statusCode === 410) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(s.endpoint);
      else console.warn('Aviso no enviado:', e.statusCode || e.message);
    }
  }));
}

export const avisos = express.Router();

avisos.get('/', (req, res) => {
  res.json({ publicKey: keys.pub, count: db.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n });
});

avisos.post('/suscribir', (req, res) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !sub?.keys?.p256dh) return res.status(400).json({ error: 'Suscripción inválida.' });
  db.prepare('INSERT INTO push_subs (endpoint, sub, device) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET sub = excluded.sub')
    .run(sub.endpoint, JSON.stringify(sub), String(req.headers['user-agent'] || '').slice(0, 200));
  res.json({ ok: true });
});

avisos.post('/desuscribir', (req, res) => {
  if (req.body?.endpoint) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(req.body.endpoint);
  res.json({ ok: true });
});

avisos.post('/probar', async (req, res) => {
  await notify({ title: 'Dyzen', body: 'Los avisos funcionan.', tag: 'prueba' });
  res.json({ ok: true });
});
