import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, Search, Users, MessageSquareText, Briefcase } from 'lucide-react';
import { api, ApiError, setPc, setLocal, type Meta, type Status } from './api';
import { useMedia } from './useMedia';
import type { Route } from './nav';
import Logo from './views/Logo';
import Vincular from './views/Vincular';
import Inicio from './views/Inicio';
import Shell from './views/Shell';
import Dashboard from './views/Dashboard';
import Clientes from './views/Clientes';
import Buscar from './views/Buscar';
import Prospectos from './views/Prospectos';
import Mensajes from './views/Mensajes';
import Fotos from './views/Fotos';
import Codigo from './views/Codigo';
import Conexion from './views/Conexion';
import PinterestBackground from './views/PinterestBackground';

type ListFilter = Status | 'seguimiento' | 'enviar';

const TITLES: Record<Exclude<Route, 'inicio'>, string> = { clientes: 'Clientes', buscar: 'Buscar clientes nuevos', prospectos: 'Prospectos', mensajes: 'Mensajes', fotos: 'Fotos', codigo: 'Código', conexion: 'Conexión' };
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
  const [listKey, setListKey] = useState(0); // reopens Prospectos on the requested filter
  const [meta, setMeta] = useState<Meta | null>(null);
  const [link, setLink] = useState<'ok' | 'vincular' | 'sin-pc' | null>(null);
  const [due, setDue] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const desktop = useMedia('(min-width: 1024px)');

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const go = useCallback((r: Route) => transition(() => { setRoute(r); window.scrollTo(0, 0); }), []);

  const loadMeta = useCallback(() => api<Meta>('/meta')
    .then((m) => { setPc(m.pc); setLocal(m.local); setMeta(m); setLink('ok'); })
    .catch((e) => { setMeta(null); setLink(e instanceof ApiError && e.status === 401 ? 'vincular' : 'sin-pc'); }), []);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { api<{ due: number }>('/leads?status=contactado&limit=1').then((d) => setDue(d.due)).catch(() => {}); }, []);
  useEffect(() => { if (location.hash.slice(1) !== route) history.replaceState(null, '', `#${route}`); }, [route]);
  useEffect(() => {
    const onHash = () => { const r = routeFromHash(); if (r) { setRoute(r); setOpened((n) => n + 1); } };
    addEventListener('hashchange', onHash);
    const onSw = (e: MessageEvent) => { if (e.data?.type === 'open' && e.data.url) location.href = e.data.url; };
    navigator.serviceWorker?.addEventListener('message', onSw);
    return () => { removeEventListener('hashchange', onHash); navigator.serviceWorker?.removeEventListener('message', onSw); };
  }, []);

  const openList = useCallback((f: ListFilter) => {
    sessionStorage.setItem('dyzen:prospectos-filtro', f);
    setListKey((n) => n + 1);
    go('prospectos');
  }, [go]);

  const openFollowups = useCallback(() => openList('seguimiento'), [openList]);

  if (link === 'vincular') return <Vincular onDone={() => { loadMeta(); notify('Celular vinculado'); }} />;

  const toastEl = <div className={`toast${toast ? ' show' : ''}`} role="status" aria-live="polite">{toast}</div>;

  if (desktop) {
    const noMeta = link === null ? (
      <div className="empty">
        <h2>Conectando con la compu</h2>
        <p>Buscando a Dyzen en esta compu…</p>
      </div>
    ) : (
      <div className="empty">
        <h2>No llego a tu compu</h2>
        <p>Fijate que la compu esté prendida y con Dyzen abierto. Después recargá.</p>
      </div>
    );
    const page = route === 'inicio' ? (
      meta ? <Dashboard meta={meta} notify={notify} onOpen={go} onList={openList} onDue={setDue} /> : noMeta
    ) : route === 'clientes' ? (
      meta ? <Clientes meta={meta} notify={notify} onSearch={() => go('buscar')} onList={openList} /> : noMeta
    ) : route === 'buscar' ? (
      meta ? <Buscar meta={meta} notify={notify} onOpenProspectos={() => go('prospectos')} /> : noMeta
    ) : route === 'prospectos' ? (
      meta ? <Prospectos key={listKey} meta={meta} notify={notify} onDue={setDue} /> : noMeta
    ) : route === 'mensajes' ? (
      meta ? <Mensajes meta={meta} notify={notify} onSettings={loadMeta} /> : noMeta
    ) : route === 'fotos' ? (
      <Fotos notify={notify} />
    ) : route === 'codigo' ? (
      <Codigo key={opened} notify={notify} />
    ) : (
      <Conexion notify={notify} />
    );

    return (
      <Shell
        route={route}
        meta={meta}
        link={link}
        due={due}
        notify={notify}
        onOpen={go}
        onFollowups={openFollowups}
        toast={toastEl}
      >
        {page}
      </Shell>
    );
  }

  if (route === 'inicio') return <Inicio onOpen={go} />;
  const soloView = route === 'fotos' ? <Fotos notify={notify} /> : route === 'codigo' ? <Codigo key={opened} notify={notify} /> : route === 'conexion' ? <Conexion notify={notify} /> : null;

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
        <PinterestBackground className="app-background-video" />
        {header}
        <main className="page">{soloView}</main>
        {toastEl}
      </div>
    );
  }

  return (
    <div className="app">
      <PinterestBackground className="app-background-video" />
      {header}

      <main className="page">
        {!meta ? (
          <div className="empty"><h2>No llego a tu compu</h2><p>Fijate que la compu esté prendida y con Dyzen abierto. Después recargá.</p></div>
        ) : route === 'clientes' ? (
          <Clientes
            meta={meta}
            notify={notify}
            onSearch={() => go('buscar')}
            onList={openList}
          />
        ) : route === 'buscar' ? (
          <Buscar meta={meta} notify={notify} onOpenProspectos={() => go('prospectos')} />
        ) : route === 'prospectos' ? (
          <Prospectos key={listKey} meta={meta} notify={notify} onDue={setDue} />
        ) : (
          <Mensajes meta={meta} notify={notify} onSettings={loadMeta} />
        )}
      </main>

      <nav className="tabs" aria-label="Clientes">
        <button className="tab" aria-current={route === 'clientes' ? 'page' : undefined} onClick={() => go('clientes')}>
          <Briefcase size={21} strokeWidth={1.9} />Clientes
        </button>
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
