import { useEffect, useState } from 'react';
import { Plus, Star, Sparkles } from 'lucide-react';
import { api, renderTemplate, type Meta, type Template } from '../api';

const SAMPLE = { source: 'demo', source_id: 'demo', name: 'Tapicería López', rubro: 'tapiceria', city: 'Rosario' };

export default function Mensajes({ meta, notify, onSettings }: { meta: Meta; notify: (m: string) => void; onSettings: () => void }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [editing, setEditing] = useState<Template | null>(null);
  const [miNombre, setMiNombre] = useState(meta.settings.mi_nombre || '');

  const [ia, setIa] = useState(meta.settings.ia_mensajes || 'auto');
  const [oferta, setOferta] = useState(meta.settings.ia_oferta || 'sistema');
  type Local = { names?: string[]; general?: string[]; chosen?: string | null; error?: string } | null;
  const [drafts, setDrafts] = useState<{ pending: number; working: boolean; lastError: string | null; local?: Local } | null>(null);
  const local = drafts?.local;

  const load = () => api<{ templates: Template[] }>('/templates').then((d) => setTemplates(d.templates));
  useEffect(() => { load(); }, []);

  // While the AI is writing in the background, show how many are left.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => api<{ pending: number; working: boolean; lastError: string | null; local?: Local }>('/borradores').then((d) => {
      if (!alive) return;
      setDrafts(d);
      if (d.working || d.pending) timer = setTimeout(tick, 4000);
    }).catch(() => {});
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [drafts?.working === false && drafts?.pending === 0 ? 'idle' : 'busy']);

  async function chooseIa(value: string) {
    setIa(value);
    await api('/settings', { method: 'PUT', body: { ia_mensajes: value } });
    onSettings();
  }

  async function chooseOferta(value: string) {
    setOferta(value);
    await api('/settings', { method: 'PUT', body: { ia_oferta: value } });
    notify(value === 'web' ? 'Los mensajes nuevos ofrecen una página web' : value === 'sistema' ? 'Los mensajes nuevos ofrecen un sistema' : 'La IA elige qué ofrecer a cada negocio');
    onSettings();
  }

  async function draftAll() {
    const r = await api<{ queued: number; pending: number; working: boolean; lastError: string | null }>('/borradores', { body: {} });
    notify(r.queued ? `Escribiendo ${r.queued} ${r.queued === 1 ? 'mensaje' : 'mensajes'}. Podés seguir usando Dyzen.` : 'Todos los negocios nuevos ya tienen su mensaje.');
    setDrafts(r);
  }

  async function saveName() {
    if (miNombre === (meta.settings.mi_nombre || '')) return;
    await api('/settings', { method: 'PUT', body: { mi_nombre: miNombre.trim() } });
    notify('Firma guardada');
    onSettings();
  }

  async function save() {
    if (!editing) return;
    if (editing.id) await api(`/templates/${editing.id}`, { method: 'PUT', body: editing });
    else await api('/templates', { body: editing });
    notify('Mensaje guardado');
    setEditing(null);
    load();
  }

  async function makeDefault(id: number) {
    await api(`/templates/${id}/default`, { body: {} });
    load();
  }

  async function remove(id: number) {
    await api(`/templates/${id}`, { method: 'DELETE' });
    setEditing(null);
    load();
  }

  const settings = { ...meta.settings, mi_nombre: miNombre };

  return (
    <>
      <label className="field">
        <span>Tu nombre para firmar</span>
        <input value={miNombre} onChange={(e) => setMiNombre(e.target.value)} onBlur={saveName} placeholder="Cómo querés que te conozcan" autoComplete="given-name" />
      </label>

      <div className="field">
        <span>Qué les ofrecés</span>
        <div className="chips">
          {[['sistema', 'Sistema de turnos o pedidos'], ['web', 'Página web'], ['auto', 'Que elija la IA']].map(([v, label]) => (
            <button key={v} className="chip" aria-pressed={oferta === v} onClick={() => chooseOferta(v)}>{label}</button>
          ))}
        </div>
      </div>
      <p className="hint" style={{ marginTop: -6, marginBottom: 14 }}>
        {oferta === 'web' ? 'Una página que presente al negocio, muestre sus servicios y les traiga clientes nuevos.'
          : oferta === 'sistema' ? 'Turnos online, catálogo o pedidos, para que tengan menos consultas por WhatsApp y menos cosas a mano.'
          : 'Sistema a los que trabajan con turnos o pedidos, página web a los que necesitan que los conozcan.'}
        {' '}En la ficha de cada negocio podés cambiarlo para ese mensaje.
      </p>

      <div className="field">
        <span>Quién escribe los mensajes</span>
        <div className="chips">
          {[['local', 'Gratis, en tu compu'], ['auto', 'ChatGPT, y si no Claude'], ['chatgpt', 'ChatGPT'], ['claude', 'Claude']].map(([v, label]) => (
            <button key={v} className="chip" aria-pressed={ia === v} onClick={() => chooseIa(v)}>{label}</button>
          ))}
        </div>
      </div>
      {ia === 'local' && local && (
        <p className="hint" style={local.chosen ? undefined : { color: 'var(--warning)' }}>
          {local.error ? `${local.error} Mientras tanto, elegí ChatGPT o Claude.`
            : local.chosen ? `Escribe ${local.chosen} en tu compu, sin gastar tokens. Tarda unos segundos por mensaje.`
            : 'Falta descargar un modelo para escribir. Mientras tanto, elegí ChatGPT o Claude.'}
        </p>
      )}
      <p className="hint">
        Cada negocio que encontrás recibe un mensaje escrito para él, con el servicio que más le conviene. Lo ves en su ficha antes de mandarlo y lo podés cambiar.
      </p>
      <button className="btn block" onClick={draftAll} disabled={Boolean(drafts?.working || drafts?.pending)} style={{ marginBottom: 8 }}>
        <Sparkles size={18} />
        {drafts?.working || drafts?.pending ? 'Escribiendo mensajes…' : 'Preparar mensajes para todos los nuevos'}
      </button>
      {drafts?.lastError && !drafts.working && <p className="hint" style={{ color: 'var(--warning)' }}>{drafts.lastError}</p>}

      <div className="section-title"><span>Mensajes fijos</span></div>
      <div className="note">
        Podés usar <strong>{'{nombre}'}</strong>, <strong>{'{rubro}'}</strong>, <strong>{'{ciudad}'}</strong> y <strong>{'{mi_nombre}'}</strong>.
        Dyzen los reemplaza por los datos de cada negocio.
      </div>

      {editing ? (
        <>
          <label className="field">
            <span>Nombre del mensaje</span>
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
          </label>
          <label className="field">
            <span>Texto</span>
            <textarea value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
          </label>
          <div className="section-title"><span>Así le llega a {SAMPLE.name}</span></div>
          <div className="note" style={{ whiteSpace: 'pre-wrap' }}>{renderTemplate(editing.body, SAMPLE, 'Tapicería y sillones', settings)}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button className="btn" onClick={() => setEditing(null)}>Cancelar</button>
            <button className="btn primary" onClick={save} disabled={!editing.name.trim() || !editing.body.trim()}>Guardar</button>
          </div>
          {editing.id > 0 && !editing.is_default && (
            <button className="btn ghost block" style={{ marginTop: 10, color: 'var(--danger)' }} onClick={() => remove(editing.id)}>Borrar este mensaje</button>
          )}
        </>
      ) : (
        <>
          <div className="list">
            {templates.map((t) => (
              <div key={t.id} className="row two" role="button" tabIndex={0} onClick={() => setEditing(t)} onKeyDown={(e) => e.key === 'Enter' && setEditing(t)}>
                
                <span>
                  <div className="name">{t.name}</div>
                  <div className="sub" style={{ WebkitLineClamp: 3, display: '-webkit-box', WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t.body}</div>
                </span>
                <button
                  className="btn ghost sm" aria-label={t.is_default ? 'Mensaje principal' : 'Usar como principal'} aria-pressed={Boolean(t.is_default)}
                  onClick={(e) => { e.stopPropagation(); makeDefault(t.id); }}
                >
                  <Star size={18} fill={t.is_default ? 'var(--ember)' : 'none'} color={t.is_default ? 'var(--ember)' : 'currentColor'} />
                </button>
              </div>
            ))}
          </div>
          <button className="btn block" style={{ marginTop: 12 }} onClick={() => setEditing({ id: 0, name: '', body: '', is_default: 0 })}>
            <Plus size={18} />Nuevo mensaje
          </button>
        </>
      )}
    </>
  );
}
