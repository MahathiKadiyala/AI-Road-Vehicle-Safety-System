# Andhra Pradesh crash data

Annual reported crashes from the Ministry of Road Transport and Highways, Road Accidents in India, million-plus cities table, rows 49 and 50. The [2024 report](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%20-%202024.pdf#page=120) and [2025 report](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf#page=123) agree on the overlapping year.

| City | 2023 | 2024 | 2025 |
| --- | ---: | ---: | ---: |
| Vijayawada | 1,522 | 1,343 | 1,105 |
| Visakhapatnam | 1,293 | 1,283 | 1,267 |

## Exploratory check

Crash history displays a 2026 projection for each city. Add the change from 2024 to 2025 to the 2025 count, with a floor of zero. This yields 867 for Vijayawada and 1,251 for Visakhapatnam. The year stays fixed until new annual records are verified. Run `node frontend/tests/cityForecast.test.mjs` with Node 24 to check the arithmetic.

Using 2023 and 2024 to estimate 2025 yielded these absolute errors in crash counts.

| Method | Vijayawada | Visakhapatnam |
| --- | ---: | ---: |
| Repeat last year | 238 | 16 |
| Average two years | 327.5 | 21 |
| Continue the last annual change | 59 | 6 |

Only one year is available for comparison. Selecting a method on these two observations leaves no independent test. Annual totals depend on traffic exposure and reporting. Do not use them to rate a road, compare trip safety or adjust routes.

## Local model requirements

The current recurrence workflow needs five consecutive years of comparable coverage. Request anonymized annual crash counts by 0.01-degree cell from the AP data custodian, with the grid origin, coverage mask, deduplication rules and missing-coordinate rates. The existing grid uses floor(latitude × 100) and floor(longitude × 100) in WGS84. A missing cell must be distinguished from a covered cell with no crashes. No names, vehicle numbers or case narratives are needed.

The [AP Transport Department](https://www.aptransport.org/html/statistics_accident.html) provides broader summaries. The [national highway black spot list](https://sansad.in/getFile/annex/256/AU3136.pdf?source=pqars#page=3) contains selected locations and chainages. Neither supplies the complete annual cell counts needed for this target.
