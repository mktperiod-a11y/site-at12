// 업체 이름의 구글 검색 관심도(한국, 최근 3개월)를 data/trends.json에 모은다.
// 구글 트렌드는 한 번에 5개까지만 견줄 수 있어, 기준 업체 하나를 매번 끼워 넣고 그 업체를 100으로 맞춘다.
// 공식 API가 아니라 자주 막힌다: 받지 못한 업체는 지난 값을 그대로 두고, 전부 실패해도 수집을 멈추지 않는다.
// 검색어는 업체 이름뿐이다. 자료 제목 같은 콘텐츠 검색어는 넣지 않는다.
import { readFile, writeFile } from 'node:fs/promises';
import { mergeTrends } from './lib/trends.mjs';

const load = (f, d) => readFile(f, 'utf8').then(JSON.parse, () => d);
const vendors = await load('data/vendors.json', []);
const old = await load('data/trends.json', { values: {} });
const day = new Date().toISOString().slice(0, 10);
const ANCHOR = old.anchor || vendors[0].id;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const jar = new Map();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'ko-KR,ko', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, signal: AbortSignal.timeout(20000) });
  for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1)); }
  if (!r.ok) throw new Error(`응답 ${r.status}`);
  const t = await r.text();
  return t.includes('{') ? JSON.parse(t.slice(t.indexOf('{'))) : null;
}
async function compare(names) {
  const req = { comparisonItem: names.map((keyword) => ({ keyword, geo: 'KR', time: 'today 3-m' })), category: 0, property: '' };
  const ex = await get('https://trends.google.com/trends/api/explore?hl=ko&tz=-540&req=' + encodeURIComponent(JSON.stringify(req)));
  const w = ex.widgets.find((x) => x.id === 'TIMESERIES');
  const d = (await get('https://trends.google.com/trends/api/widgetdata/multiline?hl=ko&tz=-540&req=' + encodeURIComponent(JSON.stringify(w.request)) + '&token=' + w.token)).default;
  // 날마다의 값을 직접 평균 낸다(구글이 주는 평균은 정수로 깎여 작은 값이 0이 된다)
  return names.map((_, i) => d.timelineData.reduce((s, p) => s + p.value[i], 0) / d.timelineData.length);
}

const anchor = vendors.find((v) => v.id === ANCHOR);
const rest = vendors.filter((v) => v.id !== ANCHOR);
try { await fetch('https://trends.google.com/trends/?geo=KR', { headers: { 'user-agent': UA } }).then((r) => { for (const c of r.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i).trim(), kv.slice(i + 1)); } }); } catch { /* 쿠키 없이도 시도 */ }
const groups = [];
for (let i = 0; i < rest.length; i += 4) {
  const group = rest.slice(i, i + 4);
  const ids = [ANCHOR, ...group.map((v) => v.id)];
  try { groups.push({ ids, avg: await compare([anchor.name, ...group.map((v) => v.name)]) }); }
  catch (e) { groups.push({ ids, error: e.message }); }
  await wait(2500);
}
const { out, got } = mergeTrends(old, groups, day, ANCHOR);
await writeFile('data/trends.json', JSON.stringify(out, null, 1) + '\n');
console.log(`검색 관심도: 새로 받음 ${got}곳, 지난 값 유지 ${rest.length - got}곳` + (out.failed.length ? ` (${out.failed.join(' / ')})` : ''));
