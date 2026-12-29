import assert from 'node:assert/strict';
import { annualCrashes, regionalCrashes, projectNextYear } from '../src/components/risk/cityForecast.ts';

assert.deepEqual(regionalCrashes.map(r => [r.area, projectNextYear(r[2024], r[2025])]),
  [['Andhra Pradesh (state)', 19191], ['Tirupati district', 1147], ['Nellore district', 1013]]);

assert.deepEqual(annualCrashes.map(r => [
  r.city, projectNextYear(r[2024], r[2025]),
  Math.abs(projectNextYear(r[2023], r[2024]) - r[2025]),
]), [['Vijayawada', 867, 59], ['Visakhapatnam', 1251, 6]]);
assert.equal(projectNextYear(100, 10), 0);
assert.equal(projectNextYear(10, 15), 20);
