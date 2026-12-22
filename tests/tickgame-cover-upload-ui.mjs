import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_URL || 'playwright');
const { outputFiles } = await build({
  entryPoints: ['lib/tickgame-cover-upload.ts'], bundle: true,
  format: 'iife', globalName: 'coverTools', write: false,
});
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  const checks = await page.evaluate(async () => {
    const { prepareGameCover } = globalThis.coverTools;
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    // A transparent corner and a detailed image with reproducible colours.
    for (let y = 0; y < 1080; y += 4) for (let x = 80; x < 1920; x += 4) {
      ctx.fillStyle = 'rgb(' + [x * y % 251, (y * 5 + x) % 255, x % 255].join(',') + ')';
      ctx.fillRect(x, y, 4, 4);
    }
    const make = async type => new File([await new Promise(resolve => canvas.toBlob(resolve, type, 0.95))], 'cover', { type });
    const png = await make('image/png');
    const jpeg = await make('image/jpeg');
    const results = {};
    for (const original of [png, jpeg]) {
      const result = await prepareGameCover(original);
      const image = await createImageBitmap(result);
      results[original.type] = result.size < original.size && result.type === 'image/webp' &&
        image.width === 960 && image.height === 540;
      if (original === png) {
        ctx.clearRect(0, 0, 1920, 1080);
        ctx.drawImage(image, 0, 0);
        results.transparency = ctx.getImageData(0, 0, 1, 1).data[3] === 0;
      }
      image.close();
    }
    const unchanged = async file => (await prepareGameCover(file)) === file;
    results.small = await unchanged(new File([png.slice(0, 1200)], 'small.png'));
    results.invalid = await unchanged(new File([new Uint8Array(100000)], 'invalid.jpg'));
    results.oversize = await unchanged(new File([png, new Uint8Array(5242881)], 'large.png'));
    const decoder = globalThis.createImageBitmap;
    globalThis.createImageBitmap = undefined;
    results.noDecoder = await unchanged(png);
    let decoded = false;
    globalThis.createImageBitmap = () => { decoded = true; throw new Error('decode failed'); };
    const apng = new File([png.slice(0, 33), new Uint8Array(4), 'acTL', new Uint8Array(4), png.slice(33)], 'animated.png');
    const webp = new File(['RIFF0000WEBPVP8X0000', new Uint8Array([2]), new Uint8Array(90000)], 'animated.webp');
    results.animations = await unchanged(apng) && await unchanged(webp) && !decoded;
    results.decodeFailure = await unchanged(png) && decoded;
    globalThis.createImageBitmap = decoder;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob(['unsupported'], {type: 'image/png'}));
    results.noWebp = await unchanged(png);
    HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob([png], {type: 'image/webp'}));
    results.notSmaller = await unchanged(png);
    HTMLCanvasElement.prototype.toBlob = encode;
    return results;
  });
  for (const [name, passed] of Object.entries(checks)) assert.ok(passed, name);
  console.log('TickGame browser cover checks', Object.keys(checks).length);
} finally {
  await browser.close();
}
