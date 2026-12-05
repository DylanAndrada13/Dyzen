import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bell, Briefcase, ChevronRight, Images, LayoutDashboard, MessageSquareText,
  Search, TerminalSquare, Users, X,
} from 'lucide-react';
import { api, STATUS_ONE, type Lead, type Meta } from '../api';
import { ROUTE_LABEL, type Route } from '../nav';
import { initials } from './shared';
import Logo from './Logo';
import LeadSheet from './LeadSheet';
import PinterestBackground from './PinterestBackground';

type Props = {
  route: Route;
  meta: Meta | null;
  link: 'ok' | 'vincular' | 'sin-pc' | null;
  due: number;
  notify: (m: string) => void;
  onOpen: (r: Route) => void;
  onFollowups: () => void;
  children: ReactNode;
  toast: ReactNode;
};

function NavItem({ active, icon, label, badge, onClick }: {
  active: boolean;
  icon: ReactNode;
  label: string;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button className="side-item" aria-current={active ? 'page' : undefined} onClick={onClick}>
      <span className="side-ico" aria-hidden="true">{icon}</span>
      <span className="side-text">{label}</span>
      {badge ? <span className="side-badge">{badge > 99 ? '99+' : badge}</span> : null}
    </button>
  );
}

/** The desktop chrome: neon sidebar, top bar and the active section. */
export default function Shell({ route, meta, link, due, notify, onOpen, onFollowups, children, toast }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Lead[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchTick, setSearchTick] = useState(0);
  const [openLead, setOpenLead] = useState<Lead | null>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  const name = meta?.settings.mi_nombre?.trim() || 'Dylan';
  const initial = initials(name).slice(0, 1);
  const crumb = route === 'inicio' ? 'Panel' : route === 'fotos' || route === 'codigo' || route === 'conexion' ? 'Herramientas' : 'Clientes';
  const subtitle = route === 'inicio' ? 'Resumen' : ROUTE_LABEL[route];
  const dateLabel = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date()).replace(',', '');

  useEffect(() => {
    setQuery('');
    setResults(null);
  }, [route]);

  // Quick search across name, city and Instagram handle.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || !meta) { setResults(null); setSearching(false); return; }
    let alive = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      api<{ leads: Lead[] }>(`/leads?q=${encodeURIComponent(text)}&limit=6`)
        .then((d) => { if (alive) setResults(d.leads.slice(0, 6)); })
        .catch(() => { if (alive) setResults([]); })
        .finally(() => { if (alive) setSearching(false); });
    }, 220);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [query, meta, searchTick]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (searchBox.current && !searchBox.current.contains(e.target as Node)) setResults(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  const rubro = (lead: Lead) => meta?.rubros.find((r) => r.id === lead.rubro)?.label || lead.rubro || '';

  return (
    <div className="shell">
      <PinterestBackground className="disco-video" />
      <aside className="side">
        <button className="side-brand" onClick={() => onOpen('inicio')} aria-label="Ir al panel">
          <Logo className="side-logo" title="" />
          <span className="side-word">DYZEN</span>
        </button>
        <p className="side-tag">Clientes · fotos · código</p>

        <nav className="side-nav" aria-label="Secciones de Dyzen">
          <p className="side-label">Clientes</p>
          <NavItem active={route === 'inicio'} icon={<LayoutDashboard size={18} strokeWidth={1.8} />} label="Panel" onClick={() => onOpen('inicio')} />
          <NavItem active={route === 'clientes'} icon={<Briefcase size={18} strokeWidth={1.8} />} label="Clientes" onClick={() => onOpen('clientes')} />
          <NavItem active={route === 'prospectos'} icon={<Users size={18} strokeWidth={1.8} />} label="Prospectos" badge={due} onClick={() => onOpen('prospectos')} />
          <NavItem active={route === 'buscar'} icon={<Search size={18} strokeWidth={1.8} />} label="Buscar" onClick={() => onOpen('buscar')} />
          <NavItem active={route === 'mensajes'} icon={<MessageSquareText size={18} strokeWidth={1.8} />} label="Mensajes" onClick={() => onOpen('mensajes')} />

          <p className="side-label second">Herramientas</p>
          <NavItem active={route === 'fotos'} icon={<Images size={18} strokeWidth={1.8} />} label="Fotos" onClick={() => onOpen('fotos')} />
          <NavItem active={route === 'codigo'} icon={<TerminalSquare size={18} strokeWidth={1.8} />} label="Código" onClick={() => onOpen('codigo')} />
        </nav>

        <div className="side-foot">
          <button className="side-status" onClick={() => onOpen('conexion')}>
            <span className={`status-dot${link === 'ok' ? '' : ' is-off'}`} aria-hidden="true" />
            <span className="side-status-text">
              <strong>{link === 'ok' ? 'PC conectada' : link === 'sin-pc' ? 'Sin conexión' : 'Conectando…'}</strong>
              <small>Dyzen en esta compu</small>
            </span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button className="side-user" onClick={() => onOpen('conexion')} title="Conexión y ajustes de la compu">
            <span className="avatar">{initial}</span>
            <span>
              <strong>{name}</strong>
              <small>Panel de trabajo</small>
            </span>
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <header className="shell-bar">
          <div className="crumb">
            <span>{crumb}</span>
            <ChevronRight size={13} aria-hidden="true" />
            <strong>{subtitle}</strong>
          </div>

          <div className="shell-search" ref={searchBox}>
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => {
                if (query.trim().length >= 2 && results === null) {
                  setResults([]);
                  setSearching(true);
                  setSearchTick((n) => n + 1);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { setQuery(''); setResults(null); }
                if (e.key === 'Enter' && results?.length) {
                  e.preventDefault();
                  setOpenLead(results[0]);
                  setQuery('');
                  setResults(null);
                }
              }}
              placeholder="Buscar negocios, ciudad o @usuario"
              aria-label="Buscar en tus prospectos"
              disabled={!meta}
            />
            {query && (
              <button className="search-clear" onClick={() => { setQuery(''); setResults(null); }} aria-label="Borrar búsqueda">
                <X size={14} />
              </button>
            )}
            {results !== null && (
              <div className="search-pop" role="listbox" aria-label="Resultados">
                {results.length ? results.map((lead) => (
                  <button
                    key={lead.id}
                    className="search-row"
                    role="option"
                    aria-selected="false"
                    onClick={() => { setOpenLead(lead); setQuery(''); setResults(null); }}
                  >
                    <span className={`search-avatar st-${lead.status || 'contactado'}`}>{initials(lead.name)}</span>
                    <span className="search-main">
                      <strong>{lead.name}</strong>
                      <small>{[rubro(lead), lead.city].filter(Boolean).join(' · ') || lead.source}</small>
                    </span>
                    <span className={`status-pill st-${lead.status || 'contactado'}`}>{STATUS_ONE[lead.status || 'contactado']}</span>
                  </button>
                )) : (
                  <p className="search-empty">{searching ? 'Buscando…' : 'Nada con ese nombre.'}</p>
                )}
                {results.length > 0 && <p className="search-foot">Enter para abrir la primera · Esc para cerrar</p>}
              </div>
            )}
          </div>

          <div className="bar-actions">
            <button className="bar-btn" onClick={onFollowups} aria-label="Seguimientos de hoy" title="Seguimientos de hoy">
              <Bell size={18} strokeWidth={1.8} />
              {due > 0 && <span className="bar-badge">{due > 99 ? '99+' : due}</span>}
            </button>
            <span className="bar-date">{dateLabel}</span>
            <span className="avatar avatar-bar" title={name}>{initial}</span>
          </div>
        </header>

        <main className={`page shell-page route-${route}`}>{children}</main>
        {toast}

        {openLead && meta && (
          <LeadSheet
            lead={openLead}
            meta={meta}
            notify={notify}
            onClose={() => setOpenLead(null)}
            onChange={setOpenLead}
            onDelete={() => setOpenLead(null)}
          />
        )}
      </div>
    </div>
  );
}
