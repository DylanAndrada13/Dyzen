// Builds the Windows icon (web/public/brand/dyzen.ico) for the desktop shortcut:
// the swirl from logo-source on a rounded dark tile with a beveled border, on a
// transparent background (no black square around it), in every size Windows uses.
import { chromium } from 'playwright-core';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const brand = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'brand');
const source = ['webp', 'png', 'jpg'].map((e) => join(brand, `logo-source.${e}`)).find((f) => existsSync(f));
if (!source) throw new Error('Falta web/public/brand/logo-source.(webp|png|jpg)');
const type = source.endsWith('png') ? 'png' : source.endsWith('jpg') ? 'jpeg' : 'webp';
const dataUrl = `data:image/${type};base64,${readFileSync(source).toString('base64')}`;
const SIZES = [256, 128, 64, 48, 32, 24, 16];

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
const pngs = await page.evaluate(async ({ dataUrl, SIZES }) => {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const px = x.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
    const k = (y * W + i) * 4;
    if (Math.max(px[k], px[k + 1], px[k + 2]) > 60) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const side = Math.max(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  /** The icon at size S, drawn at 4x and scaled down for clean edges. */
  function draw(S) {
    const Z = S * 4;
    const cv = Object.assign(document.createElement('canvas'), { width: Z, height: Z });
    const g = cv.getContext('2d');
    const small = S <= 32;
    const pad = Z * (small ? 0.03 : 0.06);
    const t = Z - pad * 2;
    const r = t * 0.225;
    const bw = Math.max(Z * 0.022, small ? Z * 0.05 : 0); // border width

    // Soft shadow under the tile (only where there's room for it).
    if (!small) {
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = Z * 0.035; g.shadowOffsetY = Z * 0.012;
      rr(g, pad, pad, t, t, r); g.fillStyle = '#000'; g.fill();
      g.restore();
    }

    // Tile: deep red-black, a little lighter at the top.
    rr(g, pad, pad, t, t, r);
    const bg = g.createLinearGradient(0, pad, 0, pad + t);
    bg.addColorStop(0, '#1d0a0e'); bg.addColorStop(0.5, '#0c0507'); bg.addColorStop(1, '#050203');
    g.fillStyle = bg; g.fill();

    // The swirl, cropped from the artwork, inside the tile.
    g.save();
    rr(g, pad, pad, t, t, r); g.clip();
    const crop = side * 0.76;
    const inner = t * (small ? 0.96 : 0.8);
    // The swirl on its own layer, its square edges faded out so no box shows.
    const L = Object.assign(document.createElement('canvas'), { width: Math.round(inner), height: Math.round(inner) });
    const lg = L.getContext('2d');
    lg.imageSmoothingQuality = 'high';
    lg.drawImage(img, cx - crop / 2, cy - crop / 2, crop, crop, 0, 0, L.width, L.height);
    const fade = lg.createRadialGradient(L.width / 2, L.height / 2, L.width * 0.4, L.width / 2, L.height / 2, L.width * 0.5);
    fade.addColorStop(0, '#000'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    lg.globalCompositeOperation = 'destination-in';
    lg.fillStyle = fade; lg.fillRect(0, 0, L.width, L.height);
    g.globalCompositeOperation = 'lighter'; // black of the artwork disappears into the tile
    g.drawImage(L, pad + (t - inner) / 2, pad + (t - inner) / 2);
    g.globalCompositeOperation = 'source-over';
    // Glass sheen at the top.
    const sheen = g.createLinearGradient(0, pad, 0, pad + t * 0.5);
    sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen; g.fillRect(pad, pad, t, t * 0.5);
    g.restore();

    // Border: a dark outer line so it reads on light wallpapers, then a red-to-silver bevel.
    rr(g, pad + bw / 2, pad + bw / 2, t - bw, t - bw, r - bw / 2);
    const edge = g.createLinearGradient(pad, pad, pad + t, pad + t);
    edge.addColorStop(0, '#d9d4d6'); edge.addColorStop(0.35, '#ff3352'); edge.addColorStop(0.7, '#b0001e'); edge.addColorStop(1, '#ff2a48');
    g.lineWidth = bw; g.strokeStyle = edge; g.stroke();
    rr(g, pad, pad, t, t, r);
    g.lineWidth = Math.max(Z * 0.006, 2); g.strokeStyle = 'rgba(0,0,0,0.85)'; g.stroke();
    if (!small) {
      rr(g, pad + bw * 1.6, pad + bw * 1.6, t - bw * 3.2, t - bw * 3.2, r - bw * 1.6);
      g.lineWidth = Z * 0.004; g.strokeStyle = 'rgba(255,255,255,0.10)'; g.stroke();
    }

    const out = Object.assign(document.createElement('canvas'), { width: S, height: S });
    const o = out.getContext('2d');
    o.imageSmoothingQuality = 'high';
    // Halve in steps: sharper than one big jump.
    let src = cv;
    for (let s = Z / 2; s >= S; s /= 2) {
      const step = Object.assign(document.createElement('canvas'), { width: s, height: s });
      const sg = step.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(src, 0, 0, s, s);
      src = step;
    }
    o.drawImage(src, 0, 0, S, S);
    return out.toDataURL('image/png').split(',')[1];
  }
  return Object.fromEntries(SIZES.map((S) => [S, draw(S)]));
}, { dataUrl, SIZES });
await browser.close();

// ICO with PNG entries (Windows Vista and later read them at every size).
const imgs = SIZES.map((s) => ({ s, buf: Buffer.from(pngs[s], 'base64') }));
const head = Buffer.alloc(6 + 16 * imgs.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);
let offset = head.length;
imgs.forEach(({ s, buf }, i) => {
  const e = 6 + i * 16;
  head.writeUInt8(s >= 256 ? 0 : s, e); head.writeUInt8(s >= 256 ? 0 : s, e + 1);
  head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(buf.length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += buf.length;
});
writeFileSync(join(brand, 'dyzen.ico'), Buffer.concat([head, ...imgs.map((i) => i.buf)]));
console.log('wrote dyzen.ico', SIZES.join(','));
