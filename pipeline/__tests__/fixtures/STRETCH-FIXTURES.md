# Stretch selector fixtures (frequency focus step 3)

Each folder is one route's trips on the services active on one date, cut from the stable zips in
`Atlas-worktrees/_feeds/` (`cut_fixture.py <zip> <out> <date> <route>`). Expected values in
`tripSets.test.ts` are the GTFS oracle's at the middle stop
(`scripts/handcheck/stretch-departures.py --at mid --tails`).

CIV-1348: the night rule reads a weekday morning against the Sunday evening before it (and a Saturday
morning against Friday's), so a one-date cut of a route whose night trips are written past 24:00 and whose
day service starts before 5:00 reads an empty Sunday as nobody running until the first morning bus. The
LA Metro fixtures (105, 240, 40, 51; lacmta-105 and lacmta-40-weekday are the same 2026-10-21 cuts) and
nyct-subway-night-weekday carry the previous service day too, merged with `merge-fixture.py` (union of the cuts' rows).

CIV-1384: a night now belongs to the service day it starts on, so each day is read with the morning AFTER it (a
Weekday with its own morning and Saturday's, Saturday with Sunday's, Sunday with a Weekday's). A day type missing from
a cut is not known and the day's own morning stands in, but a day type present only in part is read as it is: the CTA
9, 77 and 87 weekday cuts held a few Saturday-morning owl trips (a Tuesday-to-Saturday service), so they now carry the
whole Saturday too (2026-10-24, merged).

| Fixture | Source zip | Date | Route |
|---|---|---|---|
| ttc-507-weekday | `_feeds/_live-data/ttc.zip` (2026-10-14) | 2026-10-21 | 507 |
| ttc-134-weekday | same | 2026-10-21 | 134 |
| ttc-123-weekday | same | 2026-10-21 | 123 |
| ttc-102-weekday | same | 2026-10-21 | 102 |
| ttc-94-weekday | same | 2026-10-21 | 94 |
| ttc-505-weekday | same | 2026-10-21 | 505 |
| ttc-63-weekday | same | 2026-10-21 | 63 |
| ttc-25-weekday | same | 2026-10-21 | 25 |
| ttc-900-weekday | same | 2026-10-21 | 900 |
| ttc-353-395-weekday | same | 2026-10-21 | 353, 395 |
| lacmta-105 | `_feeds/lacmta/20270401-fresh.zip` (re-cut from the archive zip 20261212-cb1a2283abecc0af, same JUNE26 services) | 2026-10-21 + 2026-10-18 (Sunday, merged; CIV-1348) | 105 |
| cta-134-143-weekday | `_feeds/cta/20261130-fresh.zip` | 2026-10-21 | 134, 143 |
| ttc-300-weekday-night | same | 2026-10-21 | 300 |
| capmetro-7-weekday | `_feeds/capmetro/20270109-fresh.zip` | 2026-10-21 | 7 |
| cta-108-x9-weekday | `_feeds/cta/20261130-fresh.zip` | 2026-10-21 | 108, X9 |
| ttc-119-133-336-weekday | `_feeds/ttc/20261031-fresh.zip` | 2026-10-21 | 119, 133, 336, 337 |
| ttc-76-weekday | `_feeds/ttc/20261031-fresh.zip` | 2026-10-21 | 76 |
| septa-t3-saturday | `_feeds/septa/20270220-fresh.zip` | 2026-10-24 | T3 |
| septa-113-44-weekday | `_feeds/septa/20270220-fresh.zip` | 2026-10-21 | 113, 44 |
| miway-45-weekday | `_feeds/miway/20261220-fresh.zip` | 2026-10-21 | 45 |
| translink-321-weekday | `_feeds/translink/20270103-fresh.zip` | 2026-10-21 | 321 |
| rtd-denver-first-trips-weekday | `_feeds/rtd-denver/20270102-fresh.zip` | 2026-10-21 | A, 45, 15 |
| lacmta-240-owl-weekday | same | 2026-10-21 + 2026-10-18 (Sunday, merged; CIV-1348) | 240 |
| translink-n24-handover-weekday | `_feeds/translink/20270103-fresh.zip` | 2026-10-23 + 2026-10-24 (merged: a Friday and the Saturday after it, for the Friday-night handover) | N24, 014, 240, 228, 255 |
| translink-n24-handover-no-saturday | `_feeds/translink/20270103-fresh.zip` | 2026-10-21 (weekday service only) | N24, 014, 240, 228, 255 |
| translink-n24-alone-weekday | `_feeds/translink/20270103-fresh.zip` | 2026-10-21 | N24 |
| stm-376-handover-weekday | `_feeds/stm/20261025-fresh.zip` | 2026-10-21 | 376, 470, 68, 215, 205 |
| translink-n24-night-routes-weekday | `_feeds/translink/20270103-fresh.zip` | 2026-10-21 | N24, N20, N8, N19, N35 |
| samtrans-397-saturday-night | `_feeds/samtrans/20261114-fresh.zip` | 2026-10-24 + 2026-10-25 (merged) | 397, 292, ECR, 296O, ECRO |
| samtrans-397-saturday-only | same | 2026-10-24 | same |
| samtrans-397-sunday-night | same | 2026-10-25 + 2026-10-26 (merged) | same |
| rtd-denver-first-trips-weekend | `_feeds/rtd-denver/20270102-fresh.zip` | 2026-10-24 + 2026-10-25 (merged) | A, 45, 15 |
| lacmta-240-owl-weekend | same | 2026-10-24 + 2026-10-25 + 2026-10-23 (Friday, merged; CIV-1348) | 240 |
| ttc-110-79-sunday | `_feeds/ttc/20261031-fresh.zip` | 2026-10-25 | 110, 79 |
| ttc-952-weekday | `_feeds/ttc/20261031-fresh.zip` | 2026-10-21 | 952 |
| go-88-saturday | `_feeds/go/20261127-fresh.zip` | 2026-10-24 | 88 |
| ttc-133-weekday-r2 | R2 `gtfs/archive/ttc/20261031-79294c53420b9859.zip` (the reprocess source; differs from `_feeds/ttc/20261031-fresh.zip`) | 2026-10-21 | 133 |
| translink-748-weekday | R2 `gtfs/archive/translink/20270103-ac5f83a35d4c7906.zip` | 2026-10-21 | 748 |
| translink-749-saturday | same | 2026-10-24 | 749 |
| octranspo-226-weekday | `_feeds/octranspo/20261109-fresh.zip` | 2026-10-21 | 226 |
| cta-9-weekday | `_feeds/cta/20261130-fresh.zip` | 2026-10-21 + 2026-10-24 (Saturday, merged; CIV-1384) | 9 |
| cta-77-weekday | `_feeds/cta/20261130-fresh.zip` | 2026-10-21 + 2026-10-24 (Saturday, merged; CIV-1384) | 77 |
| cta-93-sunday | `_feeds/cta/20261130-fresh.zip` | 2026-10-18 | 93 |
| cta-87-weekday | `_feeds/cta/20261130-fresh.zip` | 2026-10-21 + 2026-10-24 (Saturday, merged; CIV-1384) | 87 |
| nyct-subway-night-weekday | `_feeds/nyct-subway/20261031-fresh.zip` (re-cut from the archive zip 20261031-2c9e69b82ac596a2, same services) | 2026-10-21 + 2026-10-18 (Sunday, merged; CIV-1348) | 3, 5, M, N, R |
| nyct-subway-s-weekday | `_feeds/nyct-subway/20261031-fresh.zip` | 2026-10-21 | S (FS, GS, H) |
| septa-66-weekday | `_feeds/septa/20270220-fresh.zip` | 2026-10-21 | 66 |
| septa-67-weekday | `_feeds/septa/20270220-fresh.zip` | 2026-11-18 | 67 |
| septa-55-weekday | `_feeds/septa/20270220-fresh.zip` | 2026-11-18 | 55 |
| translink-044-weekday | `_feeds/translink/20270103-fresh.zip` | 2026-10-21 | 044 |
| ttc-63-saturday | same | 2026-10-17 | 63 |
| ttc-301-weekday-night | same | 2026-10-21 | 301 |
| ttc-320-weekday-night | same | 2026-10-21 | 320 |
| cta-36-saturday | `_feeds/cta/20261130-fresh.zip` | 2026-10-17 | 36 |
| lacmta-51-weekday | same | 2026-10-21 + 2026-10-18 (Sunday, merged; CIV-1348) | 51 |
| yrt-viva-weekday | `_feeds/yrt/20261031-fresh.zip` | 2026-10-21 | Viva blue, purple, orange, yellow |
| mbta-436-weekday | `_feeds/mbta/20261212-fresh.zip` | 2026-10-21 | 436 |

Where the middle-stop number differs from the spec's dispatch-end or hand value:

- TTC 102: with the steady-pattern gate (step 3 review), the Major Mackenzie branch (102D, 18% of
  trips, every 30 all day) is regular, so the route reads 30, range 5-30.
- TTC 29: neither direction has a tail on this feed (main stretches of 45 and 44 stops), so the
  route reads 8, not 16. The tail thresholds themselves are pinned on synthetic trips.
- MBTA 436 PM: the middle stop's full-window wait is 69 (dir 0), against step 2a's 57.
- TTC 63: the oracle counts both the arriving and the departing trip at Ossington (113 departures,
  median 2); the selector, like stopDepsByGroup, counts a chained trip's end once, as the next
  trip's departure.

- soundtransit-1-line-weekday (CIV-226): Sound Transit 1 Line, cut 2026-11-04 from the 2027-03-28 archive zip;
  its calendar_dates removals are dropped so the pinned read week (from 2026-11-09) has service. Trips alternate
  between the two Federal Way Downtown platforms S07-T1 and S07-T2 (children of S07), 60 each per direction.
