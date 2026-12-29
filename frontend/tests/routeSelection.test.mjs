import assert from 'node:assert/strict';
import { leadingRoute } from '../src/components/map/routeSelection.ts';

const route = rank => ({ is_mock: false, assessment: rank ? { rank } : null });
const comparison = (...ranks) => ({ is_mock: false, routes: ranks.map(route) });
assert.equal(leadingRoute(comparison(2, 1, 3)), 1);
assert.equal(leadingRoute(comparison(1, 2)), 0);
assert.equal(leadingRoute(comparison(3, 1, 1)), null);
assert.equal(leadingRoute(comparison(1)), null);
assert.equal(leadingRoute(comparison(1, null)), null);
assert.equal(leadingRoute({ ...comparison(1, 2), is_mock: true }), null);
assert.equal(leadingRoute({ routes: [route(1), { ...route(2), is_mock: true }] }), null);
