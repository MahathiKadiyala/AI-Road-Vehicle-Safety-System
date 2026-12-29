// Bandar Town report, tables 3.1 and 7.2. Selected sites only, not individual crashes.
export const bandarSource = 'https://www.scribd.com/document/1013326596/IRC131-BlackSpot-Report-BandarTown';
export const bandarSites = [
  { name: 'Chintaguntapalem', lat: 16.1682, lon: 81.1196, counts: [0, 2, 1, 0, 5, 4] },
  { name: 'D-Mart, Machavaram', lat: 16.1968, lon: 81.1390, counts: [0, 1, 3, 2, 3, 4] },
  { name: 'Balaramunipet', lat: 16.1890, lon: 81.1245, counts: [2, 2, 3, 4, 2, 2] },
  { name: 'Machavaram Mettu', lat: 16.2082, lon: 81.1422, counts: [2, 1, 1, 0, 2, 2] },
  { name: 'Kalekhanpeta Bypass', lat: 16.1641, lon: 81.1079, counts: [2, 2, 2, 5, 2, 0] },
  { name: 'Rajupet', lat: 16.1841, lon: 81.1166, counts: [1, 1, 0, 0, 3, 1] },
  { name: 'Housing Board Colony', lat: 16.2001, lon: 81.1338, counts: [0, 4, 8, 0, 0, 1] },
];

// Constant-rate Poisson maximum likelihood with equal annual observation periods.
export function fitRates(years: number) {
  if (!Number.isInteger(years) || years < 1 || years > 6) throw new RangeError('Expected 1–6 years');
  const rates = bandarSites.map(s => s.counts.slice(0, years).reduce((a, b) => a + b, 0) / years);
  const total = rates.reduce((a, b) => a + b, 0);
  return { rates, total, pooled: total / rates.length };
}

// Local projection for a 100 m proximity notice. Never infer road identity or rank routes.
export function nearbyBandarSites(line: [number, number][]) {
  const nearby = new Set<string>();
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1], [c, d] = line[i];
    if (Math.abs(c - a) > 180 || Math.max(a, c) < 81.10 || Math.min(a, c) > 81.15 ||
        Math.max(b, d) < 16.16 || Math.min(b, d) > 16.22) continue;
    const dx = (c - a) * 106900, dy = (d - b) * 110700;
    const length2 = dx * dx + dy * dy;
    for (const site of bandarSites) {
      const x = (site.lon - a) * 106900, y = (site.lat - b) * 110700;
      const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
      if (Math.hypot(x - t * dx, y - t * dy) <= 100) nearby.add(site.name);
    }
  }
  return [...nearby];
}
