import assert from "node:assert/strict";
import { test } from "node:test";
import { edgeColor, fitWithin, hasTransparency, removeSolidBackground, type Pixels } from "./image-tools";

/** A white square with a red ring, and white inside the ring. */
function ringImage(size = 12): Pixels {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const ring = (x === 3 || x === size - 4 || y === 3 || y === size - 4) && x >= 3 && x <= size - 4 && y >= 3 && y <= size - 4;
      data.set(ring ? [220, 20, 40, 255] : [255, 255, 255, 255], i);
    }
  }
  return { data, width: size, height: size };
}

const alphaAt = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4 + 3];

test("finds the background color from the edges", () => {
  assert.deepEqual(edgeColor(ringImage()), [255, 255, 255]);
});

test("clears the outer background but keeps the subject and enclosed areas", () => {
  const img = ringImage();
  const cleared = removeSolidBackground(img);
  assert.ok(cleared > 0);
  assert.equal(alphaAt(img, 0, 0), 0, "corner cleared");
  assert.equal(alphaAt(img, 3, 3), 255, "red ring kept");
  assert.equal(alphaAt(img, 6, 6), 255, "white inside the ring kept, since it isn't connected to the edge");
  assert.ok(hasTransparency(img));
});

test("an image that is already transparent around the edge is left alone", () => {
  const img = ringImage();
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 0;
  assert.equal(removeSolidBackground(img), 0);
});

test("tolerance controls how close a color must be", () => {
  // A background that fades from white to light gray across the image.
  const img = ringImage();
  for (let p = 0; p < img.width * img.height; p++) {
    if (img.data[p * 4 + 1] === 255) {
      const shade = 255 - (p % img.width) * 6;
      img.data.set([shade, shade, shade], p * 4);
    }
  }
  const loose = { ...img, data: new Uint8ClampedArray(img.data) };
  const strict = removeSolidBackground(img, 4);
  const relaxed = removeSolidBackground(loose, 80);
  assert.ok(relaxed > strict, `${relaxed} > ${strict}`);
});

test("sizes scale down to fit, never up", () => {
  assert.deepEqual(fitWithin(4000, 2000, 2000), { width: 2000, height: 1000 });
  assert.deepEqual(fitWithin(800, 600, 2000), { width: 800, height: 600 });
});
