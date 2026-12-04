import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, Search, Users, MessageSquareText } from 'lucide-react';
import { api, setPc, setLocal, type Meta } from './api';
import Inicio from './views/Inicio';
import Logo from './views/Logo';
import Buscar from './views/Buscar';
import Prospectos from './views/Prospectos';
import Mensajes from './views/Mensajes';
import Fotos from './views/Fotos';
import Codigo from './views/Codigo';
import Conexion from './views/Conexion';

type Tab = 'buscar' | 'prospectos' | 'mensajes';
type Route = 'inicio' | 'fotos' | 'codigo' | 'conexion' | Tab;

const TITLES: Record<Exclude<Route, 'inicio'>, string> = { buscar: 'Buscar', prospectos: 'Prospectos', mensajes: 'Mensajes', fotos: 'Fotos', codigo: 'Código', conexion: 'Conexión' };
const isRoute = (v: string): v is Route => v === 'inicio' || v in TITLES;

/** "#codigo/<id>" (from a notification) opens that conversation. */
function routeFromHash(): Route | null {
  const h = decodeURIComponent(location.hash.slice(1));
  const m = h.match(/^codigo\/([\w-]{8,})$/);
  if (m) { sessionStorage.setItem('dyzen:codigo-open', m[1]); return 'codigo'; }
  return isRoute(h) ? h : null;
}

/** Swap views with the View Transitions API when the browser has it (Safari 18+, Chrome). */
function transition(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    doc.startViewTransition(() => flushSync(update));
  } else {
    update();
  }
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => routeFromHash() || 'inicio');
  const [opened, setOpened] = useState(0); // remounts Código when a notification opens another conversation
  const [meta, setMeta] = useState<Meta | null>(null);
  const [due, setDue] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const go = useCallback((r: Route) => transition(() => { setRoute(r); window.scrollTo(0, 0); }), []);

  const loadMeta = useCallback(() => api<Meta>('/meta').then((m) => { setPc(m.pc); setLocal(m.local); setMeta(m); }).catch(() => setMeta(null)), []);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { api<{ due: number }>('/leads?status=contactado').then((d) => setDue(d.due)).catch(() => {}); }, []);
  useEffect(() => { if (location.hash.slice(1) !== route) history.replaceState(null, '', `#${route}`); }, [route]);
  useEffect(() => {
    const onHash = () => { const r = routeFromHash(); if (r) { setRoute(r); setOpened((n) => n + 1); } };
    addEventListener('hashchange', onHash);
    const onSw = (e: MessageEvent) => { if (e.data?.type === 'open' && e.data.url) location.href = e.data.url; };
    navigator.serviceWorker?.addEventListener('message', onSw);
    return () => { removeEventListener('hashchange', onHash); navigator.serviceWorker?.removeEventListener('message', onSw); };
  }, []);

  if (route === 'inicio') return <Inicio onOpen={(s) => go(s === 'clientes' ? 'buscar' : s)} />;
  const soloView = route === 'fotos' ? <Fotos notify={notify} /> : route === 'codigo' ? <Codigo key={opened} notify={notify} /> : route === 'conexion' ? <Conexion notify={notify} /> : null;

  const toastEl = <div className={`toast${toast ? ' show' : ''}`} role="status" aria-live="polite">{toast}</div>;
  const header = (
    <header className="top">
      <button className="back" onClick={() => go('inicio')} aria-label="Volver al inicio">
        <ChevronLeft size={22} strokeWidth={2} />
        <Logo className="top-logo" title="" />
      </button>
      <h1>{TITLES[route]}</h1>
    </header>
  );

  // Fotos and Código are their own sections: no Clientes tab bar, no /meta needed.
  if (soloView) {
    return (
      <div className={`app solo ${route}`}>
        {header}
        <main className="page">{soloView}</main>
        {toastEl}
      </div>
    );
  }

  return (
    <div className="app">
      {header}

      <main className="page">
        {!meta ? (
          <div className="empty"><h2>Sin conexión con Dyzen</h2><p>Abrí Dyzen en la compu con npm run dev y recargá.</p></div>
        ) : route === 'buscar' ? (
          <Buscar meta={meta} notify={notify} onOpenProspectos={() => go('prospectos')} />
        ) : route === 'prospectos' ? (
          <Prospectos meta={meta} notify={notify} onDue={setDue} />
        ) : (
          <Mensajes meta={meta} notify={notify} onSettings={loadMeta} />
        )}
      </main>

      <nav className="tabs" aria-label="Clientes">
        <button className="tab" aria-current={route === 'buscar' ? 'page' : undefined} onClick={() => go('buscar')}>
          <Search size={21} strokeWidth={1.9} />Buscar
        </button>
        <button className="tab" aria-current={route === 'prospectos' ? 'page' : undefined} onClick={() => go('prospectos')}>
          <Users size={21} strokeWidth={1.9} />Prospectos
          {due > 0 && <span className="badge" aria-label={`${due} para volver a escribir`}>{due}</span>}
        </button>
        <button className="tab" aria-current={route === 'mensajes' ? 'page' : undefined} onClick={() => go('mensajes')}>
          <MessageSquareText size={21} strokeWidth={1.9} />Mensajes
        </button>
      </nav>

      {toastEl}
    </div>
  );
}
