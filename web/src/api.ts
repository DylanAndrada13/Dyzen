export type Lead = {
  id?: number;
  source: string;
  source_id: string;
  name: string;
  rubro: string | null;
  city: string | null;
  address?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  phone_kind?: 'mobile' | 'probable' | null;
  instagram?: string | null;
  facebook?: string | null;
  tiktok?: string | null;
  website?: string | null;
  website_kind?: 'none' | 'social' | 'real' | 'unknown' | null;
  profile_url?: string | null;
  snippet?: string | null;
  mentions_whatsapp?: boolean;
  status?: Status;
  notes?: string | null;
  contacted_at?: string | null;
  contacted_via?: string | null;
  followup_at?: string | null;
  saved?: boolean;
  draft?: string | null;
  draft_service?: string | null;
  draft_offer?: 'sistema' | 'web' | 'auto' | null;
  draft_by?: 'local' | 'chatgpt' | 'claude' | 'editado' | null;
  draft_at?: string | null;
  draft_error?: string | null;
  last_post_at?: string | null;
  /** Name of the business that replied and this one looks like ("posible candidato"). */
  candidato?: string | null;
  candidato_score?: number | null;
  site_checked_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export const AI_NAME: Record<string, string> = { local: 'la IA de tu compu', chatgpt: 'ChatGPT', claude: 'Claude', plantilla: 'Dyzen (mensaje para gimnasios)' };

export type Status = 'nuevo' | 'contactado' | 'respondio' | 'interesado' | 'trabajando' | 'cerrado' | 'descartado';

export type Meta = {
  rubros: { id: string; label: string; q: string; grupo: string }[];
  grupos: { id: string; label: string }[];
  lugares: string[];
  statuses: Status[];
  keys: { brave: boolean; google: boolean };
  settings: Record<string, string>;
  pc?: string | null;
  local?: boolean;
};

/* ── Where the PC is ────────────────────────────────────────────────
 * Served by the PC itself, the app talks to it on the same address and the
 * pairing cookie does the rest. Served by Vercel, /api goes through Vercel to
 * the PC; the key lives on the phone and travels in a header, and big files go
 * straight to the PC (Vercel only lets 4.5 MB through). */

const KEY_STORE = 'dyzen:k';
export const pairKey = () => localStorage.getItem(KEY_STORE);

/** Remember the key from a pairing link (?k=…). */
export function rememberKey() {
  const k = new URLSearchParams(location.search).get('k');
  if (k) localStorage.setItem(KEY_STORE, k);
  pointManifest();
}

/** Save the key traded for a pairing code. */
export function saveKey(key: string) {
  localStorage.setItem(KEY_STORE, key);
  pointManifest();
}

function pointManifest() {
  const key = pairKey();
  // The Home Screen app has its own storage on iOS: its start URL must carry the key.
  if (key) document.querySelector('link[rel="manifest"]')?.setAttribute('href', `/manifest.webmanifest?k=${encodeURIComponent(key)}`);
}

/* ── Where links open ────────────────────────────────────────────────
 * On the PC Dyzen runs in its own Edge window, which would keep links to itself.
 * Each external link is handed to the PC: chats go to the WhatsApp app or the
 * reused chats window, the rest to Zen. On the phone WhatsApp goes straight to
 * the app; other links open as usual. */
let onPc = false;
let linksHooked = false;
export function setLocal(local?: boolean) {
  onPc = Boolean(local);
  if (linksHooked) return;
  linksHooked = true;
  // Bubble phase on document: React's own onClick handlers (mark as contacted,
  // copy the message) have already run by the time this sees the click.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    const url = new URL(a.href, location.href);
    // On the phone, WhatsApp opens straight in the app instead of a browser tab first.
    if (!onPc) {
      if (url.hostname === 'wa.me') {
        e.preventDefault();
        const phone = url.pathname.replace(/\D/g, '');
        location.href = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(url.searchParams.get('text') || '')}`;
      }
      return;
    }
    if (!/^https?:$/.test(url.protocol) || url.origin === location.origin) return;
    e.preventDefault();
    api('/sistema/abrir', { body: { url: url.href } }).catch(() => window.open(url.href, '_blank', 'noreferrer'));
  });
}

let pcOrigin: string | null = null;
export function setPc(url?: string | null) {
  try { pcOrigin = url && new URL(url).origin !== location.origin ? new URL(url).origin : null; } catch { pcOrigin = null; }
}

/** An address that reaches the PC directly, for uploads and media. */
export function direct(path: string, withKey = false) {
  if (!pcOrigin) return path;
  const key = pairKey();
  const sep = path.includes('?') ? '&' : '?';
  return `${pcOrigin}${path}${withKey && key ? `${sep}k=${encodeURIComponent(key)}` : ''}`;
}

export type Template = { id: number; name: string; body: string; is_default: number };

export class ApiError extends Error {
  code?: string;
  status?: number;
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const key = pairKey();
  const headers: Record<string, string> = {};
  if (init?.body) headers['Content-Type'] = 'application/json';
  if (key) headers['x-dyzen-key'] = key;
  const res = await fetch(`/api${path}`, {
    method: init?.method || (init?.body ? 'POST' : 'GET'),
    headers,
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(data.error || `Error ${res.status}`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const STATUS_LABEL: Record<Status, string> = {
  nuevo: 'Nuevos',
  contactado: 'Contactados',
  respondio: 'Respondieron',
  interesado: 'Interesados',
  trabajando: 'Clientes actuales',
  cerrado: 'Trabajos terminados',
  descartado: 'Descartados',
};

/** The same states for one business, as its sheet shows them. */
export const STATUS_ONE: Record<Status, string> = {
  nuevo: 'Nuevo',
  contactado: 'Contactado',
  respondio: 'Respondió',
  interesado: 'Interesado',
  trabajando: 'Cliente actual',
  cerrado: 'Trabajo terminado',
  descartado: 'Descartado',
};

export function renderTemplate(body: string, lead: Lead, rubroLabel: string, settings: Record<string, string>) {
  return body
    .replaceAll('{nombre}', lead.name)
    .replaceAll('{rubro}', rubroLabel.toLowerCase())
    .replaceAll('{ciudad}', lead.city || '')
    .replaceAll('{mi_nombre}', settings.mi_nombre || '')
    .replace(/\s+([.,])/g, '$1')
    .replace(/,\s*\./g, '.')
    .trim();
}
