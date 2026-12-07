// "Posible candidato": new businesses that look like the ones that already replied
// (same category, same kind of profile, similar bio, same network or area). The
// mark is stored on the lead and recalculated only when someone replies or a new
// business is saved, so lists read it straight from the database.
import { db } from './db.js';

try { db.exec('ALTER TABLE leads ADD COLUMN candidato TEXT'); } catch { /* already there */ }
try { db.exec('ALTER TABLE leads ADD COLUMN candidato_score INTEGER'); } catch { /* already there */ }
try { db.exec('CREATE INDEX IF NOT EXISTS leads_candidato ON leads(candidato_score)'); } catch { /* ok */ }

export const REPLIED = ['respondio', 'interesado', 'trabajando', 'cerrado'];
const MIN_SCORE = 6;

const STOP = new Set(('hola somos para todo todos todas sobre desde hasta envios envio pedidos pedido consultas consulta ' +
  'whatsapp instagram tiktok facebook argentina buenos aires horario horarios lunes martes miercoles jueves viernes sabado ' +
  'domingo calidad mejor nuestro nuestra nuestros productos servicio servicios atencion contacto local direccion zona ' +
  'precio precios link aqui abajo').split(' '));

const plain = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function words(l) {
  const out = new Set();
  for (const w of plain(`${l.name} ${l.snippet}`).match(/[a-zñ]{5,}/g) || []) if (!STOP.has(w)) out.add(w.replace(/(es|s)$/, ''));
  return out;
}

/** Instagram's profile category ("Peluquería", "Salud/belleza"), the text before " · ". */
const category = (l) => (l.source === 'instagram' && /·/.test(l.snippet || '') ? plain(l.snippet.split('·')[0]).trim() : '');

/** A person on their own ("Emprendedor(a)", "soy Maru") or a shop with an address. */
function kind(l) {
  const t = plain(l.snippet);
  if (/emprendedor|\bsoy\b|hecho por mi|por encargo|encargue/.test(t)) return 'emprendedor';
  if (/📍|\b(av|avenida|calle)\.? |\d{3,5}\b.*(local|showroom)|local fisico|showroom/.test(t)) return 'local';
  return '';
}

function score(a, b) {
  let s = 0;
  if (a.rubro && b.rubro && plain(a.rubro) === plain(b.rubro)) s += 3;
  const ca = category(a);
  if (ca && ca === category(b)) s += 2;
  const ka = kind(a);
  if (ka && ka === kind(b)) s += 1;
  if (a.source === b.source) s += 1;
  if (a.city && b.city && plain(a.city) === plain(b.city)) s += 1;
  const wb = words(b);
  let shared = 0;
  for (const w of words(a)) if (wb.has(w)) shared++;
  s += Math.min(shared, 3);
  return s;
}

const COLS = 'id, name, source, rubro, city, snippet';

/** Recalculate the mark for every new business (a few hundred rows, only these columns). */
export function refreshCandidates() {
  const replied = db.prepare(`SELECT ${COLS} FROM leads WHERE status IN (${REPLIED.map(() => '?').join(',')})`).all(...REPLIED);
  const set = db.prepare('UPDATE leads SET candidato = ?, candidato_score = ? WHERE id = ?');
  db.prepare("UPDATE leads SET candidato = NULL, candidato_score = NULL WHERE status != 'nuevo' AND candidato IS NOT NULL").run();
  let marked = 0;
  for (const l of db.prepare(`SELECT ${COLS} FROM leads WHERE status = 'nuevo'`).all()) {
    let best = null;
    for (const r of replied) {
      const s = score(l, r);
      if (s >= MIN_SCORE && (!best || s > best.s)) best = { s, name: r.name };
    }
    set.run(best?.name ?? null, best?.s ?? null, l.id);
    if (best) marked++;
  }
  return { replied: replied.length, marked };
}

/** Mark one newly saved business against the ones that replied. */
export function markCandidate(id) {
  const l = db.prepare(`SELECT ${COLS} FROM leads WHERE id = ?`).get(id);
  if (!l) return;
  let best = null;
  for (const r of db.prepare(`SELECT ${COLS} FROM leads WHERE status IN (${REPLIED.map(() => '?').join(',')})`).all(...REPLIED)) {
    const s = score(l, r);
    if (s >= MIN_SCORE && (!best || s > best.s)) best = { s, name: r.name };
  }
  db.prepare('UPDATE leads SET candidato = ?, candidato_score = ? WHERE id = ?').run(best?.name ?? null, best?.s ?? null, id);
}
