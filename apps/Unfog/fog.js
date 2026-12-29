import { SIGHT_RADIUS, mercatorX, mercatorY, metre } from './track.js';

const SMALLEST = 2.5;    // screen pixels, so trails stay visible zoomed out
const DENSITY = 0.94;    // how much of the map the fog hides

/** Draws fog over a MapLibre map and rubs it out along the trail. Expects a map that can't rotate or tilt. */
export class Fog {
  #map; #canvas; #context; #pattern; #trail = [];

  constructor(map) {
    this.#map = map;
    this.#canvas = document.createElement('canvas');
    this.#canvas.className = 'fog';
    map.getCanvasContainer().prepend(this.#canvas);
    map.getCanvasContainer().prepend(map.getCanvas());
    this.#context = this.#canvas.getContext('2d');
    this.#pattern = this.#context.createPattern(clouds(), 'repeat');
    map.on('render', () => this.#draw());
    map.on('resize', () => this.#draw());
    this.#draw();
  }

  set trail(linked) {
    this.#trail = linked.map((p) => ({
      x: mercatorX(p.longitude), y: mercatorY(p.latitude), radius: SIGHT_RADIUS * metre(p.latitude), joined: p.joined,
    }));
    this.#draw();
  }

  #draw() {
    const map = this.#map, canvas = this.#canvas, c = this.#context;
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const world = 512 * 2 ** map.getZoom();
    const center = map.getCenter();
    // The map's center isn't the middle of the screen when it's padded to clear the panel.
    const middle = map.project(center);
    const left = mercatorX(center.lng) * world - middle.x, top = mercatorY(center.lat) * world - middle.y;

    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.globalCompositeOperation = 'copy';
    c.globalAlpha = 1;
    c.fillStyle = this.#pattern;
    // The clouds stick to the map. As it zooms in they grow, while a finer copy fades in to replace them.
    const fraction = map.getZoom() - Math.floor(map.getZoom());
    for (const [scale, alpha] of [[2 * 2 ** fraction, 1], [2 ** fraction, fraction]]) {
      const tile = 512 * scale;
      this.#pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, -(left % tile), -(top % tile)]));
      c.globalAlpha = alpha;
      c.fillRect(0, 0, width, height);
      c.globalCompositeOperation = 'source-over';
    }
    c.globalCompositeOperation = 'destination-out';
    c.globalAlpha = 1 - DENSITY;
    c.fillRect(0, 0, width, height);
    if (!this.#trail.length) return;

    c.lineCap = c.lineJoin = 'round';
    // Trails change width with latitude, so nearby points of similar width are drawn together.
    for (const [radius, path] of this.#paths(world, left, top, width, height)) {
      // Each pass is a little narrower and clears a little more, which gives a soft edge.
      const passes = Math.round(Math.min(Math.max(radius / 2, 5), 24));
      let cleared = 0;
      for (let i = 1; i <= passes; i++) {
        const t = i / passes, target = t * t * (3 - 2 * t);
        c.globalAlpha = Math.min(1, (target - cleared) / (1 - cleared));
        c.lineWidth = radius * (1.3 - 0.6 * t) * 2;
        c.stroke(path);
        cleared = target;
      }
    }
  }

  #paths(world, left, top, width, height) {
    const paths = new Map();
    let previous = null, drawn = null;
    for (const p of this.#trail) {
      const x = p.x * world - left, y = p.y * world - top;
      const radius = Math.max(p.radius * world, SMALLEST);
      const margin = radius * 1.3 + 2;
      const visible = x > -margin && y > -margin && x < width + margin && y < height + margin;
      const from = p.joined ? previous : null;
      if (visible || from?.visible) {
        // Half-pixel steps in width keep the number of separate strokes small.
        const key = Math.round(radius * 2) / 2;
        let path = paths.get(key);
        if (!path) paths.set(key, path = new Path2D());
        // Zoomed out, most points land on the pixel just drawn.
        if (!drawn || Math.abs(drawn.x - x) + Math.abs(drawn.y - y) > 0.5 || !from) {
          path.moveTo(from ? from.x : x, from ? from.y : y);
          path.lineTo(x + 0.01, y);
          drawn = { x, y };
        }
      }
      previous = { x, y, visible };
    }
    return paths;
  }
}

/** Repeating cloud texture, in the same colours as the iPhone app. */
function clouds() {
  const size = 512, field = new Float32Array(size * size);
  let seed = 7;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let octave = 0, amplitude = 0.5, n = 4; octave < 6; octave++, amplitude /= 2, n *= 2) {
    const lattice = Float32Array.from({ length: n * n }, random);
    for (let y = 0; y < size; y++) {
      const fy = y / size * n, y0 = Math.floor(fy), y1 = (y0 + 1) % n, ty = smooth(fy - y0);
      for (let x = 0; x < size; x++) {
        const fx = x / size * n, x0 = Math.floor(fx), x1 = (x0 + 1) % n, tx = smooth(fx - x0);
        const a = lattice[y0 * n + x0] * (1 - tx) + lattice[y0 * n + x1] * tx;
        const b = lattice[y1 * n + x0] * (1 - tx) + lattice[y1 * n + x1] * tx;
        field[y * size + x] += (a * (1 - ty) + b * ty) * amplitude;
      }
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d'), image = context.createImageData(size, size);
  const dark = [28, 36, 46], light = [74, 88, 104];
  field.forEach((value, i) => {
    const t = smooth(Math.min(Math.max((value - 0.25) / 0.5, 0), 1));
    for (let k = 0; k < 3; k++) image.data[i * 4 + k] = dark[k] + (light[k] - dark[k]) * t;
    image.data[i * 4 + 3] = 255;
  });
  context.putImageData(image, 0, 0);
  return canvas;
}
