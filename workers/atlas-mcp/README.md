# Atlas Studio MCP, hosted pilot (CIV-1840)

A Cloudflare Worker that serves Atlas Studio's published-data tools (`mcp/tools.ts`: list, rank, route frequency, routes at a frequency, compare, routes near, route history, routes by hours, schedule changes, buses needed, and with `LIVE_TOOLS` on, route_now, stop_now, network_now, route_reliability, route_bunching, route_speed and network_slow_spots (the last two read Live's Speed files from `atlas-mcp-live`); stop_now reads atlas-live-read's /live/stop through the `LIVE_READ` service binding) over MCP's Streamable HTTP, read-only. route_now reads the Live recorder's bucket (`atlas-live`, binding `MCP_LIVE_ARCHIVE`) read only; the weekly Live figures come from `atlas-mcp-live`. **Address (CIV-4245, 2026-12-05):** `https://mcp.transitatlas.fyi`, a custom domain on the Worker; new tester links are built on it (`shared/mcpTesters.ts` `MCP_PILOT_ORIGIN`, the one value the MCP page, scripts and the deploy check read). The original `https://atlas-studio-mcp.rhanna-334.workers.dev` stays on, so links made before keep working. **First test deployment (2026-11-18):** on workers.dev only, from `wrangler.pilot-test.jsonc`, with D1 `atlas-studio-mcp` and the `ADMIN_TOKEN` secret (kept in `~/Developer/Credentials/Atlas Studio MCP admin for Atlas.env`). The split files for eight agencies ship inside the Worker as static assets (`test-data/`, built by `mcp/splitRelease.ts`, git-ignored; nothing is in R2), so only those agencies answer. Invocation logs are off because the link carries the token. Everything below can also be run locally with `wrangler dev`.

**Deploys (CIV-3111, 2026-11-27; CIV-3258, 2026-11-28):** automatic, with the site. The daily deploy run (`.github/workflows/vercel-daily-deploy.yml`, started at 10:05 UTC by the `workers/daily-deploy-cron` Cloudflare cron (CIV-3277), or "Run workflow" for deploy-now) calls the Vercel Deploy Hooks, reads main's commit straight after the atlas hook (the commit the site builds), type-checks the Worker at that commit and runs `wrangler@4.164.0 deploy -c wrangler.jsonc` (code only; the Worker reads the release on R2 itself) with the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets, then checks `/health?check=1` answers with that commit (`BUILD_SHA`) and at least 500 agencies. A failed deploy or check fails the run; a failed atlas hook deploys neither. No hand deploys (to test a change the Mac can't show, upload a throwaway version: CIV-3257); D1 migrations are still applied by hand before the run that needs them.

**Setup steps for each AI app and CLI (CIV-4287):** kept in one place, the setup help page (`/internal/mcp/setup`, linked from the MCP page's Connect section; words in `shared/mcpDocsCopy.ts` `MCP_SETUP`). It lists an app only once the MCP test tally lists it (`mcpSetupApps`, the same filter as Studio's AI page), so untested apps never show (Ryan, 2026-12-06: "Why are there instructions for ones we haven't tested yet"). Don't copy them here.

## How it works

- **Data:** reads the split release files (`shared/mcpSplitStore.ts`) from `<DATA_ORIGIN>/atlas/releases/<releaseId>/mcp/`, found through the release pointer the map reads (`/atlas/release.json`, re-read every minute), so it follows each release by itself. Files of one release are cached at the edge for a day. The files are built by `mcp/splitRelease.ts` and ride the next batched data rebuild (an upload to R2 is the manager's call).
- **Private link per tester:** `POST /t/<token>/mcp`. Only a hash of the token is stored; the link is shown once when the tester is made. Revoking stops the link at once.
- **Fair use:** 30 calls a minute per tester or agency link and 120 per Internal link (CIV-7286; rate-limit bindings, approximate and per location) and `DAILY_CALL_CAP` calls a day (300), counted from the log; a link can have its own, set on the MCP page and kept on its record (CIV-4222). Internal links skip the daily cap, shared or their own, and keep their limit a minute (CIV-4347). Refused links (unknown, revoked or expired) count toward a per-address limit on the same binding (addressLimit.ts, the caller's address hashed with the Worker's secret, never stored raw); past it, further refusals do no database work, and a refusal writes at most one log row an hour per address and link. A good link is looked up first and always answered, because assistants call for many people from shared addresses. Needs migration `0013_connection_addr_hash.sql` applied to D1 before deploy.
- **Log (Ryan, 2026-11-18):** every call is stored with its arguments, the `question` and `question_id` the assistant fills in, the answer returned, the time it took and the release. It is for improving the tools and data only. Every tool asks for both (required since 2026-11-22; the ID is shared by every call made for one question, so the usage page counts questions as well as calls); the tools ignore them, and the server still answers when an assistant leaves them out. Needs migration `0002_question_id.sql` applied to D1 before deploy.
- **Delete paths per tester:** `DELETE /admin/testers/<name>/log` removes their log; `DELETE /admin/testers/<name>` removes the tester and the log.

**Over the limit (CIV-4354):** a link over its daily cap gets one answer from every tool: how long until it can ask again ("in about N hours": the counted call whose ageing out brings it under the cap; no clock time, since the server can't know the person's zone), an offer to request more, and a link to `/more/<ref>`, a short page on this Worker (`ref` is the start of the token's SHA-256, never the token). The `request_more_use` tool (hosted only, in tools/list after the shared tools) skips the daily cap and goes through its own `REQUEST_MORE_LIMIT` (3 a minute per link, shared with the page). Both file the same Linear item (CIV, Atlas, Waiting on Ryan; one open item per link) through the `LINEAR_API_KEY_MCP_REQUESTS` secret; the person is asked only what they use Atlas Studio for (and an optional email), and Ryan sets the new cap. A given email goes only into its own comment on the item ("Reply to: ..."); the daily cron deletes that comment, and replaces any copy of the email elsewhere on the item with "(email deleted)", once the item is Done or Canceled (the page and tool promise "Your email is only used to reply to this request and will be deleted afterwards."). Nothing raises a cap by itself: once Ryan approves, set the link's "Calls a day" on the MCP page.

## Admin (needs `Authorization: Bearer $ADMIN_TOKEN`)

| Call | Does |
|---|---|
| `POST /admin/testers {"name":"..."}` | Makes a tester and returns their link, once |
| `GET /admin/testers` | Lists testers with call counts |
| `POST /admin/testers/<name>/revoke` | Stops their link |
| `GET /admin/testers/<name>/log?limit=100` | Their calls, newest first |
| `GET /admin/usage` | Calls and questions per day (UTC), every tester together, for the last 28 days (the MCP page's usage chart) |
| `DELETE /admin/testers/<name>/log` | Deletes their log |
| `DELETE /admin/testers/<name>` | Deletes the tester and their log |

## Our own checks on a link (CIV-5974)

To check an Internal link without the call counting, send the header `x-atlas-check: 1` (shared/mcpLinks.ts `MCP_CHECK_HEADER`, `isInternalCheckFor`). On an Internal link the call is logged as a check and left out of the link's counts, daily cap and call log, the Agency and Testing lists, and MCP Analytics; on any other link a call counts as a normal call. With curl: `-H 'x-atlas-check: 1'`. In a Claude Code MCP entry: `"headers": {"x-atlas-check": "1"}`. `mcp/goldenWorker.mjs` and `mcp/measureCpu.mjs` send it already. Never test on an agency's link without telling the manager first.

## Run it locally

All local: no deploy, and no Cloudflare KV, D1 or R2 writes (`wrangler dev --local` keeps state in `.wrangler/`, which git ignores).

```bash
cd workers/atlas-mcp
printf 'ADMIN_TOKEN=local-only\nMCP_DATA_BASE=http://127.0.0.1:5311\n' > .dev.vars   # git ignores it
# 1. build the split files for a few agencies (or a full set) into a folder and serve it
ATLAS_ROOT=<main checkout> nice -n 15 npx tsx ../../mcp/splitRelease.ts /tmp/mcp-split TTC "Hamilton Street Railway"
python3 -m http.server 5311 --bind 127.0.0.1 --directory /tmp/mcp-split &
# 2. the local database and the Worker
npx wrangler@4.164.0 d1 migrations apply atlas-studio-mcp --local
npx wrangler@4.164.0 dev --local --port 5312
# 3. a tester, then the golden answers through the Worker
curl -X POST localhost:5312/admin/testers -H 'Authorization: Bearer local-only' -d '{"name":"Me"}'
node ../../mcp/goldenWorker.mjs <link from step 3> <golden file>
```

`MCP_DATA_BASE` (local only) replaces the release pointer with a folder served over HTTP. A Worker restart is needed after rebuilding the files: the tools keep the release they loaded.

## Before the real deploy (the manager decides each)

- The D1 database exists (id in both configs) and is migrated. Choose the rate-limit `namespace_id` (a placeholder is in the config) and the real `DAILY_CALL_CAP`.
- Switch from `wrangler.pilot-test.jsonc` (bundled files) to `wrangler.jsonc` (reads the release on R2) once the files are uploaded.
- Measured CPU per call on the deployed Worker, cold: 30–84 ms (route_history 84, rank_agencies 76, TTC route 52 82, TTC 29 32, list_agencies 30); warm calls are far less. The free plan's limit is 10 ms per request; all calls returned ok, so confirm which plan the account is on. To fit 10 ms: History per agency, a slimmer ranking index, a slimmer catalog.
- Upload the split files to `atlas/releases/<id>/mcp/` with the next data rebuild; History (8.4 MB) and the ranking index (4.9 MB) are each read whole, so split History per agency if memory on a busy isolate becomes a problem.
- The pilot note must say requests are logged (what the log keeps is above).
- `npm run typecheck:mcp-worker` checks the Worker and the MCP files; `npx wrangler@4.164.0 types --include-runtime=false` refreshes `worker-configuration.d.ts` after a config change.

## Adding Atlas to Microsoft 365 Copilot (Copilot Studio) (CIV-4241, partial)

Agency setup guide, recorded click by click in Claude in Chrome on 2026-12-05. **Partial:** the first try stopped at step 8 (licence); steps after it are still to be recorded.

**Before you start:** you need a Copilot Studio licence or the agent-maker role from your IT admin. A university or locked-down work tenant may not have it. Without it, Copilot Studio still lets you open the editor and fill in every form, and only fails when you add the server or save. You also need your own private Atlas link (`<your Atlas link>`, one per person, from Atlas).

1. Open https://copilotstudio.microsoft.com, signed in with your work account. Home ("Hey <name>, ready to transform?") shows the cards Agent, Workflow and App (preview).
2. Click the **Agent** card. A blank agent editor opens, its name field ("Untitled Agent") selected and its status Draft. The right-hand panel lists Model, Channels, Skills, Tools, Knowledge, Connected agents and Memory.
3. Type the name **Atlas**.
4. In **Tools**, click **+**. The "Add a tool" dialog opens (tabs Featured, MCP, Connectors, Workflows; a search box; a **+ Add** button).
5. Click **+ Add**, then **Model Context Protocol (MCP)**.
6. In "Add MCP server", fill in:
   - Server name: **Atlas**
   - Server description: *Answers questions about transit routes from Atlas's published schedules: frequency, first and last trips, history.*
   - Server URL: `<your Atlas link>`
   - Authentication: **None** (the default)

   Then click **Add**.
7. Without a licence: after about 10 seconds a red banner says "Can't create MCP server. Try again." Pressing Add again says "Choose a different server name. This name is already in use.", but no server appears under Tools.
8. Without a licence, **Save** (top right, "Save (Ctrl+S)") shows "Issue while creating. You don't have permission to create agents. Ask your admin to grant you the right role, then try again. User license not found". **The guide stops here.** Close the tab and discard the draft.

Still to record, once an account with the licence is available: saving the agent, adding the MCP server (Create, Create a new connection, Add to agent), one test question in the test pane, then **Channels > Teams and Microsoft 365 Copilot > Add channel**, and opening the agent in Copilot.

## Adding Atlas to Claude Web (claude.ai) (CIV-4242)

Agency setup guide, 2026-12-05. The steps for adding the connector come from Anthropic's help page, [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), because Claude in Chrome can't open claude.ai's Plugins or settings pages; Ryan checked them on 2026-12-05. The steps for using it in a chat were clicked through live in Claude in Chrome.

**Before you start:**
- **Any Claude plan works.** Free, Pro, Max, Team and Enterprise can all add custom connectors. On Free you get one custom connector.
- **On Team or Enterprise, an owner adds it first.** Owners add Atlas for the whole organisation, and you then connect it yourself (see below). On Enterprise, people with a custom role that includes "Manage access to Libraries" can add it too.
- **You need your own Atlas link.** It's your private link (`<your Atlas link>`), one per person, from Atlas.

**Free, Pro and Max** (checked on a Free account, 2026-12-05):
1. In Claude, open **Plugins** in the sidebar (Anthropic's help page still calls it Customize > Connectors).
2. On the Plugins page, click **Add** (top right, beside the All, Connectors and Skills filters), then **Add custom connector**. The same menu also has Upload plugin, Create a plugin, Create with Claude and Add marketplace.
3. The "Add custom connector" box opens. Paste `<your Atlas link>` into **Server URL** and click **Continue**.
4. The next screen fills in **Name** as **Atlas Studio** ("The server supplied this name. Check it before you add.") and **Sign-in method** as **No sign-in** (marked Detected). Leave both, and leave **Other options** (Add extra header) alone: the link itself is your key.
. Open the **Permissions** tab on that page. Every tool starts as **Needs approval**, so Claude would ask before each one. Beside **Read-only tools**, open the menu at the right (it shows **Mixed** once any tool differs) and pick **Always allow**. All of Atlas's tools are read-only.

**Team and Enterprise:**
1. An owner goes to **Organization settings > Connectors**, clicks **Add**, hovers **Custom** and selects **Web**.
2. The owner enters the server URL, clicks **Continue**, then **Add**.
3. Each person then opens **Plugins** in the sidebar and clicks **Connect** on Atlas.

**Using it in a chat:**
1. Open a new chat. Click **+** at the lower left of the message box. The menu lists Upload or add files, Skills, Connectors and more.
2. Point to **Connectors**. The submenu shows **Add connector** and **Manage connectors**, then one toggle per connector.
3. Turn **Atlas Studio** on. The toggle is per conversation. **Tool access** at the bottom of the submenu sets which tools Claude may use.
4. Ask a route question, for example "How often does the 504 run right now?" The first time Claude uses an Atlas tool it asks "Claude wants to use How often a route runs from Atlas Studio", with **Deny**, **Always allow** and **Allow once**. If you skipped step 6, this comes up once for each tool: set them all at once under **Permissions** instead.

These steps are Ryan's own test on claude.ai (2026-12-05). The Claude desktop app and Claude Code aren't covered until Ryan has set Atlas up in them himself (CIV-4922; checklists CIV-5520 and CIV-5002).
