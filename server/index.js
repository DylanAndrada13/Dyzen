import express from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getSettings } from './db.js';
import { RUBROS, GRUPOS, PROVINCIAS, CIUDADES, rubroById } from './rubros.js';
import { searchSocial, searchGooglePlaces, searchOsm, manualSearchLinks } from './sources.js';
import { startJob, getJob, stopJob, startReview, reviewStatus } from './finder.js';
import { refreshCandidates } from './candidatos.js';
import { sessions, openLoginWindow, closeLoginWindow, importFromZen } from './browser.js';
import { instagramHandle, tiktokHandle, facebookPage, normalizeArPhone, websiteKind } from './contact.js';
import { guard, lanAddress, hasKey, isLocal, pairingKey, redeemPairCode } from './access.js';
import { fotos } from './fotos.js';
import { codigo } from './codigo.js';
import { sistema } from './sistema.js';
import { avisos } from './avisos.js';
import { borradores, queueDrafts } from './borradores.js';
import { startGymJob, gymJob, stopGymJob, dropOnePersonGyms, offerToSavedGyms } from './gimnasios.js';

const app = express();
// The app hosted on Vercel sends big uploads (photos, videos) straight here,
// skipping Vercel's 4.5 MB limit. Those requests carry the pairing key in a
// header, never a cookie, so any origin may ask; guard() still checks the key.
app.use((req, res, next) => {
  if (!req.headers.origin || !req.path.startsWith('/api/')) return next();
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-dyzen-key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(guard);
app.use(express.json({ limit: '1mb' }));
app.use('/api/fotos', fotos);
app.use('/api/codigo', codigo);
app.use('/api/sistema', sistema);
app.use('/api/avisos', avisos);
app.use('/api/borradores', borradores);

// Installed on the iPhone Home Screen, the app has its own cookies: the start URL
// carries the pairing key, but only for a device that already has it.
app.get('/manifest.webmanifest', (req, res) => {
  const paired = isLocal(req) || hasKey(req);
  res.type('application/manifest+json').set('Cache-Control', 'no-store').send(JSON.stringify({
    id: '/',
    name: 'Dyzen', short_name: 'Dyzen',
    description: 'Clientes, fotos y código desde el celular.',
    lang: 'es-AR', dir: 'ltr',
    display: 'standalone', orientation: 'portrait',
    background_color: '#050303', theme_color: '#050303',
    categories: ['business', 'productivity'],
    ...(paired ? { start_url: `/?k=${pairingKey()}#inicio` } : { start_url: '/#inicio' }),
    scope: '/',
    icons: [
      { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/brand/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Clientes', url: '/#clientes', icons: [{ src: '/brand/icon-192.png', sizes: '192x192' }] },
      { name: 'Buscar clientes', url: '/#buscar', icons: [{ src: '/brand/icon-192.png', sizes: '192x192' }] },
      { name: 'Prospectos', url: '/#prospectos', icons: [{ src: '/brand/icon-192.png', sizes: '192x192' }] },
      { name: 'Código', url: '/#codigo', icons: [{ src: '/brand/icon-192.png', sizes: '192x192' }] },
    ],
  }));
});

// trabajando = a current client; cerrado = the work is done. Neither shows up in searches again.
const STATUSES = ['nuevo', 'contactado', 'respondio', 'interesado', 'trabajando', 'cerrado', 'descartado'];
const LEAD_FIELDS = ['source', 'source_id', 'name', 'rubro', 'city', 'address', 'phone', 'whatsapp', 'phone_kind',
  'instagram', 'facebook', 'tiktok', 'website', 'website_kind', 'profile_url', 'snippet', 'lat', 'lon'];
const EDITABLE = ['name', 'rubro', 'city', 'address', 'phone', 'instagram', 'facebook', 'tiktok', 'website', 'status', 'notes', 'followup_at'];

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((err) => {
  res.status(err.code === 'NO_KEY' ? 412 : 500).json({ error: err.message, code: err.code });
});

// Serve the linked Pinterest HLS pin through the Dyzen origin. Pinterest's
// video CDN does not allow the app's origin in CORS, so hls.js cannot fetch it
// directly. Keep the upstream host and pin fixed to avoid an open proxy.
const MEDIA_CACHE = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'media-cache');
const PINTEREST_HLS_BASE = 'https://v1.pinimg.com/videos/iht/hls/8c/27/93/';
const PINTEREST_VIDEO_HASH = '8c27933fd5b78e208d4a386f5587835f';
const PINTEREST_VIDEO_FILE = new RegExp(`^${PINTEREST_VIDEO_HASH}(?:_[a-z0-9]+)?\\.(?:m3u8|cmfv|cmfa)$`);
app.get('/api/media/pinterest/:file', wrap(async (req, res) => {
  const file = String(req.params.file || '');
  if (!PINTEREST_VIDEO_FILE.test(file)) return res.status(404).end();
  // Video pieces are kept on the PC after the first time: the background no longer
  // depends on Pinterest, and the phone gets it faster.
  const cached = join(MEDIA_CACHE, file);
  if (!file.endsWith('.m3u8') && !req.headers.range && existsSync(cached)) {
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return res.type(file.endsWith('cmfa') ? 'audio/mp4' : 'video/mp4').send(readFileSync(cached));
  }
  const headers = {};
  if (req.headers.range) headers.Range = req.headers.range;
  const upstream = await fetch(new URL(file, PINTEREST_HLS_BASE), { headers });
  if (!upstream.ok) return res.status(upstream.status).end();
  res.status(upstream.status);
  for (const name of ['content-type', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  if (file.endsWith('.m3u8')) {
    const manifest = await upstream.text();
    const rewrite = (name) => `/api/media/pinterest/${encodeURIComponent(name)}`;
    const localizeUri = (_match, uri) => {
      const name = uri.split('/').pop();
      return PINTEREST_VIDEO_FILE.test(name) ? `URI="${rewrite(name)}"` : `URI="${uri}"`;
    };
    const body = manifest
      .replace(/URI="([^"]+)"/g, localizeUri)
      .split('\n')
      .map((line) => {
        const name = line.trim();
        return PINTEREST_VIDEO_FILE.test(name) ? rewrite(name) : line;
      })
      .join('\n');
    return res.type('application/vnd.apple.mpegurl').send(body);
  }
  const data = Buffer.from(await upstream.arrayBuffer());
  if (upstream.status === 200) { try { mkdirSync(MEDIA_CACHE, { recursive: true }); writeFileSync(cached, data); } catch { /* serve it anyway */ } }
  return res.send(data);
}));

/** The Home Screen app trades the code the PC shows for the pairing key. */
app.post('/api/vincular', (req, res) => {
  const r = redeemPairCode(req.body?.codigo);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ key: r.key });
});

app.get('/api/meta', (req, res) => {
  res.json({
    rubros: RUBROS.map(({ id, label, q, grupo }) => ({ id, label, q, grupo })),
    grupos: GRUPOS,
    lugares: [...new Set([...CIUDADES, ...PROVINCIAS])],
    statuses: STATUSES,
    keys: { brave: Boolean(process.env.BRAVE_API_KEY), google: Boolean(process.env.GOOGLE_PLACES_KEY) },
    settings: getSettings(),
    pc: getSettings().pc_url || null,
    local: isLocal(req),
  });
});

app.post('/api/search', wrap(async (req, res) => {
  const { rubro: rubroId, lugar, fuente, page, pageToken, soloSinWeb = true } = req.body || {};
  const rubro = rubroById(rubroId);
  if (!rubro || !lugar?.trim()) return res.status(400).json({ error: 'Elegí un rubro y un lugar.' });
  const args = { rubro, lugar: lugar.trim(), page, pageToken };
  let result;
  if (['instagram', 'facebook', 'tiktok'].includes(fuente)) result = await searchSocial({ ...args, network: fuente });
  else if (fuente === 'google') result = await searchGooglePlaces(args);
  else if (fuente === 'osm') result = await searchOsm(args);
  else return res.status(400).json({ error: 'Fuente desconocida.' });

  // Only the ones in this page of results, not the whole table.
  const ids = result.leads.map((l) => l.source_id).filter(Boolean);
  const igs = result.leads.map((l) => l.instagram).filter(Boolean);
  const known = new Set(ids.length ? db.prepare(`SELECT source_id FROM leads WHERE source_id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => r.source_id) : []);
  const knownIg = new Set(igs.length ? db.prepare(`SELECT instagram FROM leads WHERE instagram IN (${igs.map(() => '?').join(',')})`).all(...igs).map((r) => r.instagram) : []);
  let leads = result.leads.map((l) => ({ ...l, saved: known.has(l.source_id) || (l.instagram && knownIg.has(l.instagram)) }));
  const total = leads.length;
  if (soloSinWeb) leads = leads.filter((l) => l.website_kind !== 'real');
  res.json({ ...result, leads, total, hiddenWithWeb: total - leads.length });
}));

// Background finder: keywords → Instagram / TikTok / Facebook profiles without a website.
app.post('/api/jobs', (req, res) => {
  const { keywords, lugar, redes } = req.body || {};
  if (!Array.isArray(keywords) || !keywords.some((k) => String(k).trim())) return res.status(400).json({ error: 'Escribí al menos una palabra, por ejemplo perfumería.' });
  if (!Array.isArray(redes) || !redes.length) return res.status(400).json({ error: 'Elegí al menos una red.' });
  res.json({ job: startJob({ keywords, lugar, redes }) });
});
app.get('/api/cuentas', wrap(async (req, res) => res.json(await sessions())));
app.post('/api/cuentas/conectar', wrap(async (req, res) => { await openLoginWindow(); res.json(await sessions()); }));
app.post('/api/cuentas/zen', wrap(async (req, res) => { await importFromZen(); res.json(await sessions()); }));
app.post('/api/cuentas/listo', wrap(async (req, res) => { await closeLoginWindow(); res.json(await sessions()); }));
app.get('/api/jobs/current', (req, res) => res.json({ job: getJob() }));
// Gyms that already use someone else's app or system: offer them their own.
app.post('/api/gimnasios', (req, res) => {
  if (getJob()?.status === 'running') return res.status(409).json({ error: 'Esperá a que termine la otra búsqueda.' });
  res.json({ job: startGymJob(req.body || {}) });
});
app.get('/api/gimnasios', (req, res) => res.json({ job: gymJob() }));
app.post('/api/gimnasios/stop', (req, res) => res.json({ job: stopGymJob() }));
app.post('/api/gimnasios/limpiar', (req, res) => res.json({ descartados: dropOnePersonGyms(), conOferta: offerToSavedGyms() }));
app.post('/api/jobs/stop', (req, res) => res.json({ job: stopJob() }));

app.get('/api/search/links', (req, res) => {
  const rubro = rubroById(req.query.rubro);
  if (!rubro || !req.query.lugar) return res.status(400).json({ error: 'Elegí un rubro y un lugar.' });
  res.json({ links: manualSearchLinks({ rubro, lugar: String(req.query.lugar) }) });
});

const insertLead = db.prepare(`INSERT OR IGNORE INTO leads (${LEAD_FIELDS.join(',')}) VALUES (${LEAD_FIELDS.map(() => '?').join(',')})`);

app.post('/api/leads', (req, res) => {
  const list = Array.isArray(req.body?.leads) ? req.body.leads : [];
  let added = 0;
  for (const l of list) {
    if (!l?.name) continue;
    const r = insertLead.run(...LEAD_FIELDS.map((f) => (l[f] === undefined ? null : l[f])));
    added += Number(r.changes);
  }
  res.json({ added });
});

/** Save a lead from a pasted Instagram / Facebook / TikTok / wa.me link or phone. */
app.post('/api/leads/from-link', (req, res) => {
  const { link = '', name, rubro, city } = req.body || {};
  const ig = instagramHandle(link.includes('instagram.com') ? link : null);
  const tt = tiktokHandle(link);
  const fb = link.includes('facebook.com') ? facebookPage(link) : null;
  const waMatch = link.match(/wa\.me\/(\d+)|phone=(\d+)/);
  const phone = waMatch ? (waMatch[1] || waMatch[2]) : (/^[\d\s()+-]{8,}$/.test(link.trim()) ? link.trim() : null);
  const n = normalizeArPhone(phone);
  const network = ig ? 'instagram' : tt ? 'tiktok' : fb ? 'facebook' : n ? 'whatsapp' : null;
  if (!network) return res.status(400).json({ error: 'No reconozco ese link. Pegá un perfil de Instagram, Facebook o TikTok, un link de wa.me o un teléfono.' });
  const handle = ig || tt || fb || n.wa;
  const lead = {
    source: 'manual', source_id: `${network}:${handle}`, name: name?.trim() || (ig || tt ? `@${handle}` : handle),
    rubro: rubro || null, city: city || null, instagram: ig, tiktok: tt, facebook: fb,
    profile_url: /^https?:/.test(link) ? link.trim() : null, website_kind: 'unknown',
    phone: n ? phone : null, whatsapp: n?.wa || null, phone_kind: n?.kind || null,
  };
  const r = insertLead.run(...LEAD_FIELDS.map((f) => lead[f] ?? null));
  if (!r.changes) return res.status(409).json({ error: 'Ese contacto ya está en tus prospectos.' });
  queueDrafts([Number(r.lastInsertRowid)]);
  res.json({ lead: db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lastInsertRowid) });
});

/**
 * Leads, one page at a time and filtered in the database (never the whole table).
 * ?status=a,b  ?q=text  ?rubro=  ?red=instagram|tiktok|facebook|google|osm|manual
 * ?contacto=whatsapp|instagram|alguno  ?seguimiento=1 (due to write again)
 * ?vista=agenda (only what the dashboard draws: recent activity and follow-ups)
 * ?limit= (default 30, max 100)  ?offset=
 */
const LIVE = "('contactado','respondio','interesado')";
app.get('/api/leads', (req, res) => {
  const { q, rubro, red, contacto, seguimiento, vista } = req.query;
  const where = [];
  const params = [];
  const statuses = String(req.query.status || '').split(',').filter((x) => STATUSES.includes(x));
  if (statuses.length) { where.push(`status IN (${statuses.map(() => '?').join(',')})`); params.push(...statuses); }
  if (q && String(q).trim()) {
    const like = `%${String(q).trim()}%`;
    where.push('(name LIKE ? OR city LIKE ? OR instagram LIKE ? OR tiktok LIKE ? OR notes LIKE ?)');
    params.push(like, like, like, like, like);
  }
  if (rubro) { where.push('rubro = ?'); params.push(String(rubro)); }
  if (red) { where.push('source = ?'); params.push(String(red)); }
  if (contacto === 'whatsapp') where.push('whatsapp IS NOT NULL');
  else if (contacto === 'instagram') where.push('instagram IS NOT NULL');
  else if (contacto === 'alguno') where.push('(whatsapp IS NOT NULL OR instagram IS NOT NULL)');
  if (req.query.candidato) where.push('candidato IS NOT NULL');
  if (seguimiento) where.push(`followup_at IS NOT NULL AND followup_at <= date('now') AND status IN ${LIVE}`);
  if (vista === 'agenda') {
    where.push(`((followup_at BETWEEN date('now','-30 days') AND date('now','+30 days') AND status IN ${LIVE})
      OR contacted_at >= date('now','-14 days') OR created_at >= date('now','-14 days'))`);
  }
  const cond = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = vista === 'agenda' ? 500 : Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM leads ${cond}`).get(...params).n;
  // Possible candidates first, then WhatsApp (for the sending queue).
  const order = contacto ? "coalesce(candidato_score, 0) DESC, CASE WHEN whatsapp IS NOT NULL THEN 0 ELSE 1 END, id DESC"
    : "CASE WHEN followup_at IS NOT NULL AND followup_at <= date('now') THEN 0 ELSE 1 END, updated_at DESC";
  const leads = db.prepare(`SELECT * FROM leads ${cond} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset);
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM leads GROUP BY status').all().map((r) => [r.status, r.n]));
  const due = db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE followup_at IS NOT NULL AND followup_at <= date('now') AND status IN ${LIVE}`).get().n;
  res.json({ leads, total, hasMore: offset + leads.length < total, counts, due });
});

/** The Clientes home: what to do now, current clients and the latest contacted. */
app.get('/api/resumen', (req, res) => {
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM leads GROUP BY status').all().map((r) => [r.status, r.n]));
  const due = db.prepare("SELECT COUNT(*) AS n FROM leads WHERE followup_at IS NOT NULL AND followup_at <= date('now') AND status IN ('contactado','respondio','interesado')").get().n;
  const reachable = db.prepare("SELECT COUNT(*) AS n FROM leads WHERE status = 'nuevo' AND (whatsapp IS NOT NULL OR instagram IS NOT NULL)").get().n;
  const trabajando = db.prepare("SELECT * FROM leads WHERE status = 'trabajando' ORDER BY updated_at DESC LIMIT 20").all();
  const recientes = db.prepare("SELECT * FROM leads WHERE contacted_at IS NOT NULL AND status NOT IN ('trabajando','cerrado','descartado') ORDER BY contacted_at DESC LIMIT 6").all();
  const terminados = db.prepare("SELECT * FROM leads WHERE status = 'cerrado' ORDER BY updated_at DESC LIMIT 6").all();
  res.json({ counts, due, reachable, trabajando, recientes, terminados });
});

app.patch('/api/leads/:id', (req, res) => {
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => EDITABLE.includes(k)));
  if (patch.status && !STATUSES.includes(patch.status)) return res.status(400).json({ error: 'Estado inválido.' });
  if ('phone' in patch) {
    const n = normalizeArPhone(patch.phone);
    patch.whatsapp = n?.wa || null;
    patch.phone_kind = n?.kind || null;
  }
  if ('instagram' in patch) patch.instagram = instagramHandle(patch.instagram);
  if ('website' in patch) patch.website_kind = websiteKind(patch.website);
  const keys = Object.keys(patch);
  if (keys.length) {
    db.prepare(`UPDATE leads SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...keys.map((k) => patch[k] ?? null), req.params.id);
  }
  // Someone replied (or stopped counting as a reply): who looks like them changes.
  if ('status' in patch) refreshCandidates();
  res.json({ lead: db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id) });
});

/** Mark a lead as contacted through a channel and schedule a follow-up in 3 days. */
/** Check the saved new businesses for a website and drop the ones that have one. */
app.post('/api/leads/revisar-webs', (req, res) => res.json({ review: startReview() }));
app.get('/api/leads/revisar-webs', (req, res) => res.json({ review: reviewStatus() }));

app.post('/api/leads/:id/contacted', (req, res) => {
  const via = String(req.body?.via || '');
  db.prepare(`UPDATE leads SET status = CASE WHEN status = 'nuevo' THEN 'contactado' ELSE status END,
    contacted_at = datetime('now'), contacted_via = ?, followup_at = date('now', '+3 days'), updated_at = datetime('now') WHERE id = ?`)
    .run(via, req.params.id);
  res.json({ lead: db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id) });
});

app.delete('/api/leads/:id', (req, res) => {
  db.prepare('DELETE FROM leads WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/templates', (req, res) => {
  res.json({ templates: db.prepare('SELECT * FROM templates ORDER BY is_default DESC, id').all() });
});

app.put('/api/templates/:id', (req, res) => {
  const { name, body } = req.body || {};
  if (!name?.trim() || !body?.trim()) return res.status(400).json({ error: 'El mensaje necesita nombre y texto.' });
  db.prepare('UPDATE templates SET name = ?, body = ? WHERE id = ?').run(name.trim(), body.trim(), req.params.id);
  res.json({ ok: true });
});

app.post('/api/templates', (req, res) => {
  const { name, body } = req.body || {};
  if (!name?.trim() || !body?.trim()) return res.status(400).json({ error: 'El mensaje necesita nombre y texto.' });
  const r = db.prepare('INSERT INTO templates (name, body) VALUES (?, ?)').run(name.trim(), body.trim());
  res.json({ id: Number(r.lastInsertRowid) });
});

app.post('/api/templates/:id/default', (req, res) => {
  db.exec('UPDATE templates SET is_default = 0');
  db.prepare('UPDATE templates SET is_default = 1 WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.delete('/api/templates/:id', (req, res) => {
  db.prepare('DELETE FROM templates WHERE id = ? AND is_default = 0').run(req.params.id);
  res.json({ ok: true });
});

app.put('/api/settings', (req, res) => {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(req.body || {})) {
    if (k === 'mi_nombre') up.run(k, String(v ?? ''));
    if (k === 'ia_mensajes' && ['local', 'auto', 'chatgpt', 'claude'].includes(v)) up.run(k, v);
    if (k === 'ia_modelo_local') up.run(k, String(v ?? ''));
    if (k === 'ia_oferta' && ['sistema', 'web', 'auto'].includes(v)) up.run(k, v);
  }
  res.json({ settings: getSettings() });
});

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (existsSync(dist)) {
  // Hashed build files never change; the page itself is always checked, so the
  // installed app picks up a new version on its next open.
  app.use(express.static(dist, {
    setHeaders: (res, path) => res.setHeader('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache'),
  }));
  app.get(/^(?!\/api).*/, (req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(dist, 'index.html')));
}

// Listens on the home network too, so the iPhone can reach it; guard() only
// lets in this PC and phones that scanned the pairing QR.
const host = process.env.DYZEN_HOST || '0.0.0.0';
const port = Number(process.env.DYZEN_PORT || 4317);
refreshCandidates();
const server = app.listen(port, host, () => {
  const ip = lanAddress();
  console.log(`Dyzen en http://127.0.0.1:${port}${ip && host === '0.0.0.0' ? `  ·  celular: http://${ip}:${port} (vinculalo desde Conexión)` : ''}`);
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Dyzen ya está abierto en el puerto ${port} (quizás arrancó solo con Windows). Abrí http://127.0.0.1:${port}`);
    process.exit(1);
  }
  throw e;
});
