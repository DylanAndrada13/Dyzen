// Code from the phone: run Claude Code, Codex, OpenCode or Antigravity inside a
// folder of this PC, keep each conversation, and let the phone follow it live.
import express from 'express';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { db } from './db.js';
import { isLocal } from './access.js';
import * as antigravity from './antigravity.js';
import { notify } from './avisos.js';

db.exec(`
CREATE TABLE IF NOT EXISTS code_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  last_used TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS code_sessions (
  id TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL,
  agent TEXT NOT NULL,
  title TEXT NOT NULL,
  agent_ref TEXT,
  mode TEXT NOT NULL DEFAULT 'editar',
  status TEXT NOT NULL DEFAULT 'idle',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS code_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS code_events_session ON code_events(session_id, id);
`);
// A server restart kills every agent it was running.
db.exec("UPDATE code_sessions SET status = 'idle' WHERE status = 'running'");

/* ── Where each agent lives on this PC ─────────────────────────────── */

function which(name) {
  try {
    return execFileSync('where.exe', [name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}
const newest = (paths) => paths.filter((p) => existsSync(p)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] || null;

function findClaude() {
  return which('claude').find((p) => p.toLowerCase().endsWith('.exe')) || newest([join(homedir(), '.local', 'bin', 'claude.exe')]);
}
function findCodex() {
  const onPath = which('codex').find((p) => p.toLowerCase().endsWith('.exe'));
  if (onPath) return onPath;
  const bin = join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  const bundled = existsSync(bin) ? readdirSync(bin).map((d) => join(bin, d, 'codex.exe')) : [];
  return newest([...bundled, join(homedir(), '.codex', 'plugins', '.plugin-appserver', 'codex.exe')]);
}
function findOpencode() {
  for (const p of which('opencode')) {
    if (p.toLowerCase().endsWith('.exe')) return p;
    const exe = join(dirname(p), 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

let found = null;
export function agents() {
  if (!found) found = { claude: findClaude(), codex: findCodex(), opencode: findOpencode(), antigravity: antigravity.installed() ? 'app' : null };
  return found;
}

export const AGENTS = {
  claude: 'Claude',
  codex: 'Codex',
  opencode: 'OpenCode',
  antigravity: 'Antigravity',
};

/* ── Events ───────────────────────────────────────────────────────── */

const addEvent = db.prepare('INSERT INTO code_events (session_id, kind, text) VALUES (?, ?, ?)');
const touch = db.prepare("UPDATE code_sessions SET updated_at = datetime('now') WHERE id = ?");
function emit(sessionId, kind, text) {
  const t = String(text ?? '').trim();
  if (!t) return;
  addEvent.run(sessionId, kind, t.slice(0, 20000));
  touch.run(sessionId);
}
const setStatus = (id, status) => db.prepare("UPDATE code_sessions SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
const setRef = (id, ref) => db.prepare('UPDATE code_sessions SET agent_ref = ? WHERE id = ?').run(ref, id);

function short(v, n = 140) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
function toolText(name, input = {}) {
  const cmd = input.command || input.cmd;
  const file = input.file_path || input.filePath || input.path || input.notebook_path;
  const what = cmd ? `$ ${cmd}` : file ? basename(String(file)) : input.pattern || input.query || input.url || input.description || '';
  return short(what ? `${name} · ${what}` : name);
}

/* ── CLI agents: one process per turn, JSON lines on stdout ───────── */

// Dyzen may itself run inside a Claude app session; those variables would make
// the Claude CLI talk to the app instead of the user's own login.
export function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^CLAUDE/i.test(k) || k === 'ANTHROPIC_BASE_URL') delete env[k];
  return env;
}

function commandFor(agent, { prompt, ref, mode, dir }) {
  const exe = agents()[agent];
  if (agent === 'claude') {
    return [exe, ['-p', prompt, '--output-format', 'stream-json', '--verbose',
      '--permission-mode', mode === 'todo' ? 'bypassPermissions' : 'acceptEdits', ...(ref ? ['--resume', ref] : [])]];
  }
  if (agent === 'codex') {
    const perm = mode === 'todo' ? ['--dangerously-bypass-approvals-and-sandbox'] : ['-c', 'sandbox_mode="workspace-write"'];
    return ref
      ? [exe, ['exec', 'resume', ref, '--json', '--skip-git-repo-check', ...perm, prompt]]
      : [exe, ['exec', '--json', '--skip-git-repo-check', '-C', dir, ...perm, prompt]];
  }
  if (agent === 'opencode') {
    return [exe, ['run', '--format', 'json', ...(mode === 'todo' ? ['--auto'] : []), ...(ref ? ['--session', ref] : []), prompt]];
  }
  throw new Error('Agente desconocido');
}

/** Turn one JSON line of each CLI into Dyzen events. */
function readLine(agent, e, out) {
  if (agent === 'claude') {
    if (e.type === 'system' && e.subtype === 'init' && e.session_id) out.ref(e.session_id);
    if (e.type === 'assistant') {
      for (const c of e.message?.content || []) {
        if (c.type === 'text') out.emit('text', c.text);
        if (c.type === 'tool_use') out.emit('tool', toolText(c.name, c.input));
      }
    }
    if (e.type === 'result' && e.is_error) {
      const msg = String(e.result || 'Claude terminó con un error.');
      out.emit('error', /not logged in|\/login/i.test(msg) ? 'Claude no tiene la sesión iniciada en esta compu. Tocá "Iniciar sesión en Claude" o corré claude en una terminal.' : msg);
      out.failed();
    }
    return;
  }
  if (agent === 'codex') {
    if (e.type === 'thread.started' && e.thread_id) out.ref(e.thread_id);
    const it = e.item || {};
    if (e.type === 'item.completed' && it.type === 'agent_message') out.emit('text', it.text);
    if (e.type === 'item.started' && it.type === 'command_execution') out.emit('tool', short(`$ ${String(it.command || '').replace(/^"?[^"]*powershell\.exe"?\s+-Command\s+/i, '').replace(/^"|"$/g, '')}`));
    if (e.type === 'item.completed' && it.type === 'file_change') out.emit('tool', short(`editar · ${(it.changes || []).map((c) => basename(String(c.path || ''))).join(', ')}`));
    if (e.type === 'item.completed' && it.type === 'mcp_tool_call') out.emit('tool', short(`${it.server || ''} ${it.tool || ''}`));
    if (e.type === 'turn.failed' || e.type === 'error') { out.emit('error', e.error?.message || e.message || 'Codex terminó con un error.'); out.failed(); }
    return;
  }
  if (agent === 'opencode') {
    if (e.sessionID) out.ref(e.sessionID);
    const p = e.part || {};
    if (e.type === 'text' && p.text) out.emit('text', p.text);
    if (e.type === 'tool_use') out.emit('tool', toolText(p.tool || 'herramienta', p.state?.input || {}));
    if (e.type === 'error') { out.emit('error', e.error?.data?.message || e.error?.message || 'OpenCode terminó con un error.'); out.failed(); }
  }
}

const running = new Map(); // session id → { stop() }

function runCli(session, dir, prompt) {
  return new Promise((resolveTurn) => {
    let failed = false;
    const [exe, args] = commandFor(session.agent, { prompt, ref: session.agent_ref, mode: session.mode, dir });
    const child = spawn(exe, args, { cwd: dir, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    running.set(session.id, { stop: () => { try { execFileSync('taskkill.exe', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {} } });
    const out = {
      emit: (kind, text) => emit(session.id, kind, text),
      ref: (r) => { if (r && r !== session.agent_ref) { session.agent_ref = r; setRef(session.id, r); } },
      failed: () => { failed = true; },
    };
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        try { readLine(session.agent, JSON.parse(line), out); } catch {}
      }
    });
    let err = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', (e) => { emit(session.id, 'error', `No pude abrir ${AGENTS[session.agent]}: ${e.message}`); failed = true; });
    child.on('close', (code) => {
      if (code && !failed && running.get(session.id)?.stopped !== true) {
        const last = err.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^Reading (additional )?(input|prompt) from stdin/i.test(s)).slice(-3).join('\n');
        emit(session.id, 'error', last || `${AGENTS[session.agent]} se cerró con código ${code}.`);
        failed = true;
      }
      resolveTurn(!failed);
    });
  });
}

async function runAntigravity(session, dir, prompt) {
  const state = { stop: false };
  running.set(session.id, { stop: () => { state.stop = true; } });
  try {
    await antigravity.runTurn({
      dir, prompt, ref: session.agent_ref, title: session.title,
      emit: ({ kind, text }) => emit(session.id, kind, text),
      shouldStop: () => state.stop,
      onRef: (r) => { if (r !== session.agent_ref) { session.agent_ref = r; setRef(session.id, r); } },
    });
    return true;
  } catch (e) {
    emit(session.id, 'error', e.message);
    return false;
  }
}

async function turn(sessionId, prompt) {
  const session = db.prepare('SELECT * FROM code_sessions WHERE id = ?').get(sessionId);
  const project = db.prepare('SELECT * FROM code_projects WHERE id = ?').get(session.project_id);
  emit(sessionId, 'user', prompt);
  setStatus(sessionId, 'running');
  db.prepare("UPDATE code_projects SET last_used = datetime('now') WHERE id = ?").run(project.id);
  const ok = await (session.agent === 'antigravity' ? runAntigravity(session, project.path, prompt) : runCli(session, project.path, prompt))
    .catch((e) => { emit(sessionId, 'error', e.message); return false; });
  const stopped = running.get(sessionId)?.stopped;
  running.delete(sessionId);
  if (stopped) emit(sessionId, 'note', 'Frenado.');
  setStatus(sessionId, ok || stopped ? 'idle' : 'error');
  if (!stopped) {
    const lastText = db.prepare("SELECT text FROM code_events WHERE session_id = ? AND kind IN ('text','error') ORDER BY id DESC LIMIT 1").get(sessionId)?.text || '';
    notify({
      title: `${AGENTS[session.agent]} ${ok ? 'terminó' : 'tuvo un error'} · ${project.name}`,
      body: short(lastText.replace(/[`*#]/g, ''), 160) || session.title,
      url: `/#codigo/${sessionId}`,
      tag: `codigo-${sessionId}`,
    });
  }
}

/* ── Projects (folders) ───────────────────────────────────────────── */

function addProject(path, name) {
  const p = resolve(path);
  db.prepare('INSERT OR IGNORE INTO code_projects (name, path) VALUES (?, ?)').run(name || basename(p), p);
  return db.prepare('SELECT * FROM code_projects WHERE path = ?').get(p);
}

/** Folders that look like code on the Desktop, plus the ones Antigravity already knows. */
async function suggestions() {
  const out = new Map();
  const desk = join(homedir(), 'Desktop');
  const looksLikeCode = (d) => ['package.json', '.git', 'pyproject.toml', 'requirements.txt', 'index.html', 'Cargo.toml', 'go.mod', 'composer.json']
    .some((f) => existsSync(join(d, f)));
  const scan = (root, depth) => {
    let entries = [];
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
      const d = join(root, e.name);
      if (looksLikeCode(d)) out.set(d.toLowerCase(), { name: e.name, path: d });
      else if (depth > 0) scan(d, depth - 1);
    }
  };
  scan(desk, 1);
  try {
    const h = await Promise.race([antigravity.hubIfOpen(), new Promise((r) => setTimeout(() => r(null), 800))]);
    if (h) {
      for (const p of await antigravity.projects(h)) {
        for (const uri of p.folders) {
          const path = decodeURIComponent(uri.replace(/^file:\/\/\//, '')).replace(/\//g, '\\').replace(/^([a-z]):/, (_, d) => `${d.toUpperCase()}:`);
          if (existsSync(path)) out.set(path.toLowerCase(), { name: p.name || basename(path), path });
        }
      }
    }
  } catch {}
  const known = new Set(db.prepare('SELECT path FROM code_projects').all().map((r) => r.path.toLowerCase()));
  const list = [...out.values()].filter((s) => !known.has(s.path.toLowerCase()));
  // Same name twice (a copy in another folder): say which parent each one is in.
  const count = new Map();
  for (const s of list) count.set(s.name.toLowerCase(), (count.get(s.name.toLowerCase()) || 0) + 1);
  for (const s of list) if (count.get(s.name.toLowerCase()) > 1) s.name = `${s.name} (${basename(dirname(s.path))})`;
  return list.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

/* ── Routes ───────────────────────────────────────────────────────── */

export const codigo = express.Router();

const sessionRow = `SELECT s.id, s.agent, s.title, s.status, s.mode, s.created_at, s.updated_at, s.project_id, p.name AS project, p.path
  FROM code_sessions s JOIN code_projects p ON p.id = s.project_id`;

codigo.get('/', async (req, res) => {
  const a = agents();
  res.json({
    local: isLocal(req),
    agents: Object.entries(AGENTS).map(([id, label]) => ({ id, label, ok: Boolean(a[id]) })),
    projects: db.prepare('SELECT * FROM code_projects ORDER BY last_used IS NULL, last_used DESC, name').all(),
    sessions: db.prepare(`${sessionRow} ORDER BY s.updated_at DESC LIMIT 40`).all(),
  });
});

codigo.get('/sugerencias', async (req, res) => res.json({ suggestions: await suggestions() }));

/** Browse folders to add one (starts at the user's home). */
codigo.get('/explorar', (req, res) => {
  const dir = req.query.dir ? resolve(String(req.query.dir)) : homedir();
  let dirs = [];
  try {
    dirs = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$') && e.name !== 'node_modules')
      .map((e) => ({ name: e.name, path: join(dir, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  } catch {
    return res.status(400).json({ error: 'No puedo abrir esa carpeta.' });
  }
  const parent = dirname(dir) !== dir ? dirname(dir) : null;
  res.json({ dir, name: basename(dir) || dir, parent, dirs });
});

codigo.post('/proyectos', (req, res) => {
  const path = String(req.body?.path || '').trim();
  if (!path || !isAbsolute(path) || !existsSync(path) || !statSync(path).isDirectory()) return res.status(400).json({ error: 'Esa carpeta no existe.' });
  res.json({ project: addProject(path, req.body?.name) });
});

codigo.delete('/proyectos/:id', (req, res) => {
  const ids = db.prepare('SELECT id FROM code_sessions WHERE project_id = ?').all(req.params.id).map((r) => r.id);
  if (ids.some((id) => running.has(id))) return res.status(409).json({ error: 'Hay un agente trabajando en esa carpeta.' });
  for (const id of ids) db.prepare('DELETE FROM code_events WHERE session_id = ?').run(id);
  db.prepare('DELETE FROM code_sessions WHERE project_id = ?').run(req.params.id);
  db.prepare('DELETE FROM code_projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

codigo.post('/sesiones', (req, res) => {
  const { projectId, agent, prompt, mode } = req.body || {};
  const text = String(prompt || '').trim();
  const project = db.prepare('SELECT * FROM code_projects WHERE id = ?').get(projectId);
  if (!project) return res.status(400).json({ error: 'Elegí una carpeta.' });
  if (!AGENTS[agent]) return res.status(400).json({ error: 'Elegí un agente.' });
  if (!agents()[agent]) return res.status(400).json({ error: `${AGENTS[agent]} no está instalado en esta compu.` });
  if (!text) return res.status(400).json({ error: 'Escribí qué querés que haga.' });
  if (!existsSync(project.path)) return res.status(400).json({ error: 'Esa carpeta ya no existe en la compu.' });
  const id = randomUUID();
  db.prepare('INSERT INTO code_sessions (id, project_id, agent, title, mode) VALUES (?, ?, ?, ?, ?)')
    .run(id, project.id, agent, short(text, 70), mode === 'todo' ? 'todo' : 'editar');
  turn(id, text);
  res.json({ session: db.prepare(`${sessionRow} WHERE s.id = ?`).get(id) });
});

codigo.get('/sesiones/:id', (req, res) => {
  const session = db.prepare(`${sessionRow} WHERE s.id = ?`).get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Esa conversación ya no existe.' });
  const after = Number(req.query.after) || 0;
  const events = db.prepare('SELECT id, kind, text, created_at FROM code_events WHERE session_id = ? AND id > ? ORDER BY id LIMIT 500').all(req.params.id, after);
  res.json({ session, events });
});

codigo.post('/sesiones/:id/mensaje', (req, res) => {
  const text = String(req.body?.prompt || '').trim();
  const session = db.prepare('SELECT * FROM code_sessions WHERE id = ?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'Esa conversación ya no existe.' });
  if (running.has(session.id)) return res.status(409).json({ error: 'Todavía está trabajando. Esperá o frenalo.' });
  if (!text) return res.status(400).json({ error: 'Escribí un mensaje.' });
  if (req.body?.mode) db.prepare('UPDATE code_sessions SET mode = ? WHERE id = ?').run(req.body.mode === 'todo' ? 'todo' : 'editar', session.id);
  turn(session.id, text);
  res.json({ ok: true });
});

codigo.post('/sesiones/:id/frenar', (req, res) => {
  const r = running.get(req.params.id);
  if (r) { r.stopped = true; r.stop(); }
  res.json({ ok: true });
});

codigo.delete('/sesiones/:id', (req, res) => {
  if (running.has(req.params.id)) return res.status(409).json({ error: 'Frenalo antes de borrarlo.' });
  db.prepare('DELETE FROM code_events WHERE session_id = ?').run(req.params.id);
  db.prepare('DELETE FROM code_sessions WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

/** Open a terminal on the PC so the user logs in to Claude themself. */
codigo.post('/login/claude', (req, res) => {
  const exe = agents().claude;
  if (!exe) return res.status(400).json({ error: 'Claude no está instalado.' });
  spawn('cmd.exe', ['/c', `start "Claude" cmd.exe /k "${exe}"`], { env: cleanEnv(), detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  res.json({ ok: true });
});
