import { useEffect, useRef, useState } from 'react';
import { AtSign, Check, ExternalLink, MessageCircle, Pencil, RefreshCw, SkipForward, X } from 'lucide-react';
import { api, ApiError, AI_NAME, type Lead, type Meta } from '../api';
import { copyText } from './shared';

type Props = { meta: Meta; notify: (m: string) => void; onClose: () => void };
type Channel = 'WhatsApp' | 'Instagram';

const channelOf = (l: Lead): Channel => (l.whatsapp ? 'WhatsApp' : 'Instagram');

/**
 * Write to the new businesses one by one: WhatsApp for those that have it,
 * Instagram for the rest. Each message is ready before it shows; nothing is sent
 * until the user taps the button and sends it in WhatsApp or Instagram.
 */
export default function Enviar({ meta, notify, onClose }: Props) {
  const [queue, setQueue] = useState<Lead[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const inflight = useRef(new Map<number, Promise<Lead>>());

  useEffect(() => {
    api<{ leads: Lead[] }>('/leads?status=nuevo').then(({ leads }) => {
      const reachable = leads.filter((l) => l.whatsapp || l.instagram);
      reachable.sort((a, b) => Number(Boolean(b.whatsapp)) - Number(Boolean(a.whatsapp)));
      setQueue(reachable);
    });
  }, []);

  /** The lead with its draft, asking the AI once if it has none. */
  function withDraft(l: Lead, again = false): Promise<Lead> {
    if (!again && l.draft) return Promise.resolve(l);
    const id = l.id!;
    if (!again && inflight.current.has(id)) return inflight.current.get(id)!;
    const p = api<{ lead: Lead }>(`/borradores/${id}`, { body: {} }).then((d) => d.lead).finally(() => inflight.current.delete(id));
    inflight.current.set(id, p);
    return p;
  }

  const lead = queue?.[idx];

  // Show the current message; meanwhile have the next one written.
  useEffect(() => {
    if (!lead) return;
    let alive = true;
    setEditing(false);
    setError(null);
    setText(lead.draft || '');
    if (!lead.draft) {
      setWriting(true);
      withDraft(lead)
        .then((l) => { if (!alive) return; setText(l.draft || ''); replace(l); })
        .catch((e) => alive && setError(e instanceof ApiError ? e.message : 'No se pudo escribir el mensaje.'))
        .finally(() => alive && setWriting(false));
    } else {
      setWriting(false);
    }
    const next = queue?.[idx + 1];
    if (next && !next.draft) withDraft(next).then(replace).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id]);

  function replace(l: Lead) {
    setQueue((q) => q && q.map((x) => (x.id === l.id ? l : x)));
  }

  async function rewrite() {
    if (!lead) return;
    setWriting(true);
    setError(null);
    try {
      const l = await withDraft(lead, true);
      setText(l.draft || '');
      replace(l);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo escribir el mensaje.');
    } finally {
      setWriting(false);
    }
  }

  async function saveEdit() {
    setEditing(false);
    if (!lead || text.trim() === (lead.draft || '').trim()) return;
    const { lead: l } = await api<{ lead: Lead }>(`/borradores/${lead.id}`, { method: 'PUT', body: { draft: text } });
    replace(l);
  }

  async function sentIt(via: Channel) {
    if (!lead) return;
    if (editing) await saveEdit();
    await api(`/leads/${lead.id}/contacted`, { body: { via } });
    setSent((n) => n + 1);
    // Leave a moment for the app switch before the next card shows.
    setTimeout(() => setIdx((i) => i + 1), 400);
  }

  if (!queue) return <div className="send-flow"><p className="hint">Buscando a quién escribirle…</p></div>;

  if (!lead) {
    return (
      <div className="send-flow">
        <div className="empty">
          <h2>{sent ? `Listo, le escribiste a ${sent}` : 'No hay nadie para escribir'}</h2>
          <p>{sent ? 'Los vas a encontrar en Contactados. Dyzen te avisa en 3 días para volver a escribirles.' : 'Los nuevos que tengan WhatsApp o Instagram van a aparecer acá.'}</p>
        </div>
        <button className="btn block" onClick={onClose}>Volver a prospectos</button>
      </div>
    );
  }

  const channel = channelOf(lead);
  const message = text.trim();
  const rubro = meta.rubros.find((r) => r.id === lead.rubro)?.label || lead.rubro;
  const waCount = queue.filter((l) => l.whatsapp).length;
  const by = lead.draft_by === 'editado' ? 'Editado por vos' : lead.draft_by ? `Escrito por ${AI_NAME[lead.draft_by] || lead.draft_by}` : '';

  return (
    <div className="send-flow">
      <div className="send-head">
        <span>{idx + 1} de {queue.length}<small> · {waCount} por WhatsApp, {queue.length - waCount} por Instagram</small></span>
        <button className="btn ghost sm" onClick={onClose} aria-label="Terminar"><X size={20} /></button>
      </div>
      <div className="bar" aria-hidden="true"><span style={{ transform: `scaleX(${idx / queue.length})` }} /></div>

      <div className="send-card">
        <h2>{lead.name}</h2>
        <p className="send-sub">
          {[rubro, lead.city].filter(Boolean).join(' · ')}
          {lead.instagram && <> · @{lead.instagram}</>}
        </p>
        {lead.draft_service && !writing && <p className="draft-service">Ofrecele: <strong>{lead.draft_service}</strong></p>}

        {writing ? (
          <div className="preview draft-writing">Escribiendo un mensaje para {lead.name}…</div>
        ) : editing ? (
          <textarea className="draft-edit" value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-label="Mensaje" />
        ) : (
          <div className="preview">{message || error || 'Sin mensaje todavía.'}</div>
        )}

        <div className="draft-bar">
          <span>{!writing && !editing && message ? by : ''}</span>
          {editing ? (
            <button className="btn sm" onClick={saveEdit}><Check size={16} />Listo</button>
          ) : (
            <>
              {message && !writing && <button className="btn ghost sm" onClick={() => setEditing(true)}><Pencil size={16} />Editar</button>}
              <button className="btn ghost sm" onClick={rewrite} disabled={writing}><RefreshCw size={16} className={writing ? 'spin' : undefined} />Escribir otro</button>
            </>
          )}
        </div>
      </div>

      <div className="actions">
        {channel === 'WhatsApp' ? (
          <a className={`btn primary${!message || writing ? ' disabled' : ''}`} aria-disabled={!message || writing}
            href={`https://wa.me/${lead.whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
            onClick={(e) => { if (!message || writing) { e.preventDefault(); return; } sentIt('WhatsApp'); }}>
            <MessageCircle size={18} />Abrir WhatsApp con el mensaje
          </a>
        ) : (
          <a className={`btn primary${!message || writing ? ' disabled' : ''}`} aria-disabled={!message || writing}
            href={`https://ig.me/m/${lead.instagram}`} target="_blank" rel="noreferrer"
            onClick={(e) => {
              if (!message || writing) { e.preventDefault(); return; }
              copyText(message);
              notify('Mensaje copiado. Pegalo en el chat de Instagram.');
              sentIt('Instagram');
            }}>
            <AtSign size={18} />Copiar y abrir Instagram
          </a>
        )}
        <div className="send-secondary">
          <button className="btn" onClick={() => setIdx((i) => i + 1)}><SkipForward size={16} />Saltear</button>
          {lead.profile_url && <a className="btn" href={lead.profile_url} target="_blank" rel="noreferrer"><ExternalLink size={16} />Ver perfil</a>}
        </div>
      </div>
    </div>
  );
}
