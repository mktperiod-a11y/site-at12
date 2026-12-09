// 검색 관심도 병합: 이번 주에 받은 묶음만 새 값으로 바꾸고, 받지 못한 업체는 지난 값을 그대로 둔다.
// groups: [{ ids: [기준, …업체], avg: [기준 평균, …업체 평균] } 또는 { ids, error }]
export function mergeTrends(old, groups, day, anchor) {
  const out = { collectedAt: old.collectedAt || null, source: '구글 트렌드(한국, 최근 3개월, 업체 이름 검색)', anchor, values: { ...(old.values || {}) }, failed: [] };
  let got = 0;
  for (const g of groups) {
    const rest = g.ids.slice(1);
    if (g.error || !g.avg || !(g.avg[0] > 0)) { out.failed.push(`${rest.join('·')}: ${g.error || '기준 업체 값이 0'}`); continue; }
    out.values[anchor] = { index: 100, seenAt: day };
    rest.forEach((id, k) => { out.values[id] = { index: Math.round((g.avg[k + 1] / g.avg[0]) * 1000) / 10, seenAt: day }; got++; });
  }
  if (got) out.collectedAt = day;
  return { out, got };
}
