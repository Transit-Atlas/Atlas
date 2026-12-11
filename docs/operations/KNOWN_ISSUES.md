# Known issues

Ongoing data gaps, feed quirks, and platform limitations that are outside our control, waiting on upstream changes, or documented for follow-up rather than tracked as separate product bugs.

---

## Missing agencies

Permanent blockers only — agencies we cannot add because upstream has no fixed-route GTFS or the feed is dead. Actionable adds belong in [`AGENCY_BACKLOG.md`](../data/AGENCY_BACKLOG.md).

| Agency | Reason | Notes |
|--------|--------|-------|
| Bradford BWG Transit | Hybrid service; no route feed yet | Argo on-demand coverage is represented by a source-backed service-area prototype; the new Holland fixed route still needs a usable route data source |
| Cadillac/Wexford Transit Authority | Demand-response only | Door-to-door service; no conventional fixed-route GTFS found; evaluated 2026 |
| Big Rapids Dial-A-Ride / Mecosta-Osceola Transit Authority | Demand-response only | No conventional local fixed-route GTFS found; evaluated 2026 |
| Roseview Transit (Richmond, Indiana) | Request-based service | No current public fixed-route GTFS found; evaluated 2026 |
| St. Mary Parish Public Transit (Morgan City, Louisiana) | Demand-response only | No conventional local fixed-route GTFS found; evaluated 2026 |
| Wiggins, Mississippi transit service | Demand-response only | No conventional local fixed-route GTFS found; evaluated 2026 |
| Collin County Transit (McKinney, Texas) | On-demand only | No conventional local fixed-route GTFS found; evaluated 2026 |
| Twin Falls public transit | On-demand only | No conventional fixed-route GTFS found; evaluated 2026 |
| Saginaw Transit Authority Regional Services (STARS) | No usable public feed | Fixed-route service exists, but the current agency download requires an authenticated SharePoint link; the public Transitland archive is stale; retry periodically |
| Quincy Transit Lines | No usable public feed | Fixed-route service exists, but no current public static GTFS URL was found; Transitland has a catalogued feed but no accessible current download; retry periodically |
| Lyon County Area Transportation (LCAT) | Expired feed | Emporia has fixed/deviated-fixed service plus demand-response service, but the current public GTFS expires 2025-06-30; retry after the feed is refreshed |
| Dodge City Public Transportation (D-TRAN) | No route shapes | The current GTFS lists three fixed routes but ships an empty `shapes.txt`, so Atlas cannot produce route geometry; retry after the feed is corrected |
| STTR Trois-Rivières | Dead feed | MDB/official URL unreturnable; retry periodically |
| Peterborough Transit | No public GTFS | Metrolinx tmix slug 404; not in MDB; retry periodically |
| Brockville Transit | No public GTFS | Official site publishes schedules and maps, but no public static GTFS URL found; retry periodically |
| Transit Cape Breton | No public GTFS | Not in MDB / Canadian INF sources; retry periodically |
| STS Saguenay | No usable public zip | Données Québec “STS” host serves Sherbrooke (sts.qc.ca), not Saguenay |
| Manchester Transit Authority (NH) | Inactive MDB only | No active public fixed-route GTFS; retry periodically |
| TaM (Montpellier) | No `shapes.txt` on the real network feed | Full official GTFS (`TAM_MMM_GTFS.zip` / mdb-844) and the urbain RT companion both ship schedules + stops only — dry-run yields ~2k stop points and **0 route lines**. Suburbain companion has shapes but is outer-bus only (misses tram + urban). Same class of gap as ilévia (Lille) and CTS (Strasbourg). Blocked for France expansion 2026-07-19 until upstream publishes shapes for the full network. |
| ilévia (Lille) | No `shapes.txt` | Confirmed during France candidate sweep; agency export never includes shape geometry. |
| CTS (Strasbourg) | No `shapes.txt` | Confirmed during France candidate sweep; agency export never includes shape geometry. |

---

## Feed issues

### Feeds sourced from the Mobility Database
Agencies whose official URLs are unstable or rate-limited use the Mobility Database's always-current link (`https://files.mobilitydatabase.org/{id}/latest.zip`), not a dated snapshot. A registry test rejects dated snapshots and the retired `storage.googleapis.com/.../mdb-latest/...` mirror, with a short allowlist for agencies not yet moved — for example `grt`, whose MDB feed is deprecated and whose successor has no `latest.zip`.

If a weekly refresh fails for an agency, check whether the official `feedUrl` in `index.json` is still valid before blaming the pipeline.

### GO Transit dual route IDs
GO Transit publishes two overlapping route ID sets per schedule period (e.g. `04260626-41` and `06260926-41` for route 41). The pipeline deduplicates these by short name, direction, day, display headsign, and route variant, keeping the lower-headway feature. The losing feature's stop headways are discarded. This is expected behaviour.

### Live GTFS-RT feed quirks

| Agency | Issue |
|--------|-------|
| Hamilton | `feed_end_date` in `feed_info.txt` uses quoted CSV values — pipeline strips them correctly as of July 2026. |
| Hamilton / Burlington | GTFS-RT does not include `directionId` or `trip_headsign`. Static trips lookup (`atlas/{slug}-trips.json`) used as fallback. |
| Edmonton | LRT (Capital/Metro/Valley Line West) absent from ETS vehicle positions feed. May be on a separate undocumented feed. |
| Calgary | CTrain absent from GTFS-RT entirely — `routeId` not populated. No live data until Calgary improves their feed. |
| New Orleans RTA | No GTFS-RT feed. Custom XML API only — would need a dedicated adapter. |
| Spokane Transit (STA) | Intermittent protobuf buffer overflow from their server returning malformed/truncated responses. Would match 100% when healthy. |

### Display naming violations

Agency list and card surfaces now use the shared display-parts helper. Live vehicle group headers also include the derived place when one is available. History data does not carry the full agency city metadata, so its region label remains the available secondary context. Recheck this audit if a new agency-name surface is added.

---

## Data quirks (not bugs)

### Non-round GO Transit headways
GO Transit buses frequently show headways like 55 min instead of 60 min. This is accurate — GO schedules are not uniformly spaced. For example, route 94 "to Pickering GO" departs Square One at 09:35, 11:40, 12:35, 13:35, 14:20, 14:50 during Midday — a 2-hour gap followed by clustering. The median gap is genuinely 55 min.

### NRT day/night route pairs
Niagara Transit (Niagara Region Transit) publishes separate daytime and nighttime route numbers (for example, 316 and 416, or 309 and 409). Atlas keeps those published route numbers separate so nighttime service does not make the daytime route appear more frequent than its schedule.

### NRT 209/216 auxiliary GTFS trips
The NRT feed includes two- and three-stop records for routes 209 and 216 that are marked as ordinary passenger trips but are not part of the published route frequency. Atlas removes those malformed auxiliary patterns during preprocessing so routes 209 and 216 do not appear to run every 1–5 minutes. See [#194](https://github.com/Transit-Atlas/Atlas/issues/194), linked to the broader route-service metrics issue [#186](https://github.com/Transit-Atlas/Atlas/issues/186).

### Commuter rail shape selection
GO Rail routes have multiple shape variants (local vs express, different terminal branches). The pipeline selects the shape associated with the most-common headsign per direction. Shapes for minor branches (e.g. Barrie South short-turns) may not render.

---

## Platform limitations

### GTFS-Flex / on-demand transit zones
On-demand zones (29 services as of 2026-10-11) are drawn on beta and preview only. One flag, `ON_DEMAND_PUBLIC` in `shared/config.ts`, controls the zones, the On-demand filter chip and the standalone on-demand agencies on the public site (CIV-23).

- Zones come from agency GTFS-Flex feeds or official published maps, kept as front-end data under `src/data/`. Eligibility-only services (paratransit) are never drawn.
- Zones without published hours are drawn faded so they never read as confirmed service (C-TRAN The Current, some Edmonton zones).
- A missing zone must not read as "no on-demand service here". Agencies known to run on-demand service that isn't mapped yet get a note on their card, and partly mapped services name the missing part (`src/data/onDemandCoverage.ts`, sourced from the outreach tracker). Choosing the On-demand filter shows a map note that coverage is still growing.
- Zones are not generated by the GTFS pipeline and are not counted as fixed-route frequency data.

### No amenity data
GTFS contains almost no stop-level amenity data (shelters, accessibility, real-time displays). Any amenity overlay would require a separate data source (OpenStreetMap, agency open data portals, or manual digitization). No current plan to add this.

### GBFS (bike share) not integrated
GBFS is a separate spec for shared micromobility (Bike Share Toronto, etc.). Atlas does not currently ingest GBFS feeds. Would require a separate pipeline and render layer.

### Routes with no published shape show schedules, not lines
A route/direction whose GTFS has no usable shape is published as a point feature with `noRouteShape: true`
instead of being dropped ([#596](https://github.com/Transit-Atlas/Atlas/pull/596)). It keeps its route card and
frequency data, but PMTiles carry lines only, so no route line is drawn. An agency whose routes are all
shapeless is treated as schedule-only and does not fail the tile coverage gate.
