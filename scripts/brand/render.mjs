// Canonical raster generator for the SnapKey Advanced brand mark.
// One staircase path drives every output, so the app icon, favicon PNG and tray
// icons stay identical. Rasterization is done by Chromium (full SVG/mask support);
// ICOs are encoded from raw canvas pixels as classic 32-bit BGRA entries.
//
// Usage: node scripts/brand/render.mjs
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const STEP = 'M7 22H13V16H19V10H25';
const ACCENT = '#15aee0';
const TRAY_OFF = '#787c84';

/** A filled rounded tile with the staircase knocked out, on a transparent ground. */
function tileSvg(fill) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <defs><mask id="s"><rect width="32" height="32" fill="#fff"/>
      <path d="${STEP}" fill="none" stroke="#000" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    </mask></defs>
    <rect x="1" y="1" width="30" height="30" rx="8.5" fill="${fill}" mask="url(#s)"/>
  </svg>`;
}

function write(path, buf) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buf);
}

/** Minimal classic ICO: 32-bit BGRA entries, one per size. */
function encodeIco(images) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  const bodies = [];
  let offset = 6 + dir.length;
  images.forEach((img, i) => {
    const { size, rgba } = img;
    const rowMask = Math.ceil(size / 32) * 4; // AND mask, padded to 32-bit rows
    const dib = Buffer.alloc(40 + size * size * 4 + rowMask * size);
    dib.writeUInt32LE(40, 0);
    dib.writeInt32LE(size, 4);
    dib.writeInt32LE(size * 2, 8); // height counts XOR + AND
    dib.writeUInt16LE(1, 12);
    dib.writeUInt16LE(32, 14);
    dib.writeUInt32LE(size * size * 4 + rowMask * size, 20);
    let p = 40;
    for (let y = size - 1; y >= 0; y--) {
      for (let x = 0; x < size; x++) {
        const s = (y * size + x) * 4;
        dib[p++] = rgba[s + 2];
        dib[p++] = rgba[s + 1];
        dib[p++] = rgba[s];
        dib[p++] = rgba[s + 3];
      }
    }
    // AND mask stays all-zero: the alpha channel carries transparency.
    const d = dir.subarray(i * 16);
    d.writeUInt8(size % 256, 0);
    d.writeUInt8(size % 256, 1);
    d.writeUInt16LE(1, 4);
    d.writeUInt16LE(32, 6);
    d.writeUInt32LE(dib.length, 8);
    d.writeUInt32LE(offset, 12);
    offset += dib.length;
    bodies.push(dib);
  });
  return Buffer.concat([head, dir, ...bodies]);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 });

/** Transparent PNG of an SVG at an exact pixel size. */
async function png(svg, size, path) {
  await page.setContent(
    `<style>*{margin:0}</style><div id="t" style="width:${size}px;height:${size}px">${svg}</div>` +
      `<style>#t svg{width:${size}px;height:${size}px;display:block}</style>`,
  );
  const buf = await page.locator('#t').screenshot({ omitBackground: true });
  write(path, buf);
}

/** Raw RGBA of an SVG rasterized at an exact pixel size, via a canvas. */
async function rgba(svg, size) {
  const data = await page.evaluate(
    async ({ svg, size }) => {
      const url = 'data:image/svg+xml;base64,' + btoa(svg);
      const img = new Image();
      img.width = img.height = size;
      await new Promise((ok, no) => {
        img.onload = ok;
        img.onerror = no;
        img.src = url;
      });
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      return [...ctx.getImageData(0, 0, size, size).data];
    },
    { svg, size },
  );
  return Uint8ClampedArray.from(data);
}

async function ico(svg, sizes, path) {
  const images = [];
  for (const size of sizes) images.push({ size, rgba: await rgba(svg, size) });
  write(path, encodeIco(images));
}

const appTile = tileSvg(ACCENT);

// High-res source for `pnpm tauri icon`.
await png(appTile, 1024, 'scripts/brand/icon-1024.png');
// README header + in-app png fallback.
await png(appTile, 512, 'appicon.png');
await png(appTile, 512, 'public/appicon.png');
// Tray icons: accent when running, muted when stopped.
await ico(appTile, [16, 20, 24, 32, 48], 'src-tauri/icons/tray-on.ico');
await ico(tileSvg(TRAY_OFF), [16, 20, 24, 32, 48], 'src-tauri/icons/tray-off.ico');

await browser.close();
console.log('brand raster written');
