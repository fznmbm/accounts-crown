// Receipt scanning — turns a photo of a receipt into a straight, clean page.
// Everything happens on the phone or computer itself; nothing is sent away.
//
//   loadPhoto(file)            → canvas (the right way up)
//   findCorners(canvas)        → [tl, tr, br, bl] or null when it can't tell
//   straighten(canvas, corners) → canvas with just the receipt, squared up
//   cleanUp(canvas, look)      → canvas; look = "clear" | "colour" | "photo"
//   toScanFile(canvas, name)   → JPEG File, small enough to upload as it is

const MAX_PHOTO = 3000; // longest side worked on
const MAX_FILE = 290 * 1024; // under the upload limit, so it isn't shrunk again

const makeCanvas = (w, h) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
const context = (c) => c.getContext("2d", { willReadFrequently: true });
const resize = (src, scale) => {
  const c = makeCanvas(src.width * scale, src.height * scale);
  const ctx = context(c);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const wholePhoto = (c) => [
  { x: 0, y: 0 },
  { x: c.width, y: 0 },
  { x: c.width, y: c.height },
  { x: 0, y: c.height },
];

/** Camera photos get scanned; screenshots (PNG) and PDFs are already clean */
export const isPhoto = (file) =>
  !!file && file.type.startsWith("image/") && !/png|gif|svg/.test(file.type);

/** Throws when the browser can't read the picture (e.g. some HEIC files) */
export async function loadPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PHOTO / Math.max(bitmap.width, bitmap.height));
  const canvas = resize(bitmap, scale);
  bitmap.close?.();
  return canvas;
}

// ── Finding the receipt ─────────────────────────────────────────────────────
// Paper is bright and has little colour, so the lowest of red/green/blue is
// high on paper and low on wood, fabric or a dark table. The biggest bright
// patch is taken as the receipt and boiled down to four corners.

const area = (pts) =>
  Math.abs(
    pts.reduce((t, p, i) => {
      const q = pts[(i + 1) % pts.length];
      return t + p.x * q.y - q.x * p.y;
    }, 0),
  ) / 2;

function hull(points) {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => {
    const out = [];
    list.forEach((pt) => {
      while (
        out.length > 1 &&
        cross(out[out.length - 2], out[out.length - 1], pt) <= 0
      )
        out.pop();
      out.push(pt);
    });
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** Where the lines a→b and c→d cross, or null when they never do */
function crossing(a, b, c, d) {
  const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(den) < 1e-6) return null;
  const m = a.x * b.y - a.y * b.x;
  const n = c.x * d.y - c.y * d.x;
  return {
    x: (m * (c.x - d.x) - (a.x - b.x) * n) / den,
    y: (m * (c.y - d.y) - (a.y - b.y) * n) / den,
  };
}

/**
 * Four corners that go all the way round the outline: the side that adds
 * least when its neighbours are extended to meet is dropped until four are
 * left. Always outside the outline, so nothing on the receipt is cut off.
 */
function toFour(points) {
  const pts = [...points];
  while (pts.length > 4) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const at = (k) => pts[(i + k + pts.length) % pts.length];
      const meet = crossing(at(-1), at(0), at(1), at(2));
      if (!meet) continue;
      // Must meet beyond the side being dropped, not behind it
      const ahead =
        (meet.x - at(0).x) * (at(0).x - at(-1).x) +
        (meet.y - at(0).y) * (at(0).y - at(-1).y);
      const back =
        (meet.x - at(1).x) * (at(1).x - at(2).x) +
        (meet.y - at(1).y) * (at(1).y - at(2).y);
      if (ahead < 0 || back < 0) continue;
      const adds = area([at(0), meet, at(1)]);
      if (!best || adds < best.adds) best = { i, meet, adds };
    }
    if (!best) return null;
    const after = (best.i + 1) % pts.length;
    pts[best.i] = best.meet;
    pts.splice(after, 1);
  }
  return pts;
}

/** Clockwise from the top left */
function inOrder(pts) {
  const cx = pts.reduce((t, p) => t + p.x, 0) / 4;
  const cy = pts.reduce((t, p) => t + p.y, 0) / 4;
  const round = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  const start = round.reduce(
    (best, p, i) => (p.x + p.y < round[best].x + round[best].y ? i : best),
    0,
  );
  return [...round.slice(start), ...round.slice(0, start)];
}

/** Brightness that best splits the picture into paper and not-paper (Otsu) */
function splitLevel(values) {
  const hist = new Array(256).fill(0);
  values.forEach((v) => (hist[v] += 1));
  const sum = hist.reduce((t, n, v) => t + n * v, 0);
  let below = 0;
  let sumBelow = 0;
  let best = 0;
  let level = 128;
  for (let v = 0; v < 256; v++) {
    below += hist[v];
    const above = values.length - below;
    if (!below || !above) continue;
    sumBelow += hist[v] * v;
    const gap = sumBelow / below - (sum - sumBelow) / above;
    const score = below * above * gap * gap;
    if (score > best) {
      best = score;
      level = v;
    }
  }
  return level;
}

export function findCorners(photo) {
  const scale = Math.min(1, 360 / Math.max(photo.width, photo.height));
  const small = resize(photo, scale);
  const { width: w, height: h } = small;
  const px = context(small).getImageData(0, 0, w, h).data;
  const low = new Uint8Array(w * h);
  for (let i = 0; i < low.length; i++)
    low[i] = Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);

  // Smooth, so small print doesn't break the paper up
  const soft = new Uint8Array(w * h);
  const R = 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let t = 0;
      let n = 0;
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          t += low[yy * w + xx];
          n += 1;
        }
      soft[y * w + x] = t / n;
    }
  const level = splitLevel(soft);
  let inSum = 0;
  let inN = 0;
  let outSum = 0;
  soft.forEach((v) => {
    if (v > level) {
      inSum += v;
      inN += 1;
    } else outSum += v;
  });
  // Paper and table too alike to tell apart
  if (!inN || inSum / inN - outSum / (soft.length - inN || 1) < 35) return null;

  // The biggest bright patch
  const seen = new Uint8Array(w * h);
  let patch = [];
  for (let i = 0; i < soft.length; i++) {
    if (seen[i] || soft[i] <= level) continue;
    const found = [i];
    seen[i] = 1;
    for (let k = 0; k < found.length; k++) {
      const c = found[k];
      const x = c % w;
      [x > 0 && c - 1, x < w - 1 && c + 1, c - w, c + w].forEach((n) => {
        if (n === false || n < 0 || n >= soft.length) return;
        if (seen[n] || soft[n] <= level) return;
        seen[n] = 1;
        found.push(n);
      });
    }
    if (found.length > patch.length) patch = found;
  }
  if (patch.length < w * h * 0.06) return null;

  const outline = hull(patch.map((i) => ({ x: i % w, y: Math.floor(i / w) })));
  if (outline.length < 4) return null;
  const sides = toFour(outline);
  if (!sides) return null;
  const four = inOrder(sides);
  const size = area(outline);
  // A receipt fills its own outline and has four straight-ish sides
  if (area(four) > size * 1.15 || patch.length < size * 0.6) return null;
  // Nearly the whole picture: either a close-up, or a white table hiding the
  // edges. Can't tell which, so ask
  if (size > w * h * 0.93) return null;
  if (four.some((p, i) => dist(p, four[(i + 1) % 4]) < 20)) return null;
  // +0.5: the middle of the small picture's pixel
  return four.map((p) => ({
    x: Math.min(photo.width, Math.max(0, (p.x + 0.5) / scale)),
    y: Math.min(photo.height, Math.max(0, (p.y + 0.5) / scale)),
  }));
}

// ── Straightening ───────────────────────────────────────────────────────────

export function straighten(photo, [tl, tr, br, bl]) {
  const w = Math.max(40, Math.round(Math.max(dist(tl, tr), dist(bl, br))));
  const h = Math.max(40, Math.round(Math.max(dist(tl, bl), dist(tr, br))));
  // Perspective from the finished page back to the four corners in the photo
  const dx1 = tr.x - br.x;
  const dx2 = bl.x - br.x;
  const dx3 = tl.x - tr.x + br.x - bl.x;
  const dy1 = tr.y - br.y;
  const dy2 = bl.y - br.y;
  const dy3 = tl.y - tr.y + br.y - bl.y;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-6;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const k = (dx1 * dy3 - dx3 * dy1) / den;
  const a = tr.x - tl.x + g * tr.x;
  const b = bl.x - tl.x + k * bl.x;
  const d = tr.y - tl.y + g * tr.y;
  const e = bl.y - tl.y + k * bl.y;

  const src = context(photo).getImageData(0, 0, photo.width, photo.height).data;
  const page = makeCanvas(w, h);
  const ctx = context(page);
  const image = ctx.createImageData(w, h);
  const out = image.data;
  const maxX = photo.width - 1;
  const maxY = photo.height - 1;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const z = g * u + k * v + 1;
      const sx = Math.min(maxX, Math.max(0, (a * u + b * v + tl.x) / z - 0.5));
      const sy = Math.min(maxY, Math.max(0, (d * u + e * v + tl.y) / z - 0.5));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * photo.width + x0) * 4;
      const i10 = x0 < maxX ? i00 + 4 : i00;
      const down = y0 < maxY ? photo.width * 4 : 0;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = src[i00 + c] * (1 - fx) + src[i10 + c] * fx;
        const bot = src[i00 + down + c] * (1 - fx) + src[i10 + down + c] * fx;
        out[o + c] = top * (1 - fy) + bot * fy;
      }
      out[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return page;
}

// ── Cleaning up ─────────────────────────────────────────────────────────────
// Works out how bright the paper is in each part of the page and evens it
// out, so shadows go and the paper turns white, then darkens the print.

export function cleanUp(page, look = "clear") {
  if (look === "photo") return page;
  const { width: w, height: h } = page;
  const ctx = context(page);
  const px = ctx.getImageData(0, 0, w, h).data;
  const grey = (i) => px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;

  // Paper brightness on a coarse grid: a bright value from each block
  const step = Math.max(12, Math.round(Math.max(w, h) / 70));
  const gw = Math.ceil(w / step) + 1;
  const gh = Math.ceil(h / step) + 1;
  let paper = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      const vals = [];
      const every = Math.max(1, Math.floor(step / 8));
      for (let y = (gy - 0.5) * step; y < (gy + 1) * step; y += every)
        for (let x = (gx - 0.5) * step; x < (gx + 1) * step; x += every) {
          const xx = Math.min(w - 1, Math.max(0, x | 0));
          const yy = Math.min(h - 1, Math.max(0, y | 0));
          vals.push(grey((yy * w + xx) * 4));
        }
      vals.sort((m, n) => m - n);
      paper[gy * gw + gx] = vals[Math.floor(vals.length * 0.85)];
    }
  // Solid dark areas (a logo, a black band) take the paper level around them
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float32Array(paper.length);
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++) {
        let t = 0;
        let n = 0;
        let top = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = gx + dx;
            const yy = gy + dy;
            if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
            const v = paper[yy * gw + xx];
            t += v;
            n += 1;
            top = Math.max(top, v);
          }
        const v = paper[gy * gw + gx];
        next[gy * gw + gx] = v < top * 0.7 ? top : t / n;
      }
    paper = next;
  }

  const even = new Float32Array(w * h);
  const hist = new Uint32Array(256);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 2, (y / step) | 0);
    const fy = Math.min(1, y / step - gy);
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 2, (x / step) | 0);
      const fx = Math.min(1, x / step - gx);
      const p = gy * gw + gx;
      const bg =
        (paper[p] * (1 - fx) + paper[p + 1] * fx) * (1 - fy) +
        (paper[p + gw] * (1 - fx) + paper[p + gw + 1] * fx) * fy;
      const i = y * w + x;
      even[i] = 255 / Math.max(30, bg);
      hist[Math.min(255, (grey(i * 4) * even[i]) | 0)] += 1;
    }
  }
  // The darkest print sets black, so faded receipts come up too — within
  // reason, or a blank page's specks would turn black
  let seen = 0;
  let black = 0;
  while (black < 255 && seen < w * h * 0.01) seen += hist[black++];
  black = Math.min(150, black);
  const white = 232;

  const done = makeCanvas(w, h);
  const outCtx = context(done);
  const image = outCtx.createImageData(w, h);
  const out = image.data;
  const curve = (v) =>
    Math.min(255, Math.max(0, ((v - black) / (white - black)) * 255));
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (look === "clear") {
      const v = curve(grey(o) * even[i]);
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
    } else {
      // Colour: gentler, so stamps and logos keep their colour
      for (let c = 0; c < 3; c++)
        out[o + c] = Math.min(255, px[o + c] * even[i] * 1.06);
    }
    out[o + 3] = 255;
  }
  outCtx.putImageData(image, 0, 0);
  return done;
}

export async function toScanFile(canvas, name = "receipt") {
  const base = String(name).replace(/\.[^.]+$/, "") || "receipt";
  let page = canvas;
  let blob = null;
  for (let tries = 0; tries < 5; tries++) {
    for (const q of [0.85, 0.75, 0.65, 0.55]) {
      const current = page;
      blob = await new Promise((done) => current.toBlob(done, "image/jpeg", q));
      if (blob && blob.size <= MAX_FILE) break;
    }
    if (!blob || blob.size <= MAX_FILE) break;
    page = resize(page, 0.8);
  }
  if (!blob) throw new Error("Couldn't save the scan. Please try again.");
  return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
}
