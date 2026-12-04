// Contact helpers: classify websites, extract social handles, normalize
// Argentine phone numbers into WhatsApp (wa.me) form.

const SOCIAL_HOSTS = [
  'instagram.com', 'facebook.com', 'fb.com', 'fb.me', 'm.facebook.com', 'tiktok.com',
  'wa.me', 'api.whatsapp.com', 'whatsapp.com', 'linktr.ee', 'linkin.bio', 'beacons.ai',
  'mercadolibre.com.ar', 'mercadoshops.com.ar', 'google.com', 'goo.gl', 'g.page',
  'business.site', 'x.com', 'twitter.com', 'youtube.com', 'pinterest.com',
];

function hostOf(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** 'none' = no site, 'social' = only social/link-in-bio, 'real' = own website. */
export function websiteKind(url) {
  if (!url || !String(url).trim()) return 'none';
  const host = hostOf(String(url).trim());
  if (!host) return 'none';
  return SOCIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? 'social' : 'real';
}

const IG_RESERVED = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'tags']);

export function instagramHandle(value) {
  if (!value) return null;
  const v = String(value).trim();
  const m = v.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i);
  const handle = m ? m[1] : v.replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(handle) || IG_RESERVED.has(handle.toLowerCase())) return null;
  return handle.toLowerCase();
}

export function tiktokHandle(value) {
  if (!value) return null;
  const m = String(value).match(/tiktok\.com\/@([A-Za-z0-9._]{1,30})/i);
  return m ? m[1].toLowerCase() : null;
}

export function facebookPage(value) {
  if (!value) return null;
  const p = String(value).match(/facebook\.com\/p\/([A-Za-z0-9.\-%]{3,120})/i);
  if (p) return `p/${p[1]}`;
  const m = String(value).match(/facebook\.com\/((?:profile\.php\?id=\d+)|[A-Za-z0-9.\-]{3,80})/i);
  if (!m) return null;
  const page = m[1];
  if (/^(groups|events|watch|marketplace|share|sharer|login|pages|people|public|photo|reel|story)/i.test(page)) return null;
  return page;
}

/**
 * Normalize an Argentine phone number to the digits wa.me expects.
 * Mobile numbers on WhatsApp are 54 9 <area> <number> (10 national digits, no 0, no 15).
 * Returns { wa, kind } where kind is 'mobile' (sure), 'probable' (10 digits, assumed
 * mobile) or null when the number can't be used.
 */
export function normalizeArPhone(raw) {
  if (!raw) return null;
  let d = String(raw).split(/[;,/]/)[0].replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  let mobile = false;
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) { mobile = true; d = d.slice(1); }
  }
  if (d.startsWith('0')) d = d.slice(1);
  // National format with "15": area (2-4 digits) + 15 + local number => 12 digits.
  if (d.length === 12) {
    for (const areaLen of [2, 3, 4]) {
      if (d.slice(areaLen, areaLen + 2) === '15') {
        d = d.slice(0, areaLen) + d.slice(areaLen + 2);
        mobile = true;
        break;
      }
    }
  }
  if (d.length !== 10) return null;
  return { wa: `549${d}`, kind: mobile ? 'mobile' : 'probable' };
}

/** Pull the first plausible Argentine phone number out of free text (a bio, a snippet). */
export function phoneFromText(text) {
  if (!text) return null;
  const candidates = String(text).match(/(?:\+?54[\s-]*9?[\s-]*)?\(?0?\d{2,4}\)?[\s.-]*(?:15[\s.-]*)?\d{3,4}[\s.-]*\d{4}/g) || [];
  for (const c of candidates) {
    const n = normalizeArPhone(c);
    if (n) return { raw: c.trim(), ...n };
  }
  return null;
}

/** Does free text mention a WhatsApp contact? */
export function mentionsWhatsapp(text) {
  return /whats ?app|wsp|wpp|wa\.me/i.test(text || '');
}
