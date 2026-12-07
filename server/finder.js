// Background prospect finder. No API keys: it asks public search engines
// (DuckDuckGo, Bing as backup) for Instagram / TikTok / Facebook profiles that
// match each keyword, reads the profile description the engine shows, keeps the
// ones without their own website and saves them as prospects.
import { db } from './db.js';
import { notify } from './avisos.js';
import { sessions, newPage } from './browser.js';
import * as native from './networks.js';
import { countryOf } from './pais.js';
import { queueDrafts } from './borradores.js';
import { markCandidate } from './candidatos.js';
import {
  websiteKind, linksInText, mentionsWebsite, instagramHandle, tiktokHandle, facebookPage, phoneFromText, mentionsWhatsapp,
} from './contact.js';

try { db.exec('ALTER TABLE leads ADD COLUMN last_post_at TEXT'); } catch { /* already there */ }
try { db.exec('ALTER TABLE leads ADD COLUMN site_checked_at TEXT'); } catch { /* already there */ }

// Once: link-in-bio pages (beacons.ai, linktr.ee…) and stores now count as a
// website, also when the address is only written in the bio. New prospects that
// turn out to have one leave the list.
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'mig_web_v2'").get()) {
  const setKind = db.prepare('UPDATE leads SET website = ?, website_kind = ? WHERE id = ?');
  const drop = db.prepare("UPDATE leads SET status = 'descartado', notes = trim(coalesce(notes, '') || char(10) || 'Tiene web: ' || ?) WHERE id = ? AND status = 'nuevo'");
  for (const l of db.prepare('SELECT id, website, snippet FROM leads').all()) {
    const links = [l.website, ...linksInText(l.snippet)].filter(Boolean);
    const real = links.find((u) => websiteKind(u) === 'real');
    if (real) { setKind.run(real, 'real', l.id); drop.run(real, l.id); }
    else if (l.website) setKind.run(l.website, websiteKind(l.website), l.id);
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('mig_web_v2', '1')").run();
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => s
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;(amp;)?/g, '&').replace(/&#38;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- search engines

const engines = {
  duckduckgo: { cooldownUntil: 0 },
  bing: { cooldownUntil: 0 },
};

async function duckduckgo(query, page) {
  const body = new URLSearchParams({ q: query, kl: 'ar-es' });
  if (page > 0) { body.set('s', String(page * 10)); body.set('dc', String(page * 10 + 1)); }
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', 'Accept-Language': 'es-AR,es;q=0.9' },
    body,
    signal: AbortSignal.timeout(20000),
  });
  const html = await res.text();
  if (res.status !== 200 || /anomaly|challenge-form|Unfortunately, bots/i.test(html)) throw Object.assign(new Error(`DuckDuckGo ${res.status}`), { blocked: true });
  const out = [];
  const re = /class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    let url = decode(m[1]);
    const real = url.match(/[?&]uddg=([^&]+)/);
    if (real) url = decodeURIComponent(real[1]);
    if (/duckduckgo\.com\/y\.js/.test(url)) continue; // ads
    out.push({ url, title: decode(m[2]), snippet: decode(m[3]) });
  }
  return out;
}

async function bing(query, page) {
  const params = new URLSearchParams({ q: query, setlang: 'es', cc: 'AR', count: '20' });
  if (page > 0) params.set('first', String(page * 20 + 1));
  const res = await fetch(`https://www.bing.com/search?${params}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-AR,es;q=0.9' },
    signal: AbortSignal.timeout(20000),
  });
  const html = await res.text();
  if (res.status !== 200 || /captcha|verify you are a human/i.test(html)) throw Object.assign(new Error(`Bing ${res.status}`), { blocked: true });
  const out = [];
  for (const block of html.split('<li class="b_algo"').slice(1)) {
    const a = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = decode(a[1]);
    const u = url.match(/[?&]u=a1([^&]+)/);
    if (u) {
      try { url = Buffer.from(u[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch { continue; }
    }
    const p = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ url, title: decode(a[2]), snippet: p ? decode(p[1]) : '' });
  }
  return out;
}

// DuckDuckGo through the background browser: the plain HTML endpoint gets rate
// limited quickly, a real browser page does not.
let ddgTab = null;
async function duckduckgoBrowser(query, page) {
  if (!ddgTab || ddgTab.isClosed()) ddgTab = await newPage();
  const tab = ddgTab;
  await tab.goto(`https://duckduckgo.com/?kl=ar-es&q=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const ok = await tab.waitForSelector('[data-testid="result"]', { timeout: 12000 }).then(() => true).catch(() => false);
  if (!ok) {
    const blocked = await tab.$('form#challenge-form, .anomaly-modal__modal').catch(() => null);
    if (blocked) throw Object.assign(new Error('DuckDuckGo pidió verificación'), { blocked: true });
    return [];
  }
  for (let i = 0; i < page; i++) {
    const more = await tab.$('#more-results, button:has-text("Más resultados"), button:has-text("More results")');
    if (!more) break;
    await more.click().catch(() => {});
    await tab.waitForTimeout(1800 + Math.random() * 1200);
  }
  return tab.$$eval('[data-testid="result"]', (els) => els.map((e) => ({
    url: e.querySelector('a[data-testid="result-title-a"]')?.href || '',
    title: e.querySelector('a[data-testid="result-title-a"]')?.innerText || '',
    snippet: e.querySelector('[data-result="snippet"]')?.innerText || '',
  })).filter((r) => r.url));
}

/** Ask the first engine that isn't cooling down; if one blocks us, rest it for 15 minutes. */
async function search(query, page) {
  engines.browser ||= { cooldownUntil: 0 };
  for (const [name, fn] of [['browser', duckduckgoBrowser], ['duckduckgo', duckduckgo], ['bing', bing]]) {
    if (Date.now() < engines[name].cooldownUntil) continue;
    try {
      return { engine: name, results: await fn(query, page) };
    } catch (err) {
      if (err.blocked) engines[name].cooldownUntil = Date.now() + 15 * 60 * 1000;
    }
  }
  return null;
}

// ---------------------------------------------------------------- reading a result

const NETWORKS = {
  instagram: { site: 'instagram.com', handle: (u) => instagramHandle(u), url: (h) => `https://www.instagram.com/${h}/` },
  tiktok: { site: 'tiktok.com', handle: (u) => tiktokHandle(u), url: (h) => `https://www.tiktok.com/@${h}` },
  facebook: { site: 'facebook.com', handle: (u) => facebookPage(u), url: (h) => `https://www.facebook.com/${h}` },
};

const OWN_DOMAIN = /\b(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com\.ar|com|ar|net|store|shop|site|online|tienda))\b/gi;

function ownWebsite(text) {
  for (const m of String(text).matchAll(OWN_DOMAIN)) {
    const domain = m[1].toLowerCase();
    if (/(instagram|facebook|tiktok|whatsapp|linktr|mercadolibre|google|wa\.me|gmail|hotmail|outlook|yahoo)/.test(domain)) continue;
    if (websiteKind(domain) === 'real') return domain;
  }
  return null;
}

function parseFollowers(text) {
  const m = String(text).match(/([\d.,]+\s?[KkMm]?)\s*(?:Followers|seguidores)/);
  return m ? m[1].replace(/\s/g, '') : null;
}

/** "1,194 Followers, 744 Following, 28 Posts - NAME (@h) on Instagram: "bio"" → bio. */
function cleanBio(snippet) {
  return String(snippet)
    .replace(/^\d{1,2} de \w+\.? de \d{4}\s*[·—-]\s*/i, '')
    .replace(/^.*?(?:on Instagram|en Instagram)\s*:\s*/i, '')
    .replace(/^.*?en TikTok\s*\|[^.]*seguidores\.\s*/i, '')
    .replace(/^"|"$/g, '')
    .trim();
}

function cleanName(title, handle) {
  const t = String(title)
    .replace(/\s*[•|·-]\s*(Instagram|Facebook|TikTok).*$/i, '')
    .replace(/\s*\(@[^)]*\)?\s*(en TikTok)?.*$/i, '')
    .replace(/\s*\|\s*Facebook$/i, '')
    .trim();
  return t && !/^(instagram|facebook|tiktok)$/i.test(t) ? t : `@${handle}`;
}

export function readResult(network, result, keyword, lugar) {
  const net = NETWORKS[network];
  if (!result.url.includes(net.site)) return null;
  const handle = net.handle(result.url);
  if (!handle) return null;
  const bio = cleanBio(result.snippet);
  const text = `${result.title} ${result.snippet}`;
  const site = ownWebsite(text);
  const phone = phoneFromText(bio);
  return {
    source: network,
    source_id: `${network}:${handle.toLowerCase()}`,
    // A TikTok video result is titled after the video, not the account.
    name: network === 'tiktok' && /\/video\//.test(result.url) ? `@${handle}` : cleanName(result.title, handle),
    rubro: keyword,
    city: lugar || null,
    [network]: handle,
    profile_url: net.url(handle),
    snippet: bio.slice(0, 500),
    followers: parseFollowers(result.snippet),
    website: site,
    website_kind: site ? 'real' : 'unknown',
    phone: phone?.raw || null,
    whatsapp: phone?.wa || null,
    phone_kind: phone?.kind || null,
    mentions_whatsapp: mentionsWhatsapp(bio),
  };
}

// ---------------------------------------------------------------- jobs

const FIELDS = ['source', 'source_id', 'name', 'rubro', 'city', 'phone', 'whatsapp', 'phone_kind', 'instagram', 'facebook', 'tiktok', 'website', 'website_kind', 'profile_url', 'snippet', 'last_post_at', 'site_checked_at'];
const ACTIVE_DAYS = 7;

/** Already in Dyzen under another network or source (a client, someone contacted, a discarded one…). */
const known = db.prepare(`SELECT id FROM leads WHERE (instagram IS NOT NULL AND instagram = ?)
  OR (tiktok IS NOT NULL AND tiktok = ?) OR (facebook IS NOT NULL AND facebook = ?) OR (whatsapp IS NOT NULL AND whatsapp = ?) LIMIT 1`);
const insert = db.prepare(`INSERT OR IGNORE INTO leads (${FIELDS.join(',')}) VALUES (${FIELDS.map(() => '?').join(',')})`);

let current = null;

function publicJob(job) {
  if (!job) return null;
  const { stopRequested, ...rest } = job;
  return { ...rest, found: job.found.slice(-60).reverse() };
}

export function getJob() {
  return publicJob(current);
}

export function stopJob() {
  if (current?.status === 'running') current.stopRequested = true;
  return publicJob(current);
}

export function startJob({ keywords, lugar, redes }) {
  if (current?.status === 'running') return publicJob(current);
  const place = String(lugar || '').trim();
  const nets = (redes || []).filter((r) => r in NETWORKS);
  const words = [...new Set((keywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean))].slice(0, 15);
  current = {
    id: Date.now().toString(36),
    status: 'running',
    keywords: words,
    lugar: place || 'Argentina',
    redes: nets,
    total: words.length * nets.length,
    done: 0,
    seen: 0,
    saved: 0,
    withWeb: 0,
    abroad: 0,
    inactive: 0,
    duplicates: 0,
    found: [],
    via: {},
    message: 'Preparando',
    startedAt: new Date().toISOString(),
    stopRequested: false,
  };
  run(current).catch((err) => {
    current.status = 'error';
    current.message = err.message;
  });
  return publicJob(current);
}

function keep(job, lead, seen) {
  if (!lead || seen.has(lead.source_id)) return;
  seen.add(lead.source_id);
  job.seen++;
  // A site in its links, or a bio that says it sells online ("Tienda web ⬇", Tiendanube…).
  if (lead.website_kind === 'real' || mentionsWebsite(lead.snippet)) { job.withWeb++; return; }
  // Only Argentine businesses. Unclear ones stay; the AI checks them while drafting.
  if (countryOf(lead) === 'otro') { job.abroad++; return; }
  // Only accounts that posted in the last week (or that have no posts at all: out).
  // When the dates couldn't be read (Facebook, search engines) the lead stays.
  const stale = lead.last_post_at
    ? Date.now() - Date.parse(lead.last_post_at) > ACTIVE_DAYS * 864e5
    : lead.posts === 0;
  if (stale) { job.inactive++; return; }
  if (known.get(lead.instagram ?? null, lead.tiktok ?? null, lead.facebook ?? null, lead.whatsapp ?? null)) { job.duplicates++; return; }
  const out = insert.run(...FIELDS.map((f) => lead[f] ?? null));
  if (!out.changes) { job.duplicates++; return; }
  job.saved++;
  job.found.push({ ...lead, id: Number(out.lastInsertRowid) });
  markCandidate(Number(out.lastInsertRowid));
  queueDrafts([Number(out.lastInsertRowid)]);
}

async function run(job) {
  const seen = new Set();
  const city = job.lugar === 'Argentina' ? null : job.lugar;
  let logged = { instagram: false, tiktok: false, facebook: false };
  try { logged = await sessions(); } catch { /* no browser: use search engines */ }
  const stop = () => job.stopRequested;

  for (const kw of job.keywords) {
    for (const net of job.redes) {
      if (stop()) break;
      job.message = `${labelOf(net)} · ${kw}`;
      if (logged[net]) {
        job.via[net] = 'cuenta';
        try {
          const leads = await native[net]({
            keyword: kw, lugar: city, shouldStop: stop,
            onProgress: (m) => { job.message = m; },
          });
          for (const l of leads) {
            // The search card didn't say (Facebook): open the page and look before saving it.
            if (l.website_kind === 'unknown' && !seen.has(l.source_id) && !stop()) {
              job.message = `Revisando si ${l.name} tiene web`;
              const v = await native.verifySite(l).catch(() => null);
              if (v) Object.assign(l, v, { site_checked_at: new Date().toISOString() });
            }
            keep(job, { ...l, rubro: kw, city }, seen);
          }
        } catch (err) {
          if (err.code === 'SESSION') logged[net] = false;
          job.lastError = err.message;
        }
      } else {
        job.via[net] = 'buscador';
        for (let page = 0; page < 2 && !stop(); page++) {
          job.message = `${labelOf(net)} · ${kw}${page ? ' · más resultados' : ''}`;
          const res = await search(`site:${NETWORKS[net].site} ${kw} ${job.lugar}`, page);
          if (!res) { job.lastError = 'Los buscadores públicos pidieron una pausa. Conectá tus cuentas para seguir sin cortes.'; break; }
          for (const r of res.results) keep(job, readResult(net, r, kw, city), seen);
          await sleep(2500 + Math.random() * 2500);
        }
      }
      job.done++;
    }
  }
  job.status = job.stopRequested ? 'stopped' : 'done';
  job.message = job.stopRequested ? 'Búsqueda frenada' : 'Búsqueda terminada';
  job.finishedAt = new Date().toISOString();
  if (!job.stopRequested) {
    notify({
      title: 'Búsqueda de clientes lista',
      body: job.saved ? `${job.saved} ${job.saved === 1 ? 'negocio nuevo' : 'negocios nuevos'} sin web para contactar.` : 'Esta vez no apareció nada nuevo.',
      url: '/#prospectos',
      tag: 'clientes',
    });
  }
}

function labelOf(net) {
  return { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' }[net];
}

// ---------------------------------------------------------------- website review of saved leads

let review = null;
export const reviewStatus = () => review && { ...review };

/**
 * Go over the new businesses already saved and drop the ones that do have a
 * website: first by what their bio says, then opening the page of those nobody
 * checked yet (needs the accounts connected). Runs in the background.
 */
export function startReview() {
  if (review?.status === 'running') return reviewStatus();
  if (current?.status === 'running') return { status: 'busy', message: 'Esperá a que termine la búsqueda.' };
  review = { status: 'running', total: 0, done: 0, conWeb: 0, message: 'Preparando', startedAt: new Date().toISOString() };
  (async () => {
    const drop = db.prepare(`UPDATE leads SET status = 'descartado', website = ?, website_kind = 'real', site_checked_at = datetime('now'),
      notes = trim(coalesce(notes, '') || char(10) || 'Tiene web: ' || ?), updated_at = datetime('now') WHERE id = ? AND status = 'nuevo'`);
    const checked = db.prepare("UPDATE leads SET website = coalesce(?, website), website_kind = ?, site_checked_at = datetime('now') WHERE id = ?");
    const rows = db.prepare("SELECT id, name, source, instagram, tiktok, facebook, website, website_kind, snippet, site_checked_at FROM leads WHERE status = 'nuevo' AND website_kind IS NOT 'real' LIMIT 400").all();
    review.total = rows.length;
    let logged = { instagram: false, tiktok: false, facebook: false };
    try { logged = await sessions(); } catch { /* no browser: only the bios */ }
    for (const l of rows) {
      review.message = l.name;
      if (mentionsWebsite(l.snippet)) { drop.run('Lo dice en su perfil', 'lo dice en su perfil', l.id); review.conWeb++; }
      // A WhatsApp or Instagram link ('social') can sit next to a website the bio doesn't show: open those too.
      else if (!l.site_checked_at && ((l.facebook && logged.facebook) || (l.instagram && logged.instagram) || (l.tiktok && logged.tiktok))) {
        const v = await native.verifySite({ instagram: logged.instagram && l.instagram, tiktok: logged.tiktok && l.tiktok, facebook: logged.facebook && l.facebook }).catch(() => null);
        if (v?.website_kind === 'real') { drop.run(v.website, v.website, l.id); review.conWeb++; }
        else if (v) checked.run(v.website, v.website_kind === 'none' ? 'none' : v.website_kind, l.id);
        await sleep(1500 + Math.random() * 1500);
      }
      review.done++;
    }
    review.status = 'done';
    review.message = review.conWeb ? `Saqué ${review.conWeb} que tenían web` : 'Ninguno tenía web';
  })().catch((e) => { review.status = 'error'; review.message = e.message; });
  return reviewStatus();
}
