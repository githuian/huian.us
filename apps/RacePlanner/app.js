/* Race Planner — iRacing schedule browser with duration & time filters. No build step, no deps. */
(async () => {
  const BUILTIN = window.SCHEDULE_DATA;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CATS = { oval: 'Oval', sports_car: 'Sports car', formula_car: 'Formula car', dirt_oval: 'Dirt oval', dirt_road: 'Dirt road', unranked: 'Unranked' };
  const LICS = ['R', 'D', 'C', 'B', 'A'];
  const tzOffset = new Date().getTimezoneOffset(); // minutes, UTC - local

  // ---------- persistent user data ----------
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => {
      localStorage.setItem(k, JSON.stringify(v));
      if (window.RP_CLOUD) window.RP_CLOUD.set(k, v); // also saved to your account (gate.js)
    },
  };
  // ---------- schedule source: built-in, or JSON from a URL (?schedule=… or the last one imported) ----------
  const MAX_BYTES = 10 * 1024 * 1024;
  const params = new URLSearchParams(location.search);
  const srcUrl = params.get('schedule') || store.get('rp.scheduleUrl', '') || '';
  // A schedule imported from iRacing's PDF is kept on this device only (it's too big to sync, and has no URL to share).
  const PDF_KEY = 'rp.pdfSchedule';
  let DATA = BUILTIN, loadError = '', pdfName = '';
  if (srcUrl) {
    try {
      DATA = await loadScheduleUrl(srcUrl);
      store.set('rp.scheduleUrl', srcUrl);
    } catch (e) {
      loadError = e.message || String(e);
    }
  } else if (localStorage.getItem(PDF_KEY)) {
    try {
      const saved = localStorage.getItem(PDF_KEY);
      DATA = normalizeSchedule(saved);
      pdfName = String(JSON.parse(saved).season.source || 'a PDF');
    } catch (e) {
      localStorage.removeItem(PDF_KEY);
      DATA = BUILTIN;
    }
  }

  async function loadScheduleUrl(url) {
    let u;
    try { u = new URL(url, location.href); } catch { throw new Error('That is not a valid URL.'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) URLs can be imported.');
    let res;
    try { res = await fetch(u.href, { credentials: 'omit', cache: 'no-cache' }); } catch {
      throw new Error(`Couldn't reach ${u.host}. The server may be down, or it may not allow other sites to read it (CORS).`);
    }
    if (!res.ok) throw new Error(`${u.host} answered HTTP ${res.status}.`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('That file is larger than 10 MB.');
    return normalizeSchedule(text);
  }

  // Accepts Race Planner's schedule format (see data/schedule.json), as JSON or as "window.SCHEDULE_DATA = {...};".
  // Everything is coerced to the expected types, so a malformed or hostile file can't break the page.
  function normalizeSchedule(text) {
    let raw;
    try { raw = JSON.parse(String(text).trim().replace(/^window\.SCHEDULE_DATA\s*=\s*/, '').replace(/;\s*$/, '')); } catch {
      throw new Error("The response isn't valid JSON.");
    }
    const list = Array.isArray(raw) ? raw : raw && raw.series;
    if (!Array.isArray(list) || !list.length) throw new Error('No "series" list found in the JSON.');
    const str = (v, d = '') => (v == null ? d : String(v).slice(0, 300));
    const numOr = (v, d = null) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
    const date = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v)) && !Number.isNaN(Date.parse(String(v).slice(0, 10))) ? String(v).slice(0, 10) : null);
    const strList = (v) => (Array.isArray(v) ? v.slice(0, 100).map((x) => str(x)).filter(Boolean) : []);
    const seen = new Set();
    const series = list.slice(0, 2000).map((s, i) => {
      s = s && typeof s === 'object' ? s : {};
      const weeks = (Array.isArray(s.weeks) ? s.weeks : []).slice(0, 60).map((w, j) => {
        w = w && typeof w === 'object' ? w : {};
        const laps = numOr(w.laps), minutes = numOr(w.minutes);
        const cars = strList(w.cars);
        return {
          week: Math.round(numOr(w.week, j + 1)), start: date(w.start), track: str(w.track, 'Unknown track'), config: str(w.config),
          laps: laps != null && laps > 0 ? Math.round(laps) : null, minutes: minutes != null && minutes > 0 ? Math.round(minutes) : null,
          estMinutes: Math.max(0, Math.round(numOr(w.estMinutes, minutes ?? 0))), rain: w.rain === true,
          ...(cars.length ? { cars } : {}),
        };
      }).filter((w) => w.start);
      const sess = s.sessions && typeof s.sessions === 'object' ? s.sessions : {};
      const rep = numOr(sess.repeatMinutes);
      let id = str(s.id, '').replace(/[^\w-]/g, '').slice(0, 40) || String(i + 1);
      while (seen.has(id)) id += '_';
      seen.add(id);
      return {
        id, name: str(s.name, `Series ${i + 1}`), category: CATS[s.category] ? s.category : 'unranked',
        license: LICS.includes(s.license) ? s.license : 'R', official: s.official !== false,
        fixedSetup: s.fixedSetup === true, multiclass: s.multiclass === true, team: s.team === true, cars: strList(s.cars),
        sessions: {
          repeatMinutes: rep != null && rep >= 5 ? Math.round(rep) : null,
          offsetMinutes: Math.max(0, Math.round(numOr(sess.offsetMinutes, 0))),
          fixedTimesUtc: strList(sess.fixedTimesUtc).filter((t) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)), raw: str(sess.raw),
        },
        weeks,
      };
    }).filter((s) => s.weeks.length);
    if (!series.length) throw new Error('None of the series have weeks with a start date.');
    const starts = series.flatMap((s) => s.weeks.map((w) => w.start)).sort();
    const season = raw.season && typeof raw.season === 'object' ? raw.season : {};
    const start = date(season.start) || starts[0];
    const end = date(season.end) || new Date(Date.parse(starts[starts.length - 1]) + 6 * 864e5).toISOString().slice(0, 10);
    return { season: { name: str(season.name, 'Imported schedule'), start, end }, series };
  }

  const mine = new Set(store.get('rp.mine', []));
  const garage = { cars: new Set(store.get('rp.cars', [])), tracks: new Set(store.get('rp.tracks', [])) };
  const expanded = new Set();

  // ---------- derived lookups ----------
  const allCars = [...new Set(DATA.series.flatMap((s) => s.cars))].sort();
  const allTracks = [...new Set(DATA.series.flatMap((s) => s.weeks.map((w) => w.track)))].sort();
  // Season weeks are calendar weeks from season.start; a series week counts for the season week it overlaps
  // (winter / endurance series use their own week numbers and start days).
  const DAY = 864e5, seasonStart = Date.parse(DATA.season.start);
  const nWeeks = Math.max(1, Math.ceil((Date.parse(DATA.season.end) - seasonStart + DAY) / (7 * DAY)));
  const currentWeek = (() => {
    const d = Math.floor((Date.now() - seasonStart) / (7 * DAY)) + 1;
    return Math.min(Math.max(d, 1), nWeeks);
  })();
  const inSeasonWeek = (w, n) => {
    const a = seasonStart + (n - 1) * 7 * DAY, ws = Date.parse(w.start);
    return ws < a + 7 * DAY && ws + 7 * DAY > a;
  };

  // ---------- filter state ----------
  const defaults = () => ({
    view: 'series', q: '', durMin: '', durMax: '', durAllWeeks: false, durExactOnly: false,
    fmt: '', setup: '', ranked: '', multi: '', cats: [], lics: [], freq: '', tFrom: '', tTo: '',
    car: '', track: '', ownedOnly: false, starredOnly: false, week: String(currentWeek), sort: 'name', rain: '', team: '',
  });
  let S = defaults();
  // Filters come from a Share link (#share=…) first, else from the saved filters (your account, via gate.js).
  // The page keeps its own filters in the address too (#…), but a refresh or reopened tab mustn't let that
  // stale copy beat the saved ones, so a plain #… is only used when nothing is saved yet (old shared links).
  // A saved week that was "the current week" back then moves on to this week's number.
  const SHARE = 'share=';
  const parseHash = (h) => { try { return JSON.parse(decodeURIComponent(h)); } catch { return null; } };
  const hash = location.hash.slice(1);
  const saved = store.get('rp.filters', null);
  const shared = hash.startsWith(SHARE) ? parseHash(hash.slice(SHARE.length)) : null;
  if (shared) S = { ...S, ...shared };
  else if (saved && saved.S && typeof saved.S === 'object') {
    S = { ...S, ...saved.S };
    if (S.week === String(saved.currentWeek)) S.week = String(currentWeek);
  } else if (hash) S = { ...S, ...(parseHash(hash) || {}) };
  const shareUrl = () => `${location.origin}${location.pathname}${location.search}#${SHARE}${encodeURIComponent(JSON.stringify(S))}`;
  // saved only when something changed; savedAt lets a browser's first account sync keep the newest set
  let lastSavedFilters = '';
  const saveFilters = () => {
    const key = JSON.stringify([S, currentWeek]);
    if (key === lastSavedFilters) return;
    lastSavedFilters = key;
    store.set('rp.filters', { S, currentWeek, savedAt: Date.now() });
  };

  // ---------- session time helpers ----------
  const dailyStartsUtc = (s) => {
    const { repeatMinutes: r, offsetMinutes: o, fixedTimesUtc: f } = s.sessions;
    if (r) { const out = []; for (let m = o % r; m < 1440; m += r) out.push(m); return out; }
    return (f || []).map((t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
  };
  const toLocal = (utcMin) => (((utcMin - tzOffset) % 1440) + 1440) % 1440;
  const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const parseT = (t) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const inWindow = (t, a, b) => (a <= b ? t >= a && t <= b : t >= a || t <= b);
  const nextStartIn = (s) => {
    const now = new Date(); const nowUtc = now.getUTCHours() * 60 + now.getUTCMinutes();
    const st = dailyStartsUtc(s); if (!st.length) return Infinity;
    return Math.min(...st.map((m) => (m - nowUtc + 1440) % 1440));
  };
  const freqText = (s) => {
    const r = s.sessions.repeatMinutes;
    if (!r) return s.sessions.raw ? esc(s.sessions.raw) : `Set times: ${dailyStartsUtc(s).map((m) => hhmm(toLocal(m))).join(', ')}`;
    const mins = [...new Set(dailyStartsUtc(s).map((m) => toLocal(m) % 60))].sort((a, b) => a - b);
    const at = mins.map((m) => ':' + String(m).padStart(2, '0')).join(' & ');
    return r < 60 ? `Every ${r} min at ${at}` : r === 60 ? `Hourly at ${at}` : `Every ${r / 60} h at ${at}`;
  };
  // The next n race starts from now: local clock time and minutes until it (the schedule repeats daily).
  const SOON = 30, VERY_SOON = 15; // starts this many minutes away or less are highlighted (amber, then red)
  const soonCls = (wait) => (wait <= VERY_SOON ? 'soon now' : wait <= SOON ? 'soon' : '');
  const upcomingStarts = (s, n) => {
    const now = new Date(); const nowUtc = now.getUTCHours() * 60 + now.getUTCMinutes();
    return dailyStartsUtc(s).map((m) => ({ m, wait: (m - nowUtc + 1440) % 1440 }))
      .sort((a, b) => a.wait - b.wait).slice(0, n).map(({ m, wait }) => ({ t: hhmm(toLocal(m)), wait }));
  };
  const nextStartsLine = (s) => {
    const t = upcomingStarts(s, 4);
    if (!t.length) return '';
    // On phones only the first two show (styles.css hides .x).
    return `<div class="meta starts">Next: ${t.map((x, i) => {
      const cls = [i === 0 ? 'first' : '', i > 1 ? 'x' : '', soonCls(x.wait)].filter(Boolean).join(' ');
      return `<span class="${cls}"${x.wait <= SOON ? ` title="Starts in ${x.wait} min"` : ''}>${x.t}${x.wait <= SOON ? ` <small>in ${x.wait} min</small>` : ''}</span>`;
    }).join('<span class="sep"> · </span>')}</div>`;
  };
  const dayStartsLine = (s) => {
    const all = dailyStartsUtc(s).map(toLocal).sort((a, b) => a - b).map(hhmm);
    return all.length ? `<div class="daystarts"><b>Race starts each day</b> (your time): ${all.join(', ')}</div>` : '';
  };
  const durText = (w) => w.minutes != null
    ? `${w.minutes} min`
    : `<span class="est">~${w.estMinutes} min</span> · ${w.laps} laps`;

  // ---------- filtering ----------
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const durOk = (w) => {
    const lo = num(S.durMin), hi = num(S.durMax);
    if (S.durExactOnly && w.minutes == null) return false;
    return (lo == null || w.estMinutes >= lo) && (hi == null || w.estMinutes <= hi);
  };
  const weekOk = (w) => {
    if (!durOk(w)) return false;
    if (S.fmt === 'laps' && w.laps == null) return false;
    if (S.fmt === 'time' && w.minutes == null) return false;
    if (S.track && w.track !== S.track) return false;
    if (S.rain === 'dry' && w.rain) return false;
    if (S.rain === 'rain' && !w.rain) return false;
    if (S.car && w.cars && !w.cars.includes(S.car)) return false;
    if (S.ownedOnly && garage.tracks.size && !garage.tracks.has(w.track)) return false;
    return true;
  };
  const seriesOk = (s) => {
    if (S.q) {
      const hay = [s.name, ...s.cars, ...s.weeks.map((w) => w.track)].join(' ').toLowerCase();
      if (!S.q.toLowerCase().split(/\s+/).every((t) => hay.includes(t))) return false;
    }
    if (S.cats.length && !S.cats.includes(s.category)) return false;
    if (S.lics.length && !S.lics.includes(s.license)) return false;
    if (S.setup === 'fixed' && !s.fixedSetup) return false;
    if (S.setup === 'open' && s.fixedSetup) return false;
    if (S.ranked === 'official' && !s.official) return false;
    if (S.ranked === 'unranked' && s.official) return false;
    if (S.multi === 'multi' && !s.multiclass) return false;
    if (S.multi === 'single' && s.multiclass) return false;
    if (S.team === 'team' && !s.team) return false;
    if (S.team === 'solo' && s.team) return false;
    if (S.freq && !(s.sessions.repeatMinutes && s.sessions.repeatMinutes <= Number(S.freq))) return false;
    if (S.car && !s.cars.includes(S.car)) return false;
    if (S.ownedOnly && garage.cars.size && !s.cars.some((c) => garage.cars.has(c))) return false;
    const a = parseT(S.tFrom), b = parseT(S.tTo);
    if (a != null || b != null) {
      const lo = a ?? 0, hi = b ?? 1439;
      if (!dailyStartsUtc(s).some((m) => inWindow(toLocal(m), lo, hi))) return false;
    }
    return true;
  };
  const candidateWeeks = (s) => (S.week === 'all' ? s.weeks : s.weeks.filter((w) => inSeasonWeek(w, Number(S.week))).slice(0, 1));

  // returns [{ s, weeks: matchingWeeks }]
  const results = () => DATA.series.flatMap((s) => {
    if (!seriesOk(s)) return [];
    const cand = candidateWeeks(s);
    const weeks = cand.filter(weekOk).filter((w) => !S.starredOnly || mine.has(`${s.id}:${w.week}`));
    if (!weeks.length) return [];
    if (S.durAllWeeks && !cand.every(durOk)) return [];
    return [{ s, weeks }];
  });

  const sorters = {
    name: (a, b) => a.s.name.localeCompare(b.s.name),
    durAsc: (a, b) => Math.min(...a.weeks.map((w) => w.estMinutes)) - Math.min(...b.weeks.map((w) => w.estMinutes)),
    durDesc: (a, b) => Math.max(...b.weeks.map((w) => w.estMinutes)) - Math.max(...a.weeks.map((w) => w.estMinutes)),
    lic: (a, b) => LICS.indexOf(a.s.license) - LICS.indexOf(b.s.license) || a.s.name.localeCompare(b.s.name),
    freq: (a, b) => (a.s.sessions.repeatMinutes || 1e9) - (b.s.sessions.repeatMinutes || 1e9),
    next: (a, b) => nextStartIn(a.s) - nextStartIn(b.s),
  };

  // ---------- rendering ----------
  const licBadge = (s) => `<span class="lic ${s.license}" title="Class ${s.license}">${s.license}</span>`;
  const starBtn = (s, w) => {
    const k = `${s.id}:${w.week}`;
    return `<button class="star ${mine.has(k) ? 'on' : ''}" data-star="${esc(k)}" title="Add to My schedule">${mine.has(k) ? '★' : '☆'}</button>`;
  };
  // One star for the whole series: filled when every week is starred, faded when only some are.
  const seriesStarBtn = (s) => {
    const n = s.weeks.filter((w) => mine.has(`${s.id}:${w.week}`)).length, all = n === s.weeks.length;
    const title = all ? 'Remove every week of this series from My schedule'
      : `Add every week of this series to My schedule${n ? ` (${n}/${s.weeks.length} weeks starred)` : ''}`;
    return `<button class="star sstar ${all ? 'on' : n ? 'part' : ''}" data-star-series="${esc(s.id)}" title="${title}" aria-label="${title}">${n ? '★' : '☆'}</button>`;
  };
  const durSummary = (weeks) => {
    if (weeks.length === 1) return durText(weeks[0]);
    const m = weeks.map((w) => w.estMinutes);
    return `${Math.min(...m)}–${Math.max(...m)} min`;
  };
  // Fixed and open setups get their own colour and icon so they're told apart at a glance.
  // Clicking one opens the Setup dialog (setup-guide.js).
  const setupTag = (s) => s.fixedSetup
    ? `<button type="button" class="tag setup fixed" data-setup="${esc(s.id)}" title="Fixed setup: everyone uses the same setup. Click for setup tips">🔒 Fixed</button>`
    : `<button type="button" class="tag setup open" data-setup="${esc(s.id)}" title="Open setup: you can tune the car. Click for a setup guide">🔧 Open</button>`;
  // Track guide: a YouTube search for the week's car and track. A week with several cars opens a car picker,
  // unless the car filter already says which one.
  const guideUrl = (w, car) => {
    // Brackets and loose dashes would confuse the search (YouTube reads "-word" as "without word").
    const clean = (t) => t.replace(/\[Legacy\]/gi, ' ').replace(/[()[\]]/g, ' ').replace(/\s-+\s|\s-+(?=\w)/g, ' ');
    const q = ['iRacing', car, w.track, w.config, 'track guide'].filter(Boolean).map(clean).join(' ').replace(/\s+/g, ' ').trim();
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  };
  const guideCars = (s, w) => (w.cars && w.cars.length ? w.cars : s.cars);
  const guideBtn = (s, w) => {
    const all = guideCars(s, w), cars = all.includes(S.car) ? [S.car] : all;
    if (cars.length > 1) {
      return `<button type="button" class="tag guide" data-guide="${esc(`${s.id}:${w.week}`)}" title="Pick a car to search YouTube for a track guide">▶ Guide</button>`;
    }
    const what = [cars[0], w.track].filter(Boolean).join(' at ');
    return `<a class="tag guide" href="${esc(guideUrl(w, cars[0]))}" target="_blank" rel="noopener noreferrer" title="Search YouTube for a track guide: ${esc(what)}">▶ Guide</a>`;
  };
  // Garage 61: its lap search for the week's car and track. It uses its own IDs (data/garage61.js), looked up by name.
  // Older versions of a track are named differently ("[Legacy] X | 2009 - Oval" is "X - 2009 | Oval" there), so
  // when the exact name isn't found, the same words in any order will do.
  const G61 = window.GARAGE61 || { tracks: [], cars: [] };
  const g61Words = (...names) => [...new Set(names.join(' ').toLowerCase().replace(/\[legacy\]/g, ' ')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean))].sort().join(' ');
  const g61Index = (rows) => {
    const exact = new Map(), words = new Map();
    for (const [id, ...names] of rows) { exact.set(names.join('|'), id); words.set(g61Words(...names), id); }
    return (...names) => exact.get(names.join('|')) ?? words.get(g61Words(...names));
  };
  const g61Track = g61Index(G61.tracks), g61Car = g61Index(G61.cars);
  // '' when Garage 61 doesn't have the track or any of the cars (possible with an imported schedule).
  const g61Url = (w, cars) => {
    const track = g61Track(w.track, w.config || ''), ids = cars.map((c) => g61Car(c)).filter(Boolean);
    return track && ids.length ? `https://garage61.net/app/laps/${track}/${ids.join(',')}` : '';
  };
  const g61Btn = (s, w) => {
    const all = guideCars(s, w), cars = all.includes(S.car) ? [S.car] : all, url = g61Url(w, cars);
    if (!url) return '';
    if (cars.length > 1) {
      return `<button type="button" class="tag guide g61" data-g61="${esc(`${s.id}:${w.week}`)}" title="Pick a car to search Garage 61 for laps">⏱ Garage 61</button>`;
    }
    return `<a class="tag guide g61" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="Search Garage 61 for laps: ${esc(`${cars[0]} at ${w.track}`)}">⏱ Garage 61</a>`;
  };
  const searchBtns = (s, w) => `<span class="searches">${guideBtn(s, w)} ${g61Btn(s, w)}</span>`;
  // Each discipline has its own colour (styles.css .cat-*), also used by the Category filter.
  const catTag = (s) => `<span class="tag cat cat-${s.category}">${CATS[s.category]}</span>`;
  const tagList = (s) => catTag(s) + setupTag(s) + [
    s.official || s.category === 'unranked' ? null : 'Unranked',
    s.multiclass ? 'Multiclass' : null, s.team ? 'Team' : null,
  ].filter(Boolean).map((t) => `<span class="tag">${t}</span>`).join('');

  function renderSeries(rows) {
    if (!rows.length) return `<div class="empty">No series match these filters.</div>`;
    return rows.map(({ s, weeks }) => {
      const open = expanded.has(String(s.id));
      const matchSet = new Set(weeks.map((w) => w.week));
      const trackTxt = (w) => `${esc(w.track)}${w.config ? ' – ' + esc(w.config) : ''}`;
      const mWeeks = s.weeks.map((w) => `<div class="mrow ${matchSet.has(w.week) ? '' : 'dim'} ${inSeasonWeek(w, currentWeek) ? 'cur' : ''}">
          ${starBtn(s, w)}
          <div class="mbody"><div class="meta">Week ${w.week} · ${w.start}</div>
            <div>${trackTxt(w)}</div>${w.cars ? `<div class="meta">${esc(w.cars.join(', '))}</div>` : ''}
            <div class="mline"><b>${durText(w)}</b>${w.rain ? ' · 🌧 Rain possible' : ''} ${searchBtns(s, w)}</div></div></div>`).join('');
      const body = open ? `<div class="card-b">${dayStartsLine(s)}<div class="mlist">${mWeeks}</div><table class="dtable">
        <tr><th></th><th>Wk</th><th>Starts</th><th>Track</th><th>Length</th><th>Duration</th><th>Guide &amp; laps</th><th></th></tr>
        ${s.weeks.map((w) => `<tr class="${matchSet.has(w.week) ? '' : 'dim'} ${inSeasonWeek(w, currentWeek) ? 'cur' : ''}">
          <td>${starBtn(s, w)}</td><td>${w.week}</td><td>${w.start}</td>
          <td>${esc(w.track)}${w.config ? ' – ' + esc(w.config) : ''}${w.cars ? `<div class="meta">${esc(w.cars.join(', '))}</div>` : ''}</td>
          <td>${w.laps != null ? w.laps + ' laps' : w.minutes + ' min'}</td><td>${durText(w)}</td><td>${searchBtns(s, w)}</td><td>${w.rain ? '🌧 Rain possible' : ''}</td></tr>`).join('')}
      </table></div>` : '';
      return `<div class="card">
        <div class="card-h" data-toggle="${esc(s.id)}">
          ${licBadge(s)}
          <div class="info"><div class="name">${esc(s.name)}</div>
            <div class="meta">${esc(s.cars.join(', '))} · ${freqText(s)}</div>${nextStartsLine(s)}</div>
          <div class="tags">${tagList(s)}</div>
          <div class="durcol"><b>${durSummary(weeks)}</b><div class="meta">${S.week === 'all' ? `${weeks.length} wk match` : esc(weeks[0].track)}</div></div>
          ${seriesStarBtn(s)}
        </div>${body}</div>`;
    }).join('');
  }

  const nextText = (s) => {
    const n = nextStartIn(s);
    if (n === Infinity) return '–';
    const text = `${upcomingStarts(s, 1)[0].t} (${n < 60 ? `in ${n} min` : `in ${Math.floor(n / 60)}h ${n % 60}m`})`;
    return n <= SOON ? `<span class="${soonCls(n)}">${text}</span>` : text;
  };
  const flatRows = (rows) => rows.flatMap(({ s, weeks }) => weeks.map((w) => ({ s, w })));
  function renderTable(flat, emptyMsg) {
    if (!flat.length) return `<div class="empty">${emptyMsg}</div>`;
    const mlist = flat.map(({ s, w }) => `<div class="mrow">
        ${starBtn(s, w)}${licBadge(s)}
        <div class="mbody"><div class="name">${esc(s.name)}</div>
          <div class="meta">Wk ${w.week} · ${esc(w.track)}${w.config ? ' – ' + esc(w.config) : ''}</div>
          <div class="mline"><b>${durText(w)}</b> ${setupTag(s)} ${searchBtns(s, w)}${w.rain ? ' · 🌧' : ''}</div>
          <div class="meta">${freqText(s)} · next ${nextText(s)}</div></div></div>`).join('');
    return `<div class="card"><div class="mlist">${mlist}</div><div class="card-b dtable" style="border:0"><table>
      <tr><th></th><th>Lic</th><th>Series</th><th>Wk</th><th>Track</th><th>Duration</th><th>Setup</th><th>Guide &amp; laps</th><th>Rain</th><th>Races</th><th>Next start</th></tr>
      ${flat.map(({ s, w }) => {
        return `<tr><td>${starBtn(s, w)}</td><td>${licBadge(s)}</td><td>${esc(s.name)}</td><td>${w.week}</td>
        <td>${esc(w.track)}${w.config ? ' – ' + esc(w.config) : ''}</td><td>${durText(w)}</td>
        <td>${setupTag(s)}</td><td>${searchBtns(s, w)}</td><td>${w.rain ? '🌧' : ''}</td><td>${freqText(s)}</td>
        <td>${nextText(s)}</td></tr>`;
      }).join('')}
    </table></div></div>`;
  }

  function renderGarage() {
    const box = (kind, items) => `<div><h3>${kind === 'cars' ? 'Cars' : 'Tracks'} I own (${garage[kind].size}/${items.length})</h3>
      <div class="checks">${items.map((i) => `<label><input type="checkbox" data-own="${kind}" value="${esc(i)}" ${garage[kind].has(i) ? 'checked' : ''}> ${esc(i)}</label>`).join('')}</div></div>`;
    return `<p class="hint">Tick what you own, then use “Only content I own” in the filters. Saved in this browser.</p>
      <div class="garage">${box('cars', allCars)}${box('tracks', allTracks)}</div>`;
  }

  let lastFlat = [];
  function render() {
    location.replace('#' + encodeURIComponent(JSON.stringify(S)));
    saveFilters();
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === S.view));
    $('#mineCount').textContent = mine.size;

    $('#ics').hidden = S.view !== 'mine';
    const rows = results().sort(sorters[S.sort] || sorters.name);
    let html;
    if (S.view === 'series') {
      html = renderSeries(rows);
      lastFlat = flatRows(rows);
      $('#resultCount').textContent = `${rows.length} series`;
    } else if (S.view === 'week') {
      lastFlat = flatRows(rows);
      html = renderTable(lastFlat, 'No races match these filters.');
      $('#resultCount').textContent = `${lastFlat.length} races`;
    } else if (S.view === 'mine') {
      lastFlat = DATA.series.flatMap((s) => s.weeks.filter((w) => mine.has(`${s.id}:${w.week}`)).map((w) => ({ s, w })))
        .sort((a, b) => a.w.week - b.w.week || a.s.name.localeCompare(b.s.name));
      html = renderTable(lastFlat, 'Star races (☆) to build your schedule.');
      $('#resultCount').textContent = `${lastFlat.length} races planned`;
    } else {
      html = renderGarage();
      $('#resultCount').textContent = '';
    }
    $('#out').innerHTML = html;
    const n = activeFilterCount();
    $('#fCount').textContent = n ? n : '';
    $('#fCount').hidden = !n;
    $('#showResults').textContent = `Show ${$('#resultCount').textContent || 'results'}`;
    document.querySelectorAll('[data-min]').forEach((b) => b.classList.toggle('on',
      (b.dataset.min || '') === (S.durMin || '') && (b.dataset.max || '') === (S.durMax || '') && !!(b.dataset.min || b.dataset.max)));
    document.body.classList.toggle('garage-view', S.view === 'garage');
  }
  // number of filters that differ from the defaults (view, week and sort don't count)
  function activeFilterCount() {
    const d = defaults();
    return Object.keys(d).filter((k) => !['view', 'week', 'sort', 'durMax', 'tTo'].includes(k))
      .map((k) => (k === 'durMin' ? [S.durMin || S.durMax, ''] : k === 'tFrom' ? [S.tFrom || S.tTo, ''] : [S[k], d[k]]))
      .filter(([v, dv]) => JSON.stringify(v) !== JSON.stringify(dv)).length;
  }

  // ---------- controls wiring ----------
  $('#seasonLabel').textContent = `${DATA.season.name} · ${DATA.season.start} → ${DATA.season.end} · ${DATA.series.length} series`;
  const srcHost = (() => { try { return new URL(srcUrl, location.href).host; } catch { return srcUrl; } })();
  if (DATA !== BUILTIN) {
    $('#srcNote').hidden = false;
    $('#srcNote').innerHTML = pdfName ? `Imported from <b>${esc(pdfName)}</b> on this device` : `Imported from <b>${esc(srcHost)}</b>`;
  } else if (loadError) {
    $('#srcNote').hidden = false;
    $('#srcNote').classList.add('err');
    $('#srcNote').textContent = `Couldn't load the schedule from ${srcHost}: ${loadError} Showing the built-in schedule.`;
  }
  const utcLabel = `UTC${tzOffset <= 0 ? '+' : '-'}${hhmm(Math.abs(tzOffset))}`;
  $('#tzName').textContent = [Intl.DateTimeFormat().resolvedOptions().timeZone, utcLabel].filter(Boolean).join(', ');
  $('#cats').innerHTML = Object.entries(CATS).map(([k, v]) => `<label><input type="checkbox" value="${k}"> <span class="catdot cat-${k}"></span>${v}</label>`).join('');
  $('#lics').innerHTML = LICS.map((l) => `<label><input type="checkbox" value="${l}"> <span class="lic ${l}" style="width:20px;height:20px;font-size:11px">${l}</span></label>`).join('');
  $('#car').insertAdjacentHTML('beforeend', allCars.map((c) => `<option>${esc(c)}</option>`).join(''));
  $('#track').insertAdjacentHTML('beforeend', allTracks.map((c) => `<option>${esc(c)}</option>`).join(''));
  $('#week').innerHTML = `<option value="all">All weeks</option>` +
    Array.from({ length: nWeeks }, (_, i) => `<option value="${i + 1}">Week ${i + 1} · ${new Date(seasonStart + i * 7 * DAY).toISOString().slice(5, 10)}${i + 1 === currentWeek ? ' (current)' : ''}</option>`).join('');

  const inputs = ['q', 'durMin', 'durMax', 'freq', 'tFrom', 'tTo', 'car', 'track', 'week', 'sort'];
  const checks = ['durAllWeeks', 'durExactOnly', 'ownedOnly', 'starredOnly'];
  const segs = ['fmt', 'setup', 'ranked', 'multi', 'rain', 'team'];
  function syncControls() {
    inputs.forEach((k) => { $('#' + k).value = S[k]; });
    checks.forEach((k) => { $('#' + k).checked = !!S[k]; });
    segs.forEach((k) => document.querySelectorAll(`#${k} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === S[k])));
    document.querySelectorAll('#cats input').forEach((i) => { i.checked = S.cats.includes(i.value); });
    document.querySelectorAll('#lics input').forEach((i) => { i.checked = S.lics.includes(i.value); });
  }
  inputs.forEach((k) => $('#' + k).addEventListener('input', (e) => { S[k] = e.target.value; render(); }));
  checks.forEach((k) => $('#' + k).addEventListener('change', (e) => { S[k] = e.target.checked; render(); }));
  segs.forEach((k) => $('#' + k).addEventListener('click', (e) => {
    if (!e.target.dataset || e.target.dataset.v === undefined) return;
    S[k] = e.target.dataset.v; syncControls(); render();
  }));
  ['cats', 'lics'].forEach((k) => $('#' + k).addEventListener('change', () => {
    S[k] = [...document.querySelectorAll(`#${k} input:checked`)].map((i) => i.value); render();
  }));
  ['#durPresets', '#quickDur'].forEach((sel) => $(sel).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-min]'); if (!b) return;
    S.durMin = b.dataset.min; S.durMax = b.dataset.max; syncControls(); render();
  }));
  // phone layout: filters live in a slide-up sheet
  const sheet = (open) => {
    document.body.classList.toggle('sheet-open', open);
    $('#filters').setAttribute('aria-hidden', String(!open && matchMedia('(max-width: 760px)').matches));
  };
  $('#openFilters').addEventListener('click', () => sheet(true));
  $('#closeFilters').addEventListener('click', () => sheet(false));
  $('#showResults').addEventListener('click', () => { sheet(false); $('main').scrollIntoView(); });
  $('#scrim').addEventListener('click', () => sheet(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') sheet(false); });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { S.view = t.dataset.view; render(); }));
  $('#reset').addEventListener('click', () => { S = { ...defaults(), view: S.view }; syncControls(); render(); });

  $('#out').addEventListener('click', (e) => {
    const setupBtn = e.target.closest('[data-setup]');
    if (setupBtn) { openSetup(setupBtn.dataset.setup); return; }
    const guide = e.target.closest('[data-guide]');
    if (guide) { openGuide(guide.dataset.guide); return; }
    const g61 = e.target.closest('[data-g61]');
    if (g61) { openGuide(g61.dataset.g61, true); return; }
    const star = e.target.closest('[data-star]');
    if (star) {
      const k = star.dataset.star; mine.has(k) ? mine.delete(k) : mine.add(k);
      store.set('rp.mine', [...mine]); render(); return;
    }
    const sstar = e.target.closest('[data-star-series]');
    if (sstar) {
      const s = DATA.series.find((x) => String(x.id) === sstar.dataset.starSeries);
      if (s) {
        const keys = s.weeks.map((w) => `${s.id}:${w.week}`), all = keys.every((k) => mine.has(k));
        keys.forEach((k) => (all ? mine.delete(k) : mine.add(k)));
        store.set('rp.mine', [...mine]); render();
      }
      return;
    }
    const tog = e.target.closest('[data-toggle]');
    if (tog) { const id = tog.dataset.toggle; expanded.has(id) ? expanded.delete(id) : expanded.add(id); render(); }
  });
  $('#out').addEventListener('change', (e) => {
    const k = e.target.dataset.own; if (!k) return;
    e.target.checked ? garage[k].add(e.target.value) : garage[k].delete(e.target.value);
    store.set('rp.' + k, [...garage[k]]);
    // update header counts only (a full re-render would lose scroll position)
    document.querySelectorAll('.garage h3').forEach((h, i) => {
      const kind = i ? 'tracks' : 'cars'; h.textContent = `${i ? 'Tracks' : 'Cars'} I own (${garage[kind].size}/${(i ? allTracks : allCars).length})`;
    });
  });

  // ---------- setup dialog ----------
  const loadSetupGuide = () => window.RP_SETUP ? Promise.resolve(window.RP_SETUP) : new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'setup-guide.js?v=1.14.0';
    sc.onload = () => ok(window.RP_SETUP);
    sc.onerror = () => fail(new Error("Couldn't load the setup guide."));
    document.head.append(sc);
  });
  async function openSetup(id) {
    const s = DATA.series.find((x) => String(x.id) === String(id));
    if (!s) return;
    const d = $('#setupDlg');
    $('#setupTitle').textContent = `${s.fixedSetup ? '🔒 Fixed setup' : '🔧 Open setup'}: ${s.name}`;
    $('#setupBody').innerHTML = '<p class="hint">Loading…</p>';
    d.showModal();
    try { $('#setupBody').innerHTML = (await loadSetupGuide()).html(s); } catch (err) {
      $('#setupBody').innerHTML = `<p class="hint err">${esc(err.message)}</p>`;
    }
    $('#setupBody').scrollTop = 0;
  }
  $('#closeSetup').addEventListener('click', () => $('#setupDlg').close());
  $('#setupDlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // backdrop

  // ---------- car picker for the track guide and Garage 61 searches ----------
  function openGuide(key, laps = false) {
    const s = DATA.series.find((x) => key.startsWith(`${x.id}:`) && x.weeks.some((w) => `${x.id}:${w.week}` === key));
    if (!s) return;
    const w = s.weeks.find((x) => `${s.id}:${x.week}` === key);
    const link = (url, label) => `<li><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a></li>`;
    const cars = [...guideCars(s, w)].sort((a, b) => garage.cars.has(b) - garage.cars.has(a) || a.localeCompare(b)); // owned first
    $('#guideTrack').textContent = `${w.track}${w.config ? ' – ' + w.config : ''}. Pick a car to search ${laps ? 'Garage 61' : 'YouTube'}.`;
    $('#guideTitle').textContent = laps ? 'Garage 61 laps' : 'Track guide';
    const url = (c) => (laps ? g61Url(w, [c]) : guideUrl(w, c));
    $('#guideCars').innerHTML = (laps ? link(g61Url(w, cars), "All this week's cars") : link(guideUrl(w, ''), 'Any car'))
      + cars.filter(url).map((c) => link(url(c), garage.cars.has(c) ? `${c} (owned)` : c)).join('');
    $('#guideDlg').showModal();
    $('#guideCars').scrollTop = 0;
  }
  $('#closeGuide').addEventListener('click', () => $('#guideDlg').close());
  $('#guideDlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // backdrop

  // ---------- exports ----------
  const download = (name, text, type) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#csv').addEventListener('click', () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Series', 'License', 'Category', 'Week', 'Week start', 'Track', 'Config', 'Laps', 'Minutes', 'Est. duration (min)', 'Setup', 'Rain possible', 'Races'].map(q).join(',')];
    lastFlat.forEach(({ s, w }) => lines.push([s.name, s.license, CATS[s.category], w.week, w.start, w.track, w.config, w.laps, w.minutes, w.estMinutes,
      s.fixedSetup ? 'Fixed' : 'Open', w.rain ? 'yes' : 'no', s.sessions.raw || freqText(s)].map(q).join(',')));
    download('race-planner.csv', lines.join('\n'), 'text/csv');
  });
  $('#ics').addEventListener('click', () => {
    const d = (iso) => iso.replace(/-/g, '');
    const plus7 = (iso) => new Date(Date.parse(iso) + 7 * 864e5).toISOString().slice(0, 10);
    const ev = lastFlat.map(({ s, w }) => ['BEGIN:VEVENT', `UID:${s.id}-${w.week}@race-planner`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${d(w.start)}`, `DTEND;VALUE=DATE:${d(plus7(w.start))}`,
      `SUMMARY:${s.name} – ${w.track} (${w.minutes != null ? w.minutes + ' min' : '~' + w.estMinutes + ' min'})`,
      `DESCRIPTION:${freqText(s)}`, 'END:VEVENT'].join('\r\n'));
    download('my-schedule.ics', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//race-planner//EN', ...ev, 'END:VCALENDAR'].join('\r\n'), 'text/calendar');
  });
  $('#share').addEventListener('click', async () => {
    const btn = $('#share'), label = btn.innerHTML;
    // phones: use the native share sheet when there is one
    if (navigator.share && matchMedia('(max-width: 760px)').matches) {
      try { await navigator.share({ title: 'Race Planner', url: shareUrl() }); } catch { /* cancelled */ }
      return;
    }
    try { await navigator.clipboard.writeText(shareUrl()); btn.textContent = 'Copied!'; }
    catch { prompt('Copy this link:', shareUrl()); }
    setTimeout(() => { btn.innerHTML = label; }, 1500);
  });

  // ---------- schedule import ----------
  const dlg = $('#importDlg');
  // keep the source in the address bar so "Copy share link" carries it
  if (DATA !== BUILTIN && srcUrl && !params.get('schedule')) {
    params.set('schedule', srcUrl);
    history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  }
  $('#useBuiltin').hidden = !srcUrl && !pdfName;

  // iRacing's season schedule PDF, parsed here in the browser by pdf-import.js (loaded on first use).
  const loadPdfParser = () => window.RP_PDF ? Promise.resolve(window.RP_PDF) : new Promise((ok, fail) => {
    const sc = document.createElement('script');
    sc.src = 'pdf-import.js?v=1.12.0';
    sc.onload = () => ok(window.RP_PDF);
    sc.onerror = () => fail(new Error("Couldn't load the PDF reader."));
    document.head.append(sc);
  });
  // Keep the built-in schedule's series ids for the same series, so your stars stay on them.
  const keepIds = (data, toKey) => {
    const ids = new Map(BUILTIN.series.map((s) => [toKey(s.name), s.id]));
    const used = new Set();
    let next = Math.max(0, ...BUILTIN.series.map((s) => Number(s.id) || 0)) + 1;
    for (const s of data.series) {
      const id = ids.get(toKey(s.name));
      s.id = id != null && !used.has(id) ? id : next++;
      used.add(s.id);
    }
    return data;
  };
  $('#importPdf').addEventListener('change', async (e) => {
    const file = e.target.files[0], msg = $('#importMsg');
    e.target.value = '';
    if (!file) return;
    msg.classList.remove('err'); msg.textContent = `Reading ${file.name}…`; $('#pickPdf').disabled = true;
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('That file is larger than 30 MB.');
      const P = await loadPdfParser();
      const data = keepIds(await P.parsePdfFile(file), P.seriesKey);
      const text = JSON.stringify(data);
      normalizeSchedule(text); // the same checks as a JSON import
      msg.textContent = `Found ${data.series.length} series (${data.season.name}). Opening…`;
      try { localStorage.setItem(PDF_KEY, text); } catch { throw new Error("This browser's storage is full, so the schedule can't be saved."); }
      store.set('rp.scheduleUrl', '');
      if (window.RP_CLOUD) await window.RP_CLOUD.flush();
      location.href = location.pathname;
    } catch (err) {
      msg.classList.add('err'); msg.textContent = err.message || String(err);
      $('#pickPdf').disabled = false;
    }
  });
  $('#pickPdf').addEventListener('click', () => $('#importPdf').click());
  $('#openImport').addEventListener('click', () => {
    $('#importUrl').value = srcUrl; $('#importMsg').textContent = ''; $('#importMsg').classList.remove('err');
    dlg.showModal();
  });
  $('#cancelImport').addEventListener('click', () => dlg.close());
  $('#importForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('#importUrl').value.trim(), msg = $('#importMsg');
    msg.classList.remove('err'); msg.textContent = 'Loading…'; $('#doImport').disabled = true;
    try {
      const d = await loadScheduleUrl(url);
      msg.textContent = `Found ${d.series.length} series. Opening…`;
      localStorage.removeItem(PDF_KEY);
      store.set('rp.scheduleUrl', url);
      location.href = `${location.pathname}?schedule=${encodeURIComponent(url)}`;
    } catch (err) {
      msg.classList.add('err'); msg.textContent = err.message || String(err);
      $('#doImport').disabled = false;
    }
  });
  $('#useBuiltin').addEventListener('click', async () => {
    localStorage.removeItem(PDF_KEY);
    store.set('rp.scheduleUrl', '');
    if (window.RP_CLOUD) await window.RP_CLOUD.flush(); // save it to your account before the page reloads
    location.href = location.pathname;
  });

  syncControls();
  render();

  // Start times count down, so redraw at each new minute while the page is on screen, and on coming back to it.
  let shownMinute = Math.floor(Date.now() / 60000);
  const tick = () => {
    const m = Math.floor(Date.now() / 60000);
    if (m !== shownMinute && document.visibilityState === 'visible' && S.view !== 'garage') { shownMinute = m; render(); }
  };
  setInterval(tick, 5000);
  document.addEventListener('visibilitychange', tick);
})();
