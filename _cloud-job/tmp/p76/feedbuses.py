#!/usr/bin/env python3
"""
Every bus at a stop, read from an agency's own GTFS zip with none of Atlas's code (CIV-6243, CIV-7591).
It reads only the zips a dry run read: each zip's hash must be the one in that run's report, or it stops.

In a cloud job (--feed with --dry-run brings the zips and the reports):
  ../_tools/run-heavy.sh --cloud --feed ttc --feed duke --dry-run <run id> --with ../_tools/feedbuses.py --with /tmp/<folder>/want.tsv \\
    python3 ../_tools/feedbuses.py <run id> /tmp/<folder>/want.tsv /tmp/<folder>/buses.tsv Weekday=2026-12-09 Saturday=2026-12-12 Sunday=2026-12-13
want.tsv: agency, route, stop (a header line first). Route: its id, or its short name. Stop: a bay's own id or its station's.

Or from another script:
  from feedbuses import Agency
  a = Agency('ttc', '52005233020', stops={'14404'}, routes={'97'})
  for bus in a.buses('97', '14404', '2026-12-09'): print(bus.minute, bus.sign, bus.last_stop, bus.board)

A bus: minute (after midnight of the date asked, so 24:46 is 1486), sign, last_stop, board, direction, route, service, trip, bay (the stop_id it calls at),
estimated (the feed leaves the time blank; filled in evenly between the timed stops), next_day (listed under the next day, before 6 AM).
board: 'yes', 'trip ends', 'no pickup', 'only another bay' (it goes on only inside this station), 'nobody can get off' (every later stop is pickup only).
A trip that calls twice gives two buses. "Every N minutes" rows become departures; the same bus from two overlapping rows counts once (CIV-7659).
Not done: Atlas's own changes to a feed (config preprocess, joined agencies' ids). A stop or route it can't find gives no buses: check `found`.
A date the agency's file doesn't cover gives no buses either, which isn't "no bus runs": check `covers(date)`. The command counts both and names them in <out>.missing.
It reads one stop number. Some agencies number the same place several times (HART-NY has one number per trip pattern), so a stop with no
buses may have them under another number at the same spot.
"""
import collections, csv, datetime, glob, hashlib, io, json, os, re, sys, zipfile
csv.field_size_limit(10**9)
Bus = collections.namedtuple('Bus', 'minute sign last_stop board direction route service trip bay estimated next_day')

class WrongVersion(Exception): pass

def recorded(run, root='tmp'):
    """{agency: {feed: sha256}} from the run's reports; stops where there is none, or its sides read different zips."""
    paths = glob.glob(f'{root}/dry-run/{run}/report-*/derived-reprocess/report.json')
    if not paths: raise WrongVersion(f'dry run {run} has no report here, so the versions it read are not known')
    out = {}
    for path in paths:
        for a in json.load(open(path)).get('agencies') or []:
            if a.get('status') != 'processed': continue
            used = {t['feed']: t.get('sha256') for t in a.get('timetables') or []}
            if out.setdefault(a['slug'], used) != used: out[a['slug']] = None
    return out

def _minutes(text):
    m = re.fullmatch(r'\s*(\d+):(\d+)(?::(\d+))?\s*', text or '')
    return int(m[1]) * 60 + int(m[2]) + int(m[3] or 0) / 60 if m else None

def _iso(date): return date if isinstance(date, datetime.date) else datetime.date.fromisoformat(date)

class Agency:
    _reports = {}

    def __init__(self, slug, run, stops, routes, root='tmp'):
        """stops: stop ids to read. routes: route ids or short names."""
        if (run, root) not in Agency._reports: Agency._reports[run, root] = recorded(run, root)
        used = Agency._reports[run, root].get(slug)
        if not used: raise WrongVersion(f'{slug}: the dry run has no one version of it on record')
        self.slug, self.visits, self.found, self._days, self._cal = slug, collections.defaultdict(list), {'stops': set(), 'routes': set()}, {}, []
        self.frequency_trips = self.repeats = 0
        for feed, sha in sorted(used.items()):
            path = f'{root}/feeds/{feed}.zip'
            if not sha or not os.path.exists(path): raise WrongVersion(f'{slug}: a zip the dry run read is missing here or has no hash on record')
            with open(path, 'rb') as f: body = f.read()
            if hashlib.sha256(body).hexdigest() != sha: raise WrongVersion(f'{slug}: a zip is not the version the dry run read')
            z = zipfile.ZipFile(io.BytesIO(body))
            inner = [z] if any(n.split('/')[-1] == 'stop_times.txt' for n in z.namelist()) else [zipfile.ZipFile(io.BytesIO(z.read(n))) for n in z.namelist() if n.lower().endswith('.zip')]
            for one in inner: self._read(one, set(map(str, stops)), set(map(str, routes)))

    def _table(self, z, name):
        path = next((n for n in z.namelist() if n.split('/')[-1] == name and '__MACOSX' not in n), None)
        if path is None: return
        rows = csv.reader(io.TextIOWrapper(z.open(path), 'utf-8-sig', errors='replace'), skipinitialspace=True)
        head = [h.strip() for h in next(rows, [])]
        for row in rows:
            if row: yield dict(zip(head, (v.strip() for v in row)))

    def _read(self, z, stops, routes):
        n = len(self._cal); days = collections.defaultdict(dict)
        for r in self._table(z, 'calendar_dates.txt'): days[r['date']][r['service_id']] = r['exception_type']
        self._cal.append((list(self._table(z, 'calendar.txt')), days))
        parent, names = {}, {}
        for r in self._table(z, 'stops.txt'): parent[r['stop_id']] = r.get('parent_station') or r['stop_id']; names[r['stop_id']] = r.get('stop_name', '')
        self.found['stops'] |= stops & (set(parent) | set(parent.values()))
        short = {r['route_id']: r.get('route_short_name') or r.get('route_long_name') or '' for r in self._table(z, 'routes.txt')}
        self.found['routes'] |= routes & (set(short) | set(short.values()))
        trips = {r['trip_id']: r for r in self._table(z, 'trips.txt') if r['route_id'] in routes or short.get(r['route_id']) in routes}
        every = collections.defaultdict(set)
        for r in self._table(z, 'frequencies.txt'):
            if r['trip_id'] not in trips: continue
            at, end, gap = _minutes(r['start_time']), _minutes(r['end_time']), float(r['headway_secs']) / 60
            while gap > 0 and at < end - 1e-9: every[r['trip_id']].add(round(at, 4)); at += gap
        self.frequency_trips += len(every)
        calls = collections.defaultdict(list)
        for r in self._table(z, 'stop_times.txt'):
            if r['trip_id'] in trips: calls[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], _minutes(r.get('departure_time') or r.get('arrival_time')), r.get('pickup_type') or '0', r.get('drop_off_type') or '0', r.get('stop_headsign') or ''))
        had = set()
        for id, v in calls.items():
            v.sort(key=lambda c: c[0]); t = trips[id]; station = [parent.get(c[1], c[1]) for c in v]
            if not any(c[1] in stops or s in stops for c, s in zip(v, station)): continue
            timed = [i for i, c in enumerate(v) if c[2] is not None]
            if not timed: continue
            times = [c[2] for c in v]
            for a, b in zip(timed, timed[1:]):
                for i in range(a + 1, b): times[i] = times[a] + (times[b] - times[a]) * (i - a) / (b - a)
            starts = sorted(every[id]) if id in every else [times[timed[0]]]
            path = tuple((c[1], times[i] and round(times[i] - times[timed[0]], 2)) for i, c in enumerate(v))
            for start in starts:
                if id in every:
                    bus = (t['route_id'], t['service_id'], t.get('trip_headsign', ''), path, start)
                    if bus in had: self.repeats += 1; continue
                    had.add(bus)
                for i, c in enumerate(v):
                    asked = {c[1], station[i]} & stops
                    if not asked or times[i] is None: continue
                    later = range(i + 1, len(v))
                    board = 'trip ends' if not later else 'no pickup' if c[3] == '1' else 'only another bay' if all(station[j] == station[i] for j in later) and len(set(station)) > 1 \
                        else 'nobody can get off' if all(v[j][4] == '1' for j in later) else 'yes'
                    b = Bus(int(times[i] - times[timed[0]] + start + 1e-6), c[5] or t.get('trip_headsign', ''), names.get(v[-1][1], ''), board, t.get('direction_id') or '', t['route_id'], (n, t['service_id']), id, c[1], c[2] is None, False)
                    for stop in asked:
                        for route in {t['route_id'], short.get(t['route_id'], '')} & routes: self.visits[route, stop].append(b)

    def services(self, date):
        """The services that run on a date, holiday exceptions applied."""
        d = _iso(date)
        if d not in self._days:
            key, day, on = d.strftime('%Y%m%d'), ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')[d.weekday()], set()
            for n, (cal, dates) in enumerate(self._cal):
                a = {r['service_id'] for r in cal if r['start_date'] <= key <= r['end_date'] and r[day] == '1'}
                for service, kind in dates.get(key, {}).items(): (a.add if kind == '1' else a.discard)(service)
                on |= {(n, s) for s in a}
            self._days[d] = frozenset(on)
        return self._days[d]

    def covers(self, date):
        """Whether the date is inside the days the agency's file has service for (any of its feeds, where it has several)."""
        key = _iso(date).strftime('%Y%m%d')
        for cal, dates in self._cal:
            days = [d for r in cal for d in (r['start_date'], r['end_date'])] + [d for d, kinds in dates.items() if '1' in kinds.values()]
            if days and min(days) <= key <= max(days): return True
        return False

    def buses(self, route, stop, date):
        """The buses of a date in time order, with the next day's before 6 AM after them (next_day), as minutes past 24:00."""
        d = _iso(date); on, after = self.services(d), self.services(d + datetime.timedelta(1)); all = self.visits.get((str(route), str(stop)), [])
        return sorted([b for b in all if b.service in on] + [b._replace(minute=b.minute + 1440, next_day=True) for b in all if b.minute < 360 and b.service in after], key=lambda b: b.minute)

def main():
    run, want, out, *days = sys.argv[1:]; days = dict(d.split('=') for d in days); asked = collections.defaultdict(list)
    for r in csv.reader(open(want), delimiter='\t', quoting=csv.QUOTE_NONE):
        if r and r[:3] != ['agency', 'route', 'stop']: asked[r[0]].append(tuple(r[1:3]))
    n = 0; missing = []; uncovered = []
    with open(out, 'w') as f:
        print(*'agency route stop day date minute time sign last_stop board direction bay estimated next_day trip'.split(), sep='\t', file=f)
        for slug, pairs in sorted(asked.items()):
            a = Agency(slug, run, {s for _, s in pairs}, {r for r, _ in pairs})
            missing += [f'{slug} {k} {x}' for k, i in (('routes', 0), ('stops', 1)) for x in sorted({p[i] for p in pairs} - a.found[k])]
            uncovered += [f'{slug} {date}' for date in days.values() if not a.covers(date)]
            for route, stop in sorted(set(pairs)):
                for day, date in days.items():
                    for b in a.buses(route, stop, date):
                        n += 1; print(slug, route, stop, day, date, b.minute, f'{b.minute // 60}:{b.minute % 60:02d}', b.sign, b.last_stop, b.board, b.direction, b.bay, int(b.estimated), int(b.next_day), b.trip, sep='\t', file=f)
    print(f'{len(asked)} agencies, {n} buses; {len(missing)} routes or stops not in their zip; {len(uncovered)} agency dates outside what the file covers'
          + ('' if os.environ.get('CI') else ''.join('\n  ' + m for m in missing + uncovered)))
    with open(out + '.missing', 'w') as f: f.writelines(m + '\n' for m in ['not in the zip: ' + m for m in missing] + ['date not covered: ' + u for u in uncovered])

if __name__ == '__main__': main()
