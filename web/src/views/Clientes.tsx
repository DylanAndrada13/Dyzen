import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { api, STATUS_ONE, type Lead, type Meta, type Status } from '../api';
import { relativeDay } from './shared';
import LeadSheet from './LeadSheet';

type LeadsResponse = { leads: Lead[]; total: number; hasMore: boolean; counts: Partial<Record<Status, number>>; due: number };
type Filter = 'conversation' | 'working' | 'all';

type Props = {
  meta: Meta;
  notify: (m: string) => void;
  onSearch: () => void;
  onList: (filtro: Status | 'seguimiento' | 'enviar') => void;
};

const CONVERSATION: Status[] = ['contactado', 'respondio', 'interesado'];
const COUNTER = new Intl.NumberFormat('es-AR');

export default function Clientes({ meta, notify, onSearch }: Props) {
  const [data, setData] = useState<LeadsResponse | null>(null);
  const [open, setOpen] = useState<Lead | null>(null);
  const [filter, setFilter] = useState<Filter>('conversation');

  const [more, setMore] = useState(false);
  // Each filter asks the database for its own rows, 30 at a time.
  const url = useCallback((offset: number) => {
    const status = filter === 'conversation' ? `&status=${CONVERSATION.join(',')}` : filter === 'working' ? '&status=trabajando' : '';
    return `/leads?limit=30&offset=${offset}${status}`;
  }, [filter]);
  const load = useCallback(() => api<LeadsResponse>(url(0)).then(setData).catch(() => {}), [url]);
  async function loadMore() {
    if (!data) return;
    setMore(true);
    try {
      const d = await api<LeadsResponse>(url(data.leads.length));
      setData({ ...d, leads: [...data.leads, ...d.leads.filter((l) => !data.leads.some((x) => x.id === l.id))] });
    } finally { setMore(false); }
  }
  useEffect(() => { load(); }, [load]);

  const counts = data?.counts || {};
  const total = Object.values(counts).reduce((sum, value) => sum + (value || 0), 0);
  const inConversation = CONVERSATION.reduce((sum, status) => sum + (counts[status] || 0), 0);
  const working = counts.trabajando || 0;
  const filtered = data?.leads || [];

  const rubro = (lead: Lead) => meta.rubros.find((item) => item.id === lead.rubro)?.label || lead.rubro || 'Sin rubro';

  return (
    <div className="clientes">
      <header className="clientes-head">
        <div>
          <h1>Clientes</h1>
          <p>{COUNTER.format(inConversation)} en conversación activa y {COUNTER.format(working)} clientes actuales.</p>
        </div>
        <button className="btn primary clientes-search" onClick={onSearch}>
          <Search size={16} />Buscar nuevos clientes
        </button>
      </header>

      <nav className="clientes-filters" aria-label="Filtrar clientes">
        <button aria-pressed={filter === 'conversation'} onClick={() => setFilter('conversation')}>
          En conversación <span>{COUNTER.format(inConversation)}</span>
        </button>
        <button aria-pressed={filter === 'working'} onClick={() => setFilter('working')}>
          Programando <span>{COUNTER.format(working)}</span>
        </button>
        <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          Todos <span>{COUNTER.format(total)}</span>
        </button>
      </nav>

      <section className="clientes-table-wrap" aria-label="Lista de clientes">
        <div className="clientes-table-scroll">
          <table className="clientes-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Estado</th>
                <th>Rubro y zona</th>
                <th>Último contacto</th>
                <th><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((lead) => {
                const status = lead.status || 'nuevo';
                return (
                  <tr key={lead.id || `${lead.name}-${lead.source_id}`}>
                    <td>
                      <strong className="cliente-name">{lead.name}</strong>
                      <small className="cliente-sub">{lead.contacted_via ? `Contacto por ${lead.contacted_via}` : lead.source}</small>
                    </td>
                    <td><span className={`cliente-state st-${status}`}>{STATUS_ONE[status]}</span></td>
                    <td>
                      <span className="cliente-detail">{rubro(lead)}</span>
                      <small className="cliente-sub">{lead.city || 'Zona sin especificar'}</small>
                    </td>
                    <td className="cliente-last">{contactLabel(lead.contacted_at)}</td>
                    <td className="cliente-action">
                      <button onClick={() => setOpen(lead)}>Abrir ficha <ArrowUpRight size={13} /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td className="clientes-empty" colSpan={5}>
                  <strong>{filter === 'working' ? 'Todavía no hay clientes actuales' : filter === 'conversation' ? 'Todavía no hay conversaciones activas' : 'Todavía no hay clientes guardados'}</strong>
                  <span>Buscá nuevos clientes para agregarlos a Dyzen.</span>
                  <button onClick={onSearch}><Search size={14} />Buscar nuevos clientes</button>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {data?.hasMore && (
          <button className="btn block" style={{ marginTop: 12 }} onClick={loadMore} disabled={more}>
            {more ? 'Cargando…' : `Cargar más (${data.total - data.leads.length} restantes)`}
          </button>
        )}
      </section>

      <LeadSheet
        lead={open}
        meta={meta}
        notify={notify}
        onClose={() => setOpen(null)}
        onChange={(lead) => { setOpen(lead); load(); }}
        onDelete={() => { setOpen(null); load(); }}
      />
    </div>
  );
}

function contactLabel(value?: string | null) {
  if (!value) return 'Sin contacto';
  const time = value.match(/(\d{2}:\d{2})/g)?.[0];
  const relative = relativeDay(value);
  return `${relative ? relative[0].toUpperCase() + relative.slice(1) : 'Contactado'}${time ? `, ${time}` : ''}`;
}
