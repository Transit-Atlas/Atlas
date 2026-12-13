# Changelog

All notable changes to this project will be documented in this file.

See [CHANGELOG_ARCHIVE.md](CHANGELOG_ARCHIVE.md) for earlier history.

## [Unreleased]
- **Atlas is smaller on a computer**: text, pills, buttons and panels open at the size they had at 80% browser zoom, so nobody has to zoom out to see the map; phones are unchanged.
- **Where the Data Comes From says what readers get, not the fine print**: the agencies' own schedules, kept current. How often Atlas checks for new schedules is now in the Docs.
- **Atlas Studio's AI tools read a cut-off like "ends before 1 AM" as that night**: it was read as 1 AM before any trip ran, so MiWay and Calgary listed no routes and SEPTA none of its 174.
- **A long press on the map opens its menu on an iPhone**: Report a problem and Copy link to this spot were right-click only, and iPhone Safari has no long-press menu of its own.
- **Docs describe the stop card and Report a problem as they work today**: a stop's row reads its own destination's trips at that stop, and right-clicking the map opens the report form.
- **Atlas Studio's AI tools say which routes a combined frequency pairs, and can keep to one mode**: between two stops on the 505, the answer no longer silently counts the Line 2 subway with the streetcars.
- **Atlas Studio's AI tools list the closest names when a route, stop or agency isn't found**: an AI tool can try again with one of them instead of giving up with no figures.
- **Atlas Studio's AI tools say when they ignore part of a question**: an argument a tool doesn't take, or a part of the day the agency-wide lateness ranking can't apply, is named in the answer, and an empty agency name is asked for again instead of matching several agencies.

- **Atlas Studio's AI tools explain when a combined stretch reads differently from the route card**: asked how often the 504 runs from Spadina to Sumach, the tool's "every 3 min" now comes with the card's "every 5 min" and how far apart the trips really come, instead of two unexplained figures
- **Atlas Studio's AI tools say a nearby route's first and last trips are the whole route's**: Line 1's 1:20 AM last trip, timed at its first stop, was given as the last train at Bloor-Yonge.
- **Agencies whose schedule ended over 90 days ago leave the map, search and agency pages, and stay in History**: listing them only pointed planners at service that no longer runs; one comes back by itself when its agency publishes a new schedule
- **Agency lists keep each place in one piece and space rows evenly**: "Waterloo Region" no longer splits across lines, and a row with a Live or History tag is no taller than one without.
- **Atlas Studio's AI tools no longer give a route's start-of-line bunching as the whole route's**: route_bunching's starting share now says it covers only the first few stops of a direction, after two AI models read it as the route's figure
- **Every agency names the place that runs it**: Durham Region Transit no longer reads "Oshawa" or YRT "Vaughan"; city agencies name their city, regional ones their region or county, and no place shows where the name already says it.
- **Atlas Studio's AI tools find the station asked for, not one that shares its name**: routes near "Finch Station" listed Line 6 at 0 m through Jane and Finch Station, about 8 km west.
- **Live's delivered share no longer says unseen trips didn't run**: it is the share of trips with a vehicle seen under their number, and the rest aren't a count of cancellations ([#1620](https://github.com/Transit-Atlas/Atlas-Internal/issues/1620))
- **Atlas Studio's AI tools split a route's unseen trips by hour and direction**: planners can see where and when trips went unseen, not just one share for the week.
- **Atlas Live records Grand River Transit's iXpress and ION, and MiWay's Express routes**: recording starts now so their reliability figures build up; they stay off the Live map until approved.
- **MCP Users table marks automated links**: links run by scripts (checks, question bank, model rounds) carry an Automated pill, so people's use stands apart; it's set per link on its card.
- **Live's weekly figures cover every TTC route**: late, bunched and delivered figures, the ranking and the AI tools' answers now include every bus and streetcar route Atlas records, not only the 33 the map follows.
- **New schedules found by the daily feed check go live again**: since Dec 5 the check found them but published none, so they waited for the weekly refresh (MARTA's new timetable among them)
- **Live vehicles move smoothly along their route**: between updates each vehicle glides along its line to where it was last reported, instead of jumping every 15 seconds, and never runs ahead of that point
- **Follow a vehicle on the Live map**: a Follow icon on the vehicle card keeps the map on that vehicle until you drag the map or close the card
- **The Live vehicle card shows how the trip has gone, stop by stop**: the plain list is now a header with the vehicle, its direction and status, a strip of the stops it has left, each coloured on time, early or late, up to its next stop, and speed and update time in small print; on each update new stops slide in and figures fade, so the card no longer jumps
- **Studio's Status page marks agencies History reads at every schedule**: MBTA's History has a reading for every schedule since 2023, not one a year, and the History column now says so.
- **Atlas Studio splits a route's unseen trips by hour and direction, in its AI tools and on its Live route card**: planners can see where and when trips went unseen, not just one share for the week.
- **Atlas Studio's AI tools say whether one route changed in an agency's latest schedule**: checking a route meant paging through every change the agency had; give the route and the answer is that route alone (added, removed, its frequency before and after, or no change).
- **The MCP explains a missing delivered-trips figure**: routes whose trips are all very short (Viva Yellow) gave a bare blank; the answer now says Atlas has no figure and why
- **Atlas Studio's AI tools give each route card line's longest scheduled wait beside its typical one**: "every 42 min" on YRT 85 on Sunday midday comes with its longest wait of 51 min, read from the same gaps the card uses.
- **Live vehicles point the way they're going on every feed**: vehicles from feeds that send no heading (YRT on Yonge) were plain circles beside other routes' arrows; they now point along their route, or the way they last moved
- **Live shows Durham Region Transit's 900 series (PULSE 900, 901, 915, 916 and routes 902, 905, 917)**: Atlas recorded them, but the map left them out; 920 and 921 stay off while their trip numbers don't match the schedule.
- **Live shows Brampton Transit's five Züm routes, credited to Brampton Transit**: Atlas recorded them, but the map left them out.
- **Live shows every York Region Viva line (Blue, Purple, Orange and Yellow)**: it showed only Blue, so York Region's rapid network looked like one line.
- **A route's weekday line reads its own weekday trips when weekend trips share its destination name**: Ulster's UPL to Poughkeepsie Train Station would have lost its every 120, because longer weekend trips with the same name decided which weekday trips were read ([#1607](https://github.com/Transit-Atlas/Atlas-Internal/issues/1607))
- **Live figures find a line by its full name**: asking for "Viva Yellow" now gives Viva Yellow's figures, not a note that Atlas doesn't record it.
- **Live route cards say in words when bus locations are old**: the orange clock icon is gone; a grey "Locations last updated at 2:04 PM" line under the route name says it instead
- **Studio's Live route card is the Live app's card**: a route's panel in Studio now shows the same card as the Live map, hour chart and all, so the two can't drift apart
- **Old Night Service links open the map**: /apps/night led to a missing page since the research pages aren't public.
- **Atlas Studio's route table shows each time of day's longest scheduled wait under its figure**: a route that runs every 42 min with one 51 min wait now says so.
- **Atlas Studio's AI tools answer for routes whose feed has no route line, such as Pittsburgh's Monongahela and Duquesne inclines**: the tools skipped every such route, so asking for MI answered for another route instead.
- **The Live vehicle card names the stop where its lateness was measured as "Last stop passed"**: the old label "Left" could read as a direction.
- **Atlas Studio's AI tools give late, bunched and gapped figures for the TTC's Ten-Minute Network bus routes**: Live records and analyses them, but only the streetcars' figures were published, so the tools said Atlas had none ([#1560](https://github.com/Transit-Atlas/Atlas-Internal/issues/1560))
- **An agency's data credit reads as separate lines again**: the licence name no longer runs straight into the sentence the licence requires.
- **Atlas Studio's AI tools work out vehicles needed at any frequency, to the second (7.5 or 7:30), on weekdays, Saturdays and Sundays**: planners were told "no figure" for every 9 or every 5, so a route already running every 8 could only be priced as a cut. A frequency between the map's tiers is worked out as typed and the answer says which map colour it would be drawn in; agencies built before this say so until their next rebuild.
- **Studio's Fleet gives each mode its own row, with its own in-service and scheduled counts, for an agency running more than buses (TTC: subway, light rail, streetcars, buses)**: one combined vehicle count mixed trains of several cars with single buses.
- **Seasonal timetables reach the map when they start**: a big frequency change from an agency's new schedule that has started now goes through, listed in the publish report, instead of waiting for approval; changes within the same schedule still wait.
- **Choosing a city in Live opens on its routes**: picking Burlington opened zoomed out to Toronto with Burlington in a corner, because the map framed the whole area Live polls instead of the agency's own routes
- **Back from a Live bus goes back to its route**: opening a bus from a route card and pressing back landed on a Live list with only that route; it now returns to the route card as it was, and the back link names the route
- **Live route cards list each direction once**: a route without timetable rows showed each direction's figures and then a second list of the same directions; each direction's buses now sit under its own figures, and labels like "East to Appleby GO" no longer read "To East to"
- **The internal MCP page's error rates count real failures only**: answers to a name Atlas couldn't match (no such agency, route or stop) are counted apart as "No match", so tools that get many typos no longer look broken.
- **History no longer calls re-read schedules "read the older way"**: Brampton 1's Dec 2026 schedule already showed the map's grade (Evening every 37 min) but was still named as an older reading.
- **Hour-by-hour figures use one rule everywhere**: the map's stored hour values could read two buses 4 minutes apart as "every 4" (Brampton 31, weekdays 8–9 PM) while the hour chart said every 24; they now read the same middle-or-average gap as the chart ([#1373](https://github.com/Transit-Atlas/Atlas-Internal/issues/1373))
- **Two trips a minute apart count as two chances to board**: stops counted a pair of streetcars or trains a minute apart as one, so TTC 506 at College and Elizabeth read every 7 in the AM peak where both trips give every 5; only trips in the same minute now count as one.
- **Atlas Studio's AI tools never give a share of routes over 100%**: a route with no frequency in a part of the day could count as meeting the bar while not counting as running, giving "177 of the 176".
- **Atlas Studio's AI tools count a stop's early-morning trips in the right part of the day**: a trip before 6 AM (Kingston route 2 at 4:42 AM) now counts in Overnight at the stop, as the stop card shows it, so stop and trip-time counts agree.
- **Atlas Studio's standards check says when a period fails by the map's rule though its typical wait passes**: HSR 6's PM peak (every 20 min, but only until 6:18 PM) read as a mistaken fail against "every 30"; the answer now says the map keeps it only at every 60 and why ([#1563](https://github.com/Transit-Atlas/Atlas-Internal/issues/1563))
- **The map's key is now one pill, as tall as About Atlas and the other pills beside it**: only its colour bar matched before, so the white card around it stood taller; any extra key line sits in a small card above.
- **Atlas Studio's coverage answer explains which metros it lists**: it counted 48 Canadian metros but listed 10 with no reason given, and its rule read "20% covered at 30 min and 0% at 15 min"; it now gives both counts and says the rule in plain words ([#1572](https://github.com/Transit-Atlas/Atlas-Internal/issues/1572))
- **Atlas Studio's late-stop list covers every part of the day again when one part is asked about**: it listed only that part's stops, so assistants called stops late "in the evening only" that are late at midday too.
- **Atlas Studio's right-now answers no longer call a stop a long wait when vehicles have gone past it**: Hamilton's B-Line read a 24-minute wait at Queenston at Nash though a bus had since passed stops beyond it; stops vehicles went around (a diversion or lost readings) are now listed apart ([#1573](https://github.com/Transit-Atlas/Atlas-Internal/issues/1573))
- **On-demand zones no longer carry rider rules such as the age to ride alone**: Atlas doesn't give how-to-ride information, and Atlas Studio's AI tools were passing these on ([#1570](https://github.com/Transit-Atlas/Atlas-Internal/issues/1570))
- **Atlas Studio's AI tools list a route's stops along the pattern most of its trips run, and name the other patterns' own stops**: the TTC 504's list ran along Queen St West, a pattern few cars take, so cars on King St West read as off the route ([#1562](https://github.com/Transit-Atlas/Atlas-Internal/issues/1562))
- **Atlas Studio no longer says "no service" overnight when a route's first trip leaves before 6 AM**: Kingston 2's 4:42 AM trip, in the published timetable, read as no Overnight service; the answer now gives that trip and says Atlas has no frequency for it ([#1605](https://github.com/Transit-Atlas/Atlas-Internal/issues/1605)).
- **Live's agency weeks are 7 days again, and every route reads the same week**: TTC's this week and last week each showed 8 days sharing Dec 4, because two routes with early cars out on a day the recordings hadn't reached yet started their weeks a day later
- **Live counts a route's Saturdays and Sundays when they were recorded fully**: the TTC 504's Sundays were dropped as bad recording days because they were held to weekdays, and its Sunday service starts later; each weekend day is now held to the other one of its kind
- **Atlas Studio's AI tools give a route's trip time over its main pattern, as the Live page does**: the 501 Queen read a 19-minute scheduled trip, the average of every short and partial trip, against the Live page's 29 ([#1557](https://github.com/Transit-Atlas/Atlas-Internal/issues/1557))
- **History shows no figure for a part of the day the map calls Irregular**: History read the slowest stored figure across a route's rows and skipped the map's checks, so MBTA 29 on weekday late nights read every 79 min in History while the map read Irregular; History's figures now match the map's.
- **A route card calls a line's buses evenly spaced only by the same test a stop uses**: a line every 12 min with one 21-minute gap counted as even on the card but not at its stops; about 2% of card rows now read uneven where one gap is 1.6 to 1.75 times the usual wait
- **Route cards leave off a row in a part of the day when its buses don't run then**: Yakima 2's "to City Hall", a short trip that runs only from 6:00 to 6:45 AM, showed an empty figure at midday and in the PM peak
- **Atlas Studio's live vehicle answers say when a vehicle's next stop is several stops past the last one it was seen passing**: TTC 504 car 4632 read Shaw St passed, King & Bay next, 12 stops on, as if they were next to each other; and a vehicle the Live map wasn't listing showed with no number ([#1593](https://github.com/Transit-Atlas/Atlas-Internal/issues/1593))
- **Atlas Studio's AI tools rate a live gap against the stop's real schedule**: at King & Spadina a 13.5 min gap on a stretch scheduled every 5 read "even" because the stop had no figure, and the route-wide answer gave one stop two different scheduled gaps; both now read the stop card's figure, and a gap with no schedule to compare is no longer called even.
- **Atlas Studio's AI tools say which days a route's late stops count**: a TTC 501 stop showed more departures than the whole route for the week, because the stops count both recorded weeks; the answer now gives those days.
- **Atlas Studio's AI tools give true distances to nearby agencies**: around Hamilton, Hamilton Street Railway read 3 km away, farther than Burlington Transit; Atlas now keeps each agency's stops on a finer grid for this.
- **Atlas Studio's AI tools tell every assistant to give the schedule's end date and label its own sums**: some assistant apps drop Atlas's opening instructions, and in a 50-question test most answers left the end date out ([#1584](https://github.com/Transit-Atlas/Atlas-Internal/issues/1584)).
- **Atlas Studio's route search finds a service named as the agency**: "West Coast Express" listed three unrelated agencies and credited one of them; it now names TransLink's WCE, and guessed agencies carry no data credit ([#1591](https://github.com/Transit-Atlas/Atlas-Internal/issues/1591)).
- **Atlas Studio's first-trip explanation no longer names one route's example**: it cited OC Transpo 7's 4:30 AM trip on every route, including OC Transpo 7 on Saturdays, when no such trip runs ([#1588](https://github.com/Transit-Atlas/Atlas-Internal/issues/1588)).
- **Atlas Studio's AI tools compare a route's past and present by the figures each row shows**: a TTC 504 comparison cited a 2015 "main stretch every 4 min" whose row read every 5, and left out today's shared stretch; both sides now use only the main stretch their rows show.
- **Bangor's route cards name where each bus goes**: they read "to 300" and "to 000 Transit Center", the feed's stop codes; they now read the place in each route's name ("to Capehart"), "to Transit Center", and nothing for the O loop ([#1528](https://github.com/Transit-Atlas/Atlas-Internal/issues/1528))
- **Atlas Studio's branch figures name branches as the route card does**: Brampton 511's branches read "to Direction 1" and "to Direction 2" where the card says 511 under its Eastbound and Westbound headings ([#1602](https://github.com/Transit-Atlas/Atlas-Internal/issues/1602)).
- **A route's weekday line reads its own weekday trips when weekend trips share its destination name**: Ulster's UPL to Poughkeepsie Train Station would have lost its every 120, and SEPTA 98 to Norristown showed no figures for parts of the day though it runs every 30, because longer weekend trips with the same name decided which weekday trips were read ([#1607](https://github.com/Transit-Atlas/Atlas-Internal/issues/1607))
- **Ulster's weekday buses name where they go, not a code**: KS-SB read "to KS_2025" because a Saturday-only trip pattern already had the name "Kingston Plaza", though the two never run on the same day ([#1528](https://github.com/Transit-Atlas/Atlas-Internal/issues/1528))
- **Ulster's weekday buses name where they go, not a code**: KS-SB read "to KS_2025" because a Saturday-only trip pattern already had the name "Kingston Plaza", though the two never run on the same day; Saturday's KPL-NB reads "to Kingston Plaza / UCAT Golden Hill", the two places its trips end ([#1528](https://github.com/Transit-Atlas/Atlas-Internal/issues/1528))
- **A destination named from the trip's last stop drops a bay in brackets**: "North Temple Station (Bay B)" reads "North Temple Station", as "Bay 6" without brackets already did; UTA 223 now names its ends instead of reading "to 338" ([#1528](https://github.com/Transit-Atlas/Atlas-Internal/issues/1528))
- **Atlas Studio's AI tools say where a range's figures come from**: a spread between directions, or one branch's late-night figure, was called "the quietest part of the route"; the answer now names the direction or card line, and an all-day route's long first gap no longer reads as service starting partway.
- **Atlas Studio's AI tools give a route direction's breaks from all of its trips**: Kingston route 2 toward the Bus Terminal listed one evening break though its first trip is at 4:42 AM and the next not until 7:30 PM.
- **Atlas Studio's AI tools give a route's real last trip, for each direction and the whole line**: King County Metro's E Line southbound read a last trip at 8 PM though it runs until 3:52 AM; the last trip now comes from the timetable, as the first already did.
- **Atlas Studio's service-standard check says which last trip a late wait counts from**: HSR 11 failed on a "last trip (11:20 PM)" beside a last trip of 1:10 AM; the wait now names the last trip to start before midnight, in either direction ([#1596](https://github.com/Transit-Atlas/Atlas-Internal/issues/1596)).
- **Atlas Studio's Live route answers give the route's own weeks**: TTC routes read 8-day weeks sharing a day, from the whole agency's dates, beside figures counted over different days ([#1598](https://github.com/Transit-Atlas/Atlas-Internal/issues/1598)).
- **Atlas Studio's answers label the figures assistants mixed up**: a schedule change's typical wait now says "typical wait" beside its grade, History's newest row says it is read the older way when today's map row follows it, and the fleet tool tells assistants to call any estimate their own ([#1585](https://github.com/Transit-Atlas/Atlas-Internal/issues/1585), [#1586](https://github.com/Transit-Atlas/Atlas-Internal/issues/1586)).
- **Atlas Studio's AI tools give one frequency for a route at a stop, the stop card's**: West Coast Express at Waterfront read "every 35" on the card and "every 38" beside it; a card line's time ("from 4:19 PM") now names the stop it is read at ([#1558](https://github.com/Transit-Atlas/Atlas-Internal/issues/1558))
- **Atlas Studio's AI tools say plainly when Atlas has no past schedules for an agency**: for agencies with neither History nor a schedule comparison, the schedule-changes answer said no comparison was built yet called one "the only past one" ([#1567](https://github.com/Transit-Atlas/Atlas-Internal/issues/1567))
- **Atlas Studio's AI tools give a line-wide break only when every direction has it**: the West Coast Express read a break from 8:40 AM to 3:50 PM, though it runs west in the morning and east in the afternoon; each direction's own breaks are still given with its first and last trip
- **Atlas Studio's list of Boston's recorded routes now names them the way its ranking does**: it called the Silver Line 741–751 instead of SL1–SLW and left out Mattapan and the Green Line, so the two lists didn't read as the same routes ([#1579](https://github.com/Transit-Atlas/Atlas-Internal/issues/1579))
- **Atlas Studio's TTC lateness ranking says which recorded routes it can't rank, and why**: it listed 9 streetcars while saying 33 routes are recorded, with no reason for the rest ([#1560](https://github.com/Transit-Atlas/Atlas-Internal/issues/1560))
- **Atlas Studio's live stop answers name where the buses at that stop go in the current part of the day**: westbound 501 Queen at Spadina read "to Long Branch" at midday, though every midday trip there goes to Humber; it used the whole direction's name
- **Atlas Studio's next-arrival times at a stop agree with their minutes-away**: "in 7 min" could sit beside 12:29 against a 12:23 reading, a minute off, since the minutes were rounded from seconds while the clock times were cut to the minute ([#1571](https://github.com/Transit-Atlas/Atlas-Internal/issues/1571))
- **Atlas Studio names routes once when a search finds an agency by a route name**: LA Metro's E Line read "Metro E Line Metro E Line", because the route's short and long names were joined even when they were the same ([#1566](https://github.com/Transit-Atlas/Atlas-Internal/issues/1566))
- **Atlas Studio's AI tools say when trips leave in close pairs**: Dufferin Station southbound read every 7 min from 68 departures in 6 hours, and dividing the hours by the departures gave every 5; the answer now says the trips come in pairs 2 minutes apart ([#1569](https://github.com/Transit-Atlas/Atlas-Internal/issues/1569))
- **Atlas Studio's AI tools say why a route reads "Irregular" beside a slow wait when its cards give a figure**: Guelph 99's weekday Late read Irregular with a wait of 85 beside cards saying every 15 min until 1:03 AM, with no word that the wait is counted to the end of the period ([#1380](https://github.com/Transit-Atlas/Atlas-Internal/issues/1380))
- **Atlas Studio's Overnight answer names a route's first trip when it leaves before 5 AM**: OC Transpo 7 said its morning trips start in the 5 AM hour while its first trip leaves at 4:30 AM ([#1581](https://github.com/Transit-Atlas/Atlas-Internal/issues/1581))
- **Atlas Studio's AI tools give each direction's first trip when it runs before 5 AM**: OC Transpo 7 read a first trip at 4:30 AM for the route beside "during the 5 AM hour" for both directions; the westbound now says 4:30 AM ([#1576](https://github.com/Transit-Atlas/Atlas-Internal/issues/1576))
- **Atlas Studio's stop answers read a station's platforms as one station**: asking for MiWay's Kipling Terminal or Kipling Station only listed its platforms to pick from, and the transfer tool said no stop had that ID
- **Atlas Studio's AI tools say when a route's figures are the schedule only**: asked how late TTC 29 runs, the answer gave its scheduled last trip without saying Atlas Live doesn't record the route, so there is no figure for how it actually runs ([#1561](https://github.com/Transit-Atlas/Atlas-Internal/issues/1561))
- **Atlas Studio's AI tools find a line named with its system in front**: "SkyTrain Expo Line" answered that TransLink has no such route; it now finds the Expo Line, as "CTrain Red Line", "O-Train Line 1" and "Link 1 Line" find theirs ([#1580](https://github.com/Transit-Atlas/Atlas-Internal/issues/1580))
- **The Terms of Service and Privacy Policy fill their gaps**: the Terms now say that using Atlas means agreeing to them, that paid agreements with agencies come first, who covers losses from misuse, and that Ontario law and Toronto courts apply; the Privacy Policy names who is responsible for personal information and where to complain. Each page shows the contact email once, in its Contact section.
- **Atlas Studio's AI tools give each streetcar branch its own hourly frequency**: the 504 to Broadview read every 4 min by the hour beside its route card's every 10, a figure taken from the shared King St stretch ([#1565](https://github.com/Transit-Atlas/Atlas-Internal/issues/1565))
- **Buses marked "Not in Service" or "Out of Service" never show as a route or destination, in any city**: these empty trips were left out only for agencies Atlas had listed one by one, so a new feed's could slip through.
- **Atlas Studio's AI tools count the gaps bunched at your own cut-off, not every gap**: "bunching as under 4 minutes" on TTC 510 gave a count of 23,561, every gap recorded, beside the bunched share; each figure now gives how many meet the cut-off and how many were counted ([#1574](https://github.com/Transit-Atlas/Atlas-Internal/issues/1574))
- **Atlas Studio's AI tools no longer say an agency runs no routes when its routes just have too few trips for a frequency**: Ontario Northland read "No routes run on weekdays in the Midday" though 16 of its routes run then ([#1564](https://github.com/Transit-Atlas/Atlas-Internal/issues/1564))
- **Atlas Studio's AI tools can rank agencies with the fewest frequent routes first**: "which Ontario agencies have the fewest routes every 30 minutes" only had the most-first list; agencies with no service in that part of the day are named apart instead of being ranked fewest ([#1532](https://github.com/Transit-Atlas/Atlas-Internal/issues/1532))
- **Atlas Studio's trip tools read each agency's current schedule**: trip times, transfer waits, service amounts and first trips came from timetables uploaded once on November 29, so 198 agencies whose schedule changed since were answered from the old one; every rebuild and refresh now uploads them ([#1568](https://github.com/Transit-Atlas/Atlas-Internal/issues/1568))
- **Atlas Studio's AI tools no longer give 0 km for routes whose km Atlas hasn't measured yet**: TTC 504 and 7 read 0 km with every trip called shapeless, because the published timetables predate km; they now say Atlas has no km figure yet ([#1568](https://github.com/Transit-Atlas/Atlas-Internal/issues/1568))
- **Atlas Studio's AI tools say a night route on the same street runs overnight only**: TTC 29's answer gave the night 329 a "break" from 6:24 AM to 1:48 AM, its daytime off-hours read as a gap in its service ([#1530](https://github.com/Transit-Atlas/Atlas-Internal/issues/1530))
- **Atlas Studio's AI tools explain why a route's History switches between a range and one number**: TTC 29 read every 8–16 min in 2024 and 2026 but every 8 in 2025, and answers took the switch for a service change; only some schedules hold the busier shared stretch's figure ([#1531](https://github.com/Transit-Atlas/Atlas-Internal/issues/1531))
- **Atlas Studio rankings of every agency now fit in an AI chat**: each agency names its first 10 routes meeting the bar (the counts stay whole), since full lists ran a PM-peak every-30 ranking to about 102,000 characters, too long for Claude Code to show ([#1555](https://github.com/Transit-Atlas/Atlas-Internal/issues/1555))
- **Atlas Studio's agency rankings say when they show fewer agencies than asked**: asking for 100 quietly returned 20, the most a ranking shows, with the note after every row where answers missed it
- **The home map opens lighter, once a release carries day files**: it reads only the chosen day's routes and reads the other days when you switch day, compare or open a card, so the first view blocks the page less
- **More of History's recent weeks are re-read the way the map reads routes**: saves from the latest refreshes kept their older reading (Brampton 1's December evening read every 20, not 37)
- **A route card no longer says "This route has no trips" when its own rows show trips then**: MTD 130 Silver weekday Late read "no trips from 11 PM–2 AM" under buses every 20 minutes, because its late-night trips run under a second route id ([#1552](https://github.com/Transit-Atlas/Atlas-Internal/issues/1552))
- **The home page's map does less work while it starts**: its empty overlays were handed fresh empty data on every update, which made the map re-read its route tiles about three times as often as needed.
- **Atlas Studio's AI tools name the buses that start partway when they set a route's slowest figure**: GO 12's weekday PM "every 30–66 min" called the 66 "the quietest part of the route", though it is the buses from Dundas St. @ Hwy. 407 Park & Ride.
- **Atlas Studio's route standards check counts the wait to the edge of the hours asked**: "every 30 from 6 AM to midnight" passed TTC 925, whose last bus leaves at 10:07 PM; first and last waits now count for any frequency asked and at a span's own start and end.
- **Atlas Studio's AI tools find agencies by the names people type**: "KCM", "Greater Cleveland RTA", "Tri-County Link" and "Niagara Region Transit" said no agency matched, and a question with no part of the day now says the period is missing instead of "Unknown period \"undefined\"".
- **The fare-free research page's summary table fits on phones**: its share and wait columns were cut off at the screen edge.
- **History's figure for the current schedule matches the map's**: History saved one direction's own wait, so Brampton 1's weekday evening read every 20 in History but every 37 on the map.
- **The Atlas Live, Atlas Studio and MCP pages say what each lets you do, in one line under the title**: readers didn't know what "MCP" meant from its title alone
- **Stop cards no longer list a destination with no buses of its own at the stop in that part of the day**: Winnipeg BLUE at stop 60029 showed a Downtown row for the morning from Downtown trips that start further along the route
- **Atlas Studio's AI tools say which trips set a route's slower graded figure**: TransLink's 99 "every 23 min" beside "every 3 min" now names the Boundary Loop short turns, so the two figures no longer read as a contradiction.
- **Route cards list buses that start partway along the route, even beside a branch row**: Brampton 5's evening buses from Gore Meadows were left off the card because the direction already had a "to Bovaird West" row.
- **"From" rows show only where their start runs at least 8 trips that day in the day's hours**: some rows read a handful of school or early-morning trips as a service by adding up the whole week; those trips now join the nearest start's row.
- **Route cards name up to two long waits ("with gaps of 48 and 58 min") and none when there are three or more**: a card named its longest wait as the only one even when others were as long.
- **Atlas Studio's agency rankings answer again on the hosted server**: rankings failed with "Too many subrequests" because each agency's route names were a separate read.
- **Atlas's contact address is now ryan@transitatlas.fyi**: every contact link, the privacy policy, the terms and the security policy point to the Atlas address instead of a personal one
- **Outdated-schedule notices say since when Atlas has checked**: they said "since Jun 22, 2026" (when the counting began) even for schedules that ended later, such as Mountain Metro's on Oct 24, 2026
- **Atlas Studio keeps answering while a new data release's files upload**: a freshly started server said it had no schedule files instead of using the previous release's.
- **On phones the map's credit no longer runs under the round map button**: a long list of agency credits reached the corner; it now stops short, with the agencies that don't fit counted ("+3") and one tap away.
- **The map's colour key is the same height as the pills along the bottom of the map**: it matched the day and time pills instead, so it sat a little shorter than About Atlas and Feedback beside it.
- **Atlas Studio MCP links can expire: new External and Agency links stop working after 30 days unless another expiry is picked**: a link shared outside never ran out. Existing links are unchanged.
- **Atlas Studio's trip counts name any trip leaving before 6 AM**: trip_time counted it while the stop figure (which reads Atlas's periods) didn't, so Kingston 2 read 32 trips in one answer and 31 in another
- **The map on phones gets going sooner**: colouring the route lines at start-up took about half a second of a phone's time, and now takes a fraction of it, with the same colours.
- **A route's break in service now ends when its trips start again**: Atlas Studio gave the West Coast Express a break until 4:19 PM, though eastbound trains leave Waterfront at 3:50 PM.
- **Atlas Studio's schedule changes say when Atlas has no History for an agency**: answers for OC Transpo offered a year-by-year history Atlas can't give.
- **Asking Atlas Studio for more use sends the request again**: requests from the tool and the form failed with "couldn't be sent" because the hosted server couldn't reach Linear.
- **The map loads faster on first visit**: the About, Docs, legal and other text pages now load only when opened, and visit counting and error reporting start after the page is up, while errors from the first moments are still reported.
- **The About page shows what Atlas does before its research stories**: the stories now sit below the three feature cards
- **Atlas Studio's AI tools find routes and stations by the names riders use**: "Line 4 Sheppard" finds TTC's line 4, "Kipling Station" finds MiWay's Kipling Terminal, a search for Zum lists all five Zum routes, and "E Line" with no agency no longer suggests unrelated agencies, because each of these missed or matched too loosely.
- **The AI tools' link list no longer shows link tokens unless asked**: a plain read of the list can't leak a working link, since only Studio's MCP page asks for the full links.
- **The home page shows its text straight away while the map loads**: the page went blank until the map drew, so the first visit looked empty for seconds
- **Atlas Studio's AI tools give every destination row the route card shows**: a branch the card lists as "Irregular", or one that runs only part of the evening, no longer goes missing from the AI's answer (Metro Transit 10 on Sunday nights).
- **A route card's destination row says how often a bus to that place comes, not how often any bus passes (NJ Transit 27 to Branch Brook Park)**: rows read the whole shared stretch's figure, counting buses that never go there.
- **Atlas Studio's AI tools keep Atlas's rules in apps built on the Claude API**: answers no longer give fares or booking steps from memory there, because the rules now travel with each tool rather than only in a note that the API leaves out.
- **History reads every saved week the way the map reads a route today, on its main stretch**: weeks saved before December could jump against their neighbours, like TTC 501 reading every 24 in October 2017 because diversion buses set it; a week that can't be re-read says it was read the older way.
- **Atlas Studio's stop_now calls a live gap long or short against the figure the stop card shows**: it compared with the stop's raw timetable value, which can differ from the card where a stop reads a range, a shared stretch or several destinations
- **Atlas Studio's stop_now names the direction of a bus at a stop only lone trips serve**: since lone trips show on stop cards, its arrivals there came with no direction
- **Studio's map no longer draws every line thin and pale when you're away from the agency you last opened**: that agency's focus faded every other agency's lines even when it was nowhere in view, and faded lines now thicken with zoom like the rest
- **Switching into Studio shows its loading words in the map's usual loading pill, bottom right**: a second "Loading map…" pill still appeared mid-screen while the switch finished
- **LA Metro and Metra data show the credit their licences require, on the map and in Atlas Studio**: their terms ask for it, and the licences weren't read until now
- **A route card names one long wait only when it is at least 1.5 times the usual wait and 10 minutes longer**: small gaps on frequent routes, like 18 against 10, no longer get "with one gap" words, and the card and the pipeline now use one test.
- **The home page responds sooner on phones**: the map's route data is now prepared in the background and handed over in small pieces, instead of freezing the page for seconds while it loads.
- **A frequent route's card shows its range of waits instead of "Irregular"**: where buses come every 15 min or better but unevenly, riders see the shortest and longest wait, such as "every 8–22 min".
- **A part of the day that starts slowly and then settles reads "every N from [time]"**: TransLink 99's weekday morning read "every 23", the wait before the first bus, where buses come every 6 from 7:12
- **The internal Analytics page says why its figures didn't load, such as "Google Analytics timed out"**: it gave the same unexplained line whatever went wrong, so a passing failure couldn't be traced afterwards
- **Atlas Studio's AI tools recover after a failed read instead of failing until the next release**: a ranking question could keep failing after one interrupted call.
- **Atlas Studio no longer says an LA Metro branch starts at a bus yard**: route 40 toward Redondo Beach read "from Division 13 Layover"; it now starts at Patsaouras Transit Plaza, as trip names already skip layovers for LA Metro, Duluth and Santa Barbara.
- **The map's colour key shows each number inside its own colour**: one bar, as tall as the map's buttons, so each number can't be read against the wrong colour.
- **The "On this page" list stays put while scrolling wide pages such as MCP**: its column was only as tall as the list, so the list scrolled away with the page.
- **MCP's Tools and Connect pages list "← MCP" in their "On this page" list**: the way back sits with the other page links instead of a link at the foot of the page.
- **Agency pages now live at /agencies/<name>, beside the agency list**: every old /agency/ link, and every retired page such as Corridors and Fares, now forwards permanently on the server, so shared links keep working.
- **Stop cards list a route at a stop only its short-turn buses leave from (RTD 15 at 13th Ave & Lisbon St)**: the stop showed no row for the route, though 7 of its buses leave there each weekday.
- **The MCP page shows whether each kind of data is current**: a green, orange or red dot before Schedules, Live now and Live past, read from the data itself, with shorter sentences beside them.
- **The map's colour key lines each number up under its own colour, inside its card**: the numbers had slid one colour along, with Infrequent running past the bar and out of the key's background.
- **A route card's hour chart shows a small grey bar, "1 trip" or "2 trips", for an hour with buses but no regular frequency**: those hours were blank, as if no bus ran.
- **Atlas Studio's hour-by-hour answers match the route card's hour chart, and say "no trips" only when none run**: the two could give different figures for the same hour.
- **Opening Live, Fleet or Schedules in Studio leaves the map where it is**: opening a page moved the map to that agency's whole network, even with a view in the link.
- **Route lines keep their width as the map switches to detailed lines at zoom 8**: they used to get thinner at that point.
- **The Time menu's hover is smooth: rows ease their colour, and the line under Now glides open instead of jumping the rows below**: moving the pointer from Now onto its line shut it and snapped the menu.
- **Copied map links carry one zoom**: a link opened from an old address kept its old zoom beside the new one, so links held two zooms.
- **A route card no longer names a gap riders at its stop never get**: a row read at the map's stop took its "with one 40 min gap" from the route's last stop instead (King County Metro 49 late evening, where the longest wait is 30).
- **Atlas Studio's route frequency reads each line at the same stop as the route card**: its card lines read each row at the row's last stop, so a figure or gap could differ from the card's.
- **The Docs page explains how a route with branches is rated as the map now does it, and adds how the service day, Overnight, stops, route card rows and the hour chart are read**: it still said the slowest branch set a route's figure.
- **The Docs glossary says a route list's range runs from the lowest to the highest number on the route's card**: it described an older rule.
- **The Time menu's hover is smooth: rows ease their colour, and the line under Now glides open instead of jumping the rows below, in the menu and the phone's Time pills**: moving the pointer from Now onto its line shut it and snapped the menu.
- **Broome 7, Salt Spring 5, Flint Hills 4 and New Castle 7 count all their full-route trips**: a shorter path between the same ends was being left out as a part-route trip.
- **Broome 7 counts all its buses in both directions**: its other paths between the same ends were left out as part-route trips, so its peaks read every 75 and 100 minutes against a timetable of about every 40.
- **Hour bars no longer draw a route's next-morning start-up buses as night service**: one early trip before 2 AM was pulling in the 4-5 AM start-up trips after it.
- **Atlas Studio's route history comparison says which figure is which**: a row such as "every 18 → every 20" with the main stretch at 18 in both now names each number's measure, so it no longer reads as service getting worse.
- **Atlas Studio's route history no longer calls an older schedule's figure the map's grade**: schedules saved the older way give one direction's own wait, so Brampton 1's evening read every 20 in History but every 37 on the map. The answer now names those schedules and adds today's map figure beside them.
- **Zoomed out, the map fills in one frequency level at a time**: routes every 15, 20, 30 and 60 minutes each appear a zoom step apart, instead of in two big jumps, and every route still shows from city zoom.
- **Stop cards give each destination how often its own buses come at that stop (RIPTA 60 to Providence via W Main Rd)**: rows showed the route's figure measured at another stop, or none, so the number didn't match the buses there.
- **Stop cards say a route has no trips at a stop in a time of day when none stop there (CyRide 2 late at night)**: the card showed the trip count from another stop on the route.
- **The page name moves above "On this page" however slowly you scroll**: it only appeared after a fast scroll.
- **A short "On this page" list no longer scrolls up and down inside its box or fades at the top**: a list a pixel too tall for its box scrolled under the wheel, which read as a gap under the heading.
- **Atlas Studio's AI tools give a route that runs only part of a time of day in the route card's words, as Studio does ("every 60 min until 5:17 PM")**: schedule_changes gave the map's grade ("every 103 min") where Studio's Schedules page gave the card's words.
- **The map's loading pill counts the agencies still loading: "Loading 2 agencies…"**: it read "Loading 10 of 12 agencies" when those 10 had already loaded.
- **Atlas Studio's AI tools give each direction's first and last trip of a route (GO Lakeshore West westbound 6:10 AM to 11:47 PM), and say the card's "until 12:23 AM" is that last trip passing a later stop**: the route showed one first and last for the whole line, which looked like it disagreed with the late-night figure.
- **A route's only trips on a day show as their own row again (Clallam Transit 40 on Saturday)**: a day with only single trips read "no trips" because they were treated as one-offs with no timetable row to show on.
- **Atlas Studio's AI tools answer "every route against a frequency" in a fraction of the size (CTA Sunday every 10: from 90 KB to under 25 KB)**: big agencies' answers ran to 227 KB, so assistants skipped the tool; failing routes now come 40 at a time and passing routes by name.
- **Atlas Studio's AI tools give one "routes running" count for an agency and part of the day (NJ Transit weekday midday: 210, not 249 or 211)**: one tool counted a route with only a few trips as running and the others didn't, so shares and pass or fail totals sat on a different base than the map's.
- **Atlas Studio's AI tools name a route's lettered twin and the other agencies along it**: asked about Guelph's 99, an answer now names 99Lite as a separate route, and asked about Ottawa's route 7, it names STO (Gatineau) running alongside.
- **Restoring an agency from Atlas's feed archive uses the timetable in service, never one that hasn't started yet**: the restore could bring back a future timetable (Burlington's, starting January 10) in place of the current one.
- **Atlas Studio's AI tools say more plainly what Atlas doesn't give**: a late share counts weekends too, a coverage share isn't a grade of a city's transit, and a count of rows is the assistant's own. In a test round, assistants labelled these wrongly or guessed.
- **Atlas Studio's AI tools find a stop typed without its small words ("Cedarvale Station Bay 7")**: a stop named "Cedarvale Station at Bus Bay 7" wasn't found.
- **Atlas Studio's AI tools name the on-demand zones a place answer leaves out**: an answer about one zone guessed at the other zones' weekend service.
- **Atlas Studio's AI tools name each direction of a route's frequency lines as the route card does (TTC 504 eastbound and westbound, RFTA's own Inbound and Outbound)**: the lines carried no direction, so assistants guessed one from the destinations.
- **A new timetable is no longer held back for a Sunday "drop" that was only a busier one-off Sunday in the old week (GO Transit, Dec 2026)**: the check now reads the old timetable on the same week before refusing.
- **Studio's Schedules page lists every route that changed between an agency's two schedules, with both schedules' figures**: it showed only a count bar, so seeing which routes changed took a click per kind of change.
- **A route's card says a lone weekday trip runs in its period instead of "no trips" (Calgary 699 toward School Service, one 7:36 AM trip)**: the card read the trip as no service because the row has no figure.
- **A route's trip that runs its regular stops under another pattern now counts in its frequency (Kingston 602's 6:50 AM)**: it was left out as a one-off, so the map graded the route every 60 while its card said every 15.
- **A route's card says a lone weekday trip runs in its period instead of "no trips" (Calgary 699 toward School Service, one 7:36 AM trip)**: the card read the trip as no service because the row has no figure.
- **Studio's Schedules page no longer shows the hidden map's "0 routes, 0 agencies" footer over it, and an old Schedules link with ?agency= opens that agency's Schedules**: the footer counted a map the page covers, and the old link dropped back to Studio's opening map.
- **On Now, the map shows on-demand zones that run later on Fridays (Link On Demand until 10 PM, CyRide's Moonlight Express) on a Friday evening**: it read every weekday as Monday to Thursday, so Friday-only hours were hidden.
- **Atlas Studio's AI tools can list a route's stops in order, with the count and each branch's own stops (Kingston 2, Guelph 99, MBTA Red Line)**: assistants made stop lists up from memory.
- **Atlas Studio's AI tools check every route against a stated frequency and hours in one call, with first and last trips and pass or fail (Guelph weekday midday every 15)**: planners' questions took 26 or more separate calls.
- **Atlas Studio's AI tools now give a route's shared stretch with no stop named: where its branches run together, how often together, and each branch's own (Red Line: Alewife to JFK/UMass every 5 min, each branch every 10)**: asking for the combined frequency of a route's branches meant naming a stop first.
- **Atlas Studio's AI tools give agency totals, shares and ranks themselves (buses needed for a whole agency, "12 of the 40 routes running on weekdays", an agency's place of 31, agencies and routes by country)**: assistants added these up by hand and got them wrong (a bus total of 91, "16,205 routes").
- **Atlas Studio's AI tools compare a route between two dates, naming each schedule's exact date and the change in each part of the day (TTC 29, 2019 to now)**: asked how much frequency changed, an assistant had to line up the years by hand; agencies with no History (OC Transpo, Calgary) now say so plainly.
- **Corrected-data notices keep their "Technical details" link after a feed update**: the weekly refresh removed the link from five agencies whenever their feed changed.
- **In a row of option pills, only the picked one is filled**: the others had a grey fill too, so a row looked like several were picked.
- **Studio's Live, Schedules and Vehicles pages show their loading words in the map's own loading pill, bottom right**: they showed a loading card at the top left instead of where every other map says it's loading.
- **Atlas Studio's AI tools say Live's late and bunched measures describe past service, not right now**: an assistant explained the terms without saying when they were measured.
- **Atlas Studio's AI tools say when a route's Overnight trips are all the next morning's first (TTC 510)**: "some trips (6)" with no hour read as service in the middle of the night.
- **The Sources panel's search bar stays at the top while the list scrolls, as in the Agencies panel**: it sat below the intro, out of reach once you scrolled.
- **The Sources panel no longer lists Transitland as a schedule source**: no agency's schedule comes from it.
- **Atlas Studio's AI tools say a route's branch trip counts overlap and don't add up to its trips (SkyTrain Expo Line)**: an assistant added the branches to 454 trips against 427 between Waterfront and Metrotown.
- **Atlas Studio's AI tools count Ride CK's on-demand stops in each of its areas (Chatham, Wallaceburg)**: the answer said its stops were counted but gave no number, since every stop belongs to one of the two areas.
- **Atlas Studio's AI tools no longer say no trip leaves a stop for a route the timetable has leaving it (TTC 63 at Oakwood and St Clair)**: the answer said so while counting the 63's departures in the same reply.
- **Atlas Studio's AI tools say when a stop name asked names a different stop from the stop ID given, for stop frequencies and transfer waits alike**: "Oakwood & Eglinton" with stop 5916 answered for Oakwood and St Clair without a word.
- **Atlas Studio's AI tools ask for the two stops when a combined frequency is asked without them**: the answer read 'No stop matching ""'.
- **Atlas Studio's AI tools name the destinations a stop's route figure counts that have no row of their own (RIPTA 20 at Elmwood & Reservoir: New England Tech, Roger Williams Park)**: an assistant read one destination every 30 beside the route's every 15 and called them contradictory.
- **Atlas Studio's AI tools now give each route's own branch and direction lines beside its grade, as the route card shows them (TTC 304 Sunday: Roncesvalles every 10, Dundas West every 14; OC Transpo 62: shared stretch every 26)**: the answer gave only the route-wide grade, so it could say "Irregular" or "every 5" where the card showed steadier branches.
- **Atlas Studio's AI tools find more agencies by the names people type (Metra, Muni, Metro Transit)**: these were answered with "matches several agencies" though one agency's own name matched best.
- **The map legend is shorter: "Frequency (min)" sits beside the colour bar**: the heading took its own line above the bar.
- **The map legend lines up with the buttons along the bottom of the map**: it sat partway in, lined up with nothing, when no side card was open.
- **A route drawn only by its coloured sections can be clicked (Calgary MAX Purple to Chestermere)**: those sections had no click target, so the line showed but nothing opened.
- **Limited and irregular routes draw whole and can be clicked when you haven't hidden them (Calgary MAX Purple to Chestermere)**: they showed only in coloured pieces, with gaps where there are no stops, and nothing opened when clicked.
- **Route cards name the destinations buses actually go to at that time of day (TransLink 321 late at night: "to Surrey Central, every 26 min", not "to Scott Rd")**: where two patterns shared a row, the card named the longer one even when it had no trips then.
- **Atlas Studio's AI tools read right when an agency has Live or speed figures on only one route, and name Live one way throughout**: the note said "only on these routes" for a single route, and called Live four different things.
- **Atlas Studio's AI tools explain why an agency's published hours run higher than Atlas's trip-hours in plain words**: the note leaned on planner terms riders don't use.
- **TTC's 63 Ossington runs its full length, King to Cedarvale, on the map and in its frequency**: the feed splits every 63 trip at Ossington Station, so Atlas showed the route stopping there; the two halves of each run are now read as one trip.
- **Routes no longer vanish for a moment when zooming in past the regional view**: the simple overview lines switched off before the detailed lines had loaded, leaving the map blank for up to a second or two.
- **Atlas Studio's AI tools name which routes stay frequent when comparing two days, not just how many (Brampton midday: only 502 on both weekday and Sunday)**: an assistant said 2 of Brampton's 3 weekday routes stayed on Sunday from the two counts.
- **Atlas Studio's AI tools say a total, ratio or walking time an assistant works out is its own (Kingston's buses added up, "6 to 8 times as often", "a 3-minute walk")**: assistants gave their own sums and estimates as Atlas's figures.
- **Atlas Studio's AI tools lead with what an answer left out: the other on-demand zones beside the one asked about, today's first and last trips in a route's history, and how many routes have speed figures when the one asked about has none**: assistants answered from the first item and dropped the rest.
- **The Time picker's "Follows the clock" line now sits under Now, shown only while Now is pointed at or picked**: at the bottom of the menu it read as a note on every period.
- **Atlas Studio's AI tools no longer say no trip leaves a stop while listing that route's departures from it (TTC 63 at Oakwood and St Clair)**: where the map's stop card has no row for the route, the answer now says so and points to the timetable's departures.
- **Atlas Studio's AI tools say there's no lateness figure for right now and give the latest week's instead (TTC 504, 505)**: asked how late a route was running, assistants gave the last half hour's gaps, which aren't lateness.
- **Atlas Studio's AI tools name which routes started or stopped meeting a frequency each year in a network's history (Kingston midday)**: an assistant compared the years' route lists by hand and called a route new that already ran that often.
- **Atlas Studio's AI tools say plainly when Live doesn't record a route (TTC 29)**: asked how late the 29 runs, an assistant gave only its schedule, since the answer listed the routes with figures but never said the 29 isn't recorded.
- **A route card's shared-stretch line shows the same figure as the route instead of "Runs irregularly" (WMATA F81 weekday AM: every 11)**: the line used a stricter evenness test than the route's own figure, so the two disagreed.
- **Right-clicking the map to report a problem opens Atlas's own report form for that spot, with a few choices for what's wrong**: it sent visitors to a GitHub page that needs an account; the form ends in the same email draft as the cards' reports.
- **A line that ends at a station with several bus bays shows how often a bus reaches the station at its last stop (TTC 66 at Old Mill, late: every 13, not 25)**: its buses alternate between the bays, and each bay alone counted only half of them.
- **QM20 no longer promises a bus every 15 at midday (every 60)**: its morning express buses reach Manhattan after 10 and were counted as midday service.
- **The route card shows a row for each "from" origin whose line meets another partway (TTC 52 eastbound: from Westwood and from the Airport)**: both origins stood for the same shared stretch, so one row hid the other.
- **A "from" row no longer shows an origin that runs too few trips on any one day (CTA 9 from 95th Red Line Station)**: an origin that never reaches the trip minimum on a single day now joins the nearest origin's row, and so does a day an origin falls under it.
- **TTC 52 eastbound toward Lawrence shows both its "from" rows, from Westwood Square and from Pearson Airport Terminal 3**: the Westwood start was too small a share of the trips to get a row of its own.
- **Atlas Studio's AI tools list every route late more often than last week in the Live ranking (TTC streetcars this week: 512 St Clair)**: an assistant called a route the only one that got worse after reading the rows by hand, and missed another.
- **Atlas Studio's AI tools list one route's late stops from every part of the day together, most delayed first (Kingston 2: Stuart / George at midday)**: an assistant read one part's list and said every late stop was on Division Street and about a minute late.
- **Hour-by-hour figures no longer read “every 1 min” where two services run a minute apart (TTC 504 westbound late Saturday now reads every 5)**: the hour's figure took the middle gap alone, so pairs of trips a minute apart looked like constant service.
- **The Learn more panel for corrected schedules no longer shows a Technical details link that opens a page visitors can't see**: the agency's issue is now in a private tracker; the correction note itself still shows.
- **A route's hour-by-hour waits read on its main shared stretch, as its headline figure does (TTC 29 Dufferin)**: the hourly bars and every figure built from them read the route's own row, so a branched route's hours could disagree with the figure the main stretch sets.
- **Route directions no longer read "To Eastbound to SCC" in Live and the AI tools' speed answers**: a headsign that already names its direction is used as it is, without another "To".
- **A stop card's destination row reads the pattern with more trips when two patterns to it share a number**: the row took its words from whichever pattern came first, so it could count only the smaller one's trips
- **Every route line no longer stays thin and pale after a search with nothing selected**: a search result hovered as the search was cleared kept its highlight, fading the whole map until the next map click.
- **Every table sorts when you click a column header**: numbers largest first and names A to Z, with a second click turning the order round, so a long table can be scanned by any column.
- **Atlas Studio's AI tools find on-demand-only services by name (Airdrie Hello To Go, Chandler Flex, BWG Transit)**: the agency lookups said they weren't in Atlas, though their zones were.
- **Atlas Studio's AI tools give the scheduled wait when changing from one route to another at a stop, by part of the day (CTA Howard, Purple Line to Red Line)**: a rider's transfer wait had no answer from Atlas, so an assistant guessed it.
- **Atlas Studio's AI tools read one bus bay or platform at a station on its own (TTC Ossington Bay 2: route 63 northbound only, no longer "every 3")**: a stop's departures pooled every bay under its station, both directions included.
- **A weekday's one trip that runs on only some weekdays now counts as 1 trip, not 0 (Codiac 81 toward 1110 Main, 9:30 PM)**: its card said the route had no trips in the evening beside a 9:30 PM first and last trip.
- **Atlas Studio's AI tools say plainly when a route asked about doesn't stop at a stop, and name the routes that do (TTC 504 at Union Station Streetcar Platform)**: the answer listed no routes beside another line's figures, which an assistant could quote as the route's.
- **Atlas Studio's AI tools say a recorded route's Live figures are held back, and why, instead of calling it unrecorded (TTC 505, 509)**: the route answer said 505 wasn't a Live route while the limits line listed it as recorded, and the network answer listed held routes with no reason.
- **Atlas Studio's AI tools count a subway line's vehicles as trains, not buses (TTC Line 1: 56 trains scheduled in the AM peak)**: the vehicles-needed answer called every mode's vehicles buses.
- **Atlas Studio's AI tools list every agency a name could mean ("Regional Transit Bus") instead of saying no agency matches**: the agency list now reads names the same way as the route tools.
- **Atlas Studio's AI tools list the agencies a name could mean ("Regional Transit Bus"), a few at a time and only those running a mode the name asks for, instead of saying no agency matches**: the agency list now reads names the same way as the route tools.
- **Stop cards count a route's one-off trips in the stop's own frequency, never in the route's**: a trip that runs alone on its pattern was only listed in the trip words, so a stop it serves read as if it had less service than it does.
- **Stop cards list a route's one-off early or late trips at the stops they serve**: a trip that runs alone on its pattern was left out entirely; it still never changes the route's frequency.
- **Stops served only by a route's one-off trips now appear on the map**: they had no dot and no stop card, so riders there couldn't see the trip at all.
- **Atlas Studio's AI tools find the on-demand zones beside a place from either zone's name (Edmonton: asking about Keswick now includes Glenridding Ravine)**: only zones near stops named for the place counted, so the match worked one way only.
- **Atlas Studio's AI tools say when the map's frequency filter keeps a route slower than its History figure (Kingston 12 PM peak: every 30, kept at ≤60)**: History called its figure the map's grade while the map's filter put the route a tier lower, so the two read as a contradiction.
- **Atlas Studio's AI tools say a stop's scheduled gap in the live answer is not the route's frequency (TTC 504 after 1 AM: gaps of 6, 8 and 11 min at stops, every 10 for the route)**: the two read as conflicting answers to the same question.
- **Atlas Studio's AI tools give each agency's place in a ranking, ties included, and an agency asked about gets its place even past the top 20**: the ranking stopped at 20 with no way to say where any other agency stood.
- **Atlas Studio's AI tools no longer list routes as sharing a street because of a network-wide name (LA Metro 2 beside about 95 "Metro Local Line" routes)**: an assistant could add their service to the route asked about.
- **Atlas Studio's AI tools no longer give another route's figures at a stop the asked route doesn't serve (TTC 504 at Union's streetcar platform)**: the stop's reading fell back to every route there, Line 1 included.
- **Atlas Studio's AI tools name the other stops that match a stop name ("69th St Transit Center" and its North and South Terminals)**: an assistant answered for one stop without saying others matched.
- **Atlas Studio's AI tools give a city's frequent-service coverage beside its country's other metros**: an assistant compared cities from memory and missed the highest.
- **Atlas Studio's AI tools say route bunching counts every day of the recorded week**: an assistant called the figures weekday-only.
- **Atlas Studio's AI tools give a route's speeds only for that route (TTC 29 no longer answers with the 929 Dufferin Express)**: a route with no speed figures took another route whose number contained it.
- **Atlas Studio's AI tools find an agency by the same names in the agency list as everywhere else ("NJ Transit Bus")**: the list said no match for a name the route tools understood.
- **Atlas Studio MCP has its own product page**: the AI tool's page moves beside Live and Studio under Products, and its old address still opens it.
- **Studio has its own product page, and its vehicle-count tool is now called Fleet**: the page lists Fleet, Schedules, Slowest Stretches and the AI assistant, opened from the footer wherever Studio shows.
- **Atlas Studio's AI tools no longer link to an agency's on-demand page**: that page is where riders book, and Atlas gives no booking information.
- **Atlas Studio's AI tools say a total of buses needed across routes is the assistant's own sum, counted once per group of routes sharing buses**: an assistant added Kingston's routes one by one and gave the sum as Atlas's figure.
- **The footer's bottom row lines up with the link columns above it**: What's New sits under Learn, Terms and Privacy under the last two.
- **Studio has its own product page, and its vehicle-count tool is now called Fleet**: the page lists Fleet, Schedules, Slowest Stretches and the AI assistant, opened from the footer wherever Studio shows.
- **A route's Overnight card names its after-midnight trips (CTA Brown weekday: from 4 AM, not "only from 5–6 AM") (#2316)**: the shared stretch's hour counts left out the trips after midnight and the next morning's early ones that its rows already counted; both now read through one counter. Shows after the next data rebuild.
- **Atlas Studio's AI tools label a stop's figure for one route as that route's, never "all routes" (RIPTA 20 at TF Green Airport)**: the one-route reading still went out under the all-routes name, so an assistant could quote the wrong figure.
- **A brief hiccup in Atlas Studio's AI tools no longer holds back a whole day's schedule update**: the publish check asked them only once which data they read; it now asks up to three times, 30 seconds apart, before holding the update.
- **Atlas Studio's AI tools give an agency's scheduled service: trips, trip-hours, km and first-to-last span by day, per route and in total**: for agencies and researchers, counting each "every X minutes" departure once and saying it leaves out layover.
- **Where Atlas corrected an agency's schedule, Learn more links the technical details**: the panel under "report it below" opens that agency's public issue describing the fix.
- **Atlas Studio's AI tools give the right hours for the coverage figures (weekdays, 7 AM–7 PM)**: the tool said AM peak, midday and PM peak, which aren't the hours the figures read.
- **Atlas Studio's AI tools give the same first trip when listing routes by their hours as for one route (Pittsburgh Regional Transit 1: 4:30 AM, not "during the 5 AM hour")**: the list missed trips before 5 AM, so it named the wrong first trip and listed routes that start earlier than asked.
- **Atlas Studio's AI tools give each side of a schedule change as its frequency grade (Hamilton 01 King, AM peak: every 15 to every 20)**: they gave the waits, 15 to 16 minutes, so a real grade change read as no change.
- **Live's gaps and bunching leave out trips that carry no riders (Kingston 2 read 98.8% gapped at Portsmouth / Calderwood, with a direction named "To Not In Service")**: Live counted the agency's Not In Service trips in its timetable, which the map already leaves out.
- **The Data saver offer on a slow connection opens in the panel under the search bar**: it no longer floats over the map beside the agency pill.
- **A stop's direction (Northbound, Westbound and so on) is kept only where its buses actually head that way**: a place name starting with a compass word, like North Berkeley BART, was read as a direction, so thousands of stops pointed the wrong way (#2226).
- **What's New marks lines that improve a feature already out with an Updated tag**: they read apart from new launches, which keep their New tag.
- **The map opens on Now, which follows the clock**: the Time menu leads with Now ("Now · Midday" moves to "Now · PM peak" at 3 PM), the link says so, and picking a time of day puts that time in the link so a shared map opens on it.
- **History, Compare, Live and Studio's Fleet open on Now too**: every Time picker leads with Now and follows the clock, and a shared link keeps Now or the time of day picked, as the map's does.
- **Agencies whose schedule ended over 90 days ago no longer show frequencies (Evansville, ended January 2025)**: the map, route cards, agency pages and Atlas Studio say the schedule ended instead of showing years-old times as today's service; the agency stays listed (CIV-4443).
- **Atlas Studio's AI tools find an agency however its name is worded, and suggest the closest agencies and routes when they can't ("Denver RTD", "MTA New York City Transit" with route B82)**: a third of the logged agency-name misses failed only on word order, a spelled-out name or a parent agency split across feeds; a new find_route tool lists the close matches.
- **Stop cards give each route's first and last bus and trip count at the stop you're looking at (Metro Transit Gold line at Tamarack Rd, late: "every 30 min until 12:40 AM", not 12:26 AM)**: those words came from the stop where the route is measured, whose buses run at other times ([#2272](https://github.com/Transit-Atlas/Atlas/issues/2272)).
- **A route whose main stretch runs steadily is no longer marked down for one branch's long gap (SEPTA T5 weekday overnight read "Irregular" beside a main stretch every 32)**: a branch that doesn't run steadily through a period no longer sets the route's figure (#2230).
- **Stop cards read a destination's own departures, so a split destination no longer reads about half as often as it runs (LA Metro 108 toward Passons / Slauson, Sunday AM peak: every 43, runs every 20)**: a destination served by several patterns read only part of its trips, and a bus bound elsewhere is never counted for it (CIV-3852).
- **Atlas Studio's AI tools say when a route isn't in the current schedule, or which days it runs, instead of only "no route matching"**: a seasonal route out of season (CCRTA's WHOOSH Trolley) read as if it didn't exist ([#2273](https://github.com/Transit-Atlas/Atlas/issues/2273)).
- **Stop cards and Atlas Studio no longer give another stop's "until" or "from" time**: a row read the time at the stop the route is measured at, so Metro Transit's Gold Line at Tamarack Rd said "until 12:26 AM" where its last bus passes at 12:40 AM ([#2272](https://github.com/Transit-Atlas/Atlas/issues/2272)).
- **Atlas Studio's AI tools no longer say a route has no departures at a stop and then list its departures**: a line named by its long name in one place and its number in another (Metro Transit's Gold Line, 905) was counted as two routes ([#2272](https://github.com/Transit-Atlas/Atlas/issues/2272)).
- **Stop cards and Atlas Studio no longer list a destination at a stop where those buses only arrive (CapMetro 550 "toward Lakeline Station" at Lakeline Station)**: a trip ending at a stop was counted as a departure from it, though no one can board it there (#2271).
- **Route lists, agency pages and Atlas Studio give a route's wait on its main shared stretch, as the route card does, not at the end of the line**: the end of the line could count morning-rush buses as midday (MTA QM20 read "every 15" for an hourly service) and missed buses that turn off before it (CIV-4165, #2253).
- **A route's first and last bus are when the first and last buses that run the whole route leave their first stop**: a bus that stops short no longer sets the last bus (King County Metro 7 read 4:06 AM for a trip ending short of downtown) (CIV-4165).
- **A stop card no longer lists a route as heading to the stop you're looking at (RFTA's BG at Rubey Park)**: trips that loop back to the stop read as their destination; the card now uses the same rule as Atlas Studio (#2233).
- **The Docs page catches up with how Atlas reads schedules now**: it covers schedule end dates and placeholder end dates, the update holds for seasonal repeats, renamed lines and feeds far from their agency, destination rows with their own wait, and the shared stretch. It also drops a special-date train rule that no longer exists.
- **Atlas Studio shows its loading words only in the map's own loading pill, at the bottom right**: a second loading pill also showed in the middle of the map while Studio opened ([#2267](https://github.com/Transit-Atlas/Atlas/issues/2267)).
- **Site wording drops most colons (Docs, Live, Studio, the AI assistant and planners pages, research stories, agency and area pages)**: labels and sentences read as full sentences instead, following the new style rule. Field labels such as a research page's Method fields keep theirs.
- **Studio's Fleet heading names the agency it shows ("York Region Transit buses — 86 routes")**: the heading gave only the mode and route count, so another agency's figures could pass unnoticed.
- **Studio's Live and Fleet open on the city the map is on, and say when it has no data, instead of jumping to another agency (Calgary opened YRT)**: a city no Studio page lists fell through to the agency last used in the browser (#2268).
- **Night Service and Atlas Studio list a route as running through the night only when it does in every direction (SEPTA T5)**: one direction running at night was enough, so a route whose Overnight read Irregular was listed as every 60 or better (#2230).
- **A part of a route that runs clearly less often than the rest now shows its own figure and map colour, like a branch (B16's Dahill Rd part every 12 beside the route's every 5)**: the thin part took the busier part's colour, and where Atlas read the route inside it, it set the whole route's figure.
- **The slowest-stretches lists (Atlas Studio's speed answers and Studio's Slowest stretches) leave out stretches at either end of a line, and say so**: vehicles wait at a line's ends, so those stretches topped the list as slow spots whatever the street does (#2199).
- **A route card destination row that runs a small share of its stretch's buses shows its own wait (NJ Transit 165 Saturday morning to Westwood: every 30, not every 10)**: it read the whole stretch's figure, promising far more buses than go there.
- **A feed switch is no longer held for a line whose own schedule ends before the feed does, or a seasonal line whose service ended before its old timetable ran out (OC Transpo 404–406 event shuttles, SEPTA M1 Bus shuttle, UTA 667)**: the data check counted them as lost lines and held the whole new timetable back for review (#2249, #2250, #2251).
- **Atlas Studio says its History count for the newest year covers only the routes History has a schedule for that year (Kingston Transit)**: it gave 7 of 10 routes every 30 at midday beside today's 21 of 26, with nothing saying why they differ (#2235).
- **Atlas Studio answers for a stop named exactly as it lists it, such as SEPTA's "69th St Transit Center"**: a stop whose name differs from another only by "St" and "Street" kept getting the list of choices back (#2231).
- **Every Atlas Studio answer about an agency now gives its schedule end date, including the Live answers (how a route ran or is running now) and on-demand zones**: these answers gave none, so they couldn't say whether the schedule they compare against had ended.
- **Atlas Studio's speed answers take and show routes by the numbers riders use (Hamilton's 10 B-Line, not "5780")**: they listed Hamilton's routes by internal numbers and refused route 10 (#2239).
- **Atlas Studio's speed answers (how fast a route ran, a network's slowest stretches) now give the agency's schedule end date**: they were the only figures without it, so an answer couldn't say how current the schedule behind it is (#2246).
- **Atlas Studio's trip times read the station a name means**: CTA Clark/Lake to O'Hare said 8 minutes by stopping at Damen-O'Hare, and Calgary's Brentwood Station found no CTrain trip because the station is named Brentwood LRT Station (#2241).
- **Atlas Studio's trip answers name the stops they read even when no direct trip joins them (Calgary's Brentwood Station to City Hall)**: the stop lists came back empty, so nobody could tell whether the stops had matched at all (#2244).
- **Atlas Studio's trip answers no longer list a platform as the destination because its trains go there (TTC Union Station to Vaughan Metropolitan Centre)**: Union Station's platform "towards Vaughan Metropolitan Centre" was read as a Vaughan stop (#2245).
- **Atlas Studio's routes near a place start from the station the place names**: asked for routes near Harvard (MBTA), it also counted every stop on Harvard St and Harvard Ave and listed about 60 routes (#2242).
- **Atlas Studio's routes near a place say when a route runs all night**: the Staten Island Ferry came back with blank first and last weekday trips instead of "Runs all night", as the route's own answer gives (#2243).
- **Atlas Studio no longer lists a stop as a destination of its own routes (RFTA BG, CL, CM and MV at Rubey Park)**: a loop's sign names the stop it returns to, and the answer read that as where the route goes (#2233).
- **Atlas Studio now flags a route's longest wait when it is longer than every figure it shows, even past an hour (Metro-North Hudson)**: a 66-minute wait beside "every 23–62 min" went unflagged because both sat in the slowest grade (#2232).
- **Atlas Studio's agency rankings say when a ranked agency's schedule has ended or ends soon (Red Deer Transit)**: an agency whose schedule had ended was ranked with no word of it, so its figures read as current (#2238).
- **Atlas Studio's agency rankings no longer file exo as "rail only"**: an agency made of several feeds counted as rail when any one of them ran trains, so exo's buses ranked among the rail operators (#2237).
- **Atlas Studio's every-route figure at a stop counts only the routes that stop there, and only the route asked for when one is named (TTC Union streetcar platform, CTA Clark/Lake)**: it read every platform under the station, so subway trains counted at a streetcar platform and a Brown Line question got every line (#2227, #2228).
- **Atlas Studio's on-demand answer for a service drawn only as stops (Ride CK) gives the service and its stops, and one not on the map says so**: both answered an empty list with no word why (#2240).
- **Atlas Studio's on-demand answers stay short for agencies with many zones (Edmonton), and say when Atlas has no hours for a zone**: zones that read the same are listed once with all their names, at most 20 entries, and zones with no published hours no longer just leave them out (#2247).
- **Atlas Studio's stop answers give Overnight for each destination where trips run then**: a route without a regular overnight figure dropped Overnight from its destinations, though the stop's full route list showed its trips (#2138).
- **Atlas Studio no longer counts a route as running every N minutes when its own figure says Irregular or slower (TTC 87 Sunday evening, YRT 004 weekday PM peak)**: the count read the map filter's number alone, so an assistant could tell riders a route came more often than its schedule shows (#1952).
- **The For Transit Planners, For Researchers and AI pages say "how often it comes" and "first and last trips" instead of headway, span and GTFS**: the cards used planning words most readers don't know.
- **A route card row that says a route starts or stops partway through a period, with a wait over an hour, now takes that wait's colour (TTC 927D midday, SFMTA 38 evening)**: its colour followed the buses' spacing and painted hours with no bus (#2205).
- **Atlas Studio no longer places a car behind the stop it says the car last passed, or names one stop as both its last and next (TTC 504, 506)**: the last stop passed came from GPS and the next stop from the Live map's card, and nothing checked one against the other.
- **Atlas Studio says when someone over its daily limit can ask again, and lets them ask for more from inside their AI app or on a short page**: the answer only said "try again later", with no time and no way to ask for a higher limit.
- **The footer now puts Map under Explore, Studio and Live under Product, and About and Agencies under Atlas, with What's New beside Terms and Privacy**: Product holds the products, not the pages written for planners and researchers.
- **TTC Live reliability no longer counts a trip as run when its vehicle never passed a timed stop**: the 504 read 100% delivered with none missed, because trip numbers that only sent GPS reports counted as run (#2200).
- **A route with a shared main stretch is graded by that stretch, not its slowest branch**: a route running every 8 on its main stretch with a branch every 16 was filtered as every 16; each branch keeps its own row (CIV-4165, CIV-4247).
- **Atlas Studio says a trip time covers one direction and how to get the other way**: asked for a trip each way, an assistant checked one direction and said the other had no trip (#2222).
- **Atlas Studio names the most frequent route running when no route meets the frequency asked for**: asked which Chicago routes run every 4 minutes at 3 AM, an answer said none without the best one or how many run at all (#2218).
- **Atlas Studio tells assistants to give the figures it already returned**: in a ChatGPT test, answers left out a route's weekday hours, today's bus counts, the Atlas map pointer and a route's own figures, and one said whether Viva is in Atlas from memory (#2219, #2220, #2221, #2223, #2224).
- **Atlas Studio tells assistants not to guess when a vehicle passed a stop it gave no time for**: an assistant added its own "about 4 minutes" to a right-now answer (#2217).
- **Atlas Studio says which day's schedule a time after midnight belongs to (1:30 AM Sunday is Saturday's Late)**: its tool text never stated the rule, so an assistant said Atlas couldn't tell (#2213).
- **Atlas Studio's stop answer names routes that stop there but start no trips there, instead of leaving them out silently (TTC 29 at its last stop)**: a route with no departures from the stop had no figure, so it was dropped from the answer (#2209).
- **Atlas Studio no longer says it has no Live data for Kingston Transit when asked how many vehicles are out**: the count tool said Atlas doesn't record Kingston while its other Live tools gave Kingston's recorded weeks (#2214).
- **CARTA XP1's card no longer says its buses to James Island come every 28 in the morning rush when they reach James Island every 32**: the row now reads "every 28–32 min", both waits riders get along the line (#2191).
- **A feed switch is no longer held for a route that was only renamed or had already ended (Sonoma County Transit 40 to 40x, 66X)**: the data check counted both as lost lines, which held the new timetable back for review (#2211).
- **LADOT/DASH cards name the stop where the bus ends its trip, not "to Southbound" (DASH D: "to 23rd St & Grand Ave")**: LADOT's feed gives most trips only a direction as their destination (CIV-4020).
- **Stop cards list a route at stops only its branch or extension trips serve, not just the stops on its drawn line (TTC 305 at Broadview / Langley)**: those stops sat off the line the map draws, so they showed no value for the route (CIV-3943).
- **LA Metro, Duluth and Santa Barbara cards name the last stop riders can reach, not a closed layover or garage (Duluth 1: "to Superior St & 26 AW", not "to DTA Garage")**: these feeds end many trips at a stop closed to riders, which also split their trips off their own pattern (CIV-4022).
- **LA Metro, Duluth and Santa Barbara cards name the last stop riders can reach, not a layover or garage (Duluth 1: "to Superior St & 26 AW", not "to DTA Garage")**: these feeds end many trips at a layover stop, which also split their trips off their own pattern (CIV-4022).
- **Atlas Studio's stop answer finds a route asked for by its ID, instead of saying it isn't there and listing it anyway (MBTA Newburyport/Rockport Line at Beverly)**: the stop lookup matched only route names, not IDs (#2207).
- **Typing in search no longer redraws the whole map on every key**: the map now waits for the search to settle, and a map check that ran right after each key waits for a free moment (#2188).
- **Route cards say Irregular where the map draws no line for a route, instead of a number (TransLink 134 late, "every 59")**: the card printed its own count of a few scattered trips as a steady wait the map and filter didn't recognise (CIV-4255).
- **Atlas Studio says where a frequency shared by several branches applies, and how often each branch runs on its own (TTC 504)**: the combined figure read as the whole route's, though it holds only on the stretch the branches share (#2202).
- **Atlas Studio's Overnight count says which trips are the night's last and which the morning's first (TTC 504)**: a count of 24 beside a last trip at 2:19 AM read as service running all night (#2204).
- **Atlas Studio's right-now answer counts the same vehicles it lists, and never calls a vehicle standing that it says just passed a stop (TTC 504)**: the counts came from a different sorting than the list, and "standing" ignored a stop passed in the last 10 minutes (#2198).
- **Route cards no longer say a route "has no trips" in a period right beside saying when it runs in it (CARTA XP1, Caltrain Express at PM peak)**: a route with trips in only part of the period got both lines (#2194).
- **OC Transpo route cards drop the Shared stretch line in a direction that doesn't split (OC 40 northbound)**: with only one destination, the line just repeated the row under it.
- **Brampton route cards list the buses that run only part of a route (route 1A up Coventry Rd, every 32 min)**: where the shared stretch read Irregular, the card left its branches off entirely (CIV-3777).
- **At SEPTA, LA Metro, CT Transit and CDTA a thin branch no longer draws a route's line while a busier one is dropped (SEPTA 130 Saturday drew 2 trips over 6)**: when neither pattern had a headway, whichever was read first kept the line; now the one showing more trips does (#2195).
- **A route card line whose buses come at even times shows its number instead of "Irregular", and the map colours it at that number**: such lines read "Irregular" and stayed grey though their buses came every 15 minutes (TransLink 410 to Brighouse Station, weekday midday) (CIV-3748).
- **Atlas Studio no longer says a route has trips in the evening after its last trip has left (Caltrain Express weekday)**: it counted trips still on their way to the end of the line after the last departure.
- **RIPTA 20 southbound: the "to TF Green Airport" row reads the buses that serve the airport, not the Elmwood Ave stretch's every 15**: its pattern ended on no whole tail, so it fell back to the shared stretch (#2162, CIV-4198).
- **Denver's Limited routes get their own card (15L apart from 15)**: the 15 card counted the 15L Limited's trips as a branch of the local, mixing two services (CIV-4163).
- **Clicking into the search box and typing no longer freezes the page for a moment**: the suggested routes were recounted in a way that grew with the square of the number of routes on the map, on focus and again while typing (#2188).
- **Clicking Live or History while search results are open closes the results at once**: for a moment both panels showed on top of each other (#2189).
- **Stop cards and Atlas Studio's stop answer give a route's frequency at stops only its other patterns reach, TTC 305 at Broadview Ave at Langley Ave every 20 overnight among them**: a route drawn on one pattern published numbers only for that pattern's stops, so the rest showed the route with no figure
- **The map legend says "in minutes" once, in its heading, with plain numbers under the colour bar**: "min" beside every step crowded the key.
- **A route card's hour chart fills its height on routes with branches (TTC 927 among them, about 2% of charts)**: the chart left room for the branches' trips added together, a busier hour than any bar it draws, so the bars sat short
- **King County Metro 7 reads about every 10 min midday, not every 30**: its Prentice St side stretch, which runs every 30, set the whole route's figure; at KCM only, that stretch no longer counts for it (#2040)
- **NJ Transit stop cards show the real wait for buses to one destination, "every 35" rather than "every 37" (bus 40 to North Arlington)**: buses that start at the stop were counted, but the card still showed the route's slower figure (#2144)
- **Atlas Studio's stop answer can read one side of the street alone (TTC's Broadview at Langley, stop 1759 or 1760)**: two stops with the same name were always read together, with no way to ask about just one.
- **Atlas Studio names a branch's destination as the cards do: no destination that only repeats the route's name, and a stop's every-route destinations without "West:" or route-number prefixes**: its own cleanup skipped steps the cards take, so the two could read differently.
- **Atlas Studio's right-now answers name every direction as the Live map does (TTC 501 "to Long Branch", not "to Humber")**: without the map's route shapes, it sometimes picked a different branch to name 36 directions by.

- **Atlas Studio counts a route's 4 and 5 AM trips in Overnight, so CTA's Brown Line no longer reads as almost no service overnight**: trips stored under those early hours were left out of the Overnight count (#2146)
- **Atlas Studio lists Denver's 0L beside route 0, and no longer Boulder's SKIP**: it matched only routes with the same name, so it paired two different Broadways and missed each Limited on its local route's street (#2186)
- **Stop cards count a route's trips when it runs only part of the period, "1 trip from 9–10 AM" (Foothill 490 at Broadway / 1st)**: about 900 routes read "Runs only from 9–10 AM" instead, because the trips were counted on a direction that has none then (CIV-4063)
- **Stop cards also count trips for routes whose hour comes from the wait before a trip, "2 trips from 8–9 AM" (AC Transit 655)**: 91 cards still read "Runs only from 8–9 AM", because the route had no trip of its own in that hour
- **Stop cards list every destination whose buses stop there through the period, as RIPTA 60 "to Providence via W Main Rd" every 65 at Marlborough before Thames in the AM peak**: a destination was left off when one of its trips started its run before the period, even though it reached the stop inside it (#2121)
- **Atlas Studio names a route's branches as the map's cards do, "Downtown Los Angeles" rather than "West: Downtown Los Angeles" (Foothill Transit 699)**: its frequency answers skipped the cleanup the cards use, so the two named the same branch differently (#2178)
- **Muni's Rapid and Express routes get their own card (28R apart from 28)**: they were folded into the local route's card as if they were branches, mixing two services' trips (CIV-3994)
- **Muni 38 toward Transit Center no longer shows late-night and overnight buses "from V.A. Hospital", where none run after 8:30 PM**: each "from" row counted every bus to Transit Center; the rows now count only their own buses and say "No trips" in the hours they don't run (#2164)
- **A card figure too long for its line drops to the right under every row, and stop cards show destination names in full instead of cutting them off**: the Shared stretch figure wrapped left while the rows under it wrapped right, and long stop card names ended in "…" (#2158)
- **Atlas Studio can say where a route, or a whole recorded network, runs slowest: average speed by stretch and part of the day, slowest first, from Live's weekday recordings**: planners could see lateness and bunching but not where buses crawl
- **Atlas Studio names a route's directions as the Live map does, "to Finch & Morningside" rather than "To Finch and Morningside"**: its right-now answers named directions their own way, so they could read differently from the map they describe
- **Destination names read "via" in lower case, as in "to Madrona Park via E Union St" (King County Metro 2)**: names from feeds written in mixed case kept a capital "Via" mid-name; a name that starts with "Via" (a street, like "Via Princessa") keeps it (#2173)
- **Foothill Transit destinations read "to Puente Hills Mall", not "to East: Puente Hills Mall"**: a direction and colon at the start of a destination is the direction the card already shows (#2172)
- **Near you's empty message names the distance it checks, "No routes within 200 m"**: it said 500 m while listing only routes within 200 m (#2167)
- **The map's data credit and Atlas Studio's trip answers name the agency, not its city ("Valley Metro", not "Phoenix")**: 8 credit pills and 82 agencies in trip answers used the city, against Atlas's own naming rule; NYC's borough bus feeds still read apart ("MTA NYCT Bus · Brooklyn")
- **Live and Atlas Studio's Live answers name a stop the same way ("Kennedy Rd", "Billy Bishop Airport")**: Studio's Live lines dropped the street type ("Kennedy"), and three TTC stops read as "Bathurst St East Side Billy Bishop Airport" and the like
- **On-demand cards label their Service hours chart "6 AM · 12 PM · 6 PM · 12 AM", in the same time format as the hours beside it**: the chart read "6a · 12p · 6p · 12a"
- **Opened after midnight, the map and History show the night's service, so 1 AM Saturday opens on Weekday · Late, as Atlas Studio and Live read it**: they opened on the new calendar day, Saturday · Late, which mixed Friday night's hour with Saturday's schedule (#2168)
- **GO Lakeshore West trains leaving Union show a row each for Aldershot, West Harbour and Confederation, each with its own wait**: the card said "to Confederation GO: every 30" though only 3 trains a day go to Confederation (#2104)
- **Atlas Studio writes times the way the app does, "7–9:30 AM" and "it's 5 PM", and reads a part of the day for reliability and bunching however it is spelled ("pm-peak" as well as "PM peak")**: its answers wrote "7 AM–9:30 AM" and "5:00 PM", and refused any spelling but the exact name
- **A branch row under a Shared stretch line now gives its own buses instead of repeating the line (OC Transpo 40 to Elmvale weekday afternoons: every 31 min, with one 59 min gap)**: the card read the row at the map's stop, which hid that it ran less often than the stretch (#2169)
- **The map legend is one colour bar with each frequency step named under it**: it reads as one scale and covers less of the map; the selected/other rows and the on-demand note are gone
- **A Live vehicle card says how late or early the vehicle is running, and which stop that was measured at, on every Live agency including the TTC**: it compares when the vehicle left its last stop with the timetable, the way History does, so the two agree
- **Live and Atlas Studio count every fully recorded day again, the TTC's 504 among them (last week read 2 good days of 7)**: days recorded once a minute were judged against the newer every-30-seconds days and looked half-empty
- **RIPTA 20 toward Kennedy Plaza shows a row for buses from TF Green Airport and one for buses from Job Lot, each with its own wait, under "Shared stretch every 15"**: the card showed one "Irregular" row for a route the map colours every 15 (#2108)
- **On-demand cards no longer say "The shaded map area shows where this on-demand service operates."**: the shading on the map already shows it (#2082)
- **When Atlas breaks in a visitor's browser, we now hear about it**: errors go to Sentry, without personal data or the page address's query string, so they get fixed without waiting for a report.
- **"Near you" lists the routes you can catch a short walk away right now: within 200 m, running at the time picked, at most 5, the same as a stop card's Nearby routes**: it listed routes up to 500 m away and night buses that weren't running
- **On a narrow phone the top bar's More menu sits clear of the round search button**: the "Atlas" word steps aside and the round logo stays, where More used to slide under search and look like a doubled circle (#2136).
- **An agency card's link to its agency page reads "Agency details →", not "Details →"**: "Details" alone didn't say where it goes
- **A stop card's title is the stop's name, without " — Eastbound" after it**: the direction belongs to each route, and each route row already says where its buses go
- **Stop cards and Atlas Studio's stop answer no longer give a destination a frequency in a period it doesn't run there, NJ Transit 113 to New York Parkway Express at Watchung Ave at E 4th St among them (morning only, not "every 17" at midday)**: a row with no figure for the period borrowed the stop's all-day one (#2153)
- **Stop cards and Atlas Studio's stop answer no longer give a destination a frequency in a period the stop has none for: NJ Transit 113 to New York Parkway Express at Watchung Ave at E 4th St (morning only) is no longer listed at midday, and rows with too few trips at the stop read "Irregular"**: a row with no figure for the period borrowed the stop's all-day one, or the whole route's (#2153)
- **Stop cards and Atlas Studio's stop answer say how many trips a destination has when there are too few for a frequency, "2 trips from 9–11 AM" for NJ Transit 71 at Essex Mall at midday, and no longer list NJ Transit 113's morning-only Parkway Express at midday**: a row with no figure for the period borrowed the stop's all-day one, or the whole route's ("every 76 min") (#2153, #2154)
- **A route card's branch row shows its own buses instead of repeating the Shared stretch line, OC Transpo 40 to Elmvale among them (every 31 min, not every 15)**: the row counted every bus on the shared part, so it read the same as the line above it
- **A route card's full-day charts show every service pattern, GO Kitchener among them: each hour's frequency and trip time bars stack by where trips go, so the full Kitchener run shows, not only the Bramalea short trips**: the trip time chart read only the busiest pattern, and the westbound frequency chart only the Kitchener trains (#2080, #2089)
- **A route card reads its hour bars, "every N" lines and times at the same stop as the map, "every 8 min" for King County Metro 7 toward Downtown Seattle at the PM peak; a branch with only a few trips there stays, reading "2 trips from 7–9 PM" (MBTA 67 to Turkey Hill)**: the card read each row at its own last stop, which some buses never reach, and said "every 11 min until 5:51 PM, then every 19 min"
- **Route cards for Citilink (Fort Wayne), Mont-Tremblant and Crawford name where each trip goes, Citilink 2TC "to Central Station - Bay N" instead of "to 22"**: these feeds give a number where the destination should be, so Atlas now reads the last stop instead (#2100)
- **Stop cards and Atlas Studio's stop answer count the buses that start or join partway on a route that runs irregularly, when they go to the same place, AC Transit 646 at 81st Av & B St among them (every 24 min, not Irregular)**: those buses board at the stop, but it counted only the trips that ran the whole route
- **Wichita's routes show their name once, "Route22: E. Harry" instead of "Route22: E. Harr Route22: E. Harry"**: the feed's short name is the long name cut off, and Atlas showed both; 30 routes at 6 agencies read the same way (#2148)
- **Atlas Studio gives the CTA Brown Line's first weekday train as 4 AM, not 12 AM**: the night before's last trains, which the schedule lists at the start of the day, were read as the day's first (#2145)
- **A route card's hour chart and last trip run on into the night where the early-morning trips are written on the next day's schedule, MTA B82 among them (last trip 4:53 AM, not 1:34 AM)**: the chart stopped after the evening while Atlas's night reading already counted those trips (#2147)
- **An agency whose newer timetable has ended now shows its older one as outdated, Sonoma County Transit among them**: Atlas kept showing the timetable that the newer one replaced, and called it valid through 2031 (#2143)
- **Brownsville Metro's buses show the times the schedule gives them, so Route 2's evening reads "every 30 min until 8:20 PM"**: when Atlas left out the agency's placeholder stops, every bus ran a few minutes early (8:17 PM) (#2140)
- **Stop cards and Atlas Studio's stop answer list night-only routes at the stops they serve, TTC 305 at Broadview Ave at Langley Ave among them**: a route with no daytime trips published no stop list, so it was missing from every stop it serves (#2138)
- **The map's frequency filter no longer passes a route in a period where one direction runs fewer than three trips, Wichita 13 on Saturday mornings among them**: the route card already reads those periods as irregular, but the map still graded them from a fallback figure
- **A route card's hour chart shows bars for a direction whose trips all run a branch with no row of its own, TTC 131 Northbound in the afternoon and evening among them**: the card gave the direction's "Shared stretch every 13" while the chart beside it was empty (#2142)
- **A route card's hour chart counts the buses that really pass the shared part of a route where the card shows no Shared stretch line, SFMTA 38 overnight every 30 among them**: the chart added the branches' waits together, so two branches every 30 read every 15 though they're one set of trips (#2137)
- **Stop cards and Atlas Studio's stop answer show a night route's Overnight frequency where two patterns go to the same destination, SFMTA 38 to Transit Center every 31 among them**: the Overnight row was left blank at those stops, though the route card gave the number (#2138)
- **Atlas Studio's route frequency answer lists a "via" pattern as its own branch where its trips run differently, TTC 25 toward Steeles among them**: the branch list merged every pattern ending at the same stop into one row while the hour-by-hour figures split them, so the two lists disagreed
- **A route card row that read "no data for this period" now shows that direction's own spacing, such as Cat-Savannah 25 "every 25 min until 8:58 PM"**: it counts only that direction's own buses, shows no number where they have no steady spacing, and never borrows the other direction's (#2103)
- **Atlas Studio's route frequency answer no longer calls a figure the slower direction when the schedule gives the route one direction, STL 12 among them**: STL's out and back trips both come as one direction, so there was no second direction to compare (#2095)
- **CATA's credit page shows its required sentence in bold, with "click here" linked to cata.org**: CATA's data licence asks for exactly that, and the page showed the sentence as plain, unlinked text (#2133)
- **Atlas Studio no longer answers for Santa Rosa CityBus when asked about "CityBus"; it names CityBus of Greater Lafayette too and says why it can't serve it**: an agency left out by its data terms was skipped silently, so a looser name match won, and "CityBus Lafayette" found nothing (#2135)
- **Search group headers read the same way once expanded: "Stops · 900 matches", like "Routes · 143 matches"**: Stops said "900 of 900 matches", and "Show more results" stayed after everything was shown
- **Atlas Studio's trip time answer takes a route by its number when the feed names it "Line 6 Chauncey", Athens Line 6 among them**: asking for route "6" said there was no direct trip, though the unfiltered answer listed it (#2128)
- **Atlas Studio's hour-by-hour answer lists a shared stop's column once, GO Barrie at Maple GO among them**: two branches read at the same stop each gave the same column, so it looked like two different services (#2126)
- **A newly reported feed problem now shows its warning in the next release, Athens Line 6 among them**: the warning was only added when the agency's feed changed, so it stayed silent for weeks (#2127)
- **The preview site's header and footer read "Atlas", with no Beta word**: preview runs the Beta build, so it showed the Beta label meant for the beta site (#2123)
- **Search's Suggested routes come only from networks on the map, so Toronto no longer lists New York subway lines**: the list read every network loaded earlier in the visit (#2129)
- **Route names in an agency's route list wrap only between words, TTC 100 Flemingdon Park among them**: a long frequency beside a name could split a word across two lines (#2124)
- **A route card's hour chart reads the card's Shared stretch number in every hour it shows one, TTC 123 every 10 at midday and every 13 in the evening**: the chart either called busy shared hours nearly empty or added the branches up on its own, so the same evening read 13 in one view and 25–27 in another
- **Route cards show a Shared stretch line where branches share part of the route and buses come more often there, OC Transpo 40 toward Greenboro at PM peak among them**: the card listed only each branch's every 30 while its hour chart showed every 15; the line now reads "every 15 min, with one 32 min gap"
- **A stop card and Atlas Studio no longer list a route in a period it doesn't stop there, or give a combined figure from the all-day one, Sonoma County 20 at Santa Rosa Transit Mall late at night**: the card said "every 60" when no bus came, and Atlas Studio said VTA 23 comes every 15 min late at night on 2 trips (#2125)
- **Atlas Studio's route frequency answer flags when the map keeps a route at a frequency its figures don't give, Wichita 13 on Saturday mornings**: the map kept it at every 60 while the answer said Irregular, with no warning that the two disagree (#2120)
- **Route cards say "A few trips a day" for routes like CTA 169 that run a handful of trips with no regular frequency in any period**: the note went only by the route's class, which missed them; no route loses it
- **A stop card lists every route that stops there in the period, with "Irregular" where it has no set times, AC Transit 696 at Broadway & College Av**: the card said "No routes stop here" when a route ran there but had no number at that stop, about 34,000 stops in all
- **Studio's Schedules charts show each hour's own frequency, the same bars as the route card's hour chart**: every hour showed its time of day's single figure, so the two charts disagreed for the same route
- **Screen readers say the map's logo, Live and History tabs and in-view counts as they appear on screen**: their spoken names left out the words shown, so saying what you see ("Live 9") couldn't reach them
- **NJT 126 toward Hoboken reads every 8 min on weekday evenings and every 29 min late at night, not Irregular**: the route was measured at Hoboken Terminal, where riders only get off, so it counted two buses (#2112)
- **A route picked in Studio or History stands out, with the rest of the network faded, as on the main map**: Studio kept its whole remembered agency at full strength behind the route, and History left the section colours unfaded (#2117)
- **Route card charts read times first, then branch names**: the clock times sit right under the bars they label, with the branch names below as a key
- **Live's light/dark switch is in the Settings menu, as on the main map**: Live had a sun button of its own, so the setting sat in a different place on each page (#2113)
- **A route card says "No trips from 3–7 PM" for a direction that runs only at other times of day**: that direction's row was left blank (#2103)
- **The phone Time picker shows each period's hours, "Late 11 PM–2 AM"**: it showed the names alone, while the desktop menu shows the hours
- **"Show more results" in search shows more results**: pressing it closed the results list instead, on the map and in Studio (#2098)
- **Live no longer calls a Burlington or Kingston bus "On time" when its feed only repeats the timetable**: those feeds send a delay of 0 for stops they don't predict, which read as a measured on-time bus (#2114)
- **The phone Filters button shows no count until you change a filter**: it showed "1" with every filter at its default, which read as if a filter were on (#2099)
- **A route picked on the Live map stands out: the other lines fade behind it as on the regular map**: they kept their full width, so the pick was hard to tell apart
- **The A train's card shows the Ozone Park-Lefferts Blvd branch in the weekday morning peak, every 17 min**: the branch was missing because its trains also run a Manhattan section at night, and the card filed them there
- **A route card lists each destination once when the feed spells it two ways, Eco-Transit VAL "to Gypsum"**: trips headed for "GYPSUM" and "Gypsum" made two rows with the same words; 30 route-days in 10 agencies had a split like this
- **A Live route or vehicle card closes when you click the map outside it, or press Escape**: it stayed open, unlike the regular map's cards (#2115)
- **The full analysis of every TTC route Live shows has its gaps-through-the-day chart, TTC 7 included**: routes added to Live without their own polling got no gaps chart, the same gap as their missing live range
- **Hovering a row on a route card no longer makes the hour chart's bars jump in height**: on TTC 510 the bars doubled when "to Union" was hovered, so the three rows read like three different scales
- **Live route cards show the live gap range on every TTC route Live shows, "live 11–22 min" for TTC 7 Bathurst**: routes added to Live without their own polling showed only "schedule 10 min", because the card never asked for their recorded half hour (#2116)
- **Route cards no longer give the route's own number as its destination, for Calgary 20, 102, 761 and 809, MATBUS 5 and 9, SMAT 41, StarMetro's night routes and Valley Express Santa Paula**: a trip headsign that only repeats the route's name, such as "ROUTE 809", read "to Route 809"
- **A selected route stands out on the map again**: the other routes kept their full width behind it, so in dark mode it was hard to tell a route was picked
- **A route line drawn across an on-demand zone opens the route when clicked**: near Grimsby the Niagara zone took the click on the GO line and opened the zone instead
- **"This route" in Report a problem works on agency and on-demand cards**: clicking it closed the card, and the form with it
- **A route card row that starts partway along the line no longer repeats a destination the row above already names, "from West Harbour GO" on GO Lakeshore West eastbound**: it read "from West Harbour GO to Union Station GO" under "to Union Station GO", and the long name pushed its figure onto a second line
- **Route cards no longer name a destination "Route" or "Line", for Orangeville Orange and Blue, Lindsay and Imperial Valley**: a trip headsign that was only the route's name, such as "Orange Route", read "to Route" once the route name was taken off
- **A route list row says why the map colours the route slower than its number, "every 15 min until 8 PM, then every 30 min, with one 60 min gap" for King County Metro 545 weekday evening**: it read "every 19–30 min" beside a line coloured for a 60-minute wait
- **A direction whose route patterns carry no figure for a period, but whose stretches do, shows those stretches, "Shared stretch every 6 min until 8:36 AM" for TTC 304 eastbound, Sunday AM peak**: the card said "No trips from 6–9 AM" while streetcars ran every 6 minutes
- **A direction whose buses run only its shared stretch in a period shows that stretch's figure, "Shared stretch every 29 min" for OC Transpo 62 westbound, weekday AM peak**: the card said "No trips from 6–9 AM" while buses ran every 29 minutes
- **Every branch row on a route card shows its figure, "304 · to Dundas West: every 14 min until 7:59 AM" for TTC 304 Sunday AM peak**: a branch that stops partway through the period showed its name with nothing beside it
- **Laval's STL buses read as one route each, with both directions, and the slower direction sets the route's colour**: STL lists each direction as its own route, so the map graded each direction alone (CIV-3788)
- **TARC's map reads its regular weekday service in early December, not the winter-break timetable**: a break that starts mid-week in a feed ending soon after was read as the timetable in force (CIV-3801)
- **A feed with short back-to-back timetables reads the one in force, Unitrans's fall service in early December, not winter break**: a few weeks of break outvoted the last fall weeks (#2093)
- **A long route name made of places joined by slashes wraps at a slash, not mid-word**: TransLink 250 "Horseshoe Bay/Dundarave/Vancouver" broke as "Vanco" / "uver" in a narrow row
- **The Live map card's Shared stretch schedule gives the same range as the route card, "schedule 15–28 min" for TTC 97 midday, not "schedule 15 min"**: it showed only the stretch's number where the card shows the range its stops read (CIV-3491)
- **Compare's route list says "A every 3 min", not "A every 3"**: each side's number left out the unit
- **The agency card and Near You badges read like the route list, "every 21 min" for TTC 131 late, not "every 20–21 min"**: they showed a range the route list's one range rule hides, where the two ends are under 5 minutes apart
- **Atlas Studio's route history gives the same range as the History page, "every 13–18 min" for TTC 11 weekday AM peak, not "every 18 min"**: it gave only the period's slower number where the History page also showed the faster shared stretch
- **Atlas Studio's agency rankings say "every 3 min", not "every 3"**: the route list left out the unit
- **Atlas Studio's trip times warn where the agency's own timetable looks wrong, as on Athens Line 6**: a stretch timed faster than a bus can travel was given as a real 1-minute trip; the warning goes once the agency fixes its feed
- **Atlas Studio's hour-by-hour figure for a shared stretch names every branch it counts, "towards Elmvale or Greenboro" for OC Transpo 40, not "towards Elmvale"**: the stretch's every 15 counts both branches' trips, but it was labelled with one short branch that runs once in the morning peak
- **Atlas Studio lists the 501's late-night trips to Long Branch as their own branch, ending at Long Branch Loop**: they were counted under "Humber", because the stops past Humber Loop only see trips at night

- **A stop card and Atlas Studio say when a route starts or stops where the map measures it, "every 8 min" for King County Metro 7 at Rainier Ave S & S Andover St in the evening rush**: they used the times at the end of the line, which some buses never reach, so the stop read "every 11 min until 5:51 PM, then every 19 min"
- **A placeholder stop at map point 0,0 no longer shows as a hub or a destination, "buffer (not a stop)" for Brownsville Metro**: scheduling-only stops with no location were read as real ones, and ran some trips backwards

- **A station's stop card is the same whichever platform you click, "Shared stretch every 15 min" for BART Yellow at SFIA from either one**: each route read the first platform listed, which was the one clicked
- **Live's Longest gap and Shortest gap are what riders saw at the stops, "16.4 min" for TTC 100 at 8:31 AM, not the vehicles' 6-minute spacing**: the figure beside the too-far-apart colour was measured a different way from the colour itself
- **Live and Atlas Studio call a route's gaps too far apart or bunched from what riders saw at the stops, as the weekly figures do**: they judged from how far apart the vehicles were along the line, so a stop where riders had waited 16 minutes on TTC 100 could still read as no long gap
- **Nearby routes lists two routes that share a number as two rows, Metro St. Louis 1 Gold and 1 Main Street - State Street**: it merged them into one row showing the faster route's frequency
- **A route list shows the wait the map colours a route by, "every 10–34 min" for Brampton 50 weekday midday**: it said "every 10–19" beside a line coloured for its slower every-34 part, and sorted the route among faster ones

- **A route card's Shared stretch row reads like the stops on it, "every 15–28 min" for TTC 97 midday on Yonge**: it said "every 15" over a 28-minute wait the stop cards on the same street counted
- **A route list reads "Irregular" beside a grey map line even where its card names a time or a range, "every 29 min until 12:38 AM" for Calgary 58 late**: the earlier fix covered only plain numbers, so these rows still showed a frequency the map doesn't give the route
- **A line's colour matches the frequency filter: the map never draws a line in a grade's colour while that grade's filter hides it**: lines whose first or last bus leaves a long wait in the period kept their faster colour, and a route card's dot did too
- **A route card says when late or early service slows or stops, "every 10 min until 12:11 AM, then every 15 min" for OC Transpo Line 1, not a plain "every 8 min"**: its first or last bus left a long wait that the map counts but the card didn't mention
- **An unchanged feed's end date follows today's rule when its calendar is a placeholder, "June 2023" for Simi Valley, not "June 2025"**: a date stored under an older rule was never corrected
- **Atlas Studio finds an on-demand service by the city it serves, "Twin Falls" for Ride TFT**: it answered "no agency matches" unless asked by the service's own name
- **Atlas Studio gives Atlas's full agency count, 651 as on the Agencies page, then how many it can answer for**: it gave only the 622 it serves, leaving out the 29 whose data terms bar other tools, so Atlas's size was quoted short
- **Atlas Studio says which frequency tier the map's filter keeps a route at, "≤60 min" for OC Transpo 1 late at night, not only its "every 15" wait**: a route whose last trip ends well before the period's end looked as if it passed the faster tiers the map drops it from
- **Atlas Studio says where its hour-by-hour figures are measured: the same stop as the map**: it still told assistants they were read where trips reach the end of the line
- **After midnight, Live compares buses with the night's own schedule**: before 6 AM it read the new day's timetable, so at 1 AM Saturday the TTC was held to Saturday's schedule instead of Friday night's late service
- **Live's faint route lines under the vehicles follow the agency's own day, wherever you are**: they followed your day, so late on a Saturday in Toronto a viewer already on Sunday saw Sunday's routes
- **Live's "scheduled every N min" matches the agency's own time of day, wherever you are**: it read your clock, so someone in Vancouver looking at the TTC at 9:30 AM Toronto time got the morning-peak schedule
- **A scrolled stop card's route list no longer greys out one row partway down**: the list's bottom fade scrolled up with the rows instead of staying at the card's bottom edge
- **Atlas Studio's schedule changes no longer say "no service" for a route that still runs**: a route with no frequency grade in a period read as cut (Kingston 2 runs every 30, but its other direction has only 2 trips)
- **A stop reads "every N min" only when its buses really come that evenly**: the evenness check rounded the numbers first, so some uneven stops passed (LA Metro 108 westbound midday read every 10 with a 21-minute gap)
- **Atlas Studio's hour-by-hour frequency is measured at the same stop as the map, "every 23 min" for QM20 at 9 AM, not "every 13"**: it timed express buses by their arrivals at drop-off-only terminals, where nobody can board
- **A stop card says how many trips a part-time route makes, "2 trips from 7–9 PM", beside the route like its other times**: it read "Runs only from 7–9 PM" under the route name, with no count
- **Atlas Studio's trip times give whole minutes, "26 to 30 min" not "26.15000000000009"**: the shortest and longest trip between two stops came back unrounded
- **Atlas Studio gives the real first trip of a route that starts before 5 AM, "4:30 AM" not "during the 5 AM hour"**: Atlas's day starts at 5 AM, so earlier starts read as the 5 AM hour
- **Atlas Studio gives the real first trip of a route that starts before 5 AM, "4:30 AM" not "during the 5 AM hour"**: Atlas's day starts at 5 AM, so earlier starts read as the 5 AM hour, or were left out (Mason Transit 21's 3:25 AM trip read "first 4 PM")
- **A stop served by several agencies lists its routes under each agency, with one row of agency pills to filter them**: at stops like Union Station the TTC and GO routes were one mixed list
- **Pointing at a branch on a route card draws the hour chart from the buses that actually run each hour**: the bars added the branches' frequencies together, which could show a busier or quieter hour than the timetable has
- **Studio Live titles a route by its name, "Viva Blue", when its address names it by number**: an address with "blue" found no route and the title read the bare code
- **Atlas Studio asks which agency "Port Authority" means, PATH or Pittsburgh Regional Transit**: it answered for PATH, although Pittsburgh's agency went by Port Authority until 2022
- **The Docs page and Atlas Studio's method answers say a slower steady branch can set a route's frequency**: they said a branch never does, but on the public map the slowest steadily running branch decides (King County Metro 7 midday reads 30, not its shared stretch's 10)
- **Agency pages wrap a long note under a frequency inside its own column**: notes such as "then every 15 from 6:40 AM" ran into the next time of day
### Map and route behavior

- **A route with branches draws one colour per part on the map**: a part that runs clearly less often takes its own figure and colour like a branch (B16's Dahill Rd part every 12 beside the route's every 5)
- **A thin branch no longer hides a busier one**: a thin branch no longer draws a route's line while a busier one is dropped (SEPTA 130 Saturday drew 2 trips over 6; also LA Metro, CT Transit, CDTA)
- **Spokane 20's shared stretch holds one colour**: it no longer flips between two colours, and its Clarke and Riverside stops no longer count the other branch's buses
- **A stretch changes colour where branches split**: TTC 123 Kipling to North Queen does, while one slower end stop colours only its own end piece
- **A route's line takes one colour where the same buses run end to end**: stops counting buses by their own clock drew slower or faster colours than the line, and stop cards keep each stop's own number
- **Colours match the card at busy times**: Nanaimo 40 toward Downtown, PM peak, drew 17 stops every 30 while the card said every 15
- **A branch that doesn't run no longer mixes the trunk's colours**: CapMetro 801's weekday evening drew its north end green beside a route every 20; a branch not running at that time of day no longer leaves the trunk in mixed colours
- **The map opens on Now, which follows the clock**: the Time menu leads with Now ("Now · Midday" moves to "Now · PM peak" at 3 PM), and "Follows the clock" sits under Now only while Now is pointed at or picked
- **A picked time of day is kept in the link**: picking a time of day puts it in the link
- **The map shows the night's service after midnight**: 1 AM Saturday opens on Weekday · Late as Atlas Studio and Live read it, where it used to open on Saturday · Late, mixing Friday night's hour with Saturday's schedule
- **The frequency filter and line colours agree**: a route passes only when every part of it does (TARC 1, TTC 102), and a period where one direction runs fewer than three trips no longer passes (Wichita 13 on Saturday mornings)
- **No line is drawn in a hidden grade's colour**: no line is drawn in a grade's colour while that grade's filter hides it
- **"Hide irregular routes" also hides lines whose card reads "Irregular"**: the map now matches the card
- **Routes read as one in more places**: TTC's 63 Ossington runs its full length, King to Cedarvale, on the map and in its frequency (the feed splits every trip at Ossington Station), and Laval's STL buses read as one route each with both directions, the slower direction setting the colour
- **On-demand zones show without clearing a filter**: the map opens on all service so zones show, and zones are hidden under any frequency filter since on-demand has no timetable frequency
- **Friday-only hours show on a Friday evening on Now**: Link On Demand until 10 PM, CyRide's Moonlight Express
- **Limited and irregular routes can be clicked**: a route drawn only by its coloured sections, or a limited or irregular route (Calgary MAX Purple to Chestermere), now draws whole and opens when clicked
- **A line across an on-demand zone opens the route**: the Niagara zone near Grimsby took the click on the GO line
- **A selected route stands out on the map**: other routes no longer keep their full width behind it (hard to tell in dark mode), Studio and History fade the rest of the network as the main map does, and a search cleared with nothing selected no longer leaves every line thin and pale
- **Stops served only by a route's one-off trips now appear on the map**: they had no dot and no stop card, so riders there couldn't see the trip at all
- **Right-clicking the map to report a problem opens Atlas's own report form for that spot, with a few choices for what's wrong**: it sent visitors to a GitHub page that needs an account; the form ends in the same email draft as the cards' reports
- **Routes no longer thin out as you zoom out**: the map fills in one frequency level at a time (every 15, 20, 30 and 60 minutes a zoom step apart, every route still showing from city zoom)
- **Routes no longer vanish for a moment past the regional view**
- **Lines keep their width as detailed lines switch on**: at zoom 8
- **The map's credit line reads right on phones and with few agencies**: it stops short of the round map button on phones with hidden agencies counted ("+3"), and names a single remaining agency instead of "and 1 other agency"
- **The credit line names only agencies on screen**: an agency is named only while one of its routes is drawn (Terrace, BC no longer credits BC Transit with 0 routes), and GO Transit and UP Express are credited once as "Metrolinx"
- **"And N other agencies" opens Sources filtered to the agencies on screen**: the search box's X clears the filter
- **The map's loading pill is accurate**: it counts the agencies still loading ("Loading 2 agencies…") instead of reading "Loading 10 of 12" after 10 had loaded, and tapping "1 agency couldn't load" says which agency, on phones too
- **The Time menu's hover is smooth, in the menu and the phone's Time pills**: rows ease their colour and the line under Now glides open instead of jumping the rows below, where moving the pointer from Now onto its line used to shut it and snap the menu
- **The map's colour key is one pill, level with the pills along the bottom of the map**: it is as tall as About Atlas, Feedback and the other pills (the colour bar matched before, and it sat shorter than them)
- **The colour key lines up with the buttons when no side card is open**
- **Each number sits inside its own colour**: they had slid one along, with Infrequent running past the bar
- **Any extra key line sits in a small card above the colour key**
- **The map legend is shorter and reads as one scale**: one colour bar with each frequency step named under it, "Frequency (min)" beside the bar, and "in minutes" said once in the heading with plain numbers under the bar; the selected/other rows and the on-demand note are gone
- **The overnight and frequent-service maps say to zoom in when zoomed out**: they draw no routes that far out, but the overnight list said only "some less frequent routes are hidden" and the frequent-service map said nothing
- **Map cards and notes under the top bar line up and no longer overlap it**: a card could open off the search bar's edge, the "History isn't available here" note opened at the window's edge, and in Compare an on-demand zone card sat under map A's filter pill
- **Copied map links carry one zoom**: a link opened from an old address kept its old zoom beside the new one, so links held two zooms

### Route cards and frequency

- **Route cards no longer say "no trips" where a route has trips**: a lone weekday trip, a late-night trip under a second route id (MTD 130 Silver), a day with only single trips (Clallam Transit 40 Saturday) and a trip on only some weekdays (Codiac 81, 9:30 PM) read as no service
- **Routes with trips in only part of a period no longer get both lines**: CARTA XP1 and Caltrain Express showed two lines, and a lone 7:36 AM trip (Calgary 699) now reads as running in its period ([#1552](https://github.com/Transit-Atlas/Atlas-Internal/issues/1552))
- **Directions with no trips at some hours say so**: "No trips from 3–7 PM" now shows for a direction that runs only at other times, and a row that read "no data for this period" shows its own spacing (Cat-Savannah 25)
- **Directions that run only part of the route show their figure**: a direction running only its shared stretch or only stretches shows that figure (OC Transpo 62 westbound, TTC 304 eastbound), and one running only branches that stop partway now shows both directions (Winnipeg 31)
- **The hour chart no longer adds branches' waits together**: it now reads the same number as the card's Shared stretch line (OC Transpo 40, SFMTA 38 overnight, TTC 123)
- **Hour charts show every direction and pattern**: a direction's bars were empty (TTC 131) or only one pattern showed (GO Kitchener); pointing at a branch now draws only the buses that run each hour
- **Hour charts mark hours with buses but no regular frequency**: they show a small grey bar ("1 trip")
- **Hour charts fill their height and stay steady**: the chart fills its height on routes with branches (TTC 927), and bars no longer jump when hovering a row (TTC 510)
- **Hour charts label their times**: clock times sit under the bars, and hovering names the hour ("PM peak · 5 PM", "5 AM: every 15 min")
- **A route card reads its figures at the same stop as the map**: the card read each row at its own last stop, which some buses never reach ("every 8 min" for King County Metro 7 toward Downtown Seattle at the PM peak; MBTA 67 to Turkey Hill keeps "2 trips from 7–9 PM")
- **Hour-by-hour figures no longer read close buses as frequent**: stored hour values read two buses 4 minutes apart as "every 4" (Brampton 31) and pairs a minute apart as "every 1 min" (TTC 504 westbound late Saturday, now every 5) ([#1373](https://github.com/Transit-Atlas/Atlas-Internal/issues/1373))
- **A route's hours read on its main shared stretch**: for example TTC 29 Dufferin
- **Route cards name the place, not a stop code or "to Southbound"**: Bangor, Citilink (Fort Wayne) and Mont-Tremblant cards no longer read them (Bangor's O loop gets none)
- **Route cards name the place, not the street the route runs on**: Crawford, LADOT/DASH and RTC Las Vegas cards no longer read "to Capehart", "to Central Station - Bay N", "to 23rd St & Grand Ave" or "to South Strip Transit Terminal" ([#1528](https://github.com/Transit-Atlas/Atlas-Internal/issues/1528))
- **Route cards name the last stop riders can reach and the places buses actually go then**: LA Metro, Duluth and Santa Barbara cards no longer name a closed layover or garage (Duluth 1: "to Superior St & 26 AW"), and TransLink 321 late at night names Surrey Central, not Scott Rd
- **Route cards no longer say "to Route"**: no "to Route" or "to Route 809" where the headsign only repeats the route name (Calgary, MATBUS, Orangeville, Imperial Valley and others)
- **Sound Transit 556 names its destination**: it heads "to Issaquah Highlands Park & Ride"
- **Eugene's EmX names both eastbound routes**: "via RiverBend Station" and "via Pheasant Station"
- **Destination and route names read cleanly**: "via" in lower case (King County Metro 2), no "East:" or "SB" direction codes (Foothill Transit, CapMetro, RTC), a route code is not repeated ("Viva Blue"), a closing letter stays a capital ("Dash A"), and Wichita's names show once
- **Thin origins join the nearest "from" row**: an origin with too few trips on any one day joins the nearest origin's row (CTA 9 from 95th Red Line Station)
- **"From" rows show for real starts**: rows show for TTC 52 eastbound's Westwood and Airport starts
- **"From" rows say "No trips" only in hours they don't run**: for example Muni 38, and rows with no buses then are left off (Yakima 2)
- **Route cards list buses that start partway along a route**: Brampton 5, Brampton 1A and RTD 15's Tower Rd trips had no row
- **Route cards list every lettered variant and partway branch**: every lettered variant (GRTC 1A), and a branch that stops partway now shows its figure (TTC 304)
- **RIPTA 20 shows its TF Green Airport and Job Lot rows**: under "Shared stretch every 15"
- **A destination row says how often a bus to that place comes**: not the whole shared stretch's figure (NJ Transit 165 and 27, OC Transpo 40 to Elmvale every 31, RIPTA 20 to TF Green Airport)
- **A branch under a Shared stretch line gives its own buses**: TransLink 9 shows "Shared stretch every 8" on its own line
- **Rows with the same words lead with their branch or start**: for example GO 15 Aldershot and TTC 504
- **A "from" row no longer repeats its destination below it**: GO Lakeshore West
- **Duplicate rows merge**: one row where two headsigns run the same stops (Intercity Transit 9X), and one where a feed spells a name two ways (Eco-Transit VAL)
- **GO Lakeshore West shows each branch's wait**: Aldershot, West Harbour and Confederation each with its own
- **Route cards name a long wait only when it stands out**: only when it is at least 1.5 times the usual wait and 10 minutes longer, up to two named
- **Route cards never name a wait riders don't get**: not one riders at the stop don't get (King County Metro 49), and none over an hour ("Runs irregularly in this period")
- **A slowing evening names one long gap**: for example Brampton 1 and Halifax 54
- **Route cards say Irregular only where it fits**: where the map draws no line for a route (TransLink 134 late), for a 2 to 3 trip branch (SEPTA 20), and for about 2% of card rows where one gap is 1.6 to 1.75 times the usual wait
- **Lines with even times show their number**: for example TransLink 410
- **The card says "Irregular"**: not "Runs irregularly in this period"
- **Route cards show the range of waits**: a frequent but uneven route reads "every 8–22 min" not "Irregular", a branch every 65–70 minutes reads that, CARTA XP1 reads "every 28–32 min", and RTD 15 shows its slower east branch "every 10–30"
- **Route cards say when a period starts, slows or stops**: "every 32 min, then every 17 from 4:37 PM" and "every 10 min until 12:11 AM, then every 15 min" (OC Transpo Line 1)
- **A period's wait no longer comes from before the first bus**: "every 23 min" is no longer read that way (TransLink 99)
- **Routes running through a period's edge no longer read "from" or "until" it**: for example TransLink R2
- **A slow branch no longer makes the whole route look slow**: a branch that stops partway or runs unevenly no longer sets the figure (SEPTA T5 overnight, TTC 501 and 504 late at night, RTD 31 Saturday afternoon "to Evans")
- **A route with a shared main stretch is graded by that stretch**: route lists, agency pages and Atlas Studio give the wait on the main stretch (MTA QM20, King County Metro 7 every 10 midday), not at the line's end or its slowest branch
- **Route cards show a Shared stretch line where branches share part of the route**: for example OC Transpo 40 at PM peak
- **Shared stretch lines read like the stops on them**: for example TTC 97 "every 15–28 min"
- **Shared stretch lines show the route's own figure**: not "Runs irregularly" (WMATA F81)
- **No Shared stretch line where a direction doesn't split**: for example OC 40 northbound
- **Route lists show "Irregular" where the map is grey**: Calgary 58 late, and where the other direction was too thin
- **Route lists show the faster number where the map colours a route more frequent**: MBTA 23, TTC 87, TTC 927 midday
- **Route lists show the slower number when service slows long enough**: King County Metro 545, Brampton 50, STM Green Line
- **TTC 504 evening reads every 12 only where it changes the colour**
- **Route lists keep the card's gap and range notes**: AC Transit 60, SEPTA 53, RTD 31, JTA 4, Brooklyn B35 and MBTA 65 read the same numbers as their cards, with a one-gap note and full range where a branch runs on its own schedule; Atlas Studio MCP and agency pages read the same card
- **Route trip counts include full-route trips on a shorter path**: Broome 7, Salt Spring 5, Flint Hills 4, New Castle 7
- **Trip counts include trips under another pattern or ending short**: a trip under another pattern (Kingston 602), and trips that skip or end short of the last stop (Danville North Main, RTD Flatiron Flyer, RTD FreeRide)
- **Late trips count once**: Kingston 22 and 10
- **QM20 no longer reads every 15 at midday**: it runs every 60
- **NJT 126 toward Hoboken reads every 8 and every 29**: not Irregular
- **TTC 66 at Old Mill counts buses reaching the station**: every 13, not 25
- **CyRide 812 no longer reads buses every minute**
- **TTC Lines 1 and 4 keep the timetable's seconds**: Line 4 every 5½, not 5
- **A route's first and last time are real ones**: when you can first board and when the last trip leaves where the route starts (CapMetro 214 last bus 9:04 PM, STM first trips), and a bus that stops short no longer sets the last bus (King County Metro 7)
- **A route's Overnight card names its after-midnight trips**: for example CTA Brown from 4 AM
- **Start-up buses no longer count as night service**: for example TTC 25 Steeles
- **The hour chart and last trip run into the night**: where early-morning trips are on the next day's schedule (MTA B82)
- **Separate services get their own card**: Denver's 15L apart from 15, Muni's 28R apart from 28, and the A train's Ozone Park-Lefferts Blvd branch shows in the weekday morning peak every 17 min
- **TTC 509's held line reads "Weekly figures are unavailable due to bus replacement of streetcars"**: its Learn more opens a Service change explainer filled in from one stored end date
- **Trains are read the same way as buses**: train lines were graded on midday trips only and handled by two dozen train-only rules, so some train frequencies, route numbers and regional-zoom stops change once the next data release publishes
- **A route card row that says a route starts or stops partway through a period takes the wait's colour (TTC 927D midday, SFMTA 38 evening)**: its colour followed the buses' spacing and painted hours with no bus
- **Route cards say "A few trips a day" for routes like CTA 169**: the note went only by the route's class, which missed them; no route loses it
- **On-demand and book-ahead cards read right**: the Service hours chart reads "6 AM · 12 PM · 6 PM · 12 AM", the shading note is gone as the map shows it, and routes booked ahead (exo taxibuses, Annapolis Call-in) no longer show a fixed frequency
- **A figure too long for its line drops to the right under every row**: a long frequency no longer runs over the route's name
- **Long names fit**: they are no longer squeezed, and a name of places joined by slashes wraps at a slash (TransLink 250)
- **Shared stretch spacing is even**: a data warning sits at the bottom with other notices (CapMetro 10)

### Stop cards

- **Stop cards use the stop's own figure for each destination**: rows showed the route's figure measured at another stop
- **A split destination reads as often as it runs**: it read about half as often (LA Metro 108 toward Passons / Slauson, Sunday AM peak: every 43, runs every 20; RIPTA 60 to Providence via W Main Rd)
- **A destination with no trips of its own no longer shows every passing bus**: TTC 102 midday read "to Sheppard every 7" from 12 trips a day, now carried by the Shared stretch row, and the MCP's stop answers follow
- **Buses that start at the stop or join partway now count**: NJ Transit bus 40 to North Arlington "every 35" not "every 37"; AC Transit 646 at 81st Av & B St every 24 min, not Irregular
- **Two patterns to one destination read the one with more trips**
- **Stop cards take a route's first and last bus from the stop you're looking at**: the words came from where the route is measured (Metro Transit Gold line at Tamarack Rd, late: "every 30 min until 12:40 AM", not [12:26 AM](https://github.com/Transit-Atlas/Atlas/issues/2272)), and Atlas Studio did the same
- **Stop cards no longer use times from the end of the line**: King County Metro 7 at Rainier Ave S & S Andover St in the evening rush used times at the end of the line, which some buses never reach, and read "every 11 min until 5:51 PM, then every 19 min" instead of "every 8 min"
- **Stop cards no longer show service after the last bus**: TTC 102 "Steeles via Dynamic Dr" read "every 12" at midday at Markham Rd though its last bus is at 10:20 AM
- **Two trips a minute apart count as two chances to board**: TTC 506 at College and Elizabeth read every 7 in the AM peak where both trips give every 5; only trips in the same minute count as one
- **Uneven stops no longer read as frequent**: the check rounded first (LA Metro 108 westbound midday read every 10 with a 21-minute gap)
- **Routes whose patterns share a stop unevenly show a range**: MBTA 16 at Columbia Rd reads "every 11–21 min", not "every 27" from one minor pattern
- **The Overnight number matches the route card and Night Service**: a TTC 301 stop said every 71 where the route runs every 30 all night
- **Stop cards list a route at stops reached only by its other patterns**: stops off the drawn line, or reached only by a branch, extension or short-turn buses, showed no row or no figure (RTD 15 at 13th Ave & Lisbon St, 7 buses each weekday; TTC 305 at Broadview / Langley, every 20 overnight)
- **Night-only routes now appear at every stop they serve**: a route with no daytime trips published no stop list
- **A destination is no longer left off when a trip started before the period**: it still reached the stop inside it (RIPTA 60 "to Providence via W Main Rd" every 65 at Marlborough before Thames, AM peak)
- **A night route's Overnight frequency is no longer blank**: it was left blank where two patterns go to the same destination though the route card gave the number (SFMTA 38 to Transit Center every 31)
- **Stop cards no longer borrow a figure from another time**: a row with no figure for the period borrowed the stop's all-day one or the whole route's, so NJ Transit 113 to New York Parkway Express at Watchung Ave at E 4th St (morning only) read "every 17" at midday
- **Stop cards no longer show service when no bus comes**: Sonoma County 20 at Santa Rosa Transit Mall said "every 60" late at night
- **Atlas Studio no longer overstates late-night service**: it said VTA 23 comes every 15 min late at night on 2 trips
- **Stop cards show their own stop's trip count**: CyRide 2 late at night showed the count from another stop
- **Rows with too few trips read "Irregular" or give the trip count**: "2 trips from 9–11 AM" for NJ Transit 71 at Essex Mall at midday
- **Stop cards no longer list a destination where its buses only arrive**: a trip ending at a stop counted as a departure though no one can board it there (CapMetro 550 "toward Lakeline Station" at Lakeline Station)
- **Trips that loop back to the stop no longer read as their destination**: RFTA's BG at Rubey Park, now the same rule as Atlas Studio
- **Stop cards no longer list a destination with no buses of its own in that part of the day**: Winnipeg BLUE at stop 60029 showed a Downtown row for the morning from Downtown trips that start further along the route
- **Stop cards count a route's trips when it runs only part of the period**: "1 trip from 9–10 AM" (Foothill 490 at Broadway / 1st; about 900 routes read "Runs only from 9–10 AM" because the trips were counted on a direction that has none then)
- **Stop cards say how many trips when the hour comes from the wait before a trip**: "2 trips from 8–9 AM" (AC Transit 655, 91 cards)
- **Part-time routes show their trip count**: "2 trips from 7–9 PM" beside the route instead of "Runs only from 7–9 PM" with no count
- **Stop cards count a route's one-off trips**: a trip that runs alone on its pattern counts in the stop's own frequency, never the route's, and is listed at the stops it serves
- **Stop cards list every route that stops there**: a route with no number at a stop shows "Irregular" instead of the card saying "No routes stop here" (AC Transit 696 at Broadway & College Av, about 34,000 stops in all)
- **A stop served by several agencies lists its routes under each agency, with one row of agency pills to filter them**: at stops like Union Station the TTC and GO routes were one mixed list
- **A station's stop card is the same whichever platform you click, "Shared stretch every 15 min" for BART Yellow at SFIA from either one**: each route read the first platform listed, which was the one clicked
- **Nearby routes lists two routes that share a number as two rows, and stays off the public site**: Metro St. Louis 1 Gold and 1 Main Street - State Street were merged into one row showing the faster route's frequency, and the list stays on the local build only until it is reviewed again
- **A stop card's title is the stop's name, without " — Eastbound" after it**: the direction belongs to each route, and each route row already says where its buses go
- **The map's stop card shows the schedule only; live buses at a stop are in the Live app**: its "Live at this stop" box went in unannounced and is gone
- **A scrolled stop card's route list no longer greys out one row partway down**: the list's bottom fade scrolled up with the rows instead of staying at the card's bottom edge

### Agency and area pages

- **Agency pages now live at /agencies/<name>, beside the agency list**: every old /agency/ link, and every retired page such as Corridors and Fares, now forwards permanently on the server, so shared links keep working.
- **Agency pages no longer show a made-up end date for schedules that give none**: 39 agencies whose files run to 2099 read "covers service until" a date Atlas invented; they now say the schedule has no end date, and the 7 whose timetable hasn't changed in 12 months or more say it may be out of date
- **Fort Lauderdale's LauderGO shuttles are on the map**: the five community shuttle routes now show as their own agency, apart from Broward County Transit
- **York Region Transit's On-Request zones are on the map**: YRT's eight service areas come from the shapefiles YRT sent, each with its own hours and trip rules, where its card used to say its on-demand service wasn't mapped yet
- **On-demand zone cards no longer say "Running during …" or "Not running at this time"**: the hours bars already say when it runs, and fixed routes have no such line ("Hours unavailable" stays)
- **On-demand zone cards give no booking details**: Atlas shows how often service runs, not how to book a ride, so app names, phone numbers and booking rules are gone from the cards and from Atlas Studio MCP's answers
- **The agency page link reads "Agency details →"**: not "Details →", which didn't say where it goes
- **Near You and agency card badges read like the route list**: "every 21 min" for TTC 131 late, not "every 20–21 min", since the route list's one range rule hides ends under 5 minutes apart
- **Route names in agency route lists wrap only between words**: TTC 100 Flemingdon Park among them, where a long frequency beside a name could split a word
- **A long note under a frequency stays in its own column**: such as "then every 15 from 6:40 AM", instead of running into the next time of day

### History (beta)

- **History reads every saved week the way the map reads a route today, on its main stretch**: weeks saved before December could jump against their neighbours, like TTC 501 reading every 24 in October 2017 because diversion buses set it
- **A saved week that can't be re-read says it was read the older way**
- **The latest refreshes and the current schedule are read the same way**: Brampton 1's December weekday evening reads every 37 as on the map, not every 20
- **History can't be wiped by a build without its v2 switch**: a build run without it replaced the published History file with the old format, dropping TTC, CTA and most MBTA routes; it now refuses when the live file holds v2 history
- **History shows 2026 only on routes that run today**: TriMet 96, 10 and 29 and NFTA's Metro Rail kept their 2026 figure on the old route, which has no line on today's map
- **Old schedules are no longer dated as this year**: AC Transit 20, 21, 79 and 72R and SacRT 195 and 80 carried 2020, 2021 and 2018 schedules dated as this year, because their archive dates were written as year and month only
- **Cleveland's HealthLine shows once**: it appeared twice, as "HealthLine" through 2026 and as a separate "HL" from September, after RTA renamed it
- **History draws more lines in its latest year**: a route that has left today's map is drawn when it has that year's own line (Seattle's two streetcars and two Cleveland routes had a 2026 frequency but no line), while a year without its own line still draws none
- **Subway, commuter rail and ferry lines with no route number now draw**: MBTA's Red Line and Hingham ferry, the CTA L, LA Metro Rail and SkyTrain had no line at all

### Research (beta)

- **The Frequent service story lets you pick the weekday hours behind its coverage figures**: 7 AM–7 PM by default, or 7 AM–10 PM, so a route counts by how it runs across the day instead of needing service from 6 AM
- **The fare-free research page's summary table fits on phones**: its share and wait columns were cut off at the screen edge.

### Live

- **Live vehicles point the way they're going on every feed**: vehicles from feeds that send no heading (YRT on Yonge) were plain circles beside other routes' arrows; they now point along their route, or the way they last moved
- **Live shows Brampton Transit's five Züm routes, credited to Brampton Transit**: Atlas recorded them, but the map left them out.
- **Live shows every York Region Viva line (Blue, Purple, Orange and Yellow)**: it showed only Blue, so York Region's rapid network looked like one line.
- **Choosing a city in Live opens on its routes**: picking Burlington opened zoomed out to Toronto with Burlington in a corner, because the map framed the whole area Live polls instead of the agency's own routes
- **The Live vehicle card names the stop where its lateness was measured as "Last stop passed"**: the old label "Left" could read as a direction.
- **Live shows vehicles straight from the cloud**: it needs nothing running on a computer for the agencies Atlas records (TTC, Hamilton, Kingston, MBTA, YRT, Durham and Brampton)
- **Live follows about 32 TTC routes instead of 9, and more in Hamilton and Burlington**: the 7 Bathurst showed no live reading because only streetcars were followed; Hamilton's 2 Barton, 20 A-Line Express and 51 University and Burlington's 1 and 10 are followed
- **Hamilton's and Burlington's buses are back**: their feeds renumbered routes, so they are now found by number in the agency's current route list
- **Live shows whether its positions are current**: a status pill reads Live, Delayed (in orange, matching its dot) or Unavailable, with its hover saying when positions last came in
- **Live lists only the agencies that can't be shown**: clicking Live lists only the agencies that are late or unavailable, each with how long ago it updated ("4 mins ago"), instead of every agency in view
- **The Live panel header just says "Live"**: each failed agency has its own status dot
- **A small clock beside the route card's flag shows when vehicles stopped reporting**
- **Live keeps an agency's last bus positions when its data is late**: they are marked "Delayed" for up to 2 minutes instead of emptying the map after 1 minute
- **Live no longer flashes "Unavailable" for a minute or two**: the cloud recorder skipped minutes because overlapping runs waited on each other's connections
- **Live's cloud reader can be updated again**: a change for the Mac's Studio assistant had stopped it from starting
- **A Live route card says "Unable to load" while the feed is down**: it no longer says no vehicles are running (505 read none though 20 were on the road)
- **A Live route card says "Loading…" while figures load**
- **No false "figures aren't available" line on a Live route card**: it no longer shows above buses that have early and on-time readings (Burlington 1)
- **Live's longest and shortest gaps are what riders saw at the stops**: "16.4 min" for TTC 100 at 8:31 AM, not the vehicles' 6-minute spacing, the same as the weekly figures
- **Live's too-far-apart and bunched calls match Studio at the same minute**: the map and Studio show the same live gaps (TTC 504 read "live 2–13 min" and "live 1–18 min")
- **The route card shows longest and shortest gap**: amber when too long or short, and a gap under a minute in seconds
- **Live shows live gaps and the full analysis on every TTC route it shows**: TTC 7 Bathurst "live 11–22 min" and its gaps chart
- **Routes Atlas records by the feed's own route code get live gaps too**: Hamilton, and YRT, Edmonton and Burlington once a week is recorded
- **Destination rows with vehicles running and small branches get live gaps**: TTC 504's 8 vehicles, and 501B to Kingston Rd
- **Live's gaps are right per direction**: each direction's Shared stretch shows its own live gaps (TTC 504)
- **A branching route counts vehicles and gaps under each branch**: like the 501, and Westbound no longer lists the eastbound branches
- **Live's gaps show as soon as the card opens**: the card starts from the last half hour of recorded positions instead of waiting about 9 minutes
- **Live puts each vehicle under its trip's own destination**: TTC 512 cars signed "St Clair" and a TTC 505 car signed "Broadview Ave" sit under their trip's own destination row
- **Studio's Live panel shows both directions as the map does**: the card's back link always reads "Live"
- **Live puts each vehicle under the right direction**: Burlington 1 buses heading to Hamilton no longer sit under "Appleby GO" (direction and destination come from the timetable for the bus's trip, then from which way it moves, otherwise ungrouped)
- **Live route rows show each destination once**: one two-line row holds the destination with its vehicle count, its frequency, live gaps and longest gap, "every 10 min · gaps 3–20 min" over "5 vehicles", and opens its vehicles right there
- **The card and Studio no longer repeat a destination**: the card listed each destination up to three times and Studio repeated it under Right now and Scheduled
- **Live's figure is bold over the timetable**: the live figure is bold over the "schedule 10 min" timetable
- **A one-destination direction no longer repeats it in a "Shared stretch" line**: Viva Blue southbound
- **Live's route card is the map's route card**: it has the map card's chart, period and both directions' destinations, with "Right now" below for every direction at once, and lines up with the search bar
- **Live's route card gives the same schedule range as the map**: "schedule 15–28 min" for TTC 97 midday, and it lists the shared stretch and each branch, not its own range across all stops (TTC 510 "every 5–10 min")
- **Every Live route line shows how often it runs right now**: routes without a Live report were drawn grey and now take the main map's frequency colours
- **The picked route's "Every ~N min" line appears**: it never did because gaps were looked for inside one trip instead of between trips at a stop
- **Live's stop card shows a range when arrivals are bunched, "Coming every 11–20 min right now"**: it averaged arrivals at 2, 3 and 23 min into "every 11 min", hiding the 20 min wait
- **Live follows the agency's own day and time, wherever you are**: faint route lines use the agency's day (a viewer already on Sunday in Toronto Saturday night saw Sunday's routes); "scheduled every N min" uses its time of day (Vancouver at 9:30 AM Toronto time got the morning-peak schedule)
- **Live follows the night's schedule after midnight**: before 6 AM it compares buses with the night's schedule (1 AM Saturday on the TTC is Friday night's service)
- **TTC 501 and 504 cars out before 4 a.m. are rated against the right day**: on the day's first trips they read 24 hours late
- **Live's agency weeks are 7 days again and every route reads the same week**: TTC's showed 8 days sharing Dec 4
- **Weekend days are held to the other one of their kind**: so the TTC 504's Sundays count
- **Days recorded once a minute count in Live and Studio**: 504 last week read 2 good days of 7
- **Days-recorded counts only near-full days**: Hamilton read 3 days when its first day held a third
- **TTC on-time figures use the TTC's own standard**: a departure counts on time from 1 minute early to 5 minutes late, and a streetcar more than 30 seconds early counts as early
- **The stop card says "5+ min late"**: it said "5½+ min late"
- **Live says which late limit it uses for agencies that publish none**: it has a Learn more page on the 30-second buffer
- **Live rates short-turned cars from the first stop they served**: cars that start partway along the route (a short-turned streetcar) are rated at that stop
- **TTC reliability no longer counts a trip as run when its vehicle never passed a timed stop**: the 504 read 100% delivered
- **Burlington and Kingston buses are no longer called "On time"**: the feed only repeats the timetable
- **Live's vehicle card says which vehicle it is and where it is**: its next stop (also at the end of a trip and between feed updates) and how fresh the reading is
- **The vehicle card says "At" and the stop's name while it stands at one**: it never did on a real feed
- **The vehicle card shows how late or early it is and at which stop**: on every agency including the TTC, the way History does
- **Live vehicles are arrows pointing the way they're heading**: a vehicle with no heading stays a plain dot (the dots carried route numbers); a picked vehicle keeps its normal dot, just darker
- **Live's overlapping-vehicle list leads with each vehicle**: "Streetcar 4632 · 501"
- **The vehicle list and panel are no longer all bold**: they read as on a route card
- **Live's Full report shows one topic at a time**: a row of topic pills, and every figure shown once where copies were identical
- **The Overview and old full analysis open the one Full report**
- **"How this is measured" is one short line per figure on a phone**
- **Route pages are named Live Reports in the browser tab**: "Live Reports: 504 King"
- **Live's week tables and charts say what they cover**: "both directions" and the days left out sit top right beside each title, and the late-by-hour chart names its coverage there
- **The "data up to" date stays plain grey when old**: "Figures updated" reads on your own clock instead of Toronto time
- **The bunching table reads each change as "10% → 41%"**: the build time moved to About
- **Live's timetable figures are named "Schedule adherence" and "Typical deviation"**: the earlier names read as amateur, and "Delay" is kept for the clear-street measure
- **Live's timetable figure is named "Lateness", and Studio's Measure menu lists it once**: "Schedule adherence" was long for a label and Studio showed two entries for the same idea
- **Live, Atlas Studio and its AI tools name routes the same way**: no "To Eastbound to SCC" (a headsign that names its direction is used as is)
- **Stops and destinations read plainly**: "Kennedy Rd" and "Billy Bishop Airport" instead of "Kennedy" or "Bathurst St East Side Billy Bishop Airport"
- **Hamilton's "HAMILTON GO CENTRE" reads "Hamilton GO Centre"**: GO, TTC and LRT are kept in capitals
- **The city list no longer repeats a city**: "Halifax Transit · Halifax"
- **Live's list shows every route on the map and names its agency**: HSR routes in the Hamilton view, "Live · TTC", with a heading over each agency's routes
- **Kingston and Boston are listed in Live**: Studio's Live matches the main app's cities
- **Route and vehicle cards go "← Back to Live"**
- **Live's map reacts to picks the way the regular map does**: a picked route stands out with the other lines faded, a route or vehicle card closes on a click outside it or Escape, and clicking a route (Burlington 1, HSR 2 Barton) opens its card
- **A link to a Live route opens its card again, on the current time of day**: Burlington 1 read "This route couldn't be found" because the map looked it up by feed id, and the card sometimes showed the whole day with no period picked
- **Live's map has the controls of the main map**: the light/dark switch is in the Settings menu, and the colour key is one small pill at the bottom, "Late · 5½+ min", that opens the full key when tapped (the limit shown is the agency's own where it publishes one)
- **Live leaves out trips that carry no riders**: buses marked "Not in Service" or "Out of Service" never show as a route or destination in any city, and Live's gaps and bunching no longer count them (Kingston 2 read 98.8% gapped at Portsmouth / Calderwood)
- **The TTC 509 shows no weekly Live figures while buses replace its streetcars east of Spadina, with a line saying why**: the TTC's schedule doesn't show the change, so Live read the short-turning streetcars as about a third late
- **Turning Live off no longer breaks the map**: it replaced the whole map with "The map couldn't be shown because of an error" until Retry
- **Boston's live vehicles credit MassDOT**: the map names MassDOT while MBTA vehicles are on screen, and About says MBTA vehicle locations come from MassDOT, as its data licence asks
- **Live's route card and Details no longer show a replacement-buses notice**: the warning on 503 Kingston Rd was never approved
- **Live's All routes trip-time arrow follows the number shown**: "5% faster" to "4% faster" drew an up arrow because it followed the trip getting longer
- **The cloud recorder saves each recorded agency's whole-network vehicle counts every minute**: Fleet can show how many vehicles are on a trip now and how many are out with no trip, across the whole network, including TTC routes Live doesn't record
- **Hamilton's Live recordings miss fewer minutes**: when Hamilton's feed briefly fails, the recorder tries once more a few seconds later instead of skipping that minute

### Atlas Studio

- **Studio's map no longer draws every line thin and pale when you're away from the agency you last opened**: that agency's focus faded every other agency's lines even when it was nowhere in view, and faded lines now thicken with zoom like the rest
- **Studio's Fleet gives each mode its own row**: one combined count mixed trains of several cars with single buses (TTC: subway, light rail, streetcars, buses)
- **Studio's Fleet leads with vehicles in service now**: every vehicle on the road and the vehicles the schedule runs at this hour, then a chart of each time of day you can hover or click
- **Fleet's "Scheduled now" counts the vehicles the schedule runs**: it counted the vehicles the schedule's frequencies would need, 1,819 against 1,790 for the TTC at the evening rush
- **The network total and route card show vehicles in service now beside "As scheduled"**: for cities and routes Live follows, while the picked time of day is the current one
- **Studio Fleet says how many vehicles are out with no trip**: "294 not on a trip" with "230 at garages" below
- **Fleet's "In service now" counts only vehicles on a trip**: most of the evening count is buses pulled in for the night
- **Fleet's counts sit right-aligned in the number column**: the count wrapped out of line beside its label
- **Studio's Fleet heading names the agency**: the heading gave only the mode and route count so another agency's figures could pass unnoticed
- **Fleet shows only the whole network**: a clicked route's one-route view had an unexplained dated heading
- **Fleet names vehicles as the page does**: screen readers heard "Buses Needed" on tables titled "Vehicles Needed"
- **Studio's Fleet figures for Hamilton and Kingston update with every data update, like the other Studio cities, and always match the map's schedule**: they were held at Nov 24, and Fleet's buses needed was read separately from the map's own schedule so it could lag behind
- **Studio shows loading words only in the map's usual pill, bottom right**: Live, Schedules, Vehicles and opening Studio
- **Studio no longer draws a second [loading pill](https://github.com/Transit-Atlas/Atlas/issues/2267)**: or a card at the top left or under the search bar appeared instead of where every other map says it's loading
- **Studio's Live, Fleet and Schedules open on the city the map is on**: opening a page jumped to the agency last used in the browser (Calgary opened YRT, Toronto jumped to Hamilton)
- **Studio's Live, Fleet and Schedules say when a city has no data**
- **Studio's Live, Fleet and Schedules leave the map where it is**: opening a page moved the map to an agency's whole network, even with a view in the link
- **Studio Live offers only cities it has figures for**: Edmonton, Halifax, Muni, YRT and Burlington opened to a "no data" note, and the menu listed 9 cities when 4 had figures
- **Studio Live shows every city the Live map has buses for, including Kingston**: Kingston and the MBTA opened on an empty box or said "Live doesn’t cover any Kingston Transit routes" because only some reads looked in Studio's private files
- **Cities with live buses show each running route's destinations and live gaps**: this holds until a week of figures is recorded
- **Studio Live's "no data" note lists the other cities like the Live map and every other list**: it had its own "Live has:" list in a different style, with big boxed buttons and mixed short and full agency names; a Live city without figures yet gets the same note
- **Studio's Live route panel opens with late departures by hour**: the late bars are drawn like the route card's chart (same bars, period highlight and hover, coloured by how often trips are late) and left out when too few days were measured
- **Studio's Live panel is one plain panel**: the agency panel is one panel with sections, not boxes inside a box, and the colour key pill shows from the start
- **Studio's Live Right now card matches Live's**: it shows vehicles, Scheduled lines and per-branch gaps from the same live readings steered by the Direction chip, so the two views no longer give different right-now figures
- **A route with no live reading says only that**: the week's table says its figures are recorded past service
- **Studio Live's late bar says which hours it covers**: the bar showed the whole day while the table showed the picked time, so TTC 504 showed "Late 18%" for the evening above an all-day "8% late" chart
- **Studio Live's "data up to" date is the last day its figures count**: the TTC read "Data up to Nov 27" over a table excluding Nov 27, because today's half-recorded day was named
- **Studio Live explains its late colours**: the Late row beside Bunching in Measurements replaces the bottom "Late · 5+ min" pill and gives the agency's own limit where it has one
- **"Not measured" stretches show dashed**: it was the same grey as "Under 0.5 min"
- **The Views pill moves to the bottom**: it only changes what the lines show so the top bar keeps Agency, Direction and Time
- **Studio's Live and Schedules route lines are as thin as the regular map's**: every route was drawn about twice as thick, so the picked route didn't stand out
- **Studio's Live tab shows the same icon and number as the main map's**: it used a different icon and showed the open agency's recorded routes (22 on the TTC) instead of the agencies Live covers
- **The Live tab's number no longer shows the last city's**: it appeared only after Live had been opened for that city, so switching city could briefly show the last city's number
- **Studio's tabs fold to icons once you open one**: the top bar now has more room and reads the same across Atlas
- **Studio Live stays steady while a route loads**: opening a route whose data was slow to arrive sent the page into a re-render loop, because the map's status pill was rebuilt on every render, logging hundreds of errors and keeping the browser busy
- **Studio Live titles a route by its name, "Viva Blue", when its address names it by number**: an address with "blue" found no route and the title read the bare code
- **Atlas Studio's Live reports cover the TTC's Ten-Minute Network**: 23 frequent bus routes join the 10 streetcars, once a week of their positions is recorded
- **Studio's Schedules opens on a summary**: routes run more often, less often, added and removed, and each count opens its routes
- **Studio's Schedules lists every changed route with both schedules' figures**: routes are grouped by how they changed across the whole day, each listing the times of day it changed (the groups only counted the time of day picked in the top bar)
- **A route's card shows its old and new frequency**
- **The Schedules list is a full page, not a narrow panel over the map**: it has the agency card's rows and both dates' figures at the right, times that no longer run into the next column or get cut off, and each row's colour dot matching its own numbers
- **Fleet's vehicle counts have thousands separators**
- **Studio's Schedules page no longer shows the hidden map's "0 routes, 0 agencies" footer over it, and an old Schedules link with ?agency= opens that agency's Schedules**: the footer counted a map the page covers, and the old link dropped back to Studio's opening map
- **Studio's Schedules charts show each hour's own frequency**: like the route card's hour chart (every hour showed its time of day's single figure)
- **A time of day a route ran only part of shows "—"**: with "15 min from 2:26 PM" under it (the cell read "15 min" like a full period)
- **Studio's Schedules says when it compares two different seasons**: Hamilton and RTD Denver compare a summer schedule with fall and Guelph spring with fall because no earlier schedule from the same season exists
- **The route card shows both schedules in full**: it cut off the newer column
- **Studio's schedule comparison reads a route's length as the map does**: TTC 52 read 2–80 stops because a 2-stop piece between Lawrence Station's bays counted as a branch (it reads 41–80)
- **TTC Line 1 no longer reads 247 minutes**: three short turns counted as extra branches
- **The Mac build uses the branch switches the published map uses**: it left them off, so Hamilton, MBTA, RTD Denver and TTC showed different stretches and stop counts than the cloud build
- **Clicking a route on Studio's map opens its route card**: with no Studio page open a click did nothing
- **A route whose figures are held back is drawn and framed**: it left the map zoomed out with no line
- **Studio's map has Frequency, Day, Time and Mode filters**: the lines were coloured by frequency with no way to filter them, as the main map can
- **Studio has its own product page, and its vehicle-count tool is now called Fleet**: the page lists Fleet, Schedules, Slowest Stretches and the AI assistant, opened from the footer wherever Studio shows
- **Studio's panels line up with the search bar, and its agency choice is in the Settings menu**: panels were a fixed wider size so the 505 Dundas panel ran under the Live button, and the top bar keeps only the page's own menus; Studio stays local only
- **Studio no longer gives 11 agencies a made-up end date like "valid through 2050"**: their schedule files carry a placeholder end, which Atlas now records as "no end date", and the weekly refresh keeps it that way

### MCP

- **Atlas Studio's AI tools give each route card line's longest scheduled wait beside its typical one**: "every 42 min" on YRT 85 on Sunday midday comes with its longest wait of 51 min, read from the same gaps the card uses.
- **Atlas Studio's AI tools work out vehicles needed at any whole-minute frequency, on weekdays, Saturdays and Sundays**: planners were told "no figure" for every 9 or every 5, so a route already running every 8 could only be priced as a cut. A frequency between the map's tiers is worked out as typed and the answer says which map colour it would be drawn in; agencies built before this say so until their next rebuild.
- **Atlas Studio's AI tools check every route against a stated frequency in one call**: one call gives each route's first and last trips with pass or fail (Guelph weekday midday every 15; planners' questions took 26 or more calls)
- **Those frequency checks now fit in an AI chat**: CTA Sunday every 10 went from 90 KB to under 25 KB, failing routes 40 at a time and passing routes by name, since 227 KB answers made assistants skip the tool
- **One answer compares a network's weekday and Sunday service**: it names which routes stay frequent (Brampton midday: only 502 on both days), where it took a question per day
- **Atlas Studio's AI tools compare a route across years of History**: between two dates it names each schedule's exact date and the change in each part of the day (TTC 29, 2019 to now; OC Transpo and Calgary, with no History, say so plainly)
- **They compare a whole network across years of History**: the answer gives how many routes ran every 10 minutes or better each year and which started or stopped meeting it (Kingston midday)
- **The newest year's History count says what it covers**: only routes History has a schedule for that year (Kingston Transit: 7 of 10 beside today's 21 of 26)
- **Atlas Studio's AI tools give buses needed for a whole agency**: a subway line's vehicles are trains, not buses (TTC Line 1, 56 trains in the AM peak); assistants added these up by hand and got them wrong (a bus total of 91, "16,205 routes")
- **They give agency totals, shares and ranks themselves**: "12 of the 40 routes running on weekdays", an agency's place of 31, and agencies and routes by country
- **They give scheduled trips, trip-hours, km and span by day**: per route and in total, with first-to-last span, counting each "every X minutes" departure once and leaving out layover
- **One "routes running" count is given for an agency and part of the day**: NJ Transit weekday midday: 210, not 249 or 211, since one tool counted routes with a few trips as running and the others didn't
- **Atlas Studio's AI tools answer how many people live near frequent service**: per metro from Atlas's dated coverage table, with a city's coverage beside its country's other metros and a plain note when a city has no figure
- **They explain the coverage figures**: the answer gives both counts (48 Canadian metros counted, 10 listed) and its rule in plain words ([#1572](https://github.com/Transit-Atlas/Atlas-Internal/issues/1572))
- **Coverage answers use the right hours**: weekdays, 7 AM–7 PM, not AM peak, midday and PM peak
- **Atlas Studio's "routes every N minutes" lists match the map's frequency filter**: TTC weekday AM every 10 listed 84 routes where the map showed 72, since it still read the old whole-route value
- **Those lists name routes they would have skipped**: routes whose usual wait fits but longer waits don't are named instead of skipped
- **An agency isn't said to run no routes when its routes just have too few trips for a frequency**: Ontario Northland: 16 routes run midday, [#1564](https://github.com/Transit-Atlas/Atlas-Internal/issues/1564)
- **Agencies can be ranked fewest-first**: agencies with no service are then named apart ([#1532](https://github.com/Transit-Atlas/Atlas-Internal/issues/1532))
- **Atlas Studio's agency rankings fit in an AI chat**: each agency names its first 10 routes meeting the bar (counts stay whole), since a PM-peak every-30 ranking ran to about 102,000 characters ([#1555](https://github.com/Transit-Atlas/Atlas-Internal/issues/1555))
- **A ranking says how much it shows**: a ranking asked for 100 says it shows only 20
- **Rankings say where each agency stands**: each agency's place is given, ties included, and an agency asked about gets its place even past the top 20
- **The Live ranking lists every route late more often than last week**: for example TTC streetcars, 512 St Clair
- **Atlas Studio's agency rankings sort agencies by the right modes**: exo no longer counts as rail only, and TTC and TransLink are "buses and some rail" not "buses only"
- **Rankings word frequencies correctly**: routes read "every 3 min" not "every 3"
- **The TTC lateness ranking says which routes it can't rank and why**: which of its 33 recorded routes ([#1560](https://github.com/Transit-Atlas/Atlas-Internal/issues/1560))
- **Rankings say when an agency's schedule has ended or ends soon** (Red Deer Transit)
- **Atlas Studio's answers give the agency's schedule end date**: every answer about an agency (Live answers, on-demand zones, speed answers) gives it
- **A schedule that has ended or ends within a week says so**: Moose Jaw's, March 2024
- **Schedules that give no end date say "no end date"** instead of a made-up date, and carry the pages' warning when the timetable hasn't changed in 12 months
- **The agency list no longer gives a "schedule added" date**: it was Atlas's last refresh, so a 2019 schedule read as added this month
- **Atlas Studio's AI tools follow each agency's data terms**: WMATA, Embark, UTA, IndyGo and 13 other agencies are no longer answered for, since their terms bar other tools or need written permission (they stay on the map and in History)
- **C-TRAN is answered again, with the credit its licence requires**
- **A compared agency that is left out is named with why**: Whitehorse beside Kingston, a Yukon ranking, while the rest are still compared
- **Atlas Studio's AI tools give the credit each agency's data licence asks for**: the TTC, TransLink, VIA and 30 others had carried none (it credited only 511.org agencies)
- **The 511.org credit now reads "Data provided by 511.org"** with its link for the nine Bay Area agencies, and the licence's name is the link in the credit
- **Atlas Studio's AI tools say what the test server carries**: it gives Atlas's full agency count (651 as on the Agencies page, then the 622 it can answer for, not the 622 alone), names the agencies it does have when it points to ones it doesn't (STM), and asks buses-needed answers for the end date
- **They know regions by short name**: "DC" or "District of Columbia" is found (filed as "Washington DC")
- **Region answers say what is left out**: an unknown region says so, a region whose only agency is left out by its data terms (WMATA) names it and why, and a list says how many more agencies Atlas has there
- **Atlas Studio's AI tools tell assistants to give the schedule's end date**: some assistant apps drop Atlas's opening instructions, and in a 50-question test most answers left the end date out ([#1584](https://github.com/Transit-Atlas/Atlas-Internal/issues/1584))
- **They tell assistants to label their own figures**: a count of rows, a total of buses needed across routes (counted once per group sharing buses), a ratio or a walking time is the assistant's own
- **Late and coverage shares are explained**: a late share counts weekends too, and a coverage share isn't a grade of a city's transit
- **Ridership and fares get "Atlas has no figure"** instead of a number from memory
- **Atlas Studio's AI tools tell assistants to give the figures already returned**: in a ChatGPT test, answers left out a route's weekday hours, today's bus counts, the Atlas map pointer and a route's own figures
- **They tell assistants not to guess**: one said whether Viva is in Atlas from memory, and one added its own "about 4 minutes" to a right-now answer
- **Answers lead with what was left out**: the other on-demand zones, today's first and last trips in a route's history, how many routes have speed figures
- **The note reads right when only one route has Live or speed figures**, and names Live one way throughout
- **The day after midnight is stated**: 1:30 AM Sunday is Saturday's Late, and it agrees between the live and schedule answers
- **Atlas Studio's AI tools say Live's late and bunched measures describe past service**: and bunching counts every day of the recorded week
- **Asked how late a route ran, they give the latest week's figure**, not the last half hour's gaps (TTC 504, 505)
- **A route Live doesn't record is said plainly, with its schedule-only figures** (TTC 29, [#1561](https://github.com/Transit-Atlas/Atlas-Internal/issues/1561))
- **A recorded route's held-back Live figures say why** (TTC 505, 509) instead of calling it unrecorded
- **Atlas Studio's AI tools say which frequency figure is which**: History and schedule changes give the map's grade while route answers give the typical wait ([#1585](https://github.com/Transit-Atlas/Atlas-Internal/issues/1585), [#1586](https://github.com/Transit-Atlas/Atlas-Internal/issues/1586))
- **A schedule change's typical wait is labelled beside its grade**, and History's newest row says it is read the older way
- **Rows name each measure they show**: a row such as "every 18 → every 20" does, and schedules saved the older way give one direction's wait with today's map figure beside it (Brampton 1 evening: 20 in History, 37 on the map)
- **A schedule change is given as frequency grades**: Hamilton 01 King AM peak: every 15 to every 20, not 15 to 16 minutes
- **Atlas Studio's AI tools say which frequency tier the map's filter keeps a route at**: Kingston's 12 PM peak (every 30, kept at ≤60) and OC Transpo 1 late at night ("≤60 min", not only its "every 15") no longer read as contradictions or as passing faster tiers the map drops it from
- **Atlas Studio's AI tools flag when a route's frequency figures disagree**: RTD 31 weekday mornings read "every 10 min" beside a 60-minute grade, SEPTA 63 "every 10" beside "every 60"
- **They flag a kept frequency that contradicts the answer**: Wichita 13 on Saturday mornings was kept at every 60 while the answer said Irregular
- **They flag counts that contradict the route's own list**: TTC 87 on Sunday evening and YRT 004 weekday PM peak counted as every N min with their own list saying Irregular or slower
- **A longer wait is flagged even past an hour**: a 66-minute wait beside "every 23–62 min" (Metro-North Hudson)
- **Atlas Studio's AI tools say which direction a range's slowest figure comes from**: a spread between directions was called "the quietest part of the route", and now the direction is named (GO 12 PM: the buses from Dundas St. @ Hwy. 407 Park & Ride)
- **A branch's late-night figure names its card line**: TransLink 99: Boundary Loop short turns
- **An all-day route's long first gap no longer reads as service starting partway**
- **A late wait says it counts to the end of the period**: Guelph 99's weekday Late (Irregular, wait of 85, cards saying every 15 min until 1:03 AM) and TTC 501's Sunday Late (47 min beside "every 5–10 min") ([#1380](https://github.com/Transit-Atlas/Atlas-Internal/issues/1380))
- **Atlas Studio's AI tools explain figure differences from Atlas's own words**: TTC 29's History reads every 8–16 min in 2024 and 2026 but every 8 in 2025, since only some schedules hold the busier shared stretch's figure ([#1531](https://github.com/Transit-Atlas/Atlas-Internal/issues/1531))
- **History no longer blames Atlas's edge rule for a long late-night figure** (TTC 504), and gives both figures
- **History no longer says the faster figure may come from a shared stretch**
- **The method note quotes the Docs page** for why the map and a route list differ
- **Atlas Studio's route history and schedule changes give the figures the cards show**: TTC 11 weekday AM peak reads "every 13–18 min", not "every 18 min"
- **A route running part of a time of day reads as Studio does**: "every 60 min until 5:17 PM", not "every 103 min"
- **A comparison uses only the main stretch each row shows**: a TTC 504 comparison cited a 2015 "main stretch every 4 min" whose row read every 5 and left out today's shared stretch
- **Atlas Studio's schedule changes no longer say a route was cut**: Kingston 2 read "no service" though it runs every 30 (its other direction has 2 trips), and its figures now match the route frequencies
- **Schedule changes no longer give a history Atlas lacks**: agencies with neither History nor a comparison say so plainly ([#1567](https://github.com/Transit-Atlas/Atlas-Internal/issues/1567); OC Transpo was offered a year-by-year history)
- **Atlas Studio's AI tools read each route frequency at the same stop as the route card**: West Coast Express at Waterfront read "every 35" on the card and "every 38" beside it ([#1558](https://github.com/Transit-Atlas/Atlas-Internal/issues/1558))
- **A card line's time now names its stop**
- **Lines read each row at its last stop**: hour-by-hour figures said they were read where trips reach the end of the line (QM20 at 9 AM: every 23 min, not every 13, timed at drop-off-only terminals)
- **The answer says which stop each figure reads**: GO Barrie gave three PM figures with no reason
- **Live stop answers rate a gap against the card's figure**, not the raw timetable value
- **Atlas Studio's hour-by-hour answers match the route card's hour chart**: they say "no trips" only when none run, and list a shared stop's column once (GO Barrie at Maple GO)
- **They list every branch then running and count lone trips** (RTD 31's 106th & Melody at rush hour)
- **They keep a branch that runs mostly at night**: TTC 501's Long Branch cars after 11 PM, so "Humber: no regular trips" is gone
- **They name every branch a shared stretch counts**: "towards Elmvale or Greenboro" for OC Transpo 40
- **Atlas Studio's AI tools give each branch's own frequency beside the shared stretch**: the 504 to Broadview read every 4 min by the hour beside the card's every 10 ([#1565](https://github.com/Transit-Atlas/Atlas-Internal/issues/1565))
- **The shared stretch is given with no stop named**: Red Line: Alewife to JFK/UMass every 5 min, each branch every 10
- **Branch and direction lines sit beside the grade**: route branch and direction lines (TTC 304 Sunday, OC Transpo 62), and a shared frequency says where it applies (TTC 504)
- **Branch trip counts say they overlap and don't add up**: SkyTrain Expo Line: 454 against 427
- **Every destination row the card shows is given**, including "Irregular" and part-evening branches (Metro Transit 10 on Sunday nights)
- **Atlas Studio's AI tools name a route's branches as the cards do**: Brampton 511's branches read "Direction 1" and "Direction 2" where the card says Eastbound and Westbound ([#1602](https://github.com/Transit-Atlas/Atlas-Internal/issues/1602))
- **Destination names drop repeats and prefixes**: no destination only repeats the route's name, and "West:" or route-number prefixes are dropped (Foothill Transit 699: "Downtown Los Angeles")
- **A "via" pattern is its own branch where trips run differently** (TTC 25 toward Steeles), and the 501's late-night Long Branch trips are their own branch
- **A figure isn't called the slower direction when the schedule gives one direction** (STL 12)
- **Atlas Studio's AI tools name a route's directions as the cards do**: frequency lines carry each direction (TTC 504 eastbound and westbound, RFTA's Inbound and Outbound)
- **Right-now answers name destinations as the Live map does**: "to Long Branch" not "to Humber" and "to Finch & Morningside" not "To Finch and Morningside"
- **Live stop answers name where buses go in the current part of the day** (westbound 501 at Spadina midday goes to Humber)
- **Atlas Studio names routes and branches as the map does**: "Viva Blue" not "blue"; LA Metro's E Line no longer reads "Metro E Line Metro E Line" ([#1566](https://github.com/Transit-Atlas/Atlas-Internal/issues/1566))
- **Destinations read as the map's**: LA Metro 40 starts at Patsaouras Transit Plaza, not a bus yard
- **A stop isn't listed as a destination of its own loop routes** (RFTA BG, CL, CM and MV at Rubey Park)
- **A stop's route figure names the destinations it counts that have no row** (RIPTA 20 at Elmwood & Reservoir)
- **Atlas Studio's AI tools give a route's breaks in service from all its trips**: Kingston 2 toward the Bus Terminal no longer lists one evening break though trips run from 4:42 AM
- **A line-wide break is given only when every direction has it**: West Coast Express, 8:40 AM to 3:50 PM, ending when trips start again (eastbound at Waterfront 3:50 PM, not 4:19 PM)
- **A night route on the same street runs overnight only** (TTC 29 and the night 329, [#1530](https://github.com/Transit-Atlas/Atlas-Internal/issues/1530))
- **Atlas Studio's AI tools give a route's real first and last trips**: each direction's and the whole line's (King County Metro E Line southbound ran to 3:52 AM, not 8 PM)
- **A card's "until 12:23 AM" is explained**: it is the last trip passing a later stop (GO Lakeshore West westbound 6:10 AM to 11:47 PM)
- **A late wait names the last trip before midnight** (HSR 11, [#1596](https://github.com/Transit-Atlas/Atlas-Internal/issues/1596))
- **A standards check counts the wait to the edge of the hours asked**: TTC 925 no longer passes "every 30 from 6 AM to midnight"
- **Caltrain Express no longer has evening trips after its last departure**
- **Atlas Studio gives a route's real first trip when it leaves before 5 AM**: "4:30 AM" not "during the 5 AM hour" (OC Transpo 7; Mason Transit 21's 3:25 AM trip read "first 4 PM"), since Atlas's day starts at 5 AM
- **The route list no longer misses early trips** (Pittsburgh Regional Transit 1)
- **Kingston 2's 4:42 AM trip no longer reads as no Overnight service** ([#1605](https://github.com/Transit-Atlas/Atlas-Internal/issues/1605))
- **The Overnight answer and each direction name it** ([#1581](https://github.com/Transit-Atlas/Atlas-Internal/issues/1581), [#1576](https://github.com/Transit-Atlas/Atlas-Internal/issues/1576))
- **Atlas Studio counts early-morning trips in the right part of the day**: a trip before 6 AM (Kingston route 2 at 4:42 AM) counts in Overnight at the stop and in trip counts (32 and 31 no longer disagree)
- **Overnight service reads right on CTA and AC Transit**: CTA's Brown Line no longer reads as almost no service overnight, and AC Transit's 800 shows its 12 to 14 trips rather than 4
- **The Brown Line's first weekday train is 4 AM**, not 12 AM
- **Atlas Studio's Overnight answers name the morning's trips**: Overnight trips that are all the next morning's first (TTC 510 "some trips (6)"; TTC 504's 24 beside a last trip at 2:19 AM) are named so
- **Asked for 2 to 6 AM, the answer gives the hours after midnight** (Red Line every 30 min all night)
- **A route running all night says so**: "24 hours, 7 days a week" only where every hour runs both ways, "Runs overnight only" for no daytime service, instead of "first during the 5 AM hour"
- **Atlas Studio's night-service answers list routes by the Night Service page's rule**: a route runs through the night only when it does in every direction (SEPTA T5)
- **The same night-route mark is used in every answer** (TTC's Blue Night buses, not 1,043 routes with no trips)
- **An answer gives each route's late-night and overnight frequency**
- **Atlas Studio's AI tools keep shares within 100%**: a share of routes never reads "177 of the 176"
- **A late-stop list covers every part of the day when one is asked about**, and says which days the late stops count (a TTC 501 stop showed more departures than the whole route's week)
- **One route's late stops from every part of the day are listed together**, most delayed first (Kingston 2: Stuart / George at midday)
- **Atlas Studio's live stop answers rate gaps against the stop card**: a 13.5 min gap at King & Spadina on a stretch scheduled every 5 no longer reads "even" for lack of a figure, and a gap with no schedule to compare isn't called even
- **A stop's gap isn't called the route's frequency** (TTC 504 after 1 AM: stops 6, 8, 11 min, route every 10)
- **Arrivals at stops only lone trips serve name their direction**
- **Atlas Studio's live answers don't call a stop a long wait** when vehicles have since passed beyond it (Hamilton B-Line at Queenston at Nash, [#1573](https://github.com/Transit-Atlas/Atlas-Internal/issues/1573))
- **Next-arrival clock times agree with minutes-away** ([#1571](https://github.com/Transit-Atlas/Atlas-Internal/issues/1571))
- **The vehicle-count tool no longer says Atlas has no Live data for Kingston Transit**
- **YRT, DRT, Brampton and Burlington have live readings**, not a "paused" recording they had since November 24
- **Atlas Studio's right-now answers place vehicles as the Live map does**: a vehicle's next stop several stops past its last one is said so (TTC 504 car 4632, [#1593](https://github.com/Transit-Atlas/Atlas-Internal/issues/1593))
- **No car is placed behind the stop it last passed or given one stop as both** (TTC 504, 506)
- **Vehicles counted match those listed**, and none is "standing" that just passed a stop
- **Route right-now answers count as the route card does**: each direction's vehicles and gaps (9 vs 8), and they give Live's Scheduled lines
- **Atlas Studio can say how a route is running right now**: where a route's vehicles are ("the next car north passed Queens Quay 4 min ago"), when the next vehicles reach your stop and whether bunched, and the stops of a bunch or long gap in order
- **It says how many of an agency's vehicles are out** ("In service now" and "Not on a trip", as Studio Fleet), and, on the online version, how a route is running (the 504's vehicles) instead of the planned count
- **The hosted Atlas Studio MCP gives how often routes run**: for routes the feed names without a number (TransLink's Expo Line, all of Clemson's), and how often any route leaves a stop
- **It gives trip times and frequency between two stops**: how long a trip takes between two stops and how often any route goes between them
- **It says what changed in a schedule, and takes calls from the cloud**: wherever Studio's Schedules page has the comparison, and the site's bot protection had blocked the cloud calls
- **Atlas Studio keeps answering on the hosted server**: agency rankings no longer fail with "Too many subrequests"
- **A freshly started server uses the previous release's schedule files** while a new release uploads
- **The AI tools recover after one failed read** instead of failing until the next release
- **Atlas Studio's trip tools read each agency's current schedule**: trip times, transfer waits, service amounts and first trips came from timetables uploaded once on November 29, so 198 agencies whose schedule changed were answered from the old one, and every rebuild and refresh now uploads them
- **The trip tools don't give 0 km**: TTC 504 and 7 read 0 km because published timetables predate km, and now say Atlas has no km figure yet ([#1568](https://github.com/Transit-Atlas/Atlas-Internal/issues/1568))
- **Atlas Studio's trip time is over a route's main pattern, as the Live page does**: 501 Queen: 29, not the 19-minute average of every short trip ([#1557](https://github.com/Transit-Atlas/Atlas-Internal/issues/1557))
- **The shortest and longest trip come in whole minutes** ("26 to 30 min")
- **An agency timetable that looks wrong is warned about** (Athens Line 6)
- **A trip time says it covers one direction** and how to get the other way
- **Atlas Studio's trips between two stops find the right stops**: CTA Clark/Lake to O'Hare no longer stops at Damen-O'Hare, and Calgary's Brentwood Station (Brentwood LRT Station) finds its CTrain trip
- **Stops are named even when no direct trip joins them**
- **A platform isn't read as the destination because its trains go there** (TTC Union to Vaughan Metropolitan Centre), and "Finch" no longer matches "Goldfinch Pl"
- **Only routes running in the hours asked are listed**
- **Atlas Studio's combined service between two stops adds up**: every route's trips, less those leaving together, give the combined count (96, 69, 36)
- **Uneven service reads as a range**: "every 11–21 min" instead of "waits up to 21 min"
- **Trips leaving in close pairs say so** (Dufferin Station southbound, [#1569](https://github.com/Transit-Atlas/Atlas-Internal/issues/1569))
- **Atlas Studio gives transfer waits**: the scheduled wait between routes by part of the day (CTA Howard, Purple Line to Red Line)
- **Stop names are checked against IDs**: a stop name that names a different stop than the ID given is said ("Oakwood & Eglinton" with stop 5916)
- **A combined frequency asked for without stops asks for the two stops**
- **Atlas Studio's stop answers read only the route, bay or platform asked about**: Ossington Bay 2 gives route 63 northbound only, not "every 3", and the every-route figure counts only the routes that stop there (TTC Union streetcar platform, CTA Clark/Lake)
- **A one-route reading is labelled that route's**, never "all routes" (RIPTA 20)
- **Another route's figures no longer appear at a stop the asked route doesn't serve** (TTC 504 at Union)
- **The answer says plainly when the route doesn't stop there** and names those that do
- **Atlas Studio no longer says no trip leaves a stop while listing the route's departures**: TTC 63 at Oakwood and St Clair
- **A route named by its long name in one place and its number in another is now named with the timetable's departures**: Metro Transit's Gold Line, 905, [#2272](https://github.com/Transit-Atlas/Atlas/issues/2272)
- **A route that stops there but starts no trips is named with the timetable's departures** (TTC 29 at its last stop)
- **Atlas Studio's stop answers find the stop asked for**: a station's platforms read as one station (MiWay's Kipling Terminal or Station), and a stop typed without small words ("Cedarvale Station Bay 7")
- **Exact stop names are found**, such as "69th St Transit Center" (which also names its North and South Terminals)
- **Names with hyphens or accents are found** (STM's Lionel-Groulx, Guy-Concordia, YUL airport stops)
- **Atlas Studio's stop answer can read one side of the street alone and find a route by its ID**: TTC's Broadview at Langley (stop 1759 or 1760), and MBTA Newburyport/Rockport Line at Beverly, which was said to be missing and listed anyway
- **Atlas Studio's AI tools list a route's stops in order along the pattern most trips run**: the TTC 504 list ran along Queen St West, which few cars take ([#1562](https://github.com/Transit-Atlas/Atlas-Internal/issues/1562))
- **They give the count and each branch's own stops** (Kingston 2, Guelph 99, MBTA Red Line)
- **Each station is counted once** (OC Transpo Line 1 said 26 stops for its 13 stations)
- **Atlas Studio's AI tools find agencies by the names people type**: "KCM", "Greater Cleveland RTA", "Tri-County Link", "Niagara Region Transit", "Metra", "Muni", "Metro Transit", "HSR" in lists and "NJ Transit Bus"
- **An ambiguous name lists the agencies it could mean**: "Regional Transit Bus" lists a few at a time and only those running a mode the name asks for
- **The agency list reads names as the route tools do**
- **A question with no part of the day says the period is missing**
- **Atlas Studio's AI tools find the agency you name**: "Denver RTD" and "MTA New York City Transit" (with route B82) are found with a new find_route tool listing close matches
- **Agencies split across feeds name the feeds to pick from** (MTA New York, exo, Bustang)
- **"Sound Transit" no longer gives Owen Sound Transit's figures**
- **"RTC" and "Port Authority" ask which agency is meant**, and "CityBus" names Santa Rosa and Greater Lafayette (the latter can't be served, by its data terms)
- **Atlas Studio's AI tools find routes and stations by the names riders use**: "West Coast Express" names TransLink's WCE with guessed agencies carrying no data credit ([#1591](https://github.com/Transit-Atlas/Atlas-Internal/issues/1591))
- **Named lines are found**: "SkyTrain Expo Line", "CTrain Red Line", "O-Train Line 1" and "Link 1 Line" ([#1580](https://github.com/Transit-Atlas/Atlas-Internal/issues/1580))
- **More names are found**: "Line 4 Sheppard", "Kipling Station", all five Zum routes, "E Line" with no agency
- **A route is found by its id or number**: TransLink's Expo Line, 30053, and a route by number when the feed names it "Line 6 Chauncey" (Athens Line 6)
- **Atlas Studio's AI tools find on-demand services by name or city**: Airdrie Hello To Go, Chandler Flex, BWG Transit, and "Twin Falls" for Ride TFT, which had read as "not in Atlas" or "no agency matches"
- **Atlas Studio's "agencies near" gives true distances**: Hamilton Street Railway no longer reads 3 km away, farther than Burlington Transit
- **"Agencies near" finds towns**: agencies running through a town are listed, including towns as small as Poughkeepsie or Eureka (ACE near Livermore, Hudson Link near White Plains)
- **"Washington DC" and "Bethesda" are measured from the city**, with what was used said and agencies the test server has no schedules for marked
- **Atlas Studio's routes near a place start from the station the place names**: near Harvard (MBTA) it no longer counts every Harvard St and Harvard Ave stop (about 60 routes)
- **Routes near a place say how far each route's closest stop is** ("within 300 m" of Waterfront reached Granville Station)
- **Routes near a place say "Runs all night"** instead of blank trips (Staten Island Ferry)
- **Atlas Studio's on-demand answers cover an agency's zones fully**: an agency's zones or those near a corner, with hours, pickup and booking as the map shows them (Ride CK's stops counted in Chatham and Wallaceburg)
- **Services drawn only as stops, or not on the map, say so**
- **Zones beside a place are found from either zone's name** (Keswick and Glenridding Ravine, Edmonton) and named when left out
- **On-demand answers stay short for many zones**: at most 20 entries, with a note when Atlas has no hours for a zone
- **Atlas Studio's AI tools no longer give rider rules**: on-demand zones don't carry the age to ride alone ([#1570](https://github.com/Transit-Atlas/Atlas-Internal/issues/1570))
- **The agency's on-demand page isn't linked**
- **The rules now travel with each tool**, so apps built on the Claude API don't give fares or booking steps from memory
- **Atlas Studio can say where a route or network runs slowest**: average speed by stretch and part of the day, slowest first, from Live's weekday recordings
- **Slowest-stretch lists leave out stretches at a line's ends**
- **Speed answers take routes by the numbers riders use** (Hamilton's 10 B-Line, not "5780")
- **A route with no speed figures no longer takes another's** (TTC 29 and the 929 Dufferin Express)
- **Atlas Studio names a route's lettered twin and the routes along it correctly**: Guelph's 99Lite and STO (Gatineau) beside Ottawa's 7 are named, LA Metro 2 no longer shares a street with about 95 "Metro Local Line" routes, and Denver's 0L is listed beside route 0 and no longer Boulder's SKIP
- **Atlas Studio counts every bus on the busiest streets**: where buses already come every 2 minutes or better, a bus a minute behind another counts as a new chance to board, so Yonge north of Finch reads every 2 min, not every 3
- **Atlas Studio's MCP links expire after 30 days**: new External and Agency links stop working after 30 days unless another expiry is picked (existing links unchanged)
- **The MCP link list shows no tokens unless asked**
- **A request for more use is sent again**: it failed because the hosted server couldn't reach Linear
- **Someone over the daily limit is told when they can ask again**, and can ask for more from their AI app or a short page
- **Atlas Studio's MCP counts questions**: every tool asks the AI for the person's question and an ID reused for each call, so the testers list shows questions as well as calls
- **A blank ID isn't counted and an ID reused on another day counts as new**
- **Calls are kept for a limited time**: each call's record is deleted after 12 months, and testers' questions and answers 30 days after the pilot ends
- **The MCP page counts real failures only**: error rates leave out answers to a name Atlas couldn't match, counted apart as "No match"
- **Tools and Connect list "← MCP"** in their "On this page" list
- **A dot before Schedules, Live now and Live past shows whether each kind of data is current**: green, orange or red
- **The MCP points to King County Metro, Pierce Transit or Community Transit when asked for a Sound Transit bus**: it said Sound Transit had no route 556, because ST Express buses are in those agencies' files, not Sound Transit's
- **Atlas Studio's AI tools say when a route isn't in the current schedule, or which days it runs, instead of only "no route matching"**: a seasonal route out of season (CCRTA's WHOOSH Trolley) read as if it didn't exist ([#2273](https://github.com/Transit-Atlas/Atlas/issues/2273)).
- **Atlas Studio's standards check flags a period the map's rule fails though its typical wait passes**: HSR 6's PM peak (every 20 min, but only until 6:18 PM) read as a mistaken fail against "every 30"; the answer now says the map keeps it only at every 60 and why ([#1563](https://github.com/Transit-Atlas/Atlas-Internal/issues/1563))
- **Atlas Studio's first-trip explanation no longer names one route's example**: it cited OC Transpo 7's 4:30 AM trip on every route, including OC Transpo 7 on Saturdays, when no such trip runs ([#1588](https://github.com/Transit-Atlas/Atlas-Internal/issues/1588)).
- **Atlas Studio's Live route answers give the route's own weeks**: TTC routes read 8-day weeks sharing a day, from the whole agency's dates, beside figures counted over different days ([#1598](https://github.com/Transit-Atlas/Atlas-Internal/issues/1598)).
- **Atlas Studio's list of Boston's recorded routes now names them the way its ranking does**: it called the Silver Line 741–751 instead of SL1–SLW and left out Mattapan and the Green Line, so the two lists didn't read as the same routes ([#1579](https://github.com/Transit-Atlas/Atlas-Internal/issues/1579))
- **Atlas Studio's AI tools count gaps bunched at your own cut-off, not all**: "bunching as under 4 minutes" on TTC 510 gave a count of 23,561, every gap recorded, beside the bunched share; each figure now gives how many meet the cut-off and how many were counted ([#1574](https://github.com/Transit-Atlas/Atlas-Internal/issues/1574))
- **Atlas Studio's AI tools explain why an agency's published hours run higher than Atlas's trip-hours in plain words**: the note leaned on planner terms riders don't use.
- **Atlas Studio's stop answers give Overnight for each destination where trips run then**: a route without a regular overnight figure dropped Overnight from its destinations, though the stop's full route list showed its trips.
- **Atlas Studio names the most frequent route running when no route meets the frequency asked for**: asked which Chicago routes run every 4 minutes at 3 AM, an answer said none without the best one or how many run at all.
- **Atlas Studio writes times the way the app does, "7–9:30 AM" and "it's 5 PM", and reads a part of the day for reliability and bunching however it is spelled ("pm-peak" as well as "PM peak")**: its answers wrote "7 AM–9:30 AM" and "5:00 PM", and refused any spelling but the exact name
- **Atlas Studio's route history answers for the route asked**: asking for Halifax route 1 returned route 21's history, because any route whose name contained "1" could match
- **Atlas Studio MCP answers how often buses come at a stop**: planners ask it per stop, not per route; it gives the same figures as the map's stop card

### Data pipeline

- **Seasonal timetables reach the map when they start**: a big frequency change from an agency's new schedule that has started now goes through, listed in the publish report, instead of waiting for approval; changes within the same schedule still wait.
- **An agency's map can no longer fill with another agency's routes**: the data update now holds any feed whose stops sit far from the agency's own area, after Breeze Transit in Sarasota showed Space Coast Area Transit's routes
- **Feed switches are held for review only when something real was lost**: a new timetable is no longer held for a Sunday "drop" that was only a busier one-off Sunday in the old week (GO Transit, Dec 2026)
- **Lines that ended early no longer hold a feed switch**: a line whose own schedule ends before the feed does, or a seasonal line that ended before its old timetable ran out (OC Transpo 404–406 event shuttles, SEPTA M1 Bus shuttle, UTA 667)
- **Renamed or ended routes no longer hold a feed switch**: Sonoma County Transit 40 to 40x, 66X
- **A brief hiccup in Atlas Studio's AI tools no longer holds back a day's schedule update**: the publish check now asks up to three times, 30 seconds apart
- **Seasonal timetables update without waiting for review**: a seasonal timetable whose frequencies match the same date last year goes onto the map at the next refresh
- **Restoring an agency from the feed archive never brings back a timetable that hasn't started yet**: Burlington's, starting January 10
- **TARC and Unitrans read regular service in early December**: not the winter-break timetable, since a break starting mid-week or a few weeks of break outvoted the last regular weeks
- **An agency whose newer timetable has ended shows its older one as outdated**: Sonoma County Transit, once called valid through 2031
- **An agency whose shown timetable has ended is checked for a new one every day**: even after Atlas turned down an earlier file (Snowmass Village)
- **Rebuilds use the schedule file Atlas last downloaded**: a full rebuild could swap in an older file with a later stated end date (TTC stop names, 64 of 540 checked differed, and 27 other agencies)
- **Agencies whose schedule ended over 90 days ago no longer show frequencies**: Evansville, ended January 2025; the map, route cards, agency pages and Atlas Studio say the schedule ended while the agency stays listed
- **A schedule's end date is the last day anything runs**: Kingston no longer reads "valid through November 2027" when nothing runs after January 3 because of a calendar entry with no trips
- **An unchanged feed's end date follows today's rule when its calendar is a placeholder**: "June 2023" for Simi Valley, not "June 2025"
- **Brownsville Metro's buses show the times the schedule gives them**: Route 2's evening reads "every 30 min until 8:20 PM", where leaving out the agency's placeholder stops ran every bus a few minutes early (8:17 PM)
- **A placeholder stop at map point 0,0 no longer shows as a hub or a destination**: "buffer (not a stop)" for Brownsville Metro
- **Taxibus and dial-a-ride routes with a booked pickup and a drop-off-only stop read as on-demand**: Cascades East A and B, Telluride's Dial-A-Ride and Paratransit
- **A stop's direction is kept only where its buses actually head that way**: a place name starting with a compass word, like North Berkeley BART, was read as a direction and thousands of stops pointed the wrong way (Northbound, Westbound and so on)
- **TTC stop names are whole again and use current station names**: TTC's file cuts names at 60 characters ("... - Bayview Statio") and still says "Dundas Station" and "Eglinton West", and a hand-checked list of 41 stops now gives the full name, TMU and Cedarvale
- **A newly reported feed problem now shows its warning in the next release, Athens Line 6 among them**: the warning was only added when the agency's feed changed, so it stayed silent for weeks

### Platform and other

- **The Coverage page's tags line up under their headings**: four Live tags ran over the Studio column, so "Lateness" sat on top of "Schedule"
- **The home map opens lighter**: it reads only the chosen day's routes once a release carries day files (other days load on switching day, comparing or opening a card)
- **The home map does less work while it starts**: its empty overlays no longer make it re-read route tiles about three times too often
- **The map on phones gets going sooner**: colouring the route lines at start-up takes a fraction of the half second it took on a phone, with the same colours
- **The home page responds sooner on phones**: the map's route data is prepared in the background and handed over in small pieces instead of freezing the page for seconds
- **Text pages and the first visit load faster**: the About, Docs, legal and other text pages load only when opened, and visit counting and error reporting start after the page is up (errors from the first moments are still reported)
- **The home page shows its text straight away while the map loads**: it no longer goes blank for seconds
- **Pages with no map no longer load the map library before first paint**
- **Typing in search no longer redraws the map on every key**: the map waits for the search to settle, and a map check waits for a free moment
- **Clicking into the search box no longer freezes the page**: the suggested routes are no longer recounted in a way that grew with the square of the number of routes
- **Opening Live or History with search results open closes the results**: both panels no longer show on top of each other
- **Search results read right**: "Show more results" shows more instead of closing the list, on the map and in Studio, and expanded groups read "Stops · 900 matches" like "Routes · 143 matches"
- **Suggested routes come only from networks on the map**: Toronto no longer lists New York subway lines (#2129)
- **A route number typed without its space is found**: "50U" for Guelph's 50 U, in the map's search and Atlas Studio's answers
- **Every table sorts when you click a column header**: numbers largest first and names A to Z, with a second click turning the order round, so a long table can be scanned by any column
- **Atlas remembers your settings and can hide agencies with data-quality problems**: hiding low-quality routes, the map key and Data saver stay as you left them, and Settings lists which agencies have data-quality problems and why so you can leave them out
- **Atlas tells you when a new version is out, in shorter notices**: a banner offers to reload so an open tab doesn't keep an old version ("This page was updated. Reload?", "Data saver helps on slow connections. Enable?")
- **Notices sit where you look**: the Data saver offer opens in the panel under the search bar, and the notices sit just above the map's bottom pills on desktop
- **Outdated-schedule notices say since when Atlas has checked**: not "since Jun 22, 2026" for schedules that ended later, such as Mountain Metro's on Oct 24, 2026
- **When Atlas breaks in a visitor's browser, we now hear about it**: errors go to Sentry without personal data or the address's query string
- **Visits are counted with Umami**: the public site counts visits with Umami alongside Google Analytics (cookie-free, so it runs for every visitor; Google Analytics still waits for consent, as the privacy page says)
- **Credits match what data licences require**: LA Metro and Metra credit on the map and in Atlas Studio, and about 200 more agencies are credited in About → Sources (French, ODbL, Creative Commons and city open-data feeds)
- **Bay Area and CATA credits are as their terms ask**: Bay Area agencies credit 511.org ("Data provided by 511.org", linked), and CATA's required sentence is in bold with "click here" linked to cata.org
- **The map's credit line names licence-credited agencies while on screen**: About's list opens to each licence and its wording
- **The Sources panel's search bar stays at the top while the list scrolls**: as in the Agencies panel, and Transitland is no longer listed as a schedule source
- **About → Sources has the agency list's search box**: and a "Licences and attributions." heading on its list
- **Corrected-data notices keep a working "Technical details" link**: where Atlas corrected an agency's schedule, Learn more links the public issue describing the fix, and the link stays after the weekly feed refresh (it was removed for five agencies)
- **Technical details no longer opens a page visitors can't see**: the issue is now in a private tracker
- **The Docs page explains how a route with branches is rated**: a slower steady branch can set a route's frequency (King County Metro 7 midday reads 30, not its shared stretch's 10), and Atlas Studio's method answers say the same
- **The Docs page explains how the service day, Overnight, stops, route card rows and the hour chart are read**
- **The Docs page covers more of how Atlas reads schedules**: schedule end dates, placeholder end dates, the update holds for seasonal repeats, renamed lines, feeds far from their agency, and destination rows with their own wait and the shared stretch; a special-date train rule that no longer exists is gone
- **The Docs glossary is one A to Z list with Live's terms included**: and a route list's range runs lowest to highest on the card
- **The "On this page" list stays put and still**: it stays while scrolling wide pages such as MCP, and it no longer slides sideways
- **The page name and short lists behave**: the page name moves above the list however slowly you scroll, and a short list no longer scrolls inside its box or fades at the top
- **Pages with no sections show no empty menu**: an empty menu no longer shows
- **The planners, researchers and AI pages use plainer words**: "how often it comes" and "first and last trips" instead of headway, span and GTFS
- **Site wording drops most colons**
- **Compare says "A every 3 min"**
- **Counts and figures read the same way everywhere**: counts have their thousands comma ("1,234 routes") and figures read number first ("2 min lost", "1,790 buses at midday", "See all 12 hidden routes")
- **"Near you" lists routes you can catch a short walk away right now**: within 200 m, running at the time picked, at most 5, as a stop card's Nearby routes do, and its empty message names the distance it checks ("No routes within 200 m")
- **Report a problem opens the right step**: "This route" works on agency and on-demand cards, and its first step uses plainer names ("This route", "Finding routes")
- **A report from a route card's destination name picks the name reason**: only clicking the figure picks "The frequency is wrong"
- **A report from the Night list is titled "Overnight · every 30 min or better"**
- **The internal MCP page can make and stop tester links**: a name and "Make link" gives a tester their link (shown once, with a copy button), with a "Stop link" button in a tester's own view
- **The internal MCP page's "New link" opens its form from a button under the Testers table**
- **The internal MCP page's usage chart shows questions and calls as two lines**: over 7, 14 or 28 days, opening on the last week
- **The internal Analytics page says and shows more**: it says why its figures didn't load ("Google Analytics timed out") and charts visitors per day, the change from the period before and where visitors came from
- **The internal Status page shows how many days of recordings each Live agency has**: toward being listed on Studio Live
- **The internal Diagnostics pages' text and tables match the MCP page**
- **History, Compare, Live and Studio's Fleet open on Now too**: every Time picker leads with Now and follows the clock, a shared link keeps Now or the time of day picked, and the phone Time picker shows each period's hours ("Late 11 PM–2 AM")
- **The data credit and Studio answers name the agency, not its city**: "Valley Metro", not "Phoenix" (8 credit pills and 82 agencies in trip answers used the city); NYC's borough bus feeds still read apart ("MTA NYCT Bus · Brooklyn")
- **The Terms of Service and Privacy Policy fill their gaps**: the Terms say that using Atlas means agreeing to them, that paid agreements with agencies come first, who covers losses from misuse, and that Ontario law and Toronto courts apply; the Privacy Policy names who is responsible for personal information and where to complain
- **Atlas's contact address is ryan@transitatlas.fyi**: each page shows the contact email once, and every contact link, the policies and the security policy point to the Atlas address instead of a personal one
- **What's New marks improvements and shows highlights**: lines that improve a feature already out carry an Updated tag (new launches keep New), and the panel lists the three or four most important changes while the What's New page keeps the full list
- **The footer is tidier**: it puts Map under Explore, Studio and Live under Product, and About and Agencies under Atlas with What's New beside Terms and Privacy, and its bottom row lines up with the link columns
- **The panel footer fits on one line**: "Docs · Terms · Privacy · © 2026 Civic Minds"; two lines now only on a phone
- **More clears the round search button on a narrow phone**: the top bar no longer looks like a doubled circle
- **The top bar separates apps from modes and stays tidy**: a line separates the apps from the modes, and the other mode tabs shrink to icons while Live, History or Compare is open
- **The Atlas Live, Atlas Studio and MCP pages say what each lets you do, and Atlas Studio MCP has its own product page**: one line under each title because readers didn't know what "MCP" meant, and the AI tool's page moves beside Live and Studio under Products with its old address still opening it
- **Every Atlas link lists its settings in the same order**: place, then route, then day and time, then filters, so two links for the same view read alike; older links still open as before
- **The About page shows what Atlas does before its research stories**: the stories now sit below the three feature cards
- **About > Measurements is one row per measure, and Live shows no "figures updated" date**: "Bunching ›" opens its definition; the date was when summary figures were built, not when buses were seen, so it read as stale live data
- **The "Official data" Learn more page no longer sends riders to the agency's website**: Atlas shows how often service runs, not where to plan a trip
- **Option pills and the export size show only what's picked**: in a row of option pills only the picked one is filled, and Export map image shows only the size you picked as selected (hover and selected were nearly the same grey)
- **Screen readers say the map's logo, Live and History tabs and in-view counts as they appear on screen**: their spoken names left out the words shown, so saying what you see ("Live 9") couldn't reach them
- **The phone Filters button shows no count until you change a filter**: it showed "1" with every filter at its default, which read as if a filter were on
- **The preview site's header and footer read "Atlas", with no Beta word**: preview runs the Beta build, so it showed the Beta label meant for the beta site

## [3.5.0] - 2026-11-21

### Map and route behavior

- **The analytics, Data saver and update notices sit in one place**: each is centred, under the header on phones and just above the map’s bottom row on desktop; the analytics notice was at the end of the bottom-left pills
- **The “Data up to” date is always plain grey**: it turned red when the data was a few days old, which read like an error; the date itself says how old it is
- **The Filters count badge and the report-a-problem button no longer use solid dark fills**: they use the pale selected tint like the rest of the app, and the badge was hard to read in dark mode
- **The map's In view counts no longer read [0 routes and 0 agencies](https://github.com/Civic-Minds/Atlas/issues/1611) while a busy area is still loading (beta)**: they showed zeros before the map had counted anything, as over Brooklyn
- **Four places that showed nothing, or the wrong reason, now say why**: a History link to an agency History doesn't have (it said "History couldn't load"), Overnight and Frequent Service maps with no routes, a route search that only covers the map area, and Live stop arrivals that can't load (local only)
- **The About panel's agency count and countries match the published data**: it counted every agency the build loaded, so it disagreed with the rest of the site
- **The Live and History tabs always show, dimmed over a city that has no data for them**: they used to vanish and reappear as the map moved; tapping a dimmed one lists the cities that have it, each a tap away
- **Opening and closing Compare and History is smooth**: the second map slides in and out and History fades, instead of the screen jumping between views
- **The agency list and Live use plain words instead of internal terms**: "GTFS schedule feeds", "Linked", "Near a limit" and similar labels read as jargon to planners
- **Compare opens without a pause**: the page no longer stalls after clicking Compare or changing a Compare map's time
- **A selected line's ends stay clear of the [route card](https://github.com/Civic-Minds/Atlas/issues/1516) on wide screens**: CTA Green's Harlem end sat under the card
- **A [selected route](https://github.com/Civic-Minds/Atlas/issues/1504) is drawn only when it passes the map's filters (beta)**: section colours drew GO Barrie and Stouffville at midday when the public map hid them
- **Compare has its own address**: a Compare link now opens at /apps/compare, like History, and older Compare links still open it
- **Compare's loading and "couldn't load" pills sit at the bottom right, beside the map controls**: they report both maps, so they no longer sit against the divider under map A
- **The Night list says "Zoomed out" instead of "No routes here run…" when the map is zoomed out**: routes aren't loaded that far out, so the old note wrongly said there was no overnight service
- **"Couldn't be found" and "couldn't load" notes close like every map card**: "← Map" above the note replaces a "Close →" link that looked out of place
- **Links to a [route, stop or on-demand service](https://github.com/Civic-Minds/Atlas/issues/1191) Atlas doesn't have say so and drop the bad part**: a garbled value or unknown agency used to open the plain map with no message and stay in the address bar
- **The full-day schedule chart's scale reads as an axis**: "Trips per hour" is in the light axis-label style instead of looking like a second title, and the scale starts at 0
- **A route card's "[runs only from](https://github.com/Civic-Minds/Atlas/issues/1343)" line no longer names the whole period**: on long routes it counted the hours buses reach the end of the line, so Bustang South read "only from 7–11 PM" in the evening while its last bus passes mid-route before 9 PM
- **Station platforms read as their station**: Sound Transit's Link stations list two platforms and trains alternate between them, so each platform read every 20 and graded 60 on a line every 10 (Federal Way Downtown, Downtown Redmond); the platforms and the 2 Line toward Redmond now read the station's every 10
- **The [Overnight view](https://github.com/Civic-Minds/Atlas/issues/1322) shows only routes that run through the night**: the first trips of the morning counted as overnight service (Denver's A Line from 3 AM); it now uses the Night Service test, where a route runs through the night when its buses come at least every 60 minutes, and night-only routes whose first bus reaches mid-route after 3 AM (TTC 339, 353, 395) now count; routes without full stop data are judged by the same test, and a night route that ends around 4 AM counts when daytime buses start nearby within 90 minutes of its last trip (TransLink N24)
- **The Night Service page adds an every-90-minutes level, with 30, 60 and 90 in three shades**: hourly-or-so owl routes (NICE n4, LA Metro Owl lines every 61-90 minutes) were left off; the main map's Overnight view stays at 30 and 60
- **Routes with a gap after the [previous evening's](https://github.com/Civic-Minds/Atlas/issues/1334) last bus no longer count as night service, on any day**: a night written partly past midnight on the evening's timetable skipped the check after Sunday evening (MiWay 3 westbound, 7 northbound), and a gap between that evening's last bus and the morning's own first bus was never checked (OC Transpo 45 on Sunday mornings, 61 on Mondays)
- **An [empty hour](https://github.com/Civic-Minds/Atlas/issues/1214) in the route card chart shows no bar**: Madison 80 via Eagle Heights read every 12 at 4 PM from its 5 PM arrivals, and other rows borrowed another destination's trips for hours they don't run
- **Route lists and agency pages say when a route starts or stops instead of a long wait**: [NYC B and W](https://github.com/Civic-Minds/Atlas/issues/1292) AM peak read "every 72" and "every 88" where the card already said "every 9 min from 7:12 AM", and the J read every 75 at a station it skips at rush hour
- **[Miami Metrorail](https://github.com/Civic-Minds/Atlas/issues/1287) shows its Green and Orange lines**: the feed lists all of Metrorail as one route, "2600"
- **[BART lines](https://github.com/Civic-Minds/Atlas/issues/1285) are one route each, not one per direction**: the feed lists Yellow-N and Yellow-S separately, so BART read as 12 routes for its 6 lines
- **Route card rows show the frequency the filter reads**: [AC Transit 281](https://github.com/Civic-Minds/Atlas/issues/1239) read every 60 where the filter reads 66 at the same stop, and waits over an hour now print their exact minutes instead of rounding to the half hour; a long gap is named only when it is at least 1.5 times the usual wait, and a [branch that stops partway](https://github.com/Civic-Minds/Atlas/issues/1276) says when, on the rows that run there (TTC 110 via 30th Street: every 30 until 5:55 PM), with no second line saying only part of the route qualifies
- **The info panel no longer gives a last-checked or last-refreshed date**: it says how many times Atlas has checked since a schedule ended, and when it checks next
- **Route card notices say each fact once, in one place**: lines that repeated a row are gone (a notice a row’s hours or gap already give, a second "runs only from" line), a route whose rows all meet the filter says when it runs instead of that it misses the filter, ["no scheduled trips"](https://github.com/Civic-Minds/Atlas/issues/1225) shows once, ["No frequency is shown"](https://github.com/Civic-Minds/Atlas/issues/1226) no longer sits beside a frequency, ["doesn't meet the filter"](https://github.com/Civic-Minds/Atlas/issues/1227) no longer shows where the rows already say why, and uneven gaps read "Gaps between trips can be up to N min"
- **Rows put the frequency first**: route and stop cards read "every 12 min until 9:40 PM", the wait riders scan for, then its limit
- **Routes that run for only part of a period say when, never "no scheduled trips"**: [TTC 110](https://github.com/Civic-Minds/Atlas/issues/1277) Sunday mornings had no rows though buses run from 7:52 AM, the [stop card](https://github.com/Civic-Minds/Atlas/issues/1278) left it off, [TTC 100](https://github.com/Civic-Minds/Atlas/issues/1236) read "no scheduled trips from 2–6 AM" with buses from 5:22 AM, and [TTC 31](https://github.com/Civic-Minds/Atlas/issues/1186) named hours outside the period
- **A period with a few trips reads "Irregular", never "no regular service"**: the old words read as if nothing ran; cards say "Runs irregularly in this period", [agency pages](https://github.com/Civic-Minds/Atlas/issues/1249) say "Irregular" where they were blank (CTA 1), and the class hidden by default is "Occasional", since "one-off" read as once a day
- **The Overnight frequency agrees with Night Service**: [TTC 301](https://github.com/Civic-Minds/Atlas/issues/1267) was Night Service every 30 but Overnight every 71
- **The Night map's route count matches its list**: it counted every [night route](https://github.com/Civic-Minds/Atlas/issues/1233) loaded, so downtown Toronto read 39 beside a list of 13
- **Stop dots at middle zoom sit where their stops are**: [each dot](https://github.com/Civic-Minds/Atlas/issues/1147) groups only nearby stops instead of chaining along a street
- **Agencies are named by their own short name, never a city**: lists, rows and back links say "Capital Metro", not "Austin", and [Gary's](https://github.com/Civic-Minds/Atlas/issues/1134) card no longer reads "Gary, IN"
- **Route, stop and destination names read cleanly**: [KCATA 12](https://github.com/Civic-Minds/Atlas/issues/1139) reads "12th Street", not "Street", [DART 5](https://github.com/Civic-Minds/Atlas/issues/1098) no longer repeats its number, no route shows a [raw route ID](https://github.com/Civic-Minds/Atlas/issues/1099), [lines](https://github.com/Civic-Minds/Atlas/issues/1100) are named once ("Green Line"), [Orillia West Ridge](https://github.com/Civic-Minds/Atlas/issues/1122) isn't named twice, and all-capitals names read normally (stops and destinations too, with mixed case left as the feed wrote it) with codes like LBJ, DFW and YMCA kept, and NYC subway B reads “Brighton Beach”, not “Beach”
- **Modes are right everywhere**: WVU’s PRT is [one people mover](https://github.com/Civic-Minds/Atlas/issues/1119) (its 20 station-pair “routes” are one line), booked taxibus lines show as on-demand and walk-on lines as buses, Valley Metro Streetcar is a streetcar on both the map and the route card, [light rail and metro](https://github.com/Civic-Minds/Atlas/issues/827) lines (DART, TriMet MAX, Muni Metro) no longer show as Streetcar or Rail, modes are ordered the same everywhere, and [Buffalo Metro Rail](https://github.com/Civic-Minds/Atlas/issues/811) counts as light rail
- **Route counts are right**: the routes-in-view count includes [every route drawn](https://github.com/Civic-Minds/Atlas/issues/1090) (it could say 0 with YRT Viva Purple on screen), one line under several [route IDs](https://github.com/Civic-Minds/Atlas/issues/399) counts once (a route coloured section by section no longer counts twice or shows its route ID), GO and Brampton routes keep their numbers, and [counts](https://github.com/Civic-Minds/Atlas/issues/1009) say "1 agency" and "1 route"
- **Every card has a back link that says where it goes**: "← Map", "← TTC" or "← Route 504"; [back links](https://github.com/Civic-Minds/Atlas/issues/1102) name the agency, not its city, and a stop card goes back to whatever opened it
- **[Shared links](https://github.com/Civic-Minds/Atlas/issues/882) open exactly what was shared, without replacing your settings**: the [address](https://github.com/Civic-Minds/Atlas/issues/909) keeps the day, [copied links](https://github.com/Civic-Minds/Atlas/issues/1141) keep the time of day and route choices, a [mangled link](https://github.com/Civic-Minds/Atlas/issues/846) opens the default view, links open agency cards, the route chooser and on-demand services (an on-demand link moves the map to that service, and a stop card keeps its back link after a reload), and the link's settings apply to [that visit only](https://github.com/Civic-Minds/Atlas/issues/891)
- **Route lists look the same everywhere**: the number in bold, then the name ("504 King"), agency names without a repeated place, and Near You opens in the left card slot at full card width with one frequency column, and routes opened from it go back with “← Near You”
- **Atlas looks flatter and lines up**: nothing has a shadow, selected states are light (Compare’s A and B badges too) and selected menu options are one solid shade, phones pinch to zoom instead of showing zoom buttons, the loading pill sits right above the locate button, cards sit between the search bar and the bottom pills, About, Settings and Privacy share one header, "Learn more →" follows the notice's last word, menus stay on one line, long names wrap instead of being cut off, and lists show a [thin scrollbar](https://github.com/Civic-Minds/Atlas/issues/1015) only on hover
- **Two clear [route filters](https://github.com/Civic-Minds/Atlas/issues/720), occasional and part-time, both on the public map**: occasional hides school runs and once-a-day trips, now drawn, like [TARC 99](https://github.com/Civic-Minds/Atlas/issues/862); part-time hides rush-hour, evening or some-days routes
- **[Frequency limits](https://github.com/Civic-Minds/Atlas/issues/1011) read the same everywhere, with [short labels](https://github.com/Civic-Minds/Atlas/issues/1041)**: "≤10 min" … "All" in every picker, caption and map export
- **[Route lines](https://github.com/Civic-Minds/Atlas/issues/690) are coloured section by section (beta)**: each stretch is graded on every trip through it, so where [TTC 96's](https://github.com/Civic-Minds/Atlas/issues/810) branches run together the line reads every 10
- **Clicking the [Atlas logo](https://github.com/Civic-Minds/Atlas/issues/885) takes you home**: it closes cards and search, a [side panel](https://github.com/Civic-Minds/Atlas/issues/883) no longer drags the page, and the "[couldn't load](https://github.com/Civic-Minds/Atlas/issues/1028)" panel closes with a text link
- **The [top bar](https://github.com/Civic-Minds/Atlas/issues/1007) fits on one line from tablet to desktop**: tabs shrink to icons and slide back [smoothly](https://github.com/Civic-Minds/Atlas/issues/1069), the [search bar](https://github.com/Civic-Minds/Atlas/issues/1020) is no longer squeezed, a [collapsed tab](https://github.com/Civic-Minds/Atlas/issues/1018) names itself on hover, and phones get a Filters button
- **Route and stop cards open as a [bottom sheet](https://github.com/Civic-Minds/Atlas/issues/647) on phones**: a selected route is framed above it, not [zoomed out](https://github.com/Civic-Minds/Atlas/issues/973), and long routes clear the [screen edges](https://github.com/Civic-Minds/Atlas/issues/1023)
- **Map buttons and the [analytics notice](https://github.com/Civic-Minds/Atlas/issues/869) fit on every screen**: the [locate buttons](https://github.com/Civic-Minds/Atlas/issues/1022) line up with the top bar
- **Stop cards no longer give a start or end time for a destination with no trips of its own**: [TTC 100 to Pape](https://github.com/Civic-Minds/Atlas/issues/1228) read "from 5:34 AM" overnight where its route card shows no regular service
- **Top bar buttons have a light outline so they stand out on the map**: Mode, Agencies and the search bar blended into the light map; high contrast mode uses a stronger outline
- **Compare mode is on the public map, and its maps can be [unlinked](https://github.com/Civic-Minds/Atlas/issues/1067)**: so each map can look at a different city; [search results](https://github.com/Civic-Minds/Atlas/issues/1066) open under the search bar, a [label pill](https://github.com/Civic-Minds/Atlas/issues/1070) no longer pans the map, and captions show only their own settings and no [route count](https://github.com/Civic-Minds/Atlas/issues/1075) while loading, and on beta each map has its own Frequency, Day and Time controls, so two frequency limits can be compared as well as two times, and shared links keep both sides (CIV-75, CIV-530, CIV-19)
- **A route whose branches take turns at the same frequency reads its real frequency**: each branch's half-day gap read as every 175 min, though a bus comes every 30 (HSR 16 Ancaster) ([#1072](https://github.com/Civic-Minds/Atlas/issues/1072))
- **Overnight [section colours](https://github.com/Civic-Minds/Atlas/issues/1094) follow the line's own Overnight value (beta)**: each stop is judged by the same night service rule, so a stop no longer turns grey on a line that runs all night
- **Search finds metro areas, and [search results](https://github.com/Civic-Minds/Atlas/issues/847) return after Enter**: "Montreal" zooms to the area, suggestions scroll inside their list, every [search field](https://github.com/Civic-Minds/Atlas/issues/1013) looks like the top bar, and the phone bar shows its "Search" [hint](https://github.com/Civic-Minds/Atlas/issues/824)
- **Clicks open the right card**: a Trans-Cab [transfer point](https://github.com/Civic-Minds/Atlas/issues/1071) opens its stop and an [agency name](https://github.com/Civic-Minds/Atlas/issues/1073) opens the agency, not the on-demand zone; an open [stop card](https://github.com/Civic-Minds/Atlas/issues/889) follows time changes and route lists follow colour-vision mode
- **On-demand zones load only when on-demand is shown, and are thin and light when zoomed out (beta)**: this saves about 1.5 MB per visitor, new zones pass checks before they appear, and the zones no longer outweigh the routes (CIV-50)
- **The other view tabs shrink to icons in every view and reopen with a [smooth slide](https://github.com/Civic-Minds/Atlas/issues/1069) (beta)**: the active tab stands out, the others name themselves on hover, and the phone menu names the active mode
- **Settings' "Routes shown" lists are easier to use**: one link wording with counts ("See all hidden routes"), the hidden-routes list matches the other route lists, and the limited-service count links to its routes
- **The degraded-feeds list in Settings is shorter and sorted by name (beta)**: each agency shows two short lines, such as "26 shapes adjusted · 2 routes with frequency mismatches" and when it was checked

### Route cards and frequency

- **Route names keep a one-letter code capitalised**: Hamilton’s [20 A-Line Express](https://github.com/Civic-Minds/Atlas/issues/1647) read “20 a-Line Express”, mistaking the code for the word “a”
- **Barrie’s on-demand card says its stops come from official data**: a notice at the foot of the card says the stops are from the agency’s official data and their accuracy can’t be confirmed, with a Learn more explainer
- **An on-demand service with hours set zone by zone no longer says "Hours unavailable" above its published hours**: the whole-service card read as if the hours were missing (Barrie, Guelph, Chatham-Kent, Spruce Grove)
- **A route card row no longer repeats its notice in an info icon**: the first-or-last-trip reason is said once, in the notice at the bottom of the card
- **A route that starts late or stops early in a time of day no longer passes the frequency filter for it**: the wait before its first bus and after its last now counts like any other wait, so a route every 8 minutes whose first bus comes at 6:53 doesn't read as frequent for the 6–9 AM rush
- **On beta, a route with a frequent shared middle passes the frequency filter at that middle (pending sign-off)**: TTC 110 reads every 15 at weekday midday, where its slower branches every 30 used to decide for the whole route; section colours still show each branch's own frequency
- **Two buses sent together no longer read as a 1-minute longest gap**: [LA Metro 217](https://github.com/Civic-Minds/Atlas/issues/1548)'s doubled school trip to Washington Fairfax Hub read a PM peak longest gap of 1, the spacing of the pair rather than any wait
- **On-demand services no longer link to the agency's booking site**: Atlas is for planners, not trip planning, and fixed routes have no such link
- **On-demand zones can start on a set date (beta)**: a service that changes its area on a known day, like Chandler Flex in January 2027, shows the new area from that day without anyone republishing the data
- **Route codes like [BLS-1](https://github.com/Civic-Minds/Atlas/issues/1529) keep their capitals**: CTA's Blue Line Shuttle read "Bls-1"
- **A route that runs twice in a time of day lists the times with "and"**: "only from 9–10 AM and 2–3 PM" read like a list of the whole day's hours with a comma
- **A route card's branch row names the pattern that actually runs then**: [TTC 110](https://github.com/Civic-Minds/Atlas/issues/1526)'s Long Branch row named a 30th Street pattern with no midday trips next to another pattern's every 30
- **Route cards say when Atlas fixed a route's data**: Brampton and New Orleans routes with removed “Not in Service” trips, and Brownsville's route with a removed placeholder stop, now show the corrected-data line, and Learn more says what was removed
- **Route card rows keep the route's own number when a short end runs slower (beta)**: the card matches the route list again, and the map's section colours show the slow end
- **"Learn more" explains a route that misses the filter while every row meets it**: a part of the route runs less often than the rest, and the new Route rating panel says how the shared stretch and each branch are checked
- **The frequency bar's last group reads "Irregular or no trips"**: "Irregular or none" read oddly
- **A route card row's dot is never better than its number (beta)**: GO Kitchener's "[every 120 min](https://github.com/Civic-Minds/Atlas/issues/1506)" row had the route's every-30 dot beside a grey line
- **A line with [no regular service](https://github.com/Civic-Minds/Atlas/issues/1503) in a period shows no regular sections (beta)**: GO Barrie at PM peak read every 60 between Union and Aurora while its card said it runs irregularly
- **A direction with no name reads "Direction 1" or "Direction 2" everywhere**: the schedule's direction buttons said "One way" / "Other way", Live said "Outbound" / "Inbound", and Live and problem reports called the first direction "Direction 0" where route cards say "Direction 1"
- **Route cards no longer show feed names in capitals**: NJ Transit 1's variants line and the chart key read "Ivy Hill Loop", as the rows do
- **A route card leaves out its "Shared stretch" row when a destination row already shows the same number, and route lists start their range where the card does**: once rows count every bus on their stretch, the shared row often repeated it
- **Route card rows count every bus on their stretch of road**: a row read only the buses signed to its destination, so a stretch several destinations share looked less frequent than it is
- **Route cards never cut a destination name**: a row like TTC 52's "to Pearson Airport via Di…" now wraps the name onto a second line, with its frequency staying on the first line at the right
- **A period that starts slowly says when steady service starts**: TTC Line 5's AM peak read every 20 from two early gaps, though trains come every few minutes from 7:27; its card now names that time and the longest wait after it
- **Route lists and agency pages say what the route card says**: [OC Transpo 6](https://github.com/Civic-Minds/Atlas/issues/1311) at midday read every 32, its one longest wait, where the card reads every 15 min with one 32 min gap; lists now use the card's words, and "Irregular" where the card shows no number
- **A branch that is its direction's only row on a route card shows its range**: NJ Transit 27 toward Irvington on Sunday midday read every 54 with no sign that the shared stretch runs every 15; it now reads every 15–54, coloured by the slower number, and route lists show the card's own range
- **Cards keep a readable width in a narrow window or at 200% zoom**: [TTC 504's card](https://github.com/Civic-Minds/Atlas/issues/1187) shrank to the search bar's squeezed width, so its rows and hour labels ran into each other
- **On-demand cards drop "Who can ride" and say trip rules one way**: Atlas maps only services open to the public, trip rules use three fixed sentences instead of repeating the pickup, booking or hours lines, and lines saying the agency doesn't state something are gone
- **Each on-demand service has its own link**: a link can open [Hamilton's Trans-Cab](https://github.com/Civic-Minds/Atlas/issues/1440) on its own card, where it had opened myRide, and a link to Grande Prairie's Late Night opens that service
- **On-demand hours can give Friday its own row**: [CyRide's Moonlight Express](https://github.com/Civic-Minds/Atlas/issues/1440) reads Fri–Sat 10:30 PM–2 AM, where its card said "Hours unavailable" and showed Saturday only
- **The map key and Mode menu say some on-demand zones aren't mapped yet**: so a place with no shaded zone isn't read as having no on-demand service
- **An on-demand service's card lists every zone with its hours**: services whose hours differ by zone, like RTD FlexRide, read "Hours unavailable" until a zone was picked; each zone row opens that zone
- **Metro-North's weekday buses to Southeast read one bus per slot**: each slot was listed twice (an express and a local that meet the same train), so the midday range read 28–92 for a bus every two hours
- **Route names no longer repeat the agency's name**: Metrolink's lines read "AV Line — Antelope Valley Line" instead of "AV Line — Metrolink Antelope Valley Line" ([#1373](https://github.com/Civic-Minds/Atlas/issues/1373))
- **A stop card lists only the routes that stop there**: the stop across the road added its own direction to almost every card; a station still lists all its platforms
- **A route that only uses the stop across the road is listed under Nearby routes**: once the card listed only its own stop's routes, such a route showed nowhere (TTC 86 at Kingston Rd and Pine Ridge Dr)
- **A stop card leaves out routes with no trips there in the chosen time**: they were listed with a "No trips" line; a stop where nothing runs says so instead
- **The expanded schedule chart counts trips per hour**: its side numbers were minutes that shrank going up and sat unevenly apart
- **Rows with uneven service read "Irregular", not their longest wait**: [exo MA](https://github.com/Civic-Minds/Atlas/issues/962) weekday midday read "every 301"; stop cards follow the route card, and steady service and waits of an hour or less keep their number
- **Uneven service reads as it runs, never as a made-up average**: "[every 10 min, with a 45 min gap](https://github.com/Civic-Minds/Atlas/issues/934)", a [long slow stretch](https://github.com/Civic-Minds/Atlas/issues/1142) reads "every 5–18" (TTC 320), one [long gap](https://github.com/Civic-Minds/Atlas/issues/955) reads "Runs irregularly in this period", overnight rows drop [made-up waits](https://github.com/Civic-Minds/Atlas/issues/897) like [every 196](https://github.com/Civic-Minds/Atlas/issues/961), and the [uneven-service note](https://github.com/Civic-Minds/Atlas/issues/1042) is a plain line under the rows
- **On-demand cards show service hours as rows**: one row per group of days, and "Hours unavailable" where the hours aren't known
- **[Night routes](https://github.com/Civic-Minds/Atlas/issues/896), branches and [stop cards](https://github.com/Civic-Minds/Atlas/issues/750) show the service that runs**: TTC 337 and 373 read every 30 all night, and SF Muni 8's Fisherman's Wharf [branch](https://github.com/Civic-Minds/Atlas/issues/954) keeps its every-8 row
- **The route card's [hour chart](https://github.com/Civic-Minds/Atlas/issues/1044) is taller and holds still**: it keeps [one scale](https://github.com/Civic-Minds/Atlas/issues/1063), colours [every hour](https://github.com/Civic-Minds/Atlas/issues/1055) with trips, shades the selected period, and its [hover](https://github.com/Civic-Minds/Atlas/issues/830) no longer covers labels
- **A route's [hourly chart](https://github.com/Civic-Minds/Atlas/issues/771) matches its rows**: the same stops, the slower direction each hour, and bars from zero
- **The full-day view shows both directions and trip time by hour (beta)**: with [period bands](https://github.com/Civic-Minds/Atlas/issues/1056) named once and an [expand icon](https://github.com/Civic-Minds/Atlas/issues/1000) sized to its label
- **[Trip time](https://github.com/Civic-Minds/Atlas/issues/852) by hour covers the whole day for TTC subway lines**: only one time band's trips were counted
- **A route is named the same way everywhere, including Live**: no [short name](https://github.com/Civic-Minds/Atlas/issues/777) shows a bold name or "Line 1", and pairs like Barrie 8A/8B aren't grouped
- **A route's tier is graded along its whole line**: a [drop-off-only stop](https://github.com/Civic-Minds/Atlas/issues/879) no longer grades it, and one late bus, one [held bus](https://github.com/Civic-Minds/Atlas/issues/851) or one gap no longer drops [Brampton 7](https://github.com/Civic-Minds/Atlas/issues/728), WMATA P72 or TTC 52

### History (beta)

- **History opens on the agency a link names**: a History link with an agency in it now opens on that agency instead of the agency list
- **History says "No midday buses" where a route ran no trip in that period (beta)**: it was a blank row, which also looks like a missing number; the same wording covers every time of day and every kind of vehicle
- **History on beta can switch between Weekday, Saturday and Sunday (beta)**: Boston shows weekend ranges, including past years; cities without weekend data hide the Day chip and stay on Weekday
- **[Boston's 2026](https://github.com/Civic-Minds/Atlas/issues/1609) in History draws its route lines and reads like every other year**: an older kind of schedule file outranked the 2026 one, so 2026 showed no lines and some odd values (route 19 every 167 min, not 28); Seattle, Philadelphia, Burlington and Volusia County's 2026 gain the same way
- **History reads Boston's older years at a typical week, as every newer year already does**: some of MBTA's older periods were read on a holiday-adjacent or odd week, so their frequencies could look off
- **History keeps a route on the map in years its service didn't change**: on older History data a route vanished in those years, which read as if it hadn't run; it now shows its last number, only between years Atlas has its schedules ([#1591](https://github.com/Civic-Minds/Atlas/issues/1591))
- **History's frequency change box shows when a route's frequency moves to another grade (beta)**: a 2-minute shift such as 30 to 28 min no longer counts, while 20 to 15 always does, by the same rule Studio uses
- **History reads an old feed from its real timetable (beta)**: a one- or two-trip shuttle in force months earlier had left CTA's 2021–23 periods out, and holiday dates listed months ahead had left King County Metro's 2013 period blank
- **History's Saturday and Sunday rows show the shared-stretch range, as weekday rows do**: an MBTA route whose shared stretch runs more often on a Saturday read only the slower branch's number
- **Picking a route in History [frames that route](https://github.com/Civic-Minds/Atlas/issues/1095)**: MARTA 3 left the map on the whole agency, and Caltrain's line could run off screen behind the card
- **History shows [trip time](https://github.com/Civic-Minds/Atlas/issues/1431) for BART again**: it went missing when each line's two directions were merged into one route
- **New History snapshots read the same week as the map**: holidays drop out because they lose the feed's own weekly vote, with no fixed holiday list, and run-date agencies (LA Metro, Sound Transit) no longer get a different History week; published years are unchanged
- **History draws each year on its [own lines](https://github.com/Civic-Minds/Atlas/issues/1028) with the map's filters**: pick "≤15 min" and a time and slide through the years
- **History opens on the [city](https://github.com/Civic-Minds/Atlas/issues/1012) you're looking at and behaves like the map**: [Escape](https://github.com/Civic-Minds/Atlas/issues/1031) closes the panel, and the [map](https://github.com/Civic-Minds/Atlas/issues/1016) stays put while the slider moves

### Agency and area pages

- **The Docs page has a Studio section where Studio is on, and explains train grading, rush-hour routes and the Night Service levels**: Studio's pages were not described, and the rush-hour and train sentences no longer matched how edge waits count
- **The Docs page matches the frequency rebuild**: it said a slow branch decides a route’s rating, and now says the shared stretch does, with branches read on their own, and that a late first trip or early last trip counts against a period; it also covers Compare’s unlinked maps and the other pages’ new behaviour
- **The Docs page explains state and province pages, release checks and part-period routes**: it described area pages only, said nothing about what holds an update back, and didn't say how a route that runs for part of a period reads; beta builds also explain section colours and how History treats unchanged years
- **The For Transit Planners page counts the agencies Atlas really covers**: it said about 700, a hand-typed number; the count and countries now follow the published data, with a link to the Docs on where the data comes from
- **[MTA New York](https://github.com/Civic-Minds/Atlas/issues/1610) is one agency everywhere, not one row per feed**: search, the In view list, the map’s agency count, the agency browser, the Night list, History (beta), Studio and Atlas Studio’s rankings and comparisons listed its subway, borough buses and railroads separately (History had seven entries for its subway and five bus feeds), and routes in two of its feeds counted twice; History now shows every borough’s routes on one map, with a route that moved between feeds kept as one row; Queens buses are labelled Queens, not Queens Village
- **Area and state pages name agencies that only run at rush hour**: "Rush hour only: VRE." on the Washington, DC and Virginia pages (ACE in California, San Francisco and San Jose), each linking to its agency page; they were left out because the pages count weekday midday service
- **State and province pages say when an agency only partly serves the place**: "1 route in West Virginia · 68 total" under its name, so a cross-border agency's small count isn't mistaken for its size
- **The agency card's top line is just the route count, with the Details link beside it**: "· N match filters" repeated the "routes outside your filters" note, and the link had a line of its own
- **The agency card's link to its agency page reads "Details"**, as on the stop card: it said "About", the same word as the About page link
- **An agency page's map link [opens the agency's card](https://github.com/Civic-Minds/Atlas/issues/1570)**: it showed only that agency's routes, with no card
- **A "For Researchers" page shows what Atlas offers researchers (local only for now)**: History, comparing cities and map images to cite, on one page that launches with History
- **Agencies is only in the footer now**: the page header keeps Research, Docs and Go to Atlas, so the menu bar is shorter
- **Links to the map on pages now read "Try Atlas"**: the For Transit Planners and not-found pages had said "Open the map" or "Open the Atlas map"
- **The site header stays at the top while scrolling on every page**: the About, For Transit Planners and not-found pages had let it scroll away, unlike Docs and the research pages
- **The footer has a Product column for For Planners (beta)**: the planners page no longer sits among Learn's reading links, and Studio will join it later
- **The header says Beta on the beta site and Internal on a local copy**: so a screenshot or tab shows at a glance which Atlas it came from; the public site is unchanged
- **The For Transit Planners page ends with a Request a demo card** that emails us, in place of the Get in Touch section, so planners have one clear next step
- **The beta Documentation page no longer ships a render error in its page source**: the Live terms load in the browser instead of breaking the prerender ([#1524](https://github.com/Civic-Minds/Atlas/issues/1524))
- **Every page has one name, and titles are in title case**: "Docs" and "What’s New" read the same on every link, heading and browser tab; page and section headings and tabs use title case; tabs share one "Page | Transit Atlas" format; link previews say "Transit Atlas"; and the map’s What’s New button shows a dot until the newest release is opened
- **A "For Transit Planners" page explains what Atlas shows planners and where its data comes from (local only for now)**: so planners and agency staff get one page to start from
- **Agency and area pages say "area" for a metro area**: an agency page reads "Calgary, Alberta" with both linked, an area page links its states or provinces, and "region" now means only a state or province
- **Area and region pages say "schedules" when they cover several agencies**: a one-agency region now reads "the agency’s published schedule"
- **The Docs page matches the app and the site it's on**: it uses the filters' own definitions and the expired-schedule notice's real words, says correctly that a route with 8 or more gaps always gets one near miss, and leaves out on public what only beta has
- **The Docs page quotes the app's real notices and labels**: two notices were quoted in old wording, and the Live report pages' "What these terms mean" link landed on a glossary without the Live terms on beta
- **The Atlas logo on About, Docs, Research and agency pages opens the About home page**: "Go to Atlas" beside it already opens [the map](https://github.com/Civic-Minds/Atlas/issues/1509), so the two no longer lead to the same place
- **The About page no longer describes an all-day value or threshold**: the map has no All day option, so the filter note now speaks only of periods
- **NJ Transit is [one agency](https://github.com/Civic-Minds/Atlas/issues/1303)**: bus and rail were listed as two, unlike SEPTA and LA Metro; old NJ Transit Bus and Rail pages and map links open the combined agency

### Research (beta)

- **The Frequent Service story's coverage figures count a branched route's frequent middle (beta)**: about 29% of Canadians and 14% of Americans now live near a bus every 15 minutes, up from 26% and 12%, because a slower branch no longer hides a frequent shared stretch such as Oshawa's Pulse 900 and 901
- **Free child fares counts are current again (beta)**: fare-free systems rechecked against official pages (partly free and unconfirmed ones no longer count, Athens and newer free systems added), NJ Transit counted once, newer agencies included, and the link preview's agency count matches the page
- **Shared Free child fares links show their own picture**: the page's age chart instead of the site's map
- **The Frequent Service story reads more plainly**: the method paragraph lists every kind of official source used, the Toronto line gives the TTC's Sunday start and says the map uses a broader test, the chart says most agencies pick 15 minutes and names each bar by its count, the opening maps change about once a second, the map steps say "part-time", and the step text no longer covers the map on narrow screens
- **Research pages open with their title**: the tiny "Atlas research" line above it is gone
- **The [Frequent Service story](https://github.com/Civic-Minds/Atlas/issues/1517) map keeps up with a fast scroll**: it jumps straight to the stage you land on instead of fading through each one
- **The Frequent Service story counts coverage with the frequent part of each route (beta)**: a counting mistake had left out routes such as Toronto's streetcars, and the old test asked for frequent service in every hour from 7 AM to 7 PM
- **The frequent service story map's steps say what the map now draws, with a route count under each**: the text still described rush-hour-only cuts after the map switched to weekday routes and the main map's limited-service rule
- **The frequent service story map's last step matches the main map**: routes the map shows at 15 minutes or better, like TTC 501 Queen, were dropped for a single longer gap
- **The frequent service story map keeps [all-day routes](https://github.com/Civic-Minds/Atlas/issues/1434) like TTC Line 1**: the rush-hour-only step removed the subway, which the main map treats as all-day service
- **The frequent service story map counts [weekday service](https://github.com/Civic-Minds/Atlas/issues/1433) only**: a route's Saturday or Sunday service could keep it on a map captioned weekday daytime

### Data pipeline

- **Three more Colorado agencies are on the map**: Steamboat Springs Transit, Gunnison Valley RTA and Prairie Express, once the next data release publishes
- **King County Metro no longer repeats [Seattle's streetcars](https://github.com/Civic-Minds/Atlas/issues/1607)**: its feed also carries the South Lake Union and First Hill streetcars, which were drawn a second time under King County Metro's name
- **Tillamook no longer repeats [Sunset Empire's](https://github.com/Civic-Minds/Atlas/issues/1604) routes**: its feed bundles three agencies, so Sunset Empire's 5 routes were drawn a second time under Tillamook's name
- **Broward County Transit shows its own bus network, not a Fort Lauderdale shuttle**: Atlas was reading the city's 5-route LauderGO shuttle feed under Broward's name; it now reads the county's 44 bus routes ([#1500](https://github.com/Civic-Minds/Atlas/issues/1500))
- **Two night buses no longer read as an overnight frequency**: [TTC 63](https://github.com/Civic-Minds/Atlas/issues/1565) to Liberty Village on Saturdays read every 15 overnight from its 2:04 and 2:19 arrivals, because the next morning's 6:00 trip was counted as part of the night
- **TTC 63B no longer shows midday service it doesn't run**: a route run as two legs is read where it really ends, not where the legs meet, so the peak-only branch to St Clair stopped borrowing 63A's midday "every 10" ([#1550](https://github.com/Civic-Minds/Atlas/issues/1550))
- **Routes run in two legs on some days are read whole**: Barrie 8A and 8B on Sundays run as two hourly legs that meet downtown, and only one leg was read, so their Sunday rows were missing ([#1546](https://github.com/Civic-Minds/Atlas/issues/1546))
- **A route's daytime or evening pattern is no longer hidden by another that runs at other hours**: OC Transpo 24 on Sundays showed only its late "Blair" trips, and 35 on weekdays lost its peak trips to Avalon ([#1549](https://github.com/Civic-Minds/Atlas/issues/1549))
- **Routes keep a day whose trips run a different pattern from the rest of the week**: Medicine Hat 30 on weekdays, DRT 407 to Raleigh on weekends, GRT 203 to Cambridge Centre on weekdays, Kingston 6 and Space Coast 29 on weekends had no row for that day, because the shapes were chosen from the whole week's trips and that day's own pattern lost ([#1543](https://github.com/Civic-Minds/Atlas/issues/1543))
- **Loop routes in feeds without directions get their frequency back**: Kingston 2 and 19, Cornwall 1 and 4 and Medicine Hat 30 on weekends had no figure on the map, because a loop the feed also runs in two halves was split into two fake directions ([#1542](https://github.com/Civic-Minds/Atlas/issues/1542), [#1539](https://github.com/Civic-Minds/Atlas/issues/1539))
- **Rebuilds keep the fares Atlas sets by hand**: a full rebuild published STM, exo and TransLink routes with no fare instead of their set fares ([#1535](https://github.com/Civic-Minds/Atlas/issues/1535))
- **Routes whose trips skip one stop near the end no longer overstate their times of day**: [Pace 530](https://github.com/Civic-Minds/Atlas/issues/771) to Galena/Constitution read every 30 at midday and the evening rush, while Constitution House, which most trips skip, gets a bus about every 75
- **The data pipeline stops instead of publishing old fares when it can't read the [fare list](https://github.com/Civic-Minds/Atlas/issues/1367)**: a blocked read had quietly fallen back to each agency's older fare
- **A branch with a few scattered trips no longer sets a whole route's frequency**: [SEPTA 67](https://github.com/Civic-Minds/Atlas/issues/1533) northbound read every 169 on weekday evenings, from three trips to Philadelphia Mills, while buses on the main part of the route run every 25
- **Routes with a [midday gap](https://github.com/Civic-Minds/Atlas/issues/1534) no longer read far slower than they run**: Fairfax 334 read every 180 for a bus every 30 at the evening rush, and LA Metro 108 to Mesmer / Major read every 40 where buses come at least every 21 at midday
- **Four commuter rail lines no longer look more frequent than they are**: Providence, Kitchener and Main/Bergen County at the evening rush, and Harlem on weekend middays had read the gap between trains on two branches as one shorter wait ([#1514](https://github.com/Civic-Minds/Atlas/issues/1514))
- **Trains that run in pairs read the real wait at every stop**: when one train of a pair fell just past a time-of-day edge, a stop read the lone in-between gap instead of the long wait between pairs ([#1515](https://github.com/Civic-Minds/Atlas/issues/1515))
- **Snowmass shows the "still being verified" notice on its new schedule**: route 3 now reads every 30 all week; the notice turns off by itself when the next schedule file arrives
- **A line written under two [identical shapes](https://github.com/Civic-Minds/Atlas/issues/1446) counts as one pattern**: Fresno 39 toward the airport read every 30 where a bus comes every 15, and TriMet 72, Pace 381, CT Transit 914 and TTC 52 read slower than they run
- **Branches count a wait the time window cuts, as the main route does**: Sherbrooke 1's branch read every 37 in the morning though riders could wait over two hours
- **A shared stretch no longer counts buses that [end there](https://github.com/Civic-Minds/Atlas/issues/1425) as departures**: Niagara 45 read every 8 at NOTL Campus, where buses leave about every 15
- **Three buses around a long gap no longer read as [steady service](https://github.com/Civic-Minds/Atlas/issues/1432)**: GO 33 read "every 99" in the PM peak where riders wait 158
- **The [Jacksonville ferry](https://github.com/Civic-Minds/Atlas/issues/1422) shows as a ferry**: JTA's data lists it as a bus
- **The weekly refresh picks up [corrected feeds](https://github.com/Civic-Minds/Atlas/issues/1423)**: an agency's fixed feed was skipped when its end date hadn't changed
- **Night Service judges each night on [the day it starts](https://github.com/Civic-Minds/Atlas/issues/1416)**: the gap after Sunday's last bus now counts against Sunday, not weekdays, and Friday night's against weekdays
- **[Rush-hour-only buses](https://github.com/Civic-Minds/Atlas/issues/1088) count at the stops they share with the rest of the route**: during the hours they run, so TTC 102's stretch to Warden reads every 15 in the PM peak, not 22
- **Shared stops with uneven service show their longest wait instead of nothing**: the [TTC 102](https://github.com/Civic-Minds/Atlas/issues/1088) stretch to Warden had no rush-hour value, and a blank hid that buses still come

### Live

- **Live's trip-time card, late-stops table and Explore cards no longer show a "1 in 10" figure (local only)**: it read as a riddle; the typical delay and share late already say how late a stop runs, as Studio does, and the trip-time card keeps scheduled and usual trip times
- **Live's notice for feeds that can't load says "Live vehicles", not "Live buses" (local only)**: Live also tracks streetcars
- **The connections bar's two sides read "Arriving" and "Leaving" (local only)**: they showed placeholder words
- **Live's 504 King report measures the streetcar, not the 504C replacement buses (local only)**: the buses ran more trips, so they were read as the main line and the streetcar as a branch; they are now left out and counted, as on the 506
- **Live's "Where bunching forms" table shows each stretch's share before and after, like "10% to 41%"**: "+31 pt" gave only the rise, not where it started
- **Live's map page has one top bar and one map key (local only)**: the measures sit with the other switchers, the key is a single pill with its definition, the route list no longer stretches to the bottom, and the page is desktop only, falling back to the map on phones like History and Compare
- **Live's "Where delays start" rows say where delay starts** ("starts at Broadview Ave (+0.5 min)"), and the bunching table's column reads "Increase": it measures a rise in bunching, not minutes
- **Live writes minutes the way the map does**: "every 8–10 min", "7.5 min", "2 min late", where it had half minutes, numbers with no unit and "+2 min late"
- **Live names agencies by their own short name in link previews and missing-route messages**: "MiWay", not "MIWAY"
- **Live says each thing one way on every page**: the late-stops intro, the "Where delays start" section, the faded-bar note and the left-out days had different wording on the agency and route pages
- **The Live agency page is titled with the agency's full name**: as its page on the map is ("Toronto Transit Commission", not "TTC")
- **Live's Routes table writes run time as the tile does**: "6% faster" instead of a bare "−6%", and added minutes always show one decimal, so a column doesn't mix "+3 min" with "+1.6 min"
- **Live shows the stop-strip colour key once per section**: it repeated under every direction
- **Live shortens a [stop name](https://github.com/Civic-Minds/Atlas/issues/1235) the same way everywhere**: SEPTA, MARTA and [MBTA stops](https://github.com/Civic-Minds/Atlas/issues/1237) no longer read as codes like "FS" or "BAY C"
- **Live is one mode that opens on the vehicles**: a route's card matches the regular card, including its [scheduled frequency](https://github.com/Civic-Minds/Atlas/issues/1234) (TTC 29), counts every vehicle, and loads lateness and arrivals
- **Live has a vehicle card and frames what you click**: a vehicle shows its direction, destination, speed and on-time status
- **Live's place list says what each agency offers**: "Vehicles" or "Vehicles + performance", and Toronto no longer lists [York Region](https://github.com/Civic-Minds/Atlas/issues/900) routes
- **Live zooms and closes without freezing**: zoom pauses are gone, and leaving Live hides it at once
- **Live has a whole-TTC page and a planner screen**: this week against last on five measures, and every analysed route coloured by measure and time of day
- **Live route pages open on a shareable summary, with a full analysis view**
- **Live's [lateness](https://github.com/Civic-Minds/Atlas/issues/866) is measured one way, on good days only**: "Late" is leaving the end of the line over 5½ min behind, and bad days are left out
- **Live reports cover the rolling 7 days and always agree**
- **Live charts, tiles and stop lists read clearly and the same everywhere**: one late-by-hour chart, run time in minutes, delay and bunching on the route strip, "Few measurements" where data is thin, and stop names in full
- **Live pages fit on one screen**: headers and switchers fit one line, the planner's notes show only where they apply, and phones draw the route strip too
- **Live report tables match the area and agency page tables**: numbers line up at the right edge, spacing is the same, and a route's row opens its report

### Studio (local)

- **Studio’s Live moves the map to the agency when a route has no Live data (local only)**: opening such a [Kingston route](https://github.com/Civic-Minds/Atlas/issues/1648) left the map on Toronto with nothing drawn
- **The Studio assistant answers from the same data as the map (local only)**: it reads the published release straight from the cloud instead of a copy on this Mac that a publish could leave behind, and says so when it has to fall back to an older copy
- **Studio’s top bar drops the Route chip (local only)**: the search box finds and opens routes on Live, Fleet and Schedules instead
- **Hamilton is in Studio’s Live (local only)**: its routes show their own numbers (1 King, not the feed’s 5828), alongside TTC and Kingston
- **Studio has the main map’s search box (local only)**: it finds the open page’s routes by number or name and opens the one you pick, with results in the map’s own list
- **Studio’s Fleet panel matches Studio’s other panels and says it covers the whole network (local only)**: it now opens like Live’s panel, says it counts every route at once, reads each row as “If every route ran every 15 min”, and shows one number for the schedule (“Scheduled now” with a second “Needed” line is now “As scheduled”), and an empty time of day says “No trains…” or “No streetcars…” by mode
- **Studio’s Fleet says trains, streetcars or buses by the route’s mode (local only)**: a train line said “Buses Needed”; it now says “Trains Needed”, and “Vehicles” where an agency runs more than one mode
- **Studio's Live Measure menu sits with the other filters (local only)**: it was a separate button beside the Live tab; it now sits next to Agency, Direction and Time of day
- **Studio's Live side panel is shorter (local only)**: the two lines explaining Bunching's figures and the grey colour moved to Studio's About panel, with a Learn more link under the week table
- **Studio's Live shows the data date in the map's loading-pill spot (local only)**: "Data up to Nov 16" sat inside the sidebar card; it now appears bottom of the map once loading finishes
- **Studio's Live top line says just "9 routes recorded" (local only)**: the days of data and dates beside it weren't needed
- **Studio's Coverage page shows how much History each agency has (local only)**: it said only "Yes"; agencies in public History now show "10+ years", and those with fewer archived years show their count
- **Studio's Fleet opens on the fleet, and Schedules is its own page (local only)**: Fleet led with a changes list and said nothing about buses; it now shows the buses the whole agency needs, and the changes table reads both dates in the same wording ("every 15 min" beside "every 10 min until 7:32 PM", not "15 min")
- **Studio says it's loading, in the map's own loading panel (local only)**: opening Studio or its Fleet page showed an empty map until the data arrived
- **Studio's menus look like the main map's (local only)**: its Time menus list each period's hours as the map's Time chip does, and its cut-off settings use the map's own settings rows
- **Studio's pages have their own addresses (local only)**: /studio/live/ttc/504 and /studio/fleet/kingston, so a link opens the page, agency and route it names; the old ?page= links still open the same place
- **Studio's Live and Fleet fade in and out like the main map's modes (local only)**: closing a page or leaving Studio cut it off in one frame; it now eases out the way it eased in
- **Switching between Studio's Live and Fleet keeps the map and the open route (local only)**: each page refitted the map on its own and dropped the route, so a switch jumped the view; Live on the 504 now opens Fleet on the 504 where the map already was
- **The Atlas Studio pilot server can say how many buses a route needs**: bus counts only worked on Atlas's own computer, so pilot testers couldn't ask ([#1634](https://github.com/Civic-Minds/Atlas/issues/1634))
- **Atlas Studio's schedule changes show each route's trips beside its frequency**: OC Transpo's route 6 read as cut to every 38 minutes, though it runs about as many trips as before ([#1633](https://github.com/Civic-Minds/Atlas/issues/1633))
- **Atlas Studio finds a route's bus count by its name (local only)**: asking for YRT's "Viva Blue" found nothing until the assistant guessed the file's own name for it ([#1632](https://github.com/Civic-Minds/Atlas/issues/1632))
- **Atlas Studio can answer "what's running right now" from the schedule**: it works out the time, day and part of the day in the agency's own city and says what it used, instead of the assistant guessing ([#1627](https://github.com/Civic-Minds/Atlas/issues/1627))
- **Atlas Studio can list the feeds that make up an agency like MTA New York**: asking which feeds it has got no answer from the agency list ([#1625](https://github.com/Civic-Minds/Atlas/issues/1625))
- **Atlas Studio warns when its schedule comparison for an agency is months old**: asked what changed at Hamilton, it gave a spring 2026 comparison as the latest and called route 51 removed, though it runs today ([#1624](https://github.com/Civic-Minds/Atlas/issues/1624))
- **Atlas Studio finds the route people mean when two share a name**: "Lakeshore West" on GO Transit found the 18 bus instead of the train line, and "King" on the TTC found the overnight 304 instead of the 504; the answer now also names the other route of that name ([#1623](https://github.com/Civic-Minds/Atlas/issues/1623))
- **Atlas Studio says when Live's recording of an agency is paused (local only)**: asking how a Montréal or Halifax route was running right now read as a quiet half hour, though nothing is being recorded there ([#1621](https://github.com/Civic-Minds/Atlas/issues/1621))
- **Atlas Studio flags Kingston's impossible old History figures as doubtful**: an express "every 3 min" in 2018 went unflagged, because the check compared it with History's newest schedule rather than today's ([#1619](https://github.com/Civic-Minds/Atlas/issues/1619))
- **Atlas Studio's buses-needed answers no longer call a sum of all a route's patterns its round trip (local only)**: assistants divided it by the frequency and wrongly said Atlas's bus counts were off ([#1618](https://github.com/Civic-Minds/Atlas/issues/1618))
- **Atlas Studio finds the routes at a corner even where no stop is named for both streets**: asking for routes near Yonge and Finch on YRT found nothing, because YRT names its stops "Finch GO Bus Terminal" and "Yonge St"; it now takes the closest stops on each street ([#1614](https://github.com/Civic-Minds/Atlas/issues/1614))
- **Atlas Studio finds Hamilton's route 1 in its buses-needed figures (local only)**: Studio's file names it "01", so asking for "1" found nothing ([#1617](https://github.com/Civic-Minds/Atlas/issues/1617))
- **Atlas Studio finds the buses-needed figures Studio has built for Hamilton and Denver (local only)**: it looked for them in only one of the two places Studio keeps them, so it said it had no figures ([#1616](https://github.com/Civic-Minds/Atlas/issues/1616))
- **Atlas Studio no longer hands assistants a maintainer's build command when an agency has no buses-needed figures**: the answer carried a shell line with a path on Atlas's own computer, which a planner can't use ([#1613](https://github.com/Civic-Minds/Atlas/issues/1613))
- **Atlas Studio can say how Boston's recorded routes are running right now**: asking about an MBTA route returned an error, because Live's Boston recordings had no time zone set ([#1612](https://github.com/Civic-Minds/Atlas/issues/1612))
- **Atlas Studio says it has no current reading for a route Live doesn't record**: asking how TTC's 29 Dufferin was running right now listed every stop as unseen, which read as a real finding
- **Atlas Studio finds Metro Transit's [E Line](https://github.com/Civic-Minds/Atlas/issues/1589) when asked for "E Line"**: it returned the Blue Line, whose name also contains those letters
- **Atlas Studio can say where a route's vehicles are bunched and where riders have waited longest right now (local only)**: from Live's last half hour of vehicle readings, judged against each stop's scheduled gap, with the time of the reading
- **Atlas Studio defines bunched as a gap under 2 minutes**: it said "2 minutes or less", while the figure counts only gaps under 2 minutes, as Studio's own note says
- **Atlas Studio can give Live figures at a planner's own late, early, bunched and gapped cut-offs**: an agency with a 3-minute on-time standard gets its own figure, named beside the standard one; rankings stay on the standard cut-offs so routes still compare fairly
- **Atlas Studio's nearby-routes answers cover 500 m around a place, the same as the map's nearby routes**: they used 250 m, so a corner like Bathurst and Bloor left out routes a short walk away
- **Atlas Studio finds a route typed without its leading zero**: "1" finds Hamilton's route 01, by the same match the map's route search uses

### Platform and other

- **What’s New links to the features it announces**: Compare mode has a “Try it” link and Agency and area pages an “Explore” link
- **What’s New lists each feature once per site**: beta sees Compare mode under 3.3, when it arrived there, and the public site sees it under 3.4 as a launch, instead of “now on the public map”
- **Beta suggests Data saver on slow connections, in the analytics prompt’s spot**: the prompt now reads “Data saver loads better on slow connections.” with a “Turn on?” button
- **Moving between Atlas pages no longer reloads the page**: links to Research (from About, the header, the footer and its story cards), Docs, About, agencies, areas and the rest, and clicking a table row, switch pages inside the app, so each opens as smoothly as the other views
- **The report-a-problem form fills the screen width on phones**: it had shrunk to a narrow strip, so its button label wrapped and was cut off
- **Charts that had drifted now match the shared chart look**: Live's run-time chart gets the same text size and faint gridlines as the charts beside it, and its usual-time dots get the outline they were meant to have; axis numbers on the Free child fares ages chart are grey like every other chart's
- **Maintainer-only diagnostics pages no longer ship with the public site**: they were built into every release as unused files, though no address ever opened them
- **A shared map link with a location previews that exact spot on X, LinkedIn and Facebook**: the preview picture shows Atlas's frequency lines around the shared spot (it used to show the nearest of about 60 city pictures, so a spot 30 km out showed downtown); links with no location keep today's picture
- **A search box's clear × stays inside the box**: in the Agencies filter, typing a long name pushed the × past the panel's edge ([#1563](https://github.com/Civic-Minds/Atlas/issues/1563))
- **Counts read cleanly everywhere**: large counts get commas ("1,234 routes", and Ontario’s “1287 bus” in agency and area intros now reads “1,287 bus”), a range whose ends match reads as one value instead of "every 60–60 min", and the map's loading notice says "Loading 1 of 1 agency"
- **Your location stays private after "locate me"**: the map address keeps only as much position as the zoom needs (about 1 km to 11 m instead of 1 m), and page analytics, the feedback email and issue reports leave the map position out entirely ([#1519](https://github.com/Civic-Minds/Atlas/issues/1519))
- **No more Google Fonts**: Atlas serves its Inter font itself, so loading a page no longer sends your address to Google ([#1520](https://github.com/Civic-Minds/Atlas/issues/1520))
- **Numbers use the font's normal digits everywhere**: charts and tables no longer switch to fixed-width digits
- **No "all day" left anywhere**: notices, map exports and Live say "across the day" when no time of day is chosen, since the map has no All day option
- **Every search box has a clear X**: the filter's agency search and the settings searches for hidden routes, part-time routes and feeds now clear in one tap, like the top bar
- **Every search box hint starts with "Find"**: "Find routes…", "Find agencies…", "Find vehicles…", as History's boxes already did, where the rest said "Search"
- **Empty cells show one kind of dash everywhere**: area tables, the free-fares map and Live tables used a shorter dash than the agency pages and frequency text
- **Agency names read naturally in sentences**: notices and agency pages say "The TTC’s schedule ended…" and "BC Ferries’ schedule", and renamed agencies use their current names (Green Mountain Transit, Santa Maria Regional Transit)
- **Every back link reads "Back to" and the place it goes**: "← Back to map", "← Back to TTC", and History's agency card "← Back to agencies" (it read "All agencies"), so the way back reads the same on every screen
- **Screen readers call the History button "History"**, matching its visible label (it read "Historical service")
- **One name for each thing**: "Report a problem", "Trip time" on Live (it was also "Run time"), "Day / Time / Mode" on the phone filters and "On-demand" on the agency card
- **Small wording fixes**: "Near you", "1 match" and "1 stop" instead of "1 matches" and "1 stops", "Find routes…" like the other search boxes, and the Extra wait empty message reads "at this time of day"
- **Apostrophes are curly everywhere on the site**: notices, errors and Live text used straight ones while the About and story pages used ’
- **Shared map links preview with a map of their own city**: a link to a spot in Chicago showed Toronto; area and agency pages show their city's map too
- **Links to Atlas preview with a frequency map of Toronto**: the old preview was the logo on a gray illustration

## [3.4.0] - 2026-11-09

- **A beta research view shows how well local buses connect with Bustang**: CDOT asked to see whether local service lines up with Bustang; the regular map shows Bustang and the local agencies at its stops, a Bustang route card lists its departures and, for each stop on a trip, the local routes within 15, 30 or 60 minutes of getting off or catching it, and a stop card counts how many Bustang trips each local route meets, with local stops within 200, 400 or 800 m, a local bus that ends its trip a stop or two later not counted, and ended schedules labelled outdated
- **On the About page, the Atlas logo stays on About**: it went to the map, so it couldn't bring you back to the top of the page
- **[Unknown addresses](https://github.com/Civic-Minds/Atlas/issues/1193) show the same not-found page as unknown agencies and areas**: /research/nope had no footer and a different link
- **"[View on map](https://github.com/Civic-Minds/Atlas/issues/1194)" stays on one line beside long agency names**: on WETA's page it was squeezed onto two lines
- **The site header fits on one line on phones**: small screens leave Docs to the footer, so Agencies, Research and Go to Atlas no longer wrap to a second line
### Map and route behavior

- **What's new shows when the app was released**: the header read "map data updated" with the map's date, which isn't what the list covers; it now reads "Released" with the release date, and the Changelog page gives each release its full date instead of the month; the Changelog page shows bullet leads in normal weight
- **Map notes say what happened and close like every card**: the Night list says "Zoomed out" instead of claiming no overnight service, "Couldn't be found" and "couldn't load" notes close with "← Map", and links to a [route, stop or on-demand service](https://github.com/Civic-Minds/Atlas/issues/1191) Atlas doesn't have say so and drop the bad part
- **The [Overnight view](https://github.com/Civic-Minds/Atlas/issues/1322) shows only routes that run through the night**: the first trips of the morning no longer count (Denver's A Line from 3 AM), night-only routes whose first bus reaches mid-route after 3 AM (TTC 339, 353, 395) and a night route that ends around 4 AM with daytime buses starting nearby (TransLink N24) now count, and a route with a gap after the [previous evening's](https://github.com/Civic-Minds/Atlas/issues/1334) last bus no longer counts on any day (MiWay 3 westbound, OC Transpo 45 on Sunday mornings)
- **Route lists and agency pages say when a route starts or stops instead of a long wait**: [NYC B and W](https://github.com/Civic-Minds/Atlas/issues/1292) AM peak read "every 72" and "every 88" where the card already said "every 9 min from 7:12 AM", and the J read every 75 at a station it skips at rush hour; the search list [wraps a long value](https://github.com/Civic-Minds/Atlas/issues/1292) instead of cutting off its time
- **[Lines that share one name](https://github.com/Civic-Minds/Atlas/issues/1289) show as separate routes**: MARC's Brunswick, Penn and Camden lines, the three NYC S shuttles, Metro St Louis's Missouri and Illinois routes and JTA's First Coast Flyer lines each read as one route before
- **[Miami Metrorail](https://github.com/Civic-Minds/Atlas/issues/1287) shows its Green and Orange lines**: the feed lists all of Metrorail as one route, "2600", and both lines [keep their heavy-rail mode](https://github.com/Civic-Minds/Atlas/issues/1312)
- **[BART lines](https://github.com/Civic-Minds/Atlas/issues/1285) are one route each, not one per direction**: the feed lists Yellow-N and Yellow-S separately, so BART read as 12 routes for its 6 lines; LADOT DASH's clockwise and counterclockwise loops are one route each too, and History (beta) keeps each BART line's past under the merged line
- **Route card rows show the frequency the filter reads**: [AC Transit 281](https://github.com/Civic-Minds/Atlas/issues/1239) read every 60 where the filter reads 66 at the same stop, waits over an hour print their exact minutes instead of rounding to the half hour, a long gap is named only when it is at least 1.5 times the usual wait, and a [branch that stops partway](https://github.com/Civic-Minds/Atlas/issues/1276) says when on the rows that run there (TTC 110 via 30th Street: every 30 min until 5:55 PM), with no second line saying only part of the route qualifies, and rows put the frequency first ("every 12 min until 9:40 PM")
- **Routes that run for only part of a period say when, never "no scheduled trips"**: [TTC 110](https://github.com/Civic-Minds/Atlas/issues/1277) Sunday mornings had no rows though buses run from 7:52 AM and now read "every 15 min from 8:07 AM", the [stop card](https://github.com/Civic-Minds/Atlas/issues/1278) left it off, [TTC 100](https://github.com/Civic-Minds/Atlas/issues/1236) read "no scheduled trips from 2–6 AM" with buses from 5:22 AM and now says it runs only from 5–6 AM, and [TTC 504](https://github.com/Civic-Minds/Atlas/issues/1186) overnight no longer reads "no scheduled trips from 2–6 AM" beside "runs only from 1–4 AM"
- **Stop cards give a start or end time only for a destination with trips of its own**: [OC Transpo 40](https://github.com/Civic-Minds/Atlas/issues/1228) read "until 12:11 AM, every 30" in Late where its route card's last trip is in the 6 PM hour
- **A period with a few trips or uneven service reads "Irregular"**: "no regular service" read as if nothing ran; cards say "Runs irregularly in this period", [agency pages](https://github.com/Civic-Minds/Atlas/issues/1249) say "Irregular" where the map list does instead of leaving the route blank (CTA 1), [exo MA](https://github.com/Civic-Minds/Atlas/issues/962) weekday midday no longer reads "every 301" while steady service and waits of an hour or less keep their number, and the class hidden by default is "Occasional" ("Hide occasional routes"), since "one-off" read as once a day
- **Route card notices say each fact once, in one place**: lines that repeated a row are gone, ["no scheduled trips"](https://github.com/Civic-Minds/Atlas/issues/1225) shows once, ["No frequency is shown"](https://github.com/Civic-Minds/Atlas/issues/1226) never sits beside a frequency, ["doesn't meet the filter"](https://github.com/Civic-Minds/Atlas/issues/1227) no longer shows where the rows already say why
- **The info panel for an ended schedule says how many times Atlas has checked since**: it no longer gives a last-checked or last-refreshed date
- **The route chooser's dots match the line colours**: [LA Metro E Line](https://github.com/Civic-Minds/Atlas/issues/1246) showed an every-30 dot beside a line drawn every 10 or better; dots now follow the day and time on screen
- **Agency pages and the map agree on when a [schedule ends](https://github.com/Civic-Minds/Atlas/issues/1229)**: an agency whose separate rail feed ends first (LA Metro, SEPTA) no longer reads as running months longer on its page
- **The Overnight frequency agrees with Night Service**: [TTC 301](https://github.com/Civic-Minds/Atlas/issues/1267) was Night Service every 30 but Overnight every 71, because the two were calculated over different hours
- **A route whose branches take turns at the same frequency reads its real frequency**: [HSR 16 Ancaster](https://github.com/Civic-Minds/Atlas/issues/1072) read each branch's half-day gap, every 175 min, though a bus comes every 30
- **Top bar buttons have a light outline**: Mode, Agencies and the search bar blended into the light map; high contrast mode uses a stronger outline
- **Stop dots at middle zoom sit where their stops are**: [each dot](https://github.com/Civic-Minds/Atlas/issues/1147) groups only stops within 250 m instead of chaining up to 8 km along a street
- **Agencies are named by their own short name, never a city**: lists, rows and back links say "Capital Metro", not "Austin", the agency card keeps the full name, and [Gary's](https://github.com/Civic-Minds/Atlas/issues/1134) card no longer reads "Gary, IN"
- **Route, stop and destination names read cleanly**: [KCATA 12](https://github.com/Civic-Minds/Atlas/issues/1139) reads "12th Street", not "Street", and NYC B "Brighton Beach", not "Beach", [DART 5](https://github.com/Civic-Minds/Atlas/issues/1098), Edmonton and TransLink no longer repeat their zero-padded number, no route shows a [raw route ID](https://github.com/Civic-Minds/Atlas/issues/1099) (FXBGO reads "Route 13"), [lines are named once](https://github.com/Civic-Minds/Atlas/issues/1100) ("Green Line", not "DART LIGHT RAIL - GREEN LINE"), [Orillia West Ridge](https://github.com/Civic-Minds/Atlas/issues/1122) isn't named twice, and all-capitals names read normally ("Moody Center") while mixed case stays as written and codes like LBJ, DFW and YMCA stay in capitals
- **[Route names](https://github.com/Civic-Minds/Atlas/issues/1373) no longer repeat the agency's name**: Metrolink's lines read "AV Line — Antelope Valley Line" instead of "AV Line — Metrolink Antelope Valley Line"
- **Modes are right everywhere**: WVU's PRT is [one people mover](https://github.com/Civic-Minds/Atlas/issues/1119), not 20 station-pair routes, exo's booked taxibus lines show as on-demand and its walk-on lines as buses, the map and route card agree that Valley Metro Streetcar is a streetcar, [light rail and metro](https://github.com/Civic-Minds/Atlas/issues/827) lines (DART, TriMet MAX, Muni Metro and more) no longer show as Streetcar or Rail, modes are ordered the same everywhere, and [Buffalo Metro Rail](https://github.com/Civic-Minds/Atlas/issues/811) counts under the light rail filter
- **Route counts are right**: the routes-in-view count includes [every route drawn](https://github.com/Civic-Minds/Atlas/issues/1090) (it could say 0 with YRT Viva Purple on screen), a route coloured section by section no longer counts twice or shows its route ID, one line under several [route IDs](https://github.com/Civic-Minds/Atlas/issues/399) counts once, GO and Brampton routes keep their numbers, and [counts](https://github.com/Civic-Minds/Atlas/issues/1009) say "1 agency" and "1 route"
- **Every card has a back link that says where it goes**: "← Map", "← TTC" or "← Route 504"; [back links](https://github.com/Civic-Minds/Atlas/issues/1102) name the agency, not its city ("← Valley Metro", not "← Phoenix"), a stop card goes back to whatever opened it, and the route chooser, Night list and Near You get the report flag
- **[Shared links](https://github.com/Civic-Minds/Atlas/issues/882) open exactly what was shared, without replacing your settings**: the [address](https://github.com/Civic-Minds/Atlas/issues/909) keeps the day, [copied links](https://github.com/Civic-Minds/Atlas/issues/1141) keep the time of day, the 60-minute limit and the irregular and part-time choices, History and full-day chart views survive, a [mangled link](https://github.com/Civic-Minds/Atlas/issues/846) opens the default view, the map no longer zooms out after loading, route or stop links load their agency first and show a brief loading note, or say they couldn't load, instead of staying blank, links open agency cards, the route chooser and on-demand services (moving the map to that service), a stop card keeps its back link after a reload, and the link's settings apply to [that visit only](https://github.com/Civic-Minds/Atlas/issues/891)
- **Route lists look the same everywhere**: the number in bold, then the name ("504 King"), no lines between routes, agency names read "TTC · Toronto" without repeating a place the name already says, the route chooser's header stays put while its routes scroll, and Near You opens in the left card slot at full card width, goes back with "← Near You", and keeps every row's frequency in one column
- **Atlas looks flatter and lines up**: nothing has a shadow, selected states are one light shade (Compare's A and B badges too), phones pinch to zoom instead of showing zoom buttons, the loading pill sits right above the locate button, on phones the [loading and count pills](https://github.com/Civic-Minds/Atlas/issues/972) no longer cover the bottom-left pills, cards sit between the search bar and the bottom pills, About, Settings and Privacy share one header, "Learn more →" follows the notice's last word, menus stay on one line, long names wrap instead of being cut off, and lists show a [thin scrollbar](https://github.com/Civic-Minds/Atlas/issues/1015) only on hover
- **Compare is on the public map, and its maps can be [unlinked](https://github.com/Civic-Minds/Atlas/issues/1067)**: each map can look at a different city, the [A and B pills](https://github.com/Civic-Minds/Atlas/issues/1010) stay in their own half at tablet widths, [search results](https://github.com/Civic-Minds/Atlas/issues/1066) open under the search bar, a [label pill](https://github.com/Civic-Minds/Atlas/issues/1070) no longer pans the map, captions show only their own settings and no [route count](https://github.com/Civic-Minds/Atlas/issues/1075) while loading, and each map has its own Frequency, Day and Time, so two frequency limits can be compared and shared links keep both sides
- **Compare shows which controls change both maps and which change one**: "Both maps" is a heading over Mode and Agencies, and each map's A or B badge, summary and Frequency, Day and Time sit together in one outline, wrapping to a second line inside it on narrower screens
- **Two clear [route filters](https://github.com/Civic-Minds/Atlas/issues/720), occasional and part-time, both on the public map**: occasional hides school runs and once-a-day trips, now drawn, like [TARC 99](https://github.com/Civic-Minds/Atlas/issues/862); part-time (on by default) hides rush-hour, evening or some-days routes like SF Muni 8BX
- **[Frequency limits](https://github.com/Civic-Minds/Atlas/issues/1011) read the same everywhere, with [short labels](https://github.com/Civic-Minds/Atlas/issues/1041)**: "≤10 min" … "All" in every picker, caption and map export, where the same limit had been worded eight ways
- **[Route lines](https://github.com/Civic-Minds/Atlas/issues/690) are coloured section by section in each time period (beta)**: each stretch is graded on every trip through it, so where [TTC 96's](https://github.com/Civic-Minds/Atlas/issues/810) branches run together the line reads every 10, and [Overnight](https://github.com/Civic-Minds/Atlas/issues/1094) sections follow the line's own Overnight value, so a stop no longer turns grey on a line that runs all night
- **The "In view" list has state and province pills (beta)**: matching the agency list; What's new labels the map data date apart from the app version and bolds only the version line
- **Search finds metro areas, and [results](https://github.com/Civic-Minds/Atlas/issues/847) return after Enter**: "Montreal" zooms to the area, suggestions scroll inside their list, every [search field](https://github.com/Civic-Minds/Atlas/issues/1013) looks like the top bar and shows a [focus ring](https://github.com/Civic-Minds/Atlas/issues/1196) when reached with Tab, and the phone bar shows its "Search" [hint](https://github.com/Civic-Minds/Atlas/issues/824)
- **Clicks open the right card**: a Trans-Cab [transfer point](https://github.com/Civic-Minds/Atlas/issues/1071) opens its stop and an [agency name](https://github.com/Civic-Minds/Atlas/issues/1073) opens the agency, not the on-demand zone (beta); an open [stop card](https://github.com/Civic-Minds/Atlas/issues/889) follows time changes, and route lists follow colour-vision mode
- **On-demand service is easier to read (beta)**: zones are thin and light when zoomed out and load only when on-demand is shown (about 1.5 MB less per visit), cards read like route cards with service hours as rows ("Hours unavailable" where they aren't known), an on-demand-only agency is named by its service ("GP Transit On-Demand"), and an "On-Demand" pill marks service with no zone drawn yet
- **Clicking the [Atlas logo](https://github.com/Civic-Minds/Atlas/issues/885) takes you home**: it closes cards and search and leaves History, Compare and Live, a [side panel](https://github.com/Civic-Minds/Atlas/issues/883) no longer drags the page when scrolled past its end
- **The [top bar](https://github.com/Civic-Minds/Atlas/issues/1007) fits on one line from tablet to desktop**: History and Compare shrink to icons on narrower screens, the [search bar](https://github.com/Civic-Minds/Atlas/issues/1020) is no longer squeezed, a [collapsed tab](https://github.com/Civic-Minds/Atlas/issues/1018) names itself on hover, phones get a Filters button apart from Settings, and on beta the other view tabs shrink to icons in every view and reopen with a [smooth slide](https://github.com/Civic-Minds/Atlas/issues/1069)
- **Route and stop cards open as a [bottom sheet](https://github.com/Civic-Minds/Atlas/issues/647) on phones, on the public map too**: a selected route is framed above it, not [zoomed out](https://github.com/Civic-Minds/Atlas/issues/973) to the Great Lakes, long routes clear the [screen edges](https://github.com/Civic-Minds/Atlas/issues/1023), and the agency card and In view panel are full width
- **Map buttons and the [analytics notice](https://github.com/Civic-Minds/Atlas/issues/869) fit on every screen**: phone buttons are a bit bigger, the [locate buttons](https://github.com/Civic-Minds/Atlas/issues/1022) line up with the top bar, the notice sits on one line under the header, and on desktop the [analytics prompt](https://github.com/Civic-Minds/Atlas/issues/999) joins the bottom pill row
- **Settings' "Routes shown" lists are easier to use**: links read "See all hidden routes" with counts, the hidden-routes list matches the other route lists, the limited-service count links to its routes, and the degraded-feeds list (beta) is shorter and sorted by name, with two short lines per agency, such as "26 shapes adjusted · 2 routes with frequency mismatches", and when it was checked

### Route cards and frequency

- **A stop card lists only the routes that stop there**: the stop across the road no longer adds its own direction (a station still lists all its platforms), a route that only uses that stop is listed under Nearby routes (TTC 86 at Kingston Rd and Pine Ridge Dr), and a route with no trips in the chosen time is left out, so a stop where nothing runs says so
- **The full-day schedule chart counts trips per hour (beta)**: its side numbers were minutes that shrank going up, and the scale now starts at 0 and reads as an axis
- **An [empty hour](https://github.com/Civic-Minds/Atlas/issues/1214) in the route card chart shows no bar**: Madison 80 read every 12 at 4 PM
- **A route card's "[runs only from](https://github.com/Civic-Minds/Atlas/issues/1343)" line no longer names the whole period**: Bustang South read "only from 7–11 PM" in the evening while its last bus passes mid-route before 9 PM
- **Station platforms read as their station**: Sound Transit's Link stations list two platforms and trains alternate between them, so each read every 20 and graded 60 on a line every 10 (Federal Way Downtown, Downtown Redmond); they now read the station's every 10
- **Route cards use one set of words for each situation**: "Shared stretch" names a route's shared part, "Irregular" replaces "limited" in a time period, a route that doesn't run reads "no trips", and branches that take turns on a shared stretch each say when they run (TTC 110)
- **Route lists show the route card's number**: the [slower direction](https://github.com/Civic-Minds/Atlas/issues/821) (GO 47 no longer reads every 3), a [range](https://github.com/Civic-Minds/Atlas/issues/1231) that starts where the card does, and no number for a route the [filter reads as irregular](https://github.com/Civic-Minds/Atlas/issues/1247)
- **A card shows one shared value per direction**: a destination under the Shared stretch row reads its own frequency, not a [second shared range](https://github.com/Civic-Minds/Atlas/issues/1232)
- **Branch rows show only the time a branch runs**: a [rush-hour branch](https://github.com/Civic-Minds/Atlas/issues/1115) no longer borrows the main line's midday frequency (TTC 84)
- **Longest gaps are measured where riders board**: [MBTA 71 and 16](https://github.com/Civic-Minds/Atlas/issues/1116) no longer read a 135-minute rush-hour gap, and Sun Metro 205 no longer reads a [315-minute gap](https://github.com/Civic-Minds/Atlas/issues/1103) while buses come every 18
- **Uneven service reads as it runs, never as a made-up average**: "[every 10 min, with a 45 min gap](https://github.com/Civic-Minds/Atlas/issues/934)", a [long slow stretch](https://github.com/Civic-Minds/Atlas/issues/1142) reads "every 5–18" (TTC 320), one [long gap](https://github.com/Civic-Minds/Atlas/issues/955) reads "Runs irregularly in this period", overnight rows drop [made-up waits](https://github.com/Civic-Minds/Atlas/issues/897) like [every 196](https://github.com/Civic-Minds/Atlas/issues/961)
- **The [uneven-service note](https://github.com/Civic-Minds/Atlas/issues/1042) is a plain line under the rows (beta)**: uneven gaps read "Gaps between trips can be up to N min"
- **Part-period notes no longer misdescribe a route**: an [hourly route](https://github.com/Civic-Minds/Atlas/issues/1137) (OC Transpo 162) and a [rush-hour route](https://github.com/Civic-Minds/Atlas/issues/1043) (TTC 10) get no wrong note, and none names a frequency [slower than every row](https://github.com/Civic-Minds/Atlas/issues/1123)
- **Duplicate trips no longer halve a frequency**: [trips a minute apart](https://github.com/Civic-Minds/Atlas/issues/1143) count once
- **Trains and light rail are graded by rail rules**: [one-day event trains](https://github.com/Civic-Minds/Atlas/issues/1138) don't count as weekday service
- **Night's route card shows night service only**: each destination reads its night frequency, and [TTC 300](https://github.com/Civic-Minds/Atlas/issues/1121) keeps its westbound service
- **Stop card destinations never overstate**: each shows its own frequency (504 to Broadview at King and Bay reads every 10, not every 5), and [Nearby](https://github.com/Civic-Minds/Atlas/issues/1117) no longer lists the stop's own routes
- **Route cards keep a [direction](https://github.com/Civic-Minds/Atlas/issues/1118) whose only row shares the other direction's destination**: 63 routes in 35 agencies got their missing direction back (RFTA HC)
- **Card values [fit the card](https://github.com/Civic-Minds/Atlas/issues/1128) and [time ranges](https://github.com/Civic-Minds/Atlas/issues/1133) stay whole**: "7–11 PM" never splits, and long destinations stay on one line with the full name on hover
- **Route card rows name directions and [starting points](https://github.com/Civic-Minds/Atlas/issues/879) clearly**: TTC 36 names both directions, rows say where trips start only when it differs, [part-time branches](https://github.com/Civic-Minds/Atlas/issues/870) use the standard row, and hovering a [row](https://github.com/Civic-Minds/Atlas/issues/1064) lights only it
- **A selected route says how it meets the filter**: one that passes only on its [shared stretch](https://github.com/Civic-Minds/Atlas/issues/850) draws it (TTC 52), a [frequency filter](https://github.com/Civic-Minds/Atlas/issues/995) miss is spelled out (TTC 51), and the [filter notice](https://github.com/Civic-Minds/Atlas/issues/1008) keeps its number on one line
- **[Night routes](https://github.com/Civic-Minds/Atlas/issues/896), branches and stop cards show the service that runs**: TTC 337 and 373 read every 30 all night, and SF Muni 8's [Fisherman's Wharf branch](https://github.com/Civic-Minds/Atlas/issues/954) keeps its every-8 row
- **Frequencies read plainly, in minutes**: "every 15 min" without "about", "every 120 min" instead of hours, and the ended-schedule notice is one plain sentence
- **The route card's [hour chart](https://github.com/Civic-Minds/Atlas/issues/1044) is taller, holds still and [matches its rows](https://github.com/Civic-Minds/Atlas/issues/771)**: it keeps [one scale](https://github.com/Civic-Minds/Atlas/issues/1063), reads the same stops and the slower direction each hour with bars from zero, colours [every hour](https://github.com/Civic-Minds/Atlas/issues/1055) with trips, shades the selected period, and its [hover](https://github.com/Civic-Minds/Atlas/issues/830) no longer covers labels
- **Route card [branch colours](https://github.com/Civic-Minds/Atlas/issues/853) stay readable**: up to eight branches get their own colour (TTC 52), and the key sits side by side when it fits
- **The full-day view shows both directions and [trip time](https://github.com/Civic-Minds/Atlas/issues/852) by hour (beta)**: with [period bands](https://github.com/Civic-Minds/Atlas/issues/1056) named once, an [expand icon](https://github.com/Civic-Minds/Atlas/issues/1000) sized to its label, and trip times covering the whole day for TTC subway lines
- **A route is named the same way everywhere**: no [short name](https://github.com/Civic-Minds/Atlas/issues/777) shows a bold name or "Line 1", and pairs like Barrie 8A/8B aren't grouped
- **Filters judge each route on its main line and branches**: a slower branch decides (TTC 507, TTC 29), no midday buses fails the [all-day filter](https://github.com/Civic-Minds/Atlas/issues/899) (OC Transpo 226), and a rare pattern no longer hides a route (TTC 134)
- **A short-turn or [peak-only variant](https://github.com/Civic-Minds/Atlas/issues/690) no longer reads as the route's frequency**: SEPTA 114's Industrial Park trips, a [drawn pattern](https://github.com/Civic-Minds/Atlas/issues/877) that hid TTC 86's every 10, and midday buses at a [neighbouring terminal](https://github.com/Civic-Minds/Atlas/issues/865) (Brantford 9)
- **A route's tier is graded along its whole line**: a [drop-off-only stop](https://github.com/Civic-Minds/Atlas/issues/879) no longer grades it, and one late bus, one [held bus](https://github.com/Civic-Minds/Atlas/issues/851) or one gap no longer drops Brampton 7, WMATA P72 or TTC 52
- **Lines are drawn at the service they really run**: [WMATA Yellow](https://github.com/Civic-Minds/Atlas/issues/898) reads every 8 along its [shared trunk](https://github.com/Civic-Minds/Atlas/issues/756), and Knoxville 41's trips to [different bays](https://github.com/Civic-Minds/Atlas/issues/754) show as one line
- **[Bunched](https://github.com/Civic-Minds/Atlas/issues/826) or [paired trips](https://github.com/Civic-Minds/Atlas/issues/761) no longer look like frequent service**: [alternating gaps](https://github.com/Civic-Minds/Atlas/issues/772) show the real wait (Basin Transit 1), and [TTC 47](https://github.com/Civic-Minds/Atlas/issues/341) and 63 no longer read every 2
- **A few odd trips or one long gap no longer make a made-up headline**: a [long midday gap](https://github.com/Civic-Minds/Atlas/issues/833) no longer promotes the rush-hour number (RTL 25), a [long break](https://github.com/Civic-Minds/Atlas/issues/834) reads 70 not 163, the [all-day frequency](https://github.com/Civic-Minds/Atlas/issues/749) ignores few-trip variants, and [two-stop routes](https://github.com/Civic-Minds/Atlas/issues/745) read their real gap
- **A route's [problem report](https://github.com/Civic-Minds/Atlas/issues/1230) states the values its card shows**: TTC 100 read every 32 beside the card's "Shared stretch every 5"

### History (beta)

- **New History snapshots read the same week as the map**: holidays drop out and run-date agencies (LA Metro, Sound Transit) no longer get a different week; published years are unchanged
- **The History chart covers a route's whole history and reads in order**: it shows dots only where they fit, labels the latest value, puts same-year schedules in [date order](https://github.com/Civic-Minds/Atlas/issues/1030), and shows one label where [snapshots](https://github.com/Civic-Minds/Atlas/issues/1037) are close
- **History shows exact minutes**: rows match the chart ([NFTA 76](https://github.com/Civic-Minds/Atlas/issues/1085) reads 349, not 360)
- **History no longer lists years that haven't happened**: a feed starting next year no longer adds a point, so an agency needs ten real years to appear
- **History's route cards draw and move like the map's**: the chart fill no longer turns solid black, the change box spans calendar years, and the phone route sheet slides in
- **History draws each year on its own lines with the map's filters**: pick "≤15 min" and a time and slide through the years
- **History opens on the [city](https://github.com/Civic-Minds/Atlas/issues/1012) you're looking at and behaves like the map**: [Escape](https://github.com/Civic-Minds/Atlas/issues/1031) closes the panel, and the [map stays put](https://github.com/Civic-Minds/Atlas/issues/1016) while the slider moves
- **History's panels, [lists](https://github.com/Civic-Minds/Atlas/issues/1015) and cards match the regular ones**: including [mode pills](https://github.com/Civic-Minds/Atlas/issues/1014), the report flag and the loading panel
- **History and the route list show the [same range](https://github.com/Civic-Minds/Atlas/issues/1248) or none**: History had read the busiest stop (TTC 102 midday 11–30 beside the list's 20–30), and the list now follows History's rule for when a range shows, so TTC 102 PM reads every 30 in both

### Agency and area pages

- **Page links and not-found pages behave**: the Atlas logo on the About page stays on About, "[View on map](https://github.com/Civic-Minds/Atlas/issues/1194)" stays on one line beside long agency names (WETA), and [unknown addresses](https://github.com/Civic-Minds/Atlas/issues/1193) show the same not-found page as unknown agencies and areas
- **The site header fits on one line on phones**: small screens leave Docs to the footer, so Agencies, Research and Go to Atlas no longer wrap to a second line, and on the narrowest phones the links move under the logo instead of [running off the edge](https://github.com/Civic-Minds/Atlas/issues/1189)
- **Area, state and agency pages have one map link, at the top**: the second map link under the frequency bar is gone, and "See all agencies" now follows the agency table, so the links no longer stack down the right edge
- **The [all-agencies list](https://github.com/Civic-Minds/Atlas/issues/1306) shows an agency under every state it serves**: it listed each agency under its home state only, so Nebraska showed two agencies where its state page shows three
- **The Docs page's "On this page" menu [highlights the section](https://github.com/Civic-Minds/Atlas/issues/1275) being read and keeps its [page title in view](https://github.com/Civic-Minds/Atlas/issues/1279)**: a list taller than the window scrolls inside its own box instead of pushing the title under the site header
- **Every agency page has its own search title**: agencies that share a short name, like the five MTA NYCT Bus boroughs or DART in Dallas and Des Moines, now add their borough, sector or place
- **MTA New York, exo, MTA Maryland and Bustang each have one page across their feeds**: the parent page adds up its services' routes, counting a route shared by two feeds once, and lists them under "Services"; each service's page links up to it, and the map's agency picker, the agency list and area and state pages show the parent once
- **Every state and province has its own page**: it compares its agencies with the area pages' table and frequency bar, and a sentence after the intro links up to three of its biggest region pages, most routes first
- **Agency pages [name every area](https://github.com/Civic-Minds/Atlas/issues/1283) an agency serves**: BART read "in Oakland", it now reads "in the Bay Area and the San Jose area", each area links to its own page, a city is never a link, and state and province pages list every agency that stops in them, and an area page needs at least two agencies: a one-agency area such as Austin links to the agency's own page
- **Area and state page intros say agencies are "operating" their routes**: "The Bay Area has 17 transit agencies operating 432 routes" reads as the agencies' service
- **The About page shows the map and the research up front**: a picture of Toronto's routes beside the headline, the newest research as picture tiles (beta), and Where / When / How often cards
- **Agency and area pages name each agency [without its bracket](https://github.com/Civic-Minds/Atlas/issues/1245)**: "Montgomery Transit", not "Montgomery Transit (The M)", and agencies that share a name keep their place
- **Every agency and metro area has its own frequency page, with an index**: a frequency-band bar, a route table by mode and period, and nearby agencies, including agencies with no midday service such as ACE and VRE
- **Area pages read and line up well**: intros name the biggest agencies, tables keep each mode in the same column with a dash where it's missing, every route stopping in the area counts, a click on a row opens the agency, and on phones [wide tables](https://github.com/Civic-Minds/Atlas/issues/1188) fade at the right while there is more to scroll
- **The frequency bar and agency lists are easier to read**: hovering a segment highlights it, and "and 3 other agencies" says what the others are
- **Agency cards link their area page and About on one line**: long area names drop "Area" instead of being cut off, and the [Source link](https://github.com/Civic-Minds/Atlas/issues/1059) is off, since it opened the agency's website, not its data

### Research (beta)

- **The Night Service page adds an every-90-minutes level, with 30, 60 and 90 in three shades**: hourly-or-so owl routes (NICE n4, LA Metro Owl lines) were left off; the main map's Overnight view stays at 30 and 60
- **Back from a route opened from the [Night Service list](https://github.com/Civic-Minds/Atlas/issues/1326) returns to the list**: it went to the agency card instead, losing the list and the map position
- **The Night map's route count matches its list**: it counted every [night route](https://github.com/Civic-Minds/Atlas/issues/1233) loaded, not those in view, so downtown Toronto read 39 beside a list of 13
- **[Free child fares](https://github.com/Civic-Minds/Atlas/issues/1290) opens with its finding and maps it**: "Where kids ride free, age 5 is the most common cutoff" is an intro line, a map shades each state and province by its most common free age (ties and places with few agencies are marked), and the age chart responds like the split bar above it, highlighting age 5 until another is picked; the Other policies chart is gone
- **The Frequent service story's Toronto map sits on a [real basemap](https://github.com/Civic-Minds/Atlas/issues/1202) and [stays below the header](https://github.com/Civic-Minds/Atlas/issues/1310)**: routes show over Atlas's streets and lake shore, the map no longer scrolls away on phones, and the threshold chart responds like the other research charts, highlighting 15 min until another bar is picked
- **Research charts are simpler**: the "Show as a table" toggle is gone (the table stays for screen readers), empty categories are left out (no 60 min bar no agency uses), and each page ends with a "Method" section at section-heading size
- **A shared research link previews its own page**: each research page has its own title and description, and Overnight service and the Frequent service story show their own pictures
- **Night and Frequent Service work like the map and count the right routes**: Night covers 2–5 AM and judges whole routes, its list shows night frequencies with the usual agency headings, neither shows [on-demand zones](https://github.com/Civic-Minds/Atlas/issues/906), Frequent Service skips a short turn, both read "every 60 min or better", and the wait for the first night bus counts only up to an hour, so [TTC 300](https://github.com/Civic-Minds/Atlas/issues/1219) and most TTC night routes read every 30, not 60
- **The Night page moved to Research**: old links redirect, a clicked route opens its card, the list stops above the [footer links](https://github.com/Civic-Minds/Atlas/issues/905), the [wordmark](https://github.com/Civic-Minds/Atlas/issues/908) lines up, and the [Atlas logo](https://github.com/Civic-Minds/Atlas/issues/904) no longer blanks the map

### Data pipeline

- **The weekly refresh no longer skips a new timetable as "older"**: [one that ends sooner](https://github.com/Civic-Minds/Atlas/issues/1359) than the one it replaces (Tulsa, DeKalb, Cherriots, CARTA, Kamloops, Lancaster and more) or one whose old timetable carried a placeholder end date (St. George, Appleton, Santa Rosa) had been refused on every weekly run
- **A full data rebuild keeps data current**: it refreshes the [Night Service list](https://github.com/Civic-Minds/Atlas/issues/1333) too, and a [rebuild](https://github.com/Civic-Minds/Atlas/issues/1355) no longer puts an agency back on an old feed (St. George)
- **A route whose patterns [take alternate trips](https://github.com/Civic-Minds/Atlas/issues/1256) is read as one service where they meet**: Pace 542 and MATA 30 read their real frequency
- **Consistent rush-hour-only trips show on the map in their peak**: [express routes](https://github.com/Civic-Minds/Atlas/issues/1254) like OC Transpo 187 were hidden as one-off trips, and [Pittsburgh G3](https://github.com/Civic-Minds/Atlas/issues/1174) inbound keeps its every-30 morning line instead of an afternoon pattern with no value
- **Route headlines read the wait riders face**: a midday that thins reads its real gap (BxM7 every 30, not 15), and a peak-only route's stray trips, or [fewer than three trips](https://github.com/Civic-Minds/Atlas/issues/1257), never count as a wait
- **Agencies whose schedule ran out without an update say so**: [Miami-Dade's](https://github.com/Civic-Minds/Atlas/issues/1253) ended bus schedule showed no notice, and a seasonal route ending on time no longer triggers one
- **Refresh skips an [empty or broken download](https://github.com/Civic-Minds/Atlas/issues/1251) and tries the agency's next source**: Toronto's link began serving an empty file
- **Schedules about to run out are checked every day**: an agency's new schedule is picked up before its old one ends
- **A schedule that hasn't started yet no longer replaces the current one**: [TANK and TTC](https://github.com/Civic-Minds/Atlas/issues/1144) showed next season's service a week early
- **Schedule expiry counts only the routes Atlas shows, on the agency's own date**: [Snowmass](https://github.com/Civic-Minds/Atlas/issues/1140) read current after its route ended, and [MAX](https://github.com/Civic-Minds/Atlas/issues/1039) read current while its schedule stopped in May 2025, and an [expired feed](https://github.com/Civic-Minds/Atlas/issues/1304) no longer stops the weekly refresh from publishing
- **Long rural and [highway routes](https://github.com/Civic-Minds/Atlas/issues/1057) are drawn in full**: Prince George, [Redwood Coast](https://github.com/Civic-Minds/Atlas/issues/776) Transit 20, [Streamline Goldline](https://github.com/Civic-Minds/Atlas/issues/433) and all of [Amarillo's](https://github.com/Civic-Minds/Atlas/issues/753) stops
- **Feeds that give each trip its [own copy](https://github.com/Civic-Minds/Atlas/issues/616) of a shape draw their routes again**: NJ Transit's rail lines, [SamTrans 120](https://github.com/Civic-Minds/Atlas/issues/775), [Siskiyou County](https://github.com/Civic-Minds/Atlas/issues/492) and both directions of [Coast NH](https://github.com/Civic-Minds/Atlas/issues/730), and CapMetro 201 and 322 keep their weekday frequency
- **A few odd trips on their own shape no longer speak for a route**: [pre-dawn trips](https://github.com/Civic-Minds/Atlas/issues/740) left TTC 100 blank, [Viva Blue](https://github.com/Civic-Minds/Atlas/issues/746) read as having no midday frequency, and midday trips faked a gap on [Lethbridge 4](https://github.com/Civic-Minds/Atlas/issues/844) and [REM A3](https://github.com/Civic-Minds/Atlas/issues/842)
- **Agencies show the regular week running now**: [Sound Transit](https://github.com/Civic-Minds/Atlas/issues/1035) and [LA Metro](https://github.com/Civic-Minds/Atlas/issues/1019) rail show all three day types, not a [replacement schedule](https://github.com/Civic-Minds/Atlas/issues/921), Washington State Ferries no longer shows [one day](https://github.com/Civic-Minds/Atlas/issues/744), and an [ended block](https://github.com/Civic-Minds/Atlas/issues/767) or a summer [Wolfline](https://github.com/Civic-Minds/Atlas/issues/774) schedule no longer stands in for the current one
- **Weekday is a [typical weekday](https://github.com/Civic-Minds/Atlas/issues/716)**: [Brandon](https://github.com/Civic-Minds/Atlas/issues/751) reads every 30, not a [holiday week](https://github.com/Civic-Minds/Atlas/issues/686) or a [passed holiday](https://github.com/Civic-Minds/Atlas/issues/764), and a build on a [last day](https://github.com/Civic-Minds/Atlas/issues/743) publishes the next one
- **A build just before a new schedule starts no longer drops weekday service**: VTA lost 27 routes two days before its Monday start
- **Processing gives the same results on [any machine](https://github.com/Civic-Minds/Atlas/issues/923)**: MBTA routes no longer change with the time zone, and a corrected agency time zone survives refreshes
- **Schedule end dates are read one way**: a [placeholder date](https://github.com/Civic-Minds/Atlas/issues/875), a stale [end date](https://github.com/Civic-Minds/Atlas/issues/687), [unchanged feeds](https://github.com/Civic-Minds/Atlas/issues/688), rebuilt [expiry](https://github.com/Civic-Minds/Atlas/issues/837) and an old [archived feed](https://github.com/Civic-Minds/Atlas/issues/859) no longer give a wrong date, and a [far-future end date](https://github.com/Civic-Minds/Atlas/issues/1317) no longer keeps Waukesha, Whitehorse and St. George on old data
- **Refreshes and releases fail safe**: a stray [blank line](https://github.com/Civic-Minds/Atlas/issues/835), a refresh with no [route lines](https://github.com/Civic-Minds/Atlas/issues/634), a lost [display name](https://github.com/Civic-Minds/Atlas/issues/785), a "[Couldn't load](https://github.com/Civic-Minds/Atlas/issues/759)" agency or a [frequency drop](https://github.com/Civic-Minds/Atlas/issues/871) on rail no longer ship

### Platform and other

- **Times read the same way everywhere ("7 AM", "6–9 AM")**: on-demand hours and build times said "7 a.m." or "7:00 pm"
- **Atlas loads faster and costs less to serve**: route tiles about 90% smaller, [route tiles](https://github.com/Civic-Minds/Atlas/issues/854) straight from storage, [map tiles](https://github.com/Civic-Minds/Atlas/issues/840) and [basemap images](https://github.com/Civic-Minds/Atlas/issues/856) cached, fewer script files, and History's large file loaded only when needed
- **The tab icon, home-screen icon and link-preview image use the Atlas logo**: the tab showed a subway emoji
- **Moving around Atlas no longer reloads or logs errors**: switching views no longer [reloads the app](https://github.com/Civic-Minds/Atlas/issues/888), History no longer logs a [render-loop error](https://github.com/Civic-Minds/Atlas/issues/822), and no [live requests](https://github.com/Civic-Minds/Atlas/issues/848) fire when Live is off
- **Live (not on any site yet) is rebuilt as one mode**: a vehicle card, a whole-TTC page and shareable route summaries, with [lateness](https://github.com/Civic-Minds/Atlas/issues/866) measured one way, [stop names](https://github.com/Civic-Minds/Atlas/issues/1235) shortened the same way everywhere ([MBTA](https://github.com/Civic-Minds/Atlas/issues/1237)) and no [York Region](https://github.com/Civic-Minds/Atlas/issues/900) routes in Toronto's list; it stays off until the vehicle archive is back
- **Live [realtime endpoints](https://github.com/Civic-Minds/Atlas/issues/901) run only locally, and [Atlas's server](https://github.com/Civic-Minds/Atlas/issues/867) refuses abuse**: protecting hosting limits and agency keys
- **Atlas is easier to find**: every page has its own title, a sitemap is published, made-up addresses show a [not-found page](https://github.com/Civic-Minds/Atlas/issues/823), the beta site is [kept out of search results](https://github.com/Civic-Minds/Atlas/issues/809), and agency pages' search data no longer [repeats the state](https://github.com/Civic-Minds/Atlas/issues/1130) ("Colorado, Colorado")
- **Analytics count what people use**: exports, outbound links, content views and shared links, and shared images link back to the map (beta)
- **Text is bigger and the [Atlas logo](https://github.com/Civic-Minds/Atlas/issues/1068) is the same everywhere**: nothing you read is below 12px, colours meet WCAG AA, and the logo is a light circle, not a [dark one](https://github.com/Civic-Minds/Atlas/issues/1058)
- **Content pages share one layout**: the footer groups Explore, Learn and About, with Terms and Privacy in the bottom row, lined up under Learn and About, they follow the saved [dark theme](https://github.com/Civic-Minds/Atlas/issues/1190), and Docs and legal pages keep the top bar and "On this page" in view
- **A Changelog page lists every app version**: What's new links to it
- **The map has a "What's new" link**: it lists recent changes in plain words, so you can see what changed since your last visit
- **Retired pages go to the map**: Corridors and Fares redirect, and Diagnostics is for developers only

## [3.3.0] - 2026-10-12

### Added

- With a frequency filter on, a route whose branches each miss it now shows the stretch they share when that stretch passes in both directions, like TTC 29 Dufferin's every-8 trunk; stops there show the combined frequency and the route card adds a "Shared stretch" row, while the route still counts as missing the filter ([#736](https://github.com/Civic-Minds/Atlas/issues/736)).
- Route data now carries scheduled end-to-end running time per route, direction and day, so the coming running-time chart has real timetable numbers; nothing on the map changes yet.
- The button to save the map as an image is now on for everyone, in three sizes (social, standard and high resolution).
- Exported map images now use a clean poster layout that names the place, describes the filter and selected route in plain words, includes a colour key, and carries a source line with whose schedules are shown and when Atlas last updated its data, so planners can cite them.
- Shared links now keep the agencies, transit modes and filters you picked, without replacing your own saved agency choices.
- New About and Research pages explain what Atlas shows and lead to its research views, including a Frequent Service story that walks through each filtering step before opening its map.
- Night Service now has its own 30- and 60-minute filters and search, and its route rows open the standard route card with the route highlighted.
- On-demand services now have their own cards: hours from the agency's schedule with today in bold, whether the zone is running at the selected time (or that its hours aren't confirmed), how pickup works, and booking details shown separately.
- Agencies running more than one on-demand service now show each zone under its own service name, and links to a service take the map to its area.
- Schedule charts now mark individual hours with unusually long gaps, and selected routes explain when service covers only part of the selected time window.
- Mode filters now include aerial trams and gondolas.
- On the beta site, compare mode puts two maps side by side with the same frequency filter, each for its own day and time, opened from the Compare button beside History in the top bar.
- On the beta site, tapping a route or stop on a phone opens its card as a panel at the bottom of the screen, so the map stays visible ([#647](https://github.com/Civic-Minds/Atlas/issues/647)).
- On the beta site, a "What's new" link in the map's bottom bar shows the app version and a plain-language list of recent changes, with the date the map data was last updated.
- On the beta site, an optional Data Saver mode defers background agency details while keeping the map usable.
- Releases now stop for review when an agency's new data looks wrong against what's live, such as another agency's routes under its name, missing rail lines, sharp drops, holiday-skewed frequencies, expired schedules, a lost day type, lost weekday frequencies or big single-route changes; agencies with known bad numbers can be held at their live data ([#671](https://github.com/Civic-Minds/Atlas/issues/671), [#710](https://github.com/Civic-Minds/Atlas/issues/710), [#741](https://github.com/Civic-Minds/Atlas/issues/741)).

### Changed

- Frequency filters now require every direction of a route to meet the threshold, so routes no longer slip through on one busy stretch, and the route list, counts and map always agree.
- Routes with only a few trips a day now say "limited" on route cards, agency cards, nearby routes and search lists, for All day and each time of day, instead of a frequency they don't really run ([#708](https://github.com/Civic-Minds/Atlas/issues/708)).
- Frequency and period filters now tell apart limited, irregular, one-direction and span-only service instead of treating every route pattern the same.
- Routes without service in the selected period are hidden from the map, so route cards no longer contradict it.
- Weekday stop and time-of-day frequencies now come from one typical weekday, so a route with a different Friday timetable no longer looks about twice as frequent, as CATA's White Loop did ([#710](https://github.com/Civic-Minds/Atlas/issues/710)).
- Routes that run on only some weekdays now show as limited on weekdays instead of a frequency they reach only on those days, while routes that run every weekday through day-specific patterns or holiday-style exceptions keep their weekday frequency ([#710](https://github.com/Civic-Minds/Atlas/issues/710)).
- Selecting an on-demand zone fades the rest of the map; zones and pickup points disappear outside their service hours, and services without confirmed hours are drawn faded.
- Picking a route on the map fades the rest of the network again, matching History, stops and search ([#700](https://github.com/Civic-Minds/Atlas/issues/700)).
- The map's top bar no longer links to Research or shows a "More" menu; public builds hide research links that aren't available ([#651](https://github.com/Civic-Minds/Atlas/issues/651)).
- Documentation, legal and other standalone pages share the site header and one Atlas wordmark.
- Settings use a cleaner text-first layout, and the info panel links to Documentation beside Terms and Privacy.
- History now shows only agencies with meaningful archives, fits the whole network when you pick an agency, fades unselected routes, offers route-mode filters, and uses the same route names as the main list.
- Search and route lists now collapse duplicate rider-facing variants, and rail, ferry, destination and route labels use rider-facing names instead of internal IDs.
- Agency browsing now supports combined status and region filters with route counts and refresh information.
- Faster return visits: the site's code is cached by browsers until the next update.
- Map loading and wide-area views defer data that isn't needed yet, keeping the map responsive.
- Test sessions and local builds no longer count as visitors in Atlas analytics.
- Accessibility improvements to contrast, keyboard focus, reduced motion, colour-vision support and settings controls.

### Fixed

- Short-turn trips and early-morning or late-night bunches a few minutes apart, like MTA Maryland 22's Cold Spring Metro trips or MBTA 455's first trips to Wonderland, no longer show as their own every-10 or every-20 service beside the route's real frequency, and a stray two-trip pattern no longer drags a route down, as on STL 26; a bunch that is a route's only service at the start or end of its day still shows its own frequency ([#732](https://github.com/Civic-Minds/Atlas/issues/732)).
- Branches drawn from a few early-morning trips now show their own all-day frequency, like TTC 35A and 35B (every 15) and CapMetro 2 (every 16); where two branches meet at a shared last stop, like TTC 94 at Castle Frank, the headline counts only the branch's own trips.
- Routes whose feed gives almost every trip, or Friday, its own route shape, like CapMetro's MetroRail and routes 201 and 322, no longer take their weekday frequency from a handful of those trips ([#735](https://github.com/Civic-Minds/Atlas/issues/735), [#737](https://github.com/Civic-Minds/Atlas/issues/737)).
- Routes with one stray midday train, like Metrolink's Riverside Line, show their hourly frequency again instead of every 210 minutes ([#733](https://github.com/Civic-Minds/Atlas/issues/733)).
- Feeds with an ended seasonal timetable, like Redwood Coast Transit, RABA and Clallam Transit, no longer count it alongside the regular one, while keeping their weekend service and keeping out-of-date feeds like CARTA and Miami-Dade Transit whole; corridors now use the same schedule date as routes ([#734](https://github.com/Civic-Minds/Atlas/issues/734)).
- A data build run on a holiday now gives the same results as one the next day, and feeds that list every trip by date, like Metro-North, no longer pick a holiday week as their typical week, which had dropped half its lines ([#742](https://github.com/Civic-Minds/Atlas/issues/742)).
- Weekday frequencies no longer look about twice as frequent when a holiday like Thanksgiving falls in the measured week, and agencies with a far-future end date no longer lose their newest service period's routes, so SCT shows 24 routes instead of 10 ([#658](https://github.com/Civic-Minds/Atlas/issues/658)).
- Frequent routes like TTC 506, 63, 84 and 100 show again under weekday "every 20 min"; one rare trip pattern no longer makes a whole route look like it has hours without service ([#658](https://github.com/Civic-Minds/Atlas/issues/658)).
- Routes in feeds that list each trip as its own frequency window no longer show about twice as many buses as run, and single-trip windows count as one trip, so Winter Park's Gold Line shows three daily trips instead of a bus every 56 minutes ([#702](https://github.com/Civic-Minds/Atlas/issues/702), [#706](https://github.com/Civic-Minds/Atlas/issues/706)).
- Routes whose feeds describe the same buses twice, as a timetable plus a frequency template, a loop passing a stop twice, or a second bus restarting on top of the first like Clemson's Gold route, no longer show buses several times more often than they run ([#711](https://github.com/Civic-Minds/Atlas/issues/711), [#712](https://github.com/Civic-Minds/Atlas/issues/712)).
- Routes in feeds that write frequency-based trips as midnight templates, like UGA's campus buses, no longer show fake late-night service ([#721](https://github.com/Civic-Minds/Atlas/issues/721)).
- Routes in feeds that time a whole vehicle shift as one trip, like Waco's South Terrace, show their daytime service again ([#722](https://github.com/Civic-Minds/Atlas/issues/722)).
- Routes in feeds that leave the route number blank, like Coast RTA, Clemson CAT, MBTA Commuter Rail and TriMet MAX, are no longer merged with other routes ending at the same stop, so each shows with its own frequencies and busy stops get hub markers ([#717](https://github.com/Civic-Minds/Atlas/issues/717)).
- A bus leaving exactly when a time period ends, like a 6:00 AM first trip, no longer makes a route look like it runs in the period before.
- A day whose only trips are the after-midnight end of the previous night now shows as limited, so a Saturday-night bus no longer passes Sunday's filters ([#718](https://github.com/Civic-Minds/Atlas/issues/718)).
- Overnight filters no longer show routes whose service covers too little of the selected period, on the map or in route cards ([#524](https://github.com/Civic-Minds/Atlas/issues/524)).
- Stop frequencies, stop lists and frequent/night service flags are kept again; a weekday-service change on Oct 8 had dropped them for every agency processed since ([#614](https://github.com/Civic-Minds/Atlas/issues/614)).
- Agencies with a separate rail feed, like NFTA, LA Metro, WMATA and SEPTA, keep their rail lines on every processing path ([#106](https://github.com/Civic-Minds/Atlas/issues/106), [#121](https://github.com/Civic-Minds/Atlas/issues/121), [#204](https://github.com/Civic-Minds/Atlas/issues/204)).
- Processing keeps weekday and weekend service, frequency-based stop headways and full-day rail schedules, and rail-like shapes are no longer treated as streets.
- Agencies whose schedule runs past their feed's stated end date no longer show as outdated, and an agency whose separate rail feed has run out now shows as outdated even when its bus feed is current ([#630](https://github.com/Civic-Minds/Atlas/issues/630)).
- Agencies sourced from MobilityDatabase follow its always-current feed link, so new schedules show up on the next refresh instead of after the old one expires ([#627](https://github.com/Civic-Minds/Atlas/issues/627), [#629](https://github.com/Civic-Minds/Atlas/issues/629)).
- The weekly refresh keeps an agency's live data instead of publishing a sharply smaller feed, and reaches the map release again ([#655](https://github.com/Civic-Minds/Atlas/issues/655)).
- Reprocessing rebuilds each agency from its newest archived feed and refuses expired, older or sharply smaller results instead of replacing good live data ([#613](https://github.com/Civic-Minds/Atlas/issues/613)).
- Rebuilding agency data can no longer publish an agency in a country Atlas hasn't launched yet ([#668](https://github.com/Civic-Minds/Atlas/issues/668)).
- A hidden agency's data can be corrected while it stays hidden, and the map build no longer fails because a hidden agency is missing from the tiles ([#615](https://github.com/Civic-Minds/Atlas/issues/615)).
- The map and route cards can no longer come from different builds: a data release goes live only when its map and agency data were built together, and map releases stop when any requested agency fails, is stale or hasn't been reprocessed.
- The map keeps showing routes while data built under updated frequency rules rolls out, instead of going blank ([#703](https://github.com/Civic-Minds/Atlas/issues/703)).
- Map releases fail less often on large uploads, flaky networks and storage read errors.
- Route lines draw on the map again after the MapLibre 6 upgrade, and routes with schedules but no map shape stay searchable and zoom to their stops.
- Map image exports wait until every route has loaded and keep phone screens whole and sharp.
- On phones, search results use the full width, the search box stays on one line and widens while you type, Settings and About fit small screens, route cards no longer break stop names mid-word, docs pages start with their contents collapsed, and Escape closes the export dialog ([#644](https://github.com/Civic-Minds/Atlas/issues/644), [#645](https://github.com/Civic-Minds/Atlas/issues/645), [#646](https://github.com/Civic-Minds/Atlas/issues/646), [#694](https://github.com/Civic-Minds/Atlas/issues/694), [#695](https://github.com/Civic-Minds/Atlas/issues/695), [#696](https://github.com/Civic-Minds/Atlas/issues/696), [#697](https://github.com/Civic-Minds/Atlas/issues/697), [#698](https://github.com/Civic-Minds/Atlas/issues/698)).
- Headings across the app no longer appear in all capitals.
- Search fields clear immediately when the X is pressed.
- Night Service route cards no longer overlap the bottom map controls.
- History no longer runs out of connections on large requests.
- On the beta site, the frequent-service story no longer counts 20 agencies twice, so its totals match the system-map audit.
- Security: MapLibre GL and vulnerable dependencies are patched, and feed text can no longer be rendered as markup.

## [3.2.23] - 2026-09-22

- Regional and broad map views now defer detailed agency downloads until city-level zoom, reducing unnecessary network requests while keeping PMTiles overview routes visible.
- Added a visible Feedback email link beside the map attribution for launch-period comments and feature requests.
- Calgary overnight routes starting near the end of the window (such as LRT 201 and late-night buses) no longer pass as frequent overnight routes on the map or in the filter, and their cards now indicate limited service for routes running only part of the period instead of borrowing daytime frequencies ([#507](https://github.com/Civic-Minds/Atlas/issues/507)).
- Calgary MAX route cards now show the terminal name without repeating the MAX service branding.
- Fixed the agency report form opening at the width of its flag icon instead of the full card.
- Removed feed-quality badges from the public agency list so technical review states do not look like rider action items.
- Added Area Transportation Authority coverage across North Central Pennsylvania, including Punxsutawney's local bus route.
- Added 19 previously uncovered fixed-route agencies across the US and Canada, including Decatur, Charlottesville, Johnson City, Maui, and Medicine Hat.
- Added eight more fixed-route agencies across Iowa, New Mexico, Kentucky, Illinois, Tennessee, Indiana, Arizona, and Washington.
- Added an opt-in history build mode (`materializeAllPeriods`) that keeps every documented schedule period instead of collapsing unchanged ones, for agencies like Sacramento with dense archived history worth showing period-by-period.
- History's route list no longer shows a divider line between every route, and an agency whose short archived series falls entirely within one year (e.g. "2026") no longer shows a silly-looking repeated range like "2026–2026".
- Fixed the History route card's chart-toggle icon disappearing on routes with a longer name (e.g. Orange-N) — the name was squeezing the row narrow enough to push the icon out entirely instead of properly truncating.
- Removed the "Recent" badge and "recent refreshes"/"long archive" text from History — every list there (route list, agency list, recent searches) now uses the same spaced style instead of three different hand-rolled versions, and searching for a different agency while History is open now actually opens it instead of snapping back to whichever agency was already selected.
- Fixed search doing nothing while an agency's route list was already open anywhere in the app — the search box's underlying value could get stuck indefinitely behind other page activity like the map re-rendering ([#495](https://github.com/Civic-Minds/Atlas/issues/495)).
- Removed a confusing "shorter series from refreshes" label from History's agency list section headers.
- Opening History now always shows the full agency list instead of jumping straight to whatever agency the map happened to be showing (e.g. TTC, just because the map defaults to Toronto).
- Removed the "10+ years of snapshots" internal detail from History's "Explore" section header.
- Fixed History's agency list not scrolling — the panel had no height limit or scroll behavior, so it just got cut off instead of letting you scroll to agencies further down.
- Replaced History's "Explore"/"Recent" section labels (sounded like "recently added") with a real Filter control — the agency list is one flat list by default, and the filter lets you narrow to just full- or partial-history agencies using the same plain-language wording already used for the rider-facing badge elsewhere.

## [3.2.22] - 2026-09-03

### Map and route behavior

- Route cards now show a faster combined frequency for a single branch too, not just when a route has multiple destinations — TTC 94 eastbound was showing only "every 20 min" and hiding that Castle Frank buses run every 10 min where a short-turn pattern overlaps ([#493](https://github.com/Civic-Minds/Atlas/issues/493)).
- Fixed a few routes' combined-frequency figure reading a minute or two faster than reality — a rounding quirk in how two overlapping schedules line up at one or two stops could set the whole number instead of being smoothed out ([#494](https://github.com/Civic-Minds/Atlas/issues/494)).
- Direction hovers no longer make route cards and map highlights flicker when the hovered row changes the schedule preview height.
- TTC subway lines now keep their evening service visible when the feed publishes separate same-destination rail shapes.
- Combined corridor overlays now stay on the route shape that actually serves each shared stop pair, and are temporarily hidden while their map geometry is reworked; filter choices now carry through shared links.
- Short-turn/branch route variants now show for both directions of a route, not just one ([#470](https://github.com/Civic-Minds/Atlas/issues/470)).
- Cleaned up the map's "routes/agencies in view" list: removed a duplicate search field, matched its styling to Atlas's main search, grouped results by agency, and kept it experimental-only (hidden from the public build, still on in beta).
- If an agency's map data or the History list fails to load, Atlas now retries once and shows an error instead of silently displaying nothing ([#474](https://github.com/Civic-Minds/Atlas/issues/474), [#475](https://github.com/Civic-Minds/Atlas/issues/475)).
- History route selections now settle on one camera target instead of triggering competing map movements and React warnings ([#478](https://github.com/Civic-Minds/Atlas/issues/478)).
- The History map camera no longer jumps when you open or close a stop's detail card, and can no longer snap back to a route you already navigated away from ([#471](https://github.com/Civic-Minds/Atlas/issues/471), [#472](https://github.com/Civic-Minds/Atlas/issues/472)).
- History coverage pills now appear only where the History feature is available, keeping the production agency list consistent with its hidden History app.

### Data pipeline

- Fixed a pipeline bug affecting the 10 agencies that filter routes out of a shared/multi-agency feed (Seattle Streetcar, HART, Niagara, Tampa Airport, Stratford, and 5 Colorado mountain-town shuttles) — the filter step wasn't actually applied to the stop list, so these agencies could publish stops that belong to other agencies or excluded routes in that feed. All 10 have now been reprocessed with the fix.
- Every agency now has a timezone on file, and the weekly refresh no longer silently discards it — links to a specific route/stop default to that agency's own local time instead of the browser's.

### Platform and other

- Live GTFS-RT archiving is paused while its data collection is rebuilt for reliability.
- Atlas deploys successfully on Vercel again after hitting its plan's function limit.
- Public route and agency cards no longer expose beta-only live-data indicators while Live remains gated.
- Added privacy-conscious usage analytics so feature adoption can be measured beyond page visits, with a consent prompt that respects stricter privacy regions and can be turned off in Atlas settings.
- CARTO basemaps now load without the API-key watermark — Atlas proxies tile requests with the key kept server-side.
- Shared Atlas links now generate useful previews when posted on social media.
- Kept legal links and Civic Minds attribution on one compact line in the Info area.

## [3.2.21] - 2026-08-24

### Feed quality

- Feed-quality warnings now explain schedule, map-line, and frequency issues in plain language.
- Feed review and hidden-route lists now use the same rounded search controls as the Agencies list.
- Feed audits now cross-check expired snapshots against newer sources, hold inaccessible replacements for manual review, and show how many checks have confirmed an outdated schedule.

### Map and route behavior

- Invisible routes can no longer be selected through the map's transparent click area when they have no service in the active period.
- Route cards no longer show a bogus "Combined" frequency for lettered route variants that don't actually share a real path, and for larger families (e.g. GRTC's 1/1A/1B/1C) only the members that truly share one now combine — matching letters or numbers in the name wasn't enough evidence on its own ([#448](https://github.com/Civic-Minds/Atlas/issues/448)).

### Data pipeline

- Reprocessed 39 production agencies that were registered but missing from the map, including Orangeville and Owen Sound, and rebuilt the shared route archive.

## [3.2.20] - 2026-08-19

- The Route Diagnostics table header no longer lets scrolling rows slip above it into the top page padding ([#447](https://github.com/Civic-Minds/Atlas/issues/447)).
- Durango Transit Route 1 no longer combines opposite directions into a false combined headway because they share a direction ID ([#441](https://github.com/Civic-Minds/Atlas/issues/441)).
- Beta's "Service is uneven" banner no longer fires on routes with completely normal schedules, just because the first or last bus of a time window lands a normal amount inside it.
- Routes with confirmed source geometry problems now stay visible with a clear warning instead of hiding the whole agency.
- The PMTiles build and verification pipelines now skip draft configs lacking processed R2 data, preventing 404 errors during map compilation.
- Added Oregon and Washington regional services for GroveLink, RiverCities Transit, Tillamook, Sunset Empire, Columbia Area Transit, and MATS.
- Beta Settings now lists degraded and unusable feeds hidden by the feed-quality filter, including the recorded reasons and check dates.
- The experimental route-match percentage is now beta-only and labeled “match” instead of “coverage.”
- In view agencies and routes counters now appear in production as well as beta.
- The degraded/unusable feed-quality badge in the Agencies list now matches dark mode instead of staying a light amber patch.
- Selected routes from the In view panel now dim other visible routes for staged beta agencies too.
- Added privacy-friendly analytics and real-user performance monitoring to deployed Atlas builds so usage and map performance can be measured.
- Niagara’s scheduled evening and night routes now appear as normal service instead of being mislabeled as irregular.
- RT archives now process one agency per scheduled run, preventing the background Worker from exceeding its free CPU limit.
- NFTA History now includes 2011 and 2015 bus and Metro Rail schedules, so Buffalo’s service changes can be compared across the full network.
- Added validated GTFS sources for 18 previously missing Ontario, Pennsylvania, and Ohio agencies, expanding coverage around Pittsburgh and across smaller Ontario cities.
- Added current GTFS sources for additional regional agencies across Michigan, Iowa, Missouri, North Carolina, Texas, Louisiana, Mississippi, and Florida, ready for the next data publication.
- Documented Dodge City as blocked until its fixed-route feed includes route shapes.
- Added staged GTFS coverage for Telluride, Mountain Village, and SMART regional transit, with agency-level filtering for their shared feed.
- Added Snowmass Village’s local shuttle without duplicating its RFTA regional routes.
- Added validated Colorado mountain transit coverage for The Lift, RoundAbout, Breck Free Ride, Summit Stage, Vail Transit, and Avon Transit, plus Timmins and Casper; Avon remains marked degraded because its published static schedule is expired.
- Core Transit now uses its official agency name instead of the older ECO Transit label.
- The "zooming in to..." orienting card now names the actual nearest city instead of sometimes naming a neighboring one whose fallback bounding box happened to overlap the click ([#430](https://github.com/Civic-Minds/Atlas/issues/430)).
- Fixed a rare load-timing bug where the Agencies filter could silently save "almost everything off" with no clicking involved, permanently undercounting routes on every later visit until noticed ([#428](https://github.com/Civic-Minds/Atlas/issues/428)).
- Agencies now start with every active agency selected, and the Agencies panel's All/None actions apply globally instead of only to agencies currently in view.
- The map now actually draws routes again on deployed builds — a MapLibre GL 6 bug silently stopped it from requesting any map tiles once built for production, even though everything looked fine locally ([#425](https://github.com/Civic-Minds/Atlas/issues/425)).
- Deployed maps now fall back to loaded route shapes when route tiles fail, preventing a blank map during tile delivery problems.
- Deep-linked maps now load nearby agencies immediately and show filtered local route shapes while route tiles are still loading, preventing blank maps during tile stalls.
- Map fallback now chooses local route shapes per agency, so one broken agency tile set cannot hide routes from otherwise healthy agencies.
- Map startup no longer waits for route tiles before loading the map, so stalled PMTiles requests cannot block local route rendering.
- Map fallback now checks routes that actually render under the active filters, not just route data present in the tile source.
- Nearby agencies now begin loading as soon as the map is ready, even when a route-tile request is stalled.
- Deployed maps now load route tiles through a same-origin range proxy so PMTiles receives the correct range response in production and beta.
- Beta map badges now report only rendered routes, reclaim the removed Context-button space, and stop showing an endless map-loading state when transit tiles fail.
- Niagara Transit’s refreshed schedule data now keeps predictable daytime and evening routes visible when irregular routes are hidden.
- Beta-only agency artifacts now load through the beta data path, while In view counts and lists follow the rendered map filters; Agencies and Routes now open as separate panels that close on outside click.
- Shared-service route cards now use one Combined label, and agency cards keep routes outside the active filter collapsed until requested.
- The agency index now derives Metz artifact locations instead of storing stale generated URLs.
- Reconciliation now preserves day-aware branch metrics, feed validation, collision-safe archives, and live data cache invalidation across clean pipeline runs.
- The shared beta/production build now preserves MapLibre 6, route-branch selection, and live GeoJSON cache updates after a clean deployment install.
- Production and beta now build from the same `main` source with deployment-scoped feature flags, preventing the two sites from drifting into conflicting Git branches.
- Selected routes now agree with the active frequency filter across directions, and stale route panels no longer overlap agency or disambiguation cards.
- Metz is now available only in beta with staged France schedule data and a linked validation notice while the first country rollout is reviewed.
- Agency lists now distinguish full versus partial live coverage and use plain-language History labels, while the header and Info panel show the same approximate History count.
- Combined route summaries now stay within their direction and highlight only the shared section on hover.
- Halifax Live now includes frequent vehicle-only routes alongside route 1 adherence, and Halifax GTFS-RT feeds are now archived for live-history analysis.
- Added GTFS coverage for WVU PRT in Morgantown, BATA in Traverse City, and GPTC in Gary.
- Beta now records explainable GTFS feed-quality ratings and can hide degraded or unusable feeds without hiding feeds that only need review.
- Metro Transit, Grand River Transit, Brampton Transit, Detroit DDOT, and Spokane Transit history now covers 2016–2026, expanding the History app coverage to a larger set of baseline systems.
- Scheduled time-limited routes now keep their real frequency instead of being mislabeled as irregular.
- Split rush-hour-only routes such as TTC 986 are now classified as irregular instead of all-day infrequent service.
- Beta route cards can now expand schedule charts to inspect the full-day service pattern.
- The route-count badge now waits for the first viewport bounds instead of briefly counting every loaded route.
- Beta route cards no longer show branch-only uneven-service warnings when combined branches provide the rider-facing trunk frequency.
- Combined-corridor overlays now follow GTFS route shapes instead of drawing straight lines between stops.
- Beta schedule charts now keep the active period label clear of the expand control at narrow widths.

## [3.2.19] - 2026-08-13

- Current GTFS audits now inspect retained current snapshots for structural errors, stale metadata, duplicate content, and geography mismatches before publication.
- GTFS parsing now ignores fully blank CSV records while still surfacing partially populated records as validation failures.
- Zoom-in cards now name the place actually clicked instead of an agency's unrelated primary city.
- Selected routes now explain when a faster section, rather than the full route, matches the active frequency filter.
- Combined frequencies now use the same section layout as directional frequencies, and qualifying cores no longer show a misleading outside-filter warning.
- Route-card sparklines now sit inside their direction sections, so each chart only describes one direction.
- Map right-click reports now use the same in-app report form as other issue reports.
- Left-side panels now stop above the map attribution instead of covering it.
- Shared frequency cores now include the terminal shape lead-in, so qualifying sections reach the actual station boundary.
- Shared route cores now appear under frequency filters when their combined service qualifies, even if each individual branch is slower.
- Shared route cores now use the displayed branch cadence across their full overlap, so stop-level noise cannot cut the qualifying section short.
- Shared route cores now include terminal-loop stops when branches list the same stops in opposite order.
- Bare Atlas URLs now start with the current day and time instead of restoring stale saved filters.
- Search now puts exact and stronger route or stop matches before weaker matches that happen to be in the current map view.
- Qualifying route sections can now be clicked like the rest of the map, so partial frequency matches open the correct route.
- Regional agencies now show their service area instead of an arbitrary city from their stop list.
- Production builds no longer include the beta-only map context panel.

## [3.2.18] - 2026-08-10

- Hidden-route agency headers now use the same standard agency names and comma-formatted counts as the Agencies list.
- Route names now preserve KC capitalization, including KC Streetcar.
- Open pages now warn when refreshed schedule data or a newer app version is available.
- Current raw GTFS snapshots now live in public Atlas while replaced or expired snapshots move to the private archive, making bucket membership reflect currentness.
- Current raw GTFS files now sit at the Atlas bucket root, so the bucket itself identifies current data.
- Expired feeds now remain available as clearly marked fallback schedules until a newer snapshot replaces them.
- Failed or older feed downloads no longer replace a usable active schedule.
- Local GTFS snapshots now migrate into the private archive with calendar-aware dates and collision-safe agency paths.
- Fixed the production map failing to render routes after refresh because its MapLibre worker was being rewritten to the app shell.
- Search no longer moves the map while a place name is being typed; choose a result or press Enter to navigate.
- Rail headways now use one representative weekday, so subway and other rail lines no longer show fake high frequency when daily schedules are offset by a minute.
- Disabling combined corridors now clears both the map band and any previously selected corridor overlay.
- Irregular destination rows now show their typical gap range and exceptional longest wait instead of only saying that service varies.

## [3.2.17] - 2026-08-10

- Route cards and frequency filters now use consistent whole-route service, with destination departures and terminal patterns handled without false sparse or frequent readings.
- Weekday and weekend schedules no longer mix when selecting representative route shapes, and refreshed feeds no longer leave stale map data behind.
- Non-passenger trips and placeholder destinations stay out of rider-facing service, while standard data corrections are explained on affected route cards.
- Routes with confirmed geometry problems remain visible with a clear warning.
- Duplicate direction labels now fall back to Westbound/Eastbound, and schedule notices remain readable on narrow route cards.
- Combined corridor overlays stay off the public Frequency map, and selecting a route no longer bypasses the disabled corridor setting.
- Weekly feed refreshes now handle duplicate trip IDs, GTFS-Flex records, changed versions, and empty pathway-node coordinates without silently replacing or dropping valid schedules.
- Live and History coverage counts are shown, and live cards no longer hang on failed responses.
- Hidden-route inventory is searchable and grouped by agency, with readable counts and clearer irregular-route settings.
- Corridors and reporting workflows now open from the relevant route or stop context with clearer wait-time and reason labels.
- The uneven-service warning is beta-only while its thresholds are tuned against more real feeds.
- Removed an unused dependency path that pulled vulnerable `image-size` code.

## [3.2.16] - 2026-08-06

- Deselecting a route now correctly restores every other route's normal visibility on the map right away
- Route-card report buttons now collect structured reasons and a required problem description before opening GitHub
- Suffolk County Transit now shows accurate weekday frequencies across the whole feed, instead of numbers inflated by miscounted holiday service ([#338](https://github.com/Civic-Minds/Atlas/issues/338))
- Route cards now show the longest service gap when a period's median frequency is uneven ([#281](https://github.com/Civic-Minds/Atlas/issues/281))
- Visalia routes now keep their selection when switching between weekday and weekend schedules ([#302](https://github.com/Civic-Minds/Atlas/issues/302))
- GCRTA route 51-51A's midday frequency is now accurate — combining two different trip patterns under one displayed branch had inflated it to a false 4 minutes ([#337](https://github.com/Civic-Minds/Atlas/issues/337))
- Live history now archives vehicle positions for TTC, Burlington, Hamilton, and STM
- Patched a dependency vulnerability (react-router CSRF bypass in RSC mode)
- Beta deployment's browser tab now reads "[Beta] Atlas by Civic Minds" instead of looking identical to production
- Halifax Transit 7A/7B now show correct direction labels and real frequencies — they're clockwise/counterclockwise around one loop, not corridor branches ([#335](https://github.com/Civic-Minds/Atlas/issues/335), [#336](https://github.com/Civic-Minds/Atlas/issues/336))
- Time filter can no longer be deselected into a silent, unexplained "all day" state — always shows one real time-of-day period, same as Day

## [3.2.15] - 2026-08-03

- Patched a dependency vulnerability (brace-expansion DoS, GHSA-mh99-v99m-4gvg)
- Frequency filter now highlights only the actual qualifying stretch of a route, dimming the rest, instead of showing the whole route at full weight when just part of it meets the threshold (#317)
- Fixed a sidebar map highlight (serving-stop match) that was silently broken and matching nothing
- Fixed overnight-only service (e.g. CTA's 24-hour Red/Blue Lines) being invisible in Late/Overnight stats — routes whose early-morning trips are coded in plain 0-23h notation rather than GTFS's >=24:00 extended notation are now correctly picked up
- Fixed an overnight-only route (e.g. TTC's Blue Night Network) still showing on the map under an unrelated period's frequency filter (e.g. Midday) — a PMTiles encoding quirk was dropping the "no service this period" signal before it reached the map
- Fixed a malformed "Recently viewed" search entry (raw internal route key shown instead of a route name) that could persist in your browser from an older build — now cleaned up automatically on load
- Fixed TheBus (Honolulu) 1/1L and GoRaleigh 11/11L being wrongly combined into one route's frequency — they're separate routes ("L" isn't always a branch letter), not the same GRTC-style trunk-and-branch pattern this check is designed for

## [3.2.14] - 2026-07-31

- Fixed routes showing up under a frequency filter when only one direction actually met it (Kingston 701 and others) — the filter now requires every direction to qualify, not just the fastest one
- "Hide irregular routes" now also hides a route whose *other* direction has no sustained service at all, like a peak-only commuter route (Halifax 330) — data populates on the next full weekly refresh
- Fixed routes with entirely overnight-only service (e.g. TTC's Blue Night Network) being silently dropped from processing rather than just missing a flag — data populates on the next full weekly refresh

## [3.2.13] - 2026-07-30

- Live and History are now beta-only — both cover too few agencies with no scaling plan yet to belong in production nav
- Corridors is now properly gated (previously unguarded on main aside from a CSS bug hiding its panel)
- Fixed the info panel still advertising Live/History agency counts even when both are hidden

## [3.2.12] - 2026-07-29

- Fixed intermittent data-loading failures (503s) across the app — switched from R2's rate-limited public dev URL to a proper custom domain

## [3.2.11] - 2026-07-29

- History eligibility now recognizes covered schedule years without storing duplicate unchanged route snapshots, allowing well-documented timelines such as Sacramento’s to appear.
- Fixed routes showing consistent frequency for a time period they barely run in ([#299](https://github.com/Civic-Minds/Atlas/issues/299))
- Fixed the "report an issue" data dump wrongly claiming "no scheduled service" for periods where the pipeline simply didn't compute a value ([#298](https://github.com/Civic-Minds/Atlas/issues/298))
- Fixed the "report an issue" data dump silently dropping a branch with real headway data when its headsign is missing ([#300](https://github.com/Civic-Minds/Atlas/issues/300))
- Fixed Transit Windsor's 1A and 1C wrongly displayed as branches of one route — they're separate routes that only share a short downtown segment ([#294](https://github.com/Civic-Minds/Atlas/issues/294))

## [3.2.10] - 2026-07-27

- Fixed the weekly GTFS refresh Action crashing on transient R2 network timeouts instead of retrying ([#293](https://github.com/Civic-Minds/Atlas/issues/293))
- Frequency sparkline bars now show their real time range on hover (each bar is a 90-minute window, not a strict clock hour)
- Fixed hourly frequency values blending into a neighboring hour's service pattern when the hour already had enough departures to stand on its own ([#282](https://github.com/Civic-Minds/Atlas/issues/282))
- Fixed stop-card frequency disappearing for routes with real all-day service that falls outside the midday/PM-peak windows ([#279](https://github.com/Civic-Minds/Atlas/issues/279))
- Fixed headway/frequency values overstating the gap (showing worse frequency than scheduled) in windows with an even number of departures ([#280](https://github.com/Civic-Minds/Atlas/issues/280))
- Stop cards now use the same back control as Live cards ([#239](https://github.com/Civic-Minds/Atlas/issues/239))
- Selected routes now explain when they remain visible outside the active frequency filter ([#270](https://github.com/Civic-Minds/Atlas/issues/270))
- Seattle Streetcar processing now filters the King County multi-agency feed to Seattle routes and publishes them in PMTiles ([#214](https://github.com/Civic-Minds/Atlas/issues/214))
- Refreshed CTA and Laketran schedule artifacts and rebuilt the live PMTiles archive after the explicit no-service fix ([#274](https://github.com/Civic-Minds/Atlas/issues/274))
- The shared trunk section of a multi-branch route now shows a real combined frequency instead of just copying its fastest branch's number
- Rarely-running branches no longer make a route's shared trunk section look more frequent than it actually is
- Drop-off-only branches are correctly excluded from a route's shared trunk frequency, even on feeds with inconsistent service-tier data
- Hovering a route's shared trunk frequency now highlights which branches are actually contributing to it on the map
- Notices on a selected but filtered-out route now appear in the same place as other route-card notices, instead of a one-off spot
- Sparkline bars for a multi-branch route now color-code each destination so you can tell them apart
- Hovering an hour on the sparkline now updates each branch's frequency shown below it
- Route labels now keep an agency's own capitalization (e.g. "GoTriangle") instead of flattening it
- Long sparkline hover details no longer get cut off inside the route card

## [3.2.9] - 2026-07-24

- Reporting a problem no longer shows blank technical fields to fill in — maintainers add those during triage instead
- Madison routes D, R, and E now show their real scheduled frequency to each destination — they were showing one shared trunk average instead
- Copied issue reports now include the frequency shown on screen and how fresh the feed data is, kept short enough to fit in a GitHub link
- Copied issue reports now paste over GitHub's placeholder text cleanly instead of leaving formatting artifacts behind
- Copied issue reports now show only the evidence for the time period you're viewing, not every raw metric on the route
- Sparkline hover tooltips no longer get cut off by the edge of the route card
- Copied issue reports no longer repeat the summary text twice when pasted into GitHub
- Nearby stop connections now show straight-line distance instead of an implied walking time that wasn't actually accurate
- Fixed a flicker when hovering over a destination on the route card
- Stops that are really the same hub (like a station with multiple platforms) are grouped together more reliably now, and load faster
- The map now shows one marker per transit hub instead of a cluster of overlapping stop dots when zoomed out
- Searching for a stop that's part of a larger hub now returns one combined result with all its routes, instead of several near-duplicate entries
- Stop cards no longer suggest walking to a route you could already board directly
- Patched a high-severity security vulnerability in a dependency (linkify-it) ([#275](https://github.com/Civic-Minds/Atlas/issues/275))
- Period filters now keep routes with explicit no-service periods off the map.
- History agency cards now match other cards by omitting the standalone close button.
- History now retains current route data when an agency changes route IDs between archived and current GTFS.
- PMTiles rebuilds now skip unpublished pending agencies before attempting artifact fetches.
- Refreshed Akron and GCRTA route data so current clockface schedules and clickable route geometry stay in sync.
- Hovering a direction on a selected route no longer repeatedly refits the map, eliminating the resulting jitter and redraw loop.
- Search results now resolve legacy composite route keys to the loaded agency, so selecting a route consistently opens its card.
- Rail replacement bus routes now carry an explicit “Rail replacement bus” note in agency cards while remaining correctly classified as buses.
- GCRTA’s Waterfront Line now appears under LRT instead of Streetcar, matching the route’s rail service.
- History route charts now use the same ordered snapshots as their lists, so plotted headways and change indicators stay attached to the correct dates.
- Route focus now dims the surrounding network consistently in History and Frequency while keeping the selected line prominent.
- History’s time control is vertically aligned and exiting History uses a direct navigation link so the mode can reset cleanly.
- Reduced the shared desktop search width so the header fits more naturally across view sizes.
- Fixed History route rows becoming unclickable after an agency was selected.
- History compilation now anchors current route snapshots to the public Atlas artifact, so redesigned routes and unchanged current service do not disappear from the timeline.
- History route timelines now show the newest archived snapshot first and identify when the archive is older than current service.
- History now opens directly on the eligible agency in the current city so its time scrubber is immediately available.
- Show Live and History navigation only when the current map view contains an agency that supports those features.
- Active-period agency counts no longer include routes with explicit no-service data just because their all-day frequency qualifies.
- GCRTA route labels now preserve agency capitalization such as HealthLine and MetroHealth.
- Added report buttons to route, stop, and agency cards with prefilled GitHub issue context.
- Route reports now include the agency and route name in their prefilled issue title.
- Selected routes now explain when they have no scheduled service during the active period.
- Constrained the desktop search bar to a wider fixed range so it stays readable without expanding across the header.
- Matched agency cards to the search bar width for consistent panel alignment.
- Fixed search results using a different width than the search bar.

## [3.2.8] - 2026-07-20

- **Fixed the app feeling slow/laggy on every load, even before touching Corridors**: Corridors stays mounted in the background so switching apps is instant, but its stop-search index was loading unconditionally on first page load — an unthrottled fetch of every single agency's stops file (800+ requests) firing at once, competing with the visible Frequency map for network and CPU the whole time it was still rendering. Now deferred until Corridors is actually opened.
- **Fixed routes showing a stuck/stale frequency at their terminus** ([#263](https://github.com/Civic-Minds/Atlas/issues/263)): a sparse branch's own headway (computed from however few trips run that day, with no minimum sample size) could get ratcheted in over a more accurate, better terminal-specific number and never get corrected — e.g. a Rennes Sunday route showing "every 121 min" when every stop, including the terminus, actually ran every 60 min. That ratchet exists to stop a shared terminal's combined frequency from falsely improving a branch's real number, so it now only applies (a) when the branch's own number is backed by enough trips to trust, and (b) when there's an actual branch for it to protect in the first place — a route where every stop shows the same frequency has no trunk/branch split, so the ratchet was misfiring there regardless of trip count. Confirmed across Rennes, Lyon, and several France candidates during this fix, including a case (villeneuve-sur-lot) that confirms the protection still works correctly when a route genuinely does branch.
- **Audited the remaining 92 dry-run France candidates for the first time**: none had been individually reviewed before (only the 5 real-staged cities had). All 117 flagged shape anomalies were already auto-resolved by existing detectors (80 truncated-at-parse, 33 auto-repaired-and-verified, 5 known hardcoded fixes) — no action needed there. Found and fixed 17 real near-duplicate-headsign cases across TBM (Bordeaux, 17 across two feed snapshots), SETRAM (le Mans), Izilo (Lorient), and Qub (Quimper): each feed publishes both an ALL-CAPS/no-accent stop code and a properly-cased display name for the same destination on different trips, which was splitting headway counts across two list entries per destination instead of counting them together. Also confirmed 2 flagged pairs are NOT duplicates and left them alone: Orléans' "Quai C/D/E" are different real platforms, and Saint-Nazaire's "Redon"/"Besné" are different real origin towns.
- **Live mode is available on phones**: the Live control was desktop-only (`hidden` below `sm`); it now shows in the header on small screens too.
- **Map/stop selection at a hub stays consistent**: Frequency map filter and stop card now share one stop-hub expansion helper (same-name + 120 m proximity), so sibling routes at a transfer station cannot disagree between the map and the card.
- **Share URLs are less likely to drop params**: day, route, stop, headway, period, and map center all merge through one `syncUrlParams` helper that re-reads the live query string before writing.
- **Error recovery actually remounts the broken view**: Retry on the map ErrorBoundary bumps a key so React remounts children instead of clearing the error flag alone.
- **Overlapping calendar.txt service periods no longer double headways when calendar_dates cancels one**: French-style exports (confirmed on TAG Grenoble Tram A) that publish two concurrent weekday blocks and remove the superseded one via `exception_type=2` now drop the cancelled service on the reference day, so headways stay at the real interval instead of ~half.
- **Broken GTFS feeds fail closed during process (soft-skip on weekly refresh)**: structural validation runs after parse; `npm run process` aborts on errors unless `--force`, and refresh leaves feed metadata alone when validation fails so a bad zip is not treated as published.
- **Empty pipeline output no longer marks a feed as freshly refreshed**: a 0-feature result used to stamp `lastFeedExpiry` / `lastRefreshedAt`, so skip-if-unchanged could permanently ignore a flex/microtransit extract that later gains real routes.
- **Live map tooltips no longer inject raw GTFS-RT text as HTML**: vehicle headsigns/route labels and history stop cards escape feed strings before `innerHTML`, so a malicious or malformed feed string cannot run as markup in the browser.
- **Live API routes refuse parked and unkeyed agencies**: proxy and archive endpoints now match the UI eligibility rules (and require configured API keys before calling key-gated upstreams), so inactive configs like LA Metro cannot burn third-party quotas via the public API.
- **All live API routes share rate limiting**: stop, adherence, and legacy gtfs-rt proxies now enforce the same per-IP budget as vehicles/history; expensive snapshot/replay/history paths use a tighter limit. (Still process-local on Vercel — not a distributed edge limit.)
- **Live snapshot/replay errors no longer leak infrastructure detail**: clients get a generic unavailable message instead of raw R2/AWS error text.
- **Live polling no longer rebuilds the map every 15 seconds when nothing moved**: vehicle polls skip React and deck updates when positions/status are unchanged, so idle Live views stay smooth.
- **Deck.gl loads only when Live is used**: Frequency Map no longer pays the deck bundle cost on first paint; the overlay attaches on demand when vehicle markers are needed.
- **Wide pans drop far agency GeoJSON from memory**: React keeps at most ~24 agency layers (viewport + search pinned first); IDB still caches data so re-entering an area is fast.
- **Map pan/zoom stays smoother under load**: route-count badges and search ranking use deferred viewport bounds and a cached bbox check instead of re-scanning every shape vertex on each move, and the map canvas skips re-renders when only the sidebar/stats update. Agency layers stamp `agencySlug` once so feature lists stop re-cloning geometry.
- **Reprocessed Nice under its corrected `nice-fr` slug in the atlas-staging dress-rehearsal bucket**: the earlier staging upload was still keyed as `nice`, colliding with the unrelated live NICE Bus (Nassau, NY) slug fixed earlier. Reprocessed for real into atlas-staging (isolated from production) under `nice-fr` and removed the stale `nice-*` staging keys. Also confirms the "Lei Feirrièro"/"Leï Feirriero" headsign fix resolves cleanly end-to-end — `route-report` now shows 0 near-duplicate headsigns for this agency.
- **Selected-route mode keeps the rest of the network readable**: other lines were dimmed to ~15% opacity (looked hidden but stayed clickable). Now ~32% / slightly thicker so context stays visible and click-to-switch is obvious — still focused, not fully hidden.
- **Selecting a route no longer zooms so the line hides under the route card**: fit-bounds used even padding; the card sits on the left so the west end of long routes was covered. Pads the left more, matching live-vehicles selection.
- **Staging R2 support**: `ATLAS_ENV=staging` + `.env.staging` target a shared `atlas-staging` bucket for full process/PMTiles dress rehearsals without touching production. Country-launch gate only blocks the live `atlas` bucket.
- **France expansion grew to ~142 dry-run candidate cities across four batches this cycle**: major metros (Lyon, Marseille, Toulouse, Nice, Cannes, Limoges, …) and a wide mid-size sweep across every métropole région, then two more speedrun batches (Cherbourg, Chamonix, Albi, Angoulême, Montauban, Arcachon, … and Bourg-en-Bresse area, Narbonne, Sète, Haguenau, La Roche-sur-Yon, Dreux, …). Every feed dry-run validated with route LineStrings near the claimed city; still fully `hiddenInProduction` / `pmtilesPending` until a deliberate country launch — zero R2 writes.
- **Fixed agency-name display collisions from the France batch**: Citibus (Lubbock/Narbonne), TAC (Annemasse/Charleville-Mézières), and TUB (Saint-Brieuc/Bergerac) are genuine same-brand coincidences (verified against each network's real name), not a bug — added to the documented shared-acronym allow-list alongside CAT/GET/TCAT/etc.
- **Fixed a real slug collision that had silently overwritten a live agency's config**: the France batch's "Nice" candidate was written to `config/agencies/nice.json`, the same slug already used by Nassau Inter-County Express (NICE Bus, Long Island NY) — a real, already-live agency, whose config was fully replaced in-place. Production R2 data was unaffected (only the git-side config changed), but merging as-is would have deleted a live agency on the next index rebuild. Restored NICE Bus's config and moved the French candidate to a new `nice-fr` slug, matching the existing `springfield-mo`-style disambiguation convention. Checked all 142 France candidate slugs against the full existing registry — this was the only collision.
- **`route-report --live` was overcounting its own flag total**: leftover local dry-run shape-anomaly files inflated the printed total even though `--live` mode already correctly hides that category's detail (it's dry-run-only data). Total now matches what's actually shown.
- **Vetted the France batch's real-processed staging data (Lyon, Metz, Nice, Rennes, Toulouse) against `route-report`'s 36 flags for the first time**: ~26 confirmed legitimate trunk/branch short-turn patterns (verified via opposite-direction sanity checks and per-stop breakpoint analysis). Fixed 2 real headsign bugs: Lyon ZI8's un-accented "Parc des Lumieres" variant carried no real trip data (0 stops, an orphaned duplicate of "Parc des Lumières 1"), and Nice 69's "Leï Feirriero"/"Lei Feirrièro" split the same destination across two inconsistent accent transcriptions in the source feed. Both now merge into one canonical headsign. A recurring signature among the remaining flags (flat per-stop headway contradicted by a higher reported terminal headway) turned out to be issue #263, fixed separately above.
- **Route titles with 3+ termini no longer cut off mid-word**: STAR (Rennes) route 12's title overflowed its 2-line clamp and got cut off as "...↔ Rennes (La..." — a route with a middle via-point (e.g. "A ↔ Via-point ↔ B") now shows just the through-route's first and last terminus in the title, matching how it's shown everywhere else the route is listed. The full stop-by-stop path is still on the map itself ([#250](https://github.com/Civic-Minds/Atlas/issues/250)).
- **Pipeline hard-blocks accidental R2 publishes for unlaunched countries**: `npm run process`, `npm run build-pmtiles-incremental`, and `npm run refresh` now refuse (or skip, for batch refresh) live writes when the target country still has zero production-visible agencies — France and Mexico today. Override only with explicit `--i-am-launching-country` after maintainer approval. Stops the "forgot `--dry-run` / cited Metz as precedent" failure mode that already put Metz on R2 unapproved.
- **Route cards no longer drop a direction that has real service**: STAR (Rennes) route 77 showed only "to Pacé" with no return-direction row, despite 560 real weekday trips running the other way. The short-turn exclusion logic used raw shape point count as a proxy for a shape's real length, and separately assumed a shorter shape always means a rarer one — both broke down here: a rarely-used 18-trip detour shape was both the most densely-digitized (561 points) and, by real geographic distance, genuinely the longest, so it won as "the" analysis shape while excluding the shape 97% of trips actually used. Now measures real distance instead of point count, and falls back to trip volume whenever the length-based pick covers less than half of all trips ([#249](https://github.com/Civic-Minds/Atlas/issues/249)).
- **"Near You" panel no longer overlaps the zoom/geolocate controls**: it sat at a fixed 72px from the bottom, which only cleared the geolocate button and actually overlapped the stacked zoom in/out buttons by about half their height. Repositioned above the whole control cluster.
- **Niagara Transit routes 104/105/109 no longer show a mismatched-color line segment**: each route's map line showed part of its length in a much-higher-frequency tier color than its own card (e.g. route 105's card said "every 60 min" for both directions, but the line rendered a segment in the ≤15 min color, in one case as a fragment fully disconnected from the rest of the route). Root cause was the same stale-data pattern as GO Transit below — `minStopHeadway` was frozen at 2 min in production from before an existing branch/shared-stop fix landed, and the map's line-color expression trusts `minStopHeadway` over the route's own headway. Forced a fresh reprocess; no code change needed ([#252](https://github.com/Civic-Minds/Atlas/issues/252)).
- **GO Transit 41 headways corrected to real clockface intervals**: "to Square One" showed a blended 17 min against a real 30, and "to Centennial College" showed 13 against irregular actual service — production data was stale, generated before an existing pipeline fix for GO's per-calendar-date service_id pattern had been applied to this agency. Forced a fresh reprocess; no code change needed ([#251](https://github.com/Civic-Minds/Atlas/issues/251)).
- **Fixed a class of doubled-frequency headway bugs from overlapping calendar.txt periods**: TAG (Grenoble) Tram A showed "every 5 min" when the real service runs every 10 — confirmed against raw trip/stop data that two overlapping weekday `calendar.txt` service periods were both being counted, even though `calendar_dates.txt` explicitly cancels one of them (exception_type 2) for nearly every real date in the overlap. The pipeline only ever applied `calendar_dates.txt` overrides to services with no `calendar.txt` entry at all, so a cancelled-but-still-calendar.txt-listed service kept merging its trips into the count, doubling apparent departures. Sequential schedule exports with this exact overlapping-then-superseded pattern are common in French feeds, so this likely affected other agencies too, not just Grenoble.
- **French headsigns starting with "Le" no longer get shouted**: TBM (Bordeaux) Tram A showed "to LE Haillan Rostand" — GO Transit's 2-char line codes (LW/LE/KI/MI/BR) were force-uppercased anywhere they appeared as a whole word, which collided with the French article "Le" in place names (Le Haillan, and likely other "Le ..." places on French feeds generally). The line codes are still uppercased correctly as a standalone route label ("LW — Lakeshore West"); only the mid-sentence substitution — which no real GO Transit name actually needed — was removed.
- **The zoom-in dead end now orients instead of just blocking**: clicking overlapping stops/routes while too zoomed out to disambiguate used to show a bare "Zoom in to choose a route/stop" pill. Now names the place being zoomed into (e.g. "Rennes, France") alongside the hint, derived from whichever agency's coverage area contains the click — no reverse geocoding needed. ([#213](https://github.com/Civic-Minds/Atlas/issues/213))
- **Removed the duplicate centered "Loading transit networks" card**: the map already had a small, non-intrusive loading badge in the bottom-right corner showing live progress (`X/Y networks`) — the dead-center overlay with a blur backdrop was a second indicator for the exact same state, and a much more intrusive one.
- **Search dropdown no longer overlaps an already-open agency card**: route/stop/live cards already yielded to an active search, but the agency card independently reimplemented the same "hide while searching" check and missed it — the kind of drift that's caused this same overlap bug more than once. All four now share one `searchOverlayHidesPanel()` check instead of each hand-rolling its own.
- **Route names with a raw `<>` separator now render as `↔`**: some French feeds (e.g. Divia/Dijon) encode bidirectional termini in `route_long_name` as literal `<>` ("Longvic <> Toison D'or"); displayed as a proper arrow everywhere route labels appear.
- **Searching a city name now surfaces its transit agency first**: "los ang" led with a Santa Clarita route and dozens of unrelated stops that just happened to contain "Los Angeles" in their name, with LA Metro itself buried after all of them. Agencies whose primary service city matches the query now rank first.
- **Route Report's interleaved-sub-path shape-corruption check now auto-repairs instead of just flagging**: excises the interleaved detour and bridges the gap directly, self-verifying the result before shipping it — falls back to the original flagged-but-unrepaired points if the fix doesn't fully resolve it. Validated against all 17 known real cases across Nancy Réseau Stan, TBM Bordeaux, and STAR Rennes. Distinct from the duplicate-sequence pattern already caught (Guadalajara, #219/#244). See #246.
- **Fixed a false-positive in that same shape-corruption check**: the first version flagged any implausibly-long segment relative to a shape's median point spacing, which misfired heavily on densely-sampled feeds (e.g. Rennes: flagged 88% of shapes, all false positives — a long-but-straight segment across a bridge or open area is 8x+ a ~11m median without being corrupt). Now also requires the flagged segment's direction to reverse sharply (>100°) relative to the path's incoming bearing, since real corruption showed a ~174° reversal while every false positive stayed under 34°.
- **Fixed a second false-positive class, found by validating the detector against live Canada/US agencies (TTC, WMATA, TransLink) before trusting it broadly**: a near-duplicate point (two points ~10cm apart, common where a feed snaps a shape point to a stop location) makes the incoming bearing calculation meaningless, misread as a sharp reversal. Now requires the incoming segment to be at least 2m before trusting its bearing.
- **Fixed 5 more Nancy Réseau Stan isolated-point shape corruptions** (routes T2 and Corol variants), found via a full sweep for the same single-misplaced-point pattern the general detector can't safely catch — kept as an explicit, narrowly-scoped exception list rather than a general rule, since a broader heuristic came within ~3 points of misfiring on a real TTC terminus loop. One of these (STAN-67$16) needed two adjacent points removed, not one, to fully close the visible gap. Four other sweep candidates matched the noise signature instead and were left alone.
- **Right-click the map for a small menu**: copy a URL pointing at that exact spot, or jump straight to filing a GitHub issue pre-filled with the location and tagged `user-reported` — both skip having to recenter the map and manually copy coordinates first.
- **Fixed the local dry-run agency-data preview added in 3.2.6 — it never actually worked.** Its URL match was missing an `atlas/` path segment that's always present in the real request path (`R2_PUBLIC_URL` resolves to a same-origin `/atlas-data` proxy in dev, and route/stop URLs are always built as `<R2_PUBLIC_URL>/atlas/<slug>....json`), so every dry-run preview silently fell through to the real R2 proxy instead — a 404 for any not-yet-published agency, showing as 0 routes/0% coverage on the map with no route card on click, even though the map tiles themselves rendered fine from the separate PMTiles preview.
- **A direct link to a specific agency's route/stop now defaults to that agency's own current time of day, not the viewer's browser clock**: opening a UK or Mexico agency from Toronto at 11pm local no longer lands on "late/overnight" just because it's late where the viewer happens to be. Requires the agency's timezone, newly captured from GTFS `agency.txt` during processing — existing agencies fall back to the old (local-clock) behavior until they're next reprocessed.

## [3.2.7] - 2026-07-18

- **San Francisco's transit agency now displays as "Muni" instead of "SFMTA"**: SFMTA is the government agency name; Muni is the service brand riders actually use. The shortening logic previously preferred the bare acronym over any compound brand code — now it prefers "Muni" specifically when the name says so, consistent with the "callsign riders actually use" rule already used for BART and AC Transit.

## [3.2.6] - 2026-07-18

- **Local preview now covers a candidate agency's route/stop data, not just its map tiles**: the dev server serves an agency's `--dry-run` process output for any `/atlas-data/<slug>*.json` request when a matching local preview file exists, instead of proxying to R2 — so a brand-new agency's search results, sidebar route cards, and route data all work locally before anything is ever uploaded. Same override-if-present, fall-through-otherwise behavior as the existing PMTiles preview.
- **Route Report QA tool**: `npm run route-report -- <slug>` prints a route × direction × day frequency table for a processed agency and flags three patterns that have each caused a real published bug before: a terminal headway far above the best headway anywhere on the route (Niagara 301, #241), near-duplicate headsigns on the same route+direction (Niagara typo, #242), and shapes that needed truncation/de-interleaving during parsing (Guadalajara, #219/#244). Reads a `--dry-run` process preview by default so a new feed can be checked before it's ever published; `--live` checks an already-published agency instead. Shape-anomaly tracking is new plumbing added to the parser itself (`shapeAnomalies` on `GtfsData`), not just the report script.
- **Visually preview a new agency's map tiles locally, before any R2 write**: the local dev server now serves a dry-run-built `atlas.pmtiles` (from `npm run build-pmtiles-incremental -- <slug> --dry-run`) when copied to a well-known path, instead of proxying to production R2 — so a not-yet-published agency's routes render on the real map for a real look before ever going live. Falls back to normal behavior automatically when no preview file is present.
- **Local dry-run mode for processing a new agency**: `npm run process -- <feed> <slug> ... --dry-run` runs the real pipeline but writes output to `tmp/process-preview/<slug>/` on local disk instead of R2, with no repo files touched — lets a new or unfamiliar feed be inspected (shapes, route counts, headsigns) before publishing. No R2 credentials needed. Formalizes the ad-hoc verification scripts that caught Guadalajara's and Metz's data issues this cycle into an actual documented step.
- **Wide-area map loading no longer leaves a partial-size canvas visible**: the map now tracks viewport resizing and shows a clear loading state while the first transit networks arrive.
- **Wide-area map loads now prioritize nearby networks and limit concurrent parsing** so low-zoom views become usable sooner without dropping any eventual agency coverage.
- **Incremental PMTiles build**: Added `npm run build-pmtiles-incremental -- <slug> [--dry-run]` to add a single new, geographically isolated agency (e.g. Metz, France) into the deployed `atlas.pmtiles` without a full ~467-agency rebuild. Refuses with a clear error if the agency is already published or its bbox overlaps any existing agency (would corrupt the stops layer's density-based tile decisions) — see `docs/ADDING_AGENCIES.md` § Incremental PMTiles Build.
- **Mi Transporte (Guadalajara) T14B_r1: fixed the deeper shape corruption**: unlike T14B_r2's single bad coordinate jump (already fixed), T14B_r1 had two entire physical paths concatenated under one `shape_id` with colliding, duplicated `shape_pt_sequence` numbers — sorting by sequence alone interleaved both paths into a zigzag. Duplicate sequence numbers now resolve by keeping whichever candidate point is spatially nearest the previously-selected point, so the shape stays on one continuous path. Both T14B shapes now correctly resolve to the same physical corridor traversed in opposite directions ([#244](https://github.com/Civic-Minds/Atlas/issues/244)).
- **Niagara Transit 301/401: Hospital stop no longer shows misleadingly high frequency**: NRT's feed doesn't consistently use direction to mean outbound vs. inbound — one direction bucket mixed a Port Dalhousie-bound trip with an unrelated Downtown-bound trip under the same generic headsign, so a bus finishing one run and a different bus departing a few minutes later were counted as combined 6-minute service on a route that actually runs every 30 minutes. Per-stop frequency now scopes to each route feature's own shape instead of pooling by headsign alone, which also fixed the same pattern on several other NRT routes.
- **Niagara Transit 301: removed a phantom "Port Dalhousie" row that never actually went there**: a real short-turn trip was mislabeled with a headsign copy-pasted from the full route (missing one space), so it showed as a near-duplicate westbound destination alongside the genuine Port Dalhousie service. It now shows its real destination instead.
- **Restored missing YRT trip-lookup data**: `atlas/yrt-trips.json` had silently failed to publish during a past refresh, so York Region Transit's live vehicles had no direction/destination data to fall back on. Re-published via a forced refresh ([#230](https://github.com/Civic-Minds/Atlas/issues/230)).
- **Mexico coverage hidden from production until validated**: Mi Transporte (Guadalajara) was visible to real users while known data-quality issues in its coverage are still being fixed. Now hidden from the public build (and the external agency directory other tools consume) while remaining visible in local development for QA ([#222](https://github.com/Civic-Minds/Atlas/issues/222)).
- **Corrupted shapes.txt jumps no longer render as straight lines across the map**: a shape with one badly corrupted coordinate pair — confirmed on Mi Transporte (Guadalajara) route T14B, a ~16.7km jump on an otherwise ~50m-spaced shape — used to draw a long straight artifact across unrelated parts of the city. Shapes are now truncated at the first such implausible, unambiguous jump rather than rendered whole (#219 partial fix — a second, more deeply corrupted T14B shape variant with interleaved duplicate point sequences still needs its own follow-up).
- **Route cards no longer mislabel every route as "limited service" during an agency's overnight hours**: a route with no service data for whichever period happened to be selected was treated the same as a genuinely short-window/peak-only route. This wasn't agency-specific — any route without 24/7 service, viewed during its own no-service hours, was affected everywhere, not just on the agency (Mi Transporte) where it was first noticed. Routes with no service in the selected period now correctly show nothing for that period instead of a misleading "limited service" label ([#227](https://github.com/Civic-Minds/Atlas/issues/227)).
- **Frequency-filtered map lines now use the same headway metric for color and visibility**: routes that qualify through effective service data no longer retain a misleading slower tier color.
- **Live control now uses the same light selected state as the rest of the interface**: the active pill no longer becomes a heavy dark block.
- **Live vehicle markers are less dominant at city scale**: smaller dots and lighter outlines keep clusters readable without losing hover targets or selected-vehicle emphasis.
- **Live and map-selection panels no longer overlap**: opening a selected route, stop, or agency card temporarily yields the Live overview panel's space.
- **Shared panel rows now have one source of truth**: search and Live browsing lists use the same section-divider and whitespace treatment, while card-style rows can explicitly use the shared spaced variant instead of copying one-off Tailwind overrides.
- **Agency selections now open their cards in Live mode**: choosing an agency from the agency browser no longer closes the panel without showing the result.
- **Sidebar panels now sit 12px below the search bar**: static and Live panels share the same tighter vertical rhythm.
- **Live mode now filters the map to live-configured routes**: non-live static routes no longer clutter the live vehicle view, while live routes remain clickable.
- **Local Live stop cards now receive realtime arrivals**: the dev API registers the stop-departure endpoint instead of silently falling back to static schedule times.
- **Live stop clicks now open the normal departure card**: upcoming departures remain accessible without restoring the entire Frequency Map interface.
- **Live map overviews are readable again**: vehicle route-number labels appear after selecting a route instead of overlapping across the entire city.
- **Routes remain clickable while Live Vehicles is open**: the normal route layers stay visible beneath live vehicle markers so users can open route details from the map.
- **Live route cards now follow the static route-card layout**: destinations and route identity lead the card, with vehicle status and speed treated as supporting live details.
- **Live vehicle directions now fill from static route shapes when feeds omit them**: TTC, Edmonton, and Halifax vehicles can show a destination or direction when their realtime metadata is incomplete, while ambiguous matches remain unlabeled.
- **Live rail coverage prepared for SF Muni and LA Metro**: added vehicles-only polling for Muni Metro and all six current LA Metro rail lines, with each provider's route filtering and API-key contract.
- **Fixed reference-date detection for feeds with recurring multi-year holiday exceptions**: Emery Go-Round had real, current shape data but published zero routes. The reference-date heuristic's calendarDates sanity-check treats a tight cluster of exception dates as the true service window (the Foothill Transit pattern) — but Emery Go-Round's calendar_dates.txt recorded the same Dec 24/31 holiday closure across three separate years, and averaging across a 3-year span landed the "reference date" a full year in the past, excluding every active trip. The override now only applies when the exception dates themselves span under a year.
- **Searching a city name now actually moves the map**: Typing a place like "Denver" found matching agencies/routes/stops but the map never moved. Root cause: the fly-to only fired when the query uniquely matched exactly one agency, which silently fails for any city served by more than one operator (Denver alone has RTD Denver and Bustang). Search now checks for an exact city-name match first, independent of how many agencies serve it, so the map reliably flies to a typed place.
- **Fixed 5 agencies pointing at completely wrong GTFS feeds**: The COMET, GreenLink, CARTA (Chattanooga), Sun Tran, and YCAT had the wrong Mobility Database feed ID configured — each was actually downloading and publishing a different, unrelated agency's data (Bay Area shuttle systems, Flagstaff's NAIPTA, and a Paso Robles, CA operator). Corrected each `feedUrl` to the real agency's current feed, reprocessed, and rebuilt/republished the map tiles.
- **Fixed the map getting stuck on the wrong place while typing a search**: Typing "Bellevue" could fly the map to Belleville, Ontario and leave it there — a mid-typing prefix ("Bellev") was a unique match for the unrelated Belleville Transit, and once the finished word stopped matching anything, the camera just silently stayed put. The fly-to now waits for typing to pause before evaluating, so a fast-typed word no longer gets stuck on an accidental partial match.
- **Removed duplicate Wave Transit entry**: `wave-transit` and `wilmington-nc` were the same real agency (Wilmington, NC) under two slugs. The `wave-transit` entry's feed was stale (last updated Feb 2024) and had essentially no processed stop data; `wilmington-nc` is the healthy, actively-refreshed one and is now the only entry.
- **Agencies and search now know which cities they actually serve, derived from real stop data**: Regional agencies (King County Metro, Sound Transit, SEPTA, WMATA, and 400 others) previously had at most one hand-picked city attached, so searching a city they genuinely serve but weren't tagged with (e.g. "Bellevue" for King County Metro) found nothing. Each agency's stop coordinates are now matched against a North America city gazetteer to derive up to 10 cities it actually serves, ranked by stop density — search matches against the full list, not just the display name. Also caught 5 agencies (COMET, GreenLink, CARTA Chattanooga, Sun Tran, YCAT) whose published stop data was actually a different, unrelated agency's feed — tracked separately for a data fix.
- **Bare/branded agency names now show their city in the agencies list**: Metra, TriMet, WMATA, MARTA, SEPTA, Sound Transit, GoTriangle, and ~45 other agencies with brand-only names (no city or region in the name itself) were indistinguishable from other agencies once grouped only by state/province. Added the existing `"(City)"` name-suffix convention to each, which the agencies list already renders as a subtitle.
- **Abbreviated agency names now keep their place instead of dropping it**: AVTA, GET, MTD, VTA, BART, and other long-legal-name agencies collapsed straight to a bare acronym with no city — losing the disambiguating info entirely (two unrelated agencies both landing on "GET" with nothing to tell them apart). The place buried in the legal name is now recovered and shown alongside the acronym.
- **Agencies list no longer needlessly abbreviates names that fit**: Edmonton Transit Service, Sonoma County Transit, Suffolk County Transit, and a handful of others were collapsing to a bare acronym (ETS, SCT, ...) even though the full name fit the row fine. Now only names that are genuinely too long, or a small set of acronyms more recognizable than their expansion (BART), get shortened.
- **Map tile fetches now retry on rate-limit/server errors**: A single 429 or 5xx from R2 on any map tile request used to fail silently with no retry, which could blank out the whole map until a manual page reload. Now retries with backoff, matching how the backend pipeline already handles this.
- **Fixed two agencies with no routes at all**: Dutchess County Public Transit and Fredericksburg Regional Transit had real, valid GTFS data but published zero route features. Dutchess: the reference-date picker preferred a near-empty 2-trip placeholder block over the real 585-trip dominant service just because it started later. Fredericksburg: route shape selection only considered Monday/Saturday/Sunday, silently dropping the agency's actual Tuesday–Friday-only service. Both now publish real routes (62 and 16 respectively).
- **Routes/coverage badge now fades instead of disappearing instantly** when switching out of the map view (e.g. into Fares).
- **PMTiles coverage check false positives fixed**: The sparse 9-point sampling grid could miss real route geometry for agencies with only a few routes clustered in part of their bbox (confirmed on Laredo, Siskiyou, Lassen — all render correctly on the map, the checker just wasn't looking in the right tiles). Now samples every tile in an agency's bbox up to a cap, instead of fixed corner/edge points.
- **Laredo (El Metro) location data corrected**: `center` was off by over a degree (pointed south of the actual service area) and had no `bbox`, which was also the root cause of the false-positive coverage failure above.
- **Duplicate agency removed**: Grand Valley Transit (Mesa County, CO) was listed twice under different slugs, pointing at the same feed — removed the less complete duplicate.
- **Continent specialty agencies**: Added JFK AirTrain, Staten Island Ferry, NYC Ferry, Roosevelt Island Tramway, Guadalajara Mi Transporte, Cheyenne Transit Program, Rapid Transit System (Rapid City), and Sioux City Transit — NYC water/airport specialties, first Mexico coverage, first Wyoming agency, and Iowa/Nebraska border.
- **Seattle specialty agencies**: Added Seattle Center Monorail and Snoqualmie Valley Transportation (SVT). Seattle Streetcar is configured but still pending — its feed is King County Metro's full multi-agency GTFS and needs agency-scoped filtering the pipeline doesn't support yet ([#214](https://github.com/Civic-Minds/Atlas/issues/214)), so it won't appear on the map until that's built.
- **PMTiles builds**: Retry throttled R2 artifact downloads, refuse incomplete uploads (with an explicit opt-out for agencies still pending their first data publish), and fall back to rclone when Node's large-file R2 transport fails.
- **Map rendering gaps closed**: Rebuilt and republished the map tiles, fixing dozens of agencies (including GTrans, CTA, Metra, MARTA, Metrolink, and most of the LA/Southern California additions) that had correct data in search and the sidebar but drew nothing on the map — the aggregate tile file had gone stale relative to the agency data. A small number of agencies still have real gaps under investigation (tracked separately, not a tile-staleness issue).
- **SoCal secondary agencies**: Added Imperial Valley Transit, Kern Transit, Banning Connect, Beaumont Transit, Corona Cruiser, Thousand Oaks Transit, Simi Valley Transit, Camarillo Area Transit, Basin Transit (Morongo Basin), Needles Area Transit, Arvin Transit, Moorpark City Transit, Valley Express, Laguna Beach Transit, and Taft Area Transit — fills major IE / Imperial / Kern / Ventura / high-desert / OC city gaps outside the big regionals.
- **Southern California coverage**: Added Torrance Transit, Beach Cities Transit, Carson Circuit, and Gold Coast Transit District, repaired Metrolink's missing trip-to-shape links, and expanded SunLine bounds so regional Route 10 appears through San Bernardino.
- **Limited-service route branches**: Keep clustered short-turn schedule gaps out of normal route-card and route-list headways so sparse service is not presented as frequent service.
- **Recent searches**: Picking a route from search results now also saves the query to Recent searches (previously only Recent routes updated), so Recent searches no longer shows a stale, older query after a route pick.
- **PMTiles coverage check**: New `npm run verify-pmtiles-coverage` compares every agency in `index.json` against the deployed PMTiles and fails loudly on any agency with zero route features rendered — catches a `build-pmtiles`/upload step that was silently skipped (confirmed 43 agencies affected, including GTrans, CTA, Metra, MARTA, and Metrolink, all present in search/sidebar with real data but invisible on the map).
- **Live vehicle API types**: Keep the no-TTC shape fallback typed like the TTC shape map so API typechecking succeeds for all agencies.
- **Live Vehicles resilience**: Bound optional archive, shape, and sidecar lookups so a stalled enrichment request cannot make the live feed endpoint time out.
- **Search typing lag**: Keep the search field on immediate local state and defer full route/stop scans (plus cache geometry bboxes) so keystrokes paint without waiting for multi-agency search work.
- **LA Metro rail**: Ingest the separate Metro Rail GTFS as a supplemental feed so A/B/C/D/E/K lines appear with bus, not bus-only mdb-29.
- **Agency list headways**: Agency card route rows use the same list display cadence as Recent/Suggested (best active-period destination headway across branches), not a filter-oriented min-stop value.
- **Near You / period headways**: When a period summary is explicitly null (no service), stop falling through to raw hourly mins that can be bunching spikes (e.g. "every 2 min" overnight).
- **Route-service metrics**: Keep route lists, nearby/transfer cards, route grouping, stop service, and live scheduled comparisons on the active period’s canonical display cadence instead of stale day, branch, or all-day values.
- **Route suggestion hierarchy**: Reduced stacked dividers in Recent and Suggested routes so section spacing carries more of the grouping.
- **Map selection hint**: Align the zoom-in notice with the bottom map status pills so it reads as part of the same map chrome.
- **Map zoom controls**: Added +/- buttons for zooming the map, since scroll/pinch was the only way to zoom before.
- **TTC streetcar live gap status**: Fixed shape-matching that silently degraded to "no data" on routes with multiple branch/diversion shapes — position projection now interpolates along the nearest segment instead of snapping to the nearest vertex, and picks whichever shape candidate vehicles actually match instead of assuming the longest one.
- **Live Vehicles list dividers**: Vehicle and route rows now use the lighter spacing already applied to the agency picker, instead of a heavy border on every row.
- **Live feed errors**: "Feed unavailable" now shows the actual reason (timed out, unreachable, unreadable data) and which agency, instead of one generic message for everything. A feed that's been down for multiple retries in a row says so instead of implying it'll definitely recover. A partial failure (trip delay data down but positions still working) no longer degrades silently.
- **Recently seen at this stop (TTC)**: The stop card's live section now also shows recently observed passages from GPS position history, alongside the predicted arrivals — "what actually happened" next to "what the feed predicts."
- **Map cursor**: Hovering a clickable stop or route now shows a pointer instead of the default cursor.
- **Map control spacing**: Tightened the gap between the zoom buttons and the locate button to match the spacing already used elsewhere in the same corner.
- **Search suggestions dividers**: "Recent searches" was the only section header with its own trailing divider, so a single recent search read as boxed in between two lines close together. All section dividers now come from the same side (leading, above the next header) and are inset from the panel edges instead of full-width.
- **Recent search text weight**: A recent search query was rendered at the heaviest available weight, heavier than even route codes in the same panel. Brought down a step to match its role as a label, not a code.
- **Agency search results**: Search and the agency card now use the same name/place logic as the agency browse list — a place shows next to the name only when the name doesn't already say it, instead of repeating the same region on every row (searching "California" no longer shows "California" 78 times in a row).
- **Agency name mislabeling**: Any agency whose name contains "Municipal" or "Community" (e.g. Gardena Municipal Bus Lines) was mislabeled "SFMTA" in route search results — a substring check meant to catch San Francisco's "Muni" brand matched "muni" inside unrelated words. Every short bare-acronym check in the same function (VTA, BART, MBTA, and others) had the identical risk and is now fixed the same way, plus "DDOT (Detroit)" and "QLine (Detroit)" no longer both collapse to their shared city name. A regression test now checks all 438 real agencies for this class of bug automatically.

## [3.2.5] - 2026-07-16

- **Live provider compatibility**: Normalize compact archived GTFS-RT records so downstream consumers receive the documented Atlas contract.

## [3.2.4] - 2026-07-15

- **Live replay build compatibility**: Fixed the Node-handler URL parsing type so the replay API builds successfully in Vercel.

## [3.2.3] - 2026-07-15

- **Live provider response handling**: Atlas canary snapshot and replay endpoints now return correctly through Vercel’s Node function interface.

## [3.2.2] - 2026-07-15

- **Feed data-quality review**: Agencies with repeated GTFS problems now get a temporary verification notice when a new feed arrives, without carrying old feed-specific corrections forward.
- **Live provider runtime compatibility**: Fixed canary snapshot and replay APIs failing on Vercel’s Node-style request headers.
- **Live provider response handling**: Updated canary snapshot and replay APIs to write responses through Vercel’s Node function interface.

## [3.2.1] - 2026-07-15

- **Canary live-data contract**: Atlas R2 GTFS-RT snapshots now carry a versioned normalized envelope, and TTC trip updates join the existing canary archive without expanding route coverage. Vehicle snapshots retain operational fields needed by downstream consumers.
- **Canary snapshot API**: Added an R2-backed `/api/live-snapshot` endpoint with versioned records, route filtering, freshness states, and explicit unavailable responses for downstream consumers.
- **Canary snapshot lookup**: Paginated live R2 listings so the latest snapshot remains discoverable after a high-volume day.
- **Canary replay API**: Added bounded `/api/live-replay` access so downstream consumers can validate the existing cohort against historical Atlas snapshots without private R2 access.
- **Replay pagination**: Added deterministic `offset`/`limit` paging for ranges containing more snapshots than one response.
- **Canary verification command**: Added `npm run verify:live-contract` to check deployed snapshot freshness, schema, and replay availability before coverage expansion.
- Give route search names more room so long route destinations are easier to scan.
- Stack route metadata below the route name so agencies and frequencies remain readable.
- Exclude malformed Niagara 209/216 short-turn records so published route frequencies are not overstated.
- Link corrected-data explanations to their technical GitHub issue for deeper context.
- Keep Niagara’s daytime and nighttime route numbers separate so their frequencies are not combined.
- Scope stop-level headways to each route branch so shared stops do not make routes appear more frequent than scheduled.
### Fixed
- **Live vehicle feed**: Restored the Live map on Vercel by handling its Node-style request headers in the serverless API.
- **Live agency picker**: Replaced heavy row dividers with lighter spacing so the coverage list reads as grouped places.
- **Corridors mode**: Restored the From/To station panel so the Corridors header button opens a usable route comparison experience.
- **Stop search results**: Made stop names the primary readable label, moving stop codes and agency metadata below and beside them.
- **Place search navigation**: Agency results now move the map immediately, even while map layers are still initializing.
- **Header controls**: Kept Live and Corridors beside Search as a single left-side group, separate from the Filters controls.
- **Corridors navigation**: Hid the unclear network-analysis mode from primary navigation while preserving the underlying tool for future refinement.
- **Header spacing**: Kept Live immediately beside Search instead of letting the flexible search group push it toward the Filters controls.
- **Search navigation**: Unique city and agency queries now move the map automatically while keeping route and stop results available.
- **Search result layout**: Reduced divider noise and constrained metadata so route and stop results remain readable on narrow screens.
- **Search results redesign**: Unified in-area and elsewhere results into one ranked list, standardized the visible cap at 10, and added a shared Show more results control.

## [3.2.0] - 2026-07-14

### Added
- **Secondary cities batch (+13)**: Sioux Falls SAM, Wilmington Wave, Yakima, Grand Forks CAT, St. George SunTran, Grand Valley Transit, Greeley-Evans GET, Greater Bridgeport Transit, Davenport CitiBus, Bettendorf Transit, Dubuque The Jule, Pocatello Regional Transit, and Albany GA Transit — fills midsize metro holes (incl. first SD coverage).
- **Santa Cruz METRO**: Added 27 routes and 754 stops covering Santa Cruz, Capitola, and Watsonville.

### Fixed
- **Route service metrics**: Route cards, filters, sparklines, shared sections, stop panels, and live scheduled comparisons now project named metrics from one canonical route service summary, preventing conflicting headways across surfaces.
- **Route panel identity consistency**: Agency cards, selected routes, stop panels, nearby routes, and disambiguation now use the shared route-facts identity and display fallbacks.
- **Route identity consistency**: Search, Recent routes, and route suggestions now derive route names, agency identity, and keys from one shared route-facts record.
- **Route search recents**: Selecting a route now records it only in Recent routes, where its shared route metadata provides the name and agency consistently.
- **University / campus-adjacent systems (+10)**: U-M Transit, NCSU Wolfline, Clemson CATbus, CityBus Lafayette, Duke Transit, Streamline (Bozeman), Athens OH, Connect Transit (Bloomington–Normal), DeKalb Public Transit, and Radford Transit — public fixed-route feeds with working GTFS.
- **Frequency audit reproducibility**: The scheduled-frequency audit now accepts a configurable GTFS directory and seed so findings can be rerun consistently.
- **Variant shared sections**: Selecting a lettered route family now highlights only that family’s combined corridor segments on the map.
- **Sparse route sparklines**: Hourly headway points now require three departures, preventing isolated departure clusters from appearing as frequent service.
- **Stop churn visibility**: Weekly refreshes now log agency stop additions, removals, renames, moves, and route-membership changes against the prior snapshot.
- **Branched route sparklines**: Route cards now show labeled, stacked branch contributions when branches combine into more frequent shared-section service.
- **TTC vehicle status**: TTC vehicles now show an observed headway gap instead of “No data” when the feed cannot be joined to scheduled trips.
- **LRT filter parity**: Map rendering now applies the same Minneapolis METRO LRT classification as the sidebar.
- **City search aliases**: Searches now surface agencies by known city names even when the agency's display name is an acronym or legal name without the city.
- **LRT mode classification**: Recognized route_type=0 rail feeds across Calgary, Edmonton, Los Angeles, Phoenix, San Diego, Minneapolis, and Montreal so their rail lines no longer appear as streetcars.
- **Responsive search bar**: The header search field now uses available space in medium-width browser windows instead of staying at a narrow fixed width.
- **Agency mode labels**: Agency cards now distinguish streetcars from virtual LRT routes instead of showing both as “Light Rail.”
- **Headway consistency**: Agency cards and Near You now use the same active-period route headway shown on route cards instead of filter-oriented minimum-stop values.
- **Recent route headways**: Recent routes now matches the active-period headway shown on the route card instead of retaining an all-day value.

## [3.1.1] — 2026-07-13

### Added
- **Security Policy (`SECURITY.md`)**: Added a standard vulnerability disclosure policy pointing to `ryan@ryanisnota.pro`.

### Changed
- **API Rate Limiting**: Added in-memory rate limiting to `/api/live-vehicles` and `/api/history-adherence` serverless endpoints to protect against client hammering and reduce R2/upstream fetch costs.

## [3.1.0] — 2026-07-11

### Added
- **Public agency directory (`atlas/agencies.json`)**: `refresh.ts` now publishes a small read-only agency index (slug, name, region, center, bbox — no `feedUrl`/pipeline-internal fields) alongside the per-agency artifacts. Lets external consumers discover an agency's slug instead of hardcoding a per-agency map (the gap that blocked Transit-Stats#152's "multi-agency for free" plan). New `pipeline/agencyIndex.ts` + 4 unit tests. Staged agencies excluded.
- **TERMS.md**: basic terms of service — acceptable use / anti-scraping clause, and an accurate disclosure that the only location data Atlas ever touches is the optional client-side "locate me" button (never sent to or stored on any server). Self-drafted starting point, not a substitute for legal review.
- **Stop search in main search bar ([#162](https://github.com/Civic-Minds/Atlas/issues/162))**: Users can now search for stops by name or stop code in the main search bar. Typing a stop name or code displays the matching stops in the search panel (grouped by in-area vs elsewhere, showing the serving routes and agency), and selecting a stop flies the map to that stop's location and opens its StopCard.
- **Per-stop metadata export (`atlas/{slug}-stops-meta.json`)**: the pipeline now derives stop-level facts from each feed — routes served (stop_times→trips→routes join) and direction of travel (headsign-prefix majority, asserted only at ≥90% agreement, vetoed by contradicting side-of-street name suffixes) — and publishes them to R2 alongside the existing artifacts. Official stop names are exported verbatim; the file is a read-only facts layer for external consumers (first consumer: Transit Stats stop resolution). New `pipeline/stopsMeta.ts` + 9 unit tests; URL derivable via `getAgencyArtifactUrls().stopsMetaUrl`. This was implemented but never actually published — `atlas/ttc-stops-meta.json` 404'd on R2 until today. Published for real now (9,378 stops, 1.33 MB) via a new scoped one-off (`scripts/publish-stops-meta-only.ts`) that derives and uploads only this artifact from a local GTFS copy, without touching the fresher (July 6) live geojson/route data a full reprocess would have overwritten. Closes Civic-Minds/Atlas#161.
- **Live headway on route cards**: Live route cards now show "Every ~X min · scheduled every Y min" — observed headway computed from gaps between predicted arrivals across all stops, compared against the frequency data for the current day and hour. Answers "is the promised frequency actually being delivered right now?"
- **Per-vehicle speed in Live**: the live API now surfaces GTFS-RT speed (km/h) and per-vehicle timestamps; vehicle rows show current speed. Groundwork for corridor speed analysis.
- **TTC streetcar position archive**: the GTFS-RT archiver Worker now snapshots streetcar positions (id, route, lat/lon, speed, bearing) every minute to R2 (`positions/ttc/`), 30-day retention — sampling must sit well under the ~5-min headway to capture gaps and bunching. Trip-delay archiving stays at 5-minute cadence. Enables "how slow are streetcars, by route and hour" analysis. Protobuf parser extended to decode floats.
- **Lettered route variant grouping**: variant families (GRTC-style 1/1A/1B/1C) are treated as one route — the route card folds all variants' branches into the destinations list and notes the combined frequency on shared sections. Conservative detection: numeric base + single letter, same agency, 2+ members.
- **Streetcar speed analysis script**: `scripts/streetcar-speeds.ts` computes measured commercial speed (stops included) by route and hour from the position archive. First data: 504 King averages 6.7 km/h midafternoon.
- **Measured headway analysis script**: `scripts/streetcar-headways.ts` reconstructs delivered headways (bunching and holes included) by projecting archived positions onto route shapes and timing midpoint crossings per direction.
- **Live arrivals on stop cards**: stops served by live-capable agencies show a "Live at this stop" section — next predicted arrivals plus the current observed gap ("Coming every ~7 min right now") via a new `/api/live-stop` endpoint.
- **Full TTC streetcar network on Live Vehicles**: all 10 streetcar routes (501–512) now show on the Live map via a new `vehiclesOnly` config tier — no anchor-stop curation needed. Delay badges work from the TTC's explicit per-stop delay values. Adherence card and History remain scoped to fully configured routes.
- **Tier 1–2 coverage**: Springfield MO (City Utilities), Evansville METS, Kenosha Area Transit; Brownsville Metro processed to R2. Tier 1–2 backlog exhausted for public GTFS.
- **Fixed-route batch (+24)**: Ben Franklin, Asheville, Bloomington, Athens ACC + UGA, Blacksburg, CATA State College, CyRide/Iowa City/Coralville/CAMBUS, Lawrence–KU, SMTD Springfield IL, Topeka, BARTA, COAST NH, Advance Transit, CCTA/GMT + Marble Valley VT, Bis-Man, Bangor, Brandon MB, Juneau, Annapolis. Fills college-town frequency + VT/NH holes.
- **Northern Canada**: Yellowknife Transit (NWT) and Whitehorse Transit (Yukon).

### Changed
- **Search results polish**: hovering a result spotlights that route on the map (others fade); truncated headers read "showing 10 of N" instead of a bare match count; lettered variant families collapse to one row ("1 · 4 variants") unless a specific variant is typed.
- **Agency card filter split**: drop redundant “Matching your filters” all-caps header — the outside-filters notice is enough.
- **Pittsburgh branding**: Port Authority of Allegheny County → Pittsburgh Regional Transit (PRT); slug unchanged.
- **Browse filter chips**: selected All/Live/History/region chips use a clear dark border + stronger fill (still not solid black pills) so active state is obvious.
- **Browse agency long names**: legal names + brand codes show the short callsign (BART, SFMTA, ETS); remaining long primaries compact via `shortenAgencyName`; full registry name on hover `title`.
- **Shared card notices**: outdated / corrected / outside-filters copy all go through `CardHelpNotice` + style tokens (`CARD_NOTICE`, `CARD_NOTICE_ACTION`, `CARD_NOTICE_FOOTER`, `CARD_NOTICE_INLINE`).
- **Outside-filters routes control**: “N more routes (outside filters)” now matches the schedule help-notice style (sentence case + Show/Hide →) instead of a loud uppercase section label.
- **Agency list label standard**: dark = agency name; light = place/sector only when not already in the name. Acronyms never as secondary (`Edmonton Transit Service (ETS)` → `Edmonton Transit Service`; `BC Transit (Kelowna)` → `BC Transit · Kelowna`). Registry name for Edmonton set to full “Edmonton Transit Service (ETS)”.
- **exo sector labels**: Six Quebec exo feeds no longer share the bare name “exo” — labeled by sector (Trains, La Presqu’île, Sud-Ouest, Le Richelain–Roussillon, Laurentides, Terrebonne-Mascouche) so browse/search can tell them apart.
- **Browse agencies sort**: Region sections and agencies within them are A–Z (was raw `index.json` order, so Ontario always led).
- **Info panel subpage header**: Back is arrow-only; page title sits beside it (not on the button) so “Agencies” reads as the current page, not a back destination. Browse title is “Agencies” not “Data”.
- **Browse agencies chips/badges**: Live/History badges and selected filter chips use subtle grey tokens (`accent-bg` / `bg-btn`) instead of solid near-black pills.
- **Region multi-select**: Browse agencies location chips (province/state) can be multi-selected — e.g. Alberta + British Columbia together. Empty selection still means all regions.
- **Agency list labels**: Browse/filter lists render `Name (qualifier)` as `Name · qualifier` (e.g. `BC Transit · Kelowna`, `MiWay · Mississauga`) so place vs acronym parentheses share one pattern; long legal names collapse to the short brand (BART, SFMTA).
- **Agency list scrollbar**: Browse agencies scrolls only the list — search and filter chips stay fixed so the scrollbar no longer runs beside them.
- **Live Vehicles empty state**: Replaced the dead-end "Zoom in to start tracking" message (and the static city chips) with a clickable list of live-enabled places — clicking one flies the map to that agency and starts tracking immediately.
- **Day filter chip indicator**: Always show the active dot indicator on the Day filter chip to reflect that a day-of-service filter is consistently active (Weekday/Saturday/Sunday).
- **InfoPanel layout**: Restored the "Feedback" header in the Info panel above the "Send feedback" button.
- **Stop card routes resolution ([#163](https://github.com/Civic-Minds/Atlas/issues/163))**: Extracted the routes serving a stop directly from the stop-level properties (`routesByAgency` populated in the single-pass stop scanner) instead of performing a fragile double-scan GeoJSON join over all map-rendering features.
- **MapCanvas split into layer hooks**: corridor, history, and live-vehicle overlay effects extracted to `src/components/Interval/map/` hooks (~360 lines out of MapCanvas); dead marker refs removed.

### Fixed
- **Stop card directions ([#164](https://github.com/Civic-Minds/Atlas/issues/164))**: Derived and stamped stop direction of travel (majority prefix/suffix from stops-meta) onto the exported stops GeoJSON features in the pipeline (`process-core.ts`), and updated the StopCard UI to append the direction suffix to the title (e.g. "Spadina/Dundas — Northbound").
- **Dismiss search panel on outside click ([#138](https://github.com/Civic-Minds/Atlas/issues/138))**: Added a document-wide `mousedown` event listener to blur the search input and dismiss the search results/suggestions dropdown when clicking outside the search bar.
- **Unit tests for stats day-scoping**: Updated the `activeDay` check in `useIntervalStats.ts` stats calculation to allow features with `undefined` day properties (aligning with `passesRouteFilter`), fixing 8 failing stats unit tests.
- **Map filters were silently dead**: MapLibre rejected the routes-layer filter because legacy-syntax clauses (`['==', 'agencySlug', …]`, `['in', string, …]`) mixed with expression-syntax ones made it classify the whole filter as legacy and fail validation — so frequency, mode, day, and search filtering never applied to the map (only the sidebar). All clauses are now unambiguous expressions (`index-of` for substring matches, `['get', …]` equality). Verified: ≤10 min filter drops downtown Toronto from 115 rendered routes to 39; console filter errors gone.
- **Anchorage (and dir-1-only) sparklines**: route-card sparkline no longer hard-requires `directionId === 0`. Feeds that only encode dir 1 (People Mover 31/40/41/51, etc.) now show hourly headways.
- **Live vehicle hover tooltip**: reimplemented via manual deck picking driven by MapLibre mouse events (deck canvas stays inert, so gestures keep working); pick radius now accounts for retina displays. Tooltip shows speed and no longer hides for vehicles without delay data.
- **Streetcars labeled "Bus"**: vehicle rows now use the route's mode (route_type) — Streetcar/Train/Ferry/Bus.
- **Agencies now load on shared URLs**: opening a link to a new area loads that area's agencies immediately — previously nothing loaded until the map was panned.
- **Route count badge accuracy**: viewport membership is now geometry-verified (bbox intersection alone counted L-shaped routes that never enter the view) and scoped to the active service day (weekday-only routes no longer count on weekend views).
- **Live map pan/zoom lock**: the deck.gl vehicle canvas grabbed pointer events whenever vehicles were on screen, swallowing all map gestures. Canvas is now always inert (dots had no click behavior — only a cosmetic hover highlight is lost). With the full streetcar network this froze the map permanently in Toronto.
- **Headway filtering fallback**: derived time-period headways from hourly data (`headwayByHour`) when the selected period is not pre-computed (e.g. for `late` or `overnight` periods on older agency data runs). This prevents routes with high-frequency service from being hidden under period filters (fixes [#146](https://github.com/Civic-Minds/Atlas/issues/146)).

## [3.0.14] — 2026-07-08

### Changed
- Frequency/day/period filters now drive from URL (active view) with LS fallback for prefs. Survives refresh, shareable links, back/forward. Agencies remain LS-only.

### Fixed
- Test 'should filter by worst-direction period headway' updated for new precedence (headBy/min over worst) after RGRTA filter logic change.

## [3.0.13] — 2026-07-08

### Added
- **Pipeline override audit**: Clears `issueUrl` when upstream publishes a new GTFS file; logs when excluded routes may no longer need overrides (`excludeRouteShortNames` kept until verified).
- **Unambiguous search Enter-to-select**: Pressing Enter in the main search bar auto-selects the row when exactly one agency or route result is visible.
- **In-app Corrected Data details**: Clicking "Learn more →" on data override notices opens a dedicated in-app drawer explaining the data corrections made.
- **London Transit route names preprocessor**: Added a pipeline preprocessor transform (`synthesizeLondonRouteNames`) to dynamically extract descriptive route long names from trip headsigns for agencies like London Transit that publish redundant names.

### Changed
- **Card Help notices alignment**: Aligned styling, font size, and placement of "We corrected this data" with the outdated-schedule notice under a unified `CardHelpNotice` component.
- **History eligibility criteria**: Filtered historical data exploration to agencies meeting `agencyQualifiesForHistoryExplore` threshold.
- **Sidebar search component modularization**: Refactored `SidebarControls.tsx` to extract search suggestions and result list rendering logic into self-contained `SearchSuggestionsPanel` and `SearchResultsList` components.
- **Search result layouts**: Removed border separators between individual rows in the search suggestions and matched results panels, and removed the " — refine search" suffix from truncated labels.
- **Search results styling refinement**: Shortened agency names in the search matches list using `shortenAgencyName` and refined spacing/margin layouts between the routes and agencies categories.
- **Mobile layout refinement**: Hid Live/Corridors toggle buttons on mobile viewports to declutter the header, allowing the search bar to stretch across the full remaining screen width. Moved map filter chips (Frequency, Day, Period, Modes) to a mobile-only core filters section within the Settings panel. Hid bottom map routes count and coverage badges on mobile.
- **Branch hover debouncing**: Added an intentional 80ms delay before highlighting branches on hover, and 50ms before clearing, to completely prevent rapid layout oscillation/map flickers when positioning the mouse near row boundaries.
- **Rockford**: `excludeRouteShortNames: ["Test"]` — junk upstream route stripped at process time (Closes [#144](https://github.com/Civic-Minds/Atlas/issues/144)).
- **Rockford**: Switched `feedUrl` to official `rmtd.org/rmtdgtfs/GTFS_FILES.zip` (valid through Oct 2026); removed Test override — upstream no longer publishes that route.
- **Niagara Transit**: switched `feedUrl` to current http://68.71.24.110/gtfs/GTFSExport.zip (via transit.land; previous mdb mirror was stale 2021 data with legacy RED/BLUE).
- **Agencies**: Cascades East Transit, Mountain Transit (Big Bear Lake), RoadRUNNER Transit (Las Cruces), EZ Rider, San Angelo Transit, Brownsville Metro; Roswell/Hobbs (NM), Longview/Texarkana/Fort Bend (TX), Lake Charles/Terrebonne/Tangipahoa (LA); Space Coast, Martin County, Indian River, Collier CAT (FL).

### Fixed
- **Help notices**: single top border when "outdated schedule" + "We corrected this data" stack (no line between, e.g. Niagara).
- **Outdated schedule notice**: reworded to "This schedule may be outdated and ended Jan 9, 2021." (no brackets or em dash).
- **InfoPanel backdrop**: made non-blocking (`pointer-events-none`) + outside-click via listener so background elements (e.g. other "Learn more" buttons in cards) receive proper hover cursors and interactions while panel is open.
- **Period filter**: prefer minStopHeadwayByPeriod or headwayByPeriod over worstDirectionHeadwayByPeriod for "15 min" etc filters (so routes with good sections or headBy show even if one direction is worse; fixes RGRTA 8/16/22 etc not appearing).
- **Direction filter**: removed hard-coded directionId===0 restriction from passesRouteFilter and tileFilter (and agency list) so routes with 15min service in one direction (e.g. RGRTA 22) are visible under tight frequency+period filters. Both directions now considered; overlapping geometry accepted for accuracy.
- **Niagara Transit**: `excludeRouteShortNames: ["RED", "BLUE"]` + display name updated; no longer operates former WEGO Red (rebranded 116/216) or Blue (to Niagara Parks WEGO). Stale entries hidden via overrideNote.
- **Empty routeShortName routes** (e.g. 145): changed `routeShortName &&` guard to `!= null` in process-core.ts so stop headway loop runs; headwayByHour, stopHeadways, stopOrder etc. now compute.
- **Pipeline**: Post-merge tier refinement uses `headwayToTier()` instead of undefined `HEADWAY_TIERS`.
- **MVTA**: Agency label (`MVTA` not `VTA`); 4FUN corridor title and headsign cleanup; MOA/MSP/TS/FUN acronyms; route/stop cards skip direction dividers for simple bidirectional pairs.
- **RMTD**: `shortenAgencyName` maps Rockford Mass Transit District before generic "Mass" stripping.
- **Agency card**: Removed period from header and close button; dismiss via outside click, Escape, or map click.
- **Data override link**: Shown only when `issueUrl` is set — card stops linking after weekly refresh clears the URL while exclusions remain.
- **Stale schedule help**: Route card "Learn more" opens in-app outdated-schedule explainer instead of GitHub docs; help panel shows when Atlas last fetched the feed (`lastRefreshedAt`, backfilled from last weekly refresh for existing agencies). Expired-feed agencies get `websiteUrl` from GTFS with a "Check current schedules" link in the help panel. Next refresh countdown reads `scheduleCron` from git and `lastCompletedAt` from R2 (`atlas/feed-refresh-meta.json`, no extra commits when feeds are unchanged). Info panel **Schedule sources** view under Data; About footer shortened to one line plus refresh dates.

## [3.0.12] — 2026-07-07

### Fixed
- **Vercel deploy**: Frontend day-type imports moved to `shared/dayTypes.ts` — `types/` is `.vercelignore`d so `types/gtfs` was missing at build time.
- **Pipeline refresh**: Correct `headway-utils.ts` import path for `shared/config`.

## [3.0.11] — 2026-07-07

### Changed
- **Agency route list**: Split matching vs other routes when frequency filter is active; show filter-grade headways; header summary (`12 routes · 8 match ≤60m`); collapsed "outside filters" section.

### Fixed
- **Frequency filter vs route card** ([#143](https://github.com/Civic-Minds/Atlas/issues/143)): `worstDirectionHeadway` no longer crosses service days — weekend headways were hiding weekday 60-min routes (e.g. TARTA 15) at ≤60m while the card showed "every 60 min".
- **CI deploy**: TypeScript errors in SidebarControls, useIntervalStats, effectiveHeadway, and searchResults tests.

## [3.0.10] — 2026-07-07

### Changed
- **Agency card mode filters**: Replaced the prose blurb (`subway and light rail, 23 express routes`) with tappable pills that filter the route list (Subway · 4, Light rail · 12, Express · 23, etc.).
- **Corridors mode**: Header **Corridors** toggle (like Live); self-contained From/To panel on the map — no longer hijacks the main search bar; shares global day filter; stop card **Corridors from here…** entry.
- **App drawer hidden**: Removed waffle menu from header again; History/Fares remain URL-only until ready (reverts [#115](https://github.com/Civic-Minds/Atlas/issues/115)).
- **Near You panel**: Removed close button; panel clears when location is dismissed from the map.
- **Near You headways**: “Every X min” respects the selected day and period filter (`headwayByPeriod`), not midday headline only.
- **Near You loading**: Shows spinner while agency GeoJSON loads instead of “No routes within 500 m”.
- **Near You dismiss** ([#139](https://github.com/Civic-Minds/Atlas/issues/139)): Panel closes on outside click (same pattern as filter chips).
- **Search suggestions**: Section headers match content — Recent searches / Recent routes / Suggested routes (or agencies in Fares); both recent and suggested routes can show together.
- **Live Vehicles**: Vehicle detail rows use fleet labels or ordinals instead of raw UUIDs; route list drops redundant "Route N" suffix; multi-agency headers match suggestion section style.
- **Panel tokens**: Shared `PANEL_TITLE_BAR`, `PANEL_SECTION_HEAD`, `PANEL_CARD_HEADER`, etc. in `styles.ts`; Live Vehicles, Near You, and search suggestions use them.

### Fixed
- **CI / deploy**: Fix TypeScript errors blocking `tsc` (search result types, viewport bounds, headway-by-hour).
- **Map route deselect** ([#141](https://github.com/Civic-Minds/Atlas/issues/141)): Unified map click handler; paint resets synchronously on clear; fix invalid MapLibre opacity expression that left highlight stuck after deselect.
- **MiWay express headsigns** ([#142](https://github.com/Civic-Minds/Atlas/issues/142)): Strip direction-only express labels (`135 E Express Eglinton Exp`) so route cards show WESTBOUND/EASTBOUND without garbled "to W Express Eglinton Exp" rows.
- **Route card one-way destinations** ([#134](https://github.com/Civic-Minds/Atlas/issues/134)): Unified headsign pipeline (`resolveDisplayHeadsign`) so GeoJSON never drops cleaned-away destinations; route/stop cards share `resolveBranchLabel` with direction fallbacks; route-title redundancy handled at display time, not in stored data. Route cards no longer repeat the section heading as a row label (e.g. "to Southbound" under SOUTHBOUND).
- **Letter-suffix branch routes**: Pipeline auto-merges GTFS pairs like `blue` + `blue B` when long names prove same corridor (YRT VIVA, etc.) — default-on for all agencies; opt out with `skipLetterSuffixMerge` in `index.json`.
- **Pipeline modularization**: GTFS normalize/transform orchestration, shape selection, headway utils, geometry, and feature enrichment extracted from `process-core.ts` into dedicated modules.
- **Map attribution**: Compact linked `OpenStreetMap · CARTO` pill (full license string on `title`); MapLibre default hidden.
- **Mode filter** ([#135](https://github.com/Civic-Minds/Atlas/issues/135)): Mode gating moved into shared `tileFilter` (map + stats use the same clause); `effectiveMode` coerces string `routeType` and always receives `agencySlug` for virtual LRT rules.
- **Frequency filter** ([#136](https://github.com/Civic-Minds/Atlas/issues/136)): MapLibre tile filter expressions rewritten to compile with direction/day clauses — invalid nested `to-number`/numeric coalesce caused `setFilter` to fail silently so the map ignored headway/mode pills while stats updated.
- **Agency search** ([#137](https://github.com/Civic-Minds/Atlas/issues/137)): Dedupe sub-agency slugs (e.g. exo), sort in-viewport/nearest first, align list rows with route results; routes and agencies split into “In this area” / “Elsewhere” with route-first ordering for route-like queries.
- **Route search**: Substring match on route short names (aligned with map); prefetch GeoJSON for search-matched agencies so routes appear outside the viewport.
- **Search dismiss** ([#138](https://github.com/Civic-Minds/Atlas/issues/138)): Results/suggestions panel closes on blur when clicking outside; typed results gated on `searchFocused` like other panels.
- **Agency slug search** (e.g. `ttc`): Agency result appears first; routes that only matched via agency slug are hidden. Search dropdown caps at 5 agencies and 10 routes with a refine-search hint when truncated.
- **Sidebar panel width**: Live, History, Frequency sidebar, and agency card panels now share `SEARCH_BAR_WIDTH` with the header search bar.
- **Live Vehicles TTC adherence** ([#140](https://github.com/Civic-Minds/Atlas/issues/140)): Infer delay from predicted vs scheduled stop times when GTFS-RT omits `delay` (TTC); pipeline sidecar now stores per-trip stop schedules.
- **Search list rows**: Recent, suggested, and typed search results now share `RouteListRow` (route + companion name, agency · headway on the right) and `PANEL_SECTION_HEAD` section labels.
- **Live Vehicles empty state**: When buses are active off-screen, list them under “Outside this view” instead of a blank panel; true empty shows which routes are monitored in the area. Links to Data panel filtered to live agencies (empty and off-screen states).
- **Data panel filters**: Agency list adds All / Live / History chips (Live opens from Live Vehicles empty states and settings). Feature badges hidden when that filter is active. Feature + region chips share one scroll row; regions scope to the active feature.
- **Corridors map**: Stop showing the full PMTiles corridor-band layer in Corridors mode — only clipped A→B route segments render after From/To are set.
- **Corridors panel alignment**: Corridors input panel now uses the same responsive width as the main search bar and is anchored directly under the header row instead of oversized/off-position.
- **Corridors UX simplification**: Removed the dedicated From/To Corridors panel; Corridors now uses the single global search bar (like Live) and renders corridor-only map lines in that mode.
- **Search placeholder flashing**: Removed placeholder fade/crossfade on app switch so search hint text updates instantly between Frequency, Live, and Corridors.
- **Route card headways**: Removed ranged labels (`every X–Y min`) from direction rows; cards now consistently show a single cadence value per branch.
- **Route card sparkline realism**: Route-card sparklines now use branch/destination cadence only (no combined trunk minimum), avoiding optimistic lows like `every 3 min` on destination-specific service.
- **Route card headway ranges (restored, gated)**: Multi-branch rows can show `every X–Y min` again when headsign-scoped trunk wait is ≥5 min, ≥5 min better than destination wait, and ratio ≤4×; route-wide combined deps no longer drive the low end.
- **Route card duplicate destinations**: Drop stub headsign duplicates that appear in both direction groups (e.g. TTC 900 “to Kipling” under Eastbound and Westbound) — keep the full-length branch only.
- **Search vs route card**: Focusing the search bar clears the selected route/stop so suggestions don’t stack over an open route card; picking a search result dismisses search focus.
- **Headway consistency**: Agency route list and search suggestions now use the same period-aware headway as route cards (e.g. midday `every 6 min`), not a different all-day minimum across directions.

## [3.0.9] — 2026-07-06

### Fixed
- **CI**: Pin `@emnapi/core` and `@emnapi/runtime` at 1.11.2 in `package-lock.json` so `npm ci` passes on Node 22 (Tailwind/Rolldown wasm optional deps).

## [3.0.8] — 2026-07-06

- Clicking a stop now keeps its serving routes fully visible while fading every other route on the map ([#104](https://github.com/Civic-Minds/Atlas/issues/104))
- API routes are now type-checked in CI alongside the rest of the app ([#111](https://github.com/Civic-Minds/Atlas/issues/111))
- Agency index validation now runs automatically on every pull request ([#112](https://github.com/Civic-Minds/Atlas/issues/112))
- Consolidated the R2 public data URL into one shared config value instead of several copies ([#127](https://github.com/Civic-Minds/Atlas/issues/127))
- Removed unused Leaflet and Playwright dependencies, and some dead internal dev-server code ([#125](https://github.com/Civic-Minds/Atlas/issues/125), [#126](https://github.com/Civic-Minds/Atlas/issues/126))
- Updated the README and roadmap docs for the MapLibre GL stack ([#128](https://github.com/Civic-Minds/Atlas/issues/128))
- The weekly feed-refresh workflow now runs typecheck and tests before committing ([#131](https://github.com/Civic-Minds/Atlas/issues/131))
- Fixed a gitignore pattern that was incorrectly excluding the live-vehicle archiver's own source code
- Unified stop, route, and agency cards onto one shared layout system ([#103](https://github.com/Civic-Minds/Atlas/issues/103))
- Removed a redundant period label ("Evening", etc.) that repeated on every stop card headway when the period was already shown in the filter
- Removed an internal debug toggle that had been left visible on the public stop card
- Fixed a broken CI install caused by an out-of-sync dependency lockfile
- Fixed the route card's hourly chart mishandling overnight hours, including two missing early-morning bars ([#100](https://github.com/Civic-Minds/Atlas/issues/100), [#133](https://github.com/Civic-Minds/Atlas/issues/133))
- Fixed the map's frequency filter disagreeing with the sidebar's own frequency numbers for the same route ([#132](https://github.com/Civic-Minds/Atlas/issues/132))
- Fixed History showing delay times in the wrong timezone for agencies outside Eastern time ([#105](https://github.com/Civic-Minds/Atlas/issues/105))
- Fixed the weekly refresh skipping agencies whose supplemental feed had updates even when their primary feed hadn't changed ([#106](https://github.com/Civic-Minds/Atlas/issues/106))
- Fixed stop-level frequency miscalculating times after midnight ([#107](https://github.com/Civic-Minds/Atlas/issues/107))
- Fixed an expired feed being skipped indefinitely instead of triggering a reprocess ([#108](https://github.com/Civic-Minds/Atlas/issues/108))
- Added TransLink and STM to Live Vehicles' tracked regions ([#109](https://github.com/Civic-Minds/Atlas/issues/109))
- Fixed live vehicle tracking for TTC 503 and STM 55 after a stop ID mismatch ([#110](https://github.com/Civic-Minds/Atlas/issues/110))
- Fixed a failed agency list load showing an infinite loading spinner instead of a retry option ([#113](https://github.com/Civic-Minds/Atlas/issues/113))
- Fixed History's live-adherence API failing silently instead of erroring clearly when credentials are missing ([#114](https://github.com/Civic-Minds/Atlas/issues/114))
- Re-enabled navigation to Corridors, History, and Fares ([#115](https://github.com/Civic-Minds/Atlas/issues/115))
- The map no longer crashes the whole page on an error — it now shows a recoverable error message instead ([#116](https://github.com/Civic-Minds/Atlas/issues/116))
- Clicking a stop at a low zoom level now flies in instead of doing nothing; an ambiguous route or stop click now shows a hint to zoom in ([#117](https://github.com/Civic-Minds/Atlas/issues/117))
- Improved screen-reader support for the main search bar ([#118](https://github.com/Civic-Minds/Atlas/issues/118))
- Restored the map's attribution control ([#119](https://github.com/Civic-Minds/Atlas/issues/119))
- Manually processing a feed now archives the source file and updates its expiry info the same way the automated weekly refresh does ([#120](https://github.com/Civic-Minds/Atlas/issues/120))
- Fixed supplemental feed processing not receiving the same options as the primary feed ([#121](https://github.com/Civic-Minds/Atlas/issues/121))
- Fixed the local data cache not refreshing after a successful update ([#122](https://github.com/Civic-Minds/Atlas/issues/122))
- Corridors now use the same frequency-tier color labels as the rest of the map ([#123](https://github.com/Civic-Minds/Atlas/issues/123))
- Fixed feed metadata parsing breaking on more complex CSV formatting ([#124](https://github.com/Civic-Minds/Atlas/issues/124))
- Multi-branch routes now show their combined shared-section frequency by default, switching to a specific branch's frequency on hover ([#99](https://github.com/Civic-Minds/Atlas/issues/99))
- Stop and agency cards now share the same route-row styling as route cards ([#101](https://github.com/Civic-Minds/Atlas/issues/101))
- Stop cards now group each route's shared frequency under one line instead of nesting a full route card per route ([#102](https://github.com/Civic-Minds/Atlas/issues/102))
- Fixed limited-service routes repeating a destination that was already shown elsewhere with its regular frequency
- Added test coverage for History's timezone-bucketed delay calculations ([#130](https://github.com/Civic-Minds/Atlas/issues/130))

## [3.0.7] — 2026-07-06

### Added
- **Branch hover highlight ([#96](https://github.com/Civic-Minds/Atlas/issues/96))**: Hovering a destination row in the route card highlights that headsign's geometry on the map; sibling branches dim. Inbound (direction 1) branches reveal on hover. Sibling rows in the card fade while hovering.

### Fixed
- **Route card direction groups ([#97](https://github.com/Civic-Minds/Atlas/issues/97))**: Multi-direction routes show Westbound/Eastbound (etc.) section labels and a divider between groups. Two-group routes label by relative mean shape-end position; sort follows the same axis.
- **Route card sparkline ([#98](https://github.com/Civic-Minds/Atlas/issues/98))**: Headway chart uses outbound branches only by default (median per hour); follows the hovered branch when one is selected — fixes misleading tall-bar/dot patterns on multi-branch routes.
- **GRT agency card ([#93](https://github.com/Civic-Minds/Atlas/issues/93))**: ION light rail no longer summarized as "commuter rail" — blurb uses effective mode (same LRT remapping as map filters).
- **HRT sparkline bunching ([#91](https://github.com/Civic-Minds/Atlas/issues/91))**: Hourly tooltip capped to period headway when paired departures inflate frequency (e.g. Tide 800 at 7 PM).
- **HRT trunk range display ([#92](https://github.com/Civic-Minds/Atlas/issues/92))**: Tight "every X–Y min" range hidden when period headway is ≥20 min (sparse paired service).
- **Route card titles ([#95](https://github.com/Civic-Minds/Atlas/issues/95))**: Show route long names alongside numbers when the name adds information (aligned with HSR-style cards).
- **Frequency filter ([#94](https://github.com/Civic-Minds/Atlas/issues/94))**: Map and sidebar now hide routes above the selected max headway (tileFilter aligned with sidebar filter).
- **Local dev data loading**: Vite proxies `/atlas-data` to R2 so localhost bypasses browser CORS blocks on artifact fetches.
- **Map zoom gate**: Progressive route reveal by zoom now uses paint opacity (MapLibre filters cannot use `zoom` expressions).

## [3.0.6] — 2026-07-06

### Added
- **Agency expansion**: 24 new agencies + stub feed fixes — 343 → 367 total (Stockton, Modesto, Baton Rouge, Knoxville, McAllen, Augusta, Lincoln, South Bend, Rockford, Racine, Sudbury, Anchorage, Lexington, Champaign, Kalamazoo, Laredo, Thunder Bay, Greensboro, Winston-Salem, Allentown, Harrisburg, Jackson MS, Lancaster, Scranton/Wilkes-Barre, PATCO; plus Sarnia, Port Huron, TARTA, Madison).
- **`npm run discover-gaps`**: MDB `feeds_v2.csv` spatial anti-join + population ranking → `tmp/gap-candidates.json`.
- **`docs/AGENCY_BACKLOG.md`**: Canonical prioritized expansion queue; linked from `AGENCIES.md` and `ROADMAP.md`.

### Fixed
- **Duplicate slugs**: Removed duplicate `cota` entry; renamed Youngstown `wrta` → `youngstown-wrta` (Worcester keeps `wrta`).

## [3.0.5] — 2026-07-06

### Added
- **Pipeline Concurrency**: Introduced parallel processing to pipeline stages (agency feed refreshes, PMTiles metadata downloads, and history snapshot compilation).
- **R2 Retry Logic**: Implemented robust retry handling with exponential backoff for R2 GET and LIST actions to prevent SSL/socket hangups under high concurrency.

### Fixed
- **GRTC missing directions ([#82](https://github.com/Civic-Minds/Atlas/issues/82), [#84](https://github.com/Civic-Minds/Atlas/issues/84))**: Union full-route shape clusters in the pipeline so separate weekday/weekend `shape_id`s no longer drop an entire direction from GeoJSON.
- **Map route count badge ([#83](https://github.com/Civic-Minds/Atlas/issues/83))**: Align PMTiles `tileFilter` with `passesRouteFilter` (period + worst-direction headway); remove duplicate headway filter in MapCanvas.
- **RGRTA misleading headway ranges ([#80](https://github.com/Civic-Minds/Atlas/issues/80))**: Per-headsign trunk headways (`headsignMinStopHeadwayByPeriod`) so competing branches don't produce optimistic "every 13–30 min" ranges.
- **CDTA BusPlus casing ([#81](https://github.com/Civic-Minds/Atlas/issues/81))**: Normalize `Busplus` → `BusPlus` in route title display.
- **Refresh GTFS feeds workflow**: Fixed failure in `refresh-feeds.yml` by adding the missing `R2_PUBLIC_URL` environment variable to the `build-history` step.
- **Workflow Error Handling**: Updated `pipeline/build-history.ts` to call `process.exit(1)` on error so that failures in history generation fail the workflow rather than passing silently.
- **Git Push Failure**: Added `git pull --rebase origin main` before `git push` to prevent weekly refreshes from failing when concurrent commits are pushed.
- **Node.js Deprecation**: Bumped Node.js setup version from `20` to `22` in `ci.yml` and `refresh-feeds.yml`.
- **Security**: Fixed CodeQL "Incomplete URL substring sanitization" in `pipeline/audit-feed-urls.ts` (use parsed hostname with exact + safe `.endsWith('.mobilitydatabase.org')` + gated GCS `mdb-latest` path check).

## [3.0.4] — 2026-07-06

### Added
- **Visalia Transit** and **Green Bay Metro**.
- Gap additions: COTA (Columbus OH), Des Moines DART (IA), Wichita Transit (KS), Appleton/Valley Transit (WI).

### Changed
- Refreshed feeds + R2 artifacts for waukesha-metro, tulare-county-transit, visalia, green-bay (plus prior pace).

### Fixed
- **GitHub Actions refresh-feeds (and CI)**: bumped ancient checkout/setup-node; refresh script no longer fails the job on partial errors (expired feeds etc.).

## [3.0.3] — 2026-07-06

### Changed
- **Changelog**: restored versioned release notes after 3.0.2 (no functional changes).

## [3.0.2] — 2026-07-06

### Fixed
- **Refresh**: handle agencies that produce 0 features (e.g. flex/microtransit like Durango) without failing the job.


## [3.0.1] — 2026-07-06

### Added
- **Sparkline bar tooltip**: hovering a bar shows a floating pill with the exact hour and headway (e.g. "9 AM · every 12 min"); hovered bar scales up slightly with an accent ring.
- Empty search results now show a "No routes match your search" message.

### Changed
- URL: no trailing `?` on bare path (e.g. default `/` not `/?`).
- Search: "new york" / city names now match via region (in addition to "NYC").
- Map route clicks now clear active search query (so route card actually appears / "pops up").
- RouteCardTitle now passes agencyName to getRouteLabel (helps name display in cards for special agencies).
- **Period label on sparkline hover**: label now updates to the hovered period, not just the selected one; reverts on mouse-leave.

### Removed
- **DATA_OVERRIDES.md**: deprecated; data overrides now tracked exclusively via individual GitHub issues with `data override` label + `issueUrl` per agency in `index.json`.

### Fixed
- **Security fixes**: SSRF in live sidecar fetch (whitelist + encoding), tainted format string in console.error, incomplete URL substring sanitization in feed audit.
- TypeScript errors in SidebarControls (region access on agencyData) and RouteCardTitle (null agencyName) to make dependabot PRs pass CI.
- Refresh failures: updated ECO Transit feedUrl to working EVTA source; set lastFeedExpiry for Durango (flex feed) to skip 0-feature processing.
- Sparkline period label making chart width vary; now reserves fixed slot so chart stays consistent width.
- Sparkline hover tooltip no longer clips on left/right edge (edge-aware translate).
- Route selection highlight uses full `agency::routeId` (prevents unrelated routes bolding on numeric id collisions e.g. NYC subway).
- **CI**: sync `package-lock.json` (`@emnapi` entries were missing, causing `npm ci` to fail).
- **Route card symmetric direction collapse**: routes where both directions share the same headway and no headsigns (e.g. TTC 512) now show a headway row instead of rendering blank.
- **"Via" capitalization**: added `via` to the lowercase-preserve list in `titleCase` — "Finch via Pioneer Village" no longer renders as "Finch Via Pioneer Village".
- **Search results missing route names**: routes with a null GTFS `route_short_name` now fall back to `routeId` in search result display, preventing blank rows.
- **TTC 506 Sparkline 2am Bug (AI-267)**: fixed boundary mapping of hour 26 to `'overnight'` instead of `'late'` to align with period boundaries; used `Math.max` between branch-specific start headways and terminal stop headways in the pipeline to prevent late-night schedule bunching/layover artifacts (e.g. 2-minute gaps at Main Street Station at 2 AM) from inflating route frequency.
- **TTC 35 Headway Ranges (AI-270)**: pipeline computes branch-specific, headsign-specific period and hourly headways; prevented shared terminal stop headways from bleeding into different branches (e.g. `35A` vs `35B` both ending at Mount Dennis) by comparing branch-specific start headways with terminal stop headways using `Math.max`.

## [3.0.0] — 2026-07-05

### Added
- **Agency coverage expanded to 324 agencies** across Canada and the US — all provinces, all major US metros. See [index.json](public/data/index.json) for the full list.
- **IDB cache build version**: `CACHE_BUILD` counter in `agencyGeoWeekVersion()` — increment after mid-week data fixes to force browsers to re-fetch instead of serving stale IDB data
- **Sparkline click-to-period**: clicking a zone sets the period filter; clicking again resets to All
- **Sparkline hover**: zone highlights with background band; inactive bars preview in tier color
- **Period label beside sparkline**: period name shown inline right of chart
- **SidebarControls refactor**: extracted DisambiguationPanel, StopCard, RouteCardHeadway, LiveAdherenceCard, DirectionLabel, RouteDirectionRow — 1330 → 948 lines
- **Settings panel split**: Appearance (dark mode) and Filters sections with labeled dividers
- **History time-scrubber**: year slider to replay service changes on the map
- **History backfill**: annual snapshots for Community Transit (2016–2026), Kingston Transit (2016–2026), CDTA/Albany, GCRTA/Cleveland — via automated MDB backfill script (`pipeline/backfill-mdb-history.ts`)
- **MDB fallback feed URLs**: 48 agencies now have `mdbFeedUrl` fallback for pipeline resilience
- **Pipeline: worst-direction headway**: routes carry `worstDirectionHeadway`; filter gates on worst direction so a route passing one way doesn't appear if the return is too infrequent
- **Pipeline: bus sub-type detection**: `busSubType` field — `brt`, `express`, `coach`, `local`
- **Pipeline: short-turn variant metadata**: direction-0 features carry `shortTurnVariants` with headsign + trip share
- **Late + Evening periods**: Evening extended to midnight; Late added for midnight–3 AM. `--force` flag on `npm run refresh` for schema changes
- **Hourly sparkline**: per-hour frequency bars (5 AM–2 AM) with 90-min sliding window; replaces named-period bars
- **Live Vehicles app**: real-time vehicle positions via GTFS-RT; delay-status indicators, 15s polling, route search, route-grouped sidebar, Deck.gl GPU-rendered markers
- **Live polling**: TTC 503/504, TransLink 99 B-Line, STM 55, Edmonton 004, YRT VIVA Blue, Halifax 1 — with optional API key support (`apiKeyParamEnvVar`, `apiKeyHeaderEnvVar`)
- **GTFS-RT archiver** (Cloudflare Worker): archives TripUpdates every 5 min to `atlas-live`; 30-day retention cleanup cron; skips idle overnight polls; currently Burlington + Hamilton
- **Pipeline: static trips lookup**: `atlas/{slug}-trips.json` on R2 for live-vehicles direction/headsign enrichment when GTFS-RT feeds omit them
- **History: headway trend sparkline**: time-series SVG sparkline on RouteHistoryCard across snapshot years; period tabs
- **Staged agency support**: `staged: true` in `index.json` hides agencies until data is ready; pipeline auto-clears after first successful refresh
- **LOD route visibility**: routes appear progressively by tier as zoom increases — frequent rapid from zoom 0, frequent from 7, moderate from 9, infrequent from 11
- **History config on R2**: `atlas/history-config.json` fetched at runtime; no generated file committed to git
- **GeoJSON Web Worker**: `geoWorker.ts` parses large agency GeoJSON in background thread; graceful main-thread fallback
- **IndexedDB GeoJSON cache**: agency GeoJSON persists between sessions keyed by `{slug}-{weekVersion}`; stale entries pruned weekly
- **Search bar suggestions**: focus shows last 5 searches; falls back to recently viewed routes or popular routes in viewport
- **PMTiles + MapLibre GL JS migration**: replaced Leaflet; range-requested vector tiles from R2; 98% fewer cold-load data requests, 60 FPS panning
- **URL-based map state**: `?lat=`, `?lon=`, `?z=`, `?route=`, `?stop=` — shared links open the exact same view
- **Agency search**: typing an agency slug or name in the search bar filters the map to that network
- **Connection explorer**: stop card shows routes reachable within 10 min walk (120m–800m); cross-agency connections automatic
- **GTFS Fares V2 support**: pipeline parses `fare_products`, `rider_categories`, `fare_leg_rules`; prefers V2 adult products when present
- **Fare map app**: routes colored by base adult fare (Free / <$2 / $2–4 / $4–8 / $8+); `fare-overrides.json` on R2 for manual overrides
- **Shared UI primitives**: `LIST_ROW`, `SEARCH_PILL`, `SEARCH_FIELD`, `FLOATING_CARD`, `PANEL_ENTER`, transition constants in `styles.ts`; applied across all panels
- **Info panel**: agency browser with region filter chips, Live tab (polled routes), History tab (covered agencies)
- **URL routing**: `/apps/frequency`, `/apps/corridors`, `/apps/history`; SPA rewrite in `vercel.json`; browser back/forward works
- **Corridors band view**: `isCorridor` segments shown when Corridors opens with no From/To selected
- **History app** (`src/apps/History.tsx`): headway trends over time — agency search → route list → before/after headway comparison with sparkline, period tabs, vertical timeline, year scrubber
- **GitHub Issues data override pattern**: per-agency override documentation linked from route/agency cards
- **Multi-feed support**: `supplementalFeedUrls` per agency; zips merged before writing to R2
- **Warn on expired GTFS feeds**: `refresh.ts` compares `feed_end_date` against today and warns in CI logs
- **Pipeline: skip unchanged feeds**: compares `feed_end_date` / `feed_version` before processing; skips R2 writes if schedule unchanged; archives raw zips to `atlas-archive` when new
- **Pipeline: R2 pagination**: `r2List` follows `NextContinuationToken` — no longer capped at 1000 objects
- **`find-mdb` tool** (`npm run find-mdb`): queries MDB catalog and emits ready-to-paste `index.json` snippets
- **Stale schedule warning**: route cards show "Schedule may be outdated" in amber when today is past `lastFeedExpiry`
- **Station View stop-level headways**: each route row shows headway at the selected stop specifically, not the route's terminal headway
- **Frequency range on route cards**: when trunk stops have ≥35% better headway than the terminal, shows a range (e.g. "every 6–12 min")
- **Data overrides**: now tracked via per-agency GitHub issues (label `data override`) + `issueUrl` in index.json (UI links "We corrected this data"). Monolithic `DATA_OVERRIDES.md` deprecated.

### Changed
- **Frequency map now at `/`**: `APP_TO_PATH` updated; `/apps/frequency` remains an alias
- **App drawer hidden**: Corridors and History lack sufficient data to be useful; re-enable by uncommenting `AppDrawer` in `App.tsx`
- **Sidebar panel width**: `w-64` → `w-72` (288px) to prevent "Midday" label from clipping
- **Search bar width**: responsive steps bumped from `w-40/52/64` to `w-44/56/72`
- **Inter font applied globally**: was loaded from Google Fonts but never set on `html`
- **Near You panel**: redesigned to LIST_ROW style — each row shows its own nearest stop name and distance; removed misleading shared-stop header
- **Global UI scale**: root font-size 14px (from browser default 16px)
- **Responsive header**: unified flex layout with React portal for right section; chips collapse below 1024px into "More filters" panel
- **Filter chips**: static labels always; dot-only active indicator; "Period" renamed to "Time"; "Now" button removed (didn't belong in either chip)
- **Live Vehicles**: moved from app drawer to standalone header button (Radio icon); minimum zoom gate at z9
- **Fares app hidden**: `available: false` — pending fare card UX
- **Fare data**: manual base fare overrides moved from `index.json` to R2 `fare-overrides.json`; richer fields (`label`, `zones`, `adultCash`, `free`, `fareUrl`) per agency
- **Stop card**: agency names as plain text (not pill buttons); nearby connections section visually separated with thick top border
- **Agency filter**: "None" deselects in-viewport agencies only; bbox/center intersection for visibility check; always-visible on/off dot per row
- **Frequency map: zoom-based progressive rendering**: GPU MapLibre step expression — below z7 only ≤10 min routes; z7–9 shows ≤20 min; z9+ applies headway pill
- **Disambiguation popup sorted numerically**
- **Live Vehicles: viewport-based multi-agency polling**: polls all agencies whose bbox overlaps current viewport in parallel; removed agency selector dropdown
- **Headline headway uses terminal stop midday period**: was all-day average; midday (9am–3pm) is more representative; falls back to all-day for peak-only routes
- **History agency panel redesign**: purpose-built `HistoryAgencyPanel` showing first→last headway per route with change direction color-coding
- **History: focus-triggered suggestions panel**: appears on search focus; Escape or map click dismisses
- **Screen transitions**: History slides up/down, Corridors fades, header chips fade on app switch
- **index.json refactor**: R2 artifact URLs derived via `getAgencyArtifactUrls`; JSON Schema + `npm run validate-index` added
- **process-gtfs.ts**: accepts remote `https://...` GTFS URLs directly (auto-downloads to `tmp/`)
- **Stats pills relocated**: moved from header to `bottom-6 right-14` map overlay; hidden while loading
- **Live adherence card**: stop rows clickable; deviation labels rounded to whole minutes; sorted by worst deviation first
- **Live button redesign**: pill with green dot + "Live" label; border when inactive, accent fill + pulsing dot when active
- **Centralized configs**: `TIME_PERIODS`, `HEADWAY_TIERS`, `STATUS_COLORS`, `Z_MAP_OVERLAY`/`Z_PANEL`/`Z_HEADER` etc. in `shared/config.ts` and `styles.ts`; removed scattered duplicates across 12+ files
- **MapCanvas tile filter centralized**: `useIntervalStats` returns `tileFilter` expression derived from the same inputs as `passesRouteFilter`; MapCanvas only adds map-state clauses
- **Sidebar panel left position centralized**: `sidebarLeft` prop threaded from App.tsx via ResizeObserver measurement; `SIDEBAR_LEFT_FALLBACK = 182` as single fallback
- **Various refactors**: extracted `RouteListRow`, `HeadwaySparkline`, `ServiceTimeline`, `StopInput`, `RouteGroupCard`, map utilities (`mapStyle.ts`, `mapHtml.ts`), `RouteCardTitle` — reduced file sizes across MapCanvas, Corridors, SidebarControls, History
- **GTFS-RT archiver**: switched from raw protobuf (~1.5 MB/poll) to compact JSON (~5–20 KB); corrected cron to `*/5 * * * *`
- **Dependency updates**: `@aws-sdk/client-s3`, `lucide-react`, `papaparse`, `playwright`; `actions/checkout` v4→v7, `actions/setup-node` v4→v6

### Fixed
- **index.json**: decoded unicode escapes in Quebec agency names (RTC, STLévis, Sherbrooke); corrected Bustang Outrider center
- **Loading spinner**: now fires on MapLibre `sourcedataloading`/`idle` — shows when PMTiles tiles are streaming even if GeoJSON is already cached; "Loading map..." for tile-only, "X/Y networks" when fetching GeoJSON
- **"ST" all-caps in stop names**: removed `St` from `TRANSIT_ACRONYMS`; was uppercasing "Street" in stop names (e.g. "Nassau ST"); standalone "ST" still uppercases via ≤3-char rule
- **Route card missing for stale-cached agencies**: `CACHE_BUILD` counter in `agencyGeoWeekVersion()` forces re-fetch after mid-week data fixes
- **Bustang/Outrider cards missing in Denver**: added explicit bboxes covering actual route extents
- **RTD Denver showing no routes**: slug was pointing at Bustang feed (mdb-2280); re-processed from correct mdb-178
- **Near You panel**: each route now shows its own nearest stop; was showing `routes[0].nearestStopName` as a shared header
- **Agency filter: deselecting had no effect on map**: `selectedAgencies` was only applied to sidebar/stats, never to the PMTiles tile filter
- **Headsign display all-caps**: reduced ≤4-char uppercase preservation to ≤3 — "LOOP" now title-cases; real 4-char acronyms (BART etc.) are in `TRANSIT_ACRONYMS`
- **Route 330 stop card headway**: peak-only routes with fewer than 3 midday/PM trips now excluded from stop card for that direction rather than showing misleading all-day median
- **Worst-direction tier promotion bug**: Step 4 terminal headway override can now only degrade a tier, never promote; prevents AM-peak cluster inflation
- **Direction-less feed headway understatement**: `synthesizeMissingDirections` assigns direction_id via shape/headsign clustering when feed lacks `direction_id` column
- **Loop route parent station headway inflation**: parent station credited with only one visit per trip; fixes multi-bay stations over-counting departures
- **Pipeline: feed expiry date parsing**: strips surrounding quotes from `feed_info.txt` fields (Hamilton uses quoted CSV values)
- **Search route list alignment + agency headers**: flex-1 truncation misalignment fixed; "(CITY)" parens stripped from route card headers
- **Duplicate destination rows**: pipeline and UI now dedup on cleaned headsign
- **Frequency filter for infrequent routes**: map tile expression now treats `tier==='infrequent'` as 9999 to match `passesRouteFilter` JS logic
- **Blank map for newly added US agencies**: `atlas.pmtiles` was not rebuilt after adding agencies; routes invisible until PMTiles regenerated
- **Back button stuck after leaving Fares app**: `moveend` and URL-sync effects migrated to `window.history.replaceState` to avoid stale React Router closure capturing `/apps/fares` pathname
- **Corridors/Live Vehicles capturing events when invisible**: added `inert` attribute to root div of each — suppresses pointer/keyboard events unconditionally including children with explicit `pointer-events-auto`
- **Fares app breaking all map interactions**: was rendering a second `Interval` (second MapLibre map) on top of the main one; fixed by removing separate `Fares` component and passing `fareView={inFares}` to the main `Interval`
- **Map route selection fits full extent**: was using `queryRenderedFeatures` (only in-viewport tiles); now scans in-memory GeoJSON for the correct agency
- **Disambiguation threshold**: lowered from zoom 13 to zoom 11 so clicks on dense corridors at normal city zoom show the route picker
- **Live Vehicles: agencies outside viewport shown in sidebar**: route list now filtered to vehicles within current map bounds
- **Live Vehicles: route card header inconsistent**: shared `RouteCardTitle` component; same `text-sm font-black` + `getRouteLabel()` in frequency and live cards
- **Live Vehicles: vehicle detail showed "—"**: groups by headsign when available; falls back to cleaned vehicle ID
- **Fares: STM search showing 187 routes**: Fares mode now shows agency fare cards in search, not individual routes
- **Fares: suggested agencies showing wrong-area/duplicates**: suggestions now scoped to loaded viewport agencies; deduped by name
- **Fares legend**: replaced circle dots with horizontal line swatches matching map rendering; tightened spacing
- **Sparkline hover**: switched from `nativeEvent.offsetX` (breaks on child elements) to `getBoundingClientRect` + `clientX`
- **SidebarControls parse error**: `return ({(() => {` is invalid JSX; fixed to `return (() => {`
- **Route label cleanup**: suppress terminus-style 1–2 word long names for numeric routes; strip "Via [location]" routing qualifiers; suppress BRT brand names from terminus suppression list; strip leading "- " after prefix removal; suppress redundant "G Line — G-Line Rapid Ride" patterns
- **Route card**: removed back button from frequency map card; collapsed identical no-headsign directions; `line-clamp-2` on long titles; left-aligned stale schedule notice
- **Stop card**: removed redundant "Station View" header; destination prefix wrapping fixed
- **Agency card**: removed debug slug mono text; region + route count as single muted text line
- **Agency filter pill**: `shortenAgencyName` truncates long formal names to clean short forms
- **Info button color**: `text-dim` → `text-muted` at rest (was looking disabled)
- **Live button**: neutral dot when Live is off; was green regardless of state
- **Route lines antialiasing**: `antialias: true` on MapLibre constructor; zoom-interpolated line-width/opacity
- **Stats pills hidden while loading**: suppress "0 routes / 0%" during pan to unloaded area
- **Z-index stack**: named constants in `styles.ts` replace scattered `z-[500]`/`z-[1000]` etc. across 12 files
- **Time filter**: Late (11pm–2am) and Overnight (2am–6am) periods added; `getNowPeriod` correctly maps early-morning hours to GTFS 24+ notation; period chips now toggleable
- **App drawer cursor flickering**: added `cursor-default` to dropdown panel wrapper; `button:disabled { cursor: not-allowed }` as global CSS rule
- **InfoPanel slide carousel offset**: replaced fragile horizontal slide container with clean conditional rendering; fixed margin/clipping bugs
- **Station stop grouping**: sibling stops grouped by name; multi-agency proximity grouping within 120m; major station hubs shown at zoom 12–15
