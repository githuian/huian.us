"""Approximate track lengths in miles, used only to estimate how long lap-limited races take.

The lengths live in track_lengths.json, which the app's PDF import (pdf-import.js) reads too. Keys are lower-case
"Track - Config" or just "Track" (config-specific keys win). Values are approximate and rounded; add or fix entries
as needed. Unknown tracks fall back to a per-category default.
"""
import json
from pathlib import Path

_DATA = json.loads((Path(__file__).resolve().parent / 'track_lengths.json').read_text(encoding='utf-8'))
DEFAULT_MILES = _DATA['default']
LENGTHS = _DATA['lengths']


def track_miles(track, config, category):
    t = track.lower().strip()
    full = f'{t} - {config.lower().strip()}' if config else t
    # longest matching key wins: exact config, then prefixes ("iowa speedway - oval - 2011" -> "iowa speedway")
    for key in sorted(LENGTHS, key=len, reverse=True):
        if full == key or full.startswith(key + ' -') or full.startswith(key + ' '):
            return LENGTHS[key]
    if category == 'dirt_road' or 'rallycross' in full or 'rallyx' in full or 'dirt road' in full:
        return 0.6
    return DEFAULT_MILES.get(category, 1.5)
