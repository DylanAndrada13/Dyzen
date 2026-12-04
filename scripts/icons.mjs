// Renders every PNG size the PWA needs, with the same Edge that Dyzen already drives.
// If web/public/brand/logo-source.(webp|png|jpg) exists, that artwork is the icon
// (cropped to its glowing tile); otherwise it draws the hexagonal D below.
// Run: node scripts/icons.mjs
import { chromium } from 'playwright-core';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const brand = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'brand');

// The hexagonal D, same geometry as logo-d.svg (box x 15–406, y 13–504).
const D = `
  <path stroke="url(#fade)" d="M15 105 L178 13 L406 148 L406 346 L129 504 L129 435"/>
  <path stroke="url(#fade)" d="M15 105 L121 152 L121 345 L15 406 Z"/>
  <path stroke="#ff2a4a" d="M127 348 L127 152 L302 247 L302 328"/>
  <path fill="url(#facet)" stroke="none" d="M127 348 L302 247 L302 328 L129 435 Z"/>`;

/** scale: how big the D sits on the 1024 tile (maskable icons need it smaller). */
function iconSvg(scale) {
  const tx = 512 - 210.5 * scale;
  const ty = 512 - 258.5 * scale + 6; // a hair low: the D's weight sits high
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.46" r="0.72">
      <stop offset="0" stop-color="#1c0a0d"/>
      <stop offset="0.55" stop-color="#0d0606"/>
      <stop offset="1" stop-color="#050303"/>
    </radialGradient>
    <radialGradient id="halo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ff1f42" stop-opacity="0.22"/>
      <stop offset="1" stop-color="#ff1f42" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="facet" x1="0" y1="1" x2="1" y2="0">
      <stop offset="0" stop-color="#ff2447"/>
      <stop offset="1" stop-color="#6a0014"/>
    </linearGradient>
    <linearGradient id="fade" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#ff2a4a"/>
      <stop offset="0.68" stop-color="#ff2a4a"/>
      <stop offset="1" stop-color="#7a3a44"/>
    </linearGradient>
    <filter id="glow" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="9" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <circle cx="512" cy="520" r="400" fill="url(#halo)"/>
  <g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${scale})" filter="url(#glow)"
     fill="none" stroke-width="15" stroke-linejoin="miter" stroke-linecap="square">${D}
  </g>
</svg>`;
}

const regular = iconSvg(1.2);
const maskable = iconSvg(1.0);

const OUT = [
  { file: 'icon-512.png', svg: regular, size: 512 },
  { file: 'icon-192.png', svg: regular, size: 192 },
  { file: 'apple-touch-icon.png', svg: regular, size: 180 },
  { file: 'icon-maskable-512.png', svg: maskable, size: 512 },
  { file: 'icon-maskable-192.png', svg: maskable, size: 192 },
  { file: 'favicon-32.png', svg: regular, size: 32 },
];

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();

const source = ['webp', 'png', 'jpg'].map((e) => join(brand, `logo-source.${e}`)).find((f) => existsSync(f));
if (source) {
  const type = source.endsWith('png') ? 'png' : source.endsWith('jpg') ? 'jpeg' : 'webp';
  const dataUrl = `data:image/${type};base64,${readFileSync(source).toString('base64')}`;
  await page.setContent('<html><body style="margin:0;background:#000"></body></html>');
  const pngs = await page.evaluate(async ({ dataUrl, OUT }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const px = x.getImageData(0, 0, W, H).data;
    // The tile: everything brighter than the black backdrop.
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
      const k = (y * W + i) * 4;
      if (Math.max(px[k], px[k + 1], px[k + 2]) > 60) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    const side = Math.max(x1 - x0, y1 - y0);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const out = {};
    for (const o of OUT) {
      const maskable = o.file.includes('maskable');
      // Maskable (Android crops to a circle or squircle): only the swirl, full bleed.
      const crop = side * (maskable ? 0.74 : 1.0);
      const cv = Object.assign(document.createElement('canvas'), { width: o.size, height: o.size });
      const g = cv.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, o.size, o.size);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, cx - crop / 2, cy - crop / 2, crop, crop, 0, 0, o.size, o.size);
      out[o.file] = cv.toDataURL('image/png').split(',')[1];
    }
    return { out, box: [x0, y0, x1, y1] };
  }, { dataUrl, OUT });
  console.log('tile box', pngs.box);
  for (const [file, b64] of Object.entries(pngs.out)) { writeFileSync(join(brand, file), Buffer.from(b64, 'base64')); console.log('wrote', file); }
  await browser.close();
  process.exit(0);
}

writeFileSync(join(brand, 'icon.svg'), regular);
for (const { file, svg, size } of OUT) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:#050303">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: join(brand, file), omitBackground: false });
  console.log('wrote', file);
}
await browser.close();
