import type { RouteComparison } from '../../services/api';

// Keep the provider default on a tie or if any alternative lacks evidence.
export function leadingRoute(data: RouteComparison): number | null {
  if (data.is_mock || data.routes.length < 2 ||
      data.routes.some(r => r.is_mock || !r.assessment)) return null;
  const leaders = data.routes.filter(r => r.assessment?.rank === 1);
  return leaders.length === 1 ? data.routes.indexOf(leaders[0]) : null;
}
