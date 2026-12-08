// 업체 홈페이지(PC·모바일) 첫 화면에서 고객센터·결제 방식·로그인 방식을 확인해 data/sites.json에 기록한다.
// 접속에 실패하면 지난 기록을 유지하고, 읽을 내용이 없으면(스크립트로만 그리는 화면) "확인 못 함"으로 둔다.
import { readFile, writeFile } from 'node:fs/promises';
import { decode, toText, support, features } from './lib/extract.mjs';

const read = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };
const vendors = await read('data/vendors.json', []);
const prev = (await read('data/sites.json', { sites: {} })).sites;
const today = new Date().toISOString().slice(0, 10);
const UA = {
  pc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  m: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
};
const sites = {};
for (const v of vendors) {
  let text = '', reached = 0;
  for (const [k, url] of [['pc', v.url], ['m', v.mobileUrl]]) {
    if (!url) continue;
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA[k], 'accept-language': 'ko-KR' }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text += ' || ' + toText(decode(Buffer.from(await res.arrayBuffer()), res.headers.get('content-type') || ''));
      reached++;
    } catch (e) { console.warn(`${v.id} ${k}: ${e.message}`); }
  }
  if (!reached) { if (prev[v.id]) sites[v.id] = prev[v.id]; console.warn(`${v.id}: 접속 실패, 지난 기록 유지`); continue; }
  const readable = text.length > 400;
  sites[v.id] = readable
    ? { readable, support: support(text), features: features(text), checkedAt: today }
    : { readable, support: null, features: null, checkedAt: today };
  console.log(v.id, readable ? '확인' : '읽을 내용 없음');
}
await writeFile('data/sites.json', JSON.stringify({ checkedAt: today, source: '업체 홈페이지 PC·모바일 첫 화면', sites }, null, 1) + '\n');
