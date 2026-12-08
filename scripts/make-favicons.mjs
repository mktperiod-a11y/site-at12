// src/favicon.svg 하나로 favicon.ico(16·32·48), favicon-192.png, apple-touch-icon.png(180, 모서리 없음)를 만든다.
// 심벌을 바꾼 뒤에만 로컬에서 돌린다. 브라우저 렌더링에 Playwright(전역 설치본)를 쓴다.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { strip } from './lib/strip.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const svg = await readFile('src/favicon.svg', 'utf8');
const square = svg.replace(/\s+rx="[\d.]+"/, '');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function render(markup, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
  return strip(await page.screenshot({ type: 'png', omitBackground: true }));
}
const icoSizes = [16, 32, 48];
const pngs = [];
for (const s of icoSizes) pngs.push(await render(svg, s));
await writeFile('src/favicon-192.png', await render(svg, 192));
await writeFile('src/apple-touch-icon.png', await render(square, 180));
await browser.close();

// ICO: 머리 6바이트 + 항목 16바이트씩 + PNG 본문
const head = Buffer.alloc(6 + 16 * pngs.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
let offset = head.length;
pngs.forEach((p, i) => {
  const e = 6 + 16 * i, s = icoSizes[i];
  head.writeUInt8(s, e); head.writeUInt8(s, e + 1); head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(p.length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += p.length;
});
await writeFile('src/favicon.ico', Buffer.concat([head, ...pngs]));
console.log('파비콘 4종 생성');
