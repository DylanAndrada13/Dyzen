import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Search, Send } from 'lucide-react';
import { api, STATUS_ONE, type Lead, type Meta, type Status } from '../api';
import { relativeDay } from './shared';
import LeadSheet from './LeadSheet';

type Resumen = {
  counts: Partial<Record<Status, number>>;
  due: number;
  reachable: number;
  trabajando: Lead[];
  recientes: Lead[];
  terminados: Lead[];
};

type Props = {
  meta: Meta;
  notify: (m: string) => void;
  onSearch: () => void;
  /** Open Prospectos on one state ("seguimiento" = due to write again). */
  onList: (filtro: Status | 'seguimiento' | 'enviar') => void;
};

/** The Clientes home: start a new search, see who to write to, current clients and the latest contacted. */
export default function Clientes({ meta, notify, onSearch, onList }: Props) {
  const [data, setData] = useState<Resumen | null>(null);
  const [open, setOpen] = useState<Lead | null>(null);

  const load = useCallback(() => api<Resumen>('/resumen').then(setData).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  const rubro = (l: Lead) => meta.rubros.find((r) => r.id === l.rubro)?.label || l.rubro || '';
  const c = data?.counts || {};
  const waiting = (c.contactado || 0) + (c.respondio || 0) + (c.interesado || 0);

  return (
    <div className="clientes">
      <button className="btn primary block lg" onClick={onSearch}>
        <Search size={19} />Buscar clientes nuevos
      </button>
      {data && data.reachable > 0 && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => onList('enviar')}>
          <Send size={17} />Escribirles a {data.reachable} {data.reachable === 1 ? 'negocio nuevo' : 'negocios nuevos'}
        </button>
      )}

      <section className="steps">
        <h2>Para hacer</h2>
        <div className="list">
          <Count label="Nuevos sin escribir" n={c.nuevo} onClick={() => onList('nuevo')} />
          <Count label="Volver a escribir hoy" n={data?.due} urgent onClick={() => onList('seguimiento')} />
          <Count label="Esperando respuesta" n={waiting} onClick={() => onList('contactado')} />
        </div>
      </section>

      <section className="steps">
        <h2>Clientes actuales</h2>
        {data?.trabajando.length ? (
          <div className="list">
            {data.trabajando.map((l) => (
              <Row key={l.id} lead={l} sub={[rubro(l), l.city].filter(Boolean).join(' · ') || 'Trabajando'} onOpen={setOpen} />
            ))}
          </div>
        ) : (
          <p className="hint">Cuando arranques un trabajo, abrí la ficha del negocio y marcalo como <strong>Cliente actual</strong>. Así no vuelve a aparecer en las búsquedas.</p>
        )}
      </section>

      <section className="steps">
        <div className="steps-head">
          <h2>Últimos contactados</h2>
          {waiting > 0 && <button className="btn ghost sm" onClick={() => onList('contactado')}>Ver todos</button>}
        </div>
        {data?.recientes.length ? (
          <div className="list">
            {data.recientes.map((l) => (
              <Row
                key={l.id}
                lead={l}
                sub={`${STATUS_ONE[l.status || 'contactado']} · le escribiste ${relativeDay(l.contacted_at)}${l.contacted_via ? ` por ${l.contacted_via}` : ''}`}
                onOpen={setOpen}
              />
            ))}
          </div>
        ) : (
          <p className="hint">Todavía no le escribiste a nadie. Los negocios a los que les escribas desde Dyzen aparecen acá.</p>
        )}
      </section>

      {data?.terminados.length ? (
        <section className="steps">
          <div className="steps-head">
            <h2>Trabajos terminados</h2>
            <button className="btn ghost sm" onClick={() => onList('cerrado')}>Ver todos</button>
          </div>
          <div className="list">
            {data.terminados.map((l) => (
              <Row key={l.id} lead={l} sub={[rubro(l), l.city].filter(Boolean).join(' · ')} onOpen={setOpen} />
            ))}
          </div>
        </section>
      ) : null}

      <LeadSheet
        lead={open}
        meta={meta}
        notify={notify}
        onClose={() => setOpen(null)}
        onChange={(l) => { setOpen(l); load(); }}
        onDelete={() => { setOpen(null); load(); }}
      />
    </div>
  );
}

function Count({ label, n, urgent, onClick }: { label: string; n?: number; urgent?: boolean; onClick: () => void }) {
  return (
    <button className="row two" onClick={onClick}>
      <span className="name">{label}</span>
      <span className="count">
        {urgent && n ? <span className="badge">{n}</span> : <span className="n">{n || 0}</span>}
        <ChevronRight size={18} color="var(--text-subtle)" />
      </span>
    </button>
  );
}

function Row({ lead, sub, onOpen }: { lead: Lead; sub: string; onOpen: (l: Lead) => void }) {
  return (
    <button className="row two" onClick={() => onOpen(lead)}>
      <span>
        <span className="name">{lead.name}</span>
        <span className="sub">{sub}</span>
      </span>
      <ChevronRight size={18} color="var(--text-subtle)" />
    </button>
  );
}
