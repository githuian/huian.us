// DEMO DATA — generated, not the real iRacing schedule.
// Replace with the output of scripts/fetch-iracing.mjs (same shape) for real data.
//
// Normalized shape (what the app reads):
// {
//   season: { name, start, end, generated },
//   series: [{
//     id, name, category: 'oval'|'sports_car'|'formula_car'|'dirt_oval'|'dirt_road',
//     license: 'R'|'D'|'C'|'B'|'A', official: bool, fixedSetup: bool, multiclass: bool,
//     cars: [string],
//     sessions: { repeatMinutes: number|null, offsetMinutes: number, fixedTimesUtc: [ 'HH:MM' ] },
//     weeks: [{ week, start, track, config,
//               laps: number|null, minutes: number|null,   // one of them is the official limit
//               estMinutes: number }]                       // always set: real or estimated duration
//   }]
// }
(function () {
  if (window.SCHEDULE_DATA) return; // real schedule (data/schedule.js) already loaded
  let seed = 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const pick = (a) => a[Math.floor(rnd() * a.length)];

  // approx lap time in seconds per track (used to estimate lap-limited race duration)
  const tracks = {
    oval: [
      ['Charlotte Motor Speedway', 'Oval', 30], ['Daytona International Speedway', 'Oval', 48],
      ['Martinsville Speedway', 'Oval', 20], ['Bristol Motor Speedway', 'Oval', 16],
      ['Phoenix Raceway', 'Oval', 27], ['Talladega Superspeedway', 'Oval', 50],
      ['Iowa Speedway', 'Oval', 23], ['Lanier National Speedway', 'Asphalt', 15],
      ['Watkins Glen International', 'Cup', 72], ['Kansas Speedway', 'Oval', 30],
    ],
    road: [
      ['Spa-Francorchamps', 'Grand Prix Pits', 138], ['Road America', 'Full Course', 135],
      ['Mount Panorama Circuit', '', 125], ['Suzuka International Racing Course', 'Grand Prix', 128],
      ['Nürburgring Grand-Prix-Strecke', 'GP', 115], ['Okayama International Circuit', 'Full Course', 92],
      ['Lime Rock Park', 'Full Course', 58], ['Silverstone Circuit', 'Grand Prix', 118],
      ['Circuit de Barcelona Catalunya', 'Grand Prix', 104], ['Laguna Seca', 'Full Course', 85],
      ['Interlagos', 'Grand Prix', 93], ['Monza', 'Grand Prix', 110], ['Sebring International Raceway', 'International', 128],
      ['Summit Point Raceway', 'Summit Point Raceway', 75], ['Tsukuba Circuit', '2000 Full', 66],
    ],
    dirt_oval: [
      ['Eldora Speedway', 'Dirt', 17], ['Williams Grove Speedway', 'Dirt', 16],
      ['Knoxville Raceway', 'Dirt', 16], ['USA International Speedway', 'Dirt', 17],
      ['Volusia Speedway Park', 'Dirt', 16], ['Lincoln Speedway', 'Dirt', 15],
    ],
    dirt_road: [
      ['Wild Horse Pass Motorsports Park', 'Rallycross', 55], ['Lånkebanen', 'Rallycross Long', 50],
      ['Atlanta Motor Speedway', 'Rallycross Long', 60], ['Daytona Rallycross', 'Rallycross', 58],
    ],
  };

  const defs = [
    // name, category, license, cars, official, fixed, multiclass, repeatMin, offset, mode ('laps'|'time'|'mixed'), baseLen
    ['Mini Stock Rookie Series', 'oval', 'R', ['Mini Stock'], true, true, false, 30, 15, 'laps', 25],
    ['Street Stock Fixed', 'oval', 'D', ['Street Stock - Casino'], true, true, false, 30, 0, 'laps', 40],
    ['ARCA Menards Series', 'oval', 'C', ['ARCA Menards Chevrolet Impala', 'ARCA Menards Ford Fusion', 'ARCA Menards Toyota Camry'], true, false, false, 60, 0, 'laps', 60],
    ['NASCAR Cup Series Open', 'oval', 'B', ['Next Gen Chevrolet Camaro', 'Next Gen Ford Mustang', 'Next Gen Toyota Camry'], true, false, false, 120, 45, 'laps', 90],
    ['Draft Master Challenge', 'oval', 'D', ['Xfinity Chevrolet Camaro', 'Gen 4 Cup'], true, true, false, 60, 30, 'laps', 30],
    ['Late Model Tour', 'oval', 'C', ['Super Late Model'], true, false, false, 60, 15, 'laps', 75],
    ['Global Mazda MX-5 Cup', 'sports_car', 'R', ['Global Mazda MX-5 Cup'], true, true, false, 30, 15, 'laps', 10],
    ['GR86 Cup', 'sports_car', 'R', ['Toyota GR86'], true, true, false, 30, 0, 'time', 20],
    ['Ferrari GT3 Challenge', 'sports_car', 'D', ['Ferrari 296 GT3'], true, true, false, 60, 45, 'time', 30],
    ['Porsche Cup Series', 'sports_car', 'D', ['Porsche 911 GT3 Cup (992)'], true, true, false, 60, 15, 'time', 30],
    ['GT Sprint Series', 'sports_car', 'C', ['BMW M4 GT3', 'Ferrari 296 GT3', 'Mercedes-AMG GT3', 'Porsche 911 GT3 R (992)'], true, false, false, 120, 0, 'time', 40],
    ['GT Endurance Series', 'sports_car', 'B', ['BMW M4 GT3', 'Audi R8 LMS EVO II GT3', 'Mercedes-AMG GT3'], true, false, false, 120, 60, 'time', 60],
    ['IMSA Sportscar Championship', 'sports_car', 'B', ['Cadillac V-Series.R GTP', 'Porsche 963 GTP', 'Dallara P217 LMP2', 'BMW M4 GT3'], true, false, true, 120, 30, 'time', 60],
    ['IMSA Endurance Series', 'sports_car', 'A', ['Porsche 963 GTP', 'Acura ARX-06 GTP', 'Dallara P217 LMP2', 'Ferrari 296 GT3'], true, false, true, null, 0, 'time', 180],
    ['Global Endurance Tour', 'sports_car', 'C', ['Ligier JS P320', 'Porsche 718 Cayman GT4', 'BMW M4 GT4'], true, false, true, 120, 0, 'time', 45],
    ['Production Car Challenge', 'sports_car', 'R', ['Toyota GR86', 'Renault Clio', 'Mazda MX-5 Cup'], true, true, false, 60, 0, 'time', 15],
    ['Formula Vee', 'formula_car', 'R', ['Formula Vee'], true, true, false, 30, 0, 'laps', 10],
    ['F4 Championship', 'formula_car', 'D', ['FIA F4'], true, true, false, 60, 15, 'time', 25],
    ['Formula 2000', 'formula_car', 'D', ['Dallara IR-01 (Ray FF1600)'], true, false, false, 60, 30, 'time', 20],
    ['Super Formula Lights', 'formula_car', 'C', ['Super Formula Lights'], true, true, false, 120, 15, 'time', 30],
    ['Grand Prix Series', 'formula_car', 'A', ['Mercedes-AMG W13 E Performance'], true, false, false, 120, 0, 'laps', 25],
    ['Indy Pro 2000', 'formula_car', 'C', ['Indy Pro 2000 PM-18'], true, false, false, 60, 45, 'laps', 25],
    ['IndyCar Series', 'formula_car', 'B', ['Dallara IR18'], true, false, false, 120, 30, 'mixed', 45],
    ['Dirt Mini Stock Rookie', 'dirt_oval', 'R', ['Dirt Mini Stock'], true, true, false, 30, 0, 'laps', 20],
    ['World of Outlaws Sprint Car', 'dirt_oval', 'B', ['410 Sprint Car'], true, false, false, 60, 30, 'laps', 30],
    ['Dirt Late Model Series', 'dirt_oval', 'C', ['Super Late Model (dirt)'], true, false, false, 60, 0, 'laps', 40],
    ['Rallycross Series', 'dirt_road', 'D', ['VW Beetle Lite', 'Ford Fiesta RS WRC'], true, true, false, 30, 15, 'laps', 6],
    ['Pro Truck Off-Road', 'dirt_road', 'R', ['Pro 2 Lite'], true, true, false, 30, 0, 'laps', 8],
    ['Unranked Endurance Fun Run', 'sports_car', 'C', ['Porsche 911 GT3 R (992)', 'Ferrari 296 GT3'], false, false, false, null, 0, 'time', 120],
    ['Unranked Short Track Night', 'oval', 'R', ['Legends Ford \'34 Coupe'], false, true, false, 30, 0, 'laps', 30],
  ];

  const trackPool = (cat) => cat === 'oval' ? tracks.oval : cat === 'dirt_oval' ? tracks.dirt_oval
    : cat === 'dirt_road' ? tracks.dirt_road : tracks.road;

  const seasonStart = new Date(Date.UTC(2026, 11, 15));
  const series = defs.map((d, i) => {
    const [name, category, license, cars, official, fixedSetup, multiclass, repeat, offset, mode, base] = d;
    const pool = trackPool(category);
    const weeks = [];
    for (let w = 1; w <= 12; w++) {
      const [track, config, lapSec] = pick(pool);
      const start = new Date(seasonStart.getTime() + (w - 1) * 7 * 864e5).toISOString().slice(0, 10);
      let laps = null, minutes = null, est;
      const useTime = mode === 'time' || (mode === 'mixed' && lapSec > 60);
      if (useTime) {
        minutes = Math.max(10, Math.round((base * (0.75 + rnd() * 0.6)) / 5) * 5);
        est = minutes;
      } else {
        // pick laps so race roughly lands near base minutes
        const targetMin = base * (0.7 + rnd() * 0.7);
        laps = Math.max(5, Math.round((targetMin * 60) / lapSec / 5) * 5);
        est = Math.round((laps * lapSec * 1.08) / 60); // +8% for cautions/rolling start
      }
      weeks.push({ week: w, start, track, config, laps, minutes, estMinutes: est });
    }
    const fixedTimesUtc = repeat ? [] : ['13:00', '19:00'];
    return {
      id: 1000 + i, name, category, license, official, fixedSetup, multiclass, cars,
      sessions: { repeatMinutes: repeat, offsetMinutes: offset, fixedTimesUtc },
      weeks,
    };
  });

  window.SCHEDULE_DATA = {
    season: { name: '2027 Season 1 (DEMO DATA)', start: '2026-12-15', end: '2027-03-15', generated: 'demo' },
    series,
  };
})();
