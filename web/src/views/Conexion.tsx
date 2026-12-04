import { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, ExternalLink, Lock, MonitorOff } from 'lucide-react';
import { api } from '../api';

type Tailscale = { installed: boolean; state?: string; dns?: string | null; url?: string | null; serving?: boolean; funnel?: boolean; loginUrl?: string | null; error?: string };
type Sistema = { local: boolean; despierta: boolean; autoarranque?: boolean; remote?: string | null; lan?: string | null; web?: string | null; tailscale?: Tailscale };

export default function Conexion({ notify }: { notify: (m: string) => void }) {
  const [s, setS] = useState<Sistema | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<Sistema>('/sistema').then((x) => { setS(x); setError(''); }).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  // While Tailscale is being set up on the PC, follow its state.
  useEffect(() => {
    if (!s?.local || s.tailscale?.serving) return;
    const t = window.setInterval(load, 3000);
    return () => window.clearInterval(t);
  }, [s?.local, s?.tailscale?.serving, load]);

  if (error) return <div className="empty"><h2>No llego a la compu</h2><p>{error}</p></div>;
  if (!s) return null;

  return (
    <div className="conexion">
      {s.local ? <EnLaCompu s={s} reload={load} notify={notify} /> : <EnElCelu notify={notify} />}
      <Compu notify={notify} />
    </div>
  );
}

function EnLaCompu({ s, reload, notify }: { s: Sistema; reload: () => void; notify: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [httpsLink, setHttpsLink] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const ts = s.tailscale || { installed: false };
  const url = s.remote || s.lan;

  useEffect(() => {
    if (!url) { setQr(null); return; }
    api<{ qr: string }>(`/fotos/qr?u=${encodeURIComponent(url)}`).then((r) => setQr(r.qr)).catch(() => setQr(null));
  }, [url]);

  async function toggle(path: string, on: boolean) {
    try { await api(path, { body: { on } }); reload(); } catch (e) { notify((e as Error).message); }
  }
  async function publish() {
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; link?: string | null; out?: string }>('/sistema/tailscale/serve', { body: {} });
      if (r.ok) { setHttpsLink(null); notify('Dyzen ya está en Tailscale'); }
      else if (r.link) setHttpsLink(r.link);
      else notify(r.out || 'Tailscale no aceptó el cambio.');
      reload();
    } finally { setBusy(false); }
  }

  return (
    <>
      <section className="pair">
        {qr ? <div className="qr" role="img" aria-label="Código QR para abrir Dyzen en el celular" dangerouslySetInnerHTML={{ __html: qr }} /> : <div className="qr qr-off">Sin red</div>}
        <div className="pair-text">
          <h2>{s.remote ? 'Escaneá y usalo desde cualquier lado' : 'Escaneá con la cámara del iPhone'}</h2>
          <p>{s.web && ts.funnel
            ? `Abre Dyzen en ${s.web.replace('https://', '')}, desde cualquier celu y sin Tailscale. Después agregalo a la pantalla de inicio.`
            : s.remote
            ? 'Con Tailscale prendido en el celu, Dyzen abre aunque estés lejos. Después agregalo a la pantalla de inicio.'
            : 'Por ahora solo funciona en el mismo Wi-Fi. Terminá de configurar Tailscale para usarlo desde afuera.'}</p>
        </div>
      </section>

      <CodigoVincular />

      <section className="steps">
        <h2>Desde cualquier lado</h2>
        {!ts.installed ? (
          <p className="hint">Tailscale no está instalado en esta compu.</p>
        ) : ts.state === 'NeedsLogin' || ts.state === 'NoState' || ts.state === 'Stopped' ? (
          <>
            <p className="hint">Iniciá sesión en Tailscale en la compu con tu cuenta (Google, Microsoft o Apple). Después instalá Tailscale en el iPhone desde la App Store y entrá con la misma cuenta.</p>
            <button className="btn primary block" onClick={() => api('/sistema/tailscale/abrir', { body: {} }).then(() => notify('Seguí los pasos en el navegador')).catch((e) => notify(e.message))}>
              Iniciar sesión en Tailscale
            </button>
          </>
        ) : !ts.serving ? (
          <>
            <p className="hint">Tailscale está conectado{ts.dns ? ` como ${ts.dns.split('.')[0]}` : ''}. Falta publicar Dyzen adentro de tu red privada, con HTTPS.</p>
            {httpsLink && (
              <a className="btn block" href={httpsLink} target="_blank" rel="noreferrer"><ExternalLink size={16} />Activar HTTPS en Tailscale</a>
            )}
            <button className="btn primary block" disabled={busy} onClick={publish}>{httpsLink ? 'Ya lo activé, probar de nuevo' : 'Publicar Dyzen en Tailscale'}</button>
          </>
        ) : (
          <p className="ok-line">Listo: <a href={ts.url || '#'} target="_blank" rel="noreferrer">{ts.url}</a></p>
        )}
      </section>

      {ts.installed && ts.state === 'Running' && <Vercel s={s} reload={reload} notify={notify} />}

      <section className="steps">
        <h2>Esta compu</h2>
        <Toggle on={s.despierta} onChange={(on) => toggle('/sistema/despierta', on)} title="No suspender mientras Dyzen está abierto" note="La pantalla se puede apagar igual. El botón de encendido ahora solo apaga la pantalla." />
        <Toggle on={Boolean(s.autoarranque)} onChange={(on) => toggle('/sistema/autoarranque', on)} title="Abrir Dyzen al prender la compu" note="Arranca solo, sin ventana, cuando entrás a Windows." />
      </section>
    </>
  );
}

function Toggle({ on, onChange, title, note }: { on: boolean; onChange: (on: boolean) => void; title: string; note: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden="true" />
      <span>{title}<small>{note}</small></span>
    </label>
  );
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function b64ToBytes(b64: string) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

function EnElCelu({ notify }: { notify: (m: string) => void }) {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && window.isSecureContext;
  const [state, setState] = useState<'off' | 'on' | 'denied' | 'busy'>(() => (typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'denied' : 'off'));

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((sub) => { if (sub) setState('on'); }).catch(() => {});
  }, [supported]);

  async function enable() {
    setState('busy');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setState(perm === 'denied' ? 'denied' : 'off'); return; }
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const { publicKey } = await api<{ publicKey: string }>('/avisos');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      await api('/avisos/suscribir', { body: { subscription: sub.toJSON() } });
      setState('on');
      notify('Avisos activados');
    } catch (e) {
      setState('off');
      notify(`No se pudieron activar: ${(e as Error).message}`);
    }
  }

  const remote = location.protocol === 'https:';
  return (
    <section className="steps">
      <h2>Avisos en el celu</h2>
      <p className="hint">Te avisa cuando un agente termina o cuando una búsqueda de clientes está lista, aunque hayas salido de Dyzen.</p>
      {!remote ? (
        <p className="hint">Primero abrí Dyzen por Tailscale: en la compu, Conexión → escaneá el código nuevo.</p>
      ) : !standalone() ? (
        <p className="hint">En Safari tocá Compartir → <strong>Agregar a inicio</strong>, abrí Dyzen desde ese ícono y volvé acá.</p>
      ) : !supported ? (
        <p className="hint">Este iPhone no permite avisos web. Hace falta iOS 16.4 o más nuevo.</p>
      ) : state === 'on' ? (
        <div className="row-actions">
          <span className="ok-line"><BellRing size={16} />Activados</span>
          <button className="btn sm" onClick={() => api('/avisos/probar', { body: {} }).catch((e) => notify(e.message))}>Probar</button>
        </div>
      ) : state === 'denied' ? (
        <p className="hint">Los avisos están bloqueados. Activalos en Ajustes → Notificaciones → Dyzen.</p>
      ) : (
        <button className="btn primary block" disabled={state === 'busy'} onClick={enable}><Bell size={17} />Activar avisos</button>
      )}
    </section>
  );
}

function Compu({ notify }: { notify: (m: string) => void }) {
  const act = (path: string, done: string) => api(path, { body: {} }).then(() => notify(done)).catch((e) => notify(e.message));
  return (
    <section className="steps">
      <h2>La compu</h2>
      <p className="hint">Dyzen y los agentes siguen trabajando con la pantalla apagada o bloqueada.</p>
      <div className="two-btns">
        <button className="btn" onClick={() => act('/sistema/pantalla', 'Pantalla apagada')}><MonitorOff size={17} />Apagar pantalla</button>
        <button className="btn" onClick={() => act('/sistema/bloquear', 'Compu bloqueada')}><Lock size={17} />Bloquear</button>
      </div>
    </section>
  );
}

/** The app hosted on Vercel: open the PC to the internet with Funnel, then save Vercel's address. */
function Vercel({ s, reload, notify }: { s: Sistema; reload: () => void; notify: (m: string) => void }) {
  const ts = s.tailscale || { installed: false };
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [web, setWeb] = useState(s.web || '');

  async function funnel() {
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; link?: string | null; out?: string }>('/sistema/tailscale/funnel', { body: {} });
      if (r.ok) { setLink(null); notify('Dyzen ya se puede abrir desde Vercel'); }
      else if (r.link) setLink(r.link);
      else notify(r.out || 'Tailscale no aceptó el cambio.');
      reload();
    } finally { setBusy(false); }
  }

  async function saveWeb() {
    if (web.trim() === (s.web || '')) return;
    try {
      await api('/sistema/web', { method: 'PUT', body: { url: web } });
      notify('Dirección guardada');
      reload();
    } catch (e) { notify((e as Error).message); }
  }

  return (
    <section className="steps">
      <h2>App en Vercel</h2>
      {!ts.funnel ? (
        <>
          <p className="hint">Para que la app de Vercel llegue a esta compu, hay que abrir Dyzen a internet con Tailscale Funnel. Cada pedido igual necesita tu llave de vinculación.</p>
          {link && <a className="btn block" href={link} target="_blank" rel="noreferrer"><ExternalLink size={16} />Permitir Funnel en Tailscale</a>}
          <button className="btn primary block" disabled={busy} onClick={funnel}>{link ? 'Ya lo permití, probar de nuevo' : 'Abrir Dyzen a internet'}</button>
        </>
      ) : (
        <p className="ok-line">Abierto a internet en <a href={ts.url || '#'} target="_blank" rel="noreferrer">{ts.url}</a></p>
      )}
      <label className="field" style={{ marginTop: 12 }}>
        <span>Dirección de Vercel</span>
        <input value={web} onChange={(e) => setWeb(e.target.value)} onBlur={saveWeb} placeholder="dyzen.vercel.app" inputMode="url" autoCapitalize="none" autoCorrect="off" />
      </label>
    </section>
  );
}

/** The 6-digit code the Home Screen app asks for (its storage is apart from Safari's). */
function CodigoVincular() {
  const [c, setC] = useState<{ codigo: string; vence: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const load = useCallback((nuevo = false) => api<{ codigo: string; vence: number }>(`/sistema/codigo${nuevo ? '?nuevo=1' : ''}`).then(setC).catch(() => setC(null)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => { if (c && now > c.vence) load(); }, [c, now, load]);
  if (!c) return null;
  const left = Math.max(0, Math.round((c.vence - now) / 1000));
  return (
    <section className="steps">
      <h2>Código para la app del celu</h2>
      <p className="hint">Después de agregar Dyzen a la pantalla de inicio, abrilo desde el ícono y escribí este código:</p>
      <p className="pair-code" aria-live="polite">{c.codigo.slice(0, 3)} {c.codigo.slice(3)}</p>
      <p className="hint" style={{ marginTop: 0 }}>Sirve una vez y vence en {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. <button className="btn ghost sm" onClick={() => load(true)}>Otro código</button></p>
    </section>
  );
}
