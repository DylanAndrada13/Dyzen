import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight, CalendarDays, ImagePlus, Loader2, Search, Send, Sparkles,
  TerminalSquare, TrendingUp, Users,
} from 'lucide-react';
import { api, STATUS_LABEL, STATUS_ONE, direct, type Lead, type Meta, type Status } from '../api';
import type { Route } from '../nav';
import { initials, relativeDay } from './shared';
import LeadSheet from './LeadSheet';

type Resumen = {
  counts: Partial<Record<Status, number>>;
  due: number;
  reachable: number;
  trabajando: Lead[];
  recientes: Lead[];
  terminados: Lead[];
};

type LeadsResponse = { leads: Lead[]; counts: Partial<Record<Status, number>>; due: number };
type Photo = { day: string; name: string; kind: 'foto' | 'video'; size: number; at: number; showable: boolean };
type FotosInfo = { local: boolean; dir: string; hoy: number; items: Photo[] };
type CodeSession = {
  id: string; agent: string; title: string; status: 'idle' | 'running' | 'error';
  project: string; updated_at: string;
};
type CodeHome = {
  projects: { id: number; name: string; path: string }[];
  sessions: CodeSession[];
  agents: { id: string; label: string; ok: boolean }[];
};
type Drafts = { pending: number; working: boolean; lastError: string | null };

type Props = {
  meta: Meta;
  notify: (m: string) => void;
  onOpen: (r: Route) => void;
  onList: (f: Status | 'seguimiento') => void;
  onDue: (n: number) => void;
};

const LIVE: Status[] = ['contactado', 'respondio', 'interesado'];
const FUNNEL: { id: Status; label: string; color: string }[] = [
  { id: 'nuevo', label: 'Nuevos', color: '#ff2fc5' },
  { id: 'contactado', label: 'Contactados', color: '#c55cff' },
  { id: 'respondio', label: 'Respondieron', color: '#24def2' },
  { id: 'interesado', label: 'Interesados', color: '#ffc34f' },
  { id: 'trabajando', label: 'Clientes actuales', color: '#82f64c' },
  { id: 'cerrado', label: 'Trabajos terminados', color: '#9585a7' },
];
const AGENT_LABEL: Record<string, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', antigravity: 'Antigravity' };
const COUNTER = new Intl.NumberFormat('es-AR');
const SHORT_DATE = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat('es-AR', { weekday: 'short' });
const LONG_DATE = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function ymd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function share(value: number, total: number) {
  return total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dayLabel(date: Date) {
  return capitalize(WEEKDAY.format(date).replace('.', ''));
}

export default function Dashboard({ meta, notify, onOpen, onList, onDue }: Props) {
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [leadsData, setLeadsData] = useState<LeadsResponse | null>(null);
  const [fotos, setFotos] = useState<FotosInfo | null>(null);
  const [code, setCode] = useState<CodeHome | null>(null);
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Lead | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [r, l, f, c, d] = await Promise.allSettled([
      api<Resumen>('/resumen'),
      api<LeadsResponse>('/leads?vista=agenda'), // only recent activity and follow-ups
      api<FotosInfo>('/fotos'),
      api<CodeHome>('/codigo'),
      api<Drafts>('/borradores'),
    ]);
    if (r.status === 'fulfilled') { setResumen(r.value); setError(''); onDue(r.value.due ?? 0); }
    else setError(r.reason instanceof Error ? r.reason.message : 'No pude leer tus clientes.');
    if (l.status === 'fulfilled') setLeadsData(l.value);
    if (f.status === 'fulfilled') setFotos(f.value);
    if (c.status === 'fulfilled') setCode(c.value);
    if (d.status === 'fulfilled') setDrafts(d.value);
    setLoading(false);
  }, [onDue]);

  useEffect(() => {
    let alive = true;
    const run = () => { if (alive) void load(); };
    run();
    const timer = window.setInterval(run, 40_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [load]);

  const all = leadsData?.leads || [];
  const counts = resumen?.counts || leadsData?.counts || {};
  const total = (['nuevo', 'contactado', 'respondio', 'interesado', 'trabajando', 'cerrado'] as Status[])
    .reduce((sum, status) => sum + (counts[status] || 0), 0);
  const contacted = (counts.contactado || 0) + (counts.respondio || 0) + (counts.interesado || 0);
  const responded = counts.respondio || 0;
  const clients = counts.trabajando || 0;
  const closed = counts.cerrado || 0;
  const reachable = resumen?.reachable || 0;
  const recientes = useMemo(
    () => resumen?.recientes || all.filter((lead) => lead.contacted_at)
      .sort((a, b) => String(b.contacted_at).localeCompare(String(a.contacted_at))).slice(0, 6),
    [resumen, all],
  );

  const today = startOfDay(new Date());
  const todayKey = ymd(today);
  const week = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() + index);
    const key = ymd(date);
    const items = all.filter((lead) => lead.followup_at?.slice(0, 10) === key && lead.status && LIVE.includes(lead.status));
    return { date, key, items };
  }), [all, todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const firstBusy = week.findIndex((day) => day.items.length > 0);
  const activeDay = selectedDay ?? (firstBusy >= 0 ? firstBusy : 0);
  const active = week[activeDay];
  const overdue = all.filter((lead) => lead.followup_at && lead.followup_at.slice(0, 10) < todayKey && lead.status && LIVE.includes(lead.status)).length;

  const photos = (fotos?.items || []).filter((item) => item.kind === 'foto' && item.showable).slice(0, 4);
  const sessions = code?.sessions.slice(0, 2) || [];

  const name = meta.settings.mi_nombre?.trim() || 'Dylan';
  const hour = new Date().getHours();
  const greeting = hour < 6 ? 'Buenas noches' : hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  const dateLabel = LONG_DATE.format(new Date());
  const aiLabel = drafts?.working ? 'Escribiendo…' : drafts?.pending ? `${drafts.pending} en cola` : 'IA al día';

  const kpis = [
    {
      label: 'Sin escribir', value: counts.nuevo || 0, ring: share(counts.nuevo || 0, total),
      sub: `${share(counts.nuevo || 0, total)}% de ${COUNTER.format(total)} prospectos`, color: 'var(--sc-coral)',
    },
    {
      label: 'En conversación', value: contacted, ring: share(contacted, total),
      sub: `${share(contacted, total)}% de ${COUNTER.format(total)} prospectos`, color: 'var(--sc-orange)',
    },
    {
      label: 'Respondieron', value: responded, ring: share(responded, contacted),
      sub: `${share(responded, contacted)}% de ${COUNTER.format(contacted)} contactados`, color: 'var(--sc-gold)',
    },
    {
      label: 'Clientes', value: clients, ring: share(clients + closed, total),
      sub: closed ? `${closed} ${closed === 1 ? 'trabajo terminado' : 'trabajos terminados'}` : `${share(clients, total)}% de tus prospectos`, color: 'var(--sc-rose)',
    },
  ];

  if (error && !resumen && !leadsData && loading === false) {
    return (
      <div className="dash-error">
        <div className="empty">
          <h2>No pude leer tu panel</h2>
          <p>{error}</p>
          <button className="btn" style={{ marginTop: 18 }} onClick={() => { setLoading(true); void load(); }}>Probar de nuevo</button>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard" aria-busy={loading}>
      <header className="dash-head">
        <div className="dash-hello">
          <p className="eyebrow">Panel / resumen</p>
          <h1>{greeting}, <em>{name}</em></h1>
          <p className="dash-sub">Esto es lo que está pasando con tus clientes.</p>
        </div>
        <div className="dash-side">
          <div className="dash-meta">
            <span className="date-pill"><CalendarDays size={14} aria-hidden="true" />{capitalize(dateLabel)}</span>
            <button className="ai-pill" onClick={() => onOpen('mensajes')} title="Mensajes y IA">
              {drafts?.working ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
              {aiLabel}
            </button>
          </div>
          <div className="dash-actions">
            <button className="btn" onClick={() => onOpen('mensajes')}>
              <Sparkles size={16} />Preparar mensajes
            </button>
            <button className="btn primary" onClick={() => onOpen('buscar')}>
              <Search size={16} />Buscar clientes
            </button>
          </div>
        </div>
      </header>

      <section className="kpis" aria-label="Resumen de clientes">
        {kpis.map((kpi, index) => (
          <article
            className="kpi"
            key={kpi.label}
            style={{ '--ring-c': kpi.color, '--delay': `${index * 55}ms` } as CSSProperties}
          >
            <div className="kpi-top">
              <span className="kpi-label">{kpi.label}</span>
              <strong className="kpi-pct">{kpi.ring}%</strong>
            </div>
            <strong className="kpi-value">{COUNTER.format(kpi.value)}</strong>
            <span className="kpi-sub">{kpi.sub}</span>
            <span className="kpi-track" aria-hidden="true"><i style={{ width: `${kpi.ring}%` }} /></span>
          </article>
        ))}
      </section>

      <div className="dash-grid">
        <ActivityChart leads={all} />

        <section className="card pipeline-card">
          <header className="card-head">
            <div>
              <p className="card-eyebrow">Pipeline</p>
              <h2 className="card-title">Tu embudo</h2>
            </div>
            <span className="card-count">{COUNTER.format(total)}</span>
          </header>
          <div className="funnel">
            {FUNNEL.map((step) => {
              const value = counts[step.id] || 0;
              const width = total > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / Math.max(1, ...FUNNEL.map((f) => counts[f.id] || 0))) * 100)) : 0;
              return (
                <button className="funnel-row" key={step.id} onClick={() => onList(step.id)} title={`Abrir ${STATUS_LABEL[step.id].toLowerCase()}`}>
                  <span className="funnel-top">
                    <span className="funnel-name"><i style={{ background: step.color }} />{step.label}</span>
                    <b>{COUNTER.format(value)}</b>
                  </span>
                  <span className="funnel-track"><i style={{ width: `${width}%`, background: step.color }} /></span>
                </button>
              );
            })}
          </div>
          {reachable > 0 && (
            <button className="pipeline-cta" onClick={() => onList('nuevo')}>
              <Send size={14} />
              <span>{reachable} {reachable === 1 ? 'negocio listo' : 'negocios listos'} para escribir</span>
              <ArrowUpRight size={14} />
            </button>
          )}
        </section>

        <section className="card recent-card">
          <header className="card-head">
            <div>
              <p className="card-eyebrow">Actividad</p>
              <h2 className="card-title">Últimos contactos</h2>
            </div>
            <button className="card-link" onClick={() => onList('contactado')}>Ver todos <ArrowUpRight size={14} /></button>
          </header>
          {recientes.length ? (
            <div className="recent-list">
              {recientes.map((lead) => (
                <button className="recent-row" key={lead.id} onClick={() => setOpen(lead)}>
                  <span className={`recent-avatar st-${lead.status || 'contactado'}`}>{initials(lead.name)}</span>
                  <span className="recent-main">
                    <strong>{lead.name}</strong>
                    <small>
                      {[meta.rubros.find((r) => r.id === lead.rubro)?.label || lead.rubro, lead.city].filter(Boolean).join(' · ') || 'Sin ciudad'}
                      {lead.contacted_via ? ` · ${lead.contacted_via}` : ''}
                    </small>
                  </span>
                  <span className="recent-side">
                    <span className={`status-pill st-${lead.status || 'contactado'}`}>{STATUS_ONE[lead.status || 'contactado']}</span>
                    <small>{relativeDay(lead.contacted_at) || 'hoy'}</small>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-mini">
              <Users size={20} />
              <p>Todavía no le escribiste a nadie. Los contactos aparecen acá.</p>
              <button className="card-link" onClick={() => onOpen('buscar')}>Buscar clientes <ArrowUpRight size={13} /></button>
            </div>
          )}
        </section>

        <section className="card agenda-card">
          <header className="card-head">
            <div>
              <p className="card-eyebrow">Seguimiento</p>
              <h2 className="card-title">Agenda</h2>
            </div>
            <span className="card-kicker">7 días</span>
          </header>

          {overdue > 0 && (
            <button className="agenda-alert" onClick={() => onList('seguimiento')}>
              <span className="agenda-alert-dot" />
              {overdue} {overdue === 1 ? 'seguimiento atrasado' : 'seguimientos atrasados'}
              <ArrowUpRight size={13} />
            </button>
          )}

          <div className="agenda-days">
            {week.map((day, index) => (
              <button
                className={`agenda-day${index === 0 ? ' is-today' : ''}${day.items.length ? ' has-items' : ''}`}
                key={day.key}
                aria-pressed={activeDay === index}
                onClick={() => setSelectedDay(index)}
              >
                <small>{index === 0 ? 'Hoy' : dayLabel(day.date)}</small>
                <strong>{day.date.getDate()}</strong>
                <i className={day.items.length ? 'dot on' : 'dot'} />
              </button>
            ))}
          </div>

          <div className="agenda-list">
            <div className="agenda-list-head">
              <strong>{activeDay === 0 ? 'Hoy' : capitalize(LONG_DATE.format(active.date))}</strong>
              <span>{active.items.length ? `${active.items.length} ${active.items.length === 1 ? 'seguimiento' : 'seguimientos'}` : 'Sin seguimientos'}</span>
            </div>
            {active.items.length ? active.items.slice(0, 4).map((lead) => (
              <button className="agenda-row" key={lead.id} onClick={() => setOpen(lead)}>
                <span className="agenda-time" aria-hidden="true">{initials(lead.name)}</span>
                <span className="agenda-main">
                  <strong>{lead.name}</strong>
                  <small>{[meta.rubros.find((r) => r.id === lead.rubro)?.label || lead.rubro, lead.city].filter(Boolean).join(' · ') || 'Prospecto'}</small>
                </span>
                <span className={`status-pill st-${lead.status || 'contactado'}`}>{STATUS_ONE[lead.status || 'contactado']}</span>
              </button>
            )) : (
              <div className="agenda-empty">
                <CalendarDays size={19} />
                <p>Nada agendado para este día. Dyzen te recuerda volver a escribir a los 3 días.</p>
              </div>
            )}
          </div>
        </section>

        <section className="card photos-card">
          <header className="card-head">
            <div>
              <p className="card-eyebrow">Del celular</p>
              <h2 className="card-title">Fotos recientes</h2>
            </div>
            <button className="card-link" onClick={() => onOpen('fotos')}>Abrir <ArrowUpRight size={14} /></button>
          </header>
          {photos.length ? (
            <div className="photo-grid">
              {photos.map((photo) => (
                <button
                  className="photo-tile"
                  key={`${photo.day}/${photo.name}`}
                  title={photo.name}
                  onClick={() => onOpen('fotos')}
                >
                  <img src={direct(`/api/fotos/archivo/${photo.day}/${encodeURIComponent(photo.name)}`)} alt={photo.name} loading="lazy" />
                </button>
              ))}
            </div>
          ) : (
            <button className="photo-empty" onClick={() => onOpen('fotos')}>
              <span className="photo-empty-icon"><ImagePlus size={22} /></span>
              <span>
                <strong>Pasá fotos desde el iPhone</strong>
                <small>Escaneá el QR en Fotos y las últimas aparecen acá.</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          )}
          <p className="card-foot">{fotos?.hoy ? `${fotos.hoy} ${fotos.hoy === 1 ? 'foto nueva hoy' : 'fotos nuevas hoy'}` : 'Sin fotos nuevas hoy'}</p>
        </section>

        <section className="card code-card">
          <header className="card-head">
            <div>
              <p className="card-eyebrow">Herramientas</p>
              <h2 className="card-title">Código</h2>
            </div>
            <button className="card-link" onClick={() => onOpen('codigo')}>Abrir <ArrowUpRight size={14} /></button>
          </header>

          <div className="code-status">
            <span><b>{code?.projects.length || 0}</b> {code?.projects.length === 1 ? 'carpeta' : 'carpetas'}</span>
            <span><b>{code?.agents.filter((a) => a.ok).length || 0}</b> agentes listos</span>
          </div>

          {sessions.length ? (
            <div className="code-sessions">
              {sessions.map((session) => (
                <button
                  className="code-session"
                  key={session.id}
                  onClick={() => { sessionStorage.setItem('dyzen:codigo-open', session.id); onOpen('codigo'); }}
                >
                  <span className="code-session-icon">
                    {session.status === 'running' ? <Loader2 size={15} className="spin" /> : <TerminalSquare size={15} />}
                  </span>
                  <span className="code-session-main">
                    <strong>{session.title}</strong>
                    <small>{session.project} · {AGENT_LABEL[session.agent] || session.agent}</small>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
          ) : (
            <button className="code-empty" onClick={() => onOpen('codigo')}>
              <span className="code-empty-icon"><TerminalSquare size={20} /></span>
              <span>
                <strong>Tu próxima idea empieza acá</strong>
                <small>Pedile algo a Claude, Codex, OpenCode o Antigravity.</small>
              </span>
              <ArrowUpRight size={15} />
            </button>
          )}

          {code?.projects.length ? (
            <div className="project-chips">
              {code.projects.slice(0, 3).map((project) => <span key={project.id} className="project-chip">{project.name}</span>)}
            </div>
          ) : null}
        </section>
      </div>

      {open && (
        <LeadSheet
          lead={open}
          meta={meta}
          notify={notify}
          onClose={() => setOpen(null)}
          onChange={(lead) => { setOpen(lead); void load(); }}
          onDelete={() => { setOpen(null); void load(); }}
        />
      )}
    </div>
  );
}

/* ── Activity chart: contacts or new businesses in the last 14 days ───────── */

function ActivityChart({ leads }: { leads: Lead[] }) {
  const [series, setSeries] = useState<'contactos' | 'nuevos'>('contactos');
  const days = useMemo(() => {
    const today = startOfDay(new Date());
    const out = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(today);
      date.setDate(date.getDate() - (13 - index));
      return { key: ymd(date), label: SHORT_DATE.format(date), contacts: 0, added: 0 };
    });
    const index = new Map(out.map((day, i) => [day.key, i]));
    for (const lead of leads) {
      if (lead.status === 'descartado') continue;
      const contactedKey = lead.contacted_at?.slice(0, 10);
      const createdKey = lead.created_at?.slice(0, 10);
      if (contactedKey && index.has(contactedKey)) out[index.get(contactedKey)!].contacts += 1;
      if (createdKey && index.has(createdKey)) out[index.get(createdKey)!].added += 1;
    }
    return out;
  }, [leads]);

  const contactsTotal = days.reduce((sum, day) => sum + day.contacts, 0);
  const addedTotal = days.reduce((sum, day) => sum + day.added, 0);
  const values = days.map((day) => (series === 'contactos' ? day.contacts : day.added));
  const total = series === 'contactos' ? contactsTotal : addedTotal;
  const activeColor = series === 'contactos' ? 'var(--sc-coral)' : 'var(--sc-orange)';
  const max = Math.max(1, ...values);
  const width = 760;
  const height = 238;
  const left = 38;
  const right = 12;
  const top = 16;
  const bottom = 34;
  const x = (i: number) => left + (i / Math.max(1, days.length - 1)) * (width - left - right);
  const y = (value: number) => top + (1 - value / max) * (height - top - bottom);
  const points = values.map((value, i) => ({ x: x(i), y: y(value), value }));
  const line = points.reduce((path, point, i) => {
    if (i === 0) return `M${point.x},${point.y}`;
    const prev = points[i - 1];
    const mid = (prev.x + point.x) / 2;
    return `${path} C${mid},${prev.y} ${mid},${point.y} ${point.x},${point.y}`;
  }, '');
  const area = `${line} L${points[points.length - 1].x},${height - bottom} L${points[0].x},${height - bottom} Z`;
  const activeDays = values.filter((value) => value > 0).length;

  return (
    <section className="card chart-card">
      <header className="card-head">
        <div>
          <p className="card-eyebrow">Actividad</p>
          <h2 className="card-title">Tus últimos 14 días</h2>
        </div>
        <div className="chart-tabs" role="group" aria-label="Serie del gráfico">
          <button aria-pressed={series === 'contactos'} onClick={() => setSeries('contactos')}>
            <i className="legend-dot coral" />Contactos <b>{COUNTER.format(contactsTotal)}</b>
          </button>
          <button aria-pressed={series === 'nuevos'} onClick={() => setSeries('nuevos')}>
            <i className="legend-dot orange" />Nuevos <b>{COUNTER.format(addedTotal)}</b>
          </button>
        </div>
      </header>

      <div className="chart-summary">
        <strong>{COUNTER.format(total)}</strong>
        <span>{series === 'contactos' ? 'contactos' : 'negocios nuevos'} en dos semanas</span>
        {activeDays > 0 && <em><TrendingUp size={13} />{activeDays} {activeDays === 1 ? 'día con movimiento' : 'días con movimiento'}</em>}
      </div>

      {total === 0 ? (
        <div className="chart-empty">
          <Sparkles size={20} />
          <p>Todavía no hay {series === 'contactos' ? 'contactos' : 'negocios nuevos'} en estas dos semanas.</p>
        </div>
      ) : (
        <div className="chart-wrap" style={{ '--chart-color': activeColor } as CSSProperties}>
          <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${total} ${series} en los últimos 14 días`}>
            <defs>
              <linearGradient id="dash-chart-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={activeColor} stopOpacity="0.34" />
                <stop offset="100%" stopColor={activeColor} stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((fraction) => (
              <line
                key={fraction}
                x1={left}
                x2={width - right}
                y1={y(max * fraction)}
                y2={y(max * fraction)}
                className="chart-grid"
              />
            ))}
            {[0, 0.5, 1].map((fraction) => (
              <text key={fraction} x={left - 8} y={y(max * fraction) + 3} textAnchor="end" className="chart-axis">
                {Math.round(max * fraction)}
              </text>
            ))}
            {days.map((day, i) => ((i % 3 === 0 || i === days.length - 1) ? (
              <text
                key={day.key}
                x={x(i)}
                y={height - 8}
                textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}
                className="chart-axis"
              >
                {day.label}
              </text>
            ) : null))}
            <path d={area} fill="url(#dash-chart-fill)" />
            <path d={line} className="chart-line" />
            {points.map((point, i) => (point.value > 0 ? (
              <g key={days[i].key}>
                <circle cx={point.x} cy={point.y} r={i === points.length - 1 ? 4.5 : 2.8} className="chart-dot" />
                <title>{`${days[i].label}: ${point.value}`}</title>
              </g>
            ) : null))}
          </svg>
        </div>
      )}
    </section>
  );
}
