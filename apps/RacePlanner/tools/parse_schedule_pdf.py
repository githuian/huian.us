#!/usr/bin/env python3
"""Parse iRacing's season schedule PDF into data/schedule.js for the app.

Usage:
    pip install pypdf
    python3 apps/RacePlanner/tools/parse_schedule_pdf.py path/to/2027S1.pdf

The PDF is the "Preliminary schedule" iRacing posts on its forums each season. Every series
section looks like:

    <Series name>
    <cars, may wrap>              (or "See race week for cars in use that week.")
    <license range>[, Team racing]
    Races every ... (frequency, free text)
    ...rules lines...
    Week N (YYYY-MM-DD) <Track - Config, may wrap>
    [per-week cars]
    (in-sim date 1x)
    <conditions: Rain possible, Rolling start, Grid by class, ...>
    <length: "15 laps" | "20 mins" | "120\nmins" | "H:8L C:10L F:55L">
"""
import json
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from pypdf import PdfReader

from track_lengths import track_miles  # noqa: E402  (same folder)

SECTIONS = {'OVAL': 'oval', 'SPORTS CAR': 'sports_car', 'FORMULA CAR': 'formula_car',
            'DIRT OVAL': 'dirt_oval', 'DIRT ROAD': 'dirt_road', 'UNRANKED': 'unranked'}
# Typical average race speed (mph) used to turn laps into an estimated duration.
AVG_MPH = {'oval': 110, 'sports_car': 88, 'formula_car': 100, 'dirt_oval': 70, 'dirt_road': 50, 'unranked': 95}

RE_CLASS_HDR = re.compile(r'^([RDCBA]) Class Series \((.+?)\)\s*$')
RE_LICENSE = re.compile(r'(?:\(\d\.\d\)|\b\d\.\d)\s*-->')  # "Rookie (1.0) -->" (preliminary PDF) or "Rookie 1.0 -->"
RE_WEEK = re.compile(r'^Week (\d+) \((\d{4}-\d{2}-\d{2})\)\s*(.*)$')
RE_SIMDATE = re.compile(r'^\(\d{4}-\d{2}-\d{2} \d{2}:\d{2} .*\)$')
WORDNUM = {'thirty': 30, 'fifteen': 15, 'twenty': 20, 'forty-five': 45}


def series_key(name):
    """A series name's words without its season ("2027 Season 1"), ignoring order, case and punctuation."""
    return frozenset(re.findall(r"[a-z0-9']+", re.sub(r'\b20\d\d\b|\bseason\s*\d*', ' ', name, flags=re.I).lower()))


# Series with fixed setups that don't say "Fixed" in their name (the PDF doesn't mark them); see fixed_setup.txt.
FIXED_SETUP = {series_key(line) for line in
               (Path(__file__).resolve().parent / 'fixed_setup.txt').read_text(encoding='utf-8').splitlines()
               if line.strip() and not line.startswith('#')}

# First GMT start for series whose PDF wording is ambiguous ("every 2 hours" on even or odd hours); see start_times.txt.
START_TIMES = {}
for line in (Path(__file__).resolve().parent / 'start_times.txt').read_text(encoding='utf-8').splitlines():
    if line.strip() and not line.startswith('#'):
        series_name, hhmm = line.rsplit('=', 1)
        h, m = hhmm.strip().split(':')
        START_TIMES[series_key(series_name)] = int(h) * 60 + int(m)


def apply_start_time(name, sessions):
    """Use start_times.txt's first start for a repeating series that is listed there."""
    first = START_TIMES.get(series_key(name))
    if first is not None and sessions['repeatMinutes']:
        sessions['offsetMinutes'] = first % sessions['repeatMinutes']
    return sessions


def page_lines(pdf_path):
    """All text lines, minus the TOC and the page-number line at the bottom of each page."""
    lines = []
    for page in PdfReader(pdf_path).pages:
        pl = [l.rstrip() for l in (page.extract_text() or '').split('\n')]
        while pl and (pl[-1] == '' or pl[-1].strip().isdigit()):
            pl.pop()
        lines.extend(pl)
    return lines


def parse_sessions(text):
    """Turn the free-text frequency line into {repeatMinutes, offsetMinutes, fixedTimesUtc, raw}."""
    t = text.lower()
    # "Open Qualifier every hour at :15 - Race every hour at :45" / "Races ... | Qualifying ...": keep the race part.
    parts = [p for p in re.split(r'\s\|\s|\s-\s', t) if 'qualif' not in p]
    t = ' '.join(parts) or t
    for w, n in WORDNUM.items():
        t = t.replace(w + ' minutes', f'{n} minutes')
    out = {'repeatMinutes': None, 'offsetMinutes': 0, 'fixedTimesUtc': [], 'raw': text.strip()}
    mins = [int(m) for m in re.findall(r':(\d{2})', t)]
    if 'half past' in t:
        mins.append(30)
    if m := re.search(r'(?:at |^races )(\d{1,2}) past', t):
        mins.append(int(m.group(1)))
    if m := re.search(r'hourly on the (\d{1,2})', t):
        mins.append(int(m.group(1)))

    repeat = None
    if m := re.search(r'every (\d+) minutes', t):
        repeat = int(m.group(1))
    elif m := re.search(r'every (?:odd |even )?(\d+) hours', t):
        repeat = int(m.group(1)) * 60
    elif re.search(r'every hour|hourly|on the hour every hour', t):
        repeat = 60
    elif len(mins) >= 2 and 'gmt' not in t:       # "Races at :15 and :45"
        ms = sorted(set(mins))
        gaps = {b - a for a, b in zip(ms, ms[1:] + [ms[0] + 60])}
        if len(gaps) == 1:
            repeat = gaps.pop()

    if repeat and 'gmt' not in t:
        out['repeatMinutes'] = repeat
        off = min(mins) if mins else 0
        if 'every odd' in t:
            off += 60
        out['offsetMinutes'] = off % repeat
        return out

    # Day-specific schedules ("every other Saturday at 4 & 15 GMT and Sunday at 0 GMT"): keep the hours.
    hours = set()
    for grp in re.findall(r'((?:\d{1,2}(?::\d{2})?\s*(?:,|&|and)?\s*)+)gmt', t):
        for h in re.findall(r'\d{1,2}(?::\d{2})?', grp):
            hh, _, mm = h.partition(':')
            hours.add(f'{int(hh):02d}:{mm or "00"}')
    out['fixedTimesUtc'] = sorted(hours)
    return out


def parse_length(block):
    """Race length from a week block's text -> (laps, minutes)."""
    text = ' '.join(block)
    if m := re.search(r'F:(\d+)L', text):           # dirt: heat / consolation / feature
        return int(m.group(1)), None
    hits = re.findall(r'(\d+)\s*(laps|mins)\b', text)
    if not hits:
        return None, None
    # "25 laps" followed by "30 mins" is a lap race with a time cap: the laps are the length.
    lap_hits = [h for h in hits if h[1] == 'laps']
    n, unit = (lap_hits or hits)[-1]
    return (int(n), None) if unit == 'laps' else (None, int(n))


def split_cars(text):
    return [c.strip() for c in re.split(r',\s*(?![^()]*\))', text) if c.strip()]


def parse(pdf_path):
    lines = page_lines(pdf_path)
    # The table of contents lists every series name exactly ("Name . . . . ."): use it to find sections.
    toc = [re.sub(r'(\s*\.)+\s*$', '', l).strip() for l in lines if re.search(r'(\. ){5,}', l)]
    names, toc_class = set(), {}
    lic, cat = 'R', 'unranked'
    for t in toc:
        t = re.sub(r'\s+', ' ', t)
        if m := RE_CLASS_HDR.match(t):
            lic, cat = m.group(1), SECTIONS.get(m.group(2).strip(), 'unranked')
        elif t.upper() not in SECTIONS:
            names.add(t)
            toc_class[t] = (lic, cat)
    body_start = max(i for i, l in enumerate(lines) if re.search(r'(\. ){5,}', l)) + 1
    lines = lines[body_start:]
    norm = lambda s: re.sub(r'\s+', ' ', s).strip()

    lic_idx = [i for i, l in enumerate(lines) if RE_LICENSE.search(l)]
    # The series name is the nearest line above each license line that is a TOC entry.
    name_idx = [next(k for k in range(li - 1, -1, -1) if norm(lines[k]) in names) for li in lic_idx]
    series = []
    for n, li in enumerate(lic_idx):
        j = name_idx[n]
        name = lines[j].strip()
        cars_text = ' '.join(l.strip() for l in lines[j + 1:li])

        # Class + category from the table of contents (the body sometimes puts a section header too early).
        lic, cat = toc_class[norm(name)]

        end = name_idx[n + 1] if n + 1 < len(lic_idx) else len(lines)
        sec = lines[li:end]
        freq_line = sec[1] if len(sec) > 1 and not sec[1].startswith('Min entries') else ''
        per_week_cars = cars_text.lower().startswith('see race week')

        weeks, cur = [], None
        for l in sec:
            if m := RE_WEEK.match(l):
                if cur:
                    weeks.append(cur)
                cur = {'week': int(m.group(1)), 'start': m.group(2), 'head': [m.group(3).strip()], 'body': [], 'sim': False}
            elif cur is not None:
                if not cur['sim']:
                    if RE_SIMDATE.match(l.strip()):
                        cur['sim'] = True
                    else:
                        cur['head'].append(l.strip())
                else:
                    cur['body'].append(l.strip())
        if cur:
            weeks.append(cur)
        out_weeks = []
        for w in weeks:
            if per_week_cars:
                track_full, wcars = w['head'][0], split_cars(' '.join(w['head'][1:]))
            else:
                track_full, wcars = ' '.join(w['head']), None
            track_full = re.sub(r'\s+', ' ', track_full).strip()
            track, _, config = track_full.partition(' - ')
            half = config.split(' - ')
            if len(half) % 2 == 0 and half[:len(half) // 2] == half[len(half) // 2:]:
                config = ' - '.join(half[:len(half) // 2])
            laps, minutes = parse_length(w['body'])
            cond = ' '.join(w['body'])
            est = minutes
            if est is None and laps:
                miles = track_miles(track, config, cat)
                mph = AVG_MPH[cat]
                if cat in ('oval', 'unranked') and 'rallycross' not in config.lower():
                    mph = min(65 + 40 * miles, 180)   # short tracks are much slower than superspeedways
                est = max(1, round(laps * miles / mph * 60 * 1.08))
            wk = {'week': w['week'], 'start': w['start'], 'track': track.strip(), 'config': config.strip(),
                  'laps': laps, 'minutes': minutes, 'estMinutes': est or 0,
                  'rain': 'Rain possible' in cond, 'start_type': 'standing' if 'Standing start' in cond else 'rolling'}
            if wcars:
                wk['cars'] = wcars
            out_weeks.append(wk)

        all_cond = ' '.join(' '.join(w['body']) for w in weeks)
        cars = split_cars(cars_text) if not per_week_cars else \
            sorted({c for w in out_weeks for c in w.get('cars', [])})
        series.append({
            'id': n + 1, 'name': re.sub(r'\s+', ' ', name),
            'category': cat, 'license': lic,
            'official': cat != 'unranked',
            'fixedSetup': bool(re.search(r'\bfixed\b', name, re.I)) or series_key(name) in FIXED_SETUP,
            'multiclass': 'Grid by class' in all_cond,
            'team': 'Team racing' in lines[li],
            'cars': cars,
            'sessions': apply_start_time(name, parse_sessions(freq_line)),
            'weeks': out_weeks,
        })
    return series


def main():
    pdf = sys.argv[1] if len(sys.argv) > 1 else 'schedule.pdf'
    series = parse(pdf)
    starts = sorted(w['start'] for s in series for w in s['weeks'])
    wk1 = Counter(s['weeks'][0]['start'] for s in series if s['weeks'] and s['weeks'][0]['week'] == 1)
    season = re.search(r'20\d\d Season \d', ' '.join(s['name'] for s in series))
    data = {
        'season': {'name': season.group(0) if season else 'Current season', 'start': wk1.most_common(1)[0][0],
                   'end': (date.fromisoformat(starts[-1]) + timedelta(days=6)).isoformat(),
                   'generated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
                   'source': Path(pdf).name},
        'series': series,
    }
    out = Path(__file__).resolve().parent.parent / 'data' / 'schedule.js'
    out.write_text('window.SCHEDULE_DATA = ' + json.dumps(data, ensure_ascii=False) + ';\n', encoding='utf-8')
    # Same data as plain JSON: a public endpoint other people can import, and an example of the format.
    out.with_suffix('.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    n_weeks = sum(len(s['weeks']) for s in series)
    no_len = [(s['name'], w['week']) for s in series for w in s['weeks'] if w['laps'] is None and w['minutes'] is None]
    no_freq = [s['name'] for s in series if not s['sessions']['repeatMinutes'] and not s['sessions']['fixedTimesUtc']]
    print(f'Wrote {out}: {len(series)} series, {n_weeks} race weeks')
    print(f'  weeks without a race length: {len(no_len)}', no_len[:10])
    print(f'  series without parsed start times: {len(no_freq)}', no_freq)
    unused = FIXED_SETUP - {series_key(s['name']) for s in series}
    print(f'  fixed_setup.txt names not in this PDF: {len(unused)}', [' '.join(sorted(k)) for k in unused])
    unused = set(START_TIMES) - {series_key(s['name']) for s in series}
    print(f'  start_times.txt names not in this PDF: {len(unused)}', [' '.join(sorted(k)) for k in unused])


if __name__ == '__main__':
    main()
