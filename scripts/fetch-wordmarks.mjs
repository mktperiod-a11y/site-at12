// 업체 가로 로고(data/wordmarks.json의 원본 주소)를 받아 src/wordmark/<id>.png로 저장한다.
// 로고 그림은 자르거나 늘리지 않는다. 그림 바깥의 빈 여백(투명·흰색)만 덜어 내고 2px 여유를 남긴다.
// 브라우저 캔버스로 PNG에 다시 그려 메타데이터를 없앤다(GIF는 첫 장면).
// 로고를 바꿀 때만 로컬에서 돌린다(Playwright 필요). 결과 크기를 data/wordmarks.json의 size에 적는다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { strip } from './lib/strip.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = 'data/wordmarks.json';
const conf = JSON.parse(await readFile(file, 'utf8'));
await mkdir('src/wordmark', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
conf.size = {};
const failed = [];
for (const [id, url] of Object.entries(conf.src)) {
  try {
    const r = await fetch(url, { headers: { referer: new URL(url).origin + '/' }, signal: AbortSignal.timeout(20000) });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !type.startsWith('image/')) throw new Error(`응답 ${r.status} ${type}`);
    const dataUrl = `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
    const out = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const a = document.createElement('canvas');
      a.width = img.naturalWidth; a.height = img.naturalHeight;
      const ax = a.getContext('2d');
      ax.drawImage(img, 0, 0);
      const d = ax.getImageData(0, 0, a.width, a.height).data;
      let x0 = a.width, y0 = a.height, x1 = -1, y1 = -1;
      for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
        const k = (y * a.width + x) * 4;
        if (d[k + 3] > 16 && (d[k] < 245 || d[k + 1] < 245 || d[k + 2] < 245)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = a.width - 1; y1 = a.height - 1; }
      x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(a.width - 1, x1 + 2); y1 = Math.min(a.height - 1, y1 + 2);
      const c = document.createElement('canvas');
      c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
      c.getContext('2d').drawImage(a, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      return { w: c.width, h: c.height, png: c.toDataURL('image/png').split(',')[1] };
    }, dataUrl);
    await writeFile(`src/wordmark/${id}.png`, strip(Buffer.from(out.png, 'base64')));
    conf.size[id] = [out.w, out.h];
  } catch (e) { failed.push(`${id}: ${e.message}`); }
}
await browser.close();
await writeFile(file, JSON.stringify(conf, null, 1) + '\n');
console.log(failed.length ? `실패: ${failed.join(', ')}` : `가로 로고 ${Object.keys(conf.size).length}개 저장`);
