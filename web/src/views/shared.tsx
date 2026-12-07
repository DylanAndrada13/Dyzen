import type { Lead } from '../api';

/** Short tags saying how a lead can be reached and whether it has a site. */
export function ContactTags({ lead }: { lead: Lead }) {
  const tags: { text: string; tone: string }[] = [];
  if (lead.candidato) tags.push({ text: 'Posible candidato', tone: 'cand' });
  if (lead.whatsapp) tags.push({ text: lead.phone_kind === 'mobile' ? 'WhatsApp' : 'Teléfono', tone: 'ok' });
  else if (lead.mentions_whatsapp) tags.push({ text: 'Menciona WhatsApp', tone: 'warn' });
  if (lead.instagram) tags.push({ text: 'Instagram', tone: 'ok' });
  if (lead.facebook) tags.push({ text: 'Facebook', tone: '' });
  if (lead.tiktok) tags.push({ text: 'TikTok', tone: '' });
  if (!lead.whatsapp && !lead.instagram && !lead.facebook && !lead.tiktok) tags.push({ text: 'Sin contacto', tone: 'warn' });
  if (lead.website_kind === 'real') tags.push({ text: 'Tiene web', tone: 'red' });
  else if (lead.website_kind === 'social') tags.push({ text: 'Solo redes', tone: '' });
  else if (lead.website_kind === 'unknown') tags.push({ text: 'Web a verificar', tone: '' });
  if (lead.last_post_at) tags.push({ text: `Publicó ${relativeDay(lead.last_post_at)}`, tone: '' });
  return <>{tags.map((t) => <span key={t.text} className={`tag ${t.tone}`}>{t.text}</span>)}</>;
}

/** Two initials for avatars, ignoring emoji and punctuation. */
export function initials(name?: string | null) {
  const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return `${words[0]?.[0] || '?'}${words[1]?.[0] || ''}`.toUpperCase();
}

export function relativeDay(date?: string | null) {
  if (!date) return null;
  const d = new Date(`${date.slice(0, 10)}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (diff < -1) return `hace ${-diff} días`;
  if (diff === -1) return 'ayer';
  if (diff === 0) return 'hoy';
  if (diff === 1) return 'mañana';
  return `en ${diff} días`;
}

/** Copy text; works over plain http on the phone too, where navigator.clipboard is unavailable. */
export function copyText(text: string) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (!ok && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
}
