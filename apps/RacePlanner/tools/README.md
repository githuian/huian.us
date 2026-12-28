# Race Planner data tools

The app reads `../data/schedule.js`, built from the season schedule PDF iRacing posts on its forums
(e.g. "2027 Season 1 Preliminary Schedule PDF", forums.iracing.com/discussion/102543; needs an iRacing login).
The current schedule is also public, with no login, at
https://members-assets.iracing.com/public/schedulepdf/SeasonSchedule.pdf. iRacing regenerates it during the
season, so compare it with the data after the season starts to pick up late changes.

## New season
```
pip install pypdf
python3 apps/RacePlanner/tools/parse_schedule_pdf.py ~/Downloads/2027S2.pdf
```
It writes `apps/RacePlanner/data/schedule.js` and prints a summary. Check that:
- the series count matches the PDF's table of contents,
- "weeks without a race length" and "series without parsed start times" are both 0.

If either list is not empty, the PDF has a new wording: look at that series in the PDF and extend
`parse_length()` or `parse_sessions()`. Then open the app locally (`python3 -m http.server` from the repo root,
go to /apps/RacePlanner/) and deploy like any other change (patch version bump).

## What gets parsed
- Per series: category and class (from the PDF's table of contents, since the body sometimes puts a section
  heading too early), cars, fixed/open, team racing, multiclass ("Grid by class"), race frequency
  (repeating interval or fixed GMT times; the original text is kept in `sessions.raw`).
- Per week: dates, track/config, per-week cars, lap or time limit (a lap race with a time cap counts as laps; dirt heat races use the feature length),
  rain possible, standing/rolling start.

## Start times
"Races every 2 hours at :15" doesn't say whether races start on even or odd GMT hours, and iRacing uses both
(often one for a series' fixed version and the other for its open one). The parser assumes even hours unless the
series is in `start_times.txt`, which gives its first start after 00:00 GMT. Each season, compare the app's next
start times with the "Race Starts at" times in iRacing's members site (Official > Series list), add or remove
series, then re-run the parser. Its summary lists names in `start_times.txt` that the PDF no longer has.

## Fixed or open setup
The PDF doesn't say which series use fixed setups. A series counts as fixed when its name contains "Fixed" or
it is listed in `fixed_setup.txt`. Each season, check that list against the Fixed badges in iRacing's members
site (Official > Series list, signed in): add new fixed series, remove ones that went open, then re-run the
parser. Its summary lists names in `fixed_setup.txt` that the PDF no longer has.

## Duration estimates
Timed races use their exact length. Lap races get an estimate shown with `~`:
laps × track length ÷ a typical speed for the category (ovals scale with track length), +8%.
Track lengths live in `track_lengths.json`; they're approximate, so add or fix entries to improve the estimates.

## Garage 61 IDs
The Garage 61 links use its own track and car IDs, kept in `../data/garage61.js`. A car or track that isn't in there
gets no Garage 61 link, so refresh the file each season, or when iRacing adds content: sign in at garage61.net, open the
lap search, and copy `id`, `name` and `variant` from the `tracks` and `cars` responses in the browser's network tools
(`platform` "iracing" only, lowest ID first). Then bump its `?v=` tag in `../gate.js`.

## Publishing a schedule for others
The parser also writes `data/schedule.json`. That file is a public endpoint
(https://huian.us/apps/RacePlanner/data/schedule.json) and the reference for the import format: anyone can
host a JSON file in the same shape and load it with **Import schedule…** in the app, or share
`https://huian.us/apps/RacePlanner/?schedule=<url>`. The app validates imported data and ignores what it
doesn't understand; the host must send CORS headers (GitHub Pages and gists do).

## Importing the PDF in the app
Race Planner's **Import schedule… → Choose PDF…** parses the PDF in the browser with `../pdf-import.js`, a
JavaScript port of `parse_schedule_pdf.py` that reads the same `fixed_setup.txt`, `start_times.txt` and
`track_lengths.json` (pdf.js is in `../vendor/pdfjs`). The result is kept in that browser's local storage only.
When you change a parsing rule, change both parsers the same way.
