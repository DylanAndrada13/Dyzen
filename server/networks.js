// Searches inside Instagram, TikTok and Facebook themselves, through the
// background browser and the session the user started. Slow on purpose: a
// person-like pace keeps the account out of trouble.
import { newPage } from './browser.js';
import { websiteKind, linksInText, mentionsWebsite, phoneFromText, mentionsWhatsapp, normalizeArPhone, facebookPage } from './contact.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = (min, max) => sleep(min + Math.random() * (max - min));

let pages = {};
async function pageFor(network, home) {
  if (pages[network] && !pages[network].isClosed()) return pages[network];
  const p = await newPage();
  await p.goto(home, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  pages[network] = p;
  return p;
}
export function resetPages() { pages = {}; }

function siteVerdict(urls) {
  const kinds = urls.filter(Boolean).map((u) => ({ u, k: websiteKind(u) }));
  const real = kinds.find((x) => x.k === 'real');
  if (real) return { website: real.u, website_kind: 'real' };
  if (kinds.length) return { website: kinds[0].u, website_kind: 'social' };
  return { website: null, website_kind: 'none' };
}

// A web address written in a bio or a search card ("beacons.ai/negocio"), if any.
function siteFromText(text) {
  const urls = linksInText(text);
  if (!urls.length) return { website: null, website_kind: 'unknown' };
  const v = siteVerdict(urls);
  return v.website_kind === 'real' ? v : { website: v.website, website_kind: 'unknown' };
}

/** Links of the profile plus any address written in the bio: one with its own site wins. */
const siteOf = (links, bio) => siteVerdict([...links, ...linksInText(bio)]);

/** Newest post among the dates seen (pinned posts can be old, so not just the first). */
function lastPost(times) {
  const t = times.filter((x) => x > 1e9);
  return t.length ? new Date(Math.max(...t) * 1000).toISOString() : null;
}

function phoneFields(...candidates) {
  for (const c of candidates) {
    if (!c) continue;
    const n = normalizeArPhone(c) ? { raw: c, ...normalizeArPhone(c) } : phoneFromText(c);
    if (n) return { phone: n.raw, whatsapp: n.wa, phone_kind: n.kind };
  }
  return {};
}

// ---------------------------------------------------------------- Instagram
// Instagram's web app reads search results and profiles through GraphQL queries
// that only its own page can sign, so Dyzen opens the real pages and keeps the
// responses they load (PolarisKeywordSearchExplorePageRelayQuery and
// PolarisProfilePageContentQuery).

function waitForGraphql(page, name, timeout = 20000) {
  return page.waitForResponse((r) => /instagram\.com\/(api\/graphql|graphql\/query)/.test(r.url())
    && r.request().headers()['x-fb-friendly-name'] === name, { timeout })
    .then((r) => r.json()).catch(() => null);
}

export async function instagram({ keyword, lugar, limit = 25, shouldStop, onProgress }) {
  const page = await pageFor('instagram', 'https://www.instagram.com/');
  const query = [keyword, lugar].filter(Boolean).join(' ');
  const searched = waitForGraphql(page, 'PolarisKeywordSearchExplorePageRelayQuery');
  await page.goto(`https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  if (/\/accounts\/login/.test(page.url())) throw Object.assign(new Error('La sesión de Instagram se cerró. Volvé a conectarla.'), { code: 'SESSION' });
  const data = await searched;
  const viewer = data?.data?.xdt_viewer?.user?.id;
  const users = new Map();
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    if (typeof o.username === 'string' && !o.is_private && String(o.pk || o.id) !== String(viewer)) users.set(o.username, true);
    for (const v of Object.values(o)) walk(v);
  })(data?.data?.xdt_fbsearch__top_serp_graphql);

  const out = [];
  for (const username of [...users.keys()].slice(0, limit)) {
    if (shouldStop()) break;
    onProgress?.(`Instagram · @${username}`);
    const loaded = waitForGraphql(page, 'PolarisProfilePageContentQuery');
    // The posts grid arrives in its own request; keep every post date it brings.
    const times = [];
    const onPosts = async (r) => {
      if (!/instagram\.com\/(api\/graphql|graphql\/query|api\/v1\/feed)/.test(r.url())) return;
      const t = await r.text().catch(() => '');
      for (const m of t.matchAll(/"taken_at(?:_timestamp)?":(\d{10})/g)) times.push(Number(m[1]));
    };
    page.on('response', onPosts);
    await page.goto(`https://www.instagram.com/${username}/`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    const u = (await loaded)?.data?.user;
    for (let i = 0; i < 6 && !times.length && u?.media_count !== 0; i++) await sleep(800);
    page.off('response', onPosts);
    if (u?.username) {
      const links = [u.external_url, ...(u.bio_links || []).map((b) => b.url)];
      const bio = u.biography || '';
      out.push({
        source: 'instagram',
        source_id: `instagram:${u.username.toLowerCase()}`,
        name: u.full_name || `@${u.username}`,
        instagram: u.username.toLowerCase(),
        profile_url: `https://www.instagram.com/${u.username}/`,
        snippet: [u.category, bio].filter(Boolean).join(' · ').slice(0, 500),
        followers: u.follower_count ?? null,
        mentions_whatsapp: mentionsWhatsapp(bio) || links.some((l) => /wa\.me|whatsapp\.com/i.test(l || '')),
        posts: u.media_count ?? null,
        last_post_at: lastPost(times),
        links: links.filter(Boolean),
        ...siteOf(links, bio),
        ...phoneFields(bio, ...links.map((l) => (l || '').match(/wa\.me\/(\+?\d{8,})/)?.[1])),
      });
    }
    await pause(2500, 4500);
  }
  return out;
}

// ---------------------------------------------------------------- TikTok
// The user-search page loads /api/search/user/full with signed parameters; Dyzen
// keeps that response, then opens each profile (a real visit, which passes
// TikTok's bot check where a plain fetch does not) for the bio link.

export async function tiktok({ keyword, lugar, limit = 20, shouldStop, onProgress }) {
  const page = await pageFor('tiktok', 'https://www.tiktok.com/');
  const q = [keyword, lugar].filter(Boolean).join(' ');
  const found = new Map();
  const onResponse = async (r) => {
    if (!/\/api\/search\/user\/full/.test(r.url())) return;
    const j = await r.json().catch(() => null);
    for (const it of j?.user_list || []) {
      const u = it.user_info;
      if (u?.unique_id && !found.has(u.unique_id)) found.set(u.unique_id, u);
    }
  };
  page.on('response', onResponse);
  try {
    await page.goto(`https://www.tiktok.com/search/user?q=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    for (let i = 0; i < 8 && !found.size; i++) await sleep(1000);
    for (let i = 0; i < 3 && found.size < limit && !shouldStop(); i++) { await page.mouse.wheel(0, 2000); await pause(1500, 2500); }
  } finally {
    page.off('response', onResponse);
  }

  const out = [];
  for (const [handle, s] of [...found].slice(0, limit)) {
    if (shouldStop()) break;
    onProgress?.(`TikTok · @${handle}`);
    const times = [];
    let listed = false;
    const onVideos = async (r) => {
      if (!/tiktok\.com\/api\/post\/item_list/.test(r.url())) return;
      const t = await r.text().catch(() => '');
      listed = true;
      for (const m of t.matchAll(/"createTime":"?(\d{10})/g)) times.push(Number(m[1]));
    };
    page.on('response', onVideos);
    await page.goto(`https://www.tiktok.com/@${handle}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    for (let i = 0; i < 10 && !listed; i++) await sleep(700);
    page.off('response', onVideos);
    const detail = await page.evaluate(() => {
      const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
      try { return JSON.parse(el.textContent).__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo || null; } catch { return null; }
    }).catch(() => null);
    const bio = detail?.user?.signature ?? s.signature ?? '';
    out.push({
      source: 'tiktok',
      source_id: `tiktok:${handle.toLowerCase()}`,
      name: detail?.user?.nickname || s.nickname || `@${handle}`,
      tiktok: handle.toLowerCase(),
      profile_url: `https://www.tiktok.com/@${handle}`,
      snippet: bio.slice(0, 500),
      followers: detail?.stats?.followerCount ?? s.follower_count ?? null,
      mentions_whatsapp: mentionsWhatsapp(bio),
      posts: detail?.stats?.videoCount ?? null,
      last_post_at: lastPost(times),
      ...(detail ? siteOf([detail.user?.bioLink?.link], bio) : siteFromText(bio)),
      ...phoneFields(bio),
    });
    await pause(2000, 3500);
  }
  return out;
}

// ---------------------------------------------------------------- Facebook

export async function facebook({ keyword, lugar, limit = 25, shouldStop, onProgress }) {
  const page = await pageFor('facebook', 'https://www.facebook.com/');
  const q = [keyword, lugar].filter(Boolean).join(' ');
  onProgress?.(`Facebook · ${q}`);
  await page.goto(`https://www.facebook.com/search/pages/?q=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await page.waitForSelector('[role="feed"], [role="main"] a[role="link"]', { timeout: 15000 }).catch(() => {});
  for (let i = 0; i < 4 && !shouldStop(); i++) { await page.mouse.wheel(0, 1800); await pause(1100, 1900); }
  const cards = await page.$$eval('[role="main"] a[href*="facebook.com/"]', (as) => as.map((a) => {
    let card = a;
    for (let i = 0; i < 8 && card.parentElement; i++) { card = card.parentElement; if ((card.innerText || '').split('\n').length > 3) break; }
    return { href: a.href, name: (a.innerText || '').trim(), text: (card.innerText || '').slice(0, 400) };
  })).catch(() => []);
  const out = [];
  const seen = new Set();
  for (const c of cards) {
    const pageId = facebookPage(c.href.split('?')[0]);
    if (!pageId || !c.name || c.name.length < 2 || seen.has(pageId) || /^(search|hashtag|profile\.php$)/i.test(pageId)) continue;
    seen.add(pageId);
    const text = c.text.replace(c.name, '').replace(/\s*\n\s*/g, ' · ').trim();
    out.push({
      source: 'facebook',
      source_id: `facebook:${pageId.toLowerCase()}`,
      name: c.name,
      facebook: pageId,
      profile_url: `https://www.facebook.com/${pageId}`,
      snippet: text.slice(0, 400),
      mentions_whatsapp: mentionsWhatsapp(text),
      ...siteFromText(text),
      ...phoneFields(text),
    });
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------- website check

/**
 * Open a saved business's own page and look for a website: the profile's links,
 * any address written in it, or text saying it sells online. Used for the ones a
 * search card couldn't tell (Facebook, search engines) before writing to them.
 * Returns { website, website_kind } or null if the page couldn't be read.
 */
export async function verifySite(lead) {
  if (lead.instagram) {
    const page = await pageFor('instagram', 'https://www.instagram.com/');
    const loaded = waitForGraphql(page, 'PolarisProfilePageContentQuery');
    await page.goto(`https://www.instagram.com/${lead.instagram}/`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    const u = (await loaded)?.data?.user;
    if (!u) return null;
    const bio = [u.category, u.biography].filter(Boolean).join(' · ');
    const v = siteOf([u.external_url, ...(u.bio_links || []).map((b) => b.url)], bio);
    return mentionsWebsite(bio) && v.website_kind !== 'real' ? { website: v.website || 'Lo dice en su perfil', website_kind: 'real' } : v;
  }
  if (lead.tiktok) {
    const page = await pageFor('tiktok', 'https://www.tiktok.com/');
    await page.goto(`https://www.tiktok.com/@${lead.tiktok}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    const d = await page.evaluate(() => {
      const el = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
      try { return JSON.parse(el.textContent).__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo || null; } catch { return null; }
    }).catch(() => null);
    if (!d) return null;
    const bio = d.user?.signature || '';
    const v = siteOf([d.user?.bioLink?.link], bio);
    return mentionsWebsite(bio) && v.website_kind !== 'real' ? { website: v.website || 'Lo dice en su perfil', website_kind: 'real' } : v;
  }
  if (lead.facebook) {
    const page = await pageFor('facebook', 'https://www.facebook.com/');
    await page.goto(`https://www.facebook.com/${lead.facebook}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.waitForSelector('[role="main"]', { timeout: 12000 }).catch(() => {});
    await pause(1500, 2500);
    const found = await page.evaluate(() => {
      const main = document.querySelector('[role="main"]') || document.body;
      const links = [...main.querySelectorAll('a[href]')].map((a) => {
        try {
          const u = new URL(a.href);
          // Facebook wraps outside links as l.facebook.com/l.php?u=<real address>
          const real = /^l\.facebook\.com$|^lm\.facebook\.com$/.test(u.hostname) ? new URL(u.searchParams.get('u') || '') : u;
          if (/facebook\.com$|fbcdn\.net$/.test(real.hostname)) return null;
          real.searchParams.delete('fbclid');
          return real.href;
        } catch { return null; }
      }).filter(Boolean);
      return { links, text: (main.innerText || '').slice(0, 4000) };
    }).catch(() => null);
    if (!found) return null;
    const v = siteOf(found.links, found.text);
    return mentionsWebsite(found.text) && v.website_kind !== 'real' ? { website: v.website || 'Lo dice en su página', website_kind: 'real' } : v;
  }
  return null;
}
