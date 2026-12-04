import { useEffect, useState } from 'react';
import { AtSign, ExternalLink, MessageCircle, MessagesSquare, Video, Search, Trash2, X, Pencil, RefreshCw, Check } from 'lucide-react';
import { api, ApiError, renderTemplate, AI_NAME, STATUS_ONE, type Lead, type Meta, type Status, type Template } from '../api';
import { relativeDay, copyText } from './shared';

type Props = {
  lead: Lead | null;
  meta: Meta;
  notify: (m: string) => void;
  onClose: () => void;
  onChange: (l: Lead) => void;
  onDelete: () => void;
};

export default function LeadSheet({ lead, meta, notify, onClose, onChange, onDelete }: Props) {
  const [shown, setShown] = useState<Lead | null>(null);
  const [visible, setVisible] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [tplId, setTplId] = useState<number | null>(null); // 0 = the AI's draft
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [writing, setWriting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [form, setForm] = useState({ phone: '', instagram: '', notes: '', followup_at: '' });

  useEffect(() => {
    if (lead) {
      setShown(lead);
      setEditing(false);
      setDraftText(lead.draft || '');
      setDraftError(lead.draft ? null : lead.draft_error || null);
      setForm({ phone: lead.phone || '', instagram: lead.instagram || '', notes: lead.notes || '', followup_at: lead.followup_at?.slice(0, 10) || '' });
      requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
    } else {
      setVisible(false);
      const t = setTimeout(() => setShown(null), 340);
      return () => clearTimeout(t);
    }
  }, [lead]);

  useEffect(() => {
    if (!lead) return;
    api<{ templates: Template[] }>('/templates').then((d) => {
      setTemplates(d.templates);
      const followup = lead.status && lead.status !== 'nuevo';
      const pick = followup ? d.templates.find((t) => /seguim/i.test(t.name)) : d.templates.find((t) => t.is_default);
      setTplId(followup ? ((pick || d.templates[0])?.id ?? null) : 0);
    });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [lead, onClose]);

  // A business without a message yet: ask the AI as soon as it opens.
  useEffect(() => {
    if (lead?.id && !lead.draft && !lead.draft_error && lead.status === 'nuevo') writeDraft(lead.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id]);

  async function writeDraft(id: number, oferta?: 'sistema' | 'web') {
    setWriting(true);
    setDraftError(null);
    try {
      const { lead: updated } = await api<{ lead: Lead }>(`/borradores/${id}`, { body: oferta ? { oferta } : {} });
      setDraftText(updated.draft || '');
      setEditing(false);
      onChange(updated);
    } catch (e) {
      setDraftError(e instanceof ApiError ? e.message : 'No se pudo escribir el mensaje.');
    } finally {
      setWriting(false);
    }
  }

  async function saveDraft() {
    setEditing(false);
    if (!shown?.id || draftText.trim() === (shown.draft || '').trim()) return;
    const { lead: updated } = await api<{ lead: Lead }>(`/borradores/${shown.id}`, { method: 'PUT', body: { draft: draftText } });
    onChange(updated);
    notify('Mensaje guardado');
  }

  if (!shown) return null;
  const l = shown;
  const rubroLabel = meta.rubros.find((r) => r.id === l.rubro)?.label || l.rubro || 'negocios como el suyo';
  const useAi = tplId === 0;
  const tpl = templates.find((t) => t.id === tplId);
  const message = useAi ? draftText.trim() : tpl ? renderTemplate(tpl.body, l, rubroLabel, meta.settings) : '';
  const aiBy = l.draft_by === 'editado' ? 'Editado por vos' : l.draft_by ? `Escrito por ${AI_NAME[l.draft_by] || l.draft_by}` : '';

  async function patch(body: Partial<Lead>) {
    const { lead: updated } = await api<{ lead: Lead }>(`/leads/${l.id}`, { method: 'PATCH', body });
    onChange(updated);
  }
  async function contacted(via: string) {
    if (useAi && editing) await saveDraft();
    const { lead: updated } = await api<{ lead: Lead }>(`/leads/${l.id}/contacted`, { body: { via } });
    onChange(updated);
  }
  async function remove() {
    if (!confirm(`¿Borrar a ${l.name} de tus prospectos?`)) return;
    await api(`/leads/${l.id}`, { method: 'DELETE' });
    notify('Prospecto borrado');
    onDelete();
  }

  const copyAndGo = (via: string, label: string) => () => {
    copyText(message);
    notify(`Mensaje copiado. Pegalo en ${label}.`);
    contacted(via);
  };

  const fbUrl = l.facebook ? (l.facebook.startsWith('profile.php') ? `https://www.facebook.com/${l.facebook}` : `https://m.me/${l.facebook}`) : null;
  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(`"${l.name}" ${l.city || ''} whatsapp OR instagram`)}`;
  const hasChannel = l.whatsapp || l.instagram || l.facebook || l.tiktok;

  return (
    <>
      <div className={`scrim${visible ? ' open' : ''}`} onClick={onClose} />
      <section className={`sheet${visible ? ' open' : ''}`} role="dialog" aria-modal="true" aria-label={l.name}>
        <div className="grab" />
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' }}>
          <div>
            <h2>{l.name}</h2>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: 14 }}>
              {[meta.rubros.find((r) => r.id === l.rubro)?.label || l.rubro, l.address || l.city].filter(Boolean).join(' · ')}
            </p>
            {l.contacted_at && (
              <p style={{ margin: '4px 0 0', color: 'var(--text-subtle)', fontSize: 13 }}>
                Le escribiste {relativeDay(l.contacted_at)}{l.contacted_via ? ` por ${l.contacted_via}` : ''}
              </p>
            )}
          </div>
          <button className="btn ghost sm" onClick={onClose} aria-label="Cerrar"><X size={20} /></button>
        </div>

        <div className="chips" style={{ marginTop: 16 }}>
          <button className="chip" aria-pressed={useAi} onClick={() => setTplId(0)}>Mensaje de la IA</button>
          {templates.map((t) => (
            <button key={t.id} className="chip" aria-pressed={t.id === tplId} onClick={() => { setTplId(t.id); setEditing(false); }}>{t.name}</button>
          ))}
        </div>

        {useAi ? (
          <div className="draft" aria-busy={writing}>
            {l.draft_service && !writing && (
              <p className="draft-service">Ofrecele: <strong>{l.draft_service}</strong></p>
            )}
            {writing ? (
              <div className="preview draft-writing">Escribiendo un mensaje para {l.name}…</div>
            ) : editing ? (
              <textarea className="draft-edit" value={draftText} onChange={(e) => setDraftText(e.target.value)} autoFocus aria-label="Mensaje" />
            ) : draftText ? (
              <div className="preview">{draftText}</div>
            ) : (
              <div className="preview draft-empty">{draftError || 'Todavía no hay mensaje para este negocio.'}</div>
            )}
            {l.id && !editing && (
              <div className="draft-offer">
                <span>Reescribir ofreciendo</span>
                <button className="chip" onClick={() => writeDraft(l.id!, 'sistema')} disabled={writing}>Un sistema</button>
                <button className="chip" onClick={() => writeDraft(l.id!, 'web')} disabled={writing}>Una página web</button>
              </div>
            )}
            <div className="draft-bar">
              <span>{!writing && !editing && draftText ? aiBy : ''}</span>
              {editing ? (
                <button className="btn sm" onClick={saveDraft}><Check size={16} />Listo</button>
              ) : (
                <>
                  {draftText && !writing && <button className="btn ghost sm" onClick={() => setEditing(true)}><Pencil size={16} />Editar</button>}
                  {l.id && (
                    <button className="btn ghost sm" onClick={() => writeDraft(l.id!)} disabled={writing}>
                      <RefreshCw size={16} className={writing ? 'spin' : undefined} />{draftText ? 'Escribir otro' : 'Escribir mensaje'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          message && <div className="preview" style={{ marginTop: 12 }}>{message}</div>
        )}
        {!meta.settings.mi_nombre && message && (
          <p style={{ fontSize: 13, color: 'var(--warning)', margin: '8px 0 0' }}>Cargá tu nombre en Mensajes para firmar.</p>
        )}

        <div className="actions">
          {l.whatsapp && (
            <a className="btn primary" href={`https://wa.me/${l.whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" onClick={() => contacted('WhatsApp')}>
              <MessageCircle size={18} />Escribir por WhatsApp
            </a>
          )}
          {l.instagram && (
            <a className={`btn${l.whatsapp ? '' : ' primary'}`} href={`https://ig.me/m/${l.instagram}`} target="_blank" rel="noreferrer" onClick={copyAndGo('Instagram', 'Instagram')}>
              <AtSign size={18} />Copiar y abrir chat de Instagram
            </a>
          )}
          {fbUrl && (
            <a className="btn" href={fbUrl} target="_blank" rel="noreferrer" onClick={copyAndGo('Facebook', 'Messenger')}>
              <MessagesSquare size={18} />Copiar y abrir Messenger
            </a>
          )}
          {l.tiktok && (
            <a className="btn" href={`https://www.tiktok.com/@${l.tiktok}`} target="_blank" rel="noreferrer" onClick={copyAndGo('TikTok', 'TikTok')}>
              <Video size={18} />Copiar y abrir TikTok
            </a>
          )}
          {!hasChannel && (
            <a className="btn primary" href={googleUrl} target="_blank" rel="noreferrer">
              <Search size={18} />Buscar su WhatsApp o Instagram
            </a>
          )}
          {l.whatsapp && l.phone_kind === 'probable' && (
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
              El número {l.phone} puede ser fijo. Si WhatsApp no lo encuentra, buscá otro contacto.
            </p>
          )}
          {l.profile_url && (
            <a className="btn ghost" href={l.profile_url} target="_blank" rel="noreferrer"><ExternalLink size={16} />Ver perfil o ficha</a>
          )}
        </div>

        <div className="field">
          <span>Estado</span>
          <div className="chips">
            {(Object.keys(STATUS_ONE) as Status[]).map((s) => (
              <button key={s} className="chip" aria-pressed={l.status === s} onClick={() => patch({ status: s })}>{STATUS_ONE[s]}</button>
            ))}
          </div>
        </div>

        <div className="grid2">
          <label className="field">
            <span>WhatsApp o teléfono</span>
            <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}
              onBlur={() => form.phone !== (l.phone || '') && patch({ phone: form.phone })} placeholder="341 15 456 7890" />
          </label>
          <label className="field">
            <span>Instagram</span>
            <input value={form.instagram} onChange={(e) => setForm({ ...form, instagram: e.target.value })} autoCapitalize="none" autoCorrect="off"
              onBlur={() => form.instagram !== (l.instagram || '') && patch({ instagram: form.instagram })} placeholder="@usuario" />
          </label>
        </div>

        <label className="field">
          <span>Volver a escribir el</span>
          <input type="date" value={form.followup_at} onChange={(e) => { setForm({ ...form, followup_at: e.target.value }); patch({ followup_at: e.target.value || null }); }} />
        </label>

        <label className="field">
          <span>Notas</span>
          <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} style={{ minHeight: 90 }}
            onBlur={() => form.notes !== (l.notes || '') && patch({ notes: form.notes })} placeholder="Qué te respondieron, qué precio les pasaste…" />
        </label>

        <button className="btn ghost block" onClick={remove} style={{ color: 'var(--danger)' }}><Trash2 size={16} />Borrar prospecto</button>
      </section>
    </>
  );
}
