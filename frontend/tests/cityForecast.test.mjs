import assert from 'node:assert/strict';
import { bandarSites, fitRates, nearbyBandarSites } from '../src/components/risk/bandarSites.ts';
import { annualCrashes, regionalCrashes, projectNextYear } from '../src/components/risk/cityForecast.ts';

assert.deepEqual(regionalCrashes.map(r => [r.area, projectNextYear(r[2024], r[2025])]),
  [['Andhra Pradesh (state)', 19191], ['Tirupati district', 1147], ['Nellore district', 1013],
    ['Guntur district', 744], ['Kurnool district', 769]]);

assert.deepEqual(annualCrashes.map(r => [
  r.city, projectNextYear(r[2024], r[2025]),
  Math.abs(projectNextYear(r[2023], r[2024]) - r[2025]),
]), [['Vijayawada', 867, 59], ['Visakhapatnam', 1251, 6]]);
assert.equal(projectNextYear(100, 10), 0);
assert.equal(projectNextYear(10, 15), 20);

assert.deepEqual(Array.from({ length: 6 }, (_, i) =>
  bandarSites.reduce((n, site) => n + site.counts[i], 0)), [7, 13, 18, 11, 17, 14]);
assert.equal(Math.round(fitRates(6).total), 13);
assert.throws(() => fitRates(7), RangeError);
for (const years of [4, 5]) {
  const { rates, pooled } = fitRates(years);
  const mae = predict => bandarSites.reduce((sum, site, i) =>
    sum + Math.abs(site.counts[years] - predict(i)), 0) / bandarSites.length;
  const siteError = mae(i => rates[i]);
  const pooledError = mae(() => pooled);
  console.log(2020 + years, { siteError, pooledError });
  assert.ok(siteError > pooledError);
}
const segment = [[81.11, 16.1682], [81.13, 16.1682]];
assert.deepEqual(nearbyBandarSites([...segment, ...segment]), ['Chintaguntapalem']);
assert.deepEqual(nearbyBandarSites([[81.11, 16.17], [81.13, 16.17]]), []);
assert.deepEqual(nearbyBandarSites([[179, 16.1682], [-179, 16.1682]]), []);
assert.deepEqual(nearbyBandarSites([[80, 16], [80, 16]]), []);
