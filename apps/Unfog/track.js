// Turns saved GPS positions into trails and uncovered area, using the same rules as the iPhone app
// (TrackFilter.swift and ExplorationIndex.swift), so both show the same map and numbers.

export const SIGHT_RADIUS = 40;      // metres you can see from where you stand
const TOP_SPEED = 100;               // metres per second
const LONGEST_LINK = 500;            // metres
const LONGEST_GAP = 60;              // seconds
const WORST_ACCURACY = 50;           // metres
const STEP = 8;                      // metres between points on a joined trail
const CELLS = 2 ** 21;               // grid squares around the world
const EARTH = 40075016.686;          // metres around the equator
const RAD = Math.PI / 180;

/** Web Mercator position, 0 to 1 in both directions. */
export const mercatorX = (longitude) => longitude / 360 + 0.5;
export const mercatorY = (latitude) => {
  const s = Math.sin(latitude * RAD);
  return Math.min(1, Math.max(0, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)));
};
const latitudeAt = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD;

/** Size of one metre at this latitude, in Mercator units. */
export const metre = (latitude) => 1 / (EARTH * Math.cos(latitude * RAD));

function distance(a, b) {
  const h = Math.sin((b.latitude - a.latitude) * RAD / 2) ** 2
    + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin((b.longitude - a.longitude) * RAD / 2) ** 2;
  return 2 * EARTH / (2 * Math.PI) * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Points in time order, each marked with whether a trail joins it to the one before. */
export function link(points) {
  const sorted = [...points].sort((a, b) => a.time - b.time);
  let last = null;
  return sorted.filter((p) => p.accuracy == null || p.accuracy <= WORST_ACCURACY).map((p) => {
    // No accuracy means only the map square was known, so there's nothing to join.
    if (p.accuracy == null) return { ...p, joined: false };
    const seconds = last ? (p.time - last.time) / 1000 : Infinity;
    const metres = last ? distance(last, p) : Infinity;
    const joined = seconds <= LONGEST_GAP && metres <= LONGEST_LINK
      && Math.max(0, metres - last.accuracy - p.accuracy) / Math.max(seconds, 1) <= TOP_SPEED
      && Math.abs(p.longitude - last.longitude) < 180;
    const from = joined ? last : null;
    last = p;
    return { ...p, joined, from };
  });
}

/** Counts uncovered ground. Overlapping passes count once. */
export class Area {
  #visited = new Set();
  #revealed = new Set();
  total = 0;
  today = 0;

  constructor(now = new Date()) {
    this.dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  }

  add(linked) {
    for (const p of linked) {
      if (p.from) {
        const steps = Math.max(1, Math.ceil(distance(p.from, p) / STEP));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          this.#visit(p.from.latitude + (p.latitude - p.from.latitude) * t,
            p.from.longitude + (p.longitude - p.from.longitude) * t, p.time);
        }
      } else {
        this.#visit(p.latitude, p.longitude, p.time);
      }
    }
  }

  #visit(latitude, longitude, time) {
    const x = Math.min(CELLS - 1, Math.floor(mercatorX(longitude) * CELLS));
    const y = Math.min(CELLS - 1, Math.floor(mercatorY(latitude) * CELLS));
    const key = y * CELLS + x;
    if (this.#visited.has(key)) return;
    this.#visited.add(key);
    const reach2 = (SIGHT_RADIUS / this.#side(y)) ** 2, reach = Math.floor(Math.sqrt(reach2));
    for (let dy = -reach; dy <= reach; dy++) {
      const row = y + dy;
      if (row < 0 || row >= CELLS) continue;
      const square = this.#side(row) ** 2;
      for (let dx = -reach; dx <= reach; dx++) {
        if (dx * dx + dy * dy > reach2) continue;
        const cell = row * CELLS + (x + dx + CELLS) % CELLS;
        if (this.#revealed.has(cell)) continue;
        this.#revealed.add(cell);
        this.total += square;
        if (time >= this.dayStart) this.today += square;
      }
    }
  }

  #sides = new Map();
  #side(row) {
    let side = this.#sides.get(row);
    if (side === undefined) {
      side = EARTH / CELLS * Math.cos(latitudeAt((row + 0.5) / CELLS) * RAD);
      this.#sides.set(row, side);
    }
    return side;
  }
}

/** Same units and rounding as the iPhone app. */
export function formatArea(squareMetres, metric) {
  const text = (value, digits, unit) =>
    `${value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`;
  if (metric) return squareMetres < 100000 ? text(squareMetres, 0, 'm²') : text(squareMetres / 1e6, 2, 'km²');
  const acres = squareMetres / 4046.8564224;
  return acres < 100 ? text(acres, 1, 'ac') : text(acres / 640, 2, 'sq mi');
}

/**
 * Each phone's last position, newest first. A phone gets a new recording when Unfog is reinstalled, so they're matched
 * by name, as in MapModel.kt. Positions from before Unfog 0.3.0 have no name, and only count if there's nothing else.
 */
export function lastPositions(recordings) {
  const phones = new Map();
  for (const points of recordings) {
    const last = points.reduce((a, b) => (!a || b.time > a.time ? b : a), null);
    if (!last) continue;
    const name = last.device?.name ?? '';
    if (!phones.has(name) || last.time > phones.get(name).time) phones.set(name, { ...last, name });
  }
  if (phones.size > 1) phones.delete('');
  return [...phones.values()].sort((a, b) => b.time - a.time);
}

/**
 * Tells a phone that isn't moving from one that has gone quiet. Phones upload every minute while moving, and check in
 * every 10 minutes otherwise. An upload counts as contact, and means the phone was moving. `now` is when this page was
 * last online. Returns null for a phone with an older Unfog, which never checks in. Status.kt has the same rules.
 */
export function status({ state, seen, uploaded }, now) {
  if (!['moving', 'still', 'paused', 'stopped'].includes(state) || !seen) return null;
  const moving = state === 'moving' || (uploaded ?? 0) > seen;
  // Pausing on an iPhone lets iOS suspend Unfog, so silence is expected.
  if (state === 'paused' && !moving) return 'paused';
  if (now - Math.max(seen, uploaded ?? 0) > (moving ? 15 : 25) * 60000) return 'silent';
  return moving ? 'moving' : state;
}
