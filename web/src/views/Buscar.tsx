import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, Loader2, Plus, Square, X } from 'lucide-react';
import { api, type Lead, type Meta } from '../api';
import { ContactTags } from './shared';

type Red = 'instagram' | 'tiktok' | 'facebook';
const REDES: { id: Red; label: string }[] = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'facebook', label: 'Facebook' },
];
const SUGERIDAS = ['perfumería', 'sillones', 'muebles', 'tapicería', 'carpintería', 'herrería', 'uñas', 'estética', 'peluquería', 'pastelería', 'indumentaria', 'colchones'];

type Job = {
  id: string;
  status: 'running' | 'done' | 'stopped' | 'blocked' | 'error';
  keywords: string[];
  lugar: string;
  total: number;
  done: number;
  seen: number;
  saved: number;
  withWeb: number;
  abroad?: number;
  inactive?: number;
  duplicates: number;
  found: (Lead & { followers?: number | string | null })[];
  via: Partial<Record<Red, 'cuenta' | 'buscador'>>;
  message: string;
  lastError?: string;
};
type Cuentas = Record<Red, boolean> & { loginOpen: boolean };

const STORE = 'dyzen:busqueda';

export default function Buscar({ meta, notify, onOpenProspectos }: { meta: Meta; notify: (m: string) => void; onOpenProspectos: () => void }) {
  const [todos, setTodos] = useState(false);
  const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
  const [words, setWords] = useState<string[]>(saved.words || ['perfumería', 'sillones', 'muebles']);
  const [draft, setDraft] = useState('');
  const [lugar, setLugar] = useState<string>(saved.lugar || '');
  const [redes, setRedes] = useState<Red[]>(saved.redes || ['instagram', 'tiktok', 'facebook']);
  const [job, setJob] = useState<Job | null>(null);
  const [cuentas, setCuentas] = useState<Cuentas | null>(null);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<'cuentas' | 'agregar' | null>(null);
  const poll = useRef<number | undefined>(undefined);
  const alive = useRef(true);

  useEffect(() => { localStorage.setItem(STORE, JSON.stringify({ words, lugar, redes })); }, [words, lugar, redes]);

  const refresh = useCallback(async () => {
    const { job: j } = await api<{ job: Job | null }>('/jobs/current');
    if (!alive.current) return;
    setJob(j);
    if (j?.status === 'running') poll.current = window.setTimeout(refresh, 1200);
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh().catch(() => {});
    api<Cuentas>('/cuentas').then(setCuentas).catch(() => {});
    return () => { alive.current = false; window.clearTimeout(poll.current); };
  }, [refresh]);

  function addWord(raw: string) {
    const parts = raw.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
    if (!parts.length) return;
    setWords((ws) => [...new Set([...ws, ...parts])].slice(0, 15));
    setDraft('');
  }

  async function start() {
    setError('');
    const all = draft.trim() ? [...new Set([...words, ...draft.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean)])] : words;
    if (draft.trim()) { setWords(all); setDraft(''); }
    try {
      const { job: j } = await api<{ job: Job }>('/jobs', { body: { keywords: all, lugar, redes } });
      setJob(j);
      window.clearTimeout(poll.current);
      poll.current = window.setTimeout(refresh, 800);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function stop() {
    await api('/jobs/stop', { body: {} });
    refresh();
  }

  const running = job?.status === 'running';
  const pct = job && job.total ? Math.round((job.done / job.total) * 100) : 0;
  const connected = cuentas ? REDES.filter((r) => cuentas[r.id]).length : 0;

  return (
    <>
      <div className="field">
        <span>Qué buscar</span>
        <div className="words" onClick={() => document.getElementById('word-input')?.focus()}>
          {words.map((w) => (
            <span key={w} className="word">
              {w}
              <button aria-label={`Quitar ${w}`} onClick={(e) => { e.stopPropagation(); setWords(words.filter((x) => x !== w)); }}><X size={14} strokeWidth={2.4} /></button>
            </span>
          ))}
          <input
            id="word-input" value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addWord(draft); }
              if (e.key === 'Backspace' && !draft && words.length) setWords(words.slice(0, -1));
            }}
            onBlur={() => addWord(draft)}
            placeholder={words.length ? 'Agregar' : 'perfumería, sillones…'} enterKeyHint="done" autoCapitalize="none"
            aria-label="Agregar palabra clave"
          />
        </div>
        <div className="chips suggest">
          {SUGERIDAS.filter((s) => !words.includes(s)).slice(0, 8).map((s) => (
            <button key={s} className="chip" onClick={() => addWord(s)}><Plus size={14} />{s}</button>
          ))}
        </div>
        {meta.grupos?.length > 0 && (
          <>
            <button className="more-btn rubros-toggle" aria-expanded={todos} onClick={() => setTodos(!todos)}>
              <span>Ver todos los rubros <span className="muted">{meta.rubros.length}</span></span>
              <ChevronDown size={18} className="chev" aria-hidden="true" />
            </button>
            <div className="collapse" data-open={todos}>
              <div className="rubros-all">
                {meta.grupos.map((g) => {
                  const items = meta.rubros.filter((r) => r.grupo === g.id);
                  if (!items.length) return null;
                  return (
                    <div key={g.id} className="rubro-group">
                      <h4>{g.label}</h4>
                      <div className="chips wrap suggest">
                        {items.map((r) => {
                          const on = words.includes(r.q.toLowerCase());
                          return (
                            <button key={r.id} className="chip" aria-pressed={on} title={`Busca “${r.q}”`}
                              onClick={() => {
                                if (on) return setWords(words.filter((w) => w !== r.q.toLowerCase()));
                                if (words.length >= 15) return notify('Ya tenés 15 palabras: sacá alguna para sumar otra.');
                                addWord(r.q);
                              }}>
                              {on ? <X size={14} /> : <Plus size={14} />}{r.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      <label className="field">
        <span>Dónde</span>
        <input value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="Toda Argentina" autoComplete="off" />
      </label>

      <div className="segmented multi" role="group" aria-label="Redes">
        {REDES.map((r) => (
          <button key={r.id} aria-pressed={redes.includes(r.id)} onClick={() => setRedes(redes.includes(r.id) ? redes.filter((x) => x !== r.id) : [...redes, r.id])}>
            {r.label}
          </button>
        ))}
      </div>

      {running ? (
        <button className="btn block lg" onClick={stop}><Square size={16} fill="currentColor" />Frenar búsqueda</button>
      ) : (
        <button className="btn primary block lg" disabled={!(words.length || draft.trim()) || !redes.length} onClick={start}>
          Empezar búsqueda
        </button>
      )}
      {error && <p className="hint error" role="alert">{error}</p>}

      {job && (
        <section className="run" aria-live="polite">
          <div className="run-top">
            <div>
              <div className="run-count"><strong>{job.saved}</strong> {job.saved === 1 ? 'negocio nuevo sin web' : 'negocios nuevos sin web'}</div>
              <div className="run-msg">
                {running && <Loader2 size={14} className="spin" />}
                {running ? job.message : job.status === 'done' ? `Listo · ${job.seen} revisados. Descarté ${[`${job.withWeb} con web`, job.inactive ? `${job.inactive} sin publicar hace más de una semana` : '', job.abroad ? `${job.abroad} de otros países` : '', job.duplicates ? `${job.duplicates} que ya tenías` : ''].filter(Boolean).join(', ')}` : job.message}
              </div>
            </div>
            {job.saved > 0 && !running && <button className="btn sm" onClick={onOpenProspectos}>Ver</button>}
          </div>
          <div className="bar" aria-hidden="true"><span style={{ transform: `scaleX(${running ? Math.max(pct, 4) / 100 : 1})` }} /></div>
          {job.lastError && <p className="hint">{job.lastError}</p>}
          {job.found.length > 0 && (
            <div className="list found">
              {job.found.slice(0, 12).map((l) => (
                <a key={l.source_id} className="row two" href={l.profile_url || '#'} target="_blank" rel="noreferrer">
                  <span className="row-main">
                    <span className="name">{l.name}</span>
                    <span className="sub">{l.snippet || (l.instagram ? `@${l.instagram}` : l.source)}</span>
                    <span className="meta"><ContactTags lead={l} /></span>
                  </span>
                  <ExternalLink size={16} color="var(--fg-3)" />
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="more">
        <button className="more-btn" aria-expanded={panel === 'cuentas'} onClick={() => setPanel(panel === 'cuentas' ? null : 'cuentas')}>
          <span>Cuentas conectadas <span className="muted">{connected}/3</span></span>
          <ChevronDown size={18} className="chev" aria-hidden="true" />
        </button>
        <div className="collapse" data-open={panel === 'cuentas'}>
          <div><Cuentas cuentas={cuentas} setCuentas={setCuentas} notify={notify} /></div>
        </div>

        <button className="more-btn" aria-expanded={panel === 'agregar'} onClick={() => setPanel(panel === 'agregar' ? null : 'agregar')}>
          Agregar un perfil a mano
          <ChevronDown size={18} className="chev" aria-hidden="true" />
        </button>
        <div className="collapse" data-open={panel === 'agregar'}>
          <div><AddByLink lugar={lugar} keyword={words[0] || null} notify={notify} /></div>
        </div>
      </div>
    </>
  );
}

function Cuentas({ cuentas, setCuentas, notify }: { cuentas: Cuentas | null; setCuentas: (c: Cuentas) => void; notify: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function act(path: string) {
    setBusy(true);
    try { setCuentas(await api<Cuentas>(path, { body: {} })); } catch (e) { notify((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="cuentas">
      <ul>
        {REDES.map((r) => (
          <li key={r.id}><span>{r.label}</span><span className={cuentas?.[r.id] ? 'ok' : 'off'}>{cuentas?.[r.id] ? 'Conectada' : 'Sin conectar'}</span></li>
        ))}
      </ul>
      <p className="hint">
        Con la cuenta conectada, Dyzen busca adentro de cada red y lee el perfil completo: link, teléfono del negocio y descripción.
        Sin cuenta, usa buscadores públicos y encuentra menos. Conviene usar una cuenta secundaria.
      </p>
      {cuentas?.loginOpen ? (
        <button className="btn primary block" disabled={busy} onClick={() => act('/cuentas/listo')}>Ya inicié sesión</button>
      ) : (
        <button className="btn block" disabled={busy} onClick={() => act('/cuentas/conectar')}>
          {busy ? <Loader2 size={16} className="spin" /> : null}Abrir ventana para iniciar sesión
        </button>
      )}
    </div>
  );
}

function AddByLink({ lugar, keyword, notify }: { lugar: string; keyword: string | null; notify: (m: string) => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function add() {
    setBusy(true);
    setError('');
    try {
      await api('/leads/from-link', { body: { link: link.trim(), rubro: keyword, city: lugar.trim() || null } });
      notify('Guardado en prospectos');
      setLink('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="add">
      <input value={link} onChange={(e) => setLink(e.target.value)} aria-label="Link del perfil o teléfono"
        placeholder="Link de Instagram, TikTok, Facebook o teléfono" inputMode="url" autoCapitalize="none" autoCorrect="off"
        onKeyDown={(e) => { if (e.key === 'Enter' && link.trim()) add(); }} />
      <button className="btn" disabled={!link.trim() || busy} onClick={add}>Guardar</button>
      {error && <p className="hint error" role="alert">{error}</p>}
    </div>
  );
}
