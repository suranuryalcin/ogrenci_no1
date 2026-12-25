import {
  toGrayscale, otsuThreshold, binarize,
  connectedComponents, findMarkers, detectOrientation,
  computeHomography, warpPerspectiveBinary
} from './imageproc.js';

const FORM_W_MM = 210, FORM_H_MM = 297;
const TARGET_PX_PER_MM = 4;
const TARGET_W = FORM_W_MM * TARGET_PX_PER_MM;
const TARGET_H = FORM_H_MM * TARGET_PX_PER_MM;

const TARGET_MARKERS = [
  { x: 17.5 * TARGET_PX_PER_MM, y: 17.5 * TARGET_PX_PER_MM },
  { x: 192.5 * TARGET_PX_PER_MM, y: 17.5 * TARGET_PX_PER_MM },
  { x: 17.5 * TARGET_PX_PER_MM, y: 279.5 * TARGET_PX_PER_MM },
  { x: 192.5 * TARGET_PX_PER_MM, y: 279.5 * TARGET_PX_PER_MM }
];

function numBubbleCenter(row, val) {
  return {
    x: Math.round((60 + val * 10) * TARGET_PX_PER_MM),
    y: Math.round((62 + row * 8) * TARGET_PX_PER_MM)
  };
}

function ansBubbleCenter(q, opt) {
  const col = Math.floor(q / 10);
  const row = q % 10;
  const startX = [25, 82.5, 140][col];
  const startY = 145 + row * 13;
  return {
    x: Math.round((startX + 6 + opt * 9) * TARGET_PX_PER_MM),
    y: Math.round(startY * TARGET_PX_PER_MM)
  };
}

function bubbleFillRatio(bin, W, H, cx, cy, radiusPx) {
  let dark = 0, total = 0;
  const r2 = radiusPx * radiusPx;
  for (let y = Math.max(0, cy - radiusPx); y <= Math.min(H - 1, cy + radiusPx); y++) {
    for (let x = Math.max(0, cx - radiusPx); x <= Math.min(W - 1, cx + radiusPx); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        total++;
        if (bin[y * W + x] === 1) dark++;
      }
    }
  }
  return total ? dark / total : 0;
}

export function readFrame(imageData) {
  const { width, height } = imageData;
  const gray = toGrayscale(imageData);
  const thr = otsuThreshold(gray);
  const bin = binarize(gray, thr);

  const comps = connectedComponents(bin, width, height);
  const markers = findMarkers(comps, width, height);
  if (!markers) return { error: 'MARKER_NOT_FOUND' };

  const orientation = detectOrientation(markers, bin, width, height);
  if (orientation !== 'OK') return { error: 'WRONG_ORIENTATION', orientation };

  const src = markers.map(m => ({ x: m.cx, y: m.cy }));
  const H_dstToSrc = computeHomography(TARGET_MARKERS, src);
  if (!H_dstToSrc) return { error: 'HOMOGRAPHY_FAILED' };

  const warpedBin = warpPerspectiveBinary(bin, width, height, H_dstToSrc, TARGET_W, TARGET_H);

  const FILL_THRESHOLD = 0.45;
  const BUBBLE_RADIUS_PX = Math.round(3.0 * TARGET_PX_PER_MM);

  const digits = [];
  for (let row = 0; row < 9; row++) {
    let best = -1, bestFill = 0, count = 0;
    for (let val = 0; val < 10; val++) {
      const c = numBubbleCenter(row, val);
      const fill = bubbleFillRatio(warpedBin, TARGET_W, TARGET_H, c.x, c.y, BUBBLE_RADIUS_PX);
      if (fill > FILL_THRESHOLD) { count++; if (fill > bestFill) { bestFill = fill; best = val; } }
    }
    if (count === 0) digits.push(null);
    else if (count > 1) digits.push('DUP');
    else digits.push(best);
  }

  const answers = [];
  for (let q = 0; q < 25; q++) {
    const marked = [];
    for (let o = 0; o < 5; o++) {
      const c = ansBubbleCenter(q, o);
      const fill = bubbleFillRatio(warpedBin, TARGET_W, TARGET_H, c.x, c.y, BUBBLE_RADIUS_PX);
      if (fill > FILL_THRESHOLD) marked.push(o);
    }
    if (marked.length === 0) answers.push(null);
    else if (marked.length === 1) answers.push(marked[0]);
    else answers.push('DUP');
  }

  const studentNo = digits.every(d => typeof d === 'number') ? digits.join('') : null;
  return { studentNo, digits, answers, orientation };
}

export class ThreeStageVerifier {
  constructor(enabled = true) {
    this.enabled = enabled;
    this.buffer = [];
  }
  reset() { this.buffer = []; }

  push(result) {
    if (result.error) { this.reset(); return { done: false, error: result.error }; }
    if (!this.enabled) return { done: true, result };

    this.buffer.push(result);
    if (this.buffer.length > 3) this.buffer.shift();

    const progress = this.buffer.length;
    if (this.buffer.length === 3) {
      const [a, b, c] = this.buffer;
      const same = (
        a.studentNo === b.studentNo && b.studentNo === c.studentNo &&
        a.answers.length === c.answers.length &&
        a.answers.every((v, i) => v === b.answers[i] && v === c.answers[i])
      );
      if (same) {
        const r = this.buffer[0];
        this.reset();
        return { done: true, result: r };
      }
      this.reset();
      return { done: false, restart: true, progress: 0 };
    }
    return { done: false, progress };
  }
}