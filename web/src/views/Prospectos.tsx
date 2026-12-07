import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Send } from 'lucide-react';
import { api, STATUS_LABEL, type Lead, type Meta, type Status } from '../api';
import { ContactTags, relativeDay } from './shared';
import LeadSheet from './LeadSheet';
import Enviar from './Enviar';

type ListResponse = { leads: Lead[]; total: number; hasMore: boolean; counts: Partial<Record<Status, number>>; due: number };
const PAGE = 30;

export default function Prospectos({ meta, notify, onDue }: { meta: Meta; notify: (m: string) => void; onDue: (n: number) => void }) {
  // The Clientes home can open this list on a given state.
  const [status, setStatus] = useState<Status | 'seguimiento'>(() => {
    const f = sessionStorage.getItem('dyzen:prospectos-filtro');
    return f && f !== 'enviar' ? (f as Status | 'seguimiento') : 'nuevo';
  });
  const [q, setQ] = useState('');
  const [red, setRed] = useState('');
  const [contacto, setContacto] = useState('');
  const [rubro, setRubro] = useState('');
  const [data, setData] = useState<ListResponse | null>(null);
  const [more, setMore] = useState(false);
  const [reachableTotal, setReachableTotal] = useState(0);
  const [open, setOpen] = useState<Lead | null>(null);
  // "Escribirles" on the Clientes home opens the sending queue straight away.
  const [sending, setSending] = useState(() => {
    const go = sessionStorage.getItem('dyzen:prospectos-filtro') === 'enviar';
    sessionStorage.removeItem('dyzen:prospectos-filtro');
    return go;
  });

  // Filters go to the database; the list arrives 30 at a time.
  const query = useCallback((offset: number) => {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (status === 'seguimiento') params.set('seguimiento', '1');
    else params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    if (red) params.set('red', red);
    if (contacto === 'candidato') params.set('candidato', '1');
    else if (contacto) params.set('contacto', contacto);
    if (rubro) params.set('rubro', rubro);
    return api<ListResponse>(`/leads?${params}`);
  }, [status, q, red, contacto, rubro]);

  const load = useCallback(async () => {
    const d = await query(0);
    setData(d);
    onDue(d.due);
    // How many new ones can be written to, counted in the database (not just this page).
    api<ListResponse>('/leads?status=nuevo&contacto=alguno&limit=1').then((r) => setReachableTotal(r.total)).catch(() => {});
  }, [query, onDue]);

  async function loadMore() {
    if (!data) return;
    setMore(true);
    try {
      const d = await query(data.leads.length);
      setData({ ...d, leads: [...data.leads, ...d.leads.filter((l) => !data.leads.some((x) => x.id === l.id))] });
    } finally { setMore(false); }
  }

  useEffect(() => { const t = setTimeout(() => { load().catch(() => setData({ leads: [], total: 0, hasMore: false, counts: {}, due: 0 })); }, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);

  const rubroLabel = (id: string | null) => meta.rubros.find((r) => r.id === id)?.label || id || '';
  const filters: (Status | 'seguimiento')[] = ['nuevo', 'seguimiento', 'contactado', 'respondio', 'interesado', 'trabajando', 'cerrado', 'descartado'];

  if (sending) return <Enviar meta={meta} notify={notify} onClose={() => { setSending(false); load(); }} />;

  const reachable = status === 'nuevo' && !q.trim() && !red && !contacto && !rubro ? reachableTotal : 0;
  const filtering = Boolean(q.trim() || red || contacto || rubro);

  return (
    <>
      <div className="chips" style={{ marginBottom: 14 }}>
        {filters.map((s) => {
          const n = s === 'seguimiento' ? data?.due : data?.counts[s];
          return (
            <button key={s} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === 'seguimiento' ? 'Volver a escribir' : STATUS_LABEL[s]}
              {n ? <span className="n">{n}</span> : null}
            </button>
          );
        })}
      </div>

      <label className="field">
        <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Buscar en prospectos</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, ciudad o @usuario" enterKeyHint="search" />
      </label>

      <div className="filters">
        <label className="select">
          <span className="sr-only">Red</span>
          <select value={red} onChange={(e) => setRed(e.target.value)} aria-label="Filtrar por red">
            <option value="">Todas las redes</option>
            <option value="instagram">Instagram</option>
            <option value="tiktok">TikTok</option>
            <option value="facebook">Facebook</option>
            <option value="google">Google Maps</option>
            <option value="manual">Agregados a mano</option>
          </select>
        </label>
        <label className="select">
          <span className="sr-only">Contacto</span>
          <select value={contacto} onChange={(e) => setContacto(e.target.value)} aria-label="Filtrar por contacto">
            <option value="">Cualquier contacto</option>
            <option value="whatsapp">Con WhatsApp</option>
            <option value="instagram">Con Instagram</option>
            <option value="alguno">WhatsApp o Instagram</option>
            <option value="candidato">Posibles candidatos</option>
          </select>
        </label>
        <label className="select">
          <span className="sr-only">Rubro</span>
          <select value={rubro} onChange={(e) => setRubro(e.target.value)} aria-label="Filtrar por rubro">
            <option value="">Todos los rubros</option>
            {meta.grupos?.length
              ? meta.grupos.map((g) => (
                <optgroup key={g.id} label={g.label.split(' · ')[0]}>
                  {meta.rubros.filter((r) => r.grupo === g.id).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </optgroup>
              ))
              : meta.rubros.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
      </div>

      {data && filtering && <p className="hint" style={{ margin: '0 2px 12px' }}>{data.total} {data.total === 1 ? 'resultado' : 'resultados'}</p>}

      {status === 'nuevo' && !filtering && <RevisarWebs notify={notify} onDone={() => load()} />}

      {reachable > 0 && (
        <button className="btn primary block" style={{ marginBottom: 14 }} onClick={() => setSending(true)}>
          <Send size={18} />Escribirles a {reachable} por WhatsApp o Instagram
        </button>
      )}

      {!data ? null : data.leads.length === 0 ? (
        <Empty status={status} searching={filtering} />
      ) : (
        <div className="list">
          {data.leads.map((l) => (
            <button key={l.id} className="row two" onClick={() => setOpen(l)}>
              
              <span>
                <div className="name">{l.name}</div>
                <div className="sub">
                  {[rubroLabel(l.rubro), l.city].filter(Boolean).join(' · ')}
                  {l.followup_at && ['contactado', 'respondio', 'interesado'].includes(l.status!) && ` · volver a escribir ${relativeDay(l.followup_at)}`}
                </div>
                <div className="meta"><ContactTags lead={l} /></div>
              </span>
              <ChevronRight size={18} color="var(--text-subtle)" />
            </button>
          ))}
        </div>
      )}
      {data?.hasMore && (
        <button className="btn block" style={{ marginTop: 12 }} onClick={loadMore} disabled={more}>
          {more ? 'Cargando…' : `Cargar más (${data.total - data.leads.length} restantes)`}
        </button>
      )}

      <LeadSheet
        lead={open}
        meta={meta}
        notify={notify}
        onClose={() => setOpen(null)}
        onChange={(l) => { setOpen(l); load(); }}
        onDelete={() => { setOpen(null); load(); }}
      />
    </>
  );
}

type Review = { status: string; total: number; done: number; conWeb: number; message: string } | null;

/** Opens each saved new business to check for a website, and drops the ones that have one. */
function RevisarWebs({ notify, onDone }: { notify: (m: string) => void; onDone: () => void }) {
  const [r, setR] = useState<Review>(null);
  useEffect(() => {
    if (r?.status !== 'running') return;
    const t = setTimeout(() => api<{ review: Review }>('/leads/revisar-webs').then((d) => {
      setR(d.review);
      if (d.review?.status !== 'running') { notify(d.review?.message || 'Revisión terminada'); onDone(); }
    }).catch(() => {}), 3000);
    return () => clearTimeout(t);
  }, [r, notify, onDone]);
  async function start() {
    const d = await api<{ review: Review }>('/leads/revisar-webs', { body: {} });
    if (d.review?.status === 'busy') notify(d.review.message);
    else setR(d.review);
  }
  const running = r?.status === 'running';
  return (
    <button className="btn block" style={{ marginBottom: 10 }} onClick={start} disabled={running}>
      {running ? `Revisando webs… ${r!.done} de ${r!.total}${r!.conWeb ? ` · ${r!.conWeb} con web` : ''}` : 'Revisar si tienen web'}
    </button>
  );
}

function Empty({ status, searching }: { status: string; searching: boolean }) {
  if (searching) return <div className="empty"><h2>No hay resultados</h2><p>Probá con otra parte del nombre o sacá algún filtro.</p></div>;
  const copy: Record<string, [string, string]> = {
    nuevo: ['Todavía no guardaste prospectos', 'Andá a Buscar, elegí un rubro y una ciudad, y guardá los negocios que te sirvan.'],
    seguimiento: ['Nadie esperando respuesta hoy', 'Cuando le escribís a alguien, Dyzen te lo recuerda a los 3 días.'],
    trabajando: ['Todavía no hay clientes actuales', 'Cuando arranques un trabajo, abrí la ficha del negocio y marcalo como Cliente actual.'],
  };
  const [h, p] = copy[status] || ['No hay nadie en esta lista', 'Cambiá el estado de un prospecto desde su ficha para moverlo acá.'];
  return <div className="empty"><h2>{h}</h2><p>{p}</p></div>;
}
