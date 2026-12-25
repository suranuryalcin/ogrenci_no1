export function toGrayscale(imageData) {
  const { data, width, height } = imageData;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
  }
  return gray;
}

export function otsuThreshold(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0, wB = 0, maxVar = 0, threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) ** 2;
    if (varBetween > maxVar) { maxVar = varBetween; threshold = t; }
  }
  return threshold;
}

export function binarize(gray, threshold) {
  const bin = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) bin[i] = gray[i] < threshold ? 1 : 0;
  return bin;
}

export function connectedComponents(bin, width, height) {
  const labels = new Int32Array(width * height).fill(-1);
  const comps = [];
  const stack = new Int32Array(width * height);
  const dx = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dy = [-1, -1, -1, 0, 0, 1, 1, 1];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (bin[idx] !== 1 || labels[idx] !== -1) continue;

      const id = comps.length;
      let minX = x, maxX = x, minY = y, maxY = y;
      let area = 0, sumX = 0, sumY = 0;

      let sp = 0;
      stack[sp++] = idx;
      labels[idx] = id;

      while (sp > 0) {
        const cur = stack[--sp];
        const cy = (cur / width) | 0;
        const cx = cur - cy * width;
        area++; sumX += cx; sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let k = 0; k < 8; k++) {
          const nx = cx + dx[k], ny = cy + dy[k];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const nidx = ny * width + nx;
          if (bin[nidx] === 1 && labels[nidx] === -1) {
            labels[nidx] = id;
            stack[sp++] = nidx;
          }
        }
      }

      comps.push({
        id, area,
        cx: sumX / area, cy: sumY / area,
        w: maxX - minX + 1, h: maxY - minY + 1,
        minX, minY, maxX, maxY
      });
    }
  }
  return comps;
}

export function findMarkers(comps, width, height) {
  const candidates = comps.filter(c => {
    const wRatio = c.w / width;
    const hRatio = c.h / height;
    const fill = c.area / (c.w * c.h);
    return (
      wRatio > 0.015 && wRatio < 0.20 &&
      hRatio > 0.015 && hRatio < 0.20 &&
      Math.abs(c.w - c.h) / Math.max(c.w, c.h) < 0.35 &&
      fill > 0.15 && fill < 0.90
    );
  });

  const cx = width / 2, cy = height / 2;
  const best = {};
  for (const c of candidates) {
    const quadrant = (c.cx < cx ? 0 : 1) + (c.cy < cy ? 0 : 2);
    const dist = Math.hypot(c.cx - cx, c.cy - cy);
    if (!best[quadrant] || dist > best[quadrant].dist) {
      best[quadrant] = { ...c, quadrant, dist };
    }
  }
  if (Object.keys(best).length < 4) return null;
  return [best[0], best[1], best[2], best[3]];
}

export function isCircleMarker(comp, bin, width, height) {
  const { minX, minY, maxX, maxY } = comp;
  const padX = Math.max(1, Math.round((maxX - minX) * 0.08));
  const padY = Math.max(1, Math.round((maxY - minY) * 0.08));
  const corners = [
    [minX + padX, minY + padY],
    [maxX - padX, minY + padY],
    [minX + padX, maxY - padY],
    [maxX - padX, maxY - padY]
  ];
  let filled = 0;
  for (const [x, y] of corners) {
    if (x >= 0 && y >= 0 && x < width && y < height && bin[y * width + x] === 1) {
      filled++;
    }
  }
  return filled <= 1;
}

export function detectOrientation(markers, bin, width, height) {
  if (isCircleMarker(markers[3], bin, width, height)) return 'OK';
  for (let i = 0; i < 4; i++) {
    if (isCircleMarker(markers[i], bin, width, height)) {
      return ['ROT180', 'ROT90CCW', 'ROT90CW', 'OK'][i];
    }
  }
  return 'UNKNOWN';
}

export function computeHomography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const n = 8;
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(A[r][i]) > Math.abs(A[maxRow][i])) maxRow = r;
    }
    [A[i], A[maxRow]] = [A[maxRow], A[i]];
    [b[i], b[maxRow]] = [b[maxRow], b[i]];
    const pivot = A[i][i];
    if (Math.abs(pivot) < 1e-12) return null;
    for (let j = i; j < n; j++) A[i][j] /= pivot;
    b[i] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i];
      for (let j = i; j < n; j++) A[r][j] -= f * A[i][j];
      b[r] -= f * b[i];
    }
  }
  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

export function applyHomography(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < 1e-9) return { x: -1, y: -1 };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w
  };
}

export function warpPerspectiveBinary(bin, srcW, srcH, H_dstToSrc, dstW, dstH) {
  const out = new Uint8Array(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    const rowOff = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const p = applyHomography(H_dstToSrc, x, y);
      const sx = Math.round(p.x);
      const sy = Math.round(p.y);
      if (sx >= 0 && sy >= 0 && sx < srcW && sy < srcH) {
        out[rowOff + x] = bin[sy * srcW + sx];
      }
    }
  }
  return out;
}