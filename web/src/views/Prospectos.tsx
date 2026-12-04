import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Send } from 'lucide-react';
import { api, STATUS_LABEL, type Lead, type Meta, type Status } from '../api';
import { ContactTags, relativeDay } from './shared';
import LeadSheet from './LeadSheet';
import Enviar from './Enviar';

type ListResponse = { leads: Lead[]; counts: Partial<Record<Status, number>>; due: number };

export default function Prospectos({ meta, notify, onDue }: { meta: Meta; notify: (m: string) => void; onDue: (n: number) => void }) {
  // The Clientes home can open this list on a given state.
  const [status, setStatus] = useState<Status | 'seguimiento'>(() => {
    const f = sessionStorage.getItem('dyzen:prospectos-filtro');
    return f && f !== 'enviar' ? (f as Status | 'seguimiento') : 'nuevo';
  });
  const [q, setQ] = useState('');
  const [data, setData] = useState<ListResponse | null>(null);
  const [open, setOpen] = useState<Lead | null>(null);
  // "Escribirles" on the Clientes home opens the sending queue straight away.
  const [sending, setSending] = useState(() => {
    const go = sessionStorage.getItem('dyzen:prospectos-filtro') === 'enviar';
    sessionStorage.removeItem('dyzen:prospectos-filtro');
    return go;
  });

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status !== 'seguimiento') params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    const d = await api<ListResponse>(`/leads?${params}`);
    if (status === 'seguimiento') {
      const today = new Date().toISOString().slice(0, 10);
      d.leads = d.leads.filter((l) => l.followup_at && l.followup_at <= today && ['contactado', 'respondio', 'interesado'].includes(l.status!));
    }
    setData(d);
    onDue(d.due);
  }, [status, q, onDue]);

  useEffect(() => { const t = setTimeout(() => { load().catch(() => setData({ leads: [], counts: {}, due: 0 })); }, q ? 200 : 0); return () => clearTimeout(t); }, [load, q]);

  const rubroLabel = (id: string | null) => meta.rubros.find((r) => r.id === id)?.label || id || '';
  const filters: (Status | 'seguimiento')[] = ['nuevo', 'seguimiento', 'contactado', 'respondio', 'interesado', 'trabajando', 'cerrado', 'descartado'];

  if (sending) return <Enviar meta={meta} notify={notify} onClose={() => { setSending(false); load(); }} />;

  const reachable = status === 'nuevo' && !q.trim() ? (data?.leads || []).filter((l) => l.whatsapp || l.instagram).length : 0;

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

      {reachable > 0 && (
        <button className="btn primary block" style={{ marginBottom: 14 }} onClick={() => setSending(true)}>
          <Send size={18} />Escribirles a {reachable} por WhatsApp o Instagram
        </button>
      )}

      {!data ? null : data.leads.length === 0 ? (
        <Empty status={status} searching={Boolean(q.trim())} />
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

function Empty({ status, searching }: { status: string; searching: boolean }) {
  if (searching) return <div className="empty"><h2>Nada con ese nombre</h2><p>Probá con otra parte del nombre o con la ciudad.</p></div>;
  const copy: Record<string, [string, string]> = {
    nuevo: ['Todavía no guardaste prospectos', 'Andá a Buscar, elegí un rubro y una ciudad, y guardá los negocios que te sirvan.'],
    seguimiento: ['Nadie esperando respuesta hoy', 'Cuando le escribís a alguien, Dyzen te lo recuerda a los 3 días.'],
    trabajando: ['Todavía no hay clientes actuales', 'Cuando arranques un trabajo, abrí la ficha del negocio y marcalo como Cliente actual.'],
  };
  const [h, p] = copy[status] || ['No hay nadie en esta lista', 'Cambiá el estado de un prospecto desde su ficha para moverlo acá.'];
  return <div className="empty"><h2>{h}</h2><p>{p}</p></div>;
}
