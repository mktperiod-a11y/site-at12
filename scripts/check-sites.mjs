// 업체 홈페이지(PC·모바일) 첫 화면에서 고객센터·결제 방식·로그인 방식을 확인해 data/sites.json에 기록한다.
// 접속에 실패하거나 점검 등으로 정보가 비어 보이면 지난 기록을 유지하고(lib/extract.mjs carry), 끝내 읽을 내용이 없으면 "확인 못 함"으로 둔다.
import { readFile, writeFile } from 'node:fs/promises';
import { decode, toText, support, features, carry } from './lib/extract.mjs';

const read = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };
const vendors = await read('data/vendors.json', []);
const prev = (await read('data/sites.json', { sites: {} })).sites;
const today = new Date().toISOString().slice(0, 10);
const UA = {
  pc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  m: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
};
// 첫 화면이 프레임이나 단순 이동 스크립트뿐이면 실제 내용이 있는 주소를 따라간다(최대 3번).
// 쿠키를 받아야 내용을 주는 곳이 있어 같은 업체 안에서는 쿠키를 이어서 보낸다.
const nextUrl = (html, base) => {
  const m = html.match(/top\.location\.href\s*=\s*["'](\/[^"']+)["']/)
    || html.match(/<frame[^>]+src=["']([^"']+)["']/i)
    || html.match(/(?:top\.|window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i);
  try { return m ? new URL(m[1], base).href : null; } catch { return null; }
};
async function grab(url, ua) {
  const jar = new Map();
  let html = '', at = url;
  for (let hop = 0; hop < 4 && at; hop++) {
    const res = await fetch(at, {
      headers: { 'user-agent': ua, 'accept-language': 'ko-KR', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1)); }
    html = decode(Buffer.from(await res.arrayBuffer()), res.headers.get('content-type') || '');
    if (toText(html).length > 400) return html;
    const next = nextUrl(html, res.url);
    at = next === res.url && hop > 1 ? null : next;
  }
  return html;
}

const sites = {};
for (const v of vendors) {
  let text = '', raw = '', reached = 0;
  for (const [k, url] of [['pc', v.url], ['m', v.mobileUrl]]) {
    if (!url) continue;
    try {
      const html = await grab(url, UA[k]);
      raw += html;
      text += ' || ' + toText(html);
      reached++;
    } catch (e) { console.warn(`${v.id} ${k}: ${e.message}`); }
  }
  if (!reached) { if (prev[v.id]) sites[v.id] = prev[v.id]; console.warn(`${v.id}: 접속 실패, 지난 기록 유지`); continue; }
  const readable = text.length > 400;
  const fresh = readable
    ? { readable, support: support(text), features: features(text, raw), checkedAt: today }
    : { readable, support: null, features: null, checkedAt: today };
  sites[v.id] = carry(prev[v.id], fresh, today);
  console.log(v.id, sites[v.id].keptFrom ? `정보가 비어 보여 지난 기록 유지(${sites[v.id].keptFrom})` : readable ? '확인' : '읽을 내용 없음');
}
await writeFile('data/sites.json', JSON.stringify({ checkedAt: today, source: '업체 홈페이지 PC·모바일 첫 화면', sites }, null, 1) + '\n');
