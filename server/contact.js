// Contact helpers: classify websites, extract social handles, normalize
// Argentine phone numbers into WhatsApp (wa.me) form.

// Social networks, messaging and maps. Any other link (a link-in-bio page like
// beacons.ai or linktr.ee, a store, a Mercado Shops page) counts as a website:
// that business already has somewhere of its own on the web.
const SOCIAL_HOSTS = [
  'instagram.com', 'instagr.am', 'ig.me', 'facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'm.me', 'messenger.com',
  'tiktok.com', 'vm.tiktok.com', 'wa.me', 'wa.link', 'whatsapp.com', 'api.whatsapp.com', 'chat.whatsapp.com',
  'x.com', 'twitter.com', 't.co', 'youtube.com', 'youtu.be', 'pinterest.com', 'pin.it', 'threads.net', 'threads.com',
  'snapchat.com', 'linkedin.com', 'lnkd.in', 't.me', 'telegram.me', 'twitch.tv', 'kwai.com', 'spotify.com',
  'soundcloud.com', 'maps.app.goo.gl', 'goo.gl', 'g.page', 'g.co', 'maps.google.com',
  // maps and payment links say where or how to pay, not that there's a website
  'bing.com', 'waze.com', 'maps.apple.com', 'mpago.la', 'mpago.li', 'link.mercadopago.com.ar',
];
const MAIL_HOSTS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.ar', 'live.com', 'icloud.com', 'hotmail.com.ar'];

function hostOf(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/** 'none' = no link, 'social' = only social networks, messaging or email, 'real' = a site of its own. */
export function websiteKind(url) {
  if (!url || !String(url).trim()) return 'none';
  const v = String(url).trim();
  if (/^mailto:/i.test(v) || /^[^\s/@]+@[^\s/@]+\.[a-z]{2,}$/i.test(v)) return 'social';
  const host = hostOf(v);
  if (!host || !host.includes('.')) return 'none';
  const is = (h) => host === h || host.endsWith(`.${h}`);
  if (is('google.com') || is('google.com.ar')) return 'social'; // Maps, reviews
  return SOCIAL_HOSTS.some(is) || MAIL_HOSTS.some(is) ? 'social' : 'real';
}

const TLD = 'com|net|org|ar|ai|io|co|me|app|bio|link|ee|ly|to|site|store|shop|online|tienda|page|xyz|info|biz|dev|studio|design|art|lat|uy|cl|mx|es|us|club|pro|tv|web|website|blog|digital|agency|beauty|cafe|market|top';
const LINK_RE = new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?(?:[a-z0-9-]+\\.)+(?:${TLD})(?![a-z0-9-]|\\.[a-z])(?:\\/[^\\s·,;)"'<>]*)?`, 'gi');

/** Every web address written in free text (a bio, a card), without email addresses. */
export function linksInText(text) {
  const out = [];
  for (const m of String(text || '').matchAll(LINK_RE)) {
    const before = text[m.index - 1];
    if (before === '@' || /[\w.-]/.test(before || '')) continue; // part of an email or a word
    out.push(m[0].replace(/[.)]+$/, ''));
  }
  return out;
}

/**
 * Does a bio or card say the business already sells or shows itself on a site of
 * its own? ("Tienda web ⬇", "Página web", "Comprá online", Tiendanube, Mercado Libre…)
 * Facebook's page category "Sitio web de…" counts too.
 */
export function mentionsWebsite(text) {
  const t = String(text || '').normalize('NFKC');
  return /\b(tienda|p[aá]gina|sitio|shop|store)\s*(web|online|virtual|oficial)\b|\bnuestra\s+(web|p[aá]gina|tienda online)\b|\b(compr[aá]|ped[ií])\s+(online|en (la|nuestra) web)\b|\bweb\s*(site|oficial)\b|\bsitio web de\b|tiendanube|tienda nube|empretienda|mercado\s*(libre|shops?|l[ií]der)|mercadolibre|shopify|woocommerce|\bwix\b/i.test(t);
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
