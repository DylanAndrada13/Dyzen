// Antigravity has no headless CLI, but the running app exposes a local HTTP API
// (its language server). Dyzen opens the app if needed, finds that server from
// ~/.gemini/antigravity/daemon/hub_*.json, and talks to it like Antigravity's
// own `agentapi` does.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const APP = join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity', 'Antigravity.exe');
const DAEMON = join(homedir(), '.gemini', 'antigravity', 'daemon');
const LS = join(process.env.LOCALAPPDATA || '', 'Programs', 'antigravity', 'resources', 'bin', 'language_server.exe');

export const installed = () => existsSync(APP);

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function liveHub() {
  if (!existsSync(DAEMON)) return null;
  const files = readdirSync(DAEMON).filter((n) => /^hub_\d+\.json$/.test(n))
    .map((n) => join(DAEMON, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const f of files) {
    try {
      const h = JSON.parse(readFileSync(f, 'utf8'));
      if (h.httpPort && h.csrfToken && alive(h.pid)) return h;
    } catch {}
  }
  return null;
}

/** The running server if Antigravity is open (never opens it). */
export const hubIfOpen = async () => liveHub();

/** The running Antigravity server, opening the app (minimized is not possible) if it's closed. */
export async function hub(folder) {
  let h = liveHub();
  if (h) return h;
  if (!installed()) throw new Error('Antigravity no está instalado en esta compu.');
  spawn(APP, folder ? [folder] : [], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60 && !h; i++) { await sleep(750); h = liveHub(); }
  if (!h) throw new Error('Abrí Antigravity en la compu y probá de nuevo.');
  await sleep(1500);
  return h;
}

async function call(h, path, body) {
  const res = await fetch(`http://127.0.0.1:${h.httpPort}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-antigravity-csrf-token': h.csrfToken },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.message || `Antigravity respondió ${res.status}`), { status: res.status });
  return data;
}
const ls = (h, m, b) => call(h, `exa.language_server_pb.LanguageServerService/${m}`, b);
const conv = (h, m, b) => call(h, `product.v1.ConversationService/${m}`, b);

const folderUri = (p) => `file:///${p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `${d.toLowerCase()}%3A`)}`;
const norm = (uri) => decodeURIComponent(String(uri || '')).replace(/^file:\/\/\//, '').replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();

export async function projects(h) {
  const { projectIds = [] } = await ls(h, 'ListProjects', {});
  const ids = projectIds.filter((id) => /^[0-9a-f-]{36}$/.test(id));
  if (!ids.length) return [];
  const { projects: list = [] } = await ls(h, 'ReadProjects', { ids });
  return list.map((p) => ({ id: p.id, name: p.name, folders: (p.projectResources?.resources || []).map((r) => r.folderUri).filter(Boolean) }));
}

/** The Antigravity project for a folder, created if it doesn't exist yet. */
async function projectFor(h, dir) {
  const want = norm(folderUri(dir));
  const found = (await projects(h)).find((p) => p.folders.some((f) => norm(f) === want));
  if (found) return found.id;
  const id = randomUUID();
  let name = basename(dir);
  for (let i = 2; i < 20; i++) {
    try {
      await ls(h, 'CreateProject', { project: { id, name, projectResources: { resources: [{ folderUri: folderUri(dir) }] } } });
      return id;
    } catch (e) {
      if (e.status !== 409) throw e;
      name = `${basename(dir)} ${i}`;
    }
  }
  throw new Error('No pude crear el proyecto en Antigravity.');
}

function short(v, n = 90) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
const clean = (t) => String(t || '').replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g, '`$1`').trim();

function toolLine(tc) {
  let a = {};
  try { a = JSON.parse(tc.argumentsJson || '{}'); } catch {}
  const command = a.CommandLine || a.Command;
  const file = a.TargetFile || a.Path || a.AbsolutePath || a.File || a.DirectoryPath;
  const target = command ? `$ ${command}` : file ? basename(String(file)) : a.Query || a.Url || '';
  const name = String(tc.name || 'herramienta').replace(/_/g, ' ');
  return short(target ? `${name} · ${target}` : name, 140);
}

/**
 * Run one turn. `ref` is the conversation id (null = new one).
 * Calls emit({kind, text}) for each new step, returns the conversation id.
 */
export async function runTurn({ dir, prompt, ref, title, emit, shouldStop, onRef }) {
  const h = await hub(dir);
  let id = ref;
  let seen = 0;
  if (id) {
    const before = await ls(h, 'GetCascadeTrajectorySteps', { cascadeId: id }).catch(() => ({ steps: [] }));
    seen = (before.steps || []).length;
    await sendMessage(h, id, prompt);
  } else {
    const projectId = await projectFor(h, dir);
    const r = await conv(h, 'CreateConversation', { projectId, title: short(title || prompt, 60), prompt: [{ text: prompt }] });
    id = r.conversation.id;
  }
  onRef?.(id);

  let idleChecks = 0;
  for (;;) {
    if (shouldStop()) {
      await ls(h, 'CancelCascadeInvocation', { cascadeId: id }).catch(() => {});
      return id;
    }
    await sleep(1200);
    const { steps = [] } = await ls(h, 'GetCascadeTrajectorySteps', { cascadeId: id }).catch(() => ({ steps: [] }));
    while (seen < steps.length && /DONE|ERROR|CANCELED/.test(steps[seen].status || '')) {
      const s = steps[seen++];
      if (s.type === 'CORTEX_STEP_TYPE_PLANNER_RESPONSE') {
        const p = s.plannerResponse || {};
        const text = clean(p.modifiedResponse || p.response);
        if (text) emit({ kind: 'text', text });
        for (const tc of p.toolCalls || []) emit({ kind: 'tool', text: toolLine(tc) });
      } else if (/ERROR/.test(s.status || '') && s.type !== 'CORTEX_STEP_TYPE_USER_INPUT') {
        emit({ kind: 'error', text: short(s.error?.userErrorMessage || s.error?.shortError || 'Antigravity marcó un error en este paso.', 300) });
      }
    }
    const c = await conv(h, 'GetConversation', { conversationId: id }).catch(() => ({}));
    const state = (c.conversation || c).state?.runState || '';
    if (state === 'RUN_STATE_IDLE' && seen >= steps.length) {
      if (++idleChecks >= 2) return id;
    } else if (state && state !== 'RUN_STATE_RUNNING' && state !== 'RUN_STATE_IDLE') {
      emit({ kind: 'error', text: 'Antigravity está esperando que apruebes algo en la compu.' });
      return id;
    } else {
      idleChecks = 0;
    }
  }
}

/** Follow-up in an existing conversation, through Antigravity's own agentapi. */
function sendMessage(h, id, text) {
  return new Promise((resolve, reject) => {
    const child = spawn(LS, ['agentapi', 'send-message', id, text], {
      env: { ...process.env, ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${h.httpPort}`, ANTIGRAVITY_CSRF_TOKEN: h.csrfToken },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', () => {
      try {
        const j = JSON.parse(out);
        if (j.error) return reject(new Error(j.error));
      } catch {}
      resolve();
    });
  });
}
