import { test } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { support, features, netHours } from '../scripts/lib/extract.mjs';
import { support as supportScore, app } from '../scripts/lib/score.mjs';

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

test('빌드: 제외 업체 없음, 내부 링크가 모두 실제 파일로 이어짐', () => {
  execFileSync('node', ['scripts/build.mjs', '--base-url', 'https://example.invalid/p']);
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.html') ? [`${d}/${e.name}`] : []);
  for (const f of walk('_site')) {
    const h = readFileSync(f, 'utf8');
    for (const b of ['티플', '피디팝']) assert.ok(!h.includes(b), `${f}: ${b}`);
    for (const [, href] of h.matchAll(/(?:href|src)="(\/[^"#]*)"/g)) {
      assert.ok(href.startsWith('/p/'), `${f}: 경로 접두사 ${href}`);
      const local = '_site' + href.slice(2);
      assert.ok(existsSync(local.endsWith('/') ? local + 'index.html' : local), `${f}: 끊긴 링크 ${href}`);
    }
  }
});
