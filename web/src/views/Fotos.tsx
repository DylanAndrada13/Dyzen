import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, FolderOpen, ImagePlus, Play, RotateCw, X } from 'lucide-react';
import { api, direct, pairKey } from '../api';

type Item = { day: string; name: string; kind: 'foto' | 'video'; size: number; at: number; showable: boolean };
type Info = { local: boolean; dir: string; hoy: number; items: Item[]; phoneUrl?: string | null; qr?: string | null; remote?: boolean };

type Up = { total: number; done: number; skipped: number; failed: File[]; bytes: number; sent: number; running: boolean; error?: string };

const PARALLEL = 3;

function mb(n: number) {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
}

/** One file, streamed with progress. Resolves 'ok' | 'skipped', rejects with a message. */
function send(file: File, onBytes: (n: number) => void, signal: AbortSignal) {
  return new Promise<'ok' | 'skipped'>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const q = new URLSearchParams({ name: file.name, mtime: String(file.lastModified || '') });
    xhr.open('PUT', direct(`/api/fotos/subir?${q}`));
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    const key = pairKey();
    if (key) xhr.setRequestHeader('x-dyzen-key', key);
    let last = 0;
    xhr.upload.onprogress = (e) => { onBytes(e.loaded - last); last = e.loaded; };
    xhr.onload = () => {
      onBytes(file.size - last);
      let data: { skipped?: boolean; error?: string } = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data.skipped ? 'skipped' : 'ok');
      else reject(new Error(data.error || `Error ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Se cortó la conexión con la compu.'));
    xhr.onabort = () => reject(new Error('abort'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export default function Fotos({ notify }: { notify: (m: string) => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState('');
  const [up, setUp] = useState<Up | null>(null);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api<Info>('/fotos').then((i) => { setInfo(i); setLoadError(''); }).catch((e) => setLoadError((e as Error).message)), []);

  // The PC watches photos arrive; the phone refreshes after each batch.
  useEffect(() => {
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible' && info?.local) load(); }, 2000);
    return () => window.clearInterval(t);
  }, [load, info?.local]);

  async function upload(files: File[]) {
    if (!files.length) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    const bytes = files.reduce((n, f) => n + f.size, 0);
    let state: Up = { total: files.length, done: 0, skipped: 0, failed: [], bytes, sent: 0, running: true };
    const push = (patch: Partial<Up>) => { state = { ...state, ...patch }; setUp(state); };
    push({});

    // Keep the iPhone screen on: Safari pauses uploads when it locks.
    let lock: { release: () => Promise<void> } | null = null;
    try { lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch {}

    const queue = [...files];
    let lastError = '';
    const worker = async () => {
      while (queue.length && !ctrl.signal.aborted) {
        const f = queue.shift()!;
        try {
          const r = await send(f, (n) => push({ sent: state.sent + n }), ctrl.signal);
          push({ done: state.done + 1, skipped: state.skipped + (r === 'skipped' ? 1 : 0) });
        } catch (e) {
          if ((e as Error).message === 'abort') return;
          lastError = (e as Error).message;
          push({ failed: [...state.failed, f] });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
    lock?.release().catch(() => {});
    push({ running: false, error: lastError || undefined });
    if (input.current) input.current.value = '';
    load();
  }

  if (loadError) return <div className="empty"><h2>No llego a la compu</h2><p>{loadError}</p><button className="btn" style={{ marginTop: 18 }} onClick={load}>Probar de nuevo</button></div>;
  if (!info) return null;

  const running = up?.running;
  const pct = up ? (up.bytes ? up.sent / up.bytes : up.done / up.total) : 0;
  const nuevas = up ? up.done - up.skipped : 0;

  return (
    <div className="fotos">
      {info.local ? (
        <Vincular info={info} notify={notify} onChange={load} />
      ) : (
        <>
          <label className={`pick${running ? ' is-busy' : ''}`}>
            <input ref={input} type="file" accept="image/*,video/*" multiple disabled={running}
              onChange={(e) => upload(Array.from(e.target.files || []))} />
            <ImagePlus size={30} strokeWidth={1.6} aria-hidden="true" />
            <strong>{running ? 'Pasando…' : up && !up.running ? 'Elegir más fotos' : 'Elegir fotos'}</strong>
            <span>Van directo a la compu, en la carpeta de hoy.</span>
          </label>

          {up && (
            <section className="run" aria-live="polite">
              <div className="run-top">
                <div>
                  <div className="run-count">
                    {running ? <><strong>{up.done}</strong> de {up.total}</> : up.failed.length ? <><strong>{up.done}</strong> de {up.total} pasaron</> : <><strong>{nuevas}</strong> {nuevas === 1 ? 'nueva en la compu' : 'nuevas en la compu'}</>}
                  </div>
                  <div className="run-msg">
                    {running ? `${mb(up.sent)} de ${mb(up.bytes)}` : up.skipped ? `${up.skipped} ya estaban, no se duplicaron` : 'Listo'}
                  </div>
                </div>
                {running && <button className="btn sm" onClick={() => abort.current?.abort()}><X size={16} />Frenar</button>}
                {!running && up.failed.length > 0 && <button className="btn sm" onClick={() => upload(up.failed)}><RotateCw size={15} />Reintentar {up.failed.length}</button>}
              </div>
              <div className="bar" aria-hidden="true"><span style={{ transform: `scaleX(${running ? Math.max(pct, 0.03) : 1})` }} /></div>
              {!running && up.error && <p className="hint error">{up.error}</p>}
            </section>
          )}
        </>
      )}

      <Recibidas items={info.items} hoy={info.hoy} />
    </div>
  );
}

function Vincular({ info, notify, onChange }: { info: Info; notify: (m: string) => void; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState(info.dir);
  const [error, setError] = useState('');
  useEffect(() => { if (!open) setDir(info.dir); }, [info.dir, open]);

  async function saveDir() {
    setError('');
    try { await api('/fotos/carpeta', { method: 'PUT', body: { dir } }); notify('Carpeta guardada'); onChange(); }
    catch (e) { setError((e as Error).message); }
  }
  async function reset() {
    await api('/fotos/nuevo-codigo', { body: {} });
    notify('Código nuevo. Volvé a escanearlo en el celu.');
    onChange();
  }

  return (
    <>
      <section className="pair">
        {info.qr ? (
          <div className="qr" role="img" aria-label="Código QR para abrir Dyzen en el celular" dangerouslySetInnerHTML={{ __html: info.qr }} />
        ) : (
          <div className="qr qr-off">Sin red</div>
        )}
        <div className="pair-text">
          <h2>Escaneá con la cámara del iPhone</h2>
          <p>{info.remote ? 'Se abre Dyzen en el celu y elegís las fotos. Funciona desde cualquier lado con Tailscale prendido en el celu.' : 'Se abre Dyzen en el celu y elegís las fotos. El celu tiene que estar en el mismo Wi-Fi que la compu.'}</p>
          <button className="btn" onClick={() => api('/fotos/abrir', { body: {} }).catch((e) => notify((e as Error).message))}>
            <FolderOpen size={17} />Abrir carpeta
          </button>
        </div>
      </section>

      <div className="more">
        <button className="more-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>Carpeta <span className="muted">{info.dir}</span></span>
          <ChevronDown size={18} className="chev" aria-hidden="true" />
        </button>
        <div className="collapse" data-open={open}>
          <div>
            <div className="add">
              <input value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Carpeta donde se guardan las fotos" spellCheck={false} />
              <button className="btn" disabled={!dir.trim() || dir === info.dir} onClick={saveDir}>Guardar</button>
            </div>
            {error && <p className="hint error" role="alert">{error}</p>}
            <p className="hint">Cada día va en su propia carpeta. Si un celu que ya no usás quedó vinculado, <button className="link" onClick={reset}>generá un código nuevo</button>.</p>
          </div>
        </div>
      </div>
    </>
  );
}

function Recibidas({ items, hoy }: { items: Item[]; hoy: number }) {
  if (!items.length) return null;
  return (
    <section className="recibidas">
      <h2>{hoy ? `Hoy llegaron ${hoy}` : 'Últimas que llegaron'}</h2>
      <ul className="grid">
        {items.slice(0, 24).map((it) => {
          const src = direct(`/api/fotos/archivo/${it.day}/${encodeURIComponent(it.name)}`, true);
          return (
            <li key={`${it.day}/${it.name}`}>
              <a href={src} target="_blank" rel="noreferrer" title={it.name}>
                {it.showable ? <img src={src} alt={it.name} loading="lazy" decoding="async" /> : (
                  <span className="tile">{it.kind === 'video' ? <Play size={20} fill="currentColor" /> : null}<small>{it.name.split('.').pop()}</small></span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
