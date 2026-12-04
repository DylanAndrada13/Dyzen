import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Folder, FolderPlus, Loader2, Square, Terminal, Trash2, X } from 'lucide-react';
import { api, type ApiError } from '../api';
import { relativeDay } from './shared';

type AgentId = 'claude' | 'codex' | 'opencode' | 'antigravity';
type Agent = { id: AgentId; label: string; ok: boolean };
type Project = { id: number; name: string; path: string; last_used: string | null };
type Session = { id: string; agent: AgentId; title: string; status: 'idle' | 'running' | 'error'; mode: 'editar' | 'todo'; project: string; path: string; project_id: number; updated_at: string };
type Ev = { id: number; kind: 'user' | 'text' | 'tool' | 'error' | 'note'; text: string; created_at: string };
type Home = { local: boolean; agents: Agent[]; projects: Project[]; sessions: Session[] };

const OPEN = 'dyzen:codigo-open';
const PREFS = 'dyzen:codigo';
const LABEL: Record<AgentId, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity' };

export default function Codigo({ notify }: { notify: (m: string) => void }) {
  const [open, setOpen] = useState<string | null>(() => sessionStorage.getItem(OPEN));
  const go = (id: string | null) => {
    if (id) sessionStorage.setItem(OPEN, id); else sessionStorage.removeItem(OPEN);
    window.scrollTo(0, 0);
    setOpen(id);
  };
  const back = useCallback(() => go(null), []);
  return open ? <Chat id={open} onBack={back} notify={notify} /> : <Inicio onOpen={go} notify={notify} />;
}

/* ── New task + recent conversations ─────────────────────────────── */

function Inicio({ onOpen, notify }: { onOpen: (id: string) => void; notify: (m: string) => void }) {
  const prefs = JSON.parse(localStorage.getItem(PREFS) || '{}');
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [projectId, setProjectId] = useState<number | null>(prefs.projectId ?? null);
  const [agent, setAgent] = useState<AgentId>(prefs.agent || 'claude');
  const [todo, setTodo] = useState<boolean>(Boolean(prefs.todo));
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<'carpetas' | null>(null);

  const load = useCallback(() => api<Home>('/codigo').then((h) => {
    setHome(h);
    setError('');
    setProjectId((p) => (p && h.projects.some((x) => x.id === p) ? p : h.projects[0]?.id ?? null));
  }).catch((e) => setError((e as Error).message)), []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { localStorage.setItem(PREFS, JSON.stringify({ projectId, agent, todo })); }, [projectId, agent, todo]);
  // Keep the "working" dots of recent conversations honest.
  useEffect(() => {
    if (!home?.sessions.some((s) => s.status === 'running')) return;
    const t = window.setTimeout(load, 2500);
    return () => window.clearTimeout(t);
  }, [home, load]);

  async function send() {
    setBusy(true);
    setError('');
    try {
      const { session } = await api<{ session: Session }>('/codigo/sesiones', { body: { projectId, agent, prompt: prompt.trim(), mode: todo ? 'todo' : 'editar' } });
      setPrompt('');
      onOpen(session.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!home) return error ? <div className="empty"><h2>No llego a la compu</h2><p>{error}</p></div> : null;
  const ready = home.agents.find((a) => a.id === agent)?.ok;

  return (
    <div className="codigo">
      {home.projects.length === 0 ? (
        <section className="first">
          <h2>¿En qué carpeta trabajamos?</h2>
          <p>Elegí una carpeta de la compu. Después podés sumar más.</p>
          <Carpetas home={home} onChange={(id) => { load(); if (id) setProjectId(id); }} notify={notify} startOpen />
        </section>
      ) : (
        <>
          <div className="field">
            <span>Carpeta</span>
            <div className="chips projects">
              {home.projects.map((p) => (
                <button key={p.id} className="chip" aria-pressed={p.id === projectId} onClick={() => setProjectId(p.id)} title={p.path}>
                  <Folder size={14} />{p.name}
                </button>
              ))}
              <button className="chip" onClick={() => setPanel('carpetas')}><FolderPlus size={14} />Otra</button>
            </div>
          </div>

          <div className="segmented agents" role="group" aria-label="Agente">
            {home.agents.map((a) => (
              <button key={a.id} aria-pressed={a.id === agent} disabled={!a.ok} onClick={() => setAgent(a.id)} title={a.ok ? '' : 'No está instalado'}>
                {a.label}
              </button>
            ))}
          </div>

          <label className="field">
            <span className="sr-only">Qué querés que haga</span>
            <textarea className="prompt" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder={`¿Qué hacemos? ${LABEL[agent]} trabaja en la carpeta de la compu.`}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && prompt.trim()) send(); }} />
          </label>

          <label className="toggle">
            <input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} />
            <span className="track" aria-hidden="true" />
            <span>
              Permiso total
              <small>{todo ? 'Edita archivos y corre cualquier comando sin preguntar.' : 'Edita archivos. Los comandos quedan limitados.'}</small>
            </span>
          </label>

          <button className="btn primary block lg" disabled={!prompt.trim() || !projectId || !ready || busy} onClick={send}>
            {busy ? <Loader2 size={18} className="spin" /> : null}Enviar a {LABEL[agent]}
          </button>
          {error && <p className="hint error" role="alert">{error}</p>}
        </>
      )}

      {home.sessions.length > 0 && (
        <section className="recientes">
          <h2>Recientes</h2>
          <div className="list">
            {home.sessions.map((s) => (
              <button key={s.id} className="row two" onClick={() => onOpen(s.id)}>
                <span className="row-main">
                  <span className="name">{s.title}</span>
                  <span className="sub">{s.project} · {LABEL[s.agent]} · {relativeDay(s.updated_at)}</span>
                </span>
                {s.status === 'running' ? <Loader2 size={17} className="spin" color="var(--red)" aria-label="Trabajando" />
                  : s.status === 'error' ? <CircleAlert size={17} color="#ff8a8a" aria-label="Terminó con un error" />
                  : <ChevronRight size={18} color="var(--fg-3)" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </section>
      )}

      {home.projects.length > 0 && (
        <div className="more">
          <button className="more-btn" aria-expanded={panel === 'carpetas'} onClick={() => setPanel(panel === 'carpetas' ? null : 'carpetas')}>
            <span>Carpetas <span className="muted">{home.projects.length}</span></span>
            <ChevronDown size={18} className="chev" aria-hidden="true" />
          </button>
          <div className="collapse" data-open={panel === 'carpetas'}>
            <div><Carpetas home={home} onChange={(id) => { load(); if (id) setProjectId(id); }} notify={notify} /></div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Folders: add from suggestions or by browsing the PC ─────────── */

type Browse = { dir: string; name: string; parent: string | null; dirs: { name: string; path: string }[] };

function Carpetas({ home, onChange, notify, startOpen = false }: { home: Home; onChange: (id?: number) => void; notify: (m: string) => void; startOpen?: boolean }) {
  const [suggestions, setSuggestions] = useState<{ name: string; path: string }[] | null>(null);
  const [browse, setBrowse] = useState<Browse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { api<{ suggestions: { name: string; path: string }[] }>('/codigo/sugerencias').then((r) => setSuggestions(r.suggestions)).catch(() => setSuggestions([])); }, [home.projects.length]);

  const explore = (dir?: string) => api<Browse>(`/codigo/explorar${dir ? `?dir=${encodeURIComponent(dir)}` : ''}`).then(setBrowse).catch((e) => setError((e as Error).message));

  async function add(path: string) {
    setError('');
    try {
      const { project } = await api<{ project: Project }>('/codigo/proyectos', { body: { path } });
      setBrowse(null);
      notify(`${project.name} agregada`);
      onChange(project.id);
    } catch (e) { setError((e as Error).message); }
  }
  async function remove(p: Project) {
    if (!confirm(`¿Sacar ${p.name} de Dyzen? La carpeta queda intacta en la compu; se borran solo las conversaciones guardadas acá.`)) return;
    try { await api(`/codigo/proyectos/${p.id}`, { method: 'DELETE' }); onChange(); } catch (e) { notify((e as Error).message); }
  }

  return (
    <div className="carpetas">
      {!startOpen && home.projects.length > 0 && (
        <ul className="plain">
          {home.projects.map((p) => (
            <li key={p.id}>
              <span><strong>{p.name}</strong><small>{p.path}</small></span>
              <button className="icon-btn" aria-label={`Sacar ${p.name}`} onClick={() => remove(p)}><Trash2 size={17} /></button>
            </li>
          ))}
        </ul>
      )}

      {browse ? (
        <div className="browse">
          <div className="browse-top">
            <button className="icon-btn" disabled={!browse.parent} onClick={() => browse.parent && explore(browse.parent)} aria-label="Subir una carpeta"><ChevronLeft size={20} /></button>
            <span title={browse.dir}>{browse.dir}</span>
            <button className="icon-btn" onClick={() => setBrowse(null)} aria-label="Cerrar"><X size={18} /></button>
          </div>
          <ul className="plain dirs">
            {browse.dirs.map((d) => (
              <li key={d.path}><button onClick={() => explore(d.path)}><Folder size={16} />{d.name}</button></li>
            ))}
            {browse.dirs.length === 0 && <li className="muted-row">No tiene subcarpetas</li>}
          </ul>
          <button className="btn primary block" onClick={() => add(browse.dir)}>Usar {browse.name}</button>
        </div>
      ) : (
        <>
          {suggestions && suggestions.length > 0 && (
            <>
              <p className="hint">Proyectos que encontré en la compu:</p>
              <div className="chips wrap">
                {suggestions.slice(0, 14).map((s) => (
                  <button key={s.path} className="chip" title={s.path} onClick={() => add(s.path)}><FolderPlus size={14} />{s.name}</button>
                ))}
              </div>
            </>
          )}
          <button className="btn block" style={{ marginTop: 12 }} onClick={() => explore()}><Folder size={17} />Buscar otra carpeta</button>
        </>
      )}
      {error && <p className="hint error" role="alert">{error}</p>}
    </div>
  );
}

/* ── One conversation ─────────────────────────────────────────────── */

function Chat({ id, onBack, notify }: { id: string; onBack: () => void; notify: (m: string) => void }) {
  const [session, setSession] = useState<Session | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const last = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const poll = useCallback(async () => {
    window.clearTimeout(timer.current);
    try {
      const r = await api<{ session: Session; events: Ev[] }>(`/codigo/sesiones/${id}?after=${last.current}`);
      setSession(r.session);
      if (r.events.length) {
        last.current = Math.max(last.current, r.events[r.events.length - 1].id);
        setEvents((ev) => {
          const have = new Set(ev.map((e) => e.id));
          return [...ev, ...r.events.filter((e) => !have.has(e.id))];
        });
      }
      if (r.session.status === 'running' || r.events.length === 500) timer.current = window.setTimeout(poll, 1000);
    } catch (e) {
      // Deleted (or from another install): go back instead of retrying forever.
      if ((e as ApiError).status === 404) { onBack(); return; }
      setError((e as Error).message);
      timer.current = window.setTimeout(poll, 3000);
    }
  }, [id, onBack]);

  useEffect(() => { last.current = 0; setEvents([]); poll(); return () => window.clearTimeout(timer.current); }, [poll]);

  // Follow new output only while the reader is already at the bottom.
  useEffect(() => {
    const onScroll = () => { stick.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120; };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }); }, [events.length, session?.status]);

  async function sendMore() {
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    try {
      await api(`/codigo/sesiones/${id}/mensaje`, { body: { prompt: text } });
      setDraft('');
      stick.current = true;
      setSession((s) => (s ? { ...s, status: 'running' } : s));
      timer.current = window.setTimeout(poll, 400);
    } catch (e) { notify((e as Error).message); } finally { setSending(false); }
  }

  async function stop() {
    await api(`/codigo/sesiones/${id}/frenar`, { body: {} }).catch(() => {});
    poll();
  }

  async function remove() {
    if (!confirm('¿Borrar esta conversación de Dyzen? Los cambios en los archivos quedan.')) return;
    try { await api(`/codigo/sesiones/${id}`, { method: 'DELETE' }); onBack(); } catch (e) { notify((e as Error).message); }
  }

  if (!session) return error ? <div className="empty"><h2>No la encuentro</h2><p>{error}</p><button className="btn" style={{ marginTop: 18 }} onClick={onBack}>Volver</button></div> : null;
  const running = session.status === 'running';
  const needsLogin = session.agent === 'claude' && events.some((e) => e.kind === 'error' && /sesión iniciada/.test(e.text));

  return (
    <div className="chat">
      <div className="chat-head">
        <button className="icon-btn" onClick={onBack} aria-label="Volver a Código"><ChevronLeft size={22} /></button>
        <div>
          <strong>{session.title}</strong>
          <small>{session.project} · {LABEL[session.agent]}{session.mode === 'todo' ? ' · permiso total' : ''}</small>
        </div>
        <button className="icon-btn" onClick={remove} disabled={running} aria-label="Borrar conversación"><Trash2 size={17} /></button>
      </div>

      <div className="events" aria-live="polite">
        {events.map((e) => <Event key={e.id} ev={e} />)}
        {running && <div className="working"><Loader2 size={15} className="spin" />{LABEL[session.agent]} está trabajando</div>}
        {needsLogin && !running && (
          <button className="btn block" onClick={() => api('/codigo/login/claude', { body: {} }).then(() => notify('Se abrió una terminal en la compu')).catch((e) => notify(e.message))}>
            <Terminal size={17} />Iniciar sesión en Claude (en la compu)
          </button>
        )}
        <div ref={end} />
      </div>

      <div className="composer">
        <textarea rows={1} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={running}
          placeholder={running ? 'Esperá a que termine…' : 'Seguir la conversación'} aria-label="Mensaje"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendMore(); }} />
        {running ? (
          <button className="send stop" onClick={stop} aria-label="Frenar"><Square size={15} fill="currentColor" /></button>
        ) : (
          <button className="send" onClick={sendMore} disabled={!draft.trim() || sending} aria-label="Enviar"><ArrowUp size={19} strokeWidth={2.4} /></button>
        )}
      </div>
    </div>
  );
}

function Event({ ev }: { ev: Ev }) {
  if (ev.kind === 'user') return <div className="ev user">{ev.text}</div>;
  if (ev.kind === 'tool') return <div className="ev tool"><Terminal size={13} aria-hidden="true" /><span>{ev.text}</span></div>;
  if (ev.kind === 'error') return <div className="ev error"><CircleAlert size={15} aria-hidden="true" /><span>{ev.text}</span></div>;
  if (ev.kind === 'note') return <div className="ev note">{ev.text}</div>;
  return <div className="ev text">{md(ev.text)}</div>;
}

/** Just enough Markdown for agent replies: code blocks, inline code, bold, lists. No HTML injection. */
function md(src: string): ReactNode[] {
  const out: ReactNode[] = [];
  const parts = src.split(/```[\w-]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) { out.push(<pre key={i}><code>{part.replace(/\n$/, '')}</code></pre>); return; }
    part.split(/\n{2,}/).forEach((para, j) => {
      if (!para.trim()) return;
      const lines = para.split('\n');
      if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l))) {
        out.push(<ul key={`${i}-${j}`}>{lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ''))}</li>)}</ul>);
      } else {
        out.push(<p key={`${i}-${j}`}>{lines.flatMap((l, k) => (k ? [<br key={`b${k}`} />, ...inline(l)] : inline(l)))}</p>);
      }
    });
  });
  return out;
}
function inline(s: string): ReactNode[] {
  return s.replace(/^#{1,6}\s+/, '').split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean).map((t, i) =>
    t.startsWith('`') ? <code key={i}>{t.slice(1, -1)}</code> : t.startsWith('**') ? <strong key={i}>{t.slice(2, -2)}</strong> : t);
}
