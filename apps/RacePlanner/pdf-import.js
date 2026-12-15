/* Race Planner — turn iRacing's season schedule PDF into the app's schedule data, in the browser.
 *
 * A port of tools/parse_schedule_pdf.py: same rules, same output. It reads the PDF's text with pdf.js
 * (vendor/pdfjs, loaded only when a PDF is imported) and the same correction lists as the Python tool:
 * tools/fixed_setup.txt, tools/start_times.txt and tools/track_lengths.json. Nothing is uploaded.
 * Change both parsers together.
 */
(function (root) {
  const SECTIONS = { 'OVAL': 'oval', 'SPORTS CAR': 'sports_car', 'FORMULA CAR': 'formula_car',
    'DIRT OVAL': 'dirt_oval', 'DIRT ROAD': 'dirt_road', 'UNRANKED': 'unranked' };
  // Typical average race speed (mph) used to turn laps into an estimated duration.
  const AVG_MPH = { oval: 110, sports_car: 88, formula_car: 100, dirt_oval: 70, dirt_road: 50, unranked: 95 };
  const RE_CLASS_HDR = /^([RDCBA]) Class Series \((.+?)\)\s*$/;
  const RE_LICENSE = /(?:\(\d\.\d\)|\b\d\.\d)\s*-->/; // "Rookie (1.0) -->" (preliminary PDF) or "Rookie 1.0 -->"
  const RE_WEEK = /^Week (\d+) \((\d{4}-\d{2}-\d{2})\)\s*(.*)$/;
  const RE_SIMDATE = /^\(\d{4}-\d{2}-\d{2} \d{2}:\d{2} .*\)$/;
  const RE_TOC = /(\. ){5,}/;
  const WORDNUM = { 'thirty': 30, 'fifteen': 15, 'twenty': 20, 'forty-five': 45 };

  const ws = (s) => s.replace(/\s+/g, ' ');
  // Python's round(): halves go to the even neighbour.
  const pyRound = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };

  /** A series name's words without its season ("2027 Season 1"), ignoring order, case and punctuation. */
  function seriesKey(name) {
    const words = name.replace(/\b20\d\d\b|\bseason\s*\d*/gi, ' ').toLowerCase().match(/[a-z0-9']+/g) || [];
    return [...new Set(words)].sort().join(' ');
  }

  /** The correction lists, from the text of fixed_setup.txt / start_times.txt and the track_lengths.json object. */
  function makeConfig(fixedText, startText, trackLengths) {
    const lines = (t) => t.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
    const fixed = new Set(lines(fixedText).map(seriesKey));
    const starts = new Map(lines(startText).map((l) => {
      const i = l.lastIndexOf('='); const [h, m] = l.slice(i + 1).trim().split(':');
      return [seriesKey(l.slice(0, i)), Number(h) * 60 + Number(m)];
    }));
    const lengths = trackLengths.lengths;
    return { fixed, starts, defaults: trackLengths.default, lengths,
      lengthKeys: Object.keys(lengths).sort((a, b) => b.length - a.length) };
  }

  function trackMiles(cfg, track, config, category) {
    const t = track.toLowerCase().trim();
    const full = config ? `${t} - ${config.toLowerCase().trim()}` : t;
    // longest matching key wins: exact config, then prefixes ("iowa speedway - oval - 2011" -> "iowa speedway")
    for (const key of cfg.lengthKeys) {
      if (full === key || full.startsWith(key + ' -') || full.startsWith(key + ' ')) return cfg.lengths[key];
    }
    if (category === 'dirt_road' || full.includes('rallycross') || full.includes('rallyx') || full.includes('dirt road')) return 0.6;
    return cfg.defaults[category] ?? 1.5;
  }

  /** Turn the free-text frequency line into {repeatMinutes, offsetMinutes, fixedTimesUtc, raw}. */
  function parseSessions(text) {
    let t = text.toLowerCase();
    // "Open Qualifier every hour at :15 - Race every hour at :45" / "Races ... | Qualifying ...": keep the race part.
    const parts = t.split(/\s\|\s|\s-\s/).filter((p) => !p.includes('qualif'));
    t = parts.join(' ') || t;
    for (const [w, n] of Object.entries(WORDNUM)) t = t.split(w + ' minutes').join(`${n} minutes`);
    const out = { repeatMinutes: null, offsetMinutes: 0, fixedTimesUtc: [], raw: text.trim() };
    const mins = [...t.matchAll(/:(\d{2})/g)].map((m) => Number(m[1]));
    if (t.includes('half past')) mins.push(30);
    let m;
    if ((m = t.match(/(?:at |^races )(\d{1,2}) past/))) mins.push(Number(m[1]));
    if ((m = t.match(/hourly on the (\d{1,2})/))) mins.push(Number(m[1]));

    let repeat = null;
    if ((m = t.match(/every (\d+) minutes/))) repeat = Number(m[1]);
    else if ((m = t.match(/every (?:odd |even )?(\d+) hours/))) repeat = Number(m[1]) * 60;
    else if (/every hour|hourly|on the hour every hour/.test(t)) repeat = 60;
    else if (mins.length >= 2 && !t.includes('gmt')) { // "Races at :15 and :45"
      const ms = [...new Set(mins)].sort((a, b) => a - b);
      const gaps = new Set(ms.map((a, i) => (i + 1 < ms.length ? ms[i + 1] : ms[0] + 60) - a));
      if (gaps.size === 1) repeat = [...gaps][0];
    }

    if (repeat && !t.includes('gmt')) {
      out.repeatMinutes = repeat;
      let off = mins.length ? Math.min(...mins) : 0;
      if (t.includes('every odd')) off += 60;
      out.offsetMinutes = off % repeat;
      return out;
    }
    // Day-specific schedules ("every other Saturday at 4 & 15 GMT and Sunday at 0 GMT"): keep the hours.
    const hours = new Set();
    for (const grp of t.matchAll(/((?:\d{1,2}(?::\d{2})?\s*(?:,|&|and)?\s*)+)gmt/g)) {
      for (const h of grp[1].match(/\d{1,2}(?::\d{2})?/g) || []) {
        const [hh, mm] = h.split(':');
        hours.add(`${String(Number(hh)).padStart(2, '0')}:${mm || '00'}`);
      }
    }
    out.fixedTimesUtc = [...hours].sort();
    return out;
  }

  /** Race length from a week block's text -> [laps, minutes]. */
  function parseLength(block) {
    const text = block.join(' ');
    let m;
    if ((m = text.match(/F:(\d+)L/))) return [Number(m[1]), null]; // dirt: heat / consolation / feature
    const hits = [...text.matchAll(/(\d+)\s*(laps|mins)\b/g)];
    if (!hits.length) return [null, null];
    // "25 laps" followed by "30 mins" is a lap race with a time cap: the laps are the length.
    const lapHits = hits.filter((h) => h[2] === 'laps');
    const [, n, unit] = lapHits.length ? lapHits[lapHits.length - 1] : hits[hits.length - 1];
    return unit === 'laps' ? [Number(n), null] : [null, Number(n)];
  }

  const splitCars = (text) => text.split(/,\s*(?![^()]*\))/).map((c) => c.trim()).filter(Boolean);

  /** The schedule's series from the PDF's text lines (as parse() in parse_schedule_pdf.py). */
  function parseLines(allLines, cfg) {
    // The table of contents lists every series name exactly ("Name . . . . ."): use it to find sections.
    const toc = allLines.filter((l) => RE_TOC.test(l)).map((l) => l.replace(/(\s*\.)+\s*$/, '').trim());
    const names = new Set(), tocClass = new Map();
    let lic = 'R', cat = 'unranked';
    for (let t of toc) {
      t = ws(t);
      const m = t.match(RE_CLASS_HDR);
      if (m) { lic = m[1]; cat = SECTIONS[m[2].trim()] || 'unranked'; } else if (!(t.toUpperCase() in SECTIONS)) {
        names.add(t); tocClass.set(t, [lic, cat]);
      }
    }
    let bodyStart = 0;
    allLines.forEach((l, i) => { if (RE_TOC.test(l)) bodyStart = i + 1; });
    const lines = allLines.slice(bodyStart);
    const norm = (s) => ws(s).trim();

    const licIdx = [];
    lines.forEach((l, i) => { if (RE_LICENSE.test(l)) licIdx.push(i); });
    // The series name is the nearest line above each license line that is a TOC entry.
    const nameIdx = licIdx.map((li) => {
      for (let k = li - 1; k >= 0; k--) if (names.has(norm(lines[k]))) return k;
      throw new Error(`No series name found above line "${lines[li]}".`);
    });
    const series = [];
    licIdx.forEach((li, n) => {
      const j = nameIdx[n];
      const name = lines[j].trim();
      const carsText = lines.slice(j + 1, li).map((l) => l.trim()).join(' ');
      // Class + category from the table of contents (the body sometimes puts a section header too early).
      const [sLic, sCat] = tocClass.get(norm(name));
      const end = n + 1 < licIdx.length ? nameIdx[n + 1] : lines.length;
      const sec = lines.slice(li, end);
      const freqLine = sec.length > 1 && !sec[1].startsWith('Min entries') ? sec[1] : '';
      const perWeekCars = carsText.toLowerCase().startsWith('see race week');

      const weeks = []; let cur = null;
      for (const l of sec) {
        const m = l.match(RE_WEEK);
        if (m) {
          if (cur) weeks.push(cur);
          cur = { week: Number(m[1]), start: m[2], head: [m[3].trim()], body: [], sim: false };
        } else if (cur) {
          if (!cur.sim) { if (RE_SIMDATE.test(l.trim())) cur.sim = true; else cur.head.push(l.trim()); } else cur.body.push(l.trim());
        }
      }
      if (cur) weeks.push(cur);
      const outWeeks = weeks.map((w) => {
        let trackFull, wcars = null;
        if (perWeekCars) { trackFull = w.head[0]; wcars = splitCars(w.head.slice(1).join(' ')); } else trackFull = w.head.join(' ');
        trackFull = ws(trackFull).trim();
        const p = trackFull.indexOf(' - ');
        const track = p < 0 ? trackFull : trackFull.slice(0, p);
        let config = p < 0 ? '' : trackFull.slice(p + 3);
        const half = config.split(' - ');
        if (half.length % 2 === 0 && half.slice(0, half.length / 2).join('\u0000') === half.slice(half.length / 2).join('\u0000')) {
          config = half.slice(0, half.length / 2).join(' - ');
        }
        const [laps, minutes] = parseLength(w.body);
        const cond = w.body.join(' ');
        let est = minutes;
        if (est == null && laps) {
          const miles = trackMiles(cfg, track, config, sCat);
          let mph = AVG_MPH[sCat];
          if ((sCat === 'oval' || sCat === 'unranked') && !config.toLowerCase().includes('rallycross')) {
            mph = Math.min(65 + 40 * miles, 180); // short tracks are much slower than superspeedways
          }
          est = Math.max(1, pyRound(laps * miles / mph * 60 * 1.08));
        }
        const wk = { week: w.week, start: w.start, track: track.trim(), config: config.trim(),
          laps, minutes, estMinutes: est || 0,
          rain: cond.includes('Rain possible'), start_type: cond.includes('Standing start') ? 'standing' : 'rolling' };
        if (wcars && wcars.length) wk.cars = wcars;
        return wk;
      });
      const allCond = weeks.map((w) => w.body.join(' ')).join(' ');
      const cars = !perWeekCars ? splitCars(carsText) : [...new Set(outWeeks.flatMap((w) => w.cars || []))].sort();
      const sessions = parseSessions(freqLine);
      const first = cfg.starts.get(seriesKey(name));
      if (first !== undefined && sessions.repeatMinutes) sessions.offsetMinutes = first % sessions.repeatMinutes;
      series.push({
        id: n + 1, name: ws(name), category: sCat, license: sLic, official: sCat !== 'unranked',
        fixedSetup: /\bfixed\b/i.test(name) || cfg.fixed.has(seriesKey(name)),
        multiclass: allCond.includes('Grid by class'), team: lines[li].includes('Team racing'),
        cars, sessions, weeks: outWeeks,
      });
    });
    return series;
  }

  /** The whole schedule object (as main() in parse_schedule_pdf.py writes it). */
  function buildSchedule(series, sourceName, now = new Date()) {
    const starts = series.flatMap((s) => s.weeks.map((w) => w.start)).sort();
    const counts = new Map();
    for (const s of series) if (s.weeks.length && s.weeks[0].week === 1) counts.set(s.weeks[0].start, (counts.get(s.weeks[0].start) || 0) + 1);
    let wk1 = null, best = 0;
    for (const [d, c] of counts) if (c > best) { wk1 = d; best = c; }
    const season = series.map((s) => s.name).join(' ').match(/20\d\d Season \d/);
    if (!series.length || !wk1) throw new Error("This doesn't look like an iRacing season schedule PDF: no series found.");
    const end = new Date(Date.parse(starts[starts.length - 1]) + 6 * 864e5).toISOString().slice(0, 10);
    return {
      season: { name: season ? season[0] : 'Current season', start: wk1, end,
        generated: now.toISOString().replace(/\.\d{3}Z$/, '+00:00'), source: sourceName },
      series,
    };
  }

  /** Text lines of a PDF, the way the Python tool's pypdf sees them: a new line wherever the text moves up or
   * down, minus each page's page number at the bottom. `pdfjs` is the loaded pdf.js module. */
  async function pdfLines(pdfjs, data) {
    const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    const lines = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      let cur = null, lastY = null;
      for (const it of items) {
        const y = it.transform[5];
        if (y < 30) continue; // the page number
        if (cur !== null && Math.abs(y - lastY) > 1) { lines.push(cur.trimEnd()); cur = ''; }
        cur = (cur ?? '') + it.str; lastY = y;
      }
      if (cur !== null) lines.push(cur.trimEnd());
      page.cleanup();
    }
    await doc.destroy();
    return lines;
  }

  /** In the browser: a File (the PDF) -> schedule object. Fetches pdf.js and the correction lists on first use. */
  async function parsePdfFile(file, base = '') {
    const get = async (p) => { const r = await fetch(base + p, { cache: 'no-cache' }); if (!r.ok) throw new Error(`Couldn't load ${p}.`); return r; };
    const [pdfjs, fixedText, startText, lengths] = await Promise.all([
      import(new URL(base + 'vendor/pdfjs/pdf.min.mjs', location.href).href),
      get('tools/fixed_setup.txt').then((r) => r.text()),
      get('tools/start_times.txt').then((r) => r.text()),
      get('tools/track_lengths.json').then((r) => r.json()),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(base + 'vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    let lines;
    try { lines = await pdfLines(pdfjs, new Uint8Array(await file.arrayBuffer())); } catch (e) {
      throw new Error(`Couldn't read that PDF (${e.message || e}).`);
    }
    return buildSchedule(parseLines(lines, makeConfig(fixedText, startText, lengths)), file.name);
  }

  const api = { seriesKey, makeConfig, parseSessions, parseLength, parseLines, buildSchedule, pdfLines, parsePdfFile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.RP_PDF = api;
})(typeof window !== 'undefined' ? window : globalThis);
