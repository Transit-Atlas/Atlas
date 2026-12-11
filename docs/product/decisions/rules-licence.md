# Settled rules: Licence fit

Current rules on this topic: what each does, why, and where it came from. Check here before asking Ryan anything, and do not re-ask what a rule answers; a rule with no new evidence against it stands. The reasoning behind each is in the [decision log](README.md). All topics: [Decisions](../DECISIONS.md).

- **Sources has one line above the agency credits: "Licences and attributions."**
  - What: About > Sources puts exactly that text above the agency pills, in the page's intro style. It claims nothing about which agencies are listed (the list is the agencies whose licence requires credit, plus MBTA's MassDOT credit).
  - Why: Ryan approved it word for word. He rejected the three drafted sentences ("Feel like all those options sound gossipy") and "Agencies that ask for a credit" ("sounds bad tho"), and wants wording that doesn't imply every agency is listed.
  - Source: [decision log](2026-11.md) (2026-11-26), CIV-3096

- **A public feed with no written licence or terms is usable**
  - What: an agency whose feed is public and has no written licence or terms is usable on the map, cards, History and the MCP; a licence check looks only for restricting terms. A feed behind a login isn't public, and site terms that bar distribution without consent are written terms.
  - Why: schedules are mostly fact, and Atlas shows readings, not raw downloads. He said he may be being optimistic, so these rows stay marked "No licence found" in the licence table.
  - Source: [decision log](2026-11.md) (2026-11-26), CIV-3014

- **When Atlas asks for permission (CIV-4824)**
  - What: the six rules above, word for word, plus the "if Atlas ever charges" line.
    1. A public feed with no written terms: Atlas uses it everywhere it shows data, and asks no one.
    2. Written terms that allow use: Atlas follows them, including any sign-up and any credit line they ask for.
    3. Terms that bar sharing with other tools, or need the agency's consent: on the map, cards and History; off the MCP until the agency agrees in writing. These are the only agencies Atlas asks, and only for the MCP.
    4. Atlas never hands out an agency's feed file.
    5. If an agency asks Atlas to remove or change its data, Atlas does it promptly, whatever its terms say.
    6. Emails about data problems are heads-ups, never permission requests (except rule 3).
    - If Atlas ever charges (not today: Ryan, "we dont sell any products"): before the first charge or ad, re-read every agency's terms for commercial or fee clauses (Metrobus clause 3, NICE, Pace, Knoxville's "Can I sell this data to other developers? No, you cannot.", Carson City's "Using or modifying this site's materials and information for commercial or profit-making purposes is prohibited", CIV-4687), get permission or leave those agencies out of anything paid, and have a lawyer check the approach.
  - Why: Ryan: "I think all those strategy recommendations make sense". Atlas is free today, and its pages show readings, not the feed. Asking only where terms need consent keeps about 450 feeds without written terms in use with no wait.
  - Source: [decision log](2026-12.md) (2026-12-09), CIV-4824

- **Atlas adds a layer; it doesn't change the agency's data**
  - What: Atlas's readings (frequencies, grades, map colours, cards, History) are a layer on the agency's data, not changes to it, so licence clauses against modification or derivative works don't bar the map, cards or History. A fix that restores what the agency meant (a cut-off or garbled stop name, a wrong route type) is also a layer. Giving something a new name of Atlas's choosing is not. Licence fit is judged separately for the MCP, which passes figures on to other AIs: clauses on redistribution or API-style sharing are judged for it on their own, as the WMATA entry does.
  - Why: Ryan: "Because we don't change the data - we just "add" a layer on to it". On fixes: "But those "small" corrections - like fixing a stop name (not renaming it!) I think would be fine". On the MCP: "So then we should treat the MCP as separate".
  - Source: [decision log](2026-11.md) (2026-11-26; extends 2026-11-22 "MTA and NJ Transit readings are reads, not changes"), CIV-3066

- **Purpose-limit, non-commercial and LA Metro picks (2026-11-27, CIV-3066)**
  - What: map, cards and History fit, and the MCP fits, for Madison, VIA, Green Bay, CTA, CUMTD and TheRide (purpose limit); Fairfax is on the MCP only with its credit line "Visit fairfaxconnector.com for more information" in the answers. NICE and Pace fit the map, and the MCP while Studio is free; they come off it or get permission before Studio charges or ads run (CIV-3112). LA Metro fits the MCP. Bee-Line stays on the map, cards and History by Ryan's override ("Honestly that seems dumb so I am ok overriding that one"), not because its terms allow it; its MCP exclusion stays.
  - Why: Ryan picked Strategy's verdicts for groups 1, 3 and 5; credit lines go in the map's info panel (CIV-3003).
  - Source: [decision log](2026-11.md) (2026-11-27), CIV-3066

- **Published studies name agencies with restrictive terms**
  - What: a published study (the coverage study, CIV-3110 C) counts and names the agencies with restrictive licence terms. No agency is excluded or anonymised.
  - Why: Ryan: "But naming them is just journalism is it not?"
  - Source: [decision log](2026-11.md) (2026-11-27), CIV-3110 C

- **Reuse of what Atlas shows or answers needs credit; the code stays all rights reserved**
  - What: the Terms' Licence section lets anyone share and reuse Atlas's maps, charts, figures, exported images and Atlas Studio MCP answers if they credit Atlas. Crediting an agency whose licence requires it is the user's responsibility; Atlas shows agency credits where it can but doesn't guarantee them. Other written terms (for example a paid agreement) override this. LICENSE stays all rights reserved.
  - Why: Ryan: "require credit to atlas and agency when required", "a cutout for unless x has permission otherwise ie like a transit agency paying for atlas", and "it is not our responsibility to inform them if they need to credit an agency (though we try to)".
  - Source: [decision log](2026-12.md) (2026-12-07), CIV-4471
