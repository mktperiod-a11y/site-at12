// 스토어 공개 정보를 data/stores.json 하나에 모은다.
// 아이폰: App Store 조회 API(한국) / 안드로이드: Google Play 공개 앱 페이지(한국)
// 가져오지 못한 값은 지난 값을 그대로 두고 실패 목록에 적는다.
import { readFile, writeFile } from 'node:fs/promises';

const load = (f, fallback) => readFile(f, 'utf8').then(JSON.parse, () => fallback);
const vendors = await load('data/vendors.json', []);
const old = await load('data/stores.json', { ios: {}, play: {} });
const day = new Date().toISOString().slice(0, 10);
const out = { collectedAt: day, ios: { ...old.ios }, play: { ...old.play }, failed: [] };
const round2 = (x) => Math.round(x * 100) / 100;

async function appStore(id) {
  const r = await fetch(`https://itunes.apple.com/lookup?id=${id}&country=kr`);
  if (!r.ok) throw new Error(`응답 ${r.status}`);
  const app = (await r.json()).results?.[0];
  if (!app) throw new Error('앱 없음');
  return {
    rating: round2(app.averageUserRating ?? 0),
    ratingCount: app.userRatingCount ?? 0,
    updated: app.currentVersionReleaseDate?.slice(0, 10) ?? null,
    icon: app.artworkUrl512 ?? null,
    seenAt: day,
  };
}

async function playStore(id) {
  const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}&hl=ko&gl=KR`;
  const r = await fetch(url, { headers: { 'accept-language': 'ko-KR' } });
  if (!r.ok) throw new Error(`응답 ${r.status}`);
  const page = await r.text();
  const pick = (re) => page.match(re)?.[1];
  const rating = Number(pick(/"ratingValue":"([\d.]+)"/));
  const installs = Number((pick(/"([\d,]+)\+"/) ?? '').replaceAll(',', ''));
  const d = page.match(/업데이트 날짜<\/div><div[^>]*>(\d{4})\. (\d{1,2})\. (\d{1,2})\./);
  if (!installs && !rating) throw new Error('값을 찾지 못함');
  return {
    rating: rating ? round2(rating) : null,
    ratingCount: Number(pick(/"ratingCount":"(\d+)"/) ?? 0),
    installs: installs || 0,
    updated: d ? [d[1], d[2].padStart(2, '0'), d[3].padStart(2, '0')].join('-') : null,
    icon: pick(/og:image" content="([^"]+)"/)?.replace(/=[^=/]*$/, '') ?? null,
    seenAt: day,
  };
}

for (const v of vendors) {
  for (const [store, id, get] of [['ios', v.iosAppId, appStore], ['play', v.playId, playStore]]) {
    if (!id) { delete out[store][v.id]; continue; }
    try { out[store][v.id] = await get(id); }
    catch (e) { out.failed.push(`${v.id}/${store}: ${e.message}`); }
  }
}
await writeFile('data/stores.json', JSON.stringify(out, null, 1) + '\n');
console.log(`스토어 확인 끝, 실패 ${out.failed.length}건${out.failed.length ? ': ' + out.failed.join(', ') : ''}`);
