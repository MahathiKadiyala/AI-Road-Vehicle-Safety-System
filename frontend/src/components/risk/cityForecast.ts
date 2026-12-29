// MoRTH, Road Accidents in India 2024 and 2025, million-plus cities, rows 49–50.
// Annual reported crashes only. Never feed these totals into point or route scores.
export const annualCrashes = [
  { city: 'Vijayawada', 2023: 1522, 2024: 1343, 2025: 1105 },
  { city: 'Visakhapatnam', 2023: 1293, 2024: 1283, 2025: 1267 },
];

// Keep jurisdictions separate. State totals overlap the city and district series.
export const regionalCrashes = [
  { area: 'Andhra Pradesh (state)', 2024: 19557, 2025: 19374, source: 'MoRTH, table 5.1',
    url: 'https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf' },
  { area: 'Tirupati district', 2024: 1143, 2025: 1145, source: 'Deccan Chronicle',
    url: 'https://www.deccanchronicle.com/southern-states/andhra-pradesh/major-crimes-dip-recoveries-improve-in-tirupati-district-in-2025-1926842' },
  { area: 'Nellore district', 2024: 843, 2025: 928, source: 'Times of India',
    url: 'https://timesofindia.indiatimes.com/city/vijayawada/crime-rate-in-nellore-dist-goes-up-marginally/articleshow/126276233.cms' },
  { area: 'Guntur district', 2024: 1044, 2025: 894, source: 'Deccan Chronicle',
    url: 'https://www.deccanchronicle.com/southern-states/andhra-pradesh/guntur-posts-13-drop-in-crime-convictions-recoveries-rise-1927163' },
  { area: 'Kurnool district', 2024: 547, 2025: 658, source: 'India Live',
    url: 'https://indialive.net/kurnool-district-witnesses-slight-increase-in-crimes-in-2025/' },
];

export function projectNextYear(previous: number, latest: number) {
  return Math.max(0, latest + (latest - previous));
}
