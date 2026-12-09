// 쓰임새별 점수(각 100점). 콘텐츠 양은 반영하지 않는다. 사이트에는 보는 항목만 밝히고 배점은 싣지 않는다.
import { netHours } from './extract.mjs';

const PRIOR_N = 50, PRIOR_R = 3.5;
const days = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5;
const r1 = (x) => Math.round(x * 10) / 10;

export function appInfo(play, ios, ref) {
  const stores = [play, ios].filter((s) => s && s.rating != null && s.ratingCount);
  const cnt = stores.reduce((t, s) => t + s.ratingCount, 0);
  const sum = stores.reduce((t, s) => t + s.rating * s.ratingCount, 0);
  const ups = [play?.updated, ios?.updated].filter(Boolean).map((d) => days(ref, d));
  return { cnt, raw: cnt ? sum / cnt : null, bayes: (sum + PRIOR_R * PRIOR_N) / (cnt + PRIOR_N), last: ups.length ? Math.min(...ups) : Infinity };
}

export function app(v, ref) {
  if (!v.ios && !v.play) return null;
  const a = appInfo(v.play, v.ios, ref);
  const avail = (v.ios ? 15 : 0) + (v.play ? 15 : 0);
  const rating = r1((a.bayes / 5) * 50);
  const care = a.last <= 60 ? 20 : a.last <= 180 ? 14 : a.last <= 365 ? 7 : 0;
  return { total: Math.round(avail + rating + care), avail, rating, care };
}

// 확인한 날 기준으로 가장 최근 공지가 며칠 전인지: 한 달 안 20, 석 달 안 12, 여섯 달 안 6
export function notice(n) {
  if (!n?.latest || !n.seenAt) return 0;
  const d = days(n.seenAt, n.latest);
  return d < 0 ? 0 : d <= 30 ? 20 : d <= 90 ? 12 : d <= 180 ? 6 : 0;
}

export function support(v) {
  if (!v.site?.readable) return null;
  const s = v.site.support || {};
  const phone = s.phone ? 25 : 0;
  const stated = s.hours ? 15 : 0;
  const long = r1((Math.min(8, netHours(s)) / 8) * 35);
  // 24시간 문의가 확인되지 않은 곳은 공지사항이 얼마나 최근까지 올라왔는지로 그 자리를 일부 채운다.
  const online = v.site.features?.online24 ? 25 : notice(v.notice);
  return { total: Math.round(phone + stated + long + online), phone, stated, long, online };
}

export function flat(v, ref) {
  if (!v.site?.features?.flatRate) return null;
  const a = app(v, ref)?.total || 0, s = support(v)?.total || 0;
  const auto = v.site.features.autoPay ? 20 : 0;
  return { total: Math.round(a * 0.5 + s * 0.3 + auto), app: r1(a * 0.5), support: r1(s * 0.3), auto };
}

// 이용자 인기: 안드로이드 설치 수 구간(자릿수 기준)과 업체 이름 검색 관심도(가장 높은 곳=100). 콘텐츠 검색어는 쓰지 않는다.
export function popular(v) {
  const i = v.play?.installs || 0, t = v.trend;
  if (!i && t == null) return null;
  const installs = i ? r1(Math.max(0, Math.min(1, (Math.log10(i) - 3) / 3)) * 50) : 0;
  const search = t == null ? 0 : r1(Math.sqrt(Math.max(0, Math.min(100, t)) / 100) * 50);
  return { total: Math.round(installs + search), installs, search };
}

export const SCORERS = { app, flat, support, popular };
