# Andhra Pradesh crash data

Annual reported crashes from the Ministry of Road Transport and Highways, Road Accidents in India, million-plus cities table, rows 49 and 50. The [2024 report](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%20-%202024.pdf#page=120) and [2025 report](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf#page=123) agree on the overlapping year.

| City | 2023 | 2024 | 2025 |
| --- | ---: | ---: | ---: |
| Vijayawada | 1,522 | 1,343 | 1,105 |
| Visakhapatnam | 1,293 | 1,283 | 1,267 |

## Additional reporting areas

| Reporting area and source | 2024 | 2025 | 2026 trend estimate |
| --- | ---: | ---: | ---: |
| [Andhra Pradesh, MoRTH table 5.1](https://morth.gov.in/backend/documents/uploaded/Road%20Accidents%20in%20India%202025.pdf) | 19,557 | 19,374 | 19,191 |
| [Tirupati district, Deccan Chronicle](https://www.deccanchronicle.com/southern-states/andhra-pradesh/major-crimes-dip-recoveries-improve-in-tirupati-district-in-2025-1926842) | 1,143 | 1,145 | 1,147 |
| [Nellore district, Times of India](https://timesofindia.indiatimes.com/city/vijayawada/crime-rate-in-nellore-dist-goes-up-marginally/articleshow/126276233.cms) | 843 | 928 | 1,013 |
| [Guntur district, Deccan Chronicle](https://www.deccanchronicle.com/southern-states/andhra-pradesh/guntur-posts-13-drop-in-crime-convictions-recoveries-rise-1927163) | 1,044 | 894 | 744 |
| [Kurnool district, India Live](https://indialive.net/kurnool-district-witnesses-slight-increase-in-crimes-in-2025/) | 547 | 658 | 769 |

Guntur totals combine fatal and non-fatal cases (429 + 615 and 322 + 572). Kurnool reports 270 + 277 and 278 + 380.

The four district series come from reporting on year-end police reviews. They have only two observations here, so no backtest is available for them. Reporting cutoffs, boundaries and counting practices may differ. Each projection assumes the same reporting area and definition in 2026. State figures overlap smaller areas.

## Machilipatnam site estimates

The [Bandar Town report](https://www.scribd.com/document/1013326596/IRC131-BlackSpot-Report-BandarTown)
provides seven selected site coordinates in table 7.2 and annual counts in table 3.1.
The annual totals sum to 80. The cover and inventory disagree on fatalities, so severity
is excluded. The underlying FIRs and point locations have not been independently verified.
The entries are representative points, not GPS traces of individual crashes or road geometries.

The experimental Poisson model in `frontend/src/components/risk/bandarSites.ts` assumes
equal annual observation periods. Each fitted annual rate is the mean of prior counts.
The pooled baseline gives all sites the same rate. Each test uses only earlier years for fitting.

| Test year | Site mean absolute error | Pooled mean absolute error |
| --- | ---: | ---: |
| 2024 | 1.96 | 1.18 |
| 2025 | 1.43 | 1.16 |

Errors are crashes per site. Selection used the entire reporting period, so these retrospective
checks cannot establish performance on unseen roads. Only the pooled 2026 total is displayed
(80 divided by six years, rounded to 13). The route panel shows historical proximity within
approximately 100 metres, an interface choice that can include adjacent roads. No estimates
affect ranking. Scores require independently validated coverage including comparison roads,
geometry and exposure. Review source permissions before any broader reuse.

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

The [Visakhapatnam NH16 study](https://doi.org/10.1007/s12145-024-01271-0) reports four Gajuwaka and three PM Palem cluster ranges from the 2014–2016 fatal crash sample. Route comparison shades a range only when the selected route crosses its interior. The published bounds can include adjacent roads. They provide no recent annual counts or control sample. The app keeps this evidence separate from active reports, route ranking and predictions.

For actual road segments, request five years of consistent coverage using the [unsent email draft](ap-road-safety-request.md). The [state directory](https://aptransport.org/html/aboutus-organisational-structure-comm-office.html) lists the road safety office. A segment model needs a stable road network, including roads without recorded crashes, and permission to use the data.

### Checking authorized road data

Keep the source under the ignored `datasets/` folder. Normalize to a UTF-8 CSV with exactly these fields.

| Field | Meaning |
| --- | --- |
| state | AP |
| segment_id | Stable identifier for one segment |
| corridor_id | Stable route or corridor identifier used for geographic holdouts |
| year | One row per segment for each year from 2021 through 2025 |
| coverage | Use `complete` only when the custodian confirms full reporting |
| crashes | Count of distinct reported crashes, including explicit zeros |
| wkt | Quoted WGS84 LINESTRING in longitude, latitude order |

From `backend`, run `python -m app.ml.risk.ap_segments ../datasets/ap_segments.csv` for validation only. The coordinate envelope catches common mistakes but does not verify state boundaries. Check jurisdiction, geographic overlaps, reporting completeness and reuse rights with the custodian.

After review, adding `--evaluate` fits a temporary logistic baseline using the two prior annual counts. It holds out corridors and years for validation (2024) and testing (2025), and reports the test Brier score alongside a training-prevalence baseline. Review sample size, calibration, segment length, reporting bias, traffic exposure and road matching before considering deployment. The command never installs a model. Route ranking continues to exclude these projections.

The older Karnataka model uses 0.01-degree cells. Grid-level counts cannot reliably distinguish parallel roads, ramps or intersections.

The [AP Transport Department](https://www.aptransport.org/html/statistics_accident.html) provides broader summaries. The [national highway black spot list](https://sansad.in/getFile/annex/256/AU3136.pdf?source=pqars#page=3) contains selected locations and chainages. Neither supplies the complete annual cell counts needed for this target.
