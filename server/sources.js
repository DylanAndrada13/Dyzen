// Lead sources. Each returns an array of normalized leads:
// { source, source_id, name, rubro, city, address, phone, whatsapp, phone_kind,
//   instagram, facebook, tiktok, website, website_kind, profile_url, snippet, lat, lon }
import {
  websiteKind, instagramHandle, tiktokHandle, facebookPage,
  normalizeArPhone, phoneFromText, mentionsWhatsapp,
} from './contact.js';

const UA = 'Dyzen/0.1 (herramienta personal de prospección)';

function withPhone(lead, raw) {
  const n = normalizeArPhone(raw);
  if (n) { lead.phone = raw; lead.whatsapp = n.wa; lead.phone_kind = n.kind; }
  return lead;
}

// ---------------------------------------------------------------- Social (Brave Search)
// Searches public Instagram / Facebook / TikTok profiles through a search engine API.
// It never logs in to or scrapes the social networks themselves.

const NETWORKS = {
  instagram: { site: 'instagram.com', handle: instagramHandle, url: (h) => `https://www.instagram.com/${h}/` },
  facebook: { site: 'facebook.com', handle: facebookPage, url: (h) => `https://www.facebook.com/${h}` },
  tiktok: { site: 'tiktok.com', handle: tiktokHandle, url: (h) => `https://www.tiktok.com/@${h}` },
};

const OWN_DOMAIN = /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.(?:com\.ar|com|ar|net|store|shop|site|online))\b/gi;

function snippetWebsite(text) {
  for (const m of String(text || '').matchAll(OWN_DOMAIN)) {
    if (websiteKind(m[1]) === 'real') return m[1];
  }
  return null;
}

function cleanTitle(title, network) {
  let t = String(title || '')
    .replace(/\s*[•|·-]\s*(Instagram|Facebook|TikTok).*$/i, '')
    .replace(/\(@[^)]+\)/, '')
    .replace(/\| Facebook$/i, '')
    .trim();
  if (network === 'tiktok') t = t.replace(/\s*\|\s*TikTok$/i, '').replace(/TikTok\s*$/i, '').trim();
  return t || null;
}

export async function searchSocial({ rubro, lugar, network, page = 0 }) {
  const key = process.env.BRAVE_API_KEY;
  if (!key) throw Object.assign(new Error('Falta BRAVE_API_KEY'), { code: 'NO_KEY' });
  const net = NETWORKS[network];
  const q = `site:${net.site} ${rubro.q} ${lugar}`;
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.search = new URLSearchParams({ q, country: 'AR', search_lang: 'es', count: '20', offset: String(page), extra_snippets: 'true' });
  const res = await fetch(url, { headers: { Accept: 'application/json', 'X-Subscription-Token': key } });
  if (!res.ok) throw new Error(`Brave Search respondió ${res.status}`);
  const data = await res.json();
  const out = [];
  const seen = new Set();
  for (const r of data.web?.results || []) {
    const handle = net.handle(r.url);
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    const text = [r.title, r.description, ...(r.extra_snippets || [])].join(' \n ').replace(/<[^>]+>/g, '');
    const site = snippetWebsite(text);
    const lead = {
      source: network,
      source_id: `${network}:${handle}`,
      name: cleanTitle(r.title, network) || handle,
      rubro: rubro.id,
      city: lugar,
      [network]: handle,
      profile_url: net.url(handle),
      website: site,
      website_kind: site ? 'real' : 'unknown',
      snippet: text.slice(0, 400),
      mentions_whatsapp: mentionsWhatsapp(text),
    };
    const p = phoneFromText(text);
    if (p) withPhone(lead, p.raw);
    out.push(lead);
  }
  return { leads: out, more: Boolean(data.query?.more_results_available) };
}

/** Search links the user opens by hand on the phone (no API key needed). */
export function manualSearchLinks({ rubro, lugar }) {
  const term = `${rubro.q} ${lugar}`;
  const enc = encodeURIComponent;
  const tag = `${rubro.q}${lugar}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return [
    { network: 'instagram', label: 'Instagram · buscar', url: `https://www.instagram.com/explore/search/keyword/?q=${enc(term)}` },
    { network: 'instagram', label: `Instagram · #${tag}`, url: `https://www.instagram.com/explore/tags/${tag}/` },
    { network: 'instagram', label: 'Google → perfiles de Instagram', url: `https://www.google.com/search?q=${enc(`site:instagram.com ${term}`)}` },
    { network: 'facebook', label: 'Facebook · páginas', url: `https://www.facebook.com/search/pages/?q=${enc(term)}` },
    { network: 'facebook', label: 'Google → páginas de Facebook', url: `https://www.google.com/search?q=${enc(`site:facebook.com ${term}`)}` },
    { network: 'tiktok', label: 'TikTok · cuentas', url: `https://www.tiktok.com/search/user?q=${enc(term)}` },
    { network: 'tiktok', label: 'Google → cuentas de TikTok', url: `https://www.google.com/search?q=${enc(`site:tiktok.com/@ ${term}`)}` },
  ];
}

// ---------------------------------------------------------------- Google Maps (Places API)

export async function searchGooglePlaces({ rubro, lugar, pageToken }) {
  const key = process.env.GOOGLE_PLACES_KEY;
  if (!key) throw Object.assign(new Error('Falta GOOGLE_PLACES_KEY'), { code: 'NO_KEY' });
  const body = { textQuery: `${rubro.q} en ${lugar}, Argentina`, languageCode: 'es', regionCode: 'AR', pageSize: 20 };
  if (pageToken) body.pageToken = pageToken;
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.location,places.googleMapsUri,nextPageToken',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Google Places respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const leads = (data.places || []).map((p) => {
    const lead = {
      source: 'google',
      source_id: `google:${p.id}`,
      name: p.displayName?.text || 'Sin nombre',
      rubro: rubro.id,
      city: lugar,
      address: p.formattedAddress || null,
      website: p.websiteUri || null,
      website_kind: websiteKind(p.websiteUri),
      instagram: instagramHandle(p.websiteUri),
      facebook: facebookPage(p.websiteUri),
      profile_url: p.googleMapsUri || null,
      lat: p.location?.latitude ?? null,
      lon: p.location?.longitude ?? null,
    };
    return withPhone(lead, p.internationalPhoneNumber || p.nationalPhoneNumber);
  });
  return { leads, nextPageToken: data.nextPageToken || null };
}

// ---------------------------------------------------------------- OpenStreetMap (free)

// Public Overpass servers; the main one is often at capacity, so try them in turn.
const OVERPASS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function overpass(query) {
  let lastError;
  for (const endpoint of OVERPASS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      if (res.ok && text.trimStart().startsWith('{')) return JSON.parse(text);
      lastError = new Error(`${new URL(endpoint).host} respondió ${res.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Los servidores de OpenStreetMap están saturados, probá en un rato. (${lastError?.message})`);
}

// City/province name → Overpass area id, via Nominatim (cached; max 1 request/second by policy).
const areaCache = new Map();
async function osmAreaId(lugar) {
  const key = lugar.toLowerCase();
  if (areaCache.has(key)) return areaCache.get(key);
  try {
    const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: `${lugar}, Argentina`, format: 'jsonv2', limit: '5', countrycodes: 'ar' })}`;
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    const hits = await res.json();
    const rel = hits.find((h) => h.osm_type === 'relation');
    const id = rel ? 3600000000 + Number(rel.osm_id) : null;
    areaCache.set(key, id);
    return id;
  } catch {
    return null;
  }
}

export async function searchOsm({ rubro, lugar }) {
  const safe = lugar.replace(/["\\]/g, '');
  const filters = rubro.osm.map((f) => `nwr(area.a)${f};`).join('');
  const query = `[out:json][timeout:60];
area["ISO3166-1"="AR"][admin_level=2]->.ar;
rel(area.ar)[boundary=administrative][name="${safe}"];
map_to_area->.a;
(${filters});
out tags center 300;`;
  const areaId = await osmAreaId(lugar);
  const finalQuery = areaId ? query.replace(/area\["ISO3166-1"[\s\S]*?map_to_area->\.a;/, `area(${areaId})->.a;`) : query;
  const data = await overpass(finalQuery);
  const leads = [];
  for (const e of data.elements || []) {
    const t = e.tags || {};
    if (!t.name) continue;
    const website = t.website || t['contact:website'] || t.url || null;
    const addr = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
    const lead = {
      source: 'osm',
      source_id: `osm:${e.type}/${e.id}`,
      name: t.name,
      rubro: rubro.id,
      city: t['addr:city'] || lugar,
      address: addr || null,
      website,
      website_kind: websiteKind(website),
      instagram: instagramHandle(t['contact:instagram'] || website),
      facebook: facebookPage(t['contact:facebook'] || website),
      tiktok: tiktokHandle(t['contact:tiktok']),
      profile_url: `https://www.openstreetmap.org/${e.type}/${e.id}`,
      lat: e.lat ?? e.center?.lat ?? null,
      lon: e.lon ?? e.center?.lon ?? null,
    };
    withPhone(lead, t['contact:whatsapp'] || t['contact:mobile'] || t.phone || t['contact:phone']);
    if (t['contact:whatsapp']) lead.phone_kind = 'mobile';
    leads.push(lead);
  }
  return { leads };
}
