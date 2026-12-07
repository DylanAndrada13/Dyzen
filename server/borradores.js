// A first message for every business Dyzen finds, written by ChatGPT (through the
// Codex CLI) or Claude (through the Claude CLI), whichever answers. The AI also
// picks the service that fits each business best. The user reads every draft and
// decides whether to edit it or send it: nothing is ever sent on its own.
import express from 'express';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { db, getSettings } from './db.js';
import { agents, cleanEnv } from './codigo.js';
import { countryOf } from './pais.js';
import { RUBROS } from './rubros.js';

for (const col of ['draft TEXT', 'draft_service TEXT', 'draft_by TEXT', 'draft_at TEXT', 'draft_error TEXT', 'draft_offer TEXT']) {
  try { db.exec(`ALTER TABLE leads ADD COLUMN ${col}`); } catch { /* already there */ }
}

export const AI_LABEL = { local: 'IA local', chatgpt: 'ChatGPT', claude: 'Claude' };
const WORKDIR = join(tmpdir(), 'dyzen-ia');
mkdirSync(WORKDIR, { recursive: true });

/* ── Running each AI once, no tools, plain answer back ─────────────── */

function run(exe, args, { timeout = 150000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: WORKDIR, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    const timer = setTimeout(() => {
      try { execFileSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
      reject(new Error('La IA tardó demasiado en responder.'));
    }, timeout);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

async function askChatgpt(prompt) {
  const exe = agents().codex;
  if (!exe) throw new Error('Codex (ChatGPT) no está instalado en esta compu.');
  const { out, err } = await run(exe, ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-C', WORKDIR,
    '-c', 'model_reasoning_effort="low"', prompt]);
  let text = '';
  let failure = '';
  for (const line of out.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try {
      const e = JSON.parse(line);
      if (e.type === 'item.completed' && e.item?.type === 'agent_message') text = e.item.text;
      if (e.type === 'turn.failed' || e.type === 'error') failure = e.error?.message || e.message || failure;
    } catch {}
  }
  if (!text) throw new Error(failure || err.trim().split('\n').pop() || 'ChatGPT no respondió.');
  return text;
}

async function askClaude(prompt) {
  const exe = agents().claude;
  if (!exe) throw new Error('Claude Code no está instalado en esta compu.');
  const { out, err } = await run(exe, ['-p', prompt, '--output-format', 'json']);
  let data = null;
  try { data = JSON.parse(out.trim().split(/\r?\n/).pop()); } catch {}
  if (!data || data.is_error || !data.result) {
    const msg = String(data?.result || err.trim() || 'Claude no respondió.');
    throw new Error(/not logged in|\/login/i.test(msg) ? 'Claude no tiene la sesión iniciada en esta compu.' : msg);
  }
  return data.result;
}

/* ── Free: a model running on this PC through Ollama ───────────────── */

const OLLAMA = 'http://127.0.0.1:11434';
const OLLAMA_EXE = join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');

async function ollamaUp() {
  const ping = () => fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2500) }).then((r) => r.json());
  try { return await ping(); } catch {}
  if (!existsSync(OLLAMA_EXE)) throw new Error('Ollama no está instalado en esta compu.');
  spawn(OLLAMA_EXE, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 750));
    try { return await ping(); } catch {}
  }
  throw new Error('Ollama no arrancó.');
}

/** The model to write with: the one chosen, else any general (non-code) model. */
export async function localModels() {
  const { models = [] } = await ollamaUp();
  const names = models.map((m) => m.name);
  const general = names.filter((n) => !/coder|code|embed|vision/i.test(n));
  return { names, general, chosen: getSettings().ia_modelo_local && names.includes(getSettings().ia_modelo_local) ? getSettings().ia_modelo_local : general[0] || null };
}

async function askLocal(prompt) {
  const { chosen } = await localModels();
  if (!chosen) throw new Error('Falta descargar un modelo de IA local para escribir mensajes.');
  const r = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model: chosen, prompt, stream: false, options: { temperature: 0.8, num_ctx: 8192 } }),
    signal: AbortSignal.timeout(180000),
  });
  const j = await r.json();
  if (!r.ok || !j.response) throw new Error(j.error || 'La IA local no respondió.');
  return j.response;
}

/** Which AI to try, in order. Setting ia_mensajes: local | auto | chatgpt | claude.
 *  "local" never falls back to a paid one: that is the point of choosing it. */
function order() {
  const pref = getSettings().ia_mensajes || 'auto';
  if (pref === 'local') return ['local'];
  if (pref === 'claude') return ['claude', 'chatgpt'];
  if (pref === 'chatgpt') return ['chatgpt', 'claude'];
  return ['chatgpt', 'claude'];
}

const ASK = { local: askLocal, chatgpt: askChatgpt, claude: askClaude };

async function ask(prompt) {
  const errors = [];
  for (const ai of order()) {
    try {
      return { ai, text: await ASK[ai](prompt) };
    } catch (e) {
      errors.push(`${AI_LABEL[ai]}: ${e.message}`);
    }
  }
  throw new Error(errors.join(' · '));
}

/* ── The brief ─────────────────────────────────────────────────────── */

// The messages the user wrote as models: every draft follows one, adapted to the business.
const MODELO = {
  sistema: `Holaa, ¿cómo andan?
Estuve viendo su perfil y quiero presentarles una propuesta que podría interesarles.
Consiste en armarles un sistema para gestionar mejor las tareas repetitivas del negocio y automatizar procesos que hoy hacen a mano, ahorrando tiempo y trabajo. ¿Quieren que les muestre un ejemplo de cómo podría quedar?`,
  web: `Buenas, ¿cómo están?

Quería acercarles una propuesta que les podría interesar.

La idea sería crear un sitio donde sus clientes puedan conocer la peluquería, explorar el catálogo de servicios y precios, y reservar sus turnos directamente desde la web, sin necesidad de comunicarse por mensaje.

Además, tendría un sistema de cuentas para clientes, donde podrían consultar sus reservas y acceder a una tarjetita digital, acumulando sellos por cada visita para conseguir descuentos, beneficios y servicios gratuitos.

También contarían con un panel privado para administrar las reservas, los horarios, los servicios, las fotografías y los sellos de cada cliente.

La idea es que la peluquería tenga una presencia online profesional, facilite la organización del negocio y, al mismo tiempo, incentive a los clientes a volver.

Si les interesa, puedo prepararles una propuesta visual para que vean cómo podría quedar.`,
};
export const OFERTAS = ['sistema', 'web', 'auto'];

// Small changes so a batch of messages doesn't read copy-pasted.
const SALUDOS = ['Holaa, ¿cómo andan?', 'Hola, ¿cómo andan?', 'Holaa, ¿cómo va?', 'Buenas, ¿cómo andan?', 'Hola, ¿qué tal?'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function describe(l) {
  const rubro = RUBROS.find((r) => r.id === l.rubro)?.label || l.rubro || '';
  return {
    id: l.id,
    nombre: l.name,
    red: l.source,
    usuario: l.instagram || l.tiktok || l.facebook || null,
    rubro_buscado: rubro,
    zona_buscada: l.city || null,
    bio: String(l.snippet || '').replace(/\s+/g, ' ').slice(0, 450),
    web: l.website_kind === 'social' ? `solo link de redes o WhatsApp (${l.website})` : 'no tiene',
    tiene_whatsapp: Boolean(l.whatsapp),
    dudoso_si_es_de_argentina: countryOf(l) !== 'ar',
    saludo: pick(SALUDOS),
  };
}

const SERVICIO_SISTEMA = `Un sistema es una herramienta de trabajo que usa el dueño o el equipo del negocio para automatizar o agilizar procesos repetitivos que hoy hacen a mano. Enfocá la propuesta en ese proceso interno, no en una página para mostrar el negocio ni en un catálogo público. Elegí una función que tenga sentido según el rubro y la bio: gestionar turnos y disponibilidad, pedidos, agenda, stock u otra tarea operativa concreta. Para peluquerías, barberías, estética y consultorios puede centralizar turnos y automatizar reservas o recordatorios; para comercios, ayudar a organizar pedidos y stock; para gastronomía, gestionar pedidos. No inventes procesos ni funciones que no se desprendan del negocio.`;
const SERVICIO_WEB = `Una página web es la presencia pública del negocio: ayuda a que nuevos clientes lo encuentren, conozcan qué ofrece y exploren el catálogo adecuado al rubro. Usá la frase "explorar el catálogo de...": servicios o tratamientos para peluquerías y profesionales, productos para comercios, platos para gastronomía; hablá de un portfolio solo si el negocio muestra trabajos creativos. No uses "ver los trabajos que realizan" como frase genérica. Para negocios con turnos, conservá las funciones del modelo web: reservas, cuentas de clientes, consulta de reservas, tarjeta digital de sellos y panel privado de administración. Presentá esas funciones como parte de la experiencia de la web; el beneficio principal debe ser la presencia online y el catálogo. Adaptá el ejemplo de peluquería a cada rubro y no inventes funciones que no tengan sentido.`;

function brief(leads, firma, oferta = 'sistema') {
  const modelos = oferta === 'auto'
    ? `Hay dos propuestas distintas, que escribió él. Elegí una sola según el negocio y su bio. Sistema: herramienta que usa el negocio para automatizar tareas y procesos operativos que hoy hace a mano. Página web: sitio público para que los clientes conozcan el negocio, exploren su catálogo y lo encuentren online. Elegí sistema cuando haya un proceso manual claro para agilizar; elegí página web cuando la necesidad principal sea mostrar la oferta y atraer consultas. No confundas una web o un catálogo con un sistema de gestión.
--- Modelo A: sistema ---
${MODELO.sistema}
--- Modelo B: página web ---
${MODELO.web}
---`
    : `Todos los mensajes se basan en este mensaje modelo, que escribió él:
---
${MODELO[oferta]}
---`;
  const servicio = oferta === 'web' ? SERVICIO_WEB
    : oferta === 'sistema' ? SERVICIO_SISTEMA
    : `Si usás el modelo A: ${SERVICIO_SISTEMA} Si usás el modelo B: ${SERVICIO_WEB}`;
  return `Sos ${firma ? `${firma}, ` : ''}un desarrollador freelance argentino. Le escribís por primera vez, por mensaje directo o WhatsApp, a negocios chicos de Argentina que no tienen página web, para ofrecerles un servicio.

${modelos}

Para cada negocio de la lista:
1. ${servicio} Elegí uno solo.
2. Escribí el mensaje siguiendo el modelo, en este orden y con las mismas ideas:
   a. El saludo: usá el "saludo" que trae cada negocio.
   b. Que estuviste viendo su perfil y querés presentarles una propuesta que podría interesarles.
   c. En qué consiste: contá qué les armarías y qué ganan con eso, adaptado a su rubro. Si ofrecés un sistema, nombrá el proceso manual que automatizaría o agilizaría y cómo lo usaría el negocio. Si ofrecés página web, presentá el catálogo con "explorar el catálogo de...", elegí productos, servicios o platos según el rubro, conservá las funciones web pertinentes y adaptá el ejemplo de peluquería.
   d. Si ofrecés una página web, cerrá ofreciendo prepararles una propuesta visual; si ofrecés un sistema, preguntales si quieren ver un ejemplo de cómo podría quedar.
   Mantené clara la diferencia: la página web es pública y sirve para que los clientes descubran el negocio y exploren su catálogo; el sistema es una herramienta de trabajo que usa el equipo para organizar y automatizar procesos internos. Aunque una web pueda incluir reservas o cuentas de clientes, no la presentes como si su objetivo principal fuera automatizar el trabajo interno. Si ofrecés un sistema, explicá qué tarea manual concreta les agiliza.
   Podés cambiar alguna palabra para que no todos queden idénticos, pero mantené el tono, el largo y la estructura del modelo. Respetá los saltos de línea del modelo.
- Hablales de ustedes, como el modelo. Si claramente es una persona sola, de vos ("¿cómo andás?", "tu perfil", "te muestre").
- Español rioplatense, como escribe una persona desde el celular. Nada de frases de vendedor ni de IA ("espero que estés bien", "me encantaría", "potenciar", "presencia digital", "soluciones", "siguiente nivel"). Sin guiones largos (—), sin listas, sin comillas, sin hashtags, sin emojis.
- No inventes datos que no estén en la bio. No pongas precios.
- ${firma ? `Firmá al final solo con el nombre: ${firma}.` : 'No firmes.'}

Además, para los que tengan "dudoso_si_es_de_argentina": true, decidí con la bio y el nombre si el negocio es de Argentina. Si claramente es de otro país (por ejemplo dice Perú, Uruguay, México, España, Colombia, o escribe con "tú" y palabras de otro país), poné "argentina": "no". Si es de Argentina, "si". Si no se puede saber, "no se".

Respondé SOLO con un JSON válido, sin texto antes ni después, con esta forma (los saltos de línea del mensaje van como \\n). En "servicio" poné una descripción breve y específica de la propuesta para ese negocio, no un nombre genérico:
[{"id": 123, "servicio": "Sistema para gestionar turnos" , "argentina": "si", "mensaje": "..."}]

Negocios:
${JSON.stringify(leads.map(describe), null, 1)}`;
}

function clean(text, firma) {
  let t = String(text || '').trim()
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*–\s*/g, ', ')
    .replace(/[“”]/g, '')
    .replace(/\n{3,}/g, '\n\n');
  if (firma && !t.toLowerCase().includes(firma.toLowerCase())) t = `${t}\n${firma}`;
  return t;
}

function parse(text) {
  const t = String(text);
  const arr = t.match(/\[[\s\S]*\]/);
  if (arr) { try { return JSON.parse(arr[0]); } catch {} }
  const obj = t.match(/\{[\s\S]*\}/);
  if (obj) { try { const o = JSON.parse(obj[0]); return Array.isArray(o) ? o : [o]; } catch {} }
  throw new Error('La IA no devolvió los mensajes en el formato esperado.');
}

/* ── Queue: one batch of a few businesses at a time ────────────────── */

const BATCH = 4;
const queue = new Set();
let working = false;
let lastError = null;

const saveDraft = db.prepare(`UPDATE leads SET draft = ?, draft_service = ?, draft_by = ?, draft_offer = ?, draft_at = datetime('now'), draft_error = NULL WHERE id = ?`);
const saveError = db.prepare('UPDATE leads SET draft_error = ? WHERE id = ?');
const discard = db.prepare(`UPDATE leads SET status = 'descartado', notes = trim(coalesce(notes, '') || ' ' || ?), updated_at = datetime('now') WHERE id = ? AND status = 'nuevo'`);

export async function draftNow(ids, oferta) {
  if (order()[0] === 'local' && ids.length > 1) {
    const out = [];
    for (const id of ids) out.push(...(await draftNow([id], oferta)));
    return out;
  }
  const leads = ids.map((id) => db.prepare('SELECT * FROM leads WHERE id = ?').get(id)).filter(Boolean);
  if (!leads.length) return [];
  const firma = (getSettings().mi_nombre || '').trim();
  const pick = OFERTAS.includes(oferta) ? oferta : (getSettings().ia_oferta || 'sistema');
  try {
    const { ai, text } = await ask(brief(leads, firma, pick));
    const items = parse(text);
    for (const it of items) {
      const lead = leads.length === 1 ? leads[0] : leads.find((l) => Number(l.id) === Number(it.id));
      if (!lead || !it.mensaje) continue;
      saveDraft.run(clean(it.mensaje, firma), String(it.servicio || '').slice(0, 120) || null, ai, pick, lead.id);
      if (it.argentina === 'no' && countryOf(lead) !== 'ar') discard.run('Fuera de Argentina, según la IA.', lead.id);
    }
    lastError = null;
  } catch (e) {
    lastError = e.message;
    for (const l of leads) saveError.run(e.message.slice(0, 500), l.id);
  }
  return leads.map((l) => db.prepare('SELECT * FROM leads WHERE id = ?').get(l.id));
}

async function work() {
  if (working) return;
  working = true;
  try {
    while (queue.size) {
      const ids = [...queue].slice(0, BATCH);
      ids.forEach((id) => queue.delete(id));
      await draftNow(ids);
    }
  } finally {
    working = false;
  }
}

/** Ask for drafts in the background (new businesses from a search). */
export function queueDrafts(ids) {
  for (const id of ids) if (id) queue.add(Number(id));
  work();
}

export function draftStatus() {
  return { pending: queue.size, working, lastError };
}

/* ── Routes ────────────────────────────────────────────────────────── */

export const borradores = express.Router();

borradores.get('/', async (req, res) => {
  let local = null;
  try { local = await localModels(); } catch (e) { local = { error: e.message }; }
  res.json({ ...draftStatus(), ia: getSettings().ia_mensajes || 'auto', oferta: getSettings().ia_oferta || 'sistema', local });
});

/** Write (or rewrite) the draft of one business now and wait for it. */
borradores.post('/:id', async (req, res) => {
  const [lead] = await draftNow([Number(req.params.id)], req.body?.oferta);
  if (!lead) return res.status(404).json({ error: 'No encontré ese negocio.' });
  if (!lead.draft || lead.draft_error) return res.status(502).json({ error: lead.draft_error || 'La IA no pudo escribir el mensaje.', lead });
  res.json({ lead });
});

/** Save the user's edits to a draft. */
borradores.put('/:id', (req, res) => {
  const text = String(req.body?.draft ?? '').trim();
  db.prepare("UPDATE leads SET draft = ?, draft_by = CASE WHEN ? = '' THEN draft_by ELSE 'editado' END, updated_at = datetime('now') WHERE id = ?")
    .run(text || null, text, req.params.id);
  res.json({ lead: db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id) });
});

/** Prepare drafts for every new business that still has none. */
borradores.post('/', (req, res) => {
  const ids = db.prepare("SELECT id FROM leads WHERE status = 'nuevo' AND draft IS NULL ORDER BY id DESC LIMIT 200").all().map((r) => r.id);
  queueDrafts(ids);
  res.json({ queued: ids.length, ...draftStatus() });
});
