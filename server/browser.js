// A real Edge browser that Dyzen drives in the background. It keeps its own
// profile in data/browser so the Instagram / TikTok / Facebook sessions the user
// starts once (by logging in themself in a visible window) stay saved.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = join(root, 'data', 'browser');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

const CHANNELS = [
  { channel: 'msedge', path: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
  { channel: 'chrome', path: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
];

let ctx = null;
let mode = null; // 'headless' | 'visible'
let opening = null;

async function launch(headless) {
  const pick = CHANNELS.find((c) => existsSync(c.path)) || CHANNELS[0];
  const context = await chromium.launchPersistentContext(PROFILE, {
    channel: pick.channel,
    headless,
    locale: 'es-AR',
    userAgent: UA,
    viewport: headless ? { width: 1280, height: 900 } : null,
    args: ['--disable-blink-features=AutomationControlled'],
  });
  context.on('close', () => { if (ctx === context) { ctx = null; mode = null; } });
  return context;
}

/** The shared background browser (opens it if needed). */
export async function getContext() {
  if (ctx && mode === 'headless') return ctx;
  if (ctx && mode === 'visible') throw Object.assign(new Error('Cerrá la ventana de conectar cuentas para empezar a buscar.'), { code: 'LOGIN_OPEN' });
  if (!opening) {
    opening = launch(true).then((c) => { ctx = c; mode = 'headless'; return c; }).finally(() => { opening = null; });
  }
  return opening;
}

/** Open a visible window so the user logs in themself. Dyzen never sees the password. */
export async function openLoginWindow() {
  if (ctx && mode === 'visible') return;
  if (ctx) { await ctx.close().catch(() => {}); ctx = null; }
  ctx = await launch(false);
  mode = 'visible';
  const pages = ctx.pages();
  const first = pages[0] || (await ctx.newPage());
  await first.goto('https://www.instagram.com/accounts/login/').catch(() => {});
  for (const url of ['https://www.tiktok.com/login', 'https://www.facebook.com/login']) {
    const p = await ctx.newPage();
    await p.goto(url).catch(() => {});
  }
  await first.bringToFront().catch(() => {});
}

export async function closeLoginWindow() {
  if (ctx && mode === 'visible') { await ctx.close().catch(() => {}); ctx = null; mode = null; }
}

/** The Instagram / TikTok / Facebook sessions saved in the user's Zen browser, as cookies. */
export function zenCookies() {
  const base = join(process.env.APPDATA || '', 'zen');
  const ini = readFileSync(join(base, 'profiles.ini'), 'utf8');
  const rel = ini.match(/^Default=(Profiles\/.+)$/m)?.[1] || ini.match(/^Path=(.+)$/m)?.[1];
  if (!rel) throw new Error('No encontré el perfil de Zen.');
  const src = join(base, rel, 'cookies.sqlite');
  const tmp = mkdtempSync(join(tmpdir(), 'dyzen-zen-'));
  try {
    for (const ext of ['', '-wal']) if (existsSync(src + ext)) copyFileSync(src + ext, join(tmp, 'cookies.sqlite' + ext));
    const db = new DatabaseSync(join(tmp, 'cookies.sqlite'));
    const rows = db.prepare(`SELECT name, value, host, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies
      WHERE host LIKE '%instagram.com' OR host LIKE '%tiktok.com' OR host LIKE '%facebook.com' OR host LIKE '%messenger.com'`).all();
    db.close();
    const sameSite = ['None', 'Lax', 'Strict'];
    return rows.map((r) => {
      const exp = Number(r.expiry);
      const ss = sameSite[r.sameSite] || 'Lax';
      return {
        name: r.name, value: r.value, domain: r.host, path: r.path || '/',
        expires: exp > 1e11 ? Math.floor(exp / 1000) : exp,
        secure: !!r.isSecure || ss === 'None', httpOnly: !!r.isHttpOnly, sameSite: ss,
      };
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Copy the Instagram / TikTok / Facebook cookies from the user's Zen browser into
 * Dyzen's profile, for when they log in there instead of in the Edge window.
 */
export async function importFromZen() {
  const cookies = zenCookies();
  if (!cookies.length) throw new Error('Zen no tiene sesiones de Instagram, TikTok ni Facebook.');
  const context = await getContext();
  await context.addCookies(cookies);
  return cookies.length;
}

/** Which networks have a saved session. */
export async function sessions() {
  let context = ctx;
  let temporary = false;
  if (!context) {
    if (!existsSync(PROFILE)) return { instagram: false, tiktok: false, facebook: false, loginOpen: false };
    context = await getContext();
  }
  const cookies = await context.cookies(['https://www.instagram.com', 'https://www.tiktok.com', 'https://www.facebook.com']);
  const has = (domain, name) => cookies.some((c) => c.domain.includes(domain) && c.name === name && c.value);
  const out = {
    instagram: has('instagram.com', 'sessionid'),
    tiktok: has('tiktok.com', 'sessionid'),
    facebook: has('facebook.com', 'c_user'),
    loginOpen: mode === 'visible',
  };
  if (temporary) await context.close();
  return out;
}

export async function newPage() {
  const context = await getContext();
  return context.newPage();
}

// Close the background browser with the server so its profile isn't left locked.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) {
  process.once(sig, async () => { await ctx?.close().catch(() => {}); process.exit(0); });
}
