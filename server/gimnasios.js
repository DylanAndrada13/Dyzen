// Gyms: Dyzen offers them a system of their own, with their name, to manage each
// member's monthly or weekly pass, give them a weekly routine, and an app the
// members download. Whether a gym already uses some app can't be told from
// outside, so every gym gets the offer. Accounts of one person on their own
// (personal trainers, coaches, athletes) are left out: there is no team to sell
// a system to.
import { db } from './db.js';
import { sessions } from './browser.js';
import * as native from './networks.js';
import { countryOf } from './pais.js';
import { markCandidate } from './candidatos.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const GYM_WORDS = /gimnasio|\bgym\b|gim\b|fitness|crossfit|\bbox\b|musculacion|funcional|centro de entrenamiento|training center|sport ?club|calistenia|spinning|pilates|club/;
// Instagram categories and phrases of one person working on their own.
const PERSON_CATEGORY = /entrenador|personal trainer|atleta|deportista|creador|creadora|blogger|personaje publico|figura publica|coach|nutricionista|fisioterapeuta|kinesiolog|artista|modelo|influencer|video creator|digital creator|educador|medico|psicolog/;
const PERSON_TEXT = /\bsoy\b|\bme dedico\b|\bte ayudo\b|\bte acompano\b|\bmi metodo\b|\bmis alumnos\b|\bescribime\b|\bpersonal trainer\b|\bentrenador(a)? personal\b|\bcoach (online|fitness)\b|\basesoria(s)? online\b|\bplanes online\b|\bentrenamiento online\b|\blic\.? en\b|\bprof\.? de\b/;

/** A gym, box or training center (not an app, a supplement shop or a sports fan page). */
export function isGym(lead) {
  const text = plain(`${lead.name} ${lead.snippet}`);
  const category = plain(lead.snippet).includes('·') ? plain(lead.snippet).split('·')[0] : '';
  // Apps, software and agencies that sell to gyms, or coaches selling programs.
  if (/para (tu|los) gimnasio|gimnasios ya lo usan|descarga(la)? gratis|iphone y android|play store|app store|\bapp\b|software|marketing|alumnos\/mes|ayudando a|click aqui|te cuento/.test(text)) return false;
  if (/gimnasio|centro de fitness|centro deportivo|club deportivo|instalacion deportiva/.test(category)) return true;
  if (/\bapp\b|software|aplicacion|suplement|indumentaria|tienda|equipamiento|maquinas para|venta de/.test(plain(lead.name))) return false;
  return /gimnasio|\bgym\b|crossfit|\bbox\b|musculacion|centro de entrenamiento|fitness/.test(text);
}

/** An account of one person (a trainer, a coach), not a gym with a team. */
export function isOnePerson(lead) {
  const text = plain(lead.snippet);
  const category = text.includes('·') ? text.split('·')[0].trim() : '';
  const name = plain(String(lead.name || '').split(/[|·•]/)[0]);
  const gymName = GYM_WORDS.test(name) || /entrenamiento|recovery|studio|estudio|centro|academia|team|escuela|productos|club|sport/.test(name);
  if (category && PERSON_CATEGORY.test(category) && !/gimnasio|centro de fitness|centro deportivo/.test(category)) return true;
  if (PERSON_TEXT.test(text) && !/\bsomos\b|\bnuestro(s)? (profes|entrenadores|equipo)\b|\bsedes?\b|\bsucursal/.test(text)) return true;
  // A plain first and last name and nothing that says gym ("Martín Eyras").
  if (!gymName && /^[a-zñ]+\s+[a-zñ]+(\s+[a-zñ]+)?$/.test(name.replace(/[^a-zñ ]/g, '').trim()) && !GYM_WORDS.test(text)) return true;
  return false;
}

export const OFERTA_GIMNASIO = 'Sistema propio: pases, rutinas y app para socios';

const SALUDOS = ['Holaa, ¿cómo andan?', 'Hola, ¿cómo andan?', 'Holaa, ¿cómo va?', 'Buenas, ¿cómo andan?', 'Hola, ¿qué tal?'];

/** The first message, built on the user's model message for systems. */
export function gymMessage(lead, firma = '') {
  const saludo = SALUDOS[Math.floor(Math.random() * SALUDOS.length)];
  const nombre = String(lead.name || '').split(/[|·•-]/)[0].trim() || 'el gimnasio';
  const body = `${saludo}
Estuve viendo su perfil y quiero presentarles una propuesta que podría interesarles.
Consiste en armarles un sistema propio de ${nombre}, con su nombre y sus colores, para gestionar los pases mensuales o semanales de cada cliente (vencimientos, pagos y quién dejó de venir), cargarle a cada uno su rutina de entrenamiento de la semana, y una app que sus clientes se descargan para ver su pase y su rutina desde el celular. ¿Quieren que les muestre un ejemplo de cómo podría quedar?`;
  return firma ? `${body}\n${firma}` : body;
}

/* ── Job ─────────────────────────────────────────────────────────── */

export const KEYWORDS = ['gimnasio', 'gym', 'gimnasio musculación', 'centro de entrenamiento', 'crossfit'];
export const LUGARES = ['', 'Buenos Aires', 'Córdoba', 'Rosario', 'Mendoza', 'La Plata', 'Mar del Plata', 'Tucumán', 'Neuquén', 'Salta'];

const FIELDS = ['source', 'source_id', 'name', 'rubro', 'city', 'phone', 'whatsapp', 'phone_kind', 'instagram', 'facebook', 'tiktok',
  'website', 'website_kind', 'profile_url', 'snippet', 'last_post_at', 'site_checked_at', 'notes', 'draft', 'draft_service', 'draft_by', 'draft_offer', 'draft_at'];
const insert = db.prepare(`INSERT OR IGNORE INTO leads (${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`);
const known = db.prepare(`SELECT id FROM leads WHERE (instagram IS NOT NULL AND instagram = ?) OR (whatsapp IS NOT NULL AND whatsapp = ?) OR source_id = ? LIMIT 1`);

let job = null;
export const gymJob = () => job && { ...job, found: job.found.slice(-60).reverse() };
export const stopGymJob = () => { if (job?.status === 'running') job.stop = true; return gymJob(); };

export function startGymJob({ keywords = KEYWORDS, lugares = LUGARES, limit = 25 } = {}) {
  if (job?.status === 'running') return gymJob();
  const pairs = [];
  for (const k of keywords) for (const l of lugares) pairs.push([k, l]);
  job = { status: 'running', total: pairs.length, done: 0, seen: 0, saved: 0, noGym: 0, unaPersona: 0, afuera: 0, repetidos: 0,
    found: [], message: 'Preparando', startedAt: new Date().toISOString(), stop: false };
  run(pairs, limit).catch((e) => { job.status = 'error'; job.message = e.message; });
  return gymJob();
}

async function run(pairs, limit) {
  const logged = await sessions().catch(() => ({}));
  if (!logged.instagram) throw new Error('Conectá Instagram en Dyzen para buscar gimnasios.');
  const firma = (db.prepare("SELECT value FROM settings WHERE key = 'mi_nombre'").get()?.value || '').trim();
  const seen = new Set();
  for (const [keyword, lugar] of pairs) {
    if (job.stop) break;
    job.message = `Instagram · ${keyword}${lugar ? ` · ${lugar}` : ''}`;
    let leads = [];
    try {
      leads = await native.instagram({ keyword, lugar: lugar || null, limit, shouldStop: () => job.stop, onProgress: (m) => { job.message = m; } });
    } catch (e) {
      job.lastError = e.message;
      if (e.code === 'SESSION') break;
    }
    for (const l of leads) {
      if (seen.has(l.source_id)) continue;
      seen.add(l.source_id);
      job.seen++;
      if (!isGym(l)) { job.noGym++; continue; }
      if (isOnePerson(l)) { job.unaPersona++; continue; }
      if (countryOf({ ...l, city: lugar }) === 'otro') { job.afuera++; continue; }
      if (known.get(l.instagram, l.whatsapp ?? null, l.source_id)) { job.repetidos++; continue; }
      const lead = {
        ...l, rubro: 'gimnasio', city: lugar || null,
        notes: 'Ofrecer sistema propio: pases, rutinas y app para socios.',
        draft: gymMessage(l, firma), draft_service: OFERTA_GIMNASIO, draft_by: 'plantilla', draft_offer: 'sistema',
        draft_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
      const out = insert.run(...FIELDS.map((f) => lead[f] ?? null));
      if (!out.changes) { job.repetidos++; continue; }
      job.saved++;
      job.found.push({ id: Number(out.lastInsertRowid), name: l.name, instagram: l.instagram });
      markCandidate(Number(out.lastInsertRowid));
    }
    job.done++;
    await sleep(2000 + Math.random() * 2000);
  }
  job.status = job.stop ? 'stopped' : 'done';
  job.message = `Listo: ${job.saved} gimnasios guardados`;
  job.finishedAt = new Date().toISOString();
}

/** Gyms already saved that are one person on their own: out of the list (status descartado, kept in the database). */
export function dropOnePersonGyms() {
  const rows = db.prepare(`SELECT id, name, snippet FROM leads WHERE status = 'nuevo'
    AND rubro IN ('gimnasio', 'entrenamiento funcional', 'crossfit', 'pilates')`).all();
  const drop = db.prepare(`UPDATE leads SET status = 'descartado', notes = trim(coalesce(notes, '') || char(10) || 'Una sola persona: no es un gimnasio con equipo.'), updated_at = datetime('now') WHERE id = ?`);
  const out = [];
  for (const l of rows) if (isOnePerson(l)) { drop.run(l.id); out.push({ id: l.id, name: l.name }); }
  return out;
}

/** Gyms already saved and not contacted yet: their first message becomes the gym system offer. */
export function offerToSavedGyms() {
  const firma = (db.prepare("SELECT value FROM settings WHERE key = 'mi_nombre'").get()?.value || '').trim();
  const rows = db.prepare(`SELECT id, name, snippet FROM leads WHERE status = 'nuevo' AND rubro IN ('gimnasio', 'entrenamiento funcional', 'crossfit')`).all();
  const set = db.prepare(`UPDATE leads SET draft = ?, draft_service = ?, draft_by = 'plantilla', draft_offer = 'sistema', draft_at = datetime('now'), draft_error = NULL,
    rubro = 'gimnasio', updated_at = datetime('now') WHERE id = ?`);
  const out = [];
  for (const l of rows) if (isGym(l) && !isOnePerson(l)) { set.run(gymMessage(l, firma), OFERTA_GIMNASIO, l.id); out.push({ id: l.id, name: l.name }); }
  return out;
}
