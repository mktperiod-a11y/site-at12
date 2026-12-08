// 로고 수집: 각 업체의 스토어 공식 앱 아이콘을 받아 src/logo/에 저장한다.
// 순서: App Store 아트워크(256px) → Google Play 대표 이미지(256px). 둘 다 없으면 글자 배지.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const vendors = JSON.parse(await readFile('data/vendors.json', 'utf8'));
await mkdir('src/logo', { recursive: true });
const got = {};
for (const v of vendors) {
  const tries = [];
  if (v.iosAppId) tries.push(async () => {
    const r = await (await fetch(`https://itunes.apple.com/lookup?id=${v.iosAppId}&country=kr`)).json();
    return r.results?.[0]?.artworkUrl512?.replace(/\/\d+x\d+bb\.\w+$/, '/256x256bb.png');
  });
  if (v.playId) tries.push(async () => {
    const h = await (await fetch(`https://play.google.com/store/apps/details?id=${v.playId}&hl=ko&gl=KR`)).text();
    return h.match(/og:image" content="([^"=]+)/)?.[1] + '=s256';
  });
  for (const t of tries) {
    try {
      const url = await t();
      if (!url || url.startsWith('undefined')) continue;
      const res = await fetch(url);
      if (!res.ok) continue;
      await writeFile(`src/logo/${v.id}.png`, Buffer.from(await res.arrayBuffer()));
      got[v.id] = url.includes('mzstatic') ? 'App Store' : 'Google Play';
      break;
    } catch {}
  }
  console.log(v.id, got[v.id] || '없음(글자 배지)');
}
await writeFile('data/logos.json', JSON.stringify(got, null, 1) + '\n');
