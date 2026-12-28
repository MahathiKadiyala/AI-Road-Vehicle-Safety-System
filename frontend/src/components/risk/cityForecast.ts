// MoRTH, Road Accidents in India 2024 and 2025, million-plus cities, rows 49–50.
// Annual reported crashes only. Never feed these totals into point or route scores.
export const annualCrashes = [
  { city: 'Vijayawada', 2023: 1522, 2024: 1343, 2025: 1105 },
  { city: 'Visakhapatnam', 2023: 1293, 2024: 1283, 2025: 1267 },
];

export function projectNextYear(previous: number, latest: number) {
  return Math.max(0, latest + (latest - previous));
}
