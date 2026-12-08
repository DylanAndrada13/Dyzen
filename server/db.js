import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = process.env.DYZEN_DB || join(root, 'data', 'dyzen.db');
mkdirSync(dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  source_id TEXT UNIQUE,
  name TEXT NOT NULL,
  rubro TEXT,
  city TEXT,
  address TEXT,
  phone TEXT,
  whatsapp TEXT,
  phone_kind TEXT,
  instagram TEXT,
  facebook TEXT,
  tiktok TEXT,
  website TEXT,
  website_kind TEXT,
  profile_url TEXT,
  snippet TEXT,
  lat REAL,
  lon REAL,
  status TEXT NOT NULL DEFAULT 'nuevo',
  notes TEXT,
  contacted_at TEXT,
  contacted_via TEXT,
  followup_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS leads_status_updated ON leads(status, updated_at);
CREATE INDEX IF NOT EXISTS leads_followup ON leads(followup_at);
CREATE INDEX IF NOT EXISTS leads_contacted ON leads(contacted_at);
CREATE INDEX IF NOT EXISTS leads_instagram ON leads(instagram);
CREATE INDEX IF NOT EXISTS leads_tiktok ON leads(tiktok);
CREATE INDEX IF NOT EXISTS leads_whatsapp ON leads(whatsapp);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'todos',
  body TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

if (db.prepare('SELECT COUNT(*) AS n FROM templates').get().n === 0) {
  const ins = db.prepare('INSERT INTO templates (name, channel, body, is_default) VALUES (?, ?, ?, ?)');
  ins.run('Primer contacto', 'todos',
    'Holaa, ¿cómo andan?\nEstuve viendo su perfil y quiero presentarles una propuesta que podría interesarles.\nConsiste en armarles un sistema para que sus clientes saquen turno online y ustedes tengan menos consultas por WhatsApp, automatizando y agilizando todo lo que hoy hacen a mano. ¿Quieren que les muestre un ejemplo de cómo podría quedar?', 1);
  ins.run('Seguimiento', 'todos',
    'Hola de nuevo, ¿pudieron ver mi mensaje? Si quieren les paso un ejemplo de cómo quedaría la web de {nombre}, así lo ven antes de decidir nada. {mi_nombre}', 0);
}
// The web-page version of the first message, for installs that had only the system one.
if (!db.prepare("SELECT 1 FROM templates WHERE name = 'Primer contacto: página web'").get()) {
  db.prepare("INSERT INTO templates (name, channel, body, is_default) VALUES (?, 'todos', ?, 0)").run('Primer contacto: página web',
    'Holaa, ¿cómo andan?\nEstuve viendo su perfil y quiero presentarles una propuesta que podría interesarles.\nConsiste en armarles una página web que los presente, muestre sus servicios y atraiga clientes nuevos, así tienen más visibilidad en internet y les llegan más consultas. ¿Quieren que les muestre un ejemplo de cómo podría quedar?');
}

if (!db.prepare("SELECT 1 FROM templates WHERE name = 'Primer contacto: sistema para gimnasios'").get()) {
  db.prepare("INSERT INTO templates (name, channel, body, is_default) VALUES (?, 'todos', ?, 0)").run('Primer contacto: sistema para gimnasios',
    'Holaa, ¿cómo andan?\nEstuve viendo su perfil y quiero presentarles una propuesta que podría interesarles.\nConsiste en armarles un sistema propio de {nombre}, con su nombre y sus colores, para gestionar los pases mensuales o semanales de cada cliente (vencimientos, pagos y quién dejó de venir), cargarle a cada uno su rutina de entrenamiento de la semana, y una app que sus clientes se descargan para ver su pase y su rutina desde el celular. ¿Quieren que les muestre un ejemplo de cómo podría quedar?');
}

export function getSettings() {
  const rows = db.prepare("SELECT key, value FROM settings WHERE key NOT IN ('llave', 'vapid_private')").all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
