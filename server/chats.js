// Opening a chat from Dyzen on the PC, without piling up tabs:
// - WhatsApp: straight into the WhatsApp app, with the message already typed.
// - Instagram, TikTok, Facebook: one "Dyzen · chats" window with one tab per
//   network; each new chat replaces the last one in that same tab. The window
//   has its own profile (data/chats) and takes the sessions from Zen, so the
//   user doesn't log in again and the background search browser isn't touched.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { zenCookies } from './browser.js';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = join(root, 'data', 'chats');
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'];

/** Which network a link belongs to, or null if it isn't a chat or profile link. */
export function chatNetwork(href) {
  let host;
  try { host = new URL(href).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
  if (['wa.me', 'api.whatsapp.com', 'web.whatsapp.com'].includes(host)) return 'whatsapp';
  if (['ig.me', 'instagram.com'].includes(host)) return 'instagram';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  if (['m.me', 'facebook.com', 'm.facebook.com', 'messenger.com'].includes(host)) return 'facebook';
  return null;
}

/* ── WhatsApp ── */

let hasWhatsappApp = null;
async function whatsappApp() {
  if (hasWhatsappApp !== null) return hasWhatsappApp;
  const found = async (key) => run('reg.exe', ['query', key], { windowsHide: true }).then(() => true, () => false);
  hasWhatsappApp = (await found('HKCU\\Software\\Classes\\whatsapp')) || (await found('HKCR\\whatsapp'));
  return hasWhatsappApp;
}

/** wa.me/<phone>?text=… → the phone and text. */
function waParts(href) {
  const u = new URL(href);
  const phone = (u.pathname.match(/\d{8,}/)?.[0]) || u.searchParams.get('phone') || '';
  return { phone, text: u.searchParams.get('text') || '' };
}

/* ── The chats window ── */

let ctx = null;
let opening = null;
const tabs = {};

async function chatsWindow() {
  if (ctx) return ctx;
  if (!opening) {
    opening = (async () => {
      const exe = EDGE.find((p) => existsSync(p));
      const c = await chromium.launchPersistentContext(PROFILE, {
        ...(exe ? { executablePath: exe } : { channel: 'msedge' }),
        headless: false,
        locale: 'es-AR',
        viewport: null,
        args: ['--window-size=1100,860', '--no-first-run'],
        ignoreDefaultArgs: ['--enable-automation', '--no-sandbox'],
      });
      // Edge brings back the last session's tabs: start from a single empty one.
      const [first, ...rest] = c.pages();
      for (const p of rest) await p.close().catch(() => {});
      if (first) await first.goto('about:blank').catch(() => {});
      // Bring the sessions over from Zen each time the window opens (they may have changed).
      try { await c.addCookies(zenCookies()); } catch { /* no Zen: log in in the window once */ }
      c.on('close', () => { ctx = null; for (const k of Object.keys(tabs)) delete tabs[k]; });
      ctx = c;
      return c;
    })().finally(() => { opening = null; });
  }
  return opening;
}

async function tabFor(network) {
  const c = await chatsWindow();
  let page = tabs[network];
  if (!page || page.isClosed()) {
    // The window opens with one empty tab: use it for the first network.
    const blank = c.pages().find((p) => p.url() === 'about:blank' && !Object.values(tabs).includes(p));
    page = blank || (await c.newPage());
    tabs[network] = page;
  }
  return page;
}

/** Open a chat or profile link without a new tab. Returns how it was opened. */
export async function openChat(href) {
  const network = chatNetwork(href);
  if (network === 'whatsapp') {
    const { phone, text } = waParts(href);
    if (await whatsappApp()) {
      const url = `whatsapp://send?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}`;
      // Through the protocol handler: no shell, so & and line breaks in the text stay intact.
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return 'app';
    }
    href = `https://web.whatsapp.com/send?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}`;
  }
  const page = await tabFor(network || 'otro');
  await page.bringToFront().catch(() => {});
  // ig.me answers bots with an error: go to the profile and press its message button.
  const igUser = network === 'instagram' && href.match(/ig\.me\/m\/([\w.]+)/i)?.[1];
  await page.goto(igUser ? `https://www.instagram.com/${igUser}/` : href, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  if (igUser) {
    const button = page.getByRole('button', { name: /^(enviar mensaje|mensaje|message)$/i }).first();
    await button.click({ timeout: 12000 }).catch(() => { /* the profile stays open: one tap away */ });
  }
  return 'ventana';
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.once(sig, () => { ctx?.close().catch(() => {}); });
