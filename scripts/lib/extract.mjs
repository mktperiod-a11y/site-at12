// 업체 홈페이지 HTML에서 서비스 정보만 뽑는다.
// 콘텐츠 목록(자료 제목)은 읽지도 저장하지도 않는다: 고객센터·결제 방식·로그인 방식만 본다.

export function decode(buf, contentType = '') {
  const head = buf.subarray(0, 5000).toString('latin1');
  const cs = (contentType.match(/charset=([\w-]+)/i) || head.match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  try { return new TextDecoder(cs.toLowerCase()).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

export function toText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    // 글자 없이 그림으로 된 메뉴·버튼은 대체 글(alt)을 글자로 본다
    .replace(/<img\b[^>]*?\balt=["']([^"']{1,40})["'][^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ');
}

const PHONE = /(1[5-9]\d\d-\d{4}|0\d{1,2}-\d{3,4}-\d{3,4})/;
const T = '(\\d{1,2})\\s*(?::\\s*(\\d{2})|시)?\\s*(?:분)?';
const RANGE = new RegExp(`(?:오전\\s*)?${T}\\s*(?:~|-|부터)\\s*(?:오후\\s*)?${T}`);
const hm = (h, m) => Number(h) + (Number(m) || 0) / 60;

function range(s) {
  const m = s.match(RANGE);
  if (!m) return null;
  let a = hm(m[1], m[2]), b = hm(m[3], m[4]);
  if (b <= 12 && b < a) b += 12; // "10시 ~ 6시" 같은 표기
  if (a < 6 || a > 15 || b <= a || b > 24) return null;
  return [a, b];
}

// 고객센터: 전화번호는 "고객센터/대표번호" 바로 뒤에 붙은 번호, 시간은 "상담·운영·업무시간/평일/월~금" 뒤의 범위
export function support(text) {
  const phones = {};
  for (const a of text.matchAll(/(?:고객센터|고객상담실|대표번호|평일상담)\s*[:(-]?\s*/g)) {
    const p = text.slice(a.index + a[0].length, a.index + a[0].length + 16).match(PHONE);
    if (p && p.index === 0) phones[p[0]] = (phones[p[0]] || 0) + 1;
  }
  const phone = Object.entries(phones).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  let hours = null, lunch = null, weekdayOnly = false;
  for (const a of text.matchAll(/상담시간|운영시간|업무시간|평일|월~금/g)) {
    const win = text.slice(a.index, a.index + 120);
    const h = range(win.slice(0, 40));
    if (!h || h[0] > 12) continue;
    hours = h;
    const l = win.match(/점심(?:시간)?\s*:?\s*([^)/|]{0,30})/);
    lunch = l ? range(l[1]) : null;
    weekdayOnly = /평일|월~금|주말.{0,12}휴무/.test(win);
    break;
  }
  if (!phone && !hours) return null;
  return { phone, hours, lunch, weekdayOnly };
}

// 로그인 버튼이 글자 없이 아이콘뿐인 곳이 많아, SNS 로그인은 페이지 코드의 주소·이름표(kakao login, sns_naver 등)도 본다.
const SNS_NAME = '(?:kakao|naver|apple|google|facebook)', SNS_ACT = '(?:login|signin|sign_in|oauth|sns|join|auth)';
const SNS_CODE = new RegExp(`${SNS_NAME}[\\w./?=&-]{0,30}${SNS_ACT}|${SNS_ACT}[\\w./?=&-]{0,30}${SNS_NAME}`, 'i');

export function features(text, html = '') {
  return {
    flatRate: /정액제|정액관|정액권|월정액|자유이용권/.test(text),
    autoPay: /자동결제|자동충전|자동연장|정기결제/.test(text),
    snsLogin: /카카오(?:톡)?\s*(?:로|계정으로)?\s*(?:시작|로그인)|네이버\s*(?:로|계정으로)?\s*(?:시작|로그인)|SNS\s*(?:계정|간편)/.test(text)
      || SNS_CODE.test(html.replace(/<!--[\s\S]*?-->/g, '')),
    phoneLogin: /휴대폰\s*번호로\s*로그인/.test(text),
    online24: /(1:1|채팅|카톡)[^0-9]{0,20}(24시간|연중무휴)|(24시간|연중무휴)[^0-9]{0,12}(1:1|문의)|1:1\s*문의\s*24시/.test(text),
  };
}

export const netHours = (s) => (s?.hours ? s.hours[1] - s.hours[0] - (s.lunch ? s.lunch[1] - s.lunch[0] : 0) : 0);

// 업체 서버 점검 등으로 첫 화면이 잠시 비어 보일 때: 읽을 내용이 없거나, 지난번에 읽힌 고객센터 정보가 통째로 사라졌으면
// 지난 기록(고객센터·기능)을 그대로 쓰고 확인일만 오늘로 바꾼다. 처음 이어 쓴 날(keptFrom)부터 28일이 지나면 새 결과를 받아들인다.
const KEEP_DAYS = 28;
export function carry(prev, next, today) {
  const good = prev?.readable && (prev.support || prev.features);
  const down = !next.readable || (prev?.support && !next.support);
  if (!good || !down) return next;
  const since = prev.keptFrom || prev.checkedAt;
  if (!since || (Date.parse(today) - Date.parse(since)) / 864e5 > KEEP_DAYS) return next;
  return { readable: true, support: prev.support, features: prev.features, checkedAt: today, keptFrom: since };
}
