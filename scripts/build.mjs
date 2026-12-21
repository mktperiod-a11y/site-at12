// 정적 사이트 생성: node scripts/build.mjs [--base-url https://example.com/path]
// 주소는 배포 단계(GitHub Pages)가 넘겨주는 값을 쓴다. 도메인을 연결하면 자동으로 그 주소가 된다.
import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { SCORERS, appInfo } from './lib/score.mjs';
import { netHours } from './lib/extract.mjs';

const arg = process.argv.indexOf('--base-url');
const BASE = (arg > -1 ? process.argv[arg + 1] : process.env.BASE_URL || 'https://example.invalid').replace(/\/$/, '').replace(/^http:\/\/(?!localhost|127\.)/, 'https://');
const ROOT = new URL(BASE).pathname.replace(/\/$/, '');
const OUT = '_site';
// 방문 통계: 측정 ID는 배포 설정(GA_ID)에서 받고, 운영 주소로 빌드할 때만 넣는다. 미리보기·검사 빌드에는 들어가지 않는다.
const HOST = new URL(BASE).hostname;
const GA = /^G-[A-Z0-9]+$/.test(process.env.GA_ID || '') && !/^(localhost|127\.)|\.github\.io$|\.invalid$/.test(HOST) ? process.env.GA_ID : '';
const read = async (f) => JSON.parse(await readFile(f, 'utf8'));

const cfg = await read('data/site.json');
const vendorsRaw = await read('data/vendors.json');
const stores = await read('data/stores.json');
const excluded = await read('data/excluded.json');
const sitesData = await read('data/sites.json');
const trends = existsSync('data/trends.json') ? await read('data/trends.json') : { values: {} };
const notices = existsSync('data/notices.json') ? (await read('data/notices.json')).values || {} : {};
const trendMax = Math.max(0, ...Object.values(trends.values).map((x) => x.index));
const ref = sitesData.checkedAt > stores.collectedAt ? sitesData.checkedAt : stores.collectedAt;
const [Y, M] = ref.split('-').map(Number);

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fill = (s, o = {}) => String(s ?? '').replace(/\{(\w+)\}/g, (_, k) => ({ Y, M, MM: String(M).padStart(2, '0'), N: vendors.length, site: cfg.name, ...o })[k] ?? '');
const dot = (d) => (d ? d.replaceAll('-', '.') : '');
const n = (x) => x.toLocaleString('ko-KR');
const inst = (x) => (x >= 1e6 ? `${(x / 1e4).toLocaleString('ko-KR')}만` : x >= 1e4 ? `${x / 1e4}만` : n(x)) + '+';
const hh = (x) => `${Math.floor(x)}:${String(Math.round((x % 1) * 60)).padStart(2, '0')}`;
const josa = (w, a, b) => ((w.charCodeAt(w.length - 1) - 0xac00) % 28 ? a : b);

// ---------- 데이터 ----------
const banned = [...excluded.names, ...excluded.ids, ...excluded.domains];
const hit = vendorsRaw.filter((v) => banned.some((b) => [v.id, v.name, v.url, v.mobileUrl].join(' ').includes(b)));
if (hit.length) throw new Error(`제외 업체가 업체 목록에 있음: ${hit.length}곳 (data/vendors.json)`);
// 소유자가 직접 확인한 항목(data/confirmed.json)은 자동 수집 결과에 더한다: 확인된 것만 켜고, 끄지는 않는다.
const confirmedData = existsSync('data/confirmed.json') ? await read('data/confirmed.json') : {};
const confirmed = confirmedData.sites || {};
// 직접 확인해 "없음"으로 정한 항목: 자동 수집이 찾으면 "있음"이 우선한다.
const absent = (id, key) => (confirmedData.absent?.[key] || []).includes(id);
const withConfirmed = (id, site) => {
  const c = confirmed[id];
  if (!c) return site;
  const base = site?.readable ? site : { readable: true, support: null, features: {}, checkedAt: c.confirmedAt };
  return { ...base, support: { ...(base.support || {}), ...(c.support || {}) }, features: { ...(base.features || {}), ...(c.features || {}) } };
};
const vendors = vendorsRaw.map((v) => ({
  ...v, ios: stores.ios[v.id] || null, play: stores.play[v.id] || null, notice: notices[v.id] || null, site: withConfirmed(v.id, sitesData.sites[v.id] || null),
  // 검색 관심도는 가장 높은 업체를 100으로 다시 맞춘다
  trend: trends.values[v.id] && trendMax ? Math.round((trends.values[v.id].index / trendMax) * 1000) / 10 : null,
}));
const CATS = ['popular', 'app', 'flat', 'support'];
const rank = {};
for (const c of CATS) {
  const scored = vendors.map((v) => ({ v, s: SCORERS[c](v, ref) })).filter((x) => x.s);
  // 동점이면 고객응대는 이용 규모(인기 점수)가 큰 곳이 앞, 그다음은 공지가 더 최근인 곳. 정액제는 공지가 먼저, 그다음 이용 규모. 그래도 같으면 가나다순
  const recent = (x) => (c === 'support' || c === 'flat' ? x.v.notice?.latest || '' : '');
  const reach = (x) => (c === 'support' || c === 'flat' ? SCORERS.popular(x.v)?.total || 0 : 0);
  scored.sort((a, b) => b.s.total - a.s.total || (c === 'support' ? reach(b) - reach(a) : 0) || recent(b).localeCompare(recent(a)) || reach(b) - reach(a) || a.v.name.localeCompare(b.v.name, 'ko'));
  scored.forEach((x, i) => { x.rank = i + 1; });
  rank[c] = scored;
}
const posOf = (c, id) => rank[c].find((x) => x.v.id === id);

// ---------- 공통 조각 ----------
const iconFile = (id) => ['png', 'jpg'].map((e) => `icon/${id}.${e}`).find((f) => existsSync(`src/${f}`));
const icon = (v, s = 48) => iconFile(v.id)
  ? `<img class="appicon" src="/${iconFile(v.id)}" width="${s}" height="${s}" alt="" loading="lazy">`
  : `<span class="appicon initial s${s}" aria-hidden="true">${esc(v.name[0])}</span>`;
const marks = existsSync('data/wordmarks.json') ? (await read('data/wordmarks.json')).size || {} : {};
// 업체 가로 로고: 원본 비율 그대로 높이 28px(너비 112px 넘으면 너비에 맞춤)로 보여 준다. 파일이 없으면 이름 글자.
const wordmark = (v) => {
  const sz = marks[v.id];
  if (!sz || !existsSync(`src/wordmark/${v.id}.png`)) return `<span class="mark-text">${esc(v.name)}</span>`;
  const k = Math.min(28 / sz[1], 112 / sz[0]);
  return `<img class="mark" src="/wordmark/${v.id}.png" width="${Math.round(sz[0] * k)}" height="${Math.round(sz[1] * k)}" alt="${esc(v.name)}" loading="lazy">`;
};
// 측정용 표시: data-go=업체 id, data-pl=버튼 자리, data-lt=링크 종류, data-rank=그 자리에서 보이는 순위(있을 때만)
const goAttr = (v, pl, r) => ` data-go="${v.id}" data-pl="${pl}" data-lt="${v.goUrl ? 'affiliate' : 'normal'}"${r ? ` data-rank="${r}"` : ''}`;
// 순위 페이지(또는 전체)로 옮겨 가는 링크: data-tab=가는 곳, data-pl=누른 자리
const tabAttr = (tab, pl) => ` data-tab="${tab}" data-pl="${pl}"`;
const selAttr = (v, pl, row) => ` data-sel="${v.id}" data-pl="${pl}" data-row="${row}"`;
const out = (v, label = '홈페이지', pl = '', r = 0) => `<a class="visit go" href="/to/${v.id}/"${goAttr(v, pl, r)} rel="nofollow noopener" target="_blank">${label}<span class="a11y-hidden"> (새 창)</span> ↗</a>`;
const bar = (t, unit = '') => `<span class="meter" aria-label="${t}점"><b>${t}${unit ? `<small>${unit}</small>` : ''}</b><i class="w${Math.max(0, Math.min(100, Math.round(t)))}"></i></span>`;
const yes = (on, a, b = '확인 안 됨') => `<span class="${on ? 'on' : 'off'}">${on ? a : b}</span>`;

const allDay = (s) => s?.hours?.[0] === 0 && s.hours[1] === 24;
function hoursText(s) {
  if (!s?.hours) return null;
  const base = allDay(s) ? '365일 24시간' : `${s.weekdayOnly ? '평일 ' : ''}${hh(s.hours[0])}~${hh(s.hours[1])}`;
  return s.lunch ? `${base} (점심 ${hh(s.lunch[0])}~${hh(s.lunch[1])})` : base;
}

// 쓰임새별로 순위 줄에 보여 줄 근거
const facts = {
  app: (v) => {
    const a = appInfo(v.play, v.ios, ref), t = [];
    t.push([v.ios && '아이폰', v.play && '안드로이드'].filter(Boolean).join('·') + ' 앱');
    if (a.cnt) t.push(`평가 ${n(a.cnt)}건 ★${a.raw.toFixed(1)}`);
    if (v.play?.installs) t.push(`설치 ${inst(v.play.installs)}`);
    if (a.last !== Infinity) t.push(a.last <= 90 ? '최근 석 달 안에 업데이트' : `마지막 업데이트 ${Math.round(a.last / 30)}개월 전`);
    return t;
  },
  flat: (v) => {
    const t = ['정액제 메뉴 있음'];
    if (v.site.features.autoPay) t.push('자동결제·자동충전 안내');
    if (v.ios || v.play) t.push([v.ios && '아이폰', v.play && '안드로이드'].filter(Boolean).join('·') + ' 앱');
    const h = hoursText(v.site.support); if (h) t.push(`상담 ${h}`);
    return t;
  },
  support: (v) => {
    const s = v.site.support || {}, t = [];
    t.push(s.phone ? `☎ ${s.phone}` : '전화번호 확인 안 됨');
    t.push(hoursText(s) ? `상담 ${hoursText(s)}` : '상담 시간 확인 안 됨');
    if (v.site.features?.online24) t.push('1:1 문의 24시간·연중무휴');
    return t;
  },
};
// 1~3위 카드: 쓰임새별로 정해진 칸(항상 같은 순서)과 점수 내역.
// 홈페이지에서 못 찾은 항목은 "없음"이 아니라 "확인 안 됨"으로 쓴다(스토어 앱 유무만 "없음").
const fieldList = (rows, cls = '') => `<dl class="fields${cls}">${rows.map(([k, val]) => `<div><dt>${k}</dt><dd>${val}</dd></div>`).join('')}</dl>`;
const pts = (x) => (Number.isInteger(x) ? x : x.toFixed(1));
const detail = {
  app: (v, s) => {
    const a = appInfo(v.play, v.ios, ref);
    const upd = a.last === Infinity ? '확인 안 됨' : a.last <= 90 ? '석 달 안' : `${Math.round(a.last / 30)}개월 전`;
    return { rows: [
      ['아이폰', yes(!!v.ios, '있음', '없음')],
      ['안드로이드', yes(!!v.play, '있음', '없음')],
      ['평점', a.cnt ? `★${a.raw.toFixed(1)} <small>(${n(a.cnt)}건)</small>` : yes(false, '')],
      ['최근 업데이트', esc(upd)],
    ], note: `점수 내역 · 앱 유무 ${pts(s.avail)}/30 · 평점 ${pts(s.rating)}/50 · 업데이트 ${pts(s.care)}/20`,
    };
  },
  flat: (v, s) => {
    const sp = v.site.support || {};
    return { rows: [
      ['정액제', yes(true, '있음')],
      ['자동결제', yes(v.site.features.autoPay, '있음')],
      ['앱', v.ios || v.play ? esc([v.ios && '아이폰', v.play && '안드로이드'].filter(Boolean).join('·')) : yes(false, '', '없음')],
      ['상담 시간', shortHours(sp)],
    ], note: `점수 내역 · 앱 점수 반영 ${pts(s.app)}/50 · ${esc(cfg.pages.support.short)} 점수 반영 ${pts(s.support)}/30 · 자동결제 안내 ${pts(s.auto)}/20`,
    };
  },
  support: (v, s) => {
    const sp = v.site.support || {};
    return { rows: [
      ['대표번호', sp.phone ? esc(sp.phone) : yes(false, '')],
      ['상담 시간', shortHours(sp, false)],
      ['상담 요일', !sp.hours ? yes(false, '') : allDay(sp) ? '연중무휴' : sp.weekdayOnly ? '평일' : sp.weekdayOnly === false ? '매일' : yes(false, '')],
      ['1:1 문의', yes(v.site.features?.online24, '24시간·연중무휴')],
    ], note: `점수 내역 · 대표번호 ${pts(s.phone)}/25 · 시간 안내 ${pts(s.stated)}/15 · 상담 시간 길이 ${pts(s.long)}/35 · 1:1 문의 ${pts(s.online)}/25`,
    };
  },
  popular: (v) => {
    const cnt = (v.play?.ratingCount || 0) + (v.ios?.ratingCount || 0);
    return { rows: [
      ['안드로이드 설치', v.play?.installs ? esc(inst(v.play.installs)) : yes(false, '')],
      ['검색 관심도', v.trend != null ? `${v.trend} <small>(최고 100)</small>` : yes(false, '')],
      ['스토어 평가 수', cnt ? `${n(cnt)}건` : yes(false, '')],
      ['앱', v.ios || v.play ? esc([v.ios && '아이폰', v.play && '안드로이드'].filter(Boolean).join('·')) : yes(false, '', '없음')],
    ] };
  },
};
function shortHours(sp, days = true) {
  if (!sp?.hours) return yes(false, '');
  if (allDay(sp)) return days ? '365일 24시간' : '24시간';
  return `${days && sp.weekdayOnly ? '<small>평일</small> ' : ''}${hh(sp.hours[0])}~${hh(sp.hours[1])}`;
}

function page({ path, title, desc, body, crumbs = [], ld = [], noindex = false, script = '', track = true }) {
  const ga = track && !noindex ? GA : '';
  const url = BASE + path;
  const full = path === '/' ? title : title + fill(cfg.titleSuffix);
  const nav = [['/', '전체'], ...CATS.map((c) => [`/${c}/`, cfg.pages[c].nav])];
  const bc = crumbs.length ? `<nav class="trail" aria-label="위치"><a href="/">홈</a>${crumbs.map(([h, t]) => h ? ` › <a href="${h}">${esc(t)}</a>` : ` › <span>${esc(t)}</span>`).join('')}</nav>` : '';
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; ${script || ga ? `script-src 'self'${ga ? ' https://www.googletagmanager.com' : ''}; ` : ''}${ga ? 'connect-src https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; ' : ''}style-src 'self'; img-src 'self'${ga ? ' https://*.google-analytics.com https://*.googletagmanager.com' : ''}; font-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="strict-origin">${path === '/' && cfg.naverVerify ? `\n<meta name="naver-site-verification" content="${esc(cfg.naverVerify)}">` : ''}
<title>${esc(full)}</title>
${ga ? `<script src="/ga.js" data-id="${ga}" data-host="${esc(HOST)}" defer></script>\n` : ''}<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex,nofollow">' : `<link rel="canonical" href="${url}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(cfg.name)}">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="ko_KR">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/site.css">
${script ? `<script src="/${script}" defer></script>\n` : ''}${ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body>
<a class="jump" href="#main">본문 바로가기</a>
<header class="masthead"><div class="frame">
<a class="logo-link" href="/"><span class="symbol" aria-hidden="true"></span><span class="wordmark">${esc(cfg.name)}</span>${cfg.tagline ? `<span class="slogan">${esc(cfg.tagline)}</span>` : ''}</a>
<nav class="tabs" aria-label="주 메뉴">${nav.map(([h, t]) => `<a href="${h}"${tabAttr(h === '/' ? 'home' : h.replaceAll('/', ''), 'header_nav')}${h === path ? ' aria-current="page"' : ''}>${esc(t).replace(/ 순위$/, '<span> 순위</span>')}</a>`).join('')}</nav>
</div></header>
<main id="main" class="frame" tabindex="-1">
${bc}
${body}
</main>
<footer class="site-end"><div class="frame">
<nav class="end-links" aria-label="안내"><a href="/criteria/"${path === '/criteria/' ? ' aria-current="page"' : ''}>${esc(cfg.pages.criteria.nav)}</a><a href="/terms/"${path === '/terms/' ? ' aria-current="page"' : ''}>${esc(cfg.pages.terms.nav)}</a><a href="/privacy/"${path === '/privacy/' ? ' aria-current="page"' : ''}>${esc(cfg.pages.privacy.nav)}</a></nav>
<p><b>${esc(cfg.name)}</b> · 순위에 콘텐츠 양은 반영하지 않습니다.</p>
<p>자료: 업체 홈페이지, 앱 마켓, 구글 트렌드.</p>
<p><b>면책</b> · 이 사이트의 정보는 확인일에 각 업체 홈페이지와 앱 마켓에 공개된 내용을 기준으로 정리한 참고 자료입니다. 실제 내용은 달라질 수 있으니 가입·결제 전에 해당 업체에서 직접 확인해 주세요. ${esc(cfg.name)}${josa(cfg.name, '은', '는')} 웹하드를 운영하지 않으며, 이 정보를 이용한 결과나 업체와 이용자 사이의 분쟁에 책임지지 않습니다.</p>
<p><b>저작권</b> · 이 사이트의 순위, 표, 글의 저작권은 ${esc(cfg.name)}에 있습니다. 허락 없이 복제·전재하거나 상업적으로 재배포하면 법적 조치를 취할 수 있습니다. 업체 로고와 상표는 각 업체의 것입니다.</p>
<p>권리자가 허락하지 않은 영상·책·프로그램은 내려받지도, 다시 올리지도 마세요.</p>
<p>${esc(cfg.operator)}</p>
</div></footer>
</body>
</html>
`;
}

// ---------- 쓰임새별 순위 ----------
function catPage(c) {
  const P = cfg.pages[c];
  const list = rank[c];
  const left = vendors.filter((v) => !posOf(c, v.id));
  // 쓰임새에 맞는 버튼: 앱 순위는 스토어, 문의 응대는 전화. 홈페이지는 늘 함께 둔다.
  const link = (href, label, store = '') => `<a class="visit"${store ? ` data-store="${store}"` : ''} href="${esc(href)}" rel="nofollow noopener" target="_blank">${label}<span class="a11y-hidden"> (새 창)</span> ↗</a>`;
  const buttons = (v, r) => {
    const b = [];
    if (c === 'app' && v.iosAppId) b.push(link(`https://apps.apple.com/kr/app/id${v.iosAppId}`, '아이폰', 'ios'));
    if (c === 'app' && v.playId) b.push(link(`https://play.google.com/store/apps/details?id=${v.playId}`, '안드로이드', 'android'));
    const ph = v.site?.support?.phone;
    if (c === 'support' && ph) b.push(`<a class="visit" href="tel:${ph.replaceAll('-', '')}">전화 ${esc(ph)}</a>`);
    b.push(out(v, '홈페이지', `list_ranking_${c}`, r));
    return `<div class="btns">${b.join('')}</div>`;
  };
  // 1~3위는 큰 카드(칸 + 점수 내역 + 버튼), 4위부터는 같은 칸을 작게 담은 한 줄 카드
  const rows = list.map(({ v, s, rank: r }, i) => {
    const d = detail[c](v, s), top = r <= 3;
    return `<li class="entry${r === 1 ? ' top1' : ''}${top ? '' : ' slim'}">
<span class="pos">${r}<small>위</small></span>
${icon(v, top ? 52 : 40)}
<div class="info-col"><h2><a href="/w/${v.id}/"${selAttr(v, `list_ranking_${c}`, i + 1)}>${esc(v.name)}</a></h2>
${fieldList(d.rows, top ? '' : ' mini')}</div>
<div class="act">${bar(s.total, '점')}${top ? buttons(v, r) : ''}</div>
</li>`;
  }).join('\n');
  const body = `<section class="intro k-${c}">
<p class="stamp">${Y}년 ${M}월 · ${dot(ref)} 확인</p>
<h1>${esc(P.h1)}</h1>
<p class="summary">${esc(P.summary)} <a href="/criteria/">${esc(cfg.pages.criteria.nav)} ›</a></p>
</section>
<ol class="board k-${c}">${rows}</ol>
${left.length ? `<section class="missing"><h2>이 순위에 없는 곳</h2><p>${left.map((v, i) => `<a href="/w/${v.id}/"${selAttr(v, `list_missing_${c}`, i + 1)}>${esc(v.name)}</a>`).join(', ')}</p></section>` : ''}`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'ItemList', name: fill(P.title), itemListElement: list.map(({ v, rank: r }) => ({ '@type': 'ListItem', position: r, name: v.name, url: `${BASE}/w/${v.id}/` })) }];
  // 스크립트는 앱 평점 순위에서만 허용한다(우리 파일 하나, 기기에 맞는 스토어 버튼 고르기)
  return page({ path: `/${c}/`, title: fill(P.title), desc: P.desc, body, crumbs: [[null, P.nav]], ld, script: c === 'app' ? 'app-link.js' : '' });
}

// 사이트에는 무엇을 보는지만 밝히고, 배점·계산식은 싣지 않는다(소유자 결정).
const formula = {
  app: '<ul><li>휴대폰에서 쓸 수 있는 앱을 갖췄는지</li><li>이용자들이 스토어에 남긴 평가</li><li>앱이 꾸준히 관리되는지</li></ul>',
  flat: `<ul><li>대상: 정액제를 운영하는 곳</li><li>앱 품질</li><li>${esc(cfg.pages.support.short)}</li><li>결제 편의</li></ul>`,
  support: '<ul><li>고객센터에 연락할 수단</li><li>상담 운영 시간</li><li>이용자에게 안내와 소식을 꾸준히 전하는지</li></ul>',
  popular: '<ul><li>앱 이용 규모</li><li>업체에 대한 검색 관심도</li></ul>',
};

// ---------- 홈 ----------
function home() {
  const P = cfg.pages.home;
  // 카드 제목 앞 그림: 직접 그린 단순한 선 그림(업체 로고와 무관)
  const glyph = {
    popular: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.300 2.700-6 6-6s6 2.700 6 6"/><circle cx="17.500" cy="9" r="2.500"/><path d="M17 14.200c2.500.300 4.500 2.400 4.500 5.300"/>',
    app: '<rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M11 18.200h2"/>',
    flat: '<rect x="3" y="5.500" width="18" height="13" rx="2.500"/><path d="M3 10h18M7 14.500h4"/>',
    support: '<path d="M4 6.500A2.500 2.500 0 0 1 6.500 4h11A2.500 2.500 0 0 1 20 6.500v7a2.500 2.500 0 0 1-2.500 2.500H11l-4.500 4v-4A2.500 2.500 0 0 1 4 13.500z"/><path d="M8.500 10h7"/>',
  };
  // 점 색은 파비콘의 네 점과 같다(위에서부터 인기·앱·정액제·고객응대)
  const dotColor = { popular: '#7db7ee', app: '#5fcdb9', flat: '#b9a0f2', support: '#f2a06e' };
  const pic = (c) => `<svg class="glyph" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="20.5" cy="4" r="7.5" fill="${dotColor[c]}" stroke="none"/>${glyph[c].replaceAll('.500', '.5').replaceAll('.300', '.3').replaceAll('.700', '.7').replaceAll('.200', '.2')}</svg>`;
  const tiles = CATS.map((c) => `<section class="note k-${c}">
<h2>${pic(c)}<a href="/${c}/"${tabAttr(c, `home_preview_${c}`)}>${esc(cfg.pages[c].h1)}</a></h2>
<ol>${rank[c].slice(0, 3).map(({ v, s, rank: r }, i) => `<li><span class="pos">${r}</span>${icon(v, 36)}<a href="/w/${v.id}/"${selAttr(v, `home_preview_${c}`, i + 1)}>${esc(v.name)}</a><b>${s.total}</b></li>`).join('')}</ol>
<a class="all-link" href="/${c}/"${tabAttr(c, `home_more_${c}`)}>${esc(cfg.pages[c].nav)} 전체 ›</a>
</section>`).join('\n');
  const cell = (c, v) => { const p = posOf(c, v.id); return !p ? '<td class="none">–</td>' : p.rank === 1 ? `<td class="first k-${c}"><span><b>1</b>위</span></td>` : `<td><b>${p.rank}</b>위</td>`; };
  const ranksOf = (v) => CATS.map((c) => posOf(c, v.id)?.rank).filter(Boolean);
  const avg = (v) => { const r = ranksOf(v); return r.length ? r.reduce((t, x) => t + x, 0) / r.length : 99; };
  const order = [...vendors].sort((a, b) => ranksOf(b).length - ranksOf(a).length || avg(a) - avg(b) || a.name.localeCompare(b.name, 'ko'));
  const table = `<div class="scroll-x" tabindex="0" role="region" aria-labelledby="cmp-cap"><table class="grid-cmp"><caption id="cmp-cap">업체별 순위 한눈에 보기</caption>
<thead><tr><th scope="col">업체</th>${CATS.map((c) => `<th scope="col"><a href="/${c}/"${tabAttr(c, 'home_compare')}>${esc(cfg.pages[c].short)}</a></th>`).join('')}<th scope="col">바로가기</th></tr></thead>
<tbody>${order.map((v, i) => `<tr><th scope="row"><a href="/w/${v.id}/"${selAttr(v, 'home_compare', i + 1)}>${wordmark(v)}</a></th>${CATS.map((c) => cell(c, v)).join('')}<td class="outcol"><a class="visit go" href="/to/${v.id}/"${goAttr(v, 'home_compare')} rel="nofollow noopener" target="_blank"><span class="lbl">홈페이지</span><span class="a11y-hidden"> ${esc(v.name)} (새 창)</span> <span class="arr">↗</span></a></td></tr>`).join('\n')}</tbody></table></div>`;
  const body = `<section class="intro cover">
<p class="doc-cap">${dot(ref)} 확인 · 웹하드 ${vendors.length}곳 · 매주 갱신</p>
<dl class="doc-meta"><div><dt>확인일</dt><dd>${dot(ref)}</dd></div><div><dt>대상</dt><dd>웹하드 ${vendors.length}곳</dd></div><div><dt>근거</dt><dd>업체 홈페이지·앱 마켓·구글 트렌드</dd></div><div><dt>갱신</dt><dd>매주</dd></div></dl>
<h1>${esc(P.h1)}</h1>
<p class="summary">${esc(P.summary)}</p>
</section>
<div class="notes" data-area="home_preview">${tiles}</div>
<section class="sect sheet" data-area="home_compare"><h2>한눈에 비교</h2><p class="hint">–는 해당 순위에 없다는 뜻입니다.</p>${table}</section>
<section class="sect why" data-area="home_method"><h2>콘텐츠 양으로 고르지 않는 이유</h2>
<p>웹하드에 올라오는 자료는 매일 바뀝니다. 그래서 자료 수보다 오래 편하게 쓸 수 있는지를 봅니다. 많은 사람이 쓰는지, 앱이 잘 관리되는지, 정액제가 있는지, 문의할 곳이 있는지 확인해 보세요.</p></section>`;
  return page({ path: '/', title: fill(P.title), desc: fill(P.desc), body, ld: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.name, url: BASE + '/' }] });
}

// ---------- 업체 ----------
function vendorPage(v) {
  const P = cfg.pages.vendor;
  const s = v.site?.support || {}, f = v.site?.features || {};
  const readable = v.site?.readable;
  const a = appInfo(v.play, v.ios, ref);
  const rows = [
    ['고객센터 전화', s.phone ? `<a href="tel:${s.phone.replaceAll('-', '')}">${s.phone}</a>` : yes(false)],
    ['상담 시간', hoursText(s) ? esc(hoursText(s)) + (s.hours && !allDay(s) ? ` · 점심 제외 약 ${Math.round(netHours(s) * 2) / 2}시간` : '') : yes(false)],
    ['1:1 문의', yes(f.online24, '24시간·연중무휴 접수')],
    ['정액제', yes(f.flatRate, '있음')],
    ['자동결제', yes(f.autoPay, '있음')],
    ['SNS 간편 로그인', yes(f.snsLogin, '있음')],
    ['휴대폰 번호 로그인', yes(f.phoneLogin, '있음', absent(v.id, 'phoneLogin') ? '없음' : undefined)],
    ['모바일 웹', yes(!!v.mobileUrl, '있음', '없음')],
    ['아이폰 앱', v.ios ? `★${v.ios.rating.toFixed(1)} · 평가 ${n(v.ios.ratingCount)}건 · ${dot(v.ios.updated)} 업데이트` : '<span class="off">없음</span>'],
    ['안드로이드 앱', v.play ? `${v.play.rating != null ? `★${v.play.rating.toFixed(1)} · ` : ''}설치 ${inst(v.play.installs)}${v.play.updated ? ` · ${dot(v.play.updated)} 업데이트` : ''}` : '<span class="off">없음</span>'],
  ];
  const places = CATS.map((c) => { const p = posOf(c, v.id); return `<li class="k-${c}"><a href="/${c}/"${tabAttr(c, 'detail_ranking')}>${esc(cfg.pages[c].nav)}</a><b>${p ? `${p.rank}위` : '–'}</b>${p ? bar(p.s.total) : '<small>이 순위에 없음</small>'}</li>`; }).join('');
  const body = `<section class="intro">
<div class="vendor-head">${icon(v, 64)}<div><p class="stamp">${dot(v.site?.checkedAt || ref)} 확인</p><h1>${esc(v.name)}</h1></div></div>
<p class="summary">${esc(fill(P.summary, { name: v.name }))}</p>
<p>${out(v, `${v.name} 공식 홈페이지`, 'detail_main')}</p>
</section>
<section class="sect"><h2>${esc(v.name)} 순위</h2><ul class="standings">${places}</ul></section>
<section class="sect"><h2>서비스 정보</h2>
${readable ? '' : '<p class="caution">아래 홈페이지 항목은 아직 확인되지 않은 상태입니다.</p>'}
<table class="info"><tbody>${rows.map(([k, val]) => `<tr><th scope="row">${k}</th><td>${val}</td></tr>`).join('')}</tbody></table>
<p class="hint">${esc(v.name)} PC·모바일 화면을 기준으로 작성했습니다. 자세한 내용은 직접 확인해 주세요.</p></section>`;
  return page({ path: `/w/${v.id}/`, title: fill(P.title, { name: v.name }), desc: fill(P.desc, { name: v.name }), body, crumbs: [[null, v.name]] });
}

function criteria() {
  const P = cfg.pages.criteria;
  const body = `<section class="intro"><h1>${esc(P.h1)}</h1><p class="summary">${esc(P.desc)}</p></section>
<section class="sect"><h2>자료 출처</h2><ul>
<li>업체 홈페이지</li>
<li>구글 트렌드</li>
<li>App Store</li>
<li>Google Play</li></ul>
<p class="hint">자료 목록이나 제목 같은 콘텐츠는 읽지도 저장하지도 않습니다.</p></section>
${CATS.map((c) => `<section class="sect k-${c}"><h2><a href="/${c}/"${tabAttr(c, 'criteria_method')}>${esc(cfg.pages[c].h1)}</a></h2>${formula[c]}</section>`).join('\n')}
<section class="sect"><h2>점수와 순서</h2><p>순위마다 위 지표에 비중을 달리 두어 100점 만점으로 매깁니다. 점수가 같으면 운영 상태, 이용 규모, 업체 이름 순으로 정합니다.</p></section>
<section class="sect"><h2>반영하지 않는 것</h2><ul><li>자료 수, 최신 자료가 빨리 올라오는지 같은 콘텐츠 양</li><li>업체가 내는 광고비나 제휴 여부</li></ul></section>`;
  return page({ path: '/criteria/', title: fill(P.title), desc: P.desc, body, crumbs: [[null, P.nav]] });
}

function terms() {
  const P = cfg.pages.terms, N = esc(cfg.name), un = josa(cfg.name, '은', '는');
  const sec = (h, items) => `<section class="sect"><h2>${h}</h2><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
  const body = `<section class="intro"><h1>${esc(P.h1)}</h1><p class="summary">${N}${un} 웹하드를 고를 때 참고할 수 있도록 공개 정보를 비교해 정리하는 사이트입니다. 아래는 사이트를 이용할 때 알아 두실 내용입니다.</p></section>
${sec('1. 사이트의 성격', [
    `${N}${un} ${esc(cfg.operator)}가 운영합니다.`,
    `${N}${un} 웹하드 서비스를 직접 제공하거나 운영하지 않습니다.`,
    '순위와 업체 정보는 선택을 돕기 위한 참고 자료입니다. 특정 서비스의 이용을 권유하거나 그 품질을 보장하지 않습니다.',
  ])}
${sec('2. 정보의 기준 시점', [
    '순위와 업체 정보는 페이지에 적힌 확인일 기준이며, <a href="/criteria/">평가 기준</a>에 밝힌 지표로 매깁니다.',
    '업체의 요금, 정책, 상담 시간은 예고 없이 바뀔 수 있습니다. 가입하거나 결제하기 전에 해당 업체의 공식 안내를 확인하세요.',
    '오류나 빠진 내용이 있을 수 있으며, 정보의 정확성과 최신성을 완전히 보장하지는 않습니다.',
  ])}
${sec('3. 외부 서비스', [
    '이 사이트에는 업체 홈페이지와 앱 마켓으로 가는 링크가 있습니다. 그 사이트의 운영, 내용, 정책은 각 운영자의 책임입니다.',
    `외부 서비스에서 생기는 가입·결제·이용 문제는 해당 서비스와 이용자 사이의 일입니다. ${N}${un} 그 거래의 중개자나 당사자가 아닙니다.`,
  ])}
${sec('4. 삼가 주실 일', [
    '사이트 운영에 지장을 주는 과도한 접속이나 자동 수집',
    '이 사이트의 순위와 내용을 권리 침해나 불법 콘텐츠 이용에 활용하는 일',
  ])}
${sec('5. 저작권', [
    `이 사이트의 순위, 표, 글의 저작권은 ${N}에 있습니다. 업체 로고와 상표는 각 업체의 것입니다.`,
    '개인적으로 참고하려고 열람하는 것은 자유입니다. 출처를 밝힌 짧은 인용도 가능합니다.',
    '허락 없이 복제·전재하거나 상업적으로 재배포하는 것은 금지하며, 확인되면 법적 조치를 취할 수 있습니다.',
  ])}
${sec('6. 운영과 변경', [
    '더 나은 정보를 위해 사이트의 구성과 내용, 평가 기준을 예고 없이 바꿀 수 있습니다.',
    '점검이나 갱신으로 사이트 일부가 잠시 열리지 않을 수 있습니다.',
  ])}
${sec('7. 책임 범위', [
    '이 사이트의 정보를 이용해 내린 판단과 그 결과의 책임은 이용자에게 있습니다.',
    `${N}${un} 이용자와 외부 서비스 사이의 분쟁에 개입하지 않으며, 그로 인한 손해를 책임지지 않습니다.`,
  ])}
${sec('8. 약관의 변경', [
    '이 약관은 운영 방향에 따라 고칠 수 있으며, 바뀐 내용은 이 페이지에 싣습니다.',
  ])}`;
  return page({ path: '/terms/', title: fill(P.title), desc: fill(P.desc), body, crumbs: [[null, P.nav]] });
}

function privacy() {
  const P = cfg.pages.privacy, N = esc(cfg.name), un = josa(cfg.name, '은', '는');
  const sec = (h, items) => `<section class="sect"><h2>${h}</h2><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
  const body = `<section class="intro"><h1>${esc(P.h1)}</h1><p class="summary">${N}${un} 회원가입이나 문의 양식이 없어 이름·연락처 같은 정보를 받지 않습니다. 방문 통계를 내기 위해 아래 정보만 자동으로 모읍니다.</p></section>
${sec('1. 모으는 정보와 방법', [
    '방문 통계 도구인 Google Analytics 4(구글 애널리틱스)를 씁니다. 이 도구는 브라우저에 _ga로 시작하는 쿠키를 저장해 같은 브라우저의 방문을 구분합니다.',
    '모으는 항목: 방문한 페이지 주소와 제목, 들어온 경로(이전 페이지 주소), 방문 일시, 브라우저·기기·운영체제 종류, 화면 크기, 언어, 접속 지역(시·도 수준), 쿠키에 담긴 임의의 식별 번호',
    '사이트 안에서 한 행동: 어느 자리에서 어느 업체의 홈페이지 버튼이나 이름을 눌렀는지, 첫 화면의 어느 구역을 보았는지',
    'IP 주소는 접속 지역을 가늠하는 데만 쓰이고 저장되지 않습니다. 이름, 이메일, 전화번호처럼 누구인지 알 수 있는 정보는 모으지 않습니다.',
  ])}
${sec('2. 쓰는 목적', ['어느 페이지와 순위를 많이 보는지 파악해 사이트를 고치는 데만 씁니다.', '광고에 쓰거나 다른 곳에 팔지 않습니다.'])}
${sec('3. 보관 기간', ['모은 방문 기록은 14개월 동안 보관한 뒤 자동으로 지워집니다.', '_ga 쿠키는 지우지 않으면 브라우저에 최대 2년 남습니다.'])}
${sec('4. 처리 위탁과 국외 이전', [
    '받는 곳: Google LLC(Google Analytics)',
    '옮겨지는 나라와 방법: 미국 등 Google이 서버를 둔 나라. 페이지를 열거나 버튼을 누를 때 인터넷을 통해 전송됩니다.',
    '옮겨지는 항목과 보관 기간: 위 1번의 항목, 14개월',
  ])}
${sec('5. 거부하는 방법', [
    '브라우저 설정에서 쿠키 저장을 막거나 저장된 쿠키를 지울 수 있습니다. 쿠키를 막아도 사이트는 그대로 이용할 수 있습니다.',
    'Google이 제공하는 <a href="https://tools.google.com/dlpage/gaoptout" rel="nofollow noopener" target="_blank">Google Analytics 차단 브라우저 부가 기능<span class="a11y-hidden"> (새 창)</span></a>을 설치하면 방문 기록이 전송되지 않습니다.',
  ])}
${sec('6. 운영자', [`${esc(cfg.operator)}`])}
${sec('7. 바뀌는 경우', ['이 방침이 바뀌면 이 페이지에 바뀐 내용과 날짜를 적습니다.', `시행일: ${dot(P.effective)}`])}`;
  return page({ path: '/privacy/', title: P.title, desc: fill(P.desc), body, crumbs: [[null, P.nav]] });
}

// ---------- 출력 ----------
const files = { 'index.html': home(), 'criteria/index.html': criteria(), 'terms/index.html': terms(), 'privacy/index.html': privacy() };
for (const c of CATS) files[`${c}/index.html`] = catPage(c);
for (const v of vendors) files[`w/${v.id}/index.html`] = vendorPage(v);
const sitemap = Object.keys(files);
// 업체 홈페이지로 곧장 넘기는 짧은 주소. 검색에는 싣지 않는다.
const hop = (v) => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="strict-origin">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; base-uri 'none'; form-action 'none'">
<meta http-equiv="refresh" content="0;url=${esc(v.goUrl || v.url)}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>${esc(v.name)} 홈페이지 여는 중</title></head>
<body><p><a href="${esc(v.goUrl || v.url)}" rel="nofollow noopener">${esc(v.name)} 홈페이지 열기</a></p></body></html>
`;
for (const v of vendors) files[`to/${v.id}/index.html`] = hop(v);
files['404.html'] = page({ path: '/404.html', title: '페이지를 찾을 수 없습니다', desc: '요청한 페이지가 없습니다.', noindex: true, body: '<section class="intro"><h1>페이지를 찾을 수 없습니다</h1><p><a class="visit go" href="/">처음으로</a></p></section>' });

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp('src', OUT, { recursive: true });
for (const [f, html] of Object.entries(files)) {
  const p = `${OUT}/${f}`;
  await mkdir(p.slice(0, p.lastIndexOf('/')), { recursive: true });
  await writeFile(p, html.replaceAll('href="/', `href="${ROOT}/`).replaceAll('src="/', `src="${ROOT}/`));
}
const widths = Array.from({ length: 101 }, (_, i) => `.meter i.w${i}::after{width:${i}%}`).join('\n');
await writeFile(`${OUT}/site.css`, (await readFile('src/site.css', 'utf8')) + '\n' + widths + '\n');
await writeFile(`${OUT}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map((f) => `<url><loc>${BASE}/${f.replace(/index\.html$/, '')}</loc><lastmod>${ref}</lastmod></url>`).join('\n')}\n</urlset>\n`);
await writeFile(`${OUT}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${BASE}/sitemap.xml\n`);
console.log(`${Object.keys(files).length}쪽 생성 → ${OUT}/ (${BASE})`);
