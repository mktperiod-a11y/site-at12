// 쓰임새별 점수(각 100점). 콘텐츠 양은 반영하지 않는다. 산식은 /criteria/ 페이지에 그대로 공개한다.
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

export function support(v) {
  if (!v.site?.readable) return null;
  const s = v.site.support || {};
  const phone = s.phone ? 25 : 0;
  const stated = s.hours ? 15 : 0;
  const long = r1((Math.min(8, netHours(s)) / 8) * 35);
  const online = v.site.features?.online24 ? 25 : 0;
  return { total: Math.round(phone + stated + long + online), phone, stated, long, online };
}

export function flat(v, ref) {
  if (!v.site?.features?.flatRate) return null;
  const a = app(v, ref)?.total || 0, s = support(v)?.total || 0;
  const auto = v.site.features.autoPay ? 20 : 0;
  return { total: Math.round(a * 0.5 + s * 0.3 + auto), app: r1(a * 0.5), support: r1(s * 0.3), auto };
}

export function easy(v) {
  if (!v.site?.readable) return null;
  const f = v.site.features || {};
  const sns = f.snsLogin ? 35 : 0, phone = f.phoneLogin ? 15 : 0, web = v.mobileUrl ? 15 : 0;
  const appOn = v.ios || v.play ? 20 : 0, help = v.site.support?.hours ? 15 : 0;
  return { total: sns + phone + web + appOn + help, sns, phone, web, app: appOn, help };
}

export const SCORERS = { app, flat, support, easy };
