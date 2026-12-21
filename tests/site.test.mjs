import { test } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { support, features, netHours, toText } from '../scripts/lib/extract.mjs';
import { support as supportScore, app, popular, notice } from '../scripts/lib/score.mjs';
import { mergeTrends } from '../scripts/lib/trends.mjs';

test('고객센터 번호·시간·점심을 읽는다', () => {
  const s = support('고객센터 1599-6227 상담시간 : 10:00~18:00 점심시간 : 12:30~13:30 주말 및 공휴일 휴무');
  assert.deepStrictEqual(s, { phone: '1599-6227', hours: [10, 18], lunch: [12.5, 13.5], weekdayOnly: true });
  assert.strictEqual(netHours(s), 7);
});

test('오전·오후 표기와 저작권 책임자 번호를 구분한다', () => {
  const s = support('저작권 책임자 02-111-2222 고객센터 (080-800-1020) 평일 오전 10시 ~ 오후 6시');
  assert.strictEqual(s.phone, '080-800-1020');
  assert.deepStrictEqual(s.hours, [10, 18]);
});

test('고객상담실 표기도 읽는다', () => {
  const s = support('고객상담실 - 080-8282-580 - 상담시간 평일 오전9시부터 오후 6시까지');
  assert.strictEqual(s.phone, '080-8282-580');
  assert.deepStrictEqual(s.hours, [9, 18]);
});

test('서비스 항목만 본다', () => {
  const f = features('포인트 충전 정액제 충전 카카오로 시작하기 (1:1 문의 24시간 운영)');
  assert.ok(f.flatRate && f.snsLogin && f.online24 && !f.autoPay && !f.phoneLogin);
});

test('읽지 못한 홈페이지는 고객센터 순위에서 빠진다', () => {
  assert.strictEqual(supportScore({ site: { readable: false } }), null);
});

test('평가가 적은 앱은 보정된다', () => {
  const ref = '2026-01-02';
  const few = app({ ios: { rating: 5, ratingCount: 2, updated: '2026-01-01' } }, ref).total;
  const many = app({ ios: { rating: 4.5, ratingCount: 5000, updated: '2026-01-01' } }, ref).total;
  assert.ok(many > few);
});

const walk = (d) => readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const ex = JSON.parse(readFileSync('data/excluded.json', 'utf8'));
const banned = [...ex.names, ...ex.ids, ...ex.domains];

test('빌드 결과: 제외 업체 문자열 없음, 링크가 실제 파일로 이어짐, 파비콘 4종 연결', () => {
  execFileSync('node', ['scripts/build.mjs', '--base-url', 'https://example.invalid/p']);
  const files = walk('_site');
  for (const icon of ['favicon.ico', 'favicon.svg', 'favicon-192.png', 'apple-touch-icon.png']) {
    assert.ok(existsSync(`_site/${icon}`), `${icon} 없음`);
  }
  for (const f of files) {
    const at = f.slice(6);
    for (const b of banned) assert.ok(!at.includes(b), `파일 이름에 제외 업체: ${at}`);
    if (!/\.(html|xml|txt|css)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    const found = banned.filter((b) => text.includes(b)).length;
    assert.strictEqual(found, 0, `${at}: 제외 업체 문자열 ${found}종`);
    if (!f.endsWith('.html')) continue;
    assert.ok(!/ style="/.test(text), `${at}: 인라인 style`);
    for (const rel of ['favicon.ico', 'favicon.svg', 'favicon-192.png', 'apple-touch-icon.png']) {
      assert.ok(text.includes(`href="/p/${rel}"`), `${at}: ${rel} 링크 없음`);
    }
    for (const [, href] of text.matchAll(/(?:href|src)="(\/[^"#]*)"/g)) {
      assert.ok(href.startsWith('/p/'), `${at}: 경로 접두사 ${href}`);
      const local = '_site' + href.slice(2);
      assert.ok(existsSync(local.endsWith('/') ? local + 'index.html' : local), `${at}: 끊긴 링크 ${href}`);
    }
  }
});

test('업체 목록과 자산에 제외 업체 없음', () => {
  const list = readFileSync('data/vendors.json', 'utf8');
  assert.strictEqual(banned.filter((b) => list.includes(b)).length, 0);
  for (const f of walk('src')) assert.ok(!banned.some((b) => f.includes(b)), `자산 파일 이름: ${f}`);
});

test('제외 업체를 업체 목록에 넣으면 빌드가 멈춘다', async () => {
  const { mkdtempSync, cpSync, writeFileSync } = await import('node:fs');
  const dir = mkdtempSync('/tmp/excl-');
  for (const d of ['data', 'scripts', 'src']) cpSync(d, `${dir}/${d}`, { recursive: true });
  const v = JSON.parse(readFileSync('data/vendors.json', 'utf8'));
  v.push({ id: ex.ids[0], name: 'x', url: 'https://example.invalid/' });
  writeFileSync(`${dir}/data/vendors.json`, JSON.stringify(v));
  assert.throws(() => execFileSync('node', ['scripts/build.mjs'], { cwd: dir, stdio: 'pipe' }));
});

test('아이콘뿐인 SNS 로그인, 그림 메뉴의 대체 글, 다른 이름의 정액제·자동결제를 알아본다', () => {
  const icon = '<a href="/auth/kakao"><img src="/img/k.png" alt=""></a>';
  assert.equal(features(toText(icon), icon).snsLogin, true);
  assert.equal(features('카카오톡 상담 채널 안내', '<a href="https://pf.kakao.com/_abc">상담</a>').snsLogin, false);
  assert.equal(features(toText('<img src="m.gif" alt="정액관">')).flatRate, true);
  assert.equal(features('30일 자유이용권 자동연장 할인').flatRate, true);
  assert.equal(features('30일 자유이용권 자동연장 할인').autoPay, true);
  assert.equal(features('이용권 무제한 이벤트').flatRate, false);
});

test('검색 관심도: 못 받은 업체는 지난 값을 그대로 둔다', () => {
  const old = { collectedAt: '2026-12-01', values: { a: { index: 100, seenAt: '2026-12-01' }, b: { index: 40, seenAt: '2026-12-01' }, c: { index: 7, seenAt: '2026-12-01' } } };
  const { out, got } = mergeTrends(old, [{ ids: ['a', 'b'], avg: [50, 10] }, { ids: ['a', 'c'], error: '응답 429' }], '2026-12-08', 'a');
  assert.strictEqual(got, 1);
  assert.deepStrictEqual(out.values.b, { index: 20, seenAt: '2026-12-08' });
  assert.deepStrictEqual(out.values.c, { index: 7, seenAt: '2026-12-01' });
  assert.strictEqual(out.failed.length, 1);
  const all = mergeTrends(old, [{ ids: ['a', 'b'], error: 'x' }, { ids: ['a', 'c'], avg: [0, 3] }], '2026-12-08', 'a');
  assert.deepStrictEqual(all.out.values, old.values);
  assert.strictEqual(all.out.collectedAt, '2026-12-01');
});

test('이용자 인기: 설치 수와 검색 관심도만 본다', () => {
  assert.strictEqual(popular({}), null);
  assert.strictEqual(popular({ play: { installs: 1000000 }, trend: 100 }).total, 100);
  assert.deepStrictEqual(popular({ trend: 25 }), { total: 25, installs: 0, search: 25 });
  assert.ok(popular({ play: { installs: 500000 }, trend: 10 }).total > popular({ play: { installs: 50000 }, trend: 10 }).total);
});

test('스크립트는 앱 평점 순위에만, 우리 파일 하나만 허용', () => {
  execFileSync('node', ['scripts/build.mjs', '--base-url', 'https://example.invalid/p']);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.html') ? [`${d}/${e.name}`] : []));
  for (const f of walk('_site')) {
    const html = readFileSync(f, 'utf8');
    const tags = (html.match(/<script(?![^>]*application\/ld\+json)[^>]*>/g) || []);
    if (f === '_site/app/index.html') {
      assert.deepStrictEqual(tags, ['<script src="/p/app-link.js" defer>'], f);
      assert.ok(html.includes("script-src 'self'"), f);
    } else {
      assert.deepStrictEqual(tags, [], f);
      assert.ok(!html.includes('script-src'), f);
    }
    assert.ok(!/\son[a-z]+=/.test(html.replace(/content="[^"]*"/g, '')), `${f}: 인라인 이벤트 없음`);
  }
  const js = readFileSync('src/app-link.js', 'utf8');
  assert.ok(!/fetch|XMLHttpRequest|sendBeacon|cookie|localStorage|eval|import/.test(js), '저장·전송 코드 없음');
});

test('고객응대 점수의 마지막 항목은 공지 최신성으로 본다', () => {
  assert.strictEqual(notice({ latest: '2026-12-01', seenAt: '2026-12-09' }), 25);
  assert.strictEqual(notice({ latest: '2026-10-20', seenAt: '2026-12-09' }), 15);
  assert.strictEqual(notice({ latest: '2026-06-15', seenAt: '2026-12-09' }), 8);
  assert.strictEqual(notice({ latest: '2025-12-01', seenAt: '2026-12-09' }), 0);
  assert.strictEqual(notice(null), 0);
  const site = (online24) => ({ readable: true, support: { phone: '1500-0000', hours: [10, 18] }, features: { online24 } });
  const recent = { latest: '2026-12-01', seenAt: '2026-12-09' };
  assert.strictEqual(supportScore({ site: site(true), notice: recent }).online, 25);
  assert.strictEqual(supportScore({ site: site(false), notice: recent }).online, 25);
  assert.strictEqual(supportScore({ site: site(true) }).online, 0);
});

test('홈페이지 버튼은 짧은 이동 주소를 거치고, 그 페이지는 검색에 싣지 않는다', () => {
  execFileSync('node', ['scripts/build.mjs', '--base-url', 'https://example.invalid/p']);
  const vs = JSON.parse(readFileSync('data/vendors.json', 'utf8'));
  const map = readFileSync('_site/sitemap.xml', 'utf8');
  assert.ok(!map.includes('/to/'), '사이트맵에 이동 주소');
  for (const v of vs) {
    const html = readFileSync(`_site/to/${v.id}/index.html`, 'utf8');
    assert.ok(html.includes(`content="0;url=${(v.goUrl || v.url).replaceAll('&', '&amp;')}"`), `${v.id}: 이동 대상`);
    assert.ok(html.includes('noindex'), `${v.id}: noindex`);
    assert.ok(readFileSync(`_site/w/${v.id}/index.html`, 'utf8').includes(`href="/p/to/${v.id}/"`), `${v.id}: 버튼 주소`);
  }
});

test('업체 화면이 잠시 비어 보이면 지난 기록을 쓰고 확인일만 바꾼다', async () => {
  const { carry } = await import('../scripts/lib/extract.mjs');
  const prev = { readable: true, support: { phone: '1500-0000', hours: [10, 18], lunch: null, weekdayOnly: true }, features: { flatRate: true }, checkedAt: '2026-12-09' };
  const empty = { readable: true, support: null, features: { flatRate: false }, checkedAt: '2026-12-15' };
  const kept = carry(prev, empty, '2026-12-15');
  assert.deepEqual(kept.support, prev.support);
  assert.deepEqual(kept.features, prev.features);
  assert.equal(kept.checkedAt, '2026-12-15');
  assert.equal(kept.keptFrom, '2026-12-09');
  assert.equal(carry(prev, { readable: false, support: null, features: null, checkedAt: '2026-12-15' }, '2026-12-15').keptFrom, '2026-12-09');
  // 정보가 읽히면 새 결과를 쓴다
  const ok = { readable: true, support: { phone: '1500-0000', hours: [9, 18], lunch: null, weekdayOnly: true }, features: { flatRate: false }, checkedAt: '2026-12-15' };
  assert.equal(carry(prev, ok, '2026-12-15'), ok);
  // 이어 쓴 지 28일이 넘으면 새 결과를 받아들인다
  assert.equal(carry({ ...kept, keptFrom: '2026-11-01' }, empty, '2026-12-15'), empty);
});

test('방문 통계: 운영 주소 빌드에만, 이동·404 페이지에는 넣지 않는다', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.html') ? [`${d}/${e.name}`] : []);
  const tag = '<script src="/ga.js" data-id="G-TEST00000" data-host="example.com" defer></script>';
  execFileSync('node', ['scripts/build.mjs', '--base-url', 'https://example.com'], { env: { ...process.env, GA_ID: 'G-TEST00000' } });
  for (const f of walk('_site')) {
    const html = readFileSync(f, 'utf8');
    if (f.includes('/to/') || f.endsWith('404.html')) { assert.ok(!html.includes('ga.js') && !html.includes('googletagmanager'), f); continue; }
    assert.match(html, new RegExp(`</title>\\n${tag.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`), f);
    for (const h of ['googletagmanager.com', 'google-analytics.com', 'analytics.google.com']) assert.ok(html.match(/Content-Security-Policy" content="([^"]+)"/)[1].includes(h), `${f} ${h}`);
    assert.ok(!/GTM-|content_group/.test(html), f);
  }
  // 버튼마다 정해진 값만 싣는다
  const ids = JSON.parse(readFileSync('data/vendors.json', 'utf8')).map((v) => v.id);
  const places = /^(home_preview_(popular|app|flat|support)|home_compare|list_(ranking|missing)_(popular|app|flat|support)|detail_main)$/;
  let go = 0, sel = 0;
  for (const f of walk('_site')) {
    const html = readFileSync(f, 'utf8');
    for (const a of html.match(/<a [^>]*href="\/(to|w)\/[^>]*>/g) || []) {
      const at = (k) => (a.match(new RegExp(` data-${k}="([^"]*)"`)) || [])[1];
      const isGo = a.includes('href="/to/');
      const id = at(isGo ? 'go' : 'sel');
      assert.ok(ids.includes(id) && a.includes(`/${id}/`), `${f} ${a}`);
      assert.match(at('pl') || '', places, `${f} ${a}`);
      if (isGo) { go++; assert.equal(at('lt'), ['ondisk', 'kdisk'].includes(id) ? 'affiliate' : 'normal'); assert.ok(a.includes('target="_blank"') && a.includes('noopener')); }
      else { sel++; assert.ok(Number(at('row')) >= 1, a); }
    }
  }
  assert.ok(go > 30 && sel > 80);
  // 순위 페이지로 가는 링크는 어디서 눌렀는지 싣는다
  const tabPlaces = /^(header_nav|home_(preview|more)_(popular|app|flat|support)|home_compare|detail_ranking|criteria_method)$/;
  const home = readFileSync('_site/index.html', 'utf8');
  const tabs = home.match(/<a [^>]*data-tab="[^>]*>/g) || [];
  assert.equal(tabs.length, 5 + 4 + 4 + 4);
  for (const a of tabs) {
    const tab = a.match(/data-tab="([^"]*)"/)[1], pl = a.match(/data-pl="([^"]*)"/)[1];
    assert.match(pl, tabPlaces, a);
    assert.ok(a.includes(tab === 'home' ? 'href="/"' : `href="/${tab}/"`), a);
  }
  // 측정 ID가 없거나 운영 주소가 아니면 넣지 않는다
  for (const [base, env] of [['https://example.com', {}], ['https://someone.github.io/p', { GA_ID: 'G-TEST00000' }]]) {
    const e = { ...process.env, ...env }; if (!env.GA_ID) delete e.GA_ID;
    execFileSync('node', ['scripts/build.mjs', '--base-url', base], { env: e });
    for (const f of walk('_site')) assert.ok(!readFileSync(f, 'utf8').includes('ga.js'), f);
  }
  assert.ok(existsSync('_site/privacy/index.html'));
});
