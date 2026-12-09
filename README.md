# Atlas

A unified regional transit atlas: multiple analytical map views on processed GTFS from many agencies.

## Problem

Transit data is published agency by agency as GTFS feeds, so planners can't easily compare service across agencies or see how often a route is scheduled to run. Atlas puts any number of feeds on one continuous map, coloured by how often each route is scheduled to run. Frequent service stands out. Everything else fades.

## Features

### Public

On [transitatlas.fyi](https://www.transitatlas.fyi).

- **Frequency map**: Every route is coloured by a frequency tier worked out per direction from the feed's departure times. A route only earns a tier when every direction passes. Predictable part-time service stays separate from genuinely irregular routes.
- **Filters**: By agency, mode (bus, rail, ferry and so on), frequency, day (weekday, Saturday, Sunday) and time of day. One setting hides occasional routes such as school runs.
- **Search**: Find a route across all agencies by number or name.
- **Route cards**: Click a route to see its headway through the day, direction by direction, with the periods it does not run regularly.
- **Stop view**: Click a stop to see every route serving it and its headways.
- **Agency pages**: A page per agency, an agencies index and area pages listing routes by weekday frequency. Agencies with expired feeds stay listed with a notice.
- **Map image export**: Download or share the current map as an image.
- **Compare mode**: Two synced maps side by side, each with its own day and time (desktop and tablet).
- **Phone bottom sheet**: Route and stop cards open as a bottom sheet on phones.

### Beta

On [beta.transitatlas.fyi](https://beta.transitatlas.fyi) only.

- **History**: How a route's frequency changed across archived schedule periods, for a handful of agencies with usable archives.
- **On-demand zones**: On-demand service areas and an On-demand filter.

### Developer

Not on either site yet.

- **Live**: Pages showing how a route actually ran against its schedule, from recorded vehicle locations.
- **Night**: A research view of overnight service.
- **Atlas Studio**: Tools for transit agencies, plus an MCP server at [mcp.transitatlas.fyi](https://mcp.transitatlas.fyi) that lets the AI tools people already use answer questions from Atlas's schedules. Open to invited testers only.

## Stack
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS, React Router, IndexedDB caching
- **Mapping**: MapLibre GL JS, deck.gl, PMTiles, CARTO base map
- **Pipeline**: Node.js / tsx, JSZip, PapaParse, GTFS-Realtime protobuf bindings, Tippecanoe
- **Infrastructure**: Vercel (hosting; the site updates once a day from `main`), Cloudflare R2 (public map artifacts, private GTFS and history archives, retained GTFS-RT snapshots), Cloudflare Workers (Atlas Studio MCP server, daily deploy trigger, GTFS-RT recorder), Cloudflare D1 (MCP tester links and usage), GitHub Actions (weekly feed refresh on Mondays, daily feed checks and Live report refreshes)
- **Analytics**: Umami and Google Analytics 4 for privacy-conscious feature usage measurement, Vercel Web Analytics and Speed Insights for page views and real-user performance
- **Error reporting**: Sentry
- **Automation**: Anthropic API (bug triage and feed checks)
- **Testing**: Vitest

## Mentions
- [MobilityData awesome-transit: GTFS Based Visualizations](https://github.com/MobilityData/awesome-transit#gtfs-based-visualizations)
- [City of Toronto Open Data gallery](https://open.toronto.ca/gallery-item/atlas/)

---

- [Roadmap](./docs/roadmap/ROADMAP.md)
- [Documentation](./docs/README.md)
- [Changelog](./CHANGELOG.md)

Created by Civic Minds
