import JSZip from 'jszip';

/** Small feeds with "every N minutes" rows as real agencies write them, for frequency-dedupe.test.ts and frequencyRepeats-7659.test.ts. */
export function hm(mins: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}:00`;
}
export const m = (time: string) => {
  const [h, min] = time.split(':').map(Number);
  return h * 60 + min;
};

// uga trip 1119047 (M Milledge template, first stop 00:00): two window sets over the same hours.
export const M_WINDOWS: Array<[string, string, number]> = [
  ['07:00', '08:00', 2100], ['08:00', '16:30', 1080], ['16:30', '18:30', 2100],
  ['07:00', '07:30', 2100], ['07:30', '08:30', 1050], ['08:30', '09:00', 700],
  ['09:00', '15:00', 525], ['15:00', '16:30', 700], ['16:30', '18:30', 1050],
];
// The 39 scheduled M Milledge trips in the same feed (first departures).
export const M_SCHEDULED = '07:00 07:30 07:45 08:08 08:27 08:30 08:45 09:00 09:15 09:30 09:45 10:00 10:15 10:30 10:45 11:00 11:15 11:30 11:45 12:00 12:15 12:30 12:45 13:00 13:15 13:30 13:45 14:00 14:15 14:30 14:45 15:23 15:40 16:08 16:30 16:53 17:15 17:38 18:00'.split(' ');
// uga templates 1140532 / 1140533 (L Eastside) and the 24 scheduled L trips.
export const L_WINDOWS: Array<[string, string, string, number]> = [
  ['l-am', '07:00', '07:30', 1350], ['l-am', '07:30', '09:00', 900], ['l-am', '09:00', '10:00', 675],
  ['l-am', '10:00', '10:30', 900], ['l-am', '10:30', '11:59', 1350],
  ['l-pm', '12:00', '15:00', 1350], ['l-pm', '15:00', '18:30', 2700],
];
export const L_SCHEDULED = '07:00 07:45 08:30 09:01 09:15 09:38 10:00 10:23 10:45 11:08 11:30 11:53 12:16 12:38 13:01 13:23 13:46 14:08 14:31 14:53 15:38 16:23 17:08 17:53'.split(' ');

export function ugaFixtureZip(): JSZip {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Campus Transit,https://example.test,America/New_York\n');
  zip.file('routes.txt', [
    'route_id,route_short_name,route_long_name,route_type',
    '5738,M,Milledge,3',
    '5746,L,Eastside Limited,3',
    '9000,T,Template Only,3',
    '9100,E,Evening Extension,3',
  ].join('\n') + '\n');
  zip.file('stops.txt', [
    'stop_id,stop_name,stop_lat,stop_lon',
    'm1,Milledge Start,33.94,-83.37', 'm2,Milledge Middle,33.93,-83.38', 'm3,Milledge End,33.92,-83.39',
    'l1,Eastside Start,33.95,-83.33', 'l2,Eastside End,33.96,-83.30',
    't1,Template Start,33.90,-83.40', 't2,Template End,33.89,-83.41',
    'e1,Evening Start,33.97,-83.42', 'e2,Evening End,33.98,-83.43',
  ].join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,20250101,20271231\n');
  zip.file('shapes.txt', [
    'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
    'shm,33.94,-83.37,1', 'shm,33.93,-83.38,2', 'shm,33.92,-83.39,3',
    'shl,33.95,-83.33,1', 'shl,33.96,-83.30,2',
    'sht,33.90,-83.40,1', 'sht,33.89,-83.41,2',
    'she,33.97,-83.42,1', 'she,33.98,-83.43,2',
  ].join('\n') + '\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const stopTimes = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  const frequencies = ['trip_id,start_time,end_time,headway_secs'];

  // M Milledge: 00:00 template with both window sets, plus the full timetable.
  trips.push('5738,wk,m-template,,,shm');
  stopTimes.push(`m-template,${hm(0)},${hm(0)},m1,1`, `m-template,${hm(17)},${hm(17)},m2,2`, `m-template,${hm(35)},${hm(35)},m3,3`);
  for (const [start, end, secs] of M_WINDOWS) frequencies.push(`m-template,${start}:00,${end}:00,${secs}`);
  M_SCHEDULED.forEach((time, i) => {
    const start = m(time);
    trips.push(`5738,wk,m${i},,,shm`);
    stopTimes.push(`m${i},${hm(start)},${hm(start)},m1,1`, `m${i},${hm(start + 17)},${hm(start + 17)},m2,2`, `m${i},${hm(start + 35)},${hm(start + 35)},m3,3`);
  });

  // L Eastside: two 00:00 templates (no overlap between them), plus the timetable.
  for (const id of ['l-am', 'l-pm']) {
    trips.push(`5746,wk,${id},,,shl`);
    stopTimes.push(`${id},${hm(0)},${hm(0)},l1,1`, `${id},${hm(45)},${hm(45)},l2,2`);
  }
  for (const [id, start, end, secs] of L_WINDOWS) frequencies.push(`${id},${start}:00,${end}:00,${secs}`);
  L_SCHEDULED.forEach((time, i) => {
    const start = m(time);
    trips.push(`5746,wk,l${i},,,shl`);
    stopTimes.push(`l${i},${hm(start)},${hm(start)},l1,1`, `l${i},${hm(start + 45)},${hm(start + 45)},l2,2`);
  });

  // The M template's overlapping window sets on their own (no timetable): the first set
  // (18 min midday) must not stack with the second.
  trips.push('9000,wk,t-template,,,sht');
  stopTimes.push(`t-template,${hm(0)},${hm(0)},t1,1`, `t-template,${hm(35)},${hm(35)},t2,2`);
  for (const [start, end, secs] of M_WINDOWS) frequencies.push(`t-template,${start}:00,${end}:00,${secs}`);

  // A route whose template repeats a 07:00-18:00 timetable every 15 minutes but also
  // carries an evening window the timetable never reaches: the evening keeps its service.
  trips.push('9100,wk,e-template,,,she');
  stopTimes.push(`e-template,${hm(0)},${hm(0)},e1,1`, `e-template,${hm(20)},${hm(20)},e2,2`);
  frequencies.push('e-template,07:00:00,18:00:00,900', 'e-template,19:00:00,22:00:00,1800');
  for (let start = 7 * 60; start < 18 * 60; start += 15) {
    trips.push(`9100,wk,e${start},,,she`);
    stopTimes.push(`e${start},${hm(start)},${hm(start)},e1,1`, `e${start},${hm(start + 20)},${hm(start + 20)},e2,2`);
  }

  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', stopTimes.join('\n') + '\n');
  zip.file('frequencies.txt', frequencies.join('\n') + '\n');
  return zip;
}

// clemson-cat 20501230 zip, route TL-69 (Gold), service TL-272 (Mon-Fri): three TransLoc
// block trips on one stop pattern, every 1213 s. Gold_02 runs 15 min behind Gold_01 until
// 13:45, then Gold_03 restarts 0.7 min behind Gold_01's 13:44 pass. Only the first and last
// stops are timed (the block's start and end), as in the feed.
export const GOLD_STOPS: Array<[string, number, number]> = [
  ['TL-301', 34.6860294, -82.8250393], ['TL-302', 34.6876091, -82.8191632], ['TL-303', 34.6849145, -82.8158081],
  ['TL-304', 34.68407, -82.8171458], ['TL-305', 34.6838809, -82.8194462], ['TL-308', 34.6797698, -82.8301056],
  ['TL-309', 34.6798291, -82.8348944], ['TL-310', 34.6765561, -82.8410815], ['TL-306', 34.6776148, -82.8301743],
  ['TL-307', 34.6790709, -82.8301814],
];
export const GOLD_BLOCKS: Array<[string, string, string]> = [
  ['TL-4257', '07:00', '18:07'], ['TL-4258', '07:15', '13:45'], ['TL-4259', '13:45', '17:52'],
];

export function clemsonGoldFixtureZip(): JSZip {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Clemson Area Transit,https://example.test,America/New_York\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nTL-69,Gold,Gold Route,3\n');
  zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon', ...GOLD_STOPS.map(([id, lat, lon]) => `${id},${id},${lat},${lon}`)].join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nTL-272,1,1,1,1,1,0,0,20240819,20501230\n');
  zip.file('shapes.txt', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...GOLD_STOPS.map(([, lat, lon], i) => `TL-69,${lat},${lon},${i + 1}`)].join('\n') + '\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const stopTimes = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  const frequencies = ['trip_id,start_time,end_time,headway_secs'];
  for (const [tripId, start, end] of GOLD_BLOCKS) {
    trips.push(`TL-69,TL-272,${tripId},,0,TL-69`);
    GOLD_STOPS.forEach(([stopId], i) => {
      const time = i === 0 ? `${start}:00` : i === GOLD_STOPS.length - 1 ? `${end}:00` : '';
      stopTimes.push(`${tripId},${time},${time},${stopId},${i === 0 ? 1 : i * 10 + 10}`);
    });
    frequencies.push(`${tripId},${start}:00,${end}:00,1213`);
  }
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', stopTimes.join('\n') + '\n');
  zip.file('frequencies.txt', frequencies.join('\n') + '\n');
  return zip;
}

// cue-bus zip, route TL-2, service TL-10: two early trips written as single-trip frequency
// rows (TL-739 05:15-05:46 and TL-740 05:50-06:21, 1727 s) next to the scheduled timetable
// (06:00, 06:30, 07:07, ...). Two stops; every trip takes 31 min, as TL-739/TL-740 do.
export function cueBusFixtureZip(): JSZip {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,CUE,https://example.test,America/New_York\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nTL-2,Gold,Nutley,3\n');
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\nTL-48,Start,38.846,-77.306\nTL-60,Nutley Street,38.883,-77.229\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nTL-10,1,1,1,1,1,0,0,20250101,20271231\n');
  zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,38.846,-77.306,1\nsh,38.883,-77.229,2\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const stopTimes = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  const starts = ['05:15', '05:50', '06:00', '06:30', '07:07', '07:37', '08:14', '08:45'];
  for (const start of starts) {
    trips.push(`TL-2,TL-10,t${start},Nutley Street,0,sh`);
    stopTimes.push(`t${start},${hm(m(start))},${hm(m(start))},TL-48,1`, `t${start},${hm(m(start) + 31)},${hm(m(start) + 31)},TL-60,2`);
  }
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', stopTimes.join('\n') + '\n');
  zip.file('frequencies.txt', 'trip_id,start_time,end_time,headway_secs\nt05:15,05:15:00,05:46:00,1727\nt05:50,05:50:00,06:21:00,1727\n');
  return zip;
}
