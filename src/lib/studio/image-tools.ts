/**
 * Image helpers that work on raw RGBA pixels, so they run the same in the browser and in tests.
 */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const distance = (d: Uint8ClampedArray, i: number, c: [number, number, number]) =>
  Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);

/** The most common color around the image's edge: for logos and product shots, its background. */
export function edgeColor({ data, width, height }: Pixels): [number, number, number] | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let opaque = 0;
  const visit = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 128) return;
    opaque++;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++;
    b.r += data[i];
    b.g += data[i + 1];
    b.b += data[i + 2];
    buckets.set(key, b);
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0);
    visit(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    visit(0, y);
    visit(width - 1, y);
  }
  if (!opaque) return null; // Already transparent around the edge.
  const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  return [Math.round(top.r / top.n), Math.round(top.g / top.n), Math.round(top.b / top.n)];
}

/**
 * Makes a solid background transparent. Starts from the edges and spreads through connected
 * pixels close to the edge color, so matching colors inside the subject are kept. Pixels just
 * past the tolerance are faded, which softens the cut edge. Returns how many pixels were cleared.
 *
 * @param tolerance  How different a pixel can be from the background color (0-255 scale).
 */
export function removeSolidBackground(pixels: Pixels, tolerance = 40): number {
  const { data, width, height } = pixels;
  const color = edgeColor(pixels);
  if (!color) return 0;

  const cleared = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const seed = (x: number, y: number) => {
    const p = y * width + x;
    if (!cleared[p] && distance(data, p * 4, color) <= tolerance) {
      cleared[p] = 1;
      queue[tail++] = p;
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x, 0);
    seed(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    seed(0, y);
    seed(width - 1, y);
  }
  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) seed(x - 1, y);
    if (x < width - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < height - 1) seed(x, y + 1);
  }

  let count = 0;
  for (let p = 0; p < width * height; p++) {
    if (cleared[p]) {
      data[p * 4 + 3] = 0;
      count++;
    }
  }
  // Soften the edge: kept pixels touching a cleared one fade by how close they are to the background.
  for (let p = 0; p < width * height; p++) {
    if (cleared[p]) continue;
    const x = p % width;
    const y = (p - x) / width;
    const touches =
      (x > 0 && cleared[p - 1]) || (x < width - 1 && cleared[p + 1]) || (y > 0 && cleared[p - width]) || (y < height - 1 && cleared[p + width]);
    if (!touches) continue;
    const d = distance(data, p * 4, color);
    if (d < tolerance * 2) data[p * 4 + 3] = Math.round(data[p * 4 + 3] * Math.min(1, (d - tolerance) / tolerance + 0.35));
  }
  return count;
}

/** Scales a size down to fit within a longest side, keeping its shape. */
export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** True when any pixel is transparent, so the image should be saved in a format that keeps it. */
export function hasTransparency({ data }: Pixels): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}
