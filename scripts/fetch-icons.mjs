// 업체 앱 아이콘을 src/icon/<id>.png(또는 .jpg)로 받는다. 메타데이터는 지우고 저장한다.
// 순서: App Store 아트워크 192px → Google Play 대표 이미지 192px. 둘 다 없으면 화면에 이니셜이 나온다.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { strip, kind } from './lib/strip.mjs';

const vendors = JSON.parse(await readFile('data/vendors.json', 'utf8'));
const stores = JSON.parse(await readFile('data/stores.json', 'utf8'));
await mkdir('src/icon', { recursive: true });
// 업체에 iconFrom: "play"가 있으면 Google Play 이미지를 먼저 쓴다(App Store 아트워크에 띠·여백이 들어간 곳).
const sources = (v) => {
  const list = [
    stores.ios[v.id]?.icon?.replace(/\/[^/]+$/, '/192x192bb.png'),
    stores.play[v.id]?.icon && `${stores.play[v.id].icon}=s192`,
  ];
  return (v.iconFrom === 'play' ? list.reverse() : list).filter(Boolean);
};

const missing = [];
for (const v of vendors) {
  let saved = false;
  for (const src of sources(v)) {
    try {
      const r = await fetch(src, { headers: { accept: 'image/png,image/jpeg' } });
      if (!r.ok) continue;
      const raw = Buffer.from(await r.arrayBuffer());
      const ext = kind(raw);
      if (!ext) continue;
      for (const e of ['png', 'jpg']) await rm(`src/icon/${v.id}.${e}`, { force: true });
      await writeFile(`src/icon/${v.id}.${ext}`, strip(raw));
      saved = true;
      break;
    } catch {}
  }
  if (!saved) missing.push(v.id);
}
console.log(missing.length ? `아이콘 없음: ${missing.join(', ')}` : '아이콘 모두 받음');
