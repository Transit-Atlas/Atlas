# MCP gate: answers changed by this update

Snapshot release-mxg3fst5. 60 changed, 0 new, 0 gone. Read each before merging (CIV-3199).

## route-mbta-1-sat

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "1",
-  "name": "1 — Harvard Square - Nubian Station",
-  "mode": "Bus",
-  "day": "Saturday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 14,
-    "shown": "every 14 min",
-    "filter": {
-     "wait": 14,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 13 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 14 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 10 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 13,
-    "shown": "every 13 min",
-    "filter": {
-     "wait": 13,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 13 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 13 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 30,
-    "shown": "every 15–30 min",
-    "meaning": "every 15 min on the busiest part of the route, every 30 min on the quietest part",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 15 min, with one 30 min gap"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 15 min until 1:38 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave opp Christian Science Ctr"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (11), but no regular frequency",
-    "meaning": "Of these 11, 4 end the night, the last boarding at 2:18 AM (after midnight), and 7 start the morning, in the 5 AM hour",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "during the 5 AM hour",
-    "last": "2:04 AM (after midnight)",
-    "breaks": [],
-    "from": "Nubian",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave @ Newbury St",
-     "time": "2:17 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "5:05 AM",
-    "last": "2:18 AM (after midnight)",
-    "breaks": [],
-    "from": "Massachusetts Ave opp Holyoke St",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave opp Christian Science Ctr",
-     "time": "2:37 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "2:18 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Harvard",
-    "from": "Nubian",
-    "to": "Massachusetts Ave opp Holyoke St",
-    "stops": 24,
-    "trips": 113
-   },
-   {
-    "direction": "1",
-    "towards": "Nubian",
-    "from": "Massachusetts Ave opp Holyoke St",
-    "to": "Nubian",
-    "stops": 24,
-    "trips": 110
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "sameNameRoutes": [
-   {
-    "route": "66",
-    "mode": "Bus",
-    "service": {
-     "first": "during the 5 AM hour",
-     "last": "2:09 AM (after midnight)",
-     "breaks": []
-    }
-   }
-  ],
-  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Saturday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "1",
+  "name": "1 — Harvard Square - Nubian Station",
+  "mode": "Bus",
+  "day": "Saturday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 14,
+    "shown": "every 14 min",
+    "filter": {
+     "wait": 14,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 13 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 14 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 10 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 13,
+    "shown": "every 13 min",
+    "filter": {
+     "wait": 13,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 13 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 13 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 30,
+    "shown": "every 15–30 min",
+    "meaning": "every 15 min on the busiest part of the route, every 30 min on the quietest part",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 15 min, with one 30 min gap"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 15 min until 1:38 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave opp Christian Science Ctr"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (11), but no regular frequency",
+    "meaning": "Of these 11, 4 end the night, the last boarding at 2:18 AM (after midnight), and 7 start the morning, in the 5 AM hour",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "during the 5 AM hour",
+    "last": "2:04 AM (after midnight)",
+    "breaks": [],
+    "from": "Nubian",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave @ Newbury St",
+     "time": "2:17 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "5:05 AM",
+    "last": "2:18 AM (after midnight)",
+    "breaks": [],
+    "from": "Massachusetts Ave opp Holyoke St",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave opp Christian Science Ctr",
+     "time": "2:37 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "2:18 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Harvard",
+    "from": "Nubian",
+    "to": "Massachusetts Ave opp Holyoke St",
+    "stops": 24,
+    "trips": 113
+   },
+   {
+    "direction": "1",
+    "towards": "Nubian",
+    "from": "Massachusetts Ave opp Holyoke St",
+    "to": "Nubian",
+    "stops": 24,
+    "trips": 110
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "sameNameRoutes": [
+   {
+    "route": "66",
+    "mode": "Bus",
+    "service": {
+     "first": "during the 5 AM hour",
+     "last": "2:09 AM (after midnight)",
+     "breaks": []
+    }
+   }
+  ],
+  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Saturday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-mbta-1-sat-window

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "1",
-  "name": "1 — Harvard Square - Nubian Station",
-  "mode": "Bus",
-  "day": "Saturday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 14,
-    "shown": "every 14 min",
-    "filter": {
-     "wait": 14,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 13 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 14 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 10 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 13,
-    "shown": "every 13 min",
-    "filter": {
-     "wait": 13,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 13 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 13 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 30,
-    "shown": "every 15–30 min",
-    "meaning": "every 15 min on the busiest part of the route, every 30 min on the quietest part",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 15 min, with one 30 min gap"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 15 min until 1:38 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave opp Christian Science Ctr"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (11), but no regular frequency",
-    "meaning": "Of these 11, 4 end the night, the last boarding at 2:18 AM (after midnight), and 7 start the morning, in the 5 AM hour",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "during the 5 AM hour",
-    "last": "2:04 AM (after midnight)",
-    "breaks": [],
-    "from": "Nubian",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave @ Newbury St",
-     "time": "2:17 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "5:05 AM",
-    "last": "2:18 AM (after midnight)",
-    "breaks": [],
-    "from": "Massachusetts Ave opp Holyoke St",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave opp Christian Science Ctr",
-     "time": "2:37 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "2:18 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Harvard",
-    "from": "Nubian",
-    "to": "Massachusetts Ave opp Holyoke St",
-    "stops": 24,
-    "trips": 113
-   },
-   {
-    "direction": "1",
-    "towards": "Nubian",
-    "from": "Massachusetts Ave opp Holyoke St",
-    "to": "Nubian",
-    "stops": 24,
-    "trips": 110
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "sameNameRoutes": [
-   {
-    "route": "66",
-    "mode": "Bus",
-    "service": {
-     "first": "during the 5 AM hour",
-     "last": "2:09 AM (after midnight)",
-     "breaks": []
-    }
-   }
-  ],
-  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
-  "window": "10 AM–6 PM",
-  "hourly": [
-   {
-    "towards": "Harvard",
-    "timesAt": "Massachusetts Ave @ Newbury St",
-    "byHour": [
-     {
-      "hour": "10–11 AM",
-      "every": "every 11 min"
-     },
-     {
-      "hour": "11 AM–12 PM",
-      "every": "every 10 min"
-     },
-     {
-      "hour": "12–1 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "1–2 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "2–3 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "3–4 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "4–5 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "5–6 PM",
-      "every": "every 9 min"
-     }
-    ]
-   },
-   {
-    "towards": "Nubian",
-    "timesAt": "Massachusetts Ave opp Christian Science Ctr",
-    "byHour": [
-     {
-      "hour": "10–11 AM",
-      "every": "every 12 min"
-     },
-     {
-      "hour": "11 AM–12 PM",
-      "every": "every 10 min"
-     },
-     {
-      "hour": "12–1 PM",
-      "every": "every 10 min"
-     },
-     {
-      "hour": "1–2 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "2–3 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "3–4 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "4–5 PM",
-      "every": "every 9 min"
-     },
-     {
-      "hour": "5–6 PM",
-      "every": "every 9 min"
-     }
-    ]
-   }
-  ],
-  "windowNote": "The window 10 AM–6 PM overlaps these Atlas periods: Midday (9 AM–3 PM), PM peak (3–7 PM). Hourly figures are the typical wait in trips leaving that hour.",
-  "hourlyNote": "Each column is one branch's own frequency by hour, measured at the same stop as the map (timesAt): the stop where the map and the route card's hour chart read that part of the route, or the branch's end stop where it has none. Where that stop is on a stretch several branches share, the column counts all their trips and its towards names each of them. On a long route those hours can run later than departures from the first stop. Such a column's sharedStretch names the stretch all those branches run, by its first and last stops, and each hour's eachBranch gives each branch's own frequency: the column's figure holds only on that stretch, so say where it applies and how often each branch runs on its own. Branches that end at the same stop share their trips, so the direction as a whole runs more often than any one column says. For departures at one stop, use stop_frequency.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Saturday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "1",
+  "name": "1 — Harvard Square - Nubian Station",
+  "mode": "Bus",
+  "day": "Saturday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 14,
+    "shown": "every 14 min",
+    "filter": {
+     "wait": 14,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 13 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 14 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 10 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 13,
+    "shown": "every 13 min",
+    "filter": {
+     "wait": 13,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 13 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 13 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 30,
+    "shown": "every 15–30 min",
+    "meaning": "every 15 min on the busiest part of the route, every 30 min on the quietest part",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 15 min, with one 30 min gap"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 15 min until 1:38 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave opp Christian Science Ctr"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (11), but no regular frequency",
+    "meaning": "Of these 11, 4 end the night, the last boarding at 2:18 AM (after midnight), and 7 start the morning, in the 5 AM hour",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "during the 5 AM hour",
+    "last": "2:04 AM (after midnight)",
+    "breaks": [],
+    "from": "Nubian",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave @ Newbury St",
+     "time": "2:17 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "5:05 AM",
+    "last": "2:18 AM (after midnight)",
+    "breaks": [],
+    "from": "Massachusetts Ave opp Holyoke St",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave opp Christian Science Ctr",
+     "time": "2:37 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "2:18 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Harvard",
+    "from": "Nubian",
+    "to": "Massachusetts Ave opp Holyoke St",
+    "stops": 24,
+    "trips": 113
+   },
+   {
+    "direction": "1",
+    "towards": "Nubian",
+    "from": "Massachusetts Ave opp Holyoke St",
+    "to": "Nubian",
+    "stops": 24,
+    "trips": 110
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "sameNameRoutes": [
+   {
+    "route": "66",
+    "mode": "Bus",
+    "service": {
+     "first": "during the 5 AM hour",
+     "last": "2:09 AM (after midnight)",
+     "breaks": []
+    }
+   }
+  ],
+  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
+  "window": "10 AM–6 PM",
+  "hourly": [
+   {
+    "towards": "Harvard",
+    "timesAt": "Massachusetts Ave @ Newbury St",
+    "byHour": [
+     {
+      "hour": "10–11 AM",
+      "every": "every 11 min"
+     },
+     {
+      "hour": "11 AM–12 PM",
+      "every": "every 10 min"
+     },
+     {
+      "hour": "12–1 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "1–2 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "2–3 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "3–4 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "4–5 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "5–6 PM",
+      "every": "every 9 min"
+     }
+    ]
+   },
+   {
+    "towards": "Nubian",
+    "timesAt": "Massachusetts Ave opp Christian Science Ctr",
+    "byHour": [
+     {
+      "hour": "10–11 AM",
+      "every": "every 12 min"
+     },
+     {
+      "hour": "11 AM–12 PM",
+      "every": "every 10 min"
+     },
+     {
+      "hour": "12–1 PM",
+      "every": "every 10 min"
+     },
+     {
+      "hour": "1–2 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "2–3 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "3–4 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "4–5 PM",
+      "every": "every 9 min"
+     },
+     {
+      "hour": "5–6 PM",
+      "every": "every 9 min"
+     }
+    ]
+   }
+  ],
+  "windowNote": "The window 10 AM–6 PM overlaps these Atlas periods: Midday (9 AM–3 PM), PM peak (3–7 PM). Hourly figures are the typical wait in trips leaving that hour.",
+  "hourlyNote": "Each column is one branch's own frequency by hour, measured at the same stop as the map (timesAt): the stop where the map and the route card's hour chart read that part of the route, or the branch's end stop where it has none. Where that stop is on a stretch several branches share, the column counts all their trips and its towards names each of them. On a long route those hours can run later than departures from the first stop. Such a column's sharedStretch names the stretch all those branches run, by its first and last stops, and each hour's eachBranch gives each branch's own frequency: the column's figure holds only on that stretch, so say where it applies and how often each branch runs on its own. Branches that end at the same stop share their trips, so the direction as a whole runs more often than any one column says. For departures at one stop, use stop_frequency.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Saturday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-kingston-12

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "12",
-  "name": "12 — St. Lawrence College - CFB Kingston",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 31,
-    "shown": "every 31 min",
-    "filter": {
-     "wait": 31,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 31 min"
-       },
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 31 min"
-       },
-       {
-        "label": "to CFB Kingston",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "St. Lawrence College",
-      "to": "Downtown",
-      "combinedAtStop": {
-       "at": "Union / Beverley",
-       "trips": 5,
-       "departures": 5,
-       "every": "every 31 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Downtown",
-        "every": "every 31 min"
-       },
-       {
-        "branch": "to CFB Kingston",
-        "every": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 30 min"
-       },
-       {
-        "label": "to St. Lawrence College",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 30 min"
-       },
-       {
-        "label": "to CFB Kingston",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "St. Lawrence College",
-      "to": "Downtown",
-      "combinedAtStop": {
-       "at": "Union / Beverley",
-       "trips": 12,
-       "departures": 12,
-       "every": "every 30 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Downtown",
-        "every": "every 30 min"
-       },
-       {
-        "branch": "to CFB Kingston",
-        "every": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 30 min"
-       },
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min until 6 PM"
-       }
-      ],
-      "readAt": "Union / Willingdon"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 30 min until 6:02 PM"
-       },
-       {
-        "label": "to Downtown",
-        "value": "every 30 min until 6:02 PM"
-       },
-       {
-        "label": "to CFB Kingston",
-        "value": "every 30 min"
-       }
-      ],
-      "readAt": "Union / Beverley"
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "St. Lawrence College",
-      "to": "Downtown",
-      "combined": {
-       "every": "every 30 min until 6:02 PM"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Downtown",
-        "every": "every 30 min until 6:02 PM"
-       },
-       {
-        "branch": "to CFB Kingston",
-        "every": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "6:27 AM",
-    "last": "5:57 PM",
-    "breaks": [],
-    "from": "Cambrai / Princess Mary",
-    "lastAtLineStop": {
-     "stop": "Union / Willingdon",
-     "time": "6:20 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "6:25 AM",
-    "last": "5:55 PM",
-    "breaks": [],
-    "from": "St. Lawrence College",
-    "lastAtLineStop": {
-     "stop": "Union / Beverley",
-     "time": "6:02 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:25 AM",
-   "last": "5:57 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "St. Lawrence College",
-    "from": "Cambrai / Princess Mary",
-    "to": "St. Lawrence College",
-    "stops": 28,
-    "trips": 24
-   },
-   {
-    "direction": "1",
-    "towards": "CFB Kingston",
-    "from": "St. Lawrence College",
-    "to": "Cambrai / Princess Mary",
-    "stops": 26,
-    "trips": 13
-   },
-   {
-    "direction": "1",
-    "towards": "Downtown",
-    "from": "St. Lawrence College",
-    "to": "Downtown",
-    "stops": 17,
-    "trips": 11
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A12&day=Weekday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "12",
+  "name": "12 — St. Lawrence College - CFB Kingston",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 31,
+    "shown": "every 31 min",
+    "filter": {
+     "wait": 31,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 31 min"
+       },
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 31 min"
+       },
+       {
+        "label": "to CFB Kingston",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "St. Lawrence College",
+      "to": "Downtown",
+      "combinedAtStop": {
+       "at": "Union / Beverley",
+       "trips": 5,
+       "departures": 5,
+       "every": "every 31 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Downtown",
+        "every": "every 31 min"
+       },
+       {
+        "branch": "to CFB Kingston",
+        "every": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 30 min"
+       },
+       {
+        "label": "to St. Lawrence College",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 30 min"
+       },
+       {
+        "label": "to CFB Kingston",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "St. Lawrence College",
+      "to": "Downtown",
+      "combinedAtStop": {
+       "at": "Union / Beverley",
+       "trips": 12,
+       "departures": 12,
+       "every": "every 30 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Downtown",
+        "every": "every 30 min"
+       },
+       {
+        "branch": "to CFB Kingston",
+        "every": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 30 min"
+       },
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min until 6 PM"
+       }
+      ],
+      "readAt": "Union / Willingdon"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 30 min until 6:02 PM"
+       },
+       {
+        "label": "to Downtown",
+        "value": "every 30 min until 6:02 PM"
+       },
+       {
+        "label": "to CFB Kingston",
+        "value": "every 30 min"
+       }
+      ],
+      "readAt": "Union / Beverley"
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "St. Lawrence College",
+      "to": "Downtown",
+      "combined": {
+       "every": "every 30 min until 6:02 PM"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Downtown",
+        "every": "every 30 min until 6:02 PM"
+       },
+       {
+        "branch": "to CFB Kingston",
+        "every": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "6:27 AM",
+    "last": "5:57 PM",
+    "breaks": [],
+    "from": "Cambrai / Princess Mary",
+    "lastAtLineStop": {
+     "stop": "Union / Willingdon",
+     "time": "6:20 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "6:25 AM",
+    "last": "5:55 PM",
+    "breaks": [],
+    "from": "St. Lawrence College",
+    "lastAtLineStop": {
+     "stop": "Union / Beverley",
+     "time": "6:02 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:25 AM",
+   "last": "5:57 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "St. Lawrence College",
+    "from": "Cambrai / Princess Mary",
+    "to": "St. Lawrence College",
+    "stops": 28,
+    "trips": 24
+   },
+   {
+    "direction": "1",
+    "towards": "CFB Kingston",
+    "from": "St. Lawrence College",
+    "to": "Cambrai / Princess Mary",
+    "stops": 26,
+    "trips": 13
+   },
+   {
+    "direction": "1",
+    "towards": "Downtown",
+    "from": "St. Lawrence College",
+    "to": "Downtown",
+    "stops": 17,
+    "trips": 11
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A12&day=Weekday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-go-lw

```diff
- {
-  "agency": "GO Transit",
-  "route": "18",
-  "name": "18 — Lakeshore West",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 102,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Union Station",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hamilton GO",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 117,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 117,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Union Station",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hamilton GO",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Union Station",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hamilton GO",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "meaning": "Of these 4, 3 end the night, the last boarding at 2:30 AM (after midnight), and 1 start the morning, in the 5 AM hour",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": null,
-    "first": "during the 5 AM hour",
-    "last": "11:10 PM",
-    "breaks": [
-     "5 AM–11:05 PM"
-    ],
-    "from": null
-   },
-   {
-    "direction": null,
-    "first": "5:24 AM",
-    "last": "2:30 AM (after midnight)",
-    "breaks": [
-     "5:24 AM–7:06 AM",
-     "8:58 AM–7:48 PM",
-     "7:57 PM–9:45 PM",
-     "9:54 PM–11:44 PM",
-     "11:52 PM–1:30 AM (after midnight)"
-    ],
-    "from": "Aldershot GO Bus",
-    "lastAtLineStop": {
-     "stop": "Main St. W. @ Pearl St. S.",
-     "time": "4:02 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "2:30 AM (after midnight)",
-   "breaks": [
-    "5:24 AM–7:06 AM",
-    "8:58 AM–7:48 PM",
-    "7:57 PM–9:45 PM",
-    "9:54 PM–11:05 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Union Station 18E",
-    "trips": 2
-   },
-   {
-    "direction": "1",
-    "towards": "Hamilton GO 18",
-    "from": "Aldershot GO Bus",
-    "to": "Hamilton GO Centre Bus",
-    "stops": 10,
-    "trips": 8
-   },
-   {
-    "direction": "1",
-    "towards": "Hamilton GO 18C",
-    "trips": 2
-   },
-   {
-    "direction": "1",
-    "towards": "Oakville GO 18H",
-    "trips": 2
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "alsoNamed": [
-   {
-    "route": "LW",
-    "name": "LW — Lakeshore West",
-    "mode": "Commuter rail"
-   }
-  ],
-  "alsoNamedNote": "\"Lakeshore West\" also names LW (commuter rail). This answer is 18 (bus); say so, name the other, and offer it.",
-  "otherAgenciesAlong": [
-   "Hamilton Street Railway"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
-  "sameNameRoutes": [
-   {
-    "route": "LW",
-    "mode": "Commuter rail",
-    "service": {
-     "first": "during the 5 AM hour",
-     "last": "11:47 PM",
-     "breaks": []
-    }
-   }
-  ],
-  "sameNameNote": "Other GO Transit routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
-  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-18&day=Weekday",
-  "scheduleValidThrough": "2027-01-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "GO Transit",
+  "route": "18",
+  "name": "18 — Lakeshore West",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 102,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Union Station",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hamilton GO",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 117,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 117,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Union Station",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hamilton GO",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Union Station",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hamilton GO",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "meaning": "Of these 4, 3 end the night, the last boarding at 2:30 AM (after midnight), and 1 start the morning, in the 5 AM hour",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": null,
+    "first": "during the 5 AM hour",
+    "last": "11:10 PM",
+    "breaks": [
+     "5 AM–11:05 PM"
+    ],
+    "from": null
+   },
+   {
+    "direction": null,
+    "first": "5:24 AM",
+    "last": "2:30 AM (after midnight)",
+    "breaks": [
+     "5:24 AM–7:06 AM",
+     "8:58 AM–7:48 PM",
+     "7:57 PM–9:45 PM",
+     "9:54 PM–11:44 PM",
+     "11:52 PM–1:30 AM (after midnight)"
+    ],
+    "from": "Aldershot GO Bus",
+    "lastAtLineStop": {
+     "stop": "Main St. W. @ Pearl St. S.",
+     "time": "4:02 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "2:30 AM (after midnight)",
+   "breaks": [
+    "5:24 AM–7:06 AM",
+    "8:58 AM–7:48 PM",
+    "7:57 PM–9:45 PM",
+    "9:54 PM–11:05 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Union Station 18E",
+    "trips": 2
+   },
+   {
+    "direction": "1",
+    "towards": "Hamilton GO 18",
+    "from": "Aldershot GO Bus",
+    "to": "Hamilton GO Centre Bus",
+    "stops": 10,
+    "trips": 8
+   },
+   {
+    "direction": "1",
+    "towards": "Hamilton GO 18C",
+    "trips": 2
+   },
+   {
+    "direction": "1",
+    "towards": "Oakville GO 18H",
+    "trips": 2
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "alsoNamed": [
+   {
+    "route": "LW",
+    "name": "LW — Lakeshore West",
+    "mode": "Commuter rail"
+   }
+  ],
+  "alsoNamedNote": "\"Lakeshore West\" also names LW (commuter rail). This answer is 18 (bus); say so, name the other, and offer it.",
+  "otherAgenciesAlong": [
+   "Hamilton Street Railway"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
+  "sameNameRoutes": [
+   {
+    "route": "LW",
+    "mode": "Commuter rail",
+    "service": {
+     "first": "during the 5 AM hour",
+     "last": "11:47 PM",
+     "breaks": []
+    }
+   }
+  ],
+  "sameNameNote": "Other GO Transit routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
+  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-18&day=Weekday",
+  "scheduleValidThrough": "2027-01-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-mbta-red

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "Red Line",
-  "name": "Red Line",
-  "mode": "Subway/Metro",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 4 min"
-       },
-       {
-        "label": "to Ashmont",
-        "value": "every 9 min"
-       },
-       {
-        "label": "to Braintree",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 4 min"
-       },
-       {
-        "label": "to Alewife",
-        "value": "every 9 min"
-       },
-       {
-        "label": "from Braintree",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Alewife",
-      "to": "JFK/UMass",
-      "combined": {
-       "every": "every 4 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Ashmont",
-        "every": "every 9 min"
-       },
-       {
-        "branch": "to Braintree",
-        "every": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 10,
-    "shown": "every 5–10 min",
-    "meaning": "every 5 min on the busiest part of the route, every 10 min on the quietest part",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Ashmont",
-        "value": "every 10 min"
-       },
-       {
-        "label": "to Braintree",
-        "value": "every 10 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Alewife",
-        "value": "every 5–10 min"
-       },
-       {
-        "label": "from Braintree",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Alewife",
-      "to": "JFK/UMass",
-      "combined": {
-       "every": "every 5 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Ashmont",
-        "every": "every 10 min"
-       },
-       {
-        "branch": "to Braintree",
-        "every": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Ashmont",
-        "value": "every 9 min"
-       },
-       {
-        "label": "to Braintree",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Alewife",
-        "value": "every 9 min"
-       },
-       {
-        "label": "from Braintree",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Alewife",
-      "to": "JFK/UMass",
-      "combined": {
-       "every": "every 5 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Ashmont",
-        "every": "every 9 min"
-       },
-       {
-        "branch": "to Braintree",
-        "every": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 10,
-    "shown": "every 5–10 min",
-    "meaning": "every 5 min on the busiest part of the route, every 10 min on the quietest part",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Ashmont",
-        "value": "every 10 min"
-       },
-       {
-        "label": "to Braintree",
-        "value": "every 10 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 5 min"
-       },
-       {
-        "label": "to Alewife",
-        "value": "every 5–10 min"
-       },
-       {
-        "label": "from Braintree",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Alewife",
-      "to": "JFK/UMass",
-      "combined": {
-       "every": "every 5 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Ashmont",
-        "every": "every 10 min"
-       },
-       {
-        "branch": "to Braintree",
-        "every": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 76,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 76 min, not by the trips that run: service starts or stops partway through it (the card: every 6 min until 12:51 AM; every 13 min until 12:33 AM; every 13 min until 12:18 AM; every 6 min until 12:44 AM; every 13 min until 1:01 AM; every 13 min until 1 AM), and Atlas counts the wait to the edge of the period (11 PM–2 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 76,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min until 12:51 AM"
-       },
-       {
-        "label": "to Alewife",
-        "value": "every 13 min until 12:33 AM"
-       },
-       {
-        "label": "from Braintree",
-        "value": "every 13 min until 12:18 AM"
-       }
-      ],
-      "readAt": "Kendall/MIT"
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min until 12:44 AM"
-       },
-       {
-        "label": "to Ashmont",
-        "value": "every 13 min until 1:01 AM"
-       },
-       {
-        "label": "to Braintree",
-        "value": "every 13 min until 1 AM"
-       }
-      ],
-      "readAt": "Charles/MGH"
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Alewife",
-      "to": "JFK/UMass",
-      "combined": {
-       "every": "every 6 min until 12:44 AM"
-      },
-      "eachBranch": [
-       {
-        "branch": "to Ashmont",
-        "every": "every 13 min until 1:01 AM"
-       },
-       {
-        "branch": "to Braintree",
-        "every": "every 13 min until 1 AM"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "meaning": "All 4 start the morning, in the 5 AM hour; the night's last boarding is at 12:30 AM (after midnight), so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Southbound",
-    "first": "5:15 AM",
-    "last": "12:30 AM (after midnight)",
-    "breaks": [],
-    "from": "Alewife",
-    "lastAtLineStop": {
-     "stop": "Charles/MGH",
-     "time": "12:44 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Northbound",
-    "first": "5:10 AM",
-    "last": "12:30 AM (after midnight)",
-    "breaks": [],
-    "from": "Ashmont",
-    "lastAtLineStop": {
-     "stop": "Kendall/MIT",
-     "time": "12:51 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:10 AM",
-   "last": "12:30 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Ashmont",
-    "from": "Alewife",
-    "to": "Ashmont",
-    "stops": 17,
-    "trips": 119
-   },
-   {
-    "direction": "0",
-    "towards": "Braintree",
-    "from": "Alewife",
-    "to": "Braintree",
-    "stops": 18,
-    "trips": 118
-   },
-   {
-    "direction": "1",
-    "towards": "Alewife",
-    "from": "Ashmont",
-    "to": "Alewife",
-    "stops": 18,
-    "trips": 237
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route Red Line, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3ARed&day=Weekday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "Red Line",
+  "name": "Red Line",
+  "mode": "Subway/Metro",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 4 min"
+       },
+       {
+        "label": "to Ashmont",
+        "value": "every 9 min"
+       },
+       {
+        "label": "to Braintree",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 4 min"
+       },
+       {
+        "label": "to Alewife",
+        "value": "every 9 min"
+       },
+       {
+        "label": "from Braintree",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Alewife",
+      "to": "JFK/UMass",
+      "combined": {
+       "every": "every 4 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Ashmont",
+        "every": "every 9 min"
+       },
+       {
+        "branch": "to Braintree",
+        "every": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 10,
+    "shown": "every 5–10 min",
+    "meaning": "every 5 min on the busiest part of the route, every 10 min on the quietest part",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Ashmont",
+        "value": "every 10 min"
+       },
+       {
+        "label": "to Braintree",
+        "value": "every 10 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Alewife",
+        "value": "every 5–10 min"
+       },
+       {
+        "label": "from Braintree",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Alewife",
+      "to": "JFK/UMass",
+      "combined": {
+       "every": "every 5 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Ashmont",
+        "every": "every 10 min"
+       },
+       {
+        "branch": "to Braintree",
+        "every": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Ashmont",
+        "value": "every 9 min"
+       },
+       {
+        "label": "to Braintree",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Alewife",
+        "value": "every 9 min"
+       },
+       {
+        "label": "from Braintree",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Alewife",
+      "to": "JFK/UMass",
+      "combined": {
+       "every": "every 5 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Ashmont",
+        "every": "every 9 min"
+       },
+       {
+        "branch": "to Braintree",
+        "every": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 10,
+    "shown": "every 5–10 min",
+    "meaning": "every 5 min on the busiest part of the route, every 10 min on the quietest part",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Ashmont",
+        "value": "every 10 min"
+       },
+       {
+        "label": "to Braintree",
+        "value": "every 10 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 5 min"
+       },
+       {
+        "label": "to Alewife",
+        "value": "every 5–10 min"
+       },
+       {
+        "label": "from Braintree",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Alewife",
+      "to": "JFK/UMass",
+      "combined": {
+       "every": "every 5 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Ashmont",
+        "every": "every 10 min"
+       },
+       {
+        "branch": "to Braintree",
+        "every": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 76,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 76 min, not by the trips that run: service starts or stops partway through it (the card: every 6 min until 12:51 AM; every 13 min until 12:33 AM; every 13 min until 12:18 AM; every 6 min until 12:44 AM; every 13 min until 1:01 AM; every 13 min until 1 AM), and Atlas counts the wait to the edge of the period (11 PM–2 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 76,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min until 12:51 AM"
+       },
+       {
+        "label": "to Alewife",
+        "value": "every 13 min until 12:33 AM"
+       },
+       {
+        "label": "from Braintree",
+        "value": "every 13 min until 12:18 AM"
+       }
+      ],
+      "readAt": "Kendall/MIT"
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min until 12:44 AM"
+       },
+       {
+        "label": "to Ashmont",
+        "value": "every 13 min until 1:01 AM"
+       },
+       {
+        "label": "to Braintree",
+        "value": "every 13 min until 1 AM"
+       }
+      ],
+      "readAt": "Charles/MGH"
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Alewife",
+      "to": "JFK/UMass",
+      "combined": {
+       "every": "every 6 min until 12:44 AM"
+      },
+      "eachBranch": [
+       {
+        "branch": "to Ashmont",
+        "every": "every 13 min until 1:01 AM"
+       },
+       {
+        "branch": "to Braintree",
+        "every": "every 13 min until 1 AM"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "meaning": "All 4 start the morning, in the 5 AM hour; the night's last boarding is at 12:30 AM (after midnight), so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Southbound",
+    "first": "5:15 AM",
+    "last": "12:30 AM (after midnight)",
+    "breaks": [],
+    "from": "Alewife",
+    "lastAtLineStop": {
+     "stop": "Charles/MGH",
+     "time": "12:44 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Northbound",
+    "first": "5:10 AM",
+    "last": "12:30 AM (after midnight)",
+    "breaks": [],
+    "from": "Ashmont",
+    "lastAtLineStop": {
+     "stop": "Kendall/MIT",
+     "time": "12:51 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:10 AM",
+   "last": "12:30 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Ashmont",
+    "from": "Alewife",
+    "to": "Ashmont",
+    "stops": 17,
+    "trips": 119
+   },
+   {
+    "direction": "0",
+    "towards": "Braintree",
+    "from": "Alewife",
+    "to": "Braintree",
+    "stops": 18,
+    "trips": 118
+   },
+   {
+    "direction": "1",
+    "towards": "Alewife",
+    "from": "Ashmont",
+    "to": "Alewife",
+    "stops": 18,
+    "trips": 237
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route Red Line, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3ARed&day=Weekday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-mbta-1

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "1",
-  "name": "1 — Harvard Square - Nubian Station",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 12,
-    "shown": "every 12 min",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 12 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 12 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 9,
-    "shown": "every 9 min",
-    "filter": {
-     "wait": 9,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 9 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 14 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 14,
-    "shown": "every 14 min",
-    "filter": {
-     "wait": 14,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 14 min until 1:23 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave @ Newbury St"
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 14 min until 1:34 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave opp Christian Science Ctr"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (6), but no regular frequency",
-    "meaning": "All 6 start the morning, in the 5 AM hour; the night's last boarding is at 1:20 AM (after midnight), so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "during the 5 AM hour",
-    "last": "1:11 AM (after midnight)",
-    "breaks": [],
-    "from": "Nubian",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave @ Newbury St",
-     "time": "1:23 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "5:06 AM",
-    "last": "1:20 AM (after midnight)",
-    "breaks": [],
-    "from": "Massachusetts Ave opp Holyoke St",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave opp Christian Science Ctr",
-     "time": "1:34 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "1:20 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Harvard",
-    "from": "Nubian",
-    "to": "Massachusetts Ave opp Holyoke St",
-    "stops": 24,
-    "trips": 110
-   },
-   {
-    "direction": "1",
-    "towards": "Nubian",
-    "from": "Massachusetts Ave opp Holyoke St",
-    "to": "Nubian",
-    "stops": 24,
-    "trips": 105
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "sameNameRoutes": [
-   {
-    "route": "66",
-    "mode": "Bus",
-    "service": {
-     "first": "during the 5 AM hour",
-     "last": "1:02 AM (after midnight)",
-     "breaks": []
-    }
-   }
-  ],
-  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Weekday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "1",
+  "name": "1 — Harvard Square - Nubian Station",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 12,
+    "shown": "every 12 min",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 12 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 12 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 9,
+    "shown": "every 9 min",
+    "filter": {
+     "wait": 9,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 9 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 14 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 14,
+    "shown": "every 14 min",
+    "filter": {
+     "wait": 14,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 14 min until 1:23 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave @ Newbury St"
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 14 min until 1:34 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave opp Christian Science Ctr"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (6), but no regular frequency",
+    "meaning": "All 6 start the morning, in the 5 AM hour; the night's last boarding is at 1:20 AM (after midnight), so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "during the 5 AM hour",
+    "last": "1:11 AM (after midnight)",
+    "breaks": [],
+    "from": "Nubian",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave @ Newbury St",
+     "time": "1:23 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "5:06 AM",
+    "last": "1:20 AM (after midnight)",
+    "breaks": [],
+    "from": "Massachusetts Ave opp Holyoke St",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave opp Christian Science Ctr",
+     "time": "1:34 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "1:20 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Harvard",
+    "from": "Nubian",
+    "to": "Massachusetts Ave opp Holyoke St",
+    "stops": 24,
+    "trips": 110
+   },
+   {
+    "direction": "1",
+    "towards": "Nubian",
+    "from": "Massachusetts Ave opp Holyoke St",
+    "to": "Nubian",
+    "stops": 24,
+    "trips": 105
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "sameNameRoutes": [
+   {
+    "route": "66",
+    "mode": "Bus",
+    "service": {
+     "first": "during the 5 AM hour",
+     "last": "1:02 AM (after midnight)",
+     "breaks": []
+    }
+   }
+  ],
+  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Weekday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-mbta-2

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "4",
-  "name": "4 — North Station - Design Center",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 21,
-    "shown": "every 21 min from 6:53 AM",
-    "filter": {
-     "wait": 21,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to North Station via South Station",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Design Center",
-        "value": "every 21 min from 6:53 AM"
-       }
-      ],
-      "readAt": "Seaport Blvd @ Sleeper St"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "some trips (14), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Design Center via South Station",
-        "value": "every 29 min from 4:18 PM"
-       }
-      ],
-      "readAt": "Seaport Blvd @ Sleeper St"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "6:21 AM",
-    "last": "6:25 PM",
-    "breaks": [
-     "9:11 AM–3:19 PM"
-    ],
-    "from": "Drydock Ave @ Design Center Place",
-    "lastAtLineStop": {
-     "stop": "Atlantic Ave @ Seaport Blvd.",
-     "time": "8:56 AM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "6:40 AM",
-    "last": "7 PM",
-    "breaks": [
-     "9:46 AM–3:57 PM"
-    ],
-    "from": "Portland St @ Causeway St",
-    "lastAtLineStop": {
-     "stop": "Seaport Blvd @ Sleeper St",
-     "time": "9:32 AM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:21 AM",
-   "last": "7 PM",
-   "breaks": [
-    "9:46 AM–3:19 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "North Station via South Station",
-    "from": "Summer St @ Drydock Ave",
-    "to": "Causeway St @ North Station",
-    "stops": 14,
-    "trips": 9
-   },
-   {
-    "direction": "0",
-    "towards": "North Station",
-    "from": "Drydock Ave @ Design Center Place",
-    "to": "Portland St @ Causeway St",
-    "stops": 12,
-    "trips": 8
-   },
-   {
-    "direction": "1",
-    "towards": "Design Center",
-    "from": "Causeway St @ North Station",
-    "to": "Summer St @ Drydock Ave",
-    "stops": 12,
-    "trips": 9
-   },
-   {
-    "direction": "1",
-    "towards": "Design Center via South Station",
-    "from": "Portland St @ Causeway St",
-    "to": "Drydock Ave @ Design Center Place",
-    "stops": 12,
-    "trips": 8
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route 4, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A4&day=Weekday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "4",
+  "name": "4 — North Station - Design Center",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 21,
+    "shown": "every 21 min from 6:53 AM",
+    "filter": {
+     "wait": 21,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to North Station via South Station",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Design Center",
+        "value": "every 21 min from 6:53 AM"
+       }
+      ],
+      "readAt": "Seaport Blvd @ Sleeper St"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "some trips (14), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Design Center via South Station",
+        "value": "every 29 min from 4:18 PM"
+       }
+      ],
+      "readAt": "Seaport Blvd @ Sleeper St"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "6:21 AM",
+    "last": "6:25 PM",
+    "breaks": [
+     "9:11 AM–3:19 PM"
+    ],
+    "from": "Drydock Ave @ Design Center Place",
+    "lastAtLineStop": {
+     "stop": "Atlantic Ave @ Seaport Blvd.",
+     "time": "8:56 AM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "6:40 AM",
+    "last": "7 PM",
+    "breaks": [
+     "9:46 AM–3:57 PM"
+    ],
+    "from": "Portland St @ Causeway St",
+    "lastAtLineStop": {
+     "stop": "Seaport Blvd @ Sleeper St",
+     "time": "9:32 AM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:21 AM",
+   "last": "7 PM",
+   "breaks": [
+    "9:46 AM–3:19 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "North Station via South Station",
+    "from": "Summer St @ Drydock Ave",
+    "to": "Causeway St @ North Station",
+    "stops": 14,
+    "trips": 9
+   },
+   {
+    "direction": "0",
+    "towards": "North Station",
+    "from": "Drydock Ave @ Design Center Place",
+    "to": "Portland St @ Causeway St",
+    "stops": 12,
+    "trips": 8
+   },
+   {
+    "direction": "1",
+    "towards": "Design Center",
+    "from": "Causeway St @ North Station",
+    "to": "Summer St @ Drydock Ave",
+    "stops": 12,
+    "trips": 9
+   },
+   {
+    "direction": "1",
+    "towards": "Design Center via South Station",
+    "from": "Portland St @ Causeway St",
+    "to": "Drydock Ave @ Design Center Place",
+    "stops": 12,
+    "trips": 8
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route 4, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A4&day=Weekday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-mbta-1-sun

```diff
- {
-  "agency": "Massachusetts Bay Transportation Authority",
-  "route": "1",
-  "name": "1 — Harvard Square - Nubian Station",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 14 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 10 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 9 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 13,
-    "shown": "every 13 min",
-    "filter": {
-     "wait": 13,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 13 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 13 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Harvard",
-        "value": "every 15 min until 1:17 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave @ Newbury St"
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Nubian",
-        "value": "every 15 min until 1:27 AM"
-       }
-      ],
-      "readAt": "Massachusetts Ave opp Christian Science Ctr"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "5:55 AM",
-    "last": "1:04 AM (after midnight)",
-    "breaks": [],
-    "from": "Nubian",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave @ Newbury St",
-     "time": "1:17 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "6:05 AM",
-    "last": "1:11 AM (after midnight)",
-    "breaks": [],
-    "from": "Massachusetts Ave opp Holyoke St",
-    "lastAtLineStop": {
-     "stop": "Massachusetts Ave opp Christian Science Ctr",
-     "time": "1:27 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:55 AM",
-   "last": "1:11 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Harvard",
-    "from": "Nubian",
-    "to": "Massachusetts Ave opp Holyoke St",
-    "stops": 24,
-    "trips": 100
-   },
-   {
-    "direction": "1",
-    "towards": "Nubian",
-    "from": "Massachusetts Ave opp Holyoke St",
-    "to": "Nubian",
-    "stops": 24,
-    "trips": 101
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
-  "sameNameRoutes": [
-   {
-    "route": "66",
-    "mode": "Bus",
-    "service": {
-     "first": "5:51 AM",
-     "last": "1 AM (after midnight)",
-     "breaks": []
-    }
-   }
-  ],
-  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
-  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Sunday",
-  "scheduleValidThrough": "2026-12-12",
-  "source": "Atlas's published schedule data for this agency.",
-  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
-  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Massachusetts Bay Transportation Authority",
+  "route": "1",
+  "name": "1 — Harvard Square - Nubian Station",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 14 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 10 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 9 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 13,
+    "shown": "every 13 min",
+    "filter": {
+     "wait": 13,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 13 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 13 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Harvard",
+        "value": "every 15 min until 1:17 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave @ Newbury St"
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Nubian",
+        "value": "every 15 min until 1:27 AM"
+       }
+      ],
+      "readAt": "Massachusetts Ave opp Christian Science Ctr"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "5:55 AM",
+    "last": "1:04 AM (after midnight)",
+    "breaks": [],
+    "from": "Nubian",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave @ Newbury St",
+     "time": "1:17 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "6:05 AM",
+    "last": "1:11 AM (after midnight)",
+    "breaks": [],
+    "from": "Massachusetts Ave opp Holyoke St",
+    "lastAtLineStop": {
+     "stop": "Massachusetts Ave opp Christian Science Ctr",
+     "time": "1:27 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:55 AM",
+   "last": "1:11 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Harvard",
+    "from": "Nubian",
+    "to": "Massachusetts Ave opp Holyoke St",
+    "stops": 24,
+    "trips": 100
+   },
+   {
+    "direction": "1",
+    "towards": "Nubian",
+    "from": "Massachusetts Ave opp Holyoke St",
+    "to": "Nubian",
+    "stops": 24,
+    "trips": 101
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "liveNote": "Atlas Live doesn't record route 1, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.",
+  "sameNameRoutes": [
+   {
+    "route": "66",
+    "mode": "Bus",
+    "service": {
+     "first": "5:51 AM",
+     "last": "1 AM (after midnight)",
+     "breaks": []
+    }
+   }
+  ],
+  "sameNameNote": "Other Massachusetts Bay Transportation Authority routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.",
+  "mapLink": "https://www.transitatlas.fyi/?route=mbta%3A%3A1&day=Sunday",
+  "scheduleValidThrough": "2026-12-12",
+  "source": "Atlas's published schedule data for this agency.",
+  "scheduleEndsSoon": "This schedule ends tomorrow (2026-12-12). Atlas has no figures past that date until the agency publishes its next schedule; say so beside the figures.",
+  "credit": "Schedules provided by Massachusetts Bay Transportation Authority under the [MassDOT Developers License Agreement](https://www.mass.gov/files/documents/2017/10/27/develop_license_agree_0.pdf).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-hamilton-1

```diff
- {
-  "agency": "Hamilton Street Railway",
-  "route": "01",
-  "name": "1 — King",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 16,
-    "shown": "every 8–17 min",
-    "meaning": "every 8 min on the busiest part of the route, every 17 min on the quietest part",
-    "filter": {
-     "wait": 16,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 8 min"
-       },
-       {
-        "label": "to Eastgate Square",
-        "value": "every 8–15 min"
-       },
-       {
-        "label": "from West Hamilton Loop",
-        "value": "every 15 min from 6:52 AM"
-       }
-      ],
-      "readAt": "MAIN at GRAHAM"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 8 min"
-       },
-       {
-        "label": "to West Hamilton Loop via McMaster University",
-        "value": "every 17 min from 6:40 AM"
-       },
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 15 min"
-       }
-      ],
-      "readAt": "MAIN at PARK ROW"
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Eastgate Terminal",
-      "to": "King at Hughson",
-      "combined": {
-       "every": "every 8 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to West Hamilton Loop via McMaster University",
-        "every": "every 17 min from 6:40 AM"
-       },
-       {
-        "branch": "to Hamilton GO Centre",
-        "every": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 12,
-    "shown": "every 6–12 min",
-    "meaning": "every 6 min on the busiest part of the route, every 12 min on the quietest part",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min"
-       },
-       {
-        "label": "to Eastgate Square",
-        "value": "every 6–12 min"
-       },
-       {
-        "label": "from West Hamilton Loop",
-        "value": "every 12 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min"
-       },
-       {
-        "label": "to West Hamilton Loop via McMaster University",
-        "value": "every 12 min"
-       },
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 12 min"
-       }
-      ]
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Eastgate Terminal",
-      "to": "King at Hughson",
-      "combined": {
-       "every": "every 6 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to West Hamilton Loop via McMaster University",
-        "every": "every 12 min"
-       },
-       {
-        "branch": "to Hamilton GO Centre",
-        "every": "every 12 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 12,
-    "shown": "every 6–12 min",
-    "meaning": "every 6 min on the busiest part of the route, every 12 min on the quietest part",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min"
-       },
-       {
-        "label": "to Eastgate Square",
-        "value": "every 6–12 min"
-       },
-       {
-        "label": "from West Hamilton Loop",
-        "value": "every 12 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 6 min"
-       },
-       {
-        "label": "to West Hamilton Loop via McMaster University",
-        "value": "every 12 min until 6:21 PM"
-       },
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 12 min"
-       }
-      ],
-      "readAt": "MAIN at PARK ROW"
-     }
-    ],
-    "branchShared": [
-     {
-      "from": "Eastgate Terminal",
-      "to": "King at Hughson",
-      "combined": {
-       "every": "every 6 min"
-      },
-      "eachBranch": [
-       {
-        "branch": "to West Hamilton Loop via McMaster University",
-        "every": "every 12 min until 6:21 PM"
-       },
-       {
-        "branch": "to Hamilton GO Centre",
-        "every": "every 12 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 15 min"
-       },
-       {
-        "label": "to Eastgate Square",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 15 min"
-       },
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 36,
-    "shown": "every 20 min until 12:53 AM, then every 36 min",
-    "filter": {
-     "wait": 36,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 20 min"
-       },
-       {
-        "label": "to Eastgate Square",
-        "value": "every 20 min until 1:21 AM"
-       }
-      ],
-      "readAt": "MAIN at GRAHAM"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 20 min until 12:53 AM, then every 36 min"
-       },
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 20 min"
-       }
-      ],
-      "readAt": "MAIN at PARK ROW"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (6), but no regular frequency",
-    "meaning": "All 6 start the morning, in the 5 AM hour; the night's last boarding is at 1:42 AM (after midnight), so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "during the 5 AM hour",
-    "last": "1:20 AM (after midnight)",
-    "breaks": [],
-    "from": "HAMILTON GO CENTRE PLATFORM 18",
-    "lastAtLineStop": {
-     "stop": "MAIN at GRAHAM",
-     "time": "1:35 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "during the 5 AM hour",
-    "last": "1:42 AM (after midnight)",
-    "breaks": [],
-    "from": "Eastgate Terminal",
-    "lastAtLineStop": {
-     "stop": "MAIN at PARK ROW",
-     "time": "1:52 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "1:42 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Eastgate Square",
-    "from": "Hamilton GO Centre Platform 18",
-    "to": "Eastgate Terminal Platform 4",
-    "stops": 39,
-    "trips": 151
-   },
-   {
-    "direction": "1",
-    "towards": "Hamilton GO Centre",
-    "from": "Eastgate Terminal",
-    "to": "Hamilton GO Centre Platform 18",
-    "stops": 43,
-    "trips": 95
-   },
-   {
-    "direction": "1",
-    "towards": "West Hamilton Loop via McMaster University",
-    "from": "Eastgate Terminal",
-    "to": "West Hamilton Loop",
-    "stops": 73,
-    "trips": 56
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "GO Transit"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5828&day=Weekday",
-  "scheduleValidThrough": "2026-12-26",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Hamilton Street Railway",
+  "route": "01",
+  "name": "1 — King",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 16,
+    "shown": "every 8–17 min",
+    "meaning": "every 8 min on the busiest part of the route, every 17 min on the quietest part",
+    "filter": {
+     "wait": 16,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 8 min"
+       },
+       {
+        "label": "to Eastgate Square",
+        "value": "every 8–15 min"
+       },
+       {
+        "label": "from West Hamilton Loop",
+        "value": "every 15 min from 6:52 AM"
+       }
+      ],
+      "readAt": "MAIN at GRAHAM"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 8 min"
+       },
+       {
+        "label": "to West Hamilton Loop via McMaster University",
+        "value": "every 17 min from 6:40 AM"
+       },
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 15 min"
+       }
+      ],
+      "readAt": "MAIN at PARK ROW"
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Eastgate Terminal",
+      "to": "King at Hughson",
+      "combined": {
+       "every": "every 8 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to West Hamilton Loop via McMaster University",
+        "every": "every 17 min from 6:40 AM"
+       },
+       {
+        "branch": "to Hamilton GO Centre",
+        "every": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 12,
+    "shown": "every 6–12 min",
+    "meaning": "every 6 min on the busiest part of the route, every 12 min on the quietest part",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min"
+       },
+       {
+        "label": "to Eastgate Square",
+        "value": "every 6–12 min"
+       },
+       {
+        "label": "from West Hamilton Loop",
+        "value": "every 12 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min"
+       },
+       {
+        "label": "to West Hamilton Loop via McMaster University",
+        "value": "every 12 min"
+       },
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 12 min"
+       }
+      ]
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Eastgate Terminal",
+      "to": "King at Hughson",
+      "combined": {
+       "every": "every 6 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to West Hamilton Loop via McMaster University",
+        "every": "every 12 min"
+       },
+       {
+        "branch": "to Hamilton GO Centre",
+        "every": "every 12 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 12,
+    "shown": "every 6–12 min",
+    "meaning": "every 6 min on the busiest part of the route, every 12 min on the quietest part",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min"
+       },
+       {
+        "label": "to Eastgate Square",
+        "value": "every 6–12 min"
+       },
+       {
+        "label": "from West Hamilton Loop",
+        "value": "every 12 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 6 min"
+       },
+       {
+        "label": "to West Hamilton Loop via McMaster University",
+        "value": "every 12 min until 6:21 PM"
+       },
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 12 min"
+       }
+      ],
+      "readAt": "MAIN at PARK ROW"
+     }
+    ],
+    "branchShared": [
+     {
+      "from": "Eastgate Terminal",
+      "to": "King at Hughson",
+      "combined": {
+       "every": "every 6 min"
+      },
+      "eachBranch": [
+       {
+        "branch": "to West Hamilton Loop via McMaster University",
+        "every": "every 12 min until 6:21 PM"
+       },
+       {
+        "branch": "to Hamilton GO Centre",
+        "every": "every 12 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 15 min"
+       },
+       {
+        "label": "to Eastgate Square",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 15 min"
+       },
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 36,
+    "shown": "every 20 min until 12:53 AM, then every 36 min",
+    "filter": {
+     "wait": 36,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 20 min"
+       },
+       {
+        "label": "to Eastgate Square",
+        "value": "every 20 min until 1:21 AM"
+       }
+      ],
+      "readAt": "MAIN at GRAHAM"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 20 min until 12:53 AM, then every 36 min"
+       },
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 20 min"
+       }
+      ],
+      "readAt": "MAIN at PARK ROW"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (6), but no regular frequency",
+    "meaning": "All 6 start the morning, in the 5 AM hour; the night's last boarding is at 1:42 AM (after midnight), so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "during the 5 AM hour",
+    "last": "1:20 AM (after midnight)",
+    "breaks": [],
+    "from": "HAMILTON GO CENTRE PLATFORM 18",
+    "lastAtLineStop": {
+     "stop": "MAIN at GRAHAM",
+     "time": "1:35 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "during the 5 AM hour",
+    "last": "1:42 AM (after midnight)",
+    "breaks": [],
+    "from": "Eastgate Terminal",
+    "lastAtLineStop": {
+     "stop": "MAIN at PARK ROW",
+     "time": "1:52 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "1:42 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Eastgate Square",
+    "from": "Hamilton GO Centre Platform 18",
+    "to": "Eastgate Terminal Platform 4",
+    "stops": 39,
+    "trips": 151
+   },
+   {
+    "direction": "1",
+    "towards": "Hamilton GO Centre",
+    "from": "Eastgate Terminal",
+    "to": "Hamilton GO Centre Platform 18",
+    "stops": 43,
+    "trips": 95
+   },
+   {
+    "direction": "1",
+    "towards": "West Hamilton Loop via McMaster University",
+    "from": "Eastgate Terminal",
+    "to": "West Hamilton Loop",
+    "stops": 73,
+    "trips": 56
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "GO Transit"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5828&day=Weekday",
+  "scheduleValidThrough": "2026-12-26",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-hamilton-2

```diff
- {
-  "agency": "Hamilton Street Railway",
-  "route": "02",
-  "name": "2 — Barton",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 8,
-    "shown": "every 8 min",
-    "filter": {
-     "wait": 8,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Bell Manor Loop",
-        "value": "every 8 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 8 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 6,
-    "shown": "every 6 min",
-    "filter": {
-     "wait": 6,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Bell Manor Loop",
-        "value": "every 6 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 6 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 6,
-    "shown": "every 6 min",
-    "filter": {
-     "wait": 6,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Bell Manor Loop",
-        "value": "every 6 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 6 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 15,
-    "shown": "every 10 min until 7:55 PM, then every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Bell Manor Loop",
-        "value": "every 8 min until 7:24 PM, then every 20 min"
-       }
-      ],
-      "readAt": "BARTON at AGNES"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 10 min until 7:55 PM, then every 15 min"
-       }
-      ],
-      "readAt": "BARTON opposite FRASER"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Bell Manor Loop",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (9), but no regular frequency",
-    "meaning": "All 9 start the morning, in the 5 AM hour; the night's last boarding is at 1:33 AM (after midnight), so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "during the 5 AM hour",
-    "last": "1:20 AM (after midnight)",
-    "breaks": [],
-    "from": "HAMILTON GO CENTRE PLATFORM 18",
-    "lastAtLineStop": {
-     "stop": "BARTON at AGNES",
-     "time": "1:40 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "during the 5 AM hour",
-    "last": "1:33 AM (after midnight)",
-    "breaks": [],
-    "from": "BELL MANOR LOOP PLATFORM 1",
-    "lastAtLineStop": {
-     "stop": "BARTON opposite FRASER",
-     "time": "1:49 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "1:33 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Bell Manor Loop",
-    "from": "Hamilton GO Centre Platform 18",
-    "to": "Bell Manor Loop Platform 1",
-    "stops": 53,
-    "trips": 147
-   },
-   {
-    "direction": "1",
-    "towards": "Hamilton GO Centre",
-    "from": "Bell Manor Loop Platform 1",
-    "to": "Hamilton GO Centre Platform 18",
-    "stops": 55,
-    "trips": 147
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "GO Transit"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5780&day=Weekday",
-  "scheduleValidThrough": "2026-12-26",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Hamilton Street Railway",
+  "route": "02",
+  "name": "2 — Barton",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 8,
+    "shown": "every 8 min",
+    "filter": {
+     "wait": 8,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Bell Manor Loop",
+        "value": "every 8 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 8 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 6,
+    "shown": "every 6 min",
+    "filter": {
+     "wait": 6,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Bell Manor Loop",
+        "value": "every 6 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 6 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 6,
+    "shown": "every 6 min",
+    "filter": {
+     "wait": 6,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Bell Manor Loop",
+        "value": "every 6 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 6 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 15,
+    "shown": "every 10 min until 7:55 PM, then every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Bell Manor Loop",
+        "value": "every 8 min until 7:24 PM, then every 20 min"
+       }
+      ],
+      "readAt": "BARTON at AGNES"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 10 min until 7:55 PM, then every 15 min"
+       }
+      ],
+      "readAt": "BARTON opposite FRASER"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Bell Manor Loop",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (9), but no regular frequency",
+    "meaning": "All 9 start the morning, in the 5 AM hour; the night's last boarding is at 1:33 AM (after midnight), so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "during the 5 AM hour",
+    "last": "1:20 AM (after midnight)",
+    "breaks": [],
+    "from": "HAMILTON GO CENTRE PLATFORM 18",
+    "lastAtLineStop": {
+     "stop": "BARTON at AGNES",
+     "time": "1:40 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "during the 5 AM hour",
+    "last": "1:33 AM (after midnight)",
+    "breaks": [],
+    "from": "BELL MANOR LOOP PLATFORM 1",
+    "lastAtLineStop": {
+     "stop": "BARTON opposite FRASER",
+     "time": "1:49 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "1:33 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Bell Manor Loop",
+    "from": "Hamilton GO Centre Platform 18",
+    "to": "Bell Manor Loop Platform 1",
+    "stops": 53,
+    "trips": 147
+   },
+   {
+    "direction": "1",
+    "towards": "Hamilton GO Centre",
+    "from": "Bell Manor Loop Platform 1",
+    "to": "Hamilton GO Centre Platform 18",
+    "stops": 55,
+    "trips": 147
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "GO Transit"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5780&day=Weekday",
+  "scheduleValidThrough": "2026-12-26",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-hamilton-1-sun

```diff
- {
-  "agency": "Hamilton Street Railway",
-  "route": "01",
-  "name": "1 — King",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 23,
-    "shown": "every 23 min",
-    "filter": {
-     "wait": 23,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastgate Square",
-        "value": "every 23 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastgate Square",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastgate Square",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastgate Square",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastgate Square",
-        "value": "every 20 min until 12:19 AM"
-       }
-      ],
-      "readAt": "MAIN at PARK ROW"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Hamilton GO Centre",
-        "value": "every 20 min, with one 39 min gap"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 12:38 AM (after midnight), so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "5 AM",
-    "last": "12 AM (after midnight)",
-    "breaks": [],
-    "from": "HAMILTON GO CENTRE PLATFORM 18",
-    "lastAtLineStop": {
-     "stop": "MAIN at PARK ROW",
-     "time": "12:19 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "5:16 AM",
-    "last": "12:38 AM (after midnight)",
-    "breaks": [],
-    "from": "Eastgate Terminal",
-    "lastAtLineStop": {
-     "stop": "EDGEMONT at PIPELINE TRAIL",
-     "time": "12:51 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5 AM",
-   "last": "12:38 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Eastgate Square",
-    "from": "Hamilton GO Centre Platform 18",
-    "to": "Eastgate Terminal Platform 4",
-    "stops": 39,
-    "trips": 63
-   },
-   {
-    "direction": "1",
-    "towards": "Hamilton GO Centre",
-    "from": "Eastgate Terminal",
-    "to": "Hamilton GO Centre Platform 18",
-    "stops": 43,
-    "trips": 64
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "GO Transit"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5828&day=Sunday",
-  "scheduleValidThrough": "2026-12-26",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Hamilton Street Railway",
+  "route": "01",
+  "name": "1 — King",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 23,
+    "shown": "every 23 min",
+    "filter": {
+     "wait": 23,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastgate Square",
+        "value": "every 23 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastgate Square",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastgate Square",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastgate Square",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastgate Square",
+        "value": "every 20 min until 12:19 AM"
+       }
+      ],
+      "readAt": "MAIN at PARK ROW"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Hamilton GO Centre",
+        "value": "every 20 min, with one 39 min gap"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 12:38 AM (after midnight), so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "5 AM",
+    "last": "12 AM (after midnight)",
+    "breaks": [],
+    "from": "HAMILTON GO CENTRE PLATFORM 18",
+    "lastAtLineStop": {
+     "stop": "MAIN at PARK ROW",
+     "time": "12:19 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "5:16 AM",
+    "last": "12:38 AM (after midnight)",
+    "breaks": [],
+    "from": "Eastgate Terminal",
+    "lastAtLineStop": {
+     "stop": "EDGEMONT at PIPELINE TRAIL",
+     "time": "12:51 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5 AM",
+   "last": "12:38 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Eastgate Square",
+    "from": "Hamilton GO Centre Platform 18",
+    "to": "Eastgate Terminal Platform 4",
+    "stops": 39,
+    "trips": 63
+   },
+   {
+    "direction": "1",
+    "towards": "Hamilton GO Centre",
+    "from": "Eastgate Terminal",
+    "to": "Hamilton GO Centre Platform 18",
+    "stops": 43,
+    "trips": 64
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "GO Transit"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Hamilton Street Railway, with a stop within 400 m of one of this route's stops. When the question names a place rather than Hamilton Street Railway, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=hamilton%3A%3A5828&day=Sunday",
+  "scheduleValidThrough": "2026-12-26",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 26, 2026.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains public sector Data made available under the City of Hamilton’s Open Data Licence](https://www.hamilton.ca/city-initiatives/strategies-actions/open-data-licence-terms-and-conditions)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-kingston-1

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "1",
-  "name": "1 — Montreal St - St Lawrence College",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "5:30 AM",
-    "last": "11 PM",
-    "breaks": [],
-    "from": "St. Lawrence College",
-    "lastAtLineStop": {
-     "stop": "Montreal / Joseph",
-     "time": "11:22 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "5:49 AM",
-    "last": "10:45 PM",
-    "breaks": [],
-    "from": "Montreal Street Park & Ride",
-    "lastAtLineStop": {
-     "stop": "Montreal / Stephen",
-     "time": "11:03 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:30 AM",
-   "last": "11 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Montreal Street",
-    "from": "St. Lawrence College",
-    "to": "Montreal Street Park & Ride",
-    "stops": 48,
-    "trips": 36
-   },
-   {
-    "direction": "1",
-    "towards": "St. Lawrence College",
-    "from": "Montreal Street Park & Ride",
-    "to": "St. Lawrence College",
-    "stops": 52,
-    "trips": 35
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A1&day=Weekday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "1",
+  "name": "1 — Montreal St - St Lawrence College",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "5:30 AM",
+    "last": "11 PM",
+    "breaks": [],
+    "from": "St. Lawrence College",
+    "lastAtLineStop": {
+     "stop": "Montreal / Joseph",
+     "time": "11:22 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "5:49 AM",
+    "last": "10:45 PM",
+    "breaks": [],
+    "from": "Montreal Street Park & Ride",
+    "lastAtLineStop": {
+     "stop": "Montreal / Stephen",
+     "time": "11:03 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:30 AM",
+   "last": "11 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Montreal Street",
+    "from": "St. Lawrence College",
+    "to": "Montreal Street Park & Ride",
+    "stops": 48,
+    "trips": 36
+   },
+   {
+    "direction": "1",
+    "towards": "St. Lawrence College",
+    "from": "Montreal Street Park & Ride",
+    "to": "St. Lawrence College",
+    "stops": 52,
+    "trips": 35
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A1&day=Weekday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-kingston-2

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "2",
-  "name": "2 — Division St - Train Station",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min from 6:56 AM",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min from 6:56 AM"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 57,
-    "shown": "every 57 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 57 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": null,
-    "first": "6:02 AM",
-    "last": "11 PM",
-    "breaks": [],
-    "from": "VIA Rail Station"
-   },
-   {
-    "direction": null,
-    "first": "7:30 PM",
-    "last": "10:57 PM",
-    "breaks": [
-     "7:42 PM–10:57 PM"
-    ],
-    "from": null
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "4:42 AM",
-   "last": "11 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Division Street",
-    "from": "VIA Rail Station",
-    "to": "Guthrie / Joyce",
-    "stops": 49,
-    "trips": 31
-   },
-   {
-    "direction": "1",
-    "towards": "Bus Terminal",
-    "trips": 2
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "2",
+  "name": "2 — Division St - Train Station",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min from 6:56 AM",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min from 6:56 AM"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 57,
+    "shown": "every 57 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 57 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": null,
+    "first": "6:02 AM",
+    "last": "11 PM",
+    "breaks": [],
+    "from": "VIA Rail Station"
+   },
+   {
+    "direction": null,
+    "first": "7:30 PM",
+    "last": "10:57 PM",
+    "breaks": [
+     "7:42 PM–10:57 PM"
+    ],
+    "from": null
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "4:42 AM",
+   "last": "11 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Division Street",
+    "from": "VIA Rail Station",
+    "to": "Guthrie / Joyce",
+    "stops": 49,
+    "trips": 31
+   },
+   {
+    "direction": "1",
+    "towards": "Bus Terminal",
+    "trips": 2
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-kingston-1-sun

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "1",
-  "name": "1 — Montreal St - St Lawrence College",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 61,
-    "shown": "every 61 min",
-    "filter": {
-     "wait": 61,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 59 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 61 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 61,
-    "shown": "every 61 min",
-    "filter": {
-     "wait": 61,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 61 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 63,
-    "shown": "every 63 min",
-    "filter": {
-     "wait": 63,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Montreal Street",
-        "value": "every 63 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to St. Lawrence College",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "6 AM",
-    "last": "11 PM",
-    "breaks": [],
-    "from": "St. Lawrence College",
-    "lastAtLineStop": {
-     "stop": "Montreal / Joseph",
-     "time": "11:20 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "5:52 AM",
-    "last": "10:50 PM",
-    "breaks": [],
-    "from": "Montreal Street Park & Ride",
-    "lastAtLineStop": {
-     "stop": "Montreal / Stephen",
-     "time": "11:06 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:52 AM",
-   "last": "11 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Montreal Street",
-    "from": "St. Lawrence College",
-    "to": "Montreal Street Park & Ride",
-    "stops": 48,
-    "trips": 18
-   },
-   {
-    "direction": "1",
-    "towards": "St. Lawrence College",
-    "from": "Montreal Street Park & Ride",
-    "to": "St. Lawrence College",
-    "stops": 52,
-    "trips": 18
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A1&day=Sunday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "1",
+  "name": "1 — Montreal St - St Lawrence College",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 61,
+    "shown": "every 61 min",
+    "filter": {
+     "wait": 61,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 59 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 61 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 61,
+    "shown": "every 61 min",
+    "filter": {
+     "wait": 61,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 61 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 63,
+    "shown": "every 63 min",
+    "filter": {
+     "wait": 63,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Montreal Street",
+        "value": "every 63 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to St. Lawrence College",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "6 AM",
+    "last": "11 PM",
+    "breaks": [],
+    "from": "St. Lawrence College",
+    "lastAtLineStop": {
+     "stop": "Montreal / Joseph",
+     "time": "11:20 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "5:52 AM",
+    "last": "10:50 PM",
+    "breaks": [],
+    "from": "Montreal Street Park & Ride",
+    "lastAtLineStop": {
+     "stop": "Montreal / Stephen",
+     "time": "11:06 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:52 AM",
+   "last": "11 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Montreal Street",
+    "from": "St. Lawrence College",
+    "to": "Montreal Street Park & Ride",
+    "stops": 48,
+    "trips": 18
+   },
+   {
+    "direction": "1",
+    "towards": "St. Lawrence College",
+    "from": "Montreal Street Park & Ride",
+    "to": "St. Lawrence College",
+    "stops": 52,
+    "trips": 18
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A1&day=Sunday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-go-1

```diff
- {
-  "agency": "GO Transit",
-  "route": "11",
-  "name": "11 — Brock University",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 79,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 79,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Brock University",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 120,
-    "shown": "every 120 min",
-    "filter": {
-     "wait": 120,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Aldershot GO",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Brock University",
-        "value": "every 120 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 126,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Brock University",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Aldershot GO",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 123,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Aldershot GO",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Brock University",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "9:01 AM",
-    "last": "8:05 PM",
-    "breaks": [
-     "11:51 AM–1:32 PM",
-     "1:51 PM–3:33 PM",
-     "3:52 PM–5:28 PM"
-    ],
-    "from": "Brock University",
-    "lastAtLineStop": {
-     "stop": "King St. E. @ Hughson St. N.",
-     "time": "9:34 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "6:12 AM",
-    "last": "5:38 PM",
-    "breaks": [
-     "7:57 AM–9:16 AM",
-     "9:49 AM–11:24 AM",
-     "11:49 AM–1:24 PM"
-    ],
-    "from": "Aldershot GO Bus",
-    "lastAtLineStop": {
-     "stop": "Main St. W. @ Summers Ln. (Hamilton City Hall)",
-     "time": "5:55 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:12 AM",
-   "last": "8:05 PM",
-   "breaks": [
-    "11:51 AM–1:24 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Aldershot GO 11",
-    "from": "Brock University",
-    "to": "Aldershot GO Bus",
-    "stops": 14,
-    "trips": 8
-   },
-   {
-    "direction": "1",
-    "towards": "11",
-    "from": "Aldershot GO Bus",
-    "to": "Brock University",
-    "stops": 16,
-    "trips": 8
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Hamilton Street Railway"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-11&day=Weekday",
-  "scheduleValidThrough": "2027-01-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "GO Transit",
+  "route": "11",
+  "name": "11 — Brock University",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 79,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 79,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Brock University",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 120,
+    "shown": "every 120 min",
+    "filter": {
+     "wait": 120,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Aldershot GO",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Brock University",
+        "value": "every 120 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 126,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Brock University",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Aldershot GO",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 123,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Aldershot GO",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Brock University",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "9:01 AM",
+    "last": "8:05 PM",
+    "breaks": [
+     "11:51 AM–1:32 PM",
+     "1:51 PM–3:33 PM",
+     "3:52 PM–5:28 PM"
+    ],
+    "from": "Brock University",
+    "lastAtLineStop": {
+     "stop": "King St. E. @ Hughson St. N.",
+     "time": "9:34 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "6:12 AM",
+    "last": "5:38 PM",
+    "breaks": [
+     "7:57 AM–9:16 AM",
+     "9:49 AM–11:24 AM",
+     "11:49 AM–1:24 PM"
+    ],
+    "from": "Aldershot GO Bus",
+    "lastAtLineStop": {
+     "stop": "Main St. W. @ Summers Ln. (Hamilton City Hall)",
+     "time": "5:55 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:12 AM",
+   "last": "8:05 PM",
+   "breaks": [
+    "11:51 AM–1:24 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Aldershot GO 11",
+    "from": "Brock University",
+    "to": "Aldershot GO Bus",
+    "stops": 14,
+    "trips": 8
+   },
+   {
+    "direction": "1",
+    "towards": "11",
+    "from": "Aldershot GO Bus",
+    "to": "Brock University",
+    "stops": 16,
+    "trips": 8
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Hamilton Street Railway"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-11&day=Weekday",
+  "scheduleValidThrough": "2027-01-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-go-2

```diff
- {
-  "agency": "GO Transit",
-  "route": "12",
-  "name": "12 — Niagara Falls / Burlington",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 78 min"
-       },
-       {
-        "label": "to Burlington Carpool",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Niagara Falls",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 67,
-    "shown": "every 35–63 min",
-    "meaning": "Atlas grades this part of the day as every 67 min, not by the trips that run: service starts or stops partway through it (every 67 min, then every 35 from 10:17 AM), and Atlas counts the wait to the edge of the period (9 AM–3 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 67,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 67 min, then every 35 from 10:17 AM"
-       },
-       {
-        "label": "12B · to Niagara Falls",
-        "value": "every 67 min, then every 35 from 10:17 AM"
-       },
-       {
-        "label": "12 · to Niagara Falls",
-        "value": "Irregular"
-       },
-       {
-        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
-        "value": "every 60 min"
-       }
-      ],
-      "readAt": "Stanley Ave. @ Hwy. 420 Park & Ride"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "12B · to Burlington GO",
-        "value": "every 63 min"
-       },
-       {
-        "label": "12 · to Burlington Carpool",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 66,
-    "shown": "every 30–66 min",
-    "meaning": "every 30 min on the busiest part of the route, every 66 min on the trips that start partway along it (the card's \"from Dundas St. @ Hwy. 407 Park & Ride\" row)",
-    "filter": {
-     "wait": 66,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 32 min"
-       },
-       {
-        "label": "12B · to Niagara Falls",
-        "value": "every 60 min"
-       },
-       {
-        "label": "12 · to Niagara Falls",
-        "value": "every 30 min"
-       },
-       {
-        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
-        "value": "every 66 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "12B · to Burlington GO",
-        "value": "every 44 min"
-       },
-       {
-        "label": "12 · to Burlington Carpool",
-        "value": "every 61 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 64,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 64 min, not by the trips that run: service starts or stops partway through it (the card: every 32 min until 8:21 PM, then every 60 min; every 29 min until 8:31 PM, then every 60 min), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 64,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 58 min"
-       },
-       {
-        "label": "12B · to Burlington GO",
-        "value": "every 60 min"
-       },
-       {
-        "label": "12 · to Burlington Carpool",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 32 min until 8:21 PM, then every 60 min"
-       },
-       {
-        "label": "12B · to Niagara Falls",
-        "value": "every 32 min until 8:21 PM, then every 60 min"
-       },
-       {
-        "label": "12 · to Niagara Falls",
-        "value": "every 29 min until 8:31 PM, then every 60 min"
-       },
-       {
-        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
-        "value": "every 60 min"
-       }
-      ],
-      "readAt": "Stanley Ave. @ Hwy. 420 Park & Ride"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "12B · to Niagara Falls",
-        "value": "every 62 min"
-       },
-       {
-        "label": "12 · to Niagara Falls",
-        "value": "Irregular"
-       },
-       {
-        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "12B · to Burlington GO",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 11:46 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "during the 5 AM hour",
-    "last": "10:27 PM",
-    "breaks": [],
-    "from": "Niagara Falls Bus Terminal",
-    "lastAtLineStop": {
-     "stop": "Fairview St. @ Maple Ave.",
-     "time": "11:13 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "6:37 AM",
-    "last": "11:46 PM",
-    "breaks": [],
-    "from": "Burlington GO Bus",
-    "lastAtLineStop": {
-     "stop": "Stanley Ave. @ Hwy. 420 Park & Ride",
-     "time": "1:16 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "during the 5 AM hour",
-   "last": "11:46 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Burlington Carpool 12",
-    "from": "Niagara Falls Bus Terminal",
-    "to": "Dundas St. @ Hwy. 407 Park & Ride",
-    "stops": 10,
-    "trips": 19
-   },
-   {
-    "direction": "0",
-    "towards": "Burlington GO 12B",
-    "from": "Niagara Falls Bus Terminal",
-    "to": "Burlington GO Bus",
-    "stops": 4,
-    "trips": 11
-   },
-   {
-    "direction": "1",
-    "towards": "Niagara Falls",
-    "from": "Burlington GO Bus or Dundas St. @ Hwy. 407 Park & Ride",
-    "to": "Niagara Falls Bus Terminal",
-    "stops": 4,
-    "trips": 28,
-    "startsAt": [
-     "Burlington GO Bus",
-     "Dundas St. @ Hwy. 407 Park & Ride"
-    ]
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Hamilton Street Railway"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-12&day=Weekday",
-  "scheduleValidThrough": "2027-01-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "GO Transit",
+  "route": "12",
+  "name": "12 — Niagara Falls / Burlington",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 78 min"
+       },
+       {
+        "label": "to Burlington Carpool",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Niagara Falls",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 67,
+    "shown": "every 35–63 min",
+    "meaning": "Atlas grades this part of the day as every 67 min, not by the trips that run: service starts or stops partway through it (every 67 min, then every 35 from 10:17 AM), and Atlas counts the wait to the edge of the period (9 AM–3 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 67,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 67 min, then every 35 from 10:17 AM"
+       },
+       {
+        "label": "12B · to Niagara Falls",
+        "value": "every 67 min, then every 35 from 10:17 AM"
+       },
+       {
+        "label": "12 · to Niagara Falls",
+        "value": "Irregular"
+       },
+       {
+        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
+        "value": "every 60 min"
+       }
+      ],
+      "readAt": "Stanley Ave. @ Hwy. 420 Park & Ride"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "12B · to Burlington GO",
+        "value": "every 63 min"
+       },
+       {
+        "label": "12 · to Burlington Carpool",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 66,
+    "shown": "every 30–66 min",
+    "meaning": "every 30 min on the busiest part of the route, every 66 min on the trips that start partway along it (the card's \"from Dundas St. @ Hwy. 407 Park & Ride\" row)",
+    "filter": {
+     "wait": 66,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 32 min"
+       },
+       {
+        "label": "12B · to Niagara Falls",
+        "value": "every 60 min"
+       },
+       {
+        "label": "12 · to Niagara Falls",
+        "value": "every 30 min"
+       },
+       {
+        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
+        "value": "every 66 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "12B · to Burlington GO",
+        "value": "every 44 min"
+       },
+       {
+        "label": "12 · to Burlington Carpool",
+        "value": "every 61 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 64,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 64 min, not by the trips that run: service starts or stops partway through it (the card: every 32 min until 8:21 PM, then every 60 min; every 29 min until 8:31 PM, then every 60 min), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 64,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 58 min"
+       },
+       {
+        "label": "12B · to Burlington GO",
+        "value": "every 60 min"
+       },
+       {
+        "label": "12 · to Burlington Carpool",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 32 min until 8:21 PM, then every 60 min"
+       },
+       {
+        "label": "12B · to Niagara Falls",
+        "value": "every 32 min until 8:21 PM, then every 60 min"
+       },
+       {
+        "label": "12 · to Niagara Falls",
+        "value": "every 29 min until 8:31 PM, then every 60 min"
+       },
+       {
+        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
+        "value": "every 60 min"
+       }
+      ],
+      "readAt": "Stanley Ave. @ Hwy. 420 Park & Ride"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "12B · to Niagara Falls",
+        "value": "every 62 min"
+       },
+       {
+        "label": "12 · to Niagara Falls",
+        "value": "Irregular"
+       },
+       {
+        "label": "from Dundas St. @ Hwy. 407 Park & Ride",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "12B · to Burlington GO",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 11:46 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "during the 5 AM hour",
+    "last": "10:27 PM",
+    "breaks": [],
+    "from": "Niagara Falls Bus Terminal",
+    "lastAtLineStop": {
+     "stop": "Fairview St. @ Maple Ave.",
+     "time": "11:13 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "6:37 AM",
+    "last": "11:46 PM",
+    "breaks": [],
+    "from": "Burlington GO Bus",
+    "lastAtLineStop": {
+     "stop": "Stanley Ave. @ Hwy. 420 Park & Ride",
+     "time": "1:16 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "during the 5 AM hour",
+   "last": "11:46 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Burlington Carpool 12",
+    "from": "Niagara Falls Bus Terminal",
+    "to": "Dundas St. @ Hwy. 407 Park & Ride",
+    "stops": 10,
+    "trips": 19
+   },
+   {
+    "direction": "0",
+    "towards": "Burlington GO 12B",
+    "from": "Niagara Falls Bus Terminal",
+    "to": "Burlington GO Bus",
+    "stops": 4,
+    "trips": 11
+   },
+   {
+    "direction": "1",
+    "towards": "Niagara Falls",
+    "from": "Burlington GO Bus or Dundas St. @ Hwy. 407 Park & Ride",
+    "to": "Niagara Falls Bus Terminal",
+    "stops": 4,
+    "trips": 28,
+    "startsAt": [
+     "Burlington GO Bus",
+     "Dundas St. @ Hwy. 407 Park & Ride"
+    ]
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Hamilton Street Railway"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from GO Transit, with a stop within 400 m of one of this route's stops. When the question names a place rather than GO Transit, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=go%3A%3A11260127-12&day=Weekday",
+  "scheduleValidThrough": "2027-01-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 1, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Data used in this product or service is provided with the permission of Metrolinx. Metrolinx makes no representations or warranties of any kind, express or implied, with respect to the Data and assumes no responsibility for the accuracy or currency of the data used in this product or service.](https://www.gotransit.com/en/partner-with-us/software-developers)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-tcat-1

```diff
- {
-  "agency": "Tompkins Consolidated Area Transit",
-  "route": "10",
-  "name": "10",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 66,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 66 min, not by the trips that run: service starts or stops partway through it (the card: every 12 min from 7:06 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 66,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop via Stewart",
-        "value": "every 12 min from 7:06 AM"
-       }
-      ],
-      "readAt": "Milstein Hall"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 12,
-    "shown": "every 12 min",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Last Loop",
-        "value": "every 24 min until 11:58 AM"
-       }
-      ],
-      "readAt": "Milstein Hall"
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 26,
-    "shown": "every 12–26 min",
-    "filter": {
-     "wait": 26,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop via Stewart",
-        "value": "every 12–26 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "7:12 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "1",
-    "towards": "Loop via Stewart",
-    "from": "Ithaca Commons - Tioga Street (10)",
-    "to": "State/MLK @ Stewart",
-    "stops": 12,
-    "trips": 63
-   },
-   {
-    "direction": "1",
-    "towards": "Last Loop",
-    "from": "Ithaca Commons - Tioga Street (10)",
-    "to": "Ithaca Commons - Seneca St",
-    "stops": 13,
-    "trips": 5
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=tcat%3A%3A10&day=Weekday",
-  "scheduleValidThrough": "2026-12-19",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 19, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Tompkins Consolidated Area Transit",
+  "route": "10",
+  "name": "10",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 66,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 66 min, not by the trips that run: service starts or stops partway through it (the card: every 12 min from 7:06 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 66,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop via Stewart",
+        "value": "every 12 min from 7:06 AM"
+       }
+      ],
+      "readAt": "Milstein Hall"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 12,
+    "shown": "every 12 min",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Last Loop",
+        "value": "every 24 min until 11:58 AM"
+       }
+      ],
+      "readAt": "Milstein Hall"
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 26,
+    "shown": "every 12–26 min",
+    "filter": {
+     "wait": 26,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop via Stewart",
+        "value": "every 12–26 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "7:12 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "1",
+    "towards": "Loop via Stewart",
+    "from": "Ithaca Commons - Tioga Street (10)",
+    "to": "State/MLK @ Stewart",
+    "stops": 12,
+    "trips": 63
+   },
+   {
+    "direction": "1",
+    "towards": "Last Loop",
+    "from": "Ithaca Commons - Tioga Street (10)",
+    "to": "Ithaca Commons - Seneca St",
+    "stops": 13,
+    "trips": 5
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=tcat%3A%3A10&day=Weekday",
+  "scheduleValidThrough": "2026-12-19",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 19, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-tcat-2

```diff
- {
-  "agency": "Tompkins Consolidated Area Transit",
-  "route": "11",
-  "name": "11",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Ic via SHBP",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 63,
-    "shown": "every 63 min",
-    "filter": {
-     "wait": 63,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 63 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to IC via SHBP Longview",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to IC via SHBP Longview",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 45,
-    "shown": "every 45 min",
-    "filter": {
-     "wait": 45,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 45 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to IC via None",
-        "value": "every 45 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 45,
-    "shown": "every 45 min",
-    "filter": {
-     "wait": 45,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Downtown",
-        "value": "every 45 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to IC via None",
-        "value": "every 45 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "7:24 AM",
-    "last": "2:12 AM (after midnight)",
-    "breaks": [],
-    "from": "College Circle Apts South",
-    "lastAtLineStop": {
-     "stop": "Ithaca College - Roy Park School",
-     "time": "2:22 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "7:08 AM",
-    "last": "2 AM (after midnight)",
-    "breaks": [],
-    "from": "Ithaca Commons - Green St",
-    "lastAtLineStop": {
-     "stop": "Coddington at Ithaca College",
-     "time": "2:05 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:08 AM",
-   "last": "2:12 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Downtown",
-    "from": "College Circle Apts South",
-    "to": "Ithaca Commons - Green St",
-    "stops": 19,
-    "trips": 21
-   },
-   {
-    "direction": "0",
-    "towards": "Downtown Express",
-    "trips": 2
-   },
-   {
-    "direction": "1",
-    "towards": "IC via None",
-    "from": "Ithaca Commons - Green St",
-    "to": "College Circle Apts South",
-    "stops": 12,
-    "trips": 22
-   },
-   {
-    "direction": "1",
-    "towards": "IC Express",
-    "trips": 2
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=tcat%3A%3A11&day=Weekday",
-  "scheduleValidThrough": "2026-12-19",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 19, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Tompkins Consolidated Area Transit",
+  "route": "11",
+  "name": "11",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Ic via SHBP",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 63,
+    "shown": "every 63 min",
+    "filter": {
+     "wait": 63,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 63 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to IC via SHBP Longview",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to IC via SHBP Longview",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 45,
+    "shown": "every 45 min",
+    "filter": {
+     "wait": 45,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 45 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to IC via None",
+        "value": "every 45 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 45,
+    "shown": "every 45 min",
+    "filter": {
+     "wait": 45,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Downtown",
+        "value": "every 45 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to IC via None",
+        "value": "every 45 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "7:24 AM",
+    "last": "2:12 AM (after midnight)",
+    "breaks": [],
+    "from": "College Circle Apts South",
+    "lastAtLineStop": {
+     "stop": "Ithaca College - Roy Park School",
+     "time": "2:22 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "7:08 AM",
+    "last": "2 AM (after midnight)",
+    "breaks": [],
+    "from": "Ithaca Commons - Green St",
+    "lastAtLineStop": {
+     "stop": "Coddington at Ithaca College",
+     "time": "2:05 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:08 AM",
+   "last": "2:12 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Downtown",
+    "from": "College Circle Apts South",
+    "to": "Ithaca Commons - Green St",
+    "stops": 19,
+    "trips": 21
+   },
+   {
+    "direction": "0",
+    "towards": "Downtown Express",
+    "trips": 2
+   },
+   {
+    "direction": "1",
+    "towards": "IC via None",
+    "from": "Ithaca Commons - Green St",
+    "to": "College Circle Apts South",
+    "stops": 12,
+    "trips": 22
+   },
+   {
+    "direction": "1",
+    "towards": "IC Express",
+    "trips": 2
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=tcat%3A%3A11&day=Weekday",
+  "scheduleValidThrough": "2026-12-19",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 19, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-cambus-1

```diff
- {
-  "agency": "CAMBUS (University of Iowa)",
-  "route": "31",
-  "name": "31 — Red Route",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min from 6:35 AM",
-    "filter": {
-     "wait": 15,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 15 min from 6:35 AM"
-       }
-      ],
-      "readAt": "Hancher/Park Rd"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 15 min until 5:50 PM, then every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 15 min until 5:50 PM, then every 30 min"
-       }
-      ],
-      "readAt": "Hancher/Park Rd"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min until 8:50 PM"
-       }
-      ],
-      "readAt": "Hancher/Park Rd"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:25 AM",
-   "last": "8:40 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Loop",
-    "from": "WCTC 1,3,5,7",
-    "to": "Family Care",
-    "stops": 19,
-    "trips": 40
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=cambus%3A%3A9716&day=Weekday",
-  "scheduleValidThrough": "2027-03-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "CAMBUS (University of Iowa)",
+  "route": "31",
+  "name": "31 — Red Route",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min from 6:35 AM",
+    "filter": {
+     "wait": 15,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 15 min from 6:35 AM"
+       }
+      ],
+      "readAt": "Hancher/Park Rd"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 15 min until 5:50 PM, then every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 15 min until 5:50 PM, then every 30 min"
+       }
+      ],
+      "readAt": "Hancher/Park Rd"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min until 8:50 PM"
+       }
+      ],
+      "readAt": "Hancher/Park Rd"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:25 AM",
+   "last": "8:40 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Loop",
+    "from": "WCTC 1,3,5,7",
+    "to": "Family Care",
+    "stops": 19,
+    "trips": 40
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=cambus%3A%3A9716&day=Weekday",
+  "scheduleValidThrough": "2027-03-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-cambus-2

```diff
- {
-  "agency": "CAMBUS (University of Iowa)",
-  "route": "32",
-  "name": "32 — Blue Route",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 15 min until 5:26 PM, then every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 15 min until 5:26 PM, then every 30 min"
-       }
-      ],
-      "readAt": "Levitt Center"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min until 8:56 PM"
-       }
-      ],
-      "readAt": "Levitt Center"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:02 AM",
-   "last": "8:40 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Loop",
-    "from": "West Campus Transportation Center",
-    "to": "Carver Hawkeye Arena",
-    "stops": 20,
-    "trips": 41
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=cambus%3A%3A9727&day=Weekday",
-  "scheduleValidThrough": "2027-03-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "CAMBUS (University of Iowa)",
+  "route": "32",
+  "name": "32 — Blue Route",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 15 min until 5:26 PM, then every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 15 min until 5:26 PM, then every 30 min"
+       }
+      ],
+      "readAt": "Levitt Center"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min until 8:56 PM"
+       }
+      ],
+      "readAt": "Levitt Center"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:02 AM",
+   "last": "8:40 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Loop",
+    "from": "West Campus Transportation Center",
+    "to": "Carver Hawkeye Arena",
+    "stops": 20,
+    "trips": 41
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=cambus%3A%3A9727&day=Weekday",
+  "scheduleValidThrough": "2027-03-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-emerygoround-1

```diff
- {
-  "agency": "Emery Go-Round",
-  "route": "Hollis",
-  "name": "Hollis",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to MacArthur BART Station (Timepoint)",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to MacArthur BART Station (Timepoint)",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to MacArthur BART Station (Timepoint)",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 87,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 87 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:33 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 87,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to MacArthur BART Station (Timepoint)",
-        "value": "every 15 min until 9:33 PM"
-       }
-      ],
-      "readAt": "Hollis @ 65th NB"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 9:20 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:30 AM",
-   "last": "9:20 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "MacArthur BART Station (Timepoint)",
-    "from": "Park Ave @ San Pablo (IHOP) WB",
-    "to": "MacArthur BART Station (Timepoint)",
-    "stops": 18,
-    "trips": 65
-   },
-   {
-    "direction": "0",
-    "towards": "Berkeley Bowl SB (Timepoint)",
-    "from": "MacArthur BART Station (Timepoint)",
-    "to": "Berkeley Bowl SB (Timepoint)",
-    "stops": 11,
-    "trips": 3
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=emerygoround%3A%3A748a8203-930f-4615-a62b-46ee99aa7e01&day=Weekday",
-  "scheduleValidThrough": "2027-11-27",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until November 27, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Emery Go-Round",
+  "route": "Hollis",
+  "name": "Hollis",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to MacArthur BART Station (Timepoint)",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to MacArthur BART Station (Timepoint)",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to MacArthur BART Station (Timepoint)",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 87,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 87 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:33 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 87,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to MacArthur BART Station (Timepoint)",
+        "value": "every 15 min until 9:33 PM"
+       }
+      ],
+      "readAt": "Hollis @ 65th NB"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 9:20 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:30 AM",
+   "last": "9:20 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "MacArthur BART Station (Timepoint)",
+    "from": "Park Ave @ San Pablo (IHOP) WB",
+    "to": "MacArthur BART Station (Timepoint)",
+    "stops": 18,
+    "trips": 65
+   },
+   {
+    "direction": "0",
+    "towards": "Berkeley Bowl SB (Timepoint)",
+    "from": "MacArthur BART Station (Timepoint)",
+    "to": "Berkeley Bowl SB (Timepoint)",
+    "stops": 11,
+    "trips": 3
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=emerygoround%3A%3A748a8203-930f-4615-a62b-46ee99aa7e01&day=Weekday",
+  "scheduleValidThrough": "2027-11-27",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until November 27, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-emerygoround-2

```diff
- {
-  "agency": "Emery Go-Round",
-  "route": "Hollis/Holi",
-  "name": "Hollis/Holi — Hollis Holiday",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": null,
-  "branches": [],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=emerygoround%3A%3A3e9771b3-b25a-41ab-88d7-d7e0ca1d6263&day=Weekday",
-  "scheduleValidThrough": "2027-11-27",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until November 27, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Emery Go-Round",
+  "route": "Hollis/Holi",
+  "name": "Hollis/Holi — Hollis Holiday",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": null,
+  "branches": [],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=emerygoround%3A%3A3e9771b3-b25a-41ab-88d7-d7e0ca1d6263&day=Weekday",
+  "scheduleValidThrough": "2027-11-27",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until November 27, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-decatur-1

```diff
- {
-  "agency": "Decatur Public Transit System",
-  "route": "11",
-  "name": "11 — Martin Luther King Drive - Meadowlark",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 57,
-    "shown": "every 30–57 min",
-    "meaning": "every 30 min on the busiest part of the route, every 57 min on the quietest part",
-    "filter": {
-     "wait": 57,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 30 min, with one 57 min gap"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Tanager Dr & Il 48",
-        "value": "every 30 min from 6:31 AM"
-       }
-      ],
-      "readAt": "E PERSHING RD AT REGIONS BANK"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Tanager Dr & Il 48",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Tanager Dr & Il 48",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 6:42 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Southbound",
-    "first": "5:51 AM",
-    "last": "6:42 PM",
-    "breaks": [],
-    "from": "TANAGER DR & IL 48",
-    "lastAtLineStop": {
-     "stop": "N MARTIN LUTHER KING DR & E MCKINLEY AVE",
-     "time": "7:02 PM"
-    }
-   },
-   {
-    "direction": "Northbound",
-    "first": "5:26 AM",
-    "last": "6:15 PM",
-    "breaks": [],
-    "from": "TRANSIT CENTER BAY 3",
-    "lastAtLineStop": {
-     "stop": "E PERSHING RD AT REGIONS BANK",
-     "time": "6:31 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:26 AM",
-   "last": "6:42 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Transit Center Bay 3",
-    "from": "Tanager Dr & Il 48",
-    "to": "Transit Center Bay 3",
-    "stops": 54,
-    "trips": 26
-   },
-   {
-    "direction": "1",
-    "towards": "Tanager Dr & Il 48",
-    "from": "Transit Center Bay 3",
-    "to": "Tanager Dr & Il 48",
-    "stops": 62,
-    "trips": 26
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=decatur%3A%3A1&day=Weekday",
-  "scheduleValidThrough": "2026-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Decatur Public Transit System",
+  "route": "11",
+  "name": "11 — Martin Luther King Drive - Meadowlark",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 57,
+    "shown": "every 30–57 min",
+    "meaning": "every 30 min on the busiest part of the route, every 57 min on the quietest part",
+    "filter": {
+     "wait": 57,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 30 min, with one 57 min gap"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Tanager Dr & Il 48",
+        "value": "every 30 min from 6:31 AM"
+       }
+      ],
+      "readAt": "E PERSHING RD AT REGIONS BANK"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Tanager Dr & Il 48",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Tanager Dr & Il 48",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 6:42 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Southbound",
+    "first": "5:51 AM",
+    "last": "6:42 PM",
+    "breaks": [],
+    "from": "TANAGER DR & IL 48",
+    "lastAtLineStop": {
+     "stop": "N MARTIN LUTHER KING DR & E MCKINLEY AVE",
+     "time": "7:02 PM"
+    }
+   },
+   {
+    "direction": "Northbound",
+    "first": "5:26 AM",
+    "last": "6:15 PM",
+    "breaks": [],
+    "from": "TRANSIT CENTER BAY 3",
+    "lastAtLineStop": {
+     "stop": "E PERSHING RD AT REGIONS BANK",
+     "time": "6:31 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:26 AM",
+   "last": "6:42 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Transit Center Bay 3",
+    "from": "Tanager Dr & Il 48",
+    "to": "Transit Center Bay 3",
+    "stops": 54,
+    "trips": 26
+   },
+   {
+    "direction": "1",
+    "towards": "Tanager Dr & Il 48",
+    "from": "Transit Center Bay 3",
+    "to": "Tanager Dr & Il 48",
+    "stops": 62,
+    "trips": 26
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=decatur%3A%3A1&day=Weekday",
+  "scheduleValidThrough": "2026-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-decatur-2

```diff
- {
-  "agency": "Decatur Public Transit System",
-  "route": "12",
-  "name": "12 — Airport - Walmart East",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 58 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Walmart",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Walmart",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Transit Center Bay 3",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Walmart",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 6:45 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "5:51 AM",
-    "last": "6:45 PM",
-    "breaks": [],
-    "from": "WALMART",
-    "lastAtLineStop": {
-     "stop": "E WILLIAM ST & N 25TH ST",
-     "time": "7:01 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "5:32 AM",
-    "last": "6:15 PM",
-    "breaks": [],
-    "from": "TRANSIT CENTER BAY 3",
-    "lastAtLineStop": {
-     "stop": "WILLIAM ST & 27TH ST",
-     "time": "6:24 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:32 AM",
-   "last": "6:45 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Transit Center Bay 3",
-    "from": "Walmart",
-    "to": "Transit Center Bay 3",
-    "stops": 39,
-    "trips": 14
-   },
-   {
-    "direction": "1",
-    "towards": "Walmart",
-    "from": "Transit Center Bay 3",
-    "to": "Walmart",
-    "stops": 40,
-    "trips": 14
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=decatur%3A%3A2&day=Weekday",
-  "scheduleValidThrough": "2026-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Decatur Public Transit System",
+  "route": "12",
+  "name": "12 — Airport - Walmart East",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 58 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Walmart",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Walmart",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Transit Center Bay 3",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Walmart",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 6:45 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "5:51 AM",
+    "last": "6:45 PM",
+    "breaks": [],
+    "from": "WALMART",
+    "lastAtLineStop": {
+     "stop": "E WILLIAM ST & N 25TH ST",
+     "time": "7:01 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "5:32 AM",
+    "last": "6:15 PM",
+    "breaks": [],
+    "from": "TRANSIT CENTER BAY 3",
+    "lastAtLineStop": {
+     "stop": "WILLIAM ST & 27TH ST",
+     "time": "6:24 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:32 AM",
+   "last": "6:45 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Transit Center Bay 3",
+    "from": "Walmart",
+    "to": "Transit Center Bay 3",
+    "stops": 39,
+    "trips": 14
+   },
+   {
+    "direction": "1",
+    "towards": "Walmart",
+    "from": "Transit Center Bay 3",
+    "to": "Walmart",
+    "stops": 40,
+    "trips": 14
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=decatur%3A%3A2&day=Weekday",
+  "scheduleValidThrough": "2026-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-las-cruces-1

```diff
- {
-  "agency": "RoadRUNNER Transit (Las Cruces)",
-  "route": "Blue Aggie Shuttle",
-  "name": "Blue Aggie Shuttle",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 74,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 74 min, not by the trips that run: service starts or stops partway through it (the card: every 20 min from 7:14 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 74,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Research/Standley",
-        "value": "every 20 min from 7:14 AM"
-       }
-      ],
-      "readAt": "Gregg & Espina (DACC)"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Research/Standley",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 66,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 66 min, not by the trips that run: service starts or stops partway through it (the card: every 20 min until 5:54 PM), and Atlas counts the wait to the edge of the period (3–7 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 66,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Research/Standley",
-        "value": "every 20 min until 5:54 PM"
-       }
-      ],
-      "readAt": "Gregg & Espina (DACC)"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:10 AM",
-   "last": "5:50 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Research/Standley",
-    "from": "Center & Sam Steel Way",
-    "to": "Research/Standley",
-    "stops": 13,
-    "trips": 33
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=las-cruces%3A%3A5582&day=Weekday",
-  "scheduleValidThrough": "2027-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "RoadRUNNER Transit (Las Cruces)",
+  "route": "Blue Aggie Shuttle",
+  "name": "Blue Aggie Shuttle",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 74,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 74 min, not by the trips that run: service starts or stops partway through it (the card: every 20 min from 7:14 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 74,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Research/Standley",
+        "value": "every 20 min from 7:14 AM"
+       }
+      ],
+      "readAt": "Gregg & Espina (DACC)"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Research/Standley",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 66,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 66 min, not by the trips that run: service starts or stops partway through it (the card: every 20 min until 5:54 PM), and Atlas counts the wait to the edge of the period (3–7 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 66,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Research/Standley",
+        "value": "every 20 min until 5:54 PM"
+       }
+      ],
+      "readAt": "Gregg & Espina (DACC)"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:10 AM",
+   "last": "5:50 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Research/Standley",
+    "from": "Center & Sam Steel Way",
+    "to": "Research/Standley",
+    "stops": 13,
+    "trips": 33
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=las-cruces%3A%3A5582&day=Weekday",
+  "scheduleValidThrough": "2027-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-las-cruces-2

```diff
- {
-  "agency": "RoadRUNNER Transit (Las Cruces)",
-  "route": "Green Aggie Shuttle",
-  "name": "Green Aggie Shuttle",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 70,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 70 min, not by the trips that run: service starts or stops partway through it (the card: every 10 min from 7:10 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 70,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Pan Am",
-        "value": "every 10 min from 7:10 AM"
-       }
-      ],
-      "readAt": "Gerald Thomas"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Pan Am",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min until 6 PM",
-    "filter": {
-     "wait": 10,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Pan Am",
-        "value": "every 10 min until 6 PM"
-       }
-      ],
-      "readAt": "Gerald Thomas"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "5:50 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Pan Am",
-    "from": "Pan Am",
-    "to": "Stewart/Williams OB",
-    "stops": 4,
-    "trips": 65
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=las-cruces%3A%3A5583&day=Weekday",
-  "scheduleValidThrough": "2027-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "RoadRUNNER Transit (Las Cruces)",
+  "route": "Green Aggie Shuttle",
+  "name": "Green Aggie Shuttle",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 70,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 70 min, not by the trips that run: service starts or stops partway through it (the card: every 10 min from 7:10 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 70,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Pan Am",
+        "value": "every 10 min from 7:10 AM"
+       }
+      ],
+      "readAt": "Gerald Thomas"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Pan Am",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min until 6 PM",
+    "filter": {
+     "wait": 10,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Pan Am",
+        "value": "every 10 min until 6 PM"
+       }
+      ],
+      "readAt": "Gerald Thomas"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "5:50 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Pan Am",
+    "from": "Pan Am",
+    "to": "Stewart/Williams OB",
+    "stops": 4,
+    "trips": 65
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=las-cruces%3A%3A5583&day=Weekday",
+  "scheduleValidThrough": "2027-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-nantucket-1

```diff
- {
-  "agency": "Nantucket Regional Transit Authority (The WAVE)",
-  "route": "Airport",
-  "name": "Airport",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (3), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "7 AM",
-    "last": "8 PM",
-    "breaks": [],
-    "from": "Washington Street",
-    "lastAtLineStop": {
-     "stop": "Lovers Lane (Outbound)",
-     "time": "8:18 PM"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "7:30 AM",
-    "last": "7:30 PM",
-    "breaks": [],
-    "from": "Nantucket Memorial Airport",
-    "lastAtLineStop": {
-     "stop": "Youngs Way (Inbound)",
-     "time": "7:43 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "8 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Nantucket Memorial Airport",
-    "from": "Washington Street",
-    "to": "Nantucket Memorial Airport",
-    "stops": 16,
-    "trips": 14
-   },
-   {
-    "direction": "1",
-    "towards": "Washington Street",
-    "from": "Nantucket Memorial Airport",
-    "to": "Washington Street",
-    "stops": 14,
-    "trips": 13
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A6277&day=Weekday",
-  "scheduleValidThrough": "2027-03-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Nantucket Regional Transit Authority (The WAVE)",
+  "route": "Airport",
+  "name": "Airport",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (3), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "7 AM",
+    "last": "8 PM",
+    "breaks": [],
+    "from": "Washington Street",
+    "lastAtLineStop": {
+     "stop": "Lovers Lane (Outbound)",
+     "time": "8:18 PM"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "7:30 AM",
+    "last": "7:30 PM",
+    "breaks": [],
+    "from": "Nantucket Memorial Airport",
+    "lastAtLineStop": {
+     "stop": "Youngs Way (Inbound)",
+     "time": "7:43 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "8 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Nantucket Memorial Airport",
+    "from": "Washington Street",
+    "to": "Nantucket Memorial Airport",
+    "stops": 16,
+    "trips": 14
+   },
+   {
+    "direction": "1",
+    "towards": "Washington Street",
+    "from": "Nantucket Memorial Airport",
+    "to": "Washington Street",
+    "stops": 14,
+    "trips": 13
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A6277&day=Weekday",
+  "scheduleValidThrough": "2027-03-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-nantucket-2

```diff
- {
-  "agency": "Nantucket Regional Transit Authority (The WAVE)",
-  "route": "Miacomet Loop",
-  "name": "Miacomet Loop",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 79,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 79 min, not by the trips that run: service starts or stops partway through it (the card: every 45 min from 7:19 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 79,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Downtown (Washington Street Greenhound Stop)",
-        "value": "every 45 min from 7:19 AM"
-       }
-      ],
-      "readAt": "Marble Way"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 45,
-    "shown": "every 45 min",
-    "filter": {
-     "wait": 45,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Downtown (Washington Street Greenhound Stop)",
-        "value": "every 45 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 45,
-    "shown": "every 45 min",
-    "filter": {
-     "wait": 45,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Downtown (Washington Street Greenhound Stop)",
-        "value": "every 45 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 86,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 86 min, not by the trips that run: service starts or stops partway through it (the card: every 45 min until 9:34 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 86,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Downtown (Washington Street Greenhound Stop)",
-        "value": "every 45 min until 9:34 PM"
-       }
-      ],
-      "readAt": "Marble Way"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "9:15 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Downtown (Washington Street Greenhound Stop)",
-    "from": "Downtown (Washington Street, Greenhound Stop)",
-    "to": "Francis Street/Washington Street (Inbound)",
-    "stops": 32,
-    "trips": 20
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A2885&day=Weekday",
-  "scheduleValidThrough": "2027-03-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Nantucket Regional Transit Authority (The WAVE)",
+  "route": "Miacomet Loop",
+  "name": "Miacomet Loop",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 79,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 79 min, not by the trips that run: service starts or stops partway through it (the card: every 45 min from 7:19 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 79,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Downtown (Washington Street Greenhound Stop)",
+        "value": "every 45 min from 7:19 AM"
+       }
+      ],
+      "readAt": "Marble Way"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 45,
+    "shown": "every 45 min",
+    "filter": {
+     "wait": 45,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Downtown (Washington Street Greenhound Stop)",
+        "value": "every 45 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 45,
+    "shown": "every 45 min",
+    "filter": {
+     "wait": 45,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Downtown (Washington Street Greenhound Stop)",
+        "value": "every 45 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 86,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 86 min, not by the trips that run: service starts or stops partway through it (the card: every 45 min until 9:34 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 86,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Downtown (Washington Street Greenhound Stop)",
+        "value": "every 45 min until 9:34 PM"
+       }
+      ],
+      "readAt": "Marble Way"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "9:15 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Downtown (Washington Street Greenhound Stop)",
+    "from": "Downtown (Washington Street, Greenhound Stop)",
+    "to": "Francis Street/Washington Street (Inbound)",
+    "stops": 32,
+    "trips": 20
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A2885&day=Weekday",
+  "scheduleValidThrough": "2027-03-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-nantucket-1-sun

```diff
- {
-  "agency": "Nantucket Regional Transit Authority (The WAVE)",
-  "route": "Airport",
-  "name": "Airport",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Nantucket Memorial Airport",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Washington Street",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (3), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "7 AM",
-    "last": "8 PM",
-    "breaks": [],
-    "from": "Washington Street",
-    "lastAtLineStop": {
-     "stop": "Lovers Lane (Outbound)",
-     "time": "8:18 PM"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "7:30 AM",
-    "last": "7:30 PM",
-    "breaks": [],
-    "from": "Nantucket Memorial Airport",
-    "lastAtLineStop": {
-     "stop": "Youngs Way (Inbound)",
-     "time": "7:43 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "8 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Nantucket Memorial Airport",
-    "from": "Washington Street",
-    "to": "Nantucket Memorial Airport",
-    "stops": 16,
-    "trips": 14
-   },
-   {
-    "direction": "1",
-    "towards": "Washington Street",
-    "from": "Nantucket Memorial Airport",
-    "to": "Washington Street",
-    "stops": 14,
-    "trips": 13
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A6277&day=Sunday",
-  "scheduleValidThrough": "2027-03-01",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Nantucket Regional Transit Authority (The WAVE)",
+  "route": "Airport",
+  "name": "Airport",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Nantucket Memorial Airport",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Washington Street",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (3), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "7 AM",
+    "last": "8 PM",
+    "breaks": [],
+    "from": "Washington Street",
+    "lastAtLineStop": {
+     "stop": "Lovers Lane (Outbound)",
+     "time": "8:18 PM"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "7:30 AM",
+    "last": "7:30 PM",
+    "breaks": [],
+    "from": "Nantucket Memorial Airport",
+    "lastAtLineStop": {
+     "stop": "Youngs Way (Inbound)",
+     "time": "7:43 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "8 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Nantucket Memorial Airport",
+    "from": "Washington Street",
+    "to": "Nantucket Memorial Airport",
+    "stops": 16,
+    "trips": 14
+   },
+   {
+    "direction": "1",
+    "towards": "Washington Street",
+    "from": "Nantucket Memorial Airport",
+    "to": "Washington Street",
+    "stops": 14,
+    "trips": 13
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=nantucket%3A%3A6277&day=Sunday",
+  "scheduleValidThrough": "2027-03-01",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until March 1, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-fresno-rural-1

```diff
- {
-  "agency": "Fresno County Rural Transit Agency (FCRTA)",
-  "route": "Coalinga Transit",
-  "name": "Coalinga Transit",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": null,
-    "first": "8 AM",
-    "last": "8 AM",
-    "breaks": [],
-    "from": null
-   },
-   {
-    "direction": null,
-    "first": "2:50 PM",
-    "last": "2:50 PM",
-    "breaks": [],
-    "from": null
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "8 AM",
-   "last": "2:50 PM",
-   "breaks": []
-  },
-  "branches": [],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=fresno-rural%3A%3A1011&day=Weekday",
-  "scheduleValidThrough": "2026-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Fresno County Rural Transit Agency (FCRTA)",
+  "route": "Coalinga Transit",
+  "name": "Coalinga Transit",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": null,
+    "first": "8 AM",
+    "last": "8 AM",
+    "breaks": [],
+    "from": null
+   },
+   {
+    "direction": null,
+    "first": "2:50 PM",
+    "last": "2:50 PM",
+    "breaks": [],
+    "from": null
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "8 AM",
+   "last": "2:50 PM",
+   "breaks": []
+  },
+  "branches": [],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=fresno-rural%3A%3A1011&day=Weekday",
+  "scheduleValidThrough": "2026-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-fresno-rural-2

```diff
- {
-  "agency": "Fresno County Rural Transit Agency (FCRTA)",
-  "route": "Huron Transit",
-  "name": "Huron Transit",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 210,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 210,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Huron",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Coalinga",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "11 AM",
-    "last": "4:18 PM",
-    "breaks": [
-     "11:37 AM–2:49 PM"
-    ],
-    "from": "Coalinga (Tractor Supply Co.)",
-    "lastAtLineStop": {
-     "stop": "Coalinga (I-5/HWY 198 Starbucks)",
-     "time": "4:37 PM"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "9 AM",
-    "last": "3:30 PM",
-    "breaks": [
-     "9:42 AM–12:52 PM",
-     "3:30 PM–3:52 PM"
-    ],
-    "from": "Huron (West American Bank)",
-    "lastAtLineStop": {
-     "stop": "Coalinga Regional Medical Center",
-     "time": "3:52 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "9 AM",
-   "last": "4:18 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Huron",
-    "from": "Coalinga (Tractor Supply Co.)",
-    "to": "Huron (Rhino Liquor Market)",
-    "stops": 8,
-    "trips": 3
-   },
-   {
-    "direction": "1",
-    "towards": "Coalinga",
-    "from": "Huron (West American Bank)",
-    "to": "Coalinga (Tractor Supply Co.)",
-    "stops": 8,
-    "trips": 3
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=fresno-rural%3A%3A1010&day=Weekday",
-  "scheduleValidThrough": "2026-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Fresno County Rural Transit Agency (FCRTA)",
+  "route": "Huron Transit",
+  "name": "Huron Transit",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 210,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 210,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Huron",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Coalinga",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "11 AM",
+    "last": "4:18 PM",
+    "breaks": [
+     "11:37 AM–2:49 PM"
+    ],
+    "from": "Coalinga (Tractor Supply Co.)",
+    "lastAtLineStop": {
+     "stop": "Coalinga (I-5/HWY 198 Starbucks)",
+     "time": "4:37 PM"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "9 AM",
+    "last": "3:30 PM",
+    "breaks": [
+     "9:42 AM–12:52 PM",
+     "3:30 PM–3:52 PM"
+    ],
+    "from": "Huron (West American Bank)",
+    "lastAtLineStop": {
+     "stop": "Coalinga Regional Medical Center",
+     "time": "3:52 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "9 AM",
+   "last": "4:18 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Huron",
+    "from": "Coalinga (Tractor Supply Co.)",
+    "to": "Huron (Rhino Liquor Market)",
+    "stops": 8,
+    "trips": 3
+   },
+   {
+    "direction": "1",
+    "towards": "Coalinga",
+    "from": "Huron (West American Bank)",
+    "to": "Coalinga (Tractor Supply Co.)",
+    "stops": 8,
+    "trips": 3
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=fresno-rural%3A%3A1010&day=Weekday",
+  "scheduleValidThrough": "2026-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2026.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-summit-stage-1

```diff
- {
-  "agency": "Summit Stage",
-  "route": "Blue River Commuter",
-  "name": "Blue River Commuter",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "every 53 min from 4:33 PM"
-       }
-      ],
-      "readAt": "Main & Broken Lance"
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "every 115 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:52 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Southbound",
-    "first": "5:47 AM",
-    "last": "10:45 PM",
-    "breaks": [
-     "6:55 AM–11:48 AM",
-     "11:55 AM–1:48 PM",
-     "1:55 PM–4:33 PM",
-     "6:25 PM–8:48 PM",
-     "10:45 PM–10:48 PM"
-    ],
-    "from": "Breckenridge Station",
-    "lastAtLineStop": {
-     "stop": "Main & Broken Lance",
-     "time": "10:48 PM"
-    }
-   },
-   {
-    "direction": "Northbound",
-    "first": "7 AM",
-    "last": "11:52 PM",
-    "breaks": [
-     "8:20 AM–1:13 PM",
-     "1:20 PM–3:13 PM",
-     "4:55 PM–6:43 PM",
-     "7:50 PM–10:13 PM"
-    ],
-    "from": "Blue River Quandary Road",
-    "lastAtLineStop": {
-     "stop": "Blue River Rd. NB",
-     "time": "11:55 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:47 AM",
-   "last": "11:52 PM",
-   "breaks": [
-    "8:20 AM–11:48 AM",
-    "11:55 AM–1:13 PM",
-    "1:55 PM–3:13 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Quandary",
-    "from": "Breckenridge Station",
-    "to": "Blue River Quandary Road",
-    "stops": 5,
-    "trips": 10
-   },
-   {
-    "direction": "1",
-    "towards": "Breckenridge",
-    "from": "Blue River Quandary Road",
-    "to": "Breckenridge Station",
-    "stops": 9,
-    "trips": 10
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Breckenridge Free Ride"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15693&day=Weekday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Summit Stage",
+  "route": "Blue River Commuter",
+  "name": "Blue River Commuter",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "every 53 min from 4:33 PM"
+       }
+      ],
+      "readAt": "Main & Broken Lance"
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "every 115 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:52 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Southbound",
+    "first": "5:47 AM",
+    "last": "10:45 PM",
+    "breaks": [
+     "6:55 AM–11:48 AM",
+     "11:55 AM–1:48 PM",
+     "1:55 PM–4:33 PM",
+     "6:25 PM–8:48 PM",
+     "10:45 PM–10:48 PM"
+    ],
+    "from": "Breckenridge Station",
+    "lastAtLineStop": {
+     "stop": "Main & Broken Lance",
+     "time": "10:48 PM"
+    }
+   },
+   {
+    "direction": "Northbound",
+    "first": "7 AM",
+    "last": "11:52 PM",
+    "breaks": [
+     "8:20 AM–1:13 PM",
+     "1:20 PM–3:13 PM",
+     "4:55 PM–6:43 PM",
+     "7:50 PM–10:13 PM"
+    ],
+    "from": "Blue River Quandary Road",
+    "lastAtLineStop": {
+     "stop": "Blue River Rd. NB",
+     "time": "11:55 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:47 AM",
+   "last": "11:52 PM",
+   "breaks": [
+    "8:20 AM–11:48 AM",
+    "11:55 AM–1:13 PM",
+    "1:55 PM–3:13 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Quandary",
+    "from": "Breckenridge Station",
+    "to": "Blue River Quandary Road",
+    "stops": 5,
+    "trips": 10
+   },
+   {
+    "direction": "1",
+    "towards": "Breckenridge",
+    "from": "Blue River Quandary Road",
+    "to": "Breckenridge Station",
+    "stops": 9,
+    "trips": 10
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Breckenridge Free Ride"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15693&day=Weekday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-summit-stage-2

```diff
- {
-  "agency": "Summit Stage",
-  "route": "Boreas Pass Loop",
-  "name": "Boreas Pass Loop",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 83,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 83 min, not by the trips that run: service starts or stops partway through it (the card: every 30 min from 7:11 AM; every 30 min from 7:23 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 83,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min from 7:11 AM"
-       }
-      ],
-      "readAt": "Illinois Gulch"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min from 7:23 AM"
-       }
-      ],
-      "readAt": "Lucky"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min until 6:11 PM"
-       }
-      ],
-      "readAt": "Illinois Gulch"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 30 min until 6:23 PM"
-       }
-      ],
-      "readAt": "Lucky"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Loop",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (4), but no regular frequency",
-    "meaning": "Of these 4, 2 end the night, the last boarding at 12:17 AM (after midnight), and 2 start the morning, in the 11 PM hour",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "7:05 AM",
-    "last": "12:05 AM (after midnight)",
-    "breaks": [],
-    "from": "Breckenridge Station",
-    "lastAtLineStop": {
-     "stop": "Illinois Gulch",
-     "time": "12:11 AM (after midnight)"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "7:17 AM",
-    "last": "12:17 AM (after midnight)",
-    "breaks": [],
-    "from": "Club House Road",
-    "lastAtLineStop": {
-     "stop": "Lucky",
-     "time": "12:23 AM (after midnight)"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:05 AM",
-   "last": "12:17 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Loop",
-    "from": "Breckenridge Station",
-    "to": "Club House Road",
-    "stops": 6,
-    "trips": 29
-   },
-   {
-    "direction": "1",
-    "towards": "Loop",
-    "from": "Club House Road",
-    "to": "Breckenridge Station",
-    "stops": 12,
-    "trips": 29
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Breckenridge Free Ride"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15695&day=Weekday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Summit Stage",
+  "route": "Boreas Pass Loop",
+  "name": "Boreas Pass Loop",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 83,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 83 min, not by the trips that run: service starts or stops partway through it (the card: every 30 min from 7:11 AM; every 30 min from 7:23 AM), and Atlas counts the wait to the edge of the period (6–9 AM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 83,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min from 7:11 AM"
+       }
+      ],
+      "readAt": "Illinois Gulch"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min from 7:23 AM"
+       }
+      ],
+      "readAt": "Lucky"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min until 6:11 PM"
+       }
+      ],
+      "readAt": "Illinois Gulch"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 30 min until 6:23 PM"
+       }
+      ],
+      "readAt": "Lucky"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Loop",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (4), but no regular frequency",
+    "meaning": "Of these 4, 2 end the night, the last boarding at 12:17 AM (after midnight), and 2 start the morning, in the 11 PM hour",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "7:05 AM",
+    "last": "12:05 AM (after midnight)",
+    "breaks": [],
+    "from": "Breckenridge Station",
+    "lastAtLineStop": {
+     "stop": "Illinois Gulch",
+     "time": "12:11 AM (after midnight)"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "7:17 AM",
+    "last": "12:17 AM (after midnight)",
+    "breaks": [],
+    "from": "Club House Road",
+    "lastAtLineStop": {
+     "stop": "Lucky",
+     "time": "12:23 AM (after midnight)"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:05 AM",
+   "last": "12:17 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Loop",
+    "from": "Breckenridge Station",
+    "to": "Club House Road",
+    "stops": 6,
+    "trips": 29
+   },
+   {
+    "direction": "1",
+    "towards": "Loop",
+    "from": "Club House Road",
+    "to": "Breckenridge Station",
+    "stops": 12,
+    "trips": 29
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Breckenridge Free Ride"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15695&day=Weekday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-summit-stage-1-sun

```diff
- {
-  "agency": "Summit Stage",
-  "route": "Blue River Commuter",
-  "name": "Blue River Commuter",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "every 53 min from 4:33 PM"
-       }
-      ],
-      "readAt": "Main & Broken Lance"
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "every 115 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Quandary",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Breckenridge",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:52 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Southbound",
-    "first": "5:47 AM",
-    "last": "10:45 PM",
-    "breaks": [
-     "6:55 AM–11:48 AM",
-     "11:55 AM–1:48 PM",
-     "1:55 PM–4:33 PM",
-     "6:25 PM–8:48 PM",
-     "10:45 PM–10:48 PM"
-    ],
-    "from": "Breckenridge Station",
-    "lastAtLineStop": {
-     "stop": "Main & Broken Lance",
-     "time": "10:48 PM"
-    }
-   },
-   {
-    "direction": "Northbound",
-    "first": "7 AM",
-    "last": "11:52 PM",
-    "breaks": [
-     "8:20 AM–1:13 PM",
-     "1:20 PM–3:13 PM",
-     "4:55 PM–6:43 PM",
-     "7:50 PM–10:13 PM"
-    ],
-    "from": "Blue River Quandary Road",
-    "lastAtLineStop": {
-     "stop": "Blue River Rd. NB",
-     "time": "11:55 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:47 AM",
-   "last": "11:52 PM",
-   "breaks": [
-    "8:20 AM–11:48 AM",
-    "11:55 AM–1:13 PM",
-    "1:55 PM–3:13 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Quandary",
-    "from": "Breckenridge Station",
-    "to": "Blue River Quandary Road",
-    "stops": 5,
-    "trips": 10
-   },
-   {
-    "direction": "1",
-    "towards": "Breckenridge",
-    "from": "Blue River Quandary Road",
-    "to": "Breckenridge Station",
-    "stops": 9,
-    "trips": 10
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Breckenridge Free Ride"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15693&day=Sunday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Summit Stage",
+  "route": "Blue River Commuter",
+  "name": "Blue River Commuter",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "every 53 min from 4:33 PM"
+       }
+      ],
+      "readAt": "Main & Broken Lance"
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "every 115 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Quandary",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Breckenridge",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:52 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Southbound",
+    "first": "5:47 AM",
+    "last": "10:45 PM",
+    "breaks": [
+     "6:55 AM–11:48 AM",
+     "11:55 AM–1:48 PM",
+     "1:55 PM–4:33 PM",
+     "6:25 PM–8:48 PM",
+     "10:45 PM–10:48 PM"
+    ],
+    "from": "Breckenridge Station",
+    "lastAtLineStop": {
+     "stop": "Main & Broken Lance",
+     "time": "10:48 PM"
+    }
+   },
+   {
+    "direction": "Northbound",
+    "first": "7 AM",
+    "last": "11:52 PM",
+    "breaks": [
+     "8:20 AM–1:13 PM",
+     "1:20 PM–3:13 PM",
+     "4:55 PM–6:43 PM",
+     "7:50 PM–10:13 PM"
+    ],
+    "from": "Blue River Quandary Road",
+    "lastAtLineStop": {
+     "stop": "Blue River Rd. NB",
+     "time": "11:55 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:47 AM",
+   "last": "11:52 PM",
+   "breaks": [
+    "8:20 AM–11:48 AM",
+    "11:55 AM–1:13 PM",
+    "1:55 PM–3:13 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Quandary",
+    "from": "Breckenridge Station",
+    "to": "Blue River Quandary Road",
+    "stops": 5,
+    "trips": 10
+   },
+   {
+    "direction": "1",
+    "towards": "Breckenridge",
+    "from": "Blue River Quandary Road",
+    "to": "Breckenridge Station",
+    "stops": 9,
+    "trips": 10
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Breckenridge Free Ride"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Summit Stage, with a stop within 400 m of one of this route's stops. When the question names a place rather than Summit Stage, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=summit-stage%3A%3A15693&day=Sunday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-whistler-1

```diff
- {
-  "agency": "BC Transit (Whistler)",
-  "route": "4",
-  "name": "4 — Marketplace Shuttle Free Service",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 8,
-    "shown": "every 8 min from 6:31 AM",
-    "filter": {
-     "wait": 8,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 8 min from 6:31 AM"
-       }
-      ],
-      "readAt": "Main St - Marketplace"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 12,
-    "shown": "every 12 min",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 12 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 111,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 111 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:09 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 111,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 15 min until 9:09 PM"
-       }
-      ],
-      "readAt": "Main St - Marketplace"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:28 AM",
-   "last": "9:06 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "1",
-    "towards": "Marketplace - Free Shuttle",
-    "from": "Gondola Transit Exch Bay 4",
-    "to": "Blackcomb Way at Olympic Plaza",
-    "stops": 6,
-    "trips": 78
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A4-WHI&day=Weekday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "BC Transit (Whistler)",
+  "route": "4",
+  "name": "4 — Marketplace Shuttle Free Service",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 8,
+    "shown": "every 8 min from 6:31 AM",
+    "filter": {
+     "wait": 8,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 8 min from 6:31 AM"
+       }
+      ],
+      "readAt": "Main St - Marketplace"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 12,
+    "shown": "every 12 min",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 12 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 111,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 111 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:09 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 111,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 15 min until 9:09 PM"
+       }
+      ],
+      "readAt": "Main St - Marketplace"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:28 AM",
+   "last": "9:06 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "1",
+    "towards": "Marketplace - Free Shuttle",
+    "from": "Gondola Transit Exch Bay 4",
+    "to": "Blackcomb Way at Olympic Plaza",
+    "stops": 6,
+    "trips": 78
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A4-WHI&day=Weekday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-whistler-2

```diff
- {
-  "agency": "BC Transit (Whistler)",
-  "route": "5",
-  "name": "5 — Upper Village/Benchlands Shuttle Free Service",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 8,
-    "shown": "every 8 min from 6:25 AM",
-    "filter": {
-     "wait": 8,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Upper Vlg - Benchlands - Free Shuttle",
-        "value": "every 8 min from 6:25 AM"
-       }
-      ],
-      "readAt": "Blackcomb Way at Lost Lake Rd"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 9 min until 10:03 AM, then every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Upper Vlg - Benchlands - Free Shuttle",
-        "value": "every 9 min until 10:03 AM, then every 15 min"
-       }
-      ],
-      "readAt": "Blackcomb Way at Lost Lake Rd"
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 8,
-    "shown": "every 8 min",
-    "filter": {
-     "wait": 8,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Upper Vlg - Benchlands - Free Shuttle",
-        "value": "every 8 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Upper Vlg - Benchlands - Free Shuttle",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 30,
-    "shown": "every 15 min until 12:50 AM, then every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Upper Vlg - Benchlands - Free Shuttle",
-        "value": "every 15 min until 12:50 AM, then every 30 min"
-       }
-      ],
-      "readAt": "Blackcomb Way at Lost Lake Rd"
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:20 AM",
-   "last": "1:31 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Upper Vlg - Benchlands - Free Shuttle",
-    "from": "Gondola Transit Exch Bay 5",
-    "to": "Blackcomb Way - Upper Village",
-    "stops": 23,
-    "trips": 94
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A5-WHI&day=Weekday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "BC Transit (Whistler)",
+  "route": "5",
+  "name": "5 — Upper Village/Benchlands Shuttle Free Service",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 8,
+    "shown": "every 8 min from 6:25 AM",
+    "filter": {
+     "wait": 8,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Upper Vlg - Benchlands - Free Shuttle",
+        "value": "every 8 min from 6:25 AM"
+       }
+      ],
+      "readAt": "Blackcomb Way at Lost Lake Rd"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 9 min until 10:03 AM, then every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Upper Vlg - Benchlands - Free Shuttle",
+        "value": "every 9 min until 10:03 AM, then every 15 min"
+       }
+      ],
+      "readAt": "Blackcomb Way at Lost Lake Rd"
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 8,
+    "shown": "every 8 min",
+    "filter": {
+     "wait": 8,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Upper Vlg - Benchlands - Free Shuttle",
+        "value": "every 8 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Upper Vlg - Benchlands - Free Shuttle",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 30,
+    "shown": "every 15 min until 12:50 AM, then every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Upper Vlg - Benchlands - Free Shuttle",
+        "value": "every 15 min until 12:50 AM, then every 30 min"
+       }
+      ],
+      "readAt": "Blackcomb Way at Lost Lake Rd"
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:20 AM",
+   "last": "1:31 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Upper Vlg - Benchlands - Free Shuttle",
+    "from": "Gondola Transit Exch Bay 5",
+    "to": "Blackcomb Way - Upper Village",
+    "stops": 23,
+    "trips": 94
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A5-WHI&day=Weekday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-whistler-1-sun

```diff
- {
-  "agency": "BC Transit (Whistler)",
-  "route": "4",
-  "name": "4 — Marketplace Shuttle Free Service",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 8,
-    "shown": "every 8 min from 6:31 AM",
-    "filter": {
-     "wait": 8,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 8 min from 6:31 AM"
-       }
-      ],
-      "readAt": "Main St - Marketplace"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 12,
-    "shown": "every 12 min",
-    "filter": {
-     "wait": 12,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 12 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 10,
-    "shown": "every 10 min",
-    "filter": {
-     "wait": 10,
-     "keptAt": 10
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 10 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 111,
-    "shown": "Irregular",
-    "meaning": "Atlas grades this part of the day as every 111 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:09 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
-    "filter": {
-     "wait": 111,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Marketplace - Free Shuttle",
-        "value": "every 15 min until 9:09 PM"
-       }
-      ],
-      "readAt": "Main St - Marketplace"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:28 AM",
-   "last": "9:06 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "1",
-    "towards": "Marketplace - Free Shuttle",
-    "from": "Gondola Transit Exch Bay 4",
-    "to": "Blackcomb Way at Olympic Plaza",
-    "stops": 6,
-    "trips": 78
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A4-WHI&day=Sunday",
-  "scheduleValidThrough": "2027-04-17",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "BC Transit (Whistler)",
+  "route": "4",
+  "name": "4 — Marketplace Shuttle Free Service",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 8,
+    "shown": "every 8 min from 6:31 AM",
+    "filter": {
+     "wait": 8,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 8 min from 6:31 AM"
+       }
+      ],
+      "readAt": "Main St - Marketplace"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 12,
+    "shown": "every 12 min",
+    "filter": {
+     "wait": 12,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 12 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 10,
+    "shown": "every 10 min",
+    "filter": {
+     "wait": 10,
+     "keptAt": 10
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 10 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 111,
+    "shown": "Irregular",
+    "meaning": "Atlas grades this part of the day as every 111 min, not by the trips that run: service starts or stops partway through it (the card: every 15 min until 9:09 PM), and Atlas counts the wait to the edge of the period (7–11 PM). This is Atlas's rule, not a data error.",
+    "filter": {
+     "wait": 111,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Marketplace - Free Shuttle",
+        "value": "every 15 min until 9:09 PM"
+       }
+      ],
+      "readAt": "Main St - Marketplace"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:28 AM",
+   "last": "9:06 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "1",
+    "towards": "Marketplace - Free Shuttle",
+    "from": "Gondola Transit Exch Bay 4",
+    "to": "Blackcomb Way at Olympic Plaza",
+    "stops": 6,
+    "trips": 78
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=whistler%3A%3A4-WHI&day=Sunday",
+  "scheduleValidThrough": "2027-04-17",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 17, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "Schedules provided by BC Transit (Whistler) under the [BC Transit Open Data Terms of Use](https://www.bctransit.com/open-data/terms-of-use).",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-steamboat-springs-1

```diff
- {
-  "agency": "Steamboat Springs Transit (SST)",
-  "route": "Blue Line",
-  "name": "Blue Line",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "some trips (6), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min from 7:45 AM"
-       }
-      ],
-      "readAt": "The Flour Mill"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (9), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min until 8:54 PM"
-       }
-      ],
-      "readAt": "Dream Island"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min until 8 PM"
-       }
-      ],
-      "readAt": "The Flour Mill"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "8:18 AM",
-    "last": "8:33 PM",
-    "breaks": [],
-    "from": "Gondola Transit Center",
-    "lastAtLineStop": {
-     "stop": "Dream Island",
-     "time": "8:54 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "7:38 AM",
-    "last": "7:53 PM",
-    "breaks": [],
-    "from": "Stockbridge",
-    "lastAtLineStop": {
-     "stop": "The Flour Mill",
-     "time": "8 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:38 AM",
-   "last": "8:33 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Downtown & West Steamboat Springs",
-    "from": "Gondola Transit Center",
-    "to": "Stockbridge",
-    "stops": 33,
-    "trips": 50
-   },
-   {
-    "direction": "1",
-    "towards": "Gondola Transit Center",
-    "from": "Stockbridge",
-    "to": "Gondola Transit Center",
-    "stops": 17,
-    "trips": 50
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A77221&day=Weekday",
-  "scheduleValidThrough": "2027-04-11",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Steamboat Springs Transit (SST)",
+  "route": "Blue Line",
+  "name": "Blue Line",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "some trips (6), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min from 7:45 AM"
+       }
+      ],
+      "readAt": "The Flour Mill"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (9), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min until 8:54 PM"
+       }
+      ],
+      "readAt": "Dream Island"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min until 8 PM"
+       }
+      ],
+      "readAt": "The Flour Mill"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "8:18 AM",
+    "last": "8:33 PM",
+    "breaks": [],
+    "from": "Gondola Transit Center",
+    "lastAtLineStop": {
+     "stop": "Dream Island",
+     "time": "8:54 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "7:38 AM",
+    "last": "7:53 PM",
+    "breaks": [],
+    "from": "Stockbridge",
+    "lastAtLineStop": {
+     "stop": "The Flour Mill",
+     "time": "8 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:38 AM",
+   "last": "8:33 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Downtown & West Steamboat Springs",
+    "from": "Gondola Transit Center",
+    "to": "Stockbridge",
+    "stops": 33,
+    "trips": 50
+   },
+   {
+    "direction": "1",
+    "towards": "Gondola Transit Center",
+    "from": "Stockbridge",
+    "to": "Gondola Transit Center",
+    "stops": 17,
+    "trips": 50
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A77221&day=Weekday",
+  "scheduleValidThrough": "2027-04-11",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-steamboat-springs-2

```diff
- {
-  "agency": "Steamboat Springs Transit (SST)",
-  "route": "Green Line",
-  "name": "Green Line",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "some trips (5), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hotels & Condominiums",
-        "value": "every 15 min from 7:58 AM"
-       }
-      ],
-      "readAt": "Mustang Run"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hotels & Condominiums",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hotels & Condominiums",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (5), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Hotels & Condominiums",
-        "value": "every 15 min until 8:13 PM"
-       }
-      ],
-      "readAt": "Mustang Run"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:50 AM",
-   "last": "8:05 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Hotels & Condominiums",
-    "from": "Ski Times Square",
-    "to": "Gondola Transit Center",
-    "stops": 20,
-    "trips": 50
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A74382&day=Weekday",
-  "scheduleValidThrough": "2027-04-11",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Steamboat Springs Transit (SST)",
+  "route": "Green Line",
+  "name": "Green Line",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "some trips (5), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hotels & Condominiums",
+        "value": "every 15 min from 7:58 AM"
+       }
+      ],
+      "readAt": "Mustang Run"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hotels & Condominiums",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hotels & Condominiums",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (5), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Hotels & Condominiums",
+        "value": "every 15 min until 8:13 PM"
+       }
+      ],
+      "readAt": "Mustang Run"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:50 AM",
+   "last": "8:05 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Hotels & Condominiums",
+    "from": "Ski Times Square",
+    "to": "Gondola Transit Center",
+    "stops": 20,
+    "trips": 50
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A74382&day=Weekday",
+  "scheduleValidThrough": "2027-04-11",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-steamboat-springs-1-sun

```diff
- {
-  "agency": "Steamboat Springs Transit (SST)",
-  "route": "Blue Line",
-  "name": "Blue Line",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "some trips (6), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min from 7:45 AM"
-       }
-      ],
-      "readAt": "The Flour Mill"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (9), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Downtown & West Steamboat Springs",
-        "value": "every 15 min until 8:54 PM"
-       }
-      ],
-      "readAt": "Dream Island"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Gondola Transit Center",
-        "value": "every 15 min until 8 PM"
-       }
-      ],
-      "readAt": "The Flour Mill"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "8:18 AM",
-    "last": "8:33 PM",
-    "breaks": [],
-    "from": "Gondola Transit Center",
-    "lastAtLineStop": {
-     "stop": "Dream Island",
-     "time": "8:54 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "7:38 AM",
-    "last": "7:53 PM",
-    "breaks": [],
-    "from": "Stockbridge",
-    "lastAtLineStop": {
-     "stop": "The Flour Mill",
-     "time": "8 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:38 AM",
-   "last": "8:33 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Downtown & West Steamboat Springs",
-    "from": "Gondola Transit Center",
-    "to": "Stockbridge",
-    "stops": 33,
-    "trips": 50
-   },
-   {
-    "direction": "1",
-    "towards": "Gondola Transit Center",
-    "from": "Stockbridge",
-    "to": "Gondola Transit Center",
-    "stops": 17,
-    "trips": 50
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A77221&day=Sunday",
-  "scheduleValidThrough": "2027-04-11",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Steamboat Springs Transit (SST)",
+  "route": "Blue Line",
+  "name": "Blue Line",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "some trips (6), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min from 7:45 AM"
+       }
+      ],
+      "readAt": "The Flour Mill"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (9), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Downtown & West Steamboat Springs",
+        "value": "every 15 min until 8:54 PM"
+       }
+      ],
+      "readAt": "Dream Island"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Gondola Transit Center",
+        "value": "every 15 min until 8 PM"
+       }
+      ],
+      "readAt": "The Flour Mill"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "8:18 AM",
+    "last": "8:33 PM",
+    "breaks": [],
+    "from": "Gondola Transit Center",
+    "lastAtLineStop": {
+     "stop": "Dream Island",
+     "time": "8:54 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "7:38 AM",
+    "last": "7:53 PM",
+    "breaks": [],
+    "from": "Stockbridge",
+    "lastAtLineStop": {
+     "stop": "The Flour Mill",
+     "time": "8 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:38 AM",
+   "last": "8:33 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Downtown & West Steamboat Springs",
+    "from": "Gondola Transit Center",
+    "to": "Stockbridge",
+    "stops": 33,
+    "trips": 50
+   },
+   {
+    "direction": "1",
+    "towards": "Gondola Transit Center",
+    "from": "Stockbridge",
+    "to": "Gondola Transit Center",
+    "stops": 17,
+    "trips": 50
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=steamboat-springs%3A%3A77221&day=Sunday",
+  "scheduleValidThrough": "2027-04-11",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 11, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-breck-free-ride-1

```diff
- {
-  "agency": "Breckenridge Free Ride",
-  "route": "Hwy 9 and Vista Verde",
-  "name": "Hwy 9 and Vista Verde — Green Route",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (3), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "6:09 AM",
-    "last": "11:30 PM",
-    "breaks": [],
-    "from": "Breckenridge Station",
-    "lastAtLineStop": {
-     "stop": "Golf Course",
-     "time": "11:39 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "6:13 AM",
-    "last": "11:43 PM",
-    "breaks": [],
-    "from": "CBS",
-    "lastAtLineStop": {
-     "stop": "Sol Center",
-     "time": "11:46 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:09 AM",
-   "last": "11:43 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Green/Verde",
-    "from": "Breckenridge Station",
-    "to": "CBS",
-    "stops": 9,
-    "trips": 36
-   },
-   {
-    "direction": "1",
-    "towards": "Southbound",
-    "from": "CBS",
-    "to": "Breckenridge Station",
-    "stops": 7,
-    "trips": 36
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Summit Stage"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A5900&day=Weekday",
-  "scheduleValidThrough": "2027-04-04",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Breckenridge Free Ride",
+  "route": "Hwy 9 and Vista Verde",
+  "name": "Hwy 9 and Vista Verde — Green Route",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (3), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "6:09 AM",
+    "last": "11:30 PM",
+    "breaks": [],
+    "from": "Breckenridge Station",
+    "lastAtLineStop": {
+     "stop": "Golf Course",
+     "time": "11:39 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "6:13 AM",
+    "last": "11:43 PM",
+    "breaks": [],
+    "from": "CBS",
+    "lastAtLineStop": {
+     "stop": "Sol Center",
+     "time": "11:46 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:09 AM",
+   "last": "11:43 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Green/Verde",
+    "from": "Breckenridge Station",
+    "to": "CBS",
+    "stops": 9,
+    "trips": 36
+   },
+   {
+    "direction": "1",
+    "towards": "Southbound",
+    "from": "CBS",
+    "to": "Breckenridge Station",
+    "stops": 7,
+    "trips": 36
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Summit Stage"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A5900&day=Weekday",
+  "scheduleValidThrough": "2027-04-04",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-breck-free-ride-2

```diff
- {
-  "agency": "Breckenridge Free Ride",
-  "route": "Loop",
-  "name": "Loop — Gray Route",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "Loop",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 15
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "Loop",
-        "value": "every 15 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 15 min until 5:53 PM, then every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "Loop",
-        "value": "every 15 min until 5:53 PM, then every 30 min"
-       }
-      ],
-      "readAt": "Flintstone Lane"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "Loop",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:10 AM",
-   "last": "11:24 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Loop",
-    "from": "Continental Court",
-    "to": "Fraction Road",
-    "stops": 43,
-    "trips": 60
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Summit Stage"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A3500&day=Weekday",
-  "scheduleValidThrough": "2027-04-04",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Breckenridge Free Ride",
+  "route": "Loop",
+  "name": "Loop — Gray Route",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "Loop",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 15
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "Loop",
+        "value": "every 15 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 15 min until 5:53 PM, then every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "Loop",
+        "value": "every 15 min until 5:53 PM, then every 30 min"
+       }
+      ],
+      "readAt": "Flintstone Lane"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "Loop",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:10 AM",
+   "last": "11:24 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Loop",
+    "from": "Continental Court",
+    "to": "Fraction Road",
+    "stops": 43,
+    "trips": 60
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Summit Stage"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A3500&day=Weekday",
+  "scheduleValidThrough": "2027-04-04",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-breck-free-ride-1-sun

```diff
- {
-  "agency": "Breckenridge Free Ride",
-  "route": "Hwy 9 and Vista Verde",
-  "name": "Hwy 9 and Vista Verde — Green Route",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Green/Verde",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "Southbound",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (3), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "6:09 AM",
-    "last": "11:30 PM",
-    "breaks": [],
-    "from": "Breckenridge Station",
-    "lastAtLineStop": {
-     "stop": "Golf Course",
-     "time": "11:39 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "6:13 AM",
-    "last": "11:43 PM",
-    "breaks": [],
-    "from": "CBS",
-    "lastAtLineStop": {
-     "stop": "Sol Center",
-     "time": "11:46 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:09 AM",
-   "last": "11:43 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Green/Verde",
-    "from": "Breckenridge Station",
-    "to": "CBS",
-    "stops": 9,
-    "trips": 36
-   },
-   {
-    "direction": "1",
-    "towards": "Southbound",
-    "from": "CBS",
-    "to": "Breckenridge Station",
-    "stops": 7,
-    "trips": 36
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "otherAgenciesAlong": [
-   "Summit Stage"
-  ],
-  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
-  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A5900&day=Sunday",
-  "scheduleValidThrough": "2027-04-04",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Breckenridge Free Ride",
+  "route": "Hwy 9 and Vista Verde",
+  "name": "Hwy 9 and Vista Verde — Green Route",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Green/Verde",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "Southbound",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (3), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "6:09 AM",
+    "last": "11:30 PM",
+    "breaks": [],
+    "from": "Breckenridge Station",
+    "lastAtLineStop": {
+     "stop": "Golf Course",
+     "time": "11:39 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "6:13 AM",
+    "last": "11:43 PM",
+    "breaks": [],
+    "from": "CBS",
+    "lastAtLineStop": {
+     "stop": "Sol Center",
+     "time": "11:46 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:09 AM",
+   "last": "11:43 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Green/Verde",
+    "from": "Breckenridge Station",
+    "to": "CBS",
+    "stops": 9,
+    "trips": 36
+   },
+   {
+    "direction": "1",
+    "towards": "Southbound",
+    "from": "CBS",
+    "to": "Breckenridge Station",
+    "stops": 7,
+    "trips": 36
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "otherAgenciesAlong": [
+   "Summit Stage"
+  ],
+  "otherAgenciesAlongNote": "Other agencies Atlas lists apart from Breckenridge Free Ride, with a stop within 400 m of one of this route's stops. When the question names a place rather than Breckenridge Free Ride, name them: they serve the same area.",
+  "mapLink": "https://www.transitatlas.fyi/?route=breck-free-ride%3A%3A5900&day=Sunday",
+  "scheduleValidThrough": "2027-04-04",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 4, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-vail-transit-1

```diff
- {
-  "agency": "Vail Transit",
-  "route": "EV",
-  "name": "EV — East Vail",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 60,
-    "shown": "every 20 min until 8:18 PM, then every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min until 8:18 PM, then every 60 min"
-       }
-      ],
-      "readAt": "Meadow Drive"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6 AM",
-   "last": "2 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Vail Transportation Center",
-    "from": "Ford Park - Eastbound",
-    "to": "Vail Transportation Center",
-    "stops": 28,
-    "trips": 48
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5307&day=Weekday",
-  "scheduleValidThrough": "2027-04-18",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Vail Transit",
+  "route": "EV",
+  "name": "EV — East Vail",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 60,
+    "shown": "every 20 min until 8:18 PM, then every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min until 8:18 PM, then every 60 min"
+       }
+      ],
+      "readAt": "Meadow Drive"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6 AM",
+   "last": "2 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Vail Transportation Center",
+    "from": "Ford Park - Eastbound",
+    "to": "Vail Transportation Center",
+    "stops": 28,
+    "trips": 48
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5307&day=Weekday",
+  "scheduleValidThrough": "2027-04-18",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-vail-transit-2

```diff
- {
-  "agency": "Vail Transit",
-  "route": "GC",
-  "name": "GC — Golf Course",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 78,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 78,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Clubhouse",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Clubhouse",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Clubhouse",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 120,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 120,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Clubhouse",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:10 AM",
-   "last": "10:40 PM",
-   "breaks": [
-    "8:48 PM–10:40 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Clubhouse",
-    "from": "Hanson Ranch Road",
-    "to": "Vail Transportation Center",
-    "stops": 18,
-    "trips": 15
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5308&day=Weekday",
-  "scheduleValidThrough": "2027-04-18",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Vail Transit",
+  "route": "GC",
+  "name": "GC — Golf Course",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 78,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 78,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Clubhouse",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Clubhouse",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Clubhouse",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 120,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 120,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Clubhouse",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:10 AM",
+   "last": "10:40 PM",
+   "breaks": [
+    "8:48 PM–10:40 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Clubhouse",
+    "from": "Hanson Ranch Road",
+    "to": "Vail Transportation Center",
+    "stops": 18,
+    "trips": 15
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5308&day=Weekday",
+  "scheduleValidThrough": "2027-04-18",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-vail-transit-1-sun

```diff
- {
-  "agency": "Vail Transit",
-  "route": "EV",
-  "name": "EV — East Vail",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 60,
-    "shown": "every 20 min until 8:18 PM, then every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 20 min until 8:18 PM, then every 60 min"
-       }
-      ],
-      "readAt": "Meadow Drive"
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Vail Transportation Center",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6 AM",
-   "last": "2 AM (after midnight)",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Vail Transportation Center",
-    "from": "Ford Park - Eastbound",
-    "to": "Vail Transportation Center",
-    "stops": 28,
-    "trips": 48
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5307&day=Sunday",
-  "scheduleValidThrough": "2027-04-18",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Vail Transit",
+  "route": "EV",
+  "name": "EV — East Vail",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 60,
+    "shown": "every 20 min until 8:18 PM, then every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 20 min until 8:18 PM, then every 60 min"
+       }
+      ],
+      "readAt": "Meadow Drive"
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Vail Transportation Center",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6 AM",
+   "last": "2 AM (after midnight)",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Vail Transportation Center",
+    "from": "Ford Park - Eastbound",
+    "to": "Vail Transportation Center",
+    "stops": 28,
+    "trips": 48
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=vail-transit%3A%3A5307&day=Sunday",
+  "scheduleValidThrough": "2027-04-18",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until April 18, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-bc-ferries-1

```diff
- {
-  "agency": "BC Ferries",
-  "route": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
-  "name": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
-  "mode": "Ferry",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 90,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 90,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 90,
-    "shown": "every 70–90 min",
-    "meaning": "every 70 min on the busiest part of the route, every 90 min on the quietest part",
-    "filter": {
-     "wait": 90,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "every 70 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "every 90 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 180,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "7 AM",
-    "last": "10 PM",
-    "breaks": [
-     "1:50 PM–3:50 PM",
-     "5:50 PM–7:20 PM",
-     "10 PM–10:20 PM"
-    ],
-    "from": "Alliford Bay (Moresby Island)",
-    "lastAtLineStop": {
-     "stop": "Skidegate (Graham Island)",
-     "time": "10:20 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "7:30 AM",
-    "last": "10:30 PM",
-    "breaks": [
-     "9:50 AM–11:20 AM",
-     "2:20 PM–4:20 PM",
-     "10:30 PM–10:50 PM"
-    ],
-    "from": "Skidegate (Graham Island) Ferry Terminal",
-    "lastAtLineStop": {
-     "stop": "Alliford Bay (Moresby Island)",
-     "time": "10:50 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "10:30 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Skidegate (Graham Island)",
-    "from": "Alliford Bay (Moresby Island)",
-    "to": "Skidegate (Graham Island)",
-    "stops": 2,
-    "trips": 12
-   },
-   {
-    "direction": "1",
-    "towards": "Alliford Bay (Moresby Island)",
-    "from": "Skidegate (Graham Island) Ferry Terminal",
-    "to": "Alliford Bay (Moresby Island)",
-    "stops": 2,
-    "trips": 12
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12442&day=Weekday",
-  "scheduleValidThrough": "2027-05-06",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "BC Ferries",
+  "route": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
+  "name": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
+  "mode": "Ferry",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 90,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 90,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 90,
+    "shown": "every 70–90 min",
+    "meaning": "every 70 min on the busiest part of the route, every 90 min on the quietest part",
+    "filter": {
+     "wait": 90,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "every 70 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "every 90 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 180,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "7 AM",
+    "last": "10 PM",
+    "breaks": [
+     "1:50 PM–3:50 PM",
+     "5:50 PM–7:20 PM",
+     "10 PM–10:20 PM"
+    ],
+    "from": "Alliford Bay (Moresby Island)",
+    "lastAtLineStop": {
+     "stop": "Skidegate (Graham Island)",
+     "time": "10:20 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "7:30 AM",
+    "last": "10:30 PM",
+    "breaks": [
+     "9:50 AM–11:20 AM",
+     "2:20 PM–4:20 PM",
+     "10:30 PM–10:50 PM"
+    ],
+    "from": "Skidegate (Graham Island) Ferry Terminal",
+    "lastAtLineStop": {
+     "stop": "Alliford Bay (Moresby Island)",
+     "time": "10:50 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "10:30 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Skidegate (Graham Island)",
+    "from": "Alliford Bay (Moresby Island)",
+    "to": "Skidegate (Graham Island)",
+    "stops": 2,
+    "trips": 12
+   },
+   {
+    "direction": "1",
+    "towards": "Alliford Bay (Moresby Island)",
+    "from": "Skidegate (Graham Island) Ferry Terminal",
+    "to": "Alliford Bay (Moresby Island)",
+    "stops": 2,
+    "trips": 12
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12442&day=Weekday",
+  "scheduleValidThrough": "2027-05-06",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-bc-ferries-2

```diff
- {
-  "agency": "BC Ferries",
-  "route": "Bowen Island - Vancouver (Snug Cove-Horseshoe Bay)",
-  "name": "Bowen Island - Vancouver (Snug Cove-Horseshoe Bay)",
-  "mode": "Ferry",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 75,
-    "shown": "every 75 min",
-    "filter": {
-     "wait": 75,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Bowen Island (Snug Cove)",
-        "value": "every 75 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Horseshoe Bay (Vancouver)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 85,
-    "shown": "every 80–85 min",
-    "meaning": "every 80 min on the busiest part of the route, every 85 min on the quietest part",
-    "filter": {
-     "wait": 85,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Horseshoe Bay (Vancouver)",
-        "value": "every 80 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Bowen Island (Snug Cove)",
-        "value": "every 85 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 85,
-    "shown": "every 85 min",
-    "filter": {
-     "wait": 85,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Bowen Island (Snug Cove)",
-        "value": "every 85 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Horseshoe Bay (Vancouver)",
-        "value": "every 85 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 70,
-    "shown": "every 70 min",
-    "filter": {
-     "wait": 70,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Horseshoe Bay (Vancouver)",
-        "value": "every 70 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Bowen Island (Snug Cove)",
-        "value": "every 70 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (1), but no regular frequency",
-    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:30 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Eastbound",
-    "first": "5:15 AM",
-    "last": "11:30 PM",
-    "breaks": [
-     "7:50 AM–9:05 AM",
-     "12:55 PM–2:15 PM",
-     "3:35 PM–5 PM"
-    ],
-    "from": "Bowen Island (Snug Cove) Ferry Terminal",
-    "lastAtLineStop": {
-     "stop": "Horseshoe Bay (Vancouver)",
-     "time": "11:50 PM"
-    }
-   },
-   {
-    "direction": "Westbound",
-    "first": "5:45 AM",
-    "last": "11 PM",
-    "breaks": [
-     "10:55 AM–12:15 PM",
-     "2:55 PM–4:15 PM",
-     "6:55 PM–8:10 PM"
-    ],
-    "from": "Horseshoe Bay (Vancouver) Ferry Terminal",
-    "lastAtLineStop": {
-     "stop": "Bowen Island (Snug Cove)",
-     "time": "11:20 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:15 AM",
-   "last": "11:30 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Horseshoe Bay (Vancouver)",
-    "from": "Bowen Island (Snug Cove) Ferry Terminal",
-    "to": "Horseshoe Bay (Vancouver)",
-    "stops": 2,
-    "trips": 16
-   },
-   {
-    "direction": "1",
-    "towards": "Bowen Island (Snug Cove)",
-    "from": "Horseshoe Bay (Vancouver) Ferry Terminal",
-    "to": "Bowen Island (Snug Cove) Ferry Terminal",
-    "stops": 2,
-    "trips": 15
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12400&day=Weekday",
-  "scheduleValidThrough": "2027-05-06",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "BC Ferries",
+  "route": "Bowen Island - Vancouver (Snug Cove-Horseshoe Bay)",
+  "name": "Bowen Island - Vancouver (Snug Cove-Horseshoe Bay)",
+  "mode": "Ferry",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 75,
+    "shown": "every 75 min",
+    "filter": {
+     "wait": 75,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Bowen Island (Snug Cove)",
+        "value": "every 75 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Horseshoe Bay (Vancouver)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 85,
+    "shown": "every 80–85 min",
+    "meaning": "every 80 min on the busiest part of the route, every 85 min on the quietest part",
+    "filter": {
+     "wait": 85,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Horseshoe Bay (Vancouver)",
+        "value": "every 80 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Bowen Island (Snug Cove)",
+        "value": "every 85 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 85,
+    "shown": "every 85 min",
+    "filter": {
+     "wait": 85,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Bowen Island (Snug Cove)",
+        "value": "every 85 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Horseshoe Bay (Vancouver)",
+        "value": "every 85 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 70,
+    "shown": "every 70 min",
+    "filter": {
+     "wait": 70,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Horseshoe Bay (Vancouver)",
+        "value": "every 70 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Bowen Island (Snug Cove)",
+        "value": "every 70 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (1), but no regular frequency",
+    "meaning": "All 1 start the morning, in the 5 AM hour; the night's last boarding is at 11:30 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Eastbound",
+    "first": "5:15 AM",
+    "last": "11:30 PM",
+    "breaks": [
+     "7:50 AM–9:05 AM",
+     "12:55 PM–2:15 PM",
+     "3:35 PM–5 PM"
+    ],
+    "from": "Bowen Island (Snug Cove) Ferry Terminal",
+    "lastAtLineStop": {
+     "stop": "Horseshoe Bay (Vancouver)",
+     "time": "11:50 PM"
+    }
+   },
+   {
+    "direction": "Westbound",
+    "first": "5:45 AM",
+    "last": "11 PM",
+    "breaks": [
+     "10:55 AM–12:15 PM",
+     "2:55 PM–4:15 PM",
+     "6:55 PM–8:10 PM"
+    ],
+    "from": "Horseshoe Bay (Vancouver) Ferry Terminal",
+    "lastAtLineStop": {
+     "stop": "Bowen Island (Snug Cove)",
+     "time": "11:20 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:15 AM",
+   "last": "11:30 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Horseshoe Bay (Vancouver)",
+    "from": "Bowen Island (Snug Cove) Ferry Terminal",
+    "to": "Horseshoe Bay (Vancouver)",
+    "stops": 2,
+    "trips": 16
+   },
+   {
+    "direction": "1",
+    "towards": "Bowen Island (Snug Cove)",
+    "from": "Horseshoe Bay (Vancouver) Ferry Terminal",
+    "to": "Bowen Island (Snug Cove) Ferry Terminal",
+    "stops": 2,
+    "trips": 15
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12400&day=Weekday",
+  "scheduleValidThrough": "2027-05-06",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-bc-ferries-1-sun

```diff
- {
-  "agency": "BC Ferries",
-  "route": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
-  "name": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
-  "mode": "Ferry",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 90,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 90,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 90,
-    "shown": "every 70–90 min",
-    "meaning": "every 70 min on the busiest part of the route, every 90 min on the quietest part",
-    "filter": {
-     "wait": 90,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "every 70 min"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "every 90 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 180,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Northbound",
-      "lines": [
-       {
-        "label": "to Skidegate (Graham Island)",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Southbound",
-      "lines": [
-       {
-        "label": "to Alliford Bay (Moresby Island)",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Northbound",
-    "first": "7 AM",
-    "last": "10 PM",
-    "breaks": [
-     "1:50 PM–3:50 PM",
-     "5:50 PM–7:20 PM",
-     "10 PM–10:20 PM"
-    ],
-    "from": "Alliford Bay (Moresby Island)",
-    "lastAtLineStop": {
-     "stop": "Skidegate (Graham Island)",
-     "time": "10:20 PM"
-    }
-   },
-   {
-    "direction": "Southbound",
-    "first": "7:30 AM",
-    "last": "10:30 PM",
-    "breaks": [
-     "9:50 AM–11:20 AM",
-     "2:20 PM–4:20 PM",
-     "10:30 PM–10:50 PM"
-    ],
-    "from": "Skidegate (Graham Island) Ferry Terminal",
-    "lastAtLineStop": {
-     "stop": "Alliford Bay (Moresby Island)",
-     "time": "10:50 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7 AM",
-   "last": "10:30 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Skidegate (Graham Island)",
-    "from": "Alliford Bay (Moresby Island)",
-    "to": "Skidegate (Graham Island)",
-    "stops": 2,
-    "trips": 12
-   },
-   {
-    "direction": "1",
-    "towards": "Alliford Bay (Moresby Island)",
-    "from": "Skidegate (Graham Island) Ferry Terminal",
-    "to": "Alliford Bay (Moresby Island)",
-    "stops": 2,
-    "trips": 12
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12442&day=Sunday",
-  "scheduleValidThrough": "2027-05-06",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "BC Ferries",
+  "route": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
+  "name": "Alliford Bay - Skidegate (Moresby Island-Graham Island)",
+  "mode": "Ferry",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 90,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 90,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 90,
+    "shown": "every 70–90 min",
+    "meaning": "every 70 min on the busiest part of the route, every 90 min on the quietest part",
+    "filter": {
+     "wait": 90,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "every 70 min"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "every 90 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 180,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Northbound",
+      "lines": [
+       {
+        "label": "to Skidegate (Graham Island)",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Southbound",
+      "lines": [
+       {
+        "label": "to Alliford Bay (Moresby Island)",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Northbound",
+    "first": "7 AM",
+    "last": "10 PM",
+    "breaks": [
+     "1:50 PM–3:50 PM",
+     "5:50 PM–7:20 PM",
+     "10 PM–10:20 PM"
+    ],
+    "from": "Alliford Bay (Moresby Island)",
+    "lastAtLineStop": {
+     "stop": "Skidegate (Graham Island)",
+     "time": "10:20 PM"
+    }
+   },
+   {
+    "direction": "Southbound",
+    "first": "7:30 AM",
+    "last": "10:30 PM",
+    "breaks": [
+     "9:50 AM–11:20 AM",
+     "2:20 PM–4:20 PM",
+     "10:30 PM–10:50 PM"
+    ],
+    "from": "Skidegate (Graham Island) Ferry Terminal",
+    "lastAtLineStop": {
+     "stop": "Alliford Bay (Moresby Island)",
+     "time": "10:50 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7 AM",
+   "last": "10:30 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Skidegate (Graham Island)",
+    "from": "Alliford Bay (Moresby Island)",
+    "to": "Skidegate (Graham Island)",
+    "stops": 2,
+    "trips": 12
+   },
+   {
+    "direction": "1",
+    "towards": "Alliford Bay (Moresby Island)",
+    "from": "Skidegate (Graham Island) Ferry Terminal",
+    "to": "Alliford Bay (Moresby Island)",
+    "stops": 2,
+    "trips": 12
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=bc-ferries%3A%3A12442&day=Sunday",
+  "scheduleValidThrough": "2027-05-06",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 6, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-staten-island-ferry-1

```diff
- {
-  "agency": "Staten Island Ferry",
-  "route": "Staten Island Ferry",
-  "name": "Staten Island Ferry",
-  "mode": "Ferry",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 18,
-    "shown": "every 18 min",
-    "filter": {
-     "wait": 18,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 15 min"
-       }
-      ]
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 18 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 15 min until 9:55 AM, then every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 15 min until 9:55 AM, then every 30 min"
-       }
-      ],
-      "readAt": "St. George Ferry Terminal"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 20–30 min",
-    "meaning": "every 20 min on the busiest part of the route, every 30 min on the quietest part",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": true,
-  "service": {
-   "first": null,
-   "last": null,
-   "runsAllNight": "Runs all night: every 30 min overnight (2–6 AM)",
-   "runs24Hours": "Runs 24 hours, 7 days a week",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "St. George Ferry Terminal",
-    "from": "Whitehall Ferry Terminal",
-    "to": "St. George Ferry Terminal",
-    "stops": 2,
-    "trips": 59
-   },
-   {
-    "direction": "1",
-    "towards": "Whitehall Ferry Terminal",
-    "from": "St. George Ferry Terminal",
-    "to": "Whitehall Ferry Terminal",
-    "stops": 2,
-    "trips": 58
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=staten-island-ferry%3A%3ASIF&day=Weekday",
-  "scheduleValidThrough": "2028-01-30",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 30, 2028.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[This application may contain and/or utilize information which was originally compiled by the New York City Department of Transportation (NYC DOT) for governmental purposes; the information may subsequently been modified by entity/entities other than NYC DOT. NYC DOT and the City of New York make no representation as to the accuracy or usefulness of the information provided by this application or the information's suitability for any purpose and disclaim any liability for omissions or errors that may be contained therein. The public is advised to observe posted signage for compliance with applicable laws and regulations.](https://www.nyc.gov/html/dot/html/about/datafeeds.shtml)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Staten Island Ferry",
+  "route": "Staten Island Ferry",
+  "name": "Staten Island Ferry",
+  "mode": "Ferry",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 18,
+    "shown": "every 18 min",
+    "filter": {
+     "wait": 18,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 15 min"
+       }
+      ]
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 18 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 15 min until 9:55 AM, then every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 15 min until 9:55 AM, then every 30 min"
+       }
+      ],
+      "readAt": "St. George Ferry Terminal"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 20–30 min",
+    "meaning": "every 20 min on the busiest part of the route, every 30 min on the quietest part",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": true,
+  "service": {
+   "first": null,
+   "last": null,
+   "runsAllNight": "Runs all night: every 30 min overnight (2–6 AM)",
+   "runs24Hours": "Runs 24 hours, 7 days a week",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "St. George Ferry Terminal",
+    "from": "Whitehall Ferry Terminal",
+    "to": "St. George Ferry Terminal",
+    "stops": 2,
+    "trips": 59
+   },
+   {
+    "direction": "1",
+    "towards": "Whitehall Ferry Terminal",
+    "from": "St. George Ferry Terminal",
+    "to": "Whitehall Ferry Terminal",
+    "stops": 2,
+    "trips": 58
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=staten-island-ferry%3A%3ASIF&day=Weekday",
+  "scheduleValidThrough": "2028-01-30",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 30, 2028.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[This application may contain and/or utilize information which was originally compiled by the New York City Department of Transportation (NYC DOT) for governmental purposes; the information may subsequently been modified by entity/entities other than NYC DOT. NYC DOT and the City of New York make no representation as to the accuracy or usefulness of the information provided by this application or the information's suitability for any purpose and disclaim any liability for omissions or errors that may be contained therein. The public is advised to observe posted signage for compliance with applicable laws and regulations.](https://www.nyc.gov/html/dot/html/about/datafeeds.shtml)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-staten-island-ferry-1-sun

```diff
- {
-  "agency": "Staten Island Ferry",
-  "route": "Staten Island Ferry",
-  "name": "Staten Island Ferry",
-  "mode": "Ferry",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to St. George Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Whitehall Ferry Terminal",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": true,
-  "service": {
-   "first": null,
-   "last": null,
-   "runsAllNight": "Runs all night: every 30 min overnight (2–6 AM)",
-   "runs24Hours": "Runs 24 hours, 7 days a week",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "St. George Ferry Terminal",
-    "from": "Whitehall Ferry Terminal",
-    "to": "St. George Ferry Terminal",
-    "stops": 2,
-    "trips": 48
-   },
-   {
-    "direction": "1",
-    "towards": "Whitehall Ferry Terminal",
-    "from": "St. George Ferry Terminal",
-    "to": "Whitehall Ferry Terminal",
-    "stops": 2,
-    "trips": 48
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=staten-island-ferry%3A%3ASIF&day=Sunday",
-  "scheduleValidThrough": "2028-01-30",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 30, 2028.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[This application may contain and/or utilize information which was originally compiled by the New York City Department of Transportation (NYC DOT) for governmental purposes; the information may subsequently been modified by entity/entities other than NYC DOT. NYC DOT and the City of New York make no representation as to the accuracy or usefulness of the information provided by this application or the information's suitability for any purpose and disclaim any liability for omissions or errors that may be contained therein. The public is advised to observe posted signage for compliance with applicable laws and regulations.](https://www.nyc.gov/html/dot/html/about/datafeeds.shtml)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Staten Island Ferry",
+  "route": "Staten Island Ferry",
+  "name": "Staten Island Ferry",
+  "mode": "Ferry",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to St. George Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Whitehall Ferry Terminal",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": true,
+  "service": {
+   "first": null,
+   "last": null,
+   "runsAllNight": "Runs all night: every 30 min overnight (2–6 AM)",
+   "runs24Hours": "Runs 24 hours, 7 days a week",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "St. George Ferry Terminal",
+    "from": "Whitehall Ferry Terminal",
+    "to": "St. George Ferry Terminal",
+    "stops": 2,
+    "trips": 48
+   },
+   {
+    "direction": "1",
+    "towards": "Whitehall Ferry Terminal",
+    "from": "St. George Ferry Terminal",
+    "to": "Whitehall Ferry Terminal",
+    "stops": 2,
+    "trips": 48
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=staten-island-ferry%3A%3ASIF&day=Sunday",
+  "scheduleValidThrough": "2028-01-30",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until January 30, 2028.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[This application may contain and/or utilize information which was originally compiled by the New York City Department of Transportation (NYC DOT) for governmental purposes; the information may subsequently been modified by entity/entities other than NYC DOT. NYC DOT and the City of New York make no representation as to the accuracy or usefulness of the information provided by this application or the information's suitability for any purpose and disclaim any liability for omissions or errors that may be contained therein. The public is advised to observe posted signage for compliance with applicable laws and regulations.](https://www.nyc.gov/html/dot/html/about/datafeeds.shtml)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-petaluma-1

```diff
- {
-  "agency": "Petaluma Transit",
-  "route": "2",
-  "name": "2 — N. Mcdowell",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 43,
-    "shown": "every 43 min, then every 15 from 7:13 AM",
-    "filter": {
-     "wait": 43,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to N McDowell / Old Redwood Hwy",
-        "value": "every 34 min, then every 15 from 7:04 AM"
-       }
-      ],
-      "readAt": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastside Transit Ctr / Safeway",
-        "value": "every 43 min, then every 15 from 7:13 AM"
-       }
-      ],
-      "readAt": "N Mcdowell Blvd at Southpoint Blvd SB"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": 30,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to N McDowell / Old Redwood Hwy",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastside Transit Ctr / Safeway",
-        "value": "every 30 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 15,
-    "shown": "every 15 min",
-    "filter": {
-     "wait": 15,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to N McDowell / Old Redwood Hwy",
-        "value": "every 15 min until 6:04 PM"
-       }
-      ],
-      "readAt": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)"
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Eastside Transit Ctr / Safeway",
-        "value": "every 15 min until 6:13 PM"
-       }
-      ],
-      "readAt": "N Mcdowell Blvd at Southpoint Blvd SB"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "6:30 AM",
-    "last": "6 PM",
-    "breaks": [],
-    "from": "Safeway Eastside Transit Center (Washington Square)",
-    "lastAtLineStop": {
-     "stop": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)",
-     "time": "6:04 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "6:38 AM",
-    "last": "6:08 PM",
-    "breaks": [],
-    "from": "Old Redwood Hwy at N Mcdowell Blvd",
-    "lastAtLineStop": {
-     "stop": "N Mcdowell Blvd at Southpoint Blvd SB",
-     "time": "6:13 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:30 AM",
-   "last": "6:08 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "N McDowell / Old Redwood Hwy",
-    "from": "Safeway Eastside Transit Center (Washington Square)",
-    "to": "Old Redwood Hwy at N Mcdowell Blvd",
-    "stops": 13,
-    "trips": 34
-   },
-   {
-    "direction": "1",
-    "towards": "Eastside Transit Ctr / Safeway",
-    "from": "Old Redwood Hwy at N Mcdowell Blvd",
-    "to": "Safeway Eastside Transit Center (Washington Square)",
-    "stops": 17,
-    "trips": 34
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=petaluma%3A%3A2&day=Weekday",
-  "scheduleValidThrough": "2099-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2099.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Data provided by 511.org](https://511.org/)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Petaluma Transit",
+  "route": "2",
+  "name": "2 — N. Mcdowell",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 43,
+    "shown": "every 43 min, then every 15 from 7:13 AM",
+    "filter": {
+     "wait": 43,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to N McDowell / Old Redwood Hwy",
+        "value": "every 34 min, then every 15 from 7:04 AM"
+       }
+      ],
+      "readAt": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastside Transit Ctr / Safeway",
+        "value": "every 43 min, then every 15 from 7:13 AM"
+       }
+      ],
+      "readAt": "N Mcdowell Blvd at Southpoint Blvd SB"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": 30,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to N McDowell / Old Redwood Hwy",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastside Transit Ctr / Safeway",
+        "value": "every 30 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 15,
+    "shown": "every 15 min",
+    "filter": {
+     "wait": 15,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to N McDowell / Old Redwood Hwy",
+        "value": "every 15 min until 6:04 PM"
+       }
+      ],
+      "readAt": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)"
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Eastside Transit Ctr / Safeway",
+        "value": "every 15 min until 6:13 PM"
+       }
+      ],
+      "readAt": "N Mcdowell Blvd at Southpoint Blvd SB"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "6:30 AM",
+    "last": "6 PM",
+    "breaks": [],
+    "from": "Safeway Eastside Transit Center (Washington Square)",
+    "lastAtLineStop": {
+     "stop": "N Mcdowell Blvd at Southpoint Blvd NB (Wells Fargo)",
+     "time": "6:04 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "6:38 AM",
+    "last": "6:08 PM",
+    "breaks": [],
+    "from": "Old Redwood Hwy at N Mcdowell Blvd",
+    "lastAtLineStop": {
+     "stop": "N Mcdowell Blvd at Southpoint Blvd SB",
+     "time": "6:13 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:30 AM",
+   "last": "6:08 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "N McDowell / Old Redwood Hwy",
+    "from": "Safeway Eastside Transit Center (Washington Square)",
+    "to": "Old Redwood Hwy at N Mcdowell Blvd",
+    "stops": 13,
+    "trips": 34
+   },
+   {
+    "direction": "1",
+    "towards": "Eastside Transit Ctr / Safeway",
+    "from": "Old Redwood Hwy at N Mcdowell Blvd",
+    "to": "Safeway Eastside Transit Center (Washington Square)",
+    "stops": 17,
+    "trips": 34
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=petaluma%3A%3A2&day=Weekday",
+  "scheduleValidThrough": "2099-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2099.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Data provided by 511.org](https://511.org/)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-petaluma-2

```diff
- {
-  "agency": "Petaluma Transit",
-  "route": "3",
-  "name": "3 — Eastside Clockwise",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its steady branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 93,
-    "shown": "Irregular",
-    "filter": {
-     "wait": 93,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "runsAllNight": false,
-  "service": {
-   "first": "6:30 AM",
-   "last": "5:15 PM",
-   "breaks": [
-    "2:55 PM–4:07 PM"
-   ]
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
-    "from": "Safeway Eastside Transit Center (Washington Square)",
-    "to": "Park Ln & Greenbriar Cir NB",
-    "stops": 32,
-    "trips": 11
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=petaluma%3A%3A3&day=Weekday",
-  "scheduleValidThrough": "2099-12-31",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2099.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Data provided by 511.org](https://511.org/)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Petaluma Transit",
+  "route": "3",
+  "name": "3 — Eastside Clockwise",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop. Its schedule gives every trip the same direction, so there is no slower direction to pick: the figures read its main stretch plus its consistent branches, and the branches may run opposite ways. Don't call this the slower direction. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 93,
+    "shown": "Irregular",
+    "filter": {
+     "wait": 93,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "runsAllNight": false,
+  "service": {
+   "first": "6:30 AM",
+   "last": "5:15 PM",
+   "breaks": [
+    "2:55 PM–4:07 PM"
+   ]
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Senior Ctr/SRJC/ Casa Grande HS/Frates Rd",
+    "from": "Safeway Eastside Transit Center (Washington Square)",
+    "to": "Park Ln & Greenbriar Cir NB",
+    "stops": 32,
+    "trips": 11
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=petaluma%3A%3A3&day=Weekday",
+  "scheduleValidThrough": "2099-12-31",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until December 31, 2099.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Data provided by 511.org](https://511.org/)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## route-unioncity-1

```diff
- {
-  "agency": "Union City Transit",
-  "route": "1",
-  "name": "1 — Delores",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 37,
-    "shown": "every 20–37 min",
-    "meaning": "every 20 min on the busiest part of the route, every 37 min on the quietest part",
-    "filter": {
-     "wait": 37,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 20 min, with one 37 min gap"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 20 min from 6:41 AM"
-       }
-      ],
-      "readAt": "Alvarado-Niles & Almaden Bl"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 40,
-    "shown": "every 40 min",
-    "filter": {
-     "wait": 40,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 40 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 40 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min from 3:31 PM",
-    "filter": {
-     "wait": 20,
-     "keptAt": 30
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 20 min from 3:31 PM"
-       }
-      ],
-      "readAt": "Alvarado-Niles & Almaden Bl"
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 40,
-    "shown": "every 40 min",
-    "filter": {
-     "wait": 40,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 40 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 40 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 10:20 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "5:02 AM",
-    "last": "9:52 PM",
-    "breaks": [],
-    "from": "Union City BART Stop 1",
-    "lastAtLineStop": {
-     "stop": "Dyer St & Cabello St",
-     "time": "10:08 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "5:30 AM",
-    "last": "10:20 PM",
-    "breaks": [],
-    "from": "Dyer St & Union City Bl",
-    "lastAtLineStop": {
-     "stop": "Alvarado-Niles & Almaden Bl",
-     "time": "10:31 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:02 AM",
-   "last": "10:20 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Dyer St & Union City Bl",
-    "from": "Union City BART Stop 1",
-    "to": "Dyer St & Union City Bl",
-    "stops": 36,
-    "trips": 35
-   },
-   {
-    "direction": "1",
-    "towards": "Union City BART Stop 1",
-    "from": "Dyer St & Union City Bl",
-    "to": "Union City BART Stop 1",
-    "stops": 23,
-    "trips": 35
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3A9ad5cf44-8841-4d38-89f3-5a8c8ffbae4b&day=Weekday",
-  "scheduleValidThrough": "2027-08-16",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Union City Transit",
+  "route": "1",
+  "name": "1 — Delores",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 37,
+    "shown": "every 20–37 min",
+    "meaning": "every 20 min on the busiest part of the route, every 37 min on the quietest part",
+    "filter": {
+     "wait": 37,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 20 min, with one 37 min gap"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 20 min from 6:41 AM"
+       }
+      ],
+      "readAt": "Alvarado-Niles & Almaden Bl"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 40,
+    "shown": "every 40 min",
+    "filter": {
+     "wait": 40,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 40 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 40 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min from 3:31 PM",
+    "filter": {
+     "wait": 20,
+     "keptAt": 30
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 20 min from 3:31 PM"
+       }
+      ],
+      "readAt": "Alvarado-Niles & Almaden Bl"
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 40,
+    "shown": "every 40 min",
+    "filter": {
+     "wait": 40,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 40 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 40 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 10:20 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "5:02 AM",
+    "last": "9:52 PM",
+    "breaks": [],
+    "from": "Union City BART Stop 1",
+    "lastAtLineStop": {
+     "stop": "Dyer St & Cabello St",
+     "time": "10:08 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "5:30 AM",
+    "last": "10:20 PM",
+    "breaks": [],
+    "from": "Dyer St & Union City Bl",
+    "lastAtLineStop": {
+     "stop": "Alvarado-Niles & Almaden Bl",
+     "time": "10:31 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:02 AM",
+   "last": "10:20 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Dyer St & Union City Bl",
+    "from": "Union City BART Stop 1",
+    "to": "Dyer St & Union City Bl",
+    "stops": 36,
+    "trips": 35
+   },
+   {
+    "direction": "1",
+    "towards": "Union City BART Stop 1",
+    "from": "Dyer St & Union City Bl",
+    "to": "Union City BART Stop 1",
+    "stops": 23,
+    "trips": 35
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3A9ad5cf44-8841-4d38-89f3-5a8c8ffbae4b&day=Weekday",
+  "scheduleValidThrough": "2027-08-16",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-unioncity-2

```diff
- {
-  "agency": "Union City Transit",
-  "route": "2",
-  "name": "2 — Whipple",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 20 min"
-       },
-       {
-        "label": "to Calaveras Landing Shopping Center",
-        "value": "every 20 min, with one 34 min gap"
-       },
-       {
-        "label": "to Union City Bl & Whipple Rd",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 21 min from 6:42 AM"
-       },
-       {
-        "label": "to Union City BART Stop 2",
-        "value": "every 20 min"
-       }
-      ],
-      "readAt": "Whipple Rd & Railroad Ave"
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 40,
-    "shown": "every 40 min",
-    "filter": {
-     "wait": 40,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Calaveras Landing Shopping Center",
-        "value": "every 40 min"
-       },
-       {
-        "label": "to Union City Bl & Whipple Rd",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 2",
-        "value": "every 40 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 20,
-    "shown": "every 20 min",
-    "filter": {
-     "wait": 20,
-     "keptAt": 20
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Calaveras Landing Shopping Center",
-        "value": "every 20 min"
-       },
-       {
-        "label": "to Union City Bl & Whipple Rd",
-        "value": "every 20 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 20 min"
-       },
-       {
-        "label": "to Union City BART Stop 2",
-        "value": "every 20 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 40,
-    "shown": "every 20–40 min",
-    "meaning": "every 20 min on the busiest part of the route, every 40 min on the quietest part",
-    "filter": {
-     "wait": 40,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "Shared stretch",
-        "value": "every 33 min"
-       },
-       {
-        "label": "to Union City BART Stop 2",
-        "value": "every 20 min until 7:40 PM"
-       }
-      ],
-      "readAt": "Whipple Rd & Railroad Ave"
-     },
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Calaveras Landing Shopping Center",
-        "value": "every 40 min"
-       },
-       {
-        "label": "to Union City Bl & Whipple Rd",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 10:10 PM, so none run in the night",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "5:01 AM",
-    "last": "9:52 PM",
-    "breaks": [],
-    "from": "Union City BART Stop 2",
-    "lastAtLineStop": {
-     "stop": "Whipple Rd & Barnard White",
-     "time": "10 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "5:26 AM",
-    "last": "10:10 PM",
-    "breaks": [],
-    "from": "Union City Bl & Whipple Rd",
-    "lastAtLineStop": {
-     "stop": "Whipple Rd & Railroad Ave",
-     "time": "10:19 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "5:01 AM",
-   "last": "10:10 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Union City Bl & Whipple Rd",
-    "from": "Union City BART Stop 2",
-    "to": "Union City Bl & Whipple Rd",
-    "stops": 22,
-    "trips": 23
-   },
-   {
-    "direction": "0",
-    "towards": "Calaveras Landing Shopping Center",
-    "from": "Union City BART Stop 2",
-    "to": "Calaveras Landing Shopping Center",
-    "stops": 17,
-    "trips": 13
-   },
-   {
-    "direction": "1",
-    "towards": "Union City BART Stop 2",
-    "from": "Union City Bl & Whipple Rd",
-    "to": "Union City BART Stop 2",
-    "stops": 24,
-    "trips": 36
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3Af674637a-c4ef-43d3-a881-d11adf6b157d&day=Weekday",
-  "scheduleValidThrough": "2027-08-16",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Union City Transit",
+  "route": "2",
+  "name": "2 — Whipple",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 20 min"
+       },
+       {
+        "label": "to Calaveras Landing Shopping Center",
+        "value": "every 20 min, with one 34 min gap"
+       },
+       {
+        "label": "to Union City Bl & Whipple Rd",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 21 min from 6:42 AM"
+       },
+       {
+        "label": "to Union City BART Stop 2",
+        "value": "every 20 min"
+       }
+      ],
+      "readAt": "Whipple Rd & Railroad Ave"
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 40,
+    "shown": "every 40 min",
+    "filter": {
+     "wait": 40,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Calaveras Landing Shopping Center",
+        "value": "every 40 min"
+       },
+       {
+        "label": "to Union City Bl & Whipple Rd",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 2",
+        "value": "every 40 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 20,
+    "shown": "every 20 min",
+    "filter": {
+     "wait": 20,
+     "keptAt": 20
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Calaveras Landing Shopping Center",
+        "value": "every 20 min"
+       },
+       {
+        "label": "to Union City Bl & Whipple Rd",
+        "value": "every 20 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 20 min"
+       },
+       {
+        "label": "to Union City BART Stop 2",
+        "value": "every 20 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 40,
+    "shown": "every 20–40 min",
+    "meaning": "every 20 min on the busiest part of the route, every 40 min on the quietest part",
+    "filter": {
+     "wait": 40,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "Shared stretch",
+        "value": "every 33 min"
+       },
+       {
+        "label": "to Union City BART Stop 2",
+        "value": "every 20 min until 7:40 PM"
+       }
+      ],
+      "readAt": "Whipple Rd & Railroad Ave"
+     },
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Calaveras Landing Shopping Center",
+        "value": "every 40 min"
+       },
+       {
+        "label": "to Union City Bl & Whipple Rd",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "meaning": "All 2 start the morning, in the 5 AM hour; the night's last boarding is at 10:10 PM, so none run in the night",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "5:01 AM",
+    "last": "9:52 PM",
+    "breaks": [],
+    "from": "Union City BART Stop 2",
+    "lastAtLineStop": {
+     "stop": "Whipple Rd & Barnard White",
+     "time": "10 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "5:26 AM",
+    "last": "10:10 PM",
+    "breaks": [],
+    "from": "Union City Bl & Whipple Rd",
+    "lastAtLineStop": {
+     "stop": "Whipple Rd & Railroad Ave",
+     "time": "10:19 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "5:01 AM",
+   "last": "10:10 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Union City Bl & Whipple Rd",
+    "from": "Union City BART Stop 2",
+    "to": "Union City Bl & Whipple Rd",
+    "stops": 22,
+    "trips": 23
+   },
+   {
+    "direction": "0",
+    "towards": "Calaveras Landing Shopping Center",
+    "from": "Union City BART Stop 2",
+    "to": "Calaveras Landing Shopping Center",
+    "stops": 17,
+    "trips": 13
+   },
+   {
+    "direction": "1",
+    "towards": "Union City BART Stop 2",
+    "from": "Union City Bl & Whipple Rd",
+    "to": "Union City BART Stop 2",
+    "stops": 24,
+    "trips": 36
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3Af674637a-c4ef-43d3-a881-d11adf6b157d&day=Weekday",
+  "scheduleValidThrough": "2027-08-16",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## route-unioncity-1-sun

```diff
- {
-  "agency": "Union City Transit",
-  "route": "1",
-  "name": "1 — Delores",
-  "mode": "Bus",
-  "day": "Sunday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 60,
-    "shown": "every 60 min",
-    "filter": {
-     "wait": 60,
-     "keptAt": 60
-    },
-    "cardLines": [
-     {
-      "direction": "Westbound",
-      "lines": [
-       {
-        "label": "to Dyer St & Union City Bl",
-        "value": "every 60 min"
-       }
-      ]
-     },
-     {
-      "direction": "Eastbound",
-      "lines": [
-       {
-        "label": "to Union City BART Stop 1",
-        "value": "every 60 min"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": null,
-    "shown": "some trips (2), but no regular frequency",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": "Westbound",
-    "first": "7:02 AM",
-    "last": "7:02 PM",
-    "breaks": [],
-    "from": "Union City BART Stop 1",
-    "lastAtLineStop": {
-     "stop": "Dyer St & Cabello St",
-     "time": "7:18 PM"
-    }
-   },
-   {
-    "direction": "Eastbound",
-    "first": "7:30 AM",
-    "last": "7:30 PM",
-    "breaks": [],
-    "from": "Dyer St & Union City Bl",
-    "lastAtLineStop": {
-     "stop": "Alvarado-Niles & Almaden Bl",
-     "time": "7:41 PM"
-    }
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "7:02 AM",
-   "last": "7:30 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Dyer St & Union City Bl",
-    "from": "Union City BART Stop 1",
-    "to": "Dyer St & Union City Bl",
-    "stops": 36,
-    "trips": 13
-   },
-   {
-    "direction": "1",
-    "towards": "Union City BART Stop 1",
-    "from": "Dyer St & Union City Bl",
-    "to": "Union City BART Stop 1",
-    "stops": 23,
-    "trips": 13
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3A9ad5cf44-8841-4d38-89f3-5a8c8ffbae4b&day=Sunday",
-  "scheduleValidThrough": "2027-08-16",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
-  "source": "Atlas's published schedule data for this agency."
- }
+ {
+  "agency": "Union City Transit",
+  "route": "1",
+  "name": "1 — Delores",
+  "mode": "Bus",
+  "day": "Sunday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 60,
+    "shown": "every 60 min",
+    "filter": {
+     "wait": 60,
+     "keptAt": 60
+    },
+    "cardLines": [
+     {
+      "direction": "Westbound",
+      "lines": [
+       {
+        "label": "to Dyer St & Union City Bl",
+        "value": "every 60 min"
+       }
+      ]
+     },
+     {
+      "direction": "Eastbound",
+      "lines": [
+       {
+        "label": "to Union City BART Stop 1",
+        "value": "every 60 min"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": null,
+    "shown": "some trips (2), but no regular frequency",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": "Westbound",
+    "first": "7:02 AM",
+    "last": "7:02 PM",
+    "breaks": [],
+    "from": "Union City BART Stop 1",
+    "lastAtLineStop": {
+     "stop": "Dyer St & Cabello St",
+     "time": "7:18 PM"
+    }
+   },
+   {
+    "direction": "Eastbound",
+    "first": "7:30 AM",
+    "last": "7:30 PM",
+    "breaks": [],
+    "from": "Dyer St & Union City Bl",
+    "lastAtLineStop": {
+     "stop": "Alvarado-Niles & Almaden Bl",
+     "time": "7:41 PM"
+    }
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "7:02 AM",
+   "last": "7:30 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Dyer St & Union City Bl",
+    "from": "Union City BART Stop 1",
+    "to": "Dyer St & Union City Bl",
+    "stops": 36,
+    "trips": 13
+   },
+   {
+    "direction": "1",
+    "towards": "Union City BART Stop 1",
+    "from": "Dyer St & Union City Bl",
+    "to": "Union City BART Stop 1",
+    "stops": 23,
+    "trips": 13
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=unioncity%3A%3A9ad5cf44-8841-4d38-89f3-5a8c8ffbae4b&day=Sunday",
+  "scheduleValidThrough": "2027-08-16",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until August 16, 2027.",
+  "source": "Atlas's published schedule data for this agency."
+ }
```

## explain-frequency

```diff
- {
-  "topic": "frequency",
-  "about": "how a route's frequency is worked out: the typical wait, weekdays, directions and branches, the shared stretch, tiers and near misses",
-  "text": "## Frequency\nAtlas calculates scheduled headways, the time between consecutive departures. It reads departure times from stop_times.txt and expands valid frequency-based trips from frequencies.txt; it does not treat that optional table as a single route-level answer.\nDepartures are grouped by route, direction, day and service period. A route’s line colour and filter result come from its slowest direction. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch gets its own figure on the route card but doesn’t set the route’s. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs steadily through the time period, and the slowest one sets the result. A branch that doesn’t run steadily through the period is left out. Stop-level cadence is calculated separately. For a group of departures, Atlas sorts the consecutive gaps and uses the median gap as the typical wait. On route cards, when a rider arriving at a random time would wait at least 10 min longer than the median, the card shows that wait instead. It is read at midday, or else the PM peak, or else across the day, and only where the route runs through that time. The frequency filter and map colours still use the median.\nOne odd gap does not change the median, so one unusually long gap does not make otherwise regular service every 10 min look like service every 30 min. The exception is service where short and long gaps alternate (for example gaps of 60, 120, 60 min). The median would show only the short gap and halve the real wait, so Atlas reads the longer wait instead.\nPeriod calculations are kept inside their own time windows. Atlas does not silently borrow an average from across the day to fill a period with sparse or missing service.\nAtlas keeps separate projections for display cadence, filter cadence, branch cadence, shared-stretch cadence and stop-specific cadence. A stop or shared stretch can have a different value from the whole route because it may combine branches or cover only part of the route.\nPeriod output also carries separate longest-gap and sustained-service signals. These diagnostics can mark a median as unrepresentative without changing the stored median or silently filling the gap with a value from across the day.\n## Weekday Schedules\nAtlas evaluates Monday through Friday separately. It does not combine departures from different weekdays into one synthetic schedule, because that can create service that never actually ran on any single day.\nThe frequency tier is the slowest tier among the weekdays the route runs as a regular schedule; a day that only holds the tail of the previous night, or a short burst of a few trips, does not set it. The displayed cadence uses the actual weekday whose trip count is closest to the median weekday trip count, so it represents a real day without letting an unusually busy or unusually quiet day dominate the summary.\nA route that runs on only one or two weekdays is shown as limited on weekdays instead of borrowing a frequency from those days. Weekday stop and time-of-day numbers all describe the same typical weekday.\n## Directions, Branches and Route Qualification\nAtlas calculates each scheduled direction separately before deciding whether a route qualifies. It uses the feed’s direction_id when present. If that field is missing, trips fall into the default direction group, Atlas records a warning and the resulting headway may be understated because opposite directions may have been merged.\nWithin a direction, Atlas also separates different headsigns and physical shapes so branches and short turns do not get mixed into one artificially frequent series. There is one exception. When two patterns take turns running trips to the same end of the line, and neither runs consistently on its own but together they do, Atlas reads them as one service on the stops they share. Every route, whatever its mode, keeps the longest meaningful shape groups for analysis, with a trip-volume fallback when length alone would discard most of the service. These are analysis choices, not claims that the feed’s direction labels are always correct.\nAtlas finds branches from the trips themselves. A new row on the route card starts where the set of regular trips serving the stops changes, however few stops it covers. A branch sets a figure only when it is at least 5 stops and 1 km long. One-off and irregular trips don’t start a branch.\nOn a route card, the shared stretch is one line and each branch is its own. A branch whose trips are too few or unevenly spaced reads “Irregular”, and one that runs only part of a period says when it starts or stops. A destination row shows its own wait only where it has its own number and runs at most half of its stretch’s trips in that period. It replaces the stretch’s figure only where its own wait is longer.\nThe frequency filter and the map colours are direction-aware. For a period threshold, every direction must meet the threshold, and the worst direction decides, so a route does not pass solely because one direction is frequent while the other is materially slower. A rush-hour-only route with consistent trips is rated by its own spacing, and passes the filter for a time period only when its trips run the whole period, with the waits before its first trip and after its last counted. A route that runs for only part of a period shows the hours it runs, and says when it has no trips or runs less often the rest of the time. Occasional extra trips, such as a short turn or an extension with only a few runs, are set aside when the same direction has a consistent main pattern, and a direction is never dropped from the check. For example, a direction every 10 min paired with one every 30 min does not pass ≤10 min; it can pass ≤30 min if the other route-level checks also pass. The separate “All” service view is broader by design. It can show service in only one direction or service that has not qualified for a numeric tier. A route/day with a direction that has no sustained, real-tier pattern can also be marked occasional as a whole and hidden by the default occasional-service filter.\n## The Service Day\nEach day’s schedule, weekday, Saturday or Sunday, runs from 6 AM until 6 AM the next morning. A trip after midnight and before 6 AM belongs to the day before, so 1:30 AM on a Sunday is Saturday’s Late (11 PM–2 AM). A night belongs to the day it starts on: Friday night into Saturday morning is a weekday night.\n## Overnight\nOvernight (2–6 AM) is read from the night hours, 2–5 AM. A direction runs at night only if it has trips on both sides of 3:30 AM, so a day’s first trips before 6 AM are not night service. Its figure is the shortest wait, 30 or 60 min, that it keeps through the night hours, with no more than an hour before the first night trip or after the last. Every direction must pass. Overnight shows one number and never a range. A direction that runs less often than every 60 min has no Overnight figure.\n## The Measuring Stop\nA route’s frequency is measured at one stop in each direction, on its main stretch (its shared stretch, where it has branches): the middle stop among the stops most of its trips serve, unless the agency names another. Every trip that serves that stop counts, at its own time there. The map colour, the filter, the route card’s rows and the hour chart all read that same stop, so they agree. Each branch is measured at its own middle stop.\n## Thinner End Parts\nWhere part of a route runs clearly less often than the rest of the same line, that part gets its own figure on the route card, the way a branch does. “Clearly less often” means the part is at least 5 stops and 1 km long, and its buses come at least 1.5 times further apart than on the busier part (every 12 against every 5, say). The route’s figure stays the busier part’s. Only a part at an end of the line splits off this way, and only by its daytime service (AM peak, Midday and PM peak).\nA short turn that runs fewer than one in five of a direction’s trips, along a longer pattern, doesn’t shape or rate the route.\n## Stops and Combined Service\nA stop’s figure for a period counts every trip of a route direction that serves it, including other branches’ trips that run through it. Branches are combined only along a run they share of at least 5 stops and 1 km, so a hub stop or a short overlap never combines them. Two trips 1 min or less apart count as one chance to board, unless trips already come every 2 min or more often.\nWhen the combined trips are uneven, the stop shows a range or its own pattern’s figure instead of a flattering one. A stop card row shows the slower of the stop’s figure and the route card row’s, and its Overnight figure is the route card’s. Atlas never adds different routes together on the map.\n## Route Card Rows\nA route card has a row for each direction’s shared stretch and one for each branch or destination, each with its own figure for the selected period. A direction without branches has one row.\nAfter the figure, a row can say when service starts or stops (“every 12 min until 9:40 PM”), say that it comes more often partway through, slower part first (“every 32 min, then every 17 from 4:37 PM”), or name the long gap that sets the figure. A range (as in the glossary’s Every N min) means the wait varies between the two. A range a row shows by itself runs to at most 4 times its fast end. A row whose trips don’t come at a consistent gap reads “Irregular”, and a row with waits over an hour needs at least 4 of its own trips for a number.\n## The Hour Chart\nThe hour chart on a route card has one bar for each hour, from 6 AM to 5 AM the next morning. A bar’s height is how many trips come that hour, on one scale for the whole route, so a bar for every 10 min is twice as tall as one for every 20 min. Its figure is the middle gap between that hour’s trips, or the average gap if that is longer, with trips in the same minute counted once.\nEach hour shows the slower direction, read at the measuring stop. For a direction with branches, it shows the route card’s shared stretch figure, not the branches added together.\n## Band Qualification and Tolerance\nThis band test decides whether a pattern counts as consistent service, as opposed to infrequent or occasional service. Atlas tests the tightest band first and requires enough departures to cover the analysed span at that band. For a target of T minutes, the minimum trip count is based on ceil(span ÷ T).\nA gap at or below T passes directly. A slightly longer internal gap can count as a near miss when it is no more than T + max(5 min, 15% of T). The number of allowed near misses is tier-specific and capped at three:\nTarget band | Near-miss limit | Allowance\n10 min | 15 min | 10% of gaps\n15 min | 20 min | 10% of gaps\n20 min | 25 min | 5% of gaps\n30 min | 35 min | 5% of gaps\n60 min | 69 min | 5% of gaps\nAtlas rounds the percentage down, but allows at least one near miss once there are 8 or more gaps, and never more than three. A first or last gap that is genuinely at the edge of service may receive a separate allowance up to T + 10 min. That edge allowance also uses one of the same near-miss slots, and at least four departures must remain after the edge treatment is applied. A gap beyond the relevant limit, or too many near misses, disqualifies the band and Atlas tests the next slower one.\nThe wait from the start of a time period to its first trip, and from its last trip to the period’s end, counts like any other gap. A route that starts late or stops early in a period no longer passes the filter for it on the gaps between its trips alone. Where it is the true start or end of the day’s service, the wait gets the edge allowance described above.\nThese allowances handle ordinary schedule rounding and small deviations without turning a genuinely uneven route into a frequent one. A large gap is still a failure even if the median looks good, and the final tier is the fastest band that survives the full check. Every mode, bus, rail and streetcar alike, is graded on the same 5, 8, 10, 15, 20, 30 and 60 min bands; the 5 and 8 min bands count as 10 and are not separate options in the main map filter.\n## Frequency Bands\nThe main Frequency control currently exposes service at ≤10, ≤15, ≤20, ≤30 and ≤60 min. The filter and the line colour use the route’s worst-direction cadence, so a route whose slowest direction runs less often than every 60 min appears as infrequent. Occasional service is hidden by default.\n## Sustained Service and Long Gaps\nA median alone can hide an important gap. For example, departures might be every 30 min during a period except for one 180 min gap. Atlas keeps additional coverage and longest-gap signals so a route can be marked as uneven instead of presenting the median as the whole story.\nFrequency tiers therefore require sustained service across the relevant window. A route does not qualify for a fast tier simply because it has a short burst of frequent trips at one edge of the period.\nWhen a route operates only during part of the day, Atlas records that absence as an empty period rather than copying its operating-period value into the rest of the day.",
-  "note": "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give.",
-  "docsLink": "https://www.transitatlas.fyi/about/docs#frequency"
- }
+ {
+  "topic": "frequency",
+  "about": "how a route's frequency is worked out: the typical wait, weekdays, directions and branches, the shared stretch, tiers and near misses",
+  "text": "## Frequency\nAtlas calculates scheduled headways, the time between consecutive departures. It reads departure times from stop_times.txt and expands valid frequency-based trips from frequencies.txt; it does not treat that optional table as a single route-level answer.\nDepartures are grouped by route, direction, day and service period. A route’s line colour and filter result come from its slowest direction. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch gets its own figure on the route card but doesn’t set the route’s. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs consistently through the time period, and the slowest one sets the result. A branch that doesn’t run consistently through the period is left out. Stop-level cadence is calculated separately. For a group of departures, Atlas sorts the consecutive gaps and uses the median gap as the typical wait. On route cards, when a rider arriving at a random time would wait at least 10 min longer than the median, the card shows that wait instead. It is read at midday, or else the PM peak, or else across the day, and only where the route runs through that time. The frequency filter and map colours still use the median.\nOne odd gap does not change the median, so one unusually long gap does not make otherwise regular service every 10 min look like service every 30 min. The exception is service where short and long gaps alternate (for example gaps of 60, 120, 60 min). The median would show only the short gap and halve the real wait, so Atlas reads the longer wait instead.\nPeriod calculations are kept inside their own time windows. Atlas does not silently borrow an average from across the day to fill a period with sparse or missing service.\nAtlas keeps separate projections for display cadence, filter cadence, branch cadence, shared-stretch cadence and stop-specific cadence. A stop or shared stretch can have a different value from the whole route because it may combine branches or cover only part of the route.\nPeriod output also carries separate longest-gap and sustained-service signals. These diagnostics can mark a median as unrepresentative without changing the stored median or silently filling the gap with a value from across the day.\n## Weekday Schedules\nAtlas evaluates Monday through Friday separately. It does not combine departures from different weekdays into one synthetic schedule, because that can create service that never actually ran on any single day.\nThe frequency tier is the slowest tier among the weekdays the route runs as a regular schedule; a day that only holds the tail of the previous night, or a short burst of a few trips, does not set it. The displayed cadence uses the actual weekday whose trip count is closest to the median weekday trip count, so it represents a real day without letting an unusually busy or unusually quiet day dominate the summary.\nA route that runs on only one or two weekdays is shown as limited on weekdays instead of borrowing a frequency from those days. Weekday stop and time-of-day numbers all describe the same typical weekday.\n## Directions, Branches and Route Qualification\nAtlas calculates each scheduled direction separately before deciding whether a route qualifies. It uses the feed’s direction_id when present. If that field is missing, trips fall into the default direction group, Atlas records a warning and the resulting headway may be understated because opposite directions may have been merged.\nWithin a direction, Atlas also separates different headsigns and physical shapes so branches and short turns do not get mixed into one artificially frequent series. There is one exception. When two patterns take turns running trips to the same end of the line, and neither runs consistently on its own but together they do, Atlas reads them as one service on the stops they share. Every route, whatever its mode, keeps the longest meaningful shape groups for analysis, with a trip-volume fallback when length alone would discard most of the service. These are analysis choices, not claims that the feed’s direction labels are always correct.\nAtlas finds branches from the trips themselves. A new row on the route card starts where the set of regular trips serving the stops changes, however few stops it covers. A branch sets a figure only when it is at least 5 stops and 1 km long. One-off and irregular trips don’t start a branch.\nOn a route card, the shared stretch is one line and each branch is its own. A branch whose trips are too few or unevenly spaced reads “Irregular”, and one that runs only part of a period says when it starts or stops. A destination row shows its own wait only where it has its own number and runs at most half of its stretch’s trips in that period. It replaces the stretch’s figure only where its own wait is longer.\nThe frequency filter and the map colours are direction-aware. For a period threshold, every direction must meet the threshold, and the worst direction decides, so a route does not pass solely because one direction is frequent while the other is materially slower. A rush-hour-only route with consistent trips is rated by its own spacing, and passes the filter for a time period only when its trips run the whole period, with the waits before its first trip and after its last counted. A route that runs for only part of a period shows the hours it runs, and says when it has no trips or runs less often the rest of the time. Occasional extra trips, such as a short turn or an extension with only a few runs, are set aside when the same direction has a consistent main pattern, and a direction is never dropped from the check. For example, a direction every 10 min paired with one every 30 min does not pass ≤10 min; it can pass ≤30 min if the other route-level checks also pass. The separate “All” service view is broader by design. It can show service in only one direction or service that has not qualified for a numeric tier. A route/day with a direction that has no sustained, real-tier pattern can also be marked occasional as a whole and hidden by the default occasional-service filter.\n## The Service Day\nEach day’s schedule, weekday, Saturday or Sunday, runs from 6 AM until 6 AM the next morning. A trip after midnight and before 6 AM belongs to the day before, so 1:30 AM on a Sunday is Saturday’s Late (11 PM–2 AM). A night belongs to the day it starts on: Friday night into Saturday morning is a weekday night.\n## Overnight\nOvernight (2–6 AM) is read from the night hours, 2–5 AM. A direction runs at night only if it has trips on both sides of 3:30 AM, so a day’s first trips before 6 AM are not night service. Its figure is the shortest wait, 30 or 60 min, that it keeps through the night hours, with no more than an hour before the first night trip or after the last. Every direction must pass. Overnight shows one number and never a range. A direction that runs less often than every 60 min has no Overnight figure.\n## The Measuring Stop\nA route’s frequency is measured at one stop in each direction, on its main stretch (its shared stretch, where it has branches): the middle stop among the stops most of its trips serve, unless the agency names another. Every trip that serves that stop counts, at its own time there. The map colour, the filter, the route card’s rows and the hour chart all read that same stop, so they agree. Each branch is measured at its own middle stop.\n## Thinner End Parts\nWhere part of a route runs clearly less often than the rest of the same line, that part gets its own figure on the route card, the way a branch does. “Clearly less often” means the part is at least 5 stops and 1 km long, and its buses come at least 1.5 times further apart than on the busier part (every 12 against every 5, say). The route’s figure stays the busier part’s. Only a part at an end of the line splits off this way, and only by its daytime service (AM peak, Midday and PM peak).\nA short turn that runs fewer than one in five of a direction’s trips, along a longer pattern, doesn’t shape or rate the route.\n## Stops and Combined Service\nA stop’s figure for a period counts every trip of a route direction that serves it, including other branches’ trips that run through it. Branches are combined only along a run they share of at least 5 stops and 1 km, so a hub stop or a short overlap never combines them. Two trips 1 min or less apart count as one chance to board, unless trips already come every 2 min or more often.\nWhen the combined trips are uneven, the stop shows a range or its own pattern’s figure instead of a flattering one. A stop card row shows the slower of the stop’s figure and the route card row’s, and its Overnight figure is the route card’s. Atlas never adds different routes together on the map.\n## Route Card Rows\nA route card has a row for each direction’s shared stretch and one for each branch or destination, each with its own figure for the selected period. A direction without branches has one row.\nAfter the figure, a row can say when service starts or stops (“every 12 min until 9:40 PM”), say that it comes more often partway through, slower part first (“every 32 min, then every 17 from 4:37 PM”), or name the long gap that sets the figure. A range (as in the glossary’s Every N min) means the wait varies between the two. A range a row shows by itself runs to at most 4 times its fast end. A row whose trips don’t come at a consistent gap reads “Irregular”, and a row with waits over an hour needs at least 4 of its own trips for a number.\n## The Hour Chart\nThe hour chart on a route card has one bar for each hour, from 6 AM to 5 AM the next morning. A bar’s height is how many trips come that hour, on one scale for the whole route, so a bar for every 10 min is twice as tall as one for every 20 min. Its figure is the middle gap between that hour’s trips, or the average gap if that is longer, with trips in the same minute counted once.\nEach hour shows the slower direction, read at the measuring stop. For a direction with branches, it shows the route card’s shared stretch figure, not the branches added together.\n## Band Qualification and Tolerance\nThis band test decides whether a pattern counts as consistent service, as opposed to infrequent or occasional service. Atlas tests the tightest band first and requires enough departures to cover the analysed span at that band. For a target of T minutes, the minimum trip count is based on ceil(span ÷ T).\nA gap at or below T passes directly. A slightly longer internal gap can count as a near miss when it is no more than T + max(5 min, 15% of T). The number of allowed near misses is tier-specific and capped at three:\nTarget band | Near-miss limit | Allowance\n10 min | 15 min | 10% of gaps\n15 min | 20 min | 10% of gaps\n20 min | 25 min | 5% of gaps\n30 min | 35 min | 5% of gaps\n60 min | 69 min | 5% of gaps\nAtlas rounds the percentage down, but allows at least one near miss once there are 8 or more gaps, and never more than three. A first or last gap that is genuinely at the edge of service may receive a separate allowance up to T + 10 min. That edge allowance also uses one of the same near-miss slots, and at least four departures must remain after the edge treatment is applied. A gap beyond the relevant limit, or too many near misses, disqualifies the band and Atlas tests the next slower one.\nThe wait from the start of a time period to its first trip, and from its last trip to the period’s end, counts like any other gap. A route that starts late or stops early in a period no longer passes the filter for it on the gaps between its trips alone. Where it is the true start or end of the day’s service, the wait gets the edge allowance described above.\nThese allowances handle ordinary schedule rounding and small deviations without turning a genuinely uneven route into a frequent one. A large gap is still a failure even if the median looks good, and the final tier is the fastest band that survives the full check. Every mode, bus, rail and streetcar alike, is graded on the same 5, 8, 10, 15, 20, 30 and 60 min bands; the 5 and 8 min bands count as 10 and are not separate options in the main map filter.\n## Frequency Bands\nThe main Frequency control currently exposes service at ≤10, ≤15, ≤20, ≤30 and ≤60 min. The filter and the line colour use the route’s worst-direction cadence, so a route whose slowest direction runs less often than every 60 min appears as infrequent. Occasional service is hidden by default.\n## Sustained Service and Long Gaps\nA median alone can hide an important gap. For example, departures might be every 30 min during a period except for one 180 min gap. Atlas keeps additional coverage and longest-gap signals so a route can be marked as uneven instead of presenting the median as the whole story.\nFrequency tiers therefore require sustained service across the relevant window. A route does not qualify for a fast tier simply because it has a short burst of frequent trips at one edge of the period.\nWhen a route operates only during part of the day, Atlas records that absence as an empty period rather than copying its operating-period value into the rest of the day.",
+  "note": "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give.",
+  "docsLink": "https://www.transitatlas.fyi/about/docs#frequency"
+ }
```

## explain-glossary

```diff
- {
-  "topic": "glossary",
-  "about": "the glossary: headway, frequency tier, route rating, service periods, branch, shared stretch and more",
-  "text": "## Glossary\nBranch. One of several paths under one route number, such as trips that split to different destinations or turn back early. The route card lists each one with its own frequency.\nConsistent service. Service whose gaps stay within a small allowance across the whole time period, not only in a short burst.\n“Every N min”. The time between trips in the selected period. A range such as “every 8–25 min” means your wait is between the two. On a card it’s one row’s waits, and in a list it runs from the lowest to the highest number on the route’s card.\nFrequency. How often a route runs. Atlas shows what the schedule promises, not what happened on the street.\nFrequency tier. A broad band, such as ≤10, ≤15, ≤20, ≤30 or ≤60 min, used to colour and filter routes on the map. The filter and the legend show it as “≤10 min”.\nGTFS. A standard set of files describing transit routes, stops, trips, calendars and shapes. Agencies publish it, and Atlas reads it.\nGTFS-Flex. GTFS extensions for demand-responsive service, including service areas, location groups, virtual stops and booking rules.\nHeadway. The time between one scheduled departure and the next. For a rider who just missed a bus, it is roughly the wait for the next one.\nIrregular. Shown for a time period when a route runs but its trips don’t come at a consistent gap, so there is no frequency to give. Route cards, tables and lists say “Irregular”.\nOccasional. School runs, a few trips a day, on-demand. “Hide occasional routes” hides them.\nPMTiles. A single archive format that lets the map request only the vector-tile regions it needs.\nProvenance. The source, schedule period, freshness state, review status and correction history attached to an Atlas result.\nRoute rating. A route’s line colour and filter result come from its slowest direction. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch gets its own figure on the route card but doesn’t set the route’s. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs steadily through the time period, and the slowest one sets the result. A branch that doesn’t run steadily through the period is left out.\nService class. The kind of service a route runs (regular, part-time or occasional).\nService period. A named time window, one of AM peak (6–9 AM), Midday (9 AM–3 PM), PM peak (3–7 PM), Evening (7–11 PM), Late (11 PM–2 AM), or Overnight (2–6 AM). Each period is measured on its own. A quiet evening is not hidden by a busy midday.\nShared stretch. The part of a route where its branches run together, and riders there get every branch’s trips. The card shows it as “Shared stretch”. It sets the route’s colour and filter result, and each branch is read on its own.\nUneven service. Service that runs through the whole time period, but with gaps that vary.",
-  "note": "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give.",
-  "docsLink": "https://www.transitatlas.fyi/about/docs#glossary"
- }
+ {
+  "topic": "glossary",
+  "about": "the glossary: headway, frequency tier, route rating, service periods, branch, shared stretch and more",
+  "text": "## Glossary\nBranch. One of several paths under one route number, such as trips that split to different destinations or turn back early. The route card lists each one with its own frequency.\nConsistent service. Service whose gaps stay within a small allowance across the whole time period, not only in a short burst.\n“Every N min”. The time between trips in the selected period. A range such as “every 8–25 min” means your wait is between the two. On a card it’s one row’s waits, and in a list it runs from the lowest to the highest number on the route’s card.\nFrequency. How often a route runs. Atlas shows what the schedule promises, not what happened on the street.\nFrequency tier. A broad band, such as ≤10, ≤15, ≤20, ≤30 or ≤60 min, used to colour and filter routes on the map. The filter and the legend show it as “≤10 min”.\nGTFS. A standard set of files describing transit routes, stops, trips, calendars and shapes. Agencies publish it, and Atlas reads it.\nGTFS-Flex. GTFS extensions for demand-responsive service, including service areas, location groups, virtual stops and booking rules.\nHeadway. The time between one scheduled departure and the next. For a rider who just missed a bus, it is roughly the wait for the next one.\nIrregular. Shown for a time period when a route runs but its trips don’t come at a consistent gap, so there is no frequency to give. Route cards, tables and lists say “Irregular”.\nOccasional. School runs, a few trips a day, on-demand. “Hide occasional routes” hides them.\nPMTiles. A single archive format that lets the map request only the vector-tile regions it needs.\nProvenance. The source, schedule period, freshness state, review status and correction history attached to an Atlas result.\nRoute rating. A route’s line colour and filter result come from its slowest direction. Where a direction’s branches run together along a shared stretch of at least 5 stops and 1 km, Atlas reads that stretch as one, and its figure is the direction’s. Each branch gets its own figure on the route card but doesn’t set the route’s. Where the branches share no such stretch, as at a hub, Atlas reads each branch that runs consistently through the time period, and the slowest one sets the result. A branch that doesn’t run consistently through the period is left out.\nService class. The kind of service a route runs (regular, part-time or occasional).\nService period. A named time window, one of AM peak (6–9 AM), Midday (9 AM–3 PM), PM peak (3–7 PM), Evening (7–11 PM), Late (11 PM–2 AM), or Overnight (2–6 AM). Each period is measured on its own. A quiet evening is not hidden by a busy midday.\nShared stretch. The part of a route where its branches run together, and riders there get every branch’s trips. The card shows it as “Shared stretch”. It sets the route’s colour and filter result, and each branch is read on its own.\nUneven service. Service that runs through the whole time period, but with gaps that vary.",
+  "note": "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give.",
+  "docsLink": "https://www.transitatlas.fyi/about/docs#glossary"
+ }
```

## edge-bad-day

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "2",
-  "name": "2 — Division St - Train Station",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min from 6:56 AM",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min from 6:56 AM"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 57,
-    "shown": "every 57 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 57 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": null,
-    "first": "6:02 AM",
-    "last": "11 PM",
-    "breaks": [],
-    "from": "VIA Rail Station"
-   },
-   {
-    "direction": null,
-    "first": "7:30 PM",
-    "last": "10:57 PM",
-    "breaks": [
-     "7:42 PM–10:57 PM"
-    ],
-    "from": null
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "4:42 AM",
-   "last": "11 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Division Street",
-    "from": "VIA Rail Station",
-    "to": "Guthrie / Joyce",
-    "stops": 49,
-    "trips": 31
-   },
-   {
-    "direction": "1",
-    "towards": "Bus Terminal",
-    "trips": 2
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "2",
+  "name": "2 — Division St - Train Station",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min from 6:56 AM",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min from 6:56 AM"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 57,
+    "shown": "every 57 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 57 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": null,
+    "first": "6:02 AM",
+    "last": "11 PM",
+    "breaks": [],
+    "from": "VIA Rail Station"
+   },
+   {
+    "direction": null,
+    "first": "7:30 PM",
+    "last": "10:57 PM",
+    "breaks": [
+     "7:42 PM–10:57 PM"
+    ],
+    "from": null
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "4:42 AM",
+   "last": "11 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Division Street",
+    "from": "VIA Rail Station",
+    "to": "Guthrie / Joyce",
+    "stops": 49,
+    "trips": 31
+   },
+   {
+    "direction": "1",
+    "towards": "Bus Terminal",
+    "trips": 2
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```

## edge-now-kingston

```diff
- {
-  "agency": "Kingston Transit",
-  "route": "2",
-  "name": "2 — Division St - Train Station",
-  "mode": "Bus",
-  "day": "Weekday",
-  "figure": "waitMinutes is the typical wait",
-  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its steady branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
-  "periods": [
-   {
-    "period": "AM peak",
-    "hours": "6–9 AM",
-    "waitMinutes": 30,
-    "shown": "every 30 min from 6:56 AM",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min from 6:56 AM"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Midday",
-    "hours": "9 AM–3 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "PM peak",
-    "hours": "3–7 PM",
-    "waitMinutes": 30,
-    "shown": "every 30 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 30 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Evening",
-    "hours": "7–11 PM",
-    "waitMinutes": 57,
-    "shown": "every 57 min",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "every 57 min"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Late",
-    "hours": "11 PM–2 AM",
-    "waitMinutes": null,
-    "shown": "Irregular",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    },
-    "cardLines": [
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Division Street",
-        "value": "Irregular"
-       }
-      ]
-     },
-     {
-      "direction": null,
-      "lines": [
-       {
-        "label": "to Bus Terminal",
-        "value": "Irregular"
-       }
-      ]
-     }
-    ]
-   },
-   {
-    "period": "Overnight",
-    "hours": "2–6 AM",
-    "waitMinutes": null,
-    "shown": "no service",
-    "filter": {
-     "wait": null,
-     "keptAt": null
-    }
-   }
-  ],
-  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
-  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
-  "directionSpans": [
-   {
-    "direction": null,
-    "first": "6:02 AM",
-    "last": "11 PM",
-    "breaks": [],
-    "from": "VIA Rail Station"
-   },
-   {
-    "direction": null,
-    "first": "7:30 PM",
-    "last": "10:57 PM",
-    "breaks": [
-     "7:42 PM–10:57 PM"
-    ],
-    "from": null
-   }
-  ],
-  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
-  "runsAllNight": false,
-  "service": {
-   "first": "4:42 AM",
-   "last": "11 PM",
-   "breaks": []
-  },
-  "branches": [
-   {
-    "direction": "0",
-    "towards": "Division Street",
-    "from": "VIA Rail Station",
-    "to": "Guthrie / Joyce",
-    "stops": 49,
-    "trips": 31
-   },
-   {
-    "direction": "1",
-    "towards": "Bus Terminal",
-    "trips": 2
-   }
-  ],
-  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
-  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
-  "now": {
-   "used": "Weekday, Midday (9 AM–3 PM): it's 12:30 PM Wed in America/Toronto",
-   "holidays": "Atlas reads the day of the week only, not holidays: on a public holiday the agency may run a Sunday or holiday schedule instead."
-  },
-  "window": "12:30–1:30 PM",
-  "hourly": [
-   {
-    "towards": "Division Street",
-    "timesAt": "Guthrie / Joyce",
-    "byHour": [
-     {
-      "hour": "12–1 PM",
-      "every": "every 30 min"
-     },
-     {
-      "hour": "1–2 PM",
-      "every": "every 30 min"
-     }
-    ]
-   },
-   {
-    "towards": "Bus Terminal",
-    "byHour": [
-     {
-      "hour": "12–1 PM",
-      "every": "no trips"
-     },
-     {
-      "hour": "1–2 PM",
-      "every": "no trips"
-     }
-    ]
-   }
-  ],
-  "windowNote": "The window 12:30–1:30 PM overlaps these Atlas periods: Midday (9 AM–3 PM). Hourly figures are the typical wait in trips leaving that hour.",
-  "hourlyNote": "Each column is one branch's own frequency by hour, measured at the same stop as the map (timesAt): the stop where the map and the route card's hour chart read that part of the route, or the branch's end stop where it has none. Where that stop is on a stretch several branches share, the column counts all their trips and its towards names each of them. On a long route those hours can run later than departures from the first stop. Such a column's sharedStretch names the stretch all those branches run, by its first and last stops, and each hour's eachBranch gives each branch's own frequency: the column's figure holds only on that stretch, so say where it applies and how often each branch runs on its own. Branches that end at the same stop share their trips, so the direction as a whole runs more often than any one column says. For departures at one stop, use stop_frequency.",
-  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
-  "scheduleValidThrough": "2027-05-02",
-  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
-  "source": "Atlas's published schedule data for this agency.",
-  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
-  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
- }
+ {
+  "agency": "Kingston Transit",
+  "route": "2",
+  "name": "2 — Division St - Train Station",
+  "mode": "Bus",
+  "day": "Weekday",
+  "figure": "waitMinutes is the typical wait",
+  "periodsRead": "The whole route, not one stop: its slower direction's main stretch plus its consistent branches. stop_frequency gives one stop's departures, so the two can differ (#2025).",
+  "periods": [
+   {
+    "period": "AM peak",
+    "hours": "6–9 AM",
+    "waitMinutes": 30,
+    "shown": "every 30 min from 6:56 AM",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min from 6:56 AM"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Midday",
+    "hours": "9 AM–3 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "PM peak",
+    "hours": "3–7 PM",
+    "waitMinutes": 30,
+    "shown": "every 30 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 30 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Evening",
+    "hours": "7–11 PM",
+    "waitMinutes": 57,
+    "shown": "every 57 min",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "every 57 min"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Late",
+    "hours": "11 PM–2 AM",
+    "waitMinutes": null,
+    "shown": "Irregular",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    },
+    "cardLines": [
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Division Street",
+        "value": "Irregular"
+       }
+      ]
+     },
+     {
+      "direction": null,
+      "lines": [
+       {
+        "label": "to Bus Terminal",
+        "value": "Irregular"
+       }
+      ]
+     }
+    ]
+   },
+   {
+    "period": "Overnight",
+    "hours": "2–6 AM",
+    "waitMinutes": null,
+    "shown": "no service",
+    "filter": {
+     "wait": null,
+     "keptAt": null
+    }
+   }
+  ],
+  "branchSharedNote": "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (two trips a minute or less apart count as one): say it is read at that stop. A combined figure holds only between the named stops, and for riders boarding there. waitMinutes and shown are still the whole route's grade.",
+  "cardLinesNote": "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. Give them beside the grade, never in place of it: waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
+  "directionSpans": [
+   {
+    "direction": null,
+    "first": "6:02 AM",
+    "last": "11 PM",
+    "breaks": [],
+    "from": "VIA Rail Station"
+   },
+   {
+    "direction": null,
+    "first": "7:30 PM",
+    "last": "10:57 PM",
+    "breaks": [
+     "7:42 PM–10:57 PM"
+    ],
+    "from": null
+   }
+  ],
+  "directionSpansNote": "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from), times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. Give each direction's first and last with its name; for a rider's last train from a stop use stop_frequency.",
+  "runsAllNight": false,
+  "service": {
+   "first": "4:42 AM",
+   "last": "11 PM",
+   "breaks": []
+  },
+  "branches": [
+   {
+    "direction": "0",
+    "towards": "Division Street",
+    "from": "VIA Rail Station",
+    "to": "Guthrie / Joyce",
+    "stops": 49,
+    "trips": 31
+   },
+   {
+    "direction": "1",
+    "towards": "Bus Terminal",
+    "trips": 2
+   }
+  ],
+  "branchesNote": "Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a \"via\" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route's trips. For how many trips run between two stops, use trip_time.",
+  "ownFiguresNote": "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another. Any sum, ratio, share or time you work out from these is yours: say so in the same sentence (\"by my count\", \"my estimate\"), never as Atlas's figure.",
+  "now": {
+   "used": "Weekday, Midday (9 AM–3 PM): it's 12:30 PM Wed in America/Toronto",
+   "holidays": "Atlas reads the day of the week only, not holidays: on a public holiday the agency may run a Sunday or holiday schedule instead."
+  },
+  "window": "12:30–1:30 PM",
+  "hourly": [
+   {
+    "towards": "Division Street",
+    "timesAt": "Guthrie / Joyce",
+    "byHour": [
+     {
+      "hour": "12–1 PM",
+      "every": "every 30 min"
+     },
+     {
+      "hour": "1–2 PM",
+      "every": "every 30 min"
+     }
+    ]
+   },
+   {
+    "towards": "Bus Terminal",
+    "byHour": [
+     {
+      "hour": "12–1 PM",
+      "every": "no trips"
+     },
+     {
+      "hour": "1–2 PM",
+      "every": "no trips"
+     }
+    ]
+   }
+  ],
+  "windowNote": "The window 12:30–1:30 PM overlaps these Atlas periods: Midday (9 AM–3 PM). Hourly figures are the typical wait in trips leaving that hour.",
+  "hourlyNote": "Each column is one branch's own frequency by hour, measured at the same stop as the map (timesAt): the stop where the map and the route card's hour chart read that part of the route, or the branch's end stop where it has none. Where that stop is on a stretch several branches share, the column counts all their trips and its towards names each of them. On a long route those hours can run later than departures from the first stop. Such a column's sharedStretch names the stretch all those branches run, by its first and last stops, and each hour's eachBranch gives each branch's own frequency: the column's figure holds only on that stretch, so say where it applies and how often each branch runs on its own. Branches that end at the same stop share their trips, so the direction as a whole runs more often than any one column says. For departures at one stop, use stop_frequency.",
+  "mapLink": "https://www.transitatlas.fyi/?route=kingston%3A%3A2&day=Weekday",
+  "scheduleValidThrough": "2027-05-02",
+  "scheduleValidThroughNote": "Give the schedule's end date with the figures, in the same answer: the schedule runs until May 2, 2027.",
+  "source": "Atlas's published schedule data for this agency.",
+  "credit": "[Contains information licensed under the Open Data Licence – City of Kingston.](https://cityofkingston.ca/media/wtpgpkb0/gis_license_opendata.pdf)",
+  "creditNote": "Give this credit word for word at the end of the answer, keeping its markdown link exactly as given (the linked words are the licence's name; show no bare address): the data's licence requires it."
+ }
```
