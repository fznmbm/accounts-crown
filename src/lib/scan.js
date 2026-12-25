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
// Several ways of telling paper from table each suggest a few outlines. Every
// outline is then judged the same way: is there really an edge all along its
// four sides? The best one is snapped to those edges. So a light table, a
// shadow or something else in the picture doesn't win just by being bright.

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
  return pts.length === 4 ? pts : null;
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

/** Brightness that best splits the values above `from` into two (Otsu) */
function splitLevel(values, from = -1) {
  const hist = new Array(256).fill(0);
  let count = 0;
  values.forEach((v) => {
    if (v > from) {
      hist[v] += 1;
      count += 1;
    }
  });
  const sum = hist.reduce((t, n, v) => t + n * v, 0);
  let below = 0;
  let sumBelow = 0;
  let best = 0;
  let level = 128;
  for (let v = 0; v < 256; v++) {
    below += hist[v];
    const above = count - below;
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

/** Average over a (2r+1)-pixel square */
function blur(src, w, h, r) {
  const pass = (from, across, along, stepA, stepB) => {
    const to = new Float32Array(from.length);
    for (let b = 0; b < along; b++) {
      let t = 0;
      let n = 0;
      for (let a = 0; a < Math.min(r, across); a++) {
        t += from[b * stepB + a * stepA];
        n += 1;
      }
      for (let a = 0; a < across; a++) {
        if (a + r < across) {
          t += from[b * stepB + (a + r) * stepA];
          n += 1;
        }
        if (a - r - 1 >= 0) {
          t -= from[b * stepB + (a - r - 1) * stepA];
          n -= 1;
        }
        to[b * stepB + a * stepA] = t / n;
      }
    }
    return to;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

/** Connected patches of a mask, biggest first */
function patches(mask, w, h, least) {
  const seen = new Uint8Array(mask.length);
  const all = [];
  for (let i = 0; i < mask.length; i++) {
    if (seen[i] || !mask[i]) continue;
    const found = [i];
    seen[i] = 1;
    const add = (n) => {
      if (mask[n] && !seen[n]) {
        seen[n] = 1;
        found.push(n);
      }
    };
    for (let k = 0; k < found.length; k++) {
      const c = found[k];
      const x = c % w;
      if (x > 0) add(c - 1);
      if (x < w - 1) add(c + 1);
      if (c >= w) add(c - w);
      if (c + w < mask.length) add(c + w);
    }
    if (found.length >= least) all.push(found);
  }
  return all.sort((a, b) => b.length - a.length);
}

/**
 * { corners: [tl, tr, br, bl], sure } — sure = every side has a clear edge,
 * so it can be used without asking — or null when nothing looks like paper
 */
export function findCorners(photo) {
  const scale = Math.min(1, 420 / Math.max(photo.width, photo.height));
  const small = resize(photo, scale);
  const { width: w, height: h } = small;
  const px = context(small).getImageData(0, 0, w, h).data;
  const size = w * h;
  const rgb = [0, 1, 2].map((c) => {
    const one = new Float32Array(size);
    for (let i = 0; i < size; i++) one[i] = px[i * 4 + c];
    return blur(one, w, h, 1);
  });

  // How strongly the picture changes across (gx) and down (gy) each pixel, in
  // whichever colour changes most. Positive = brighter to the right / below
  const gx = new Float32Array(size);
  const gy = new Float32Array(size);
  const edge = new Uint8Array(size);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let top = 0;
      rgb.forEach((c) => {
        const dx =
          (c[i + 1] - c[i - 1]) * 2 +
          c[i + 1 - w] -
          c[i - 1 - w] +
          c[i + 1 + w] -
          c[i - 1 + w];
        const dy =
          (c[i + w] - c[i - w]) * 2 +
          c[i + w - 1] -
          c[i - w - 1] +
          c[i + w + 1] -
          c[i - w + 1];
        const m = dx * dx + dy * dy;
        if (m > top) {
          top = m;
          gx[i] = dx / 4;
          gy[i] = dy / 4;
        }
      });
      edge[i] = Math.min(255, Math.sqrt(top) / 4);
    }

  // Ways of telling paper from table
  const bytes = (fn) => {
    const one = new Float32Array(size);
    for (let i = 0; i < size; i++)
      one[i] = fn(rgb[0][i], rgb[1][i], rgb[2][i], i);
    return Uint8Array.from(blur(one, w, h, 2), (v) =>
      Math.min(255, Math.max(0, v)),
    );
  };
  // The table's colour: the middle value round the rim of the picture
  const rim = rgb.map((c) => {
    const v = [];
    const m = Math.max(2, Math.round(Math.min(w, h) * 0.03));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (x < m || y < m || x >= w - m || y >= h - m) v.push(c[y * w + x]);
    return v.sort((a, b) => a - b)[v.length >> 1];
  });
  const light = bytes((r, g, b) => Math.min(r, g, b));
  const plain = bytes(
    (r, g, b) => 255 - 2.5 * (Math.max(r, g, b) - Math.min(r, g, b)),
  );
  const apart = bytes(
    (r, g, b) => 2 * Math.hypot(r - rim[0], g - rim[1], b - rim[2]),
  );
  const masks = [];
  [light, plain, apart].forEach((map) => {
    const one = splitLevel(map);
    const two = splitLevel(map, one);
    [one, two, Math.round((one + two) / 2)].forEach((level) =>
      masks.push(map.map((v) => (v > level ? 1 : 0))),
    );
  });
  // …and the outlines of things, from the edges alone
  const strong = splitLevel(edge);
  [strong, strong * 0.6, strong * 0.35].forEach((level) => {
    const thick = blur(
      edge.map((v) => (v > level ? 255 : 0)),
      w,
      h,
      2,
    );
    masks.push(Uint8Array.from(thick, (v) => (v > 40 ? 1 : 0)));
  });

  const RIM = 3;
  const onRim = (a, b) =>
    (a.x < RIM && b.x < RIM) ||
    (a.y < RIM && b.y < RIM) ||
    (a.x > w - 1 - RIM && b.x > w - 1 - RIM) ||
    (a.y > h - 1 - RIM && b.y > h - 1 - RIM);
  /** Strongest edge near each point along a side, looking `reach` either way */
  const along = (a, b, reach) => {
    const len = dist(a, b) || 1;
    // Points into the page, as corners go clockwise
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const n = Math.max(16, Math.round(len / 5));
    const out = [];
    for (let k = 0; k < n; k++) {
      const t = 0.05 + (0.9 * k) / (n - 1);
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      let top = { g: 0, off: 0 };
      for (let off = -reach; off <= reach; off++) {
        const xx = Math.round(x + nx * off);
        const yy = Math.round(y + ny * off);
        if (xx < 1 || yy < 1 || xx >= w - 1 || yy >= h - 1) continue;
        const i = yy * w + xx;
        const g = gx[i] * nx + gy[i] * ny; // positive = brighter inside
        // Nearer wins when much the same, so print inside doesn't pull it in
        const worth = Math.abs(g) * (1 - (0.35 * Math.abs(off)) / (reach + 1));
        if (worth > top.worth || top.worth == null)
          top = { g, off, worth, x: x + nx * off, y: y + ny * off };
      }
      out.push(top);
    }
    return out;
  };
  const EDGE = 7; // the least change that counts as an edge
  const judge = (q) => {
    if (area(q) < size * 0.05) return null;
    const angles = q.map((p, i) => {
      const a = q[(i + 3) % 4];
      const b = q[(i + 1) % 4];
      return (
        (Math.acos(
          ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) /
            (dist(a, p) * dist(b, p) || 1),
        ) *
          180) /
        Math.PI
      );
    });
    if (angles.some((a) => !(a > 50 && a < 130))) return null;
    let rims = 0;
    const sides = q.map((a, i) => {
      const b = q[(i + 1) % 4];
      if (dist(a, b) < 18) return 0;
      if (onRim(a, b)) {
        rims += 1;
        return 0.45; // runs off the picture: neither for nor against
      }
      const found = along(a, b, 3);
      const brighter = found.filter((f) => f.g > EDGE).length;
      const darker = found.filter((f) => f.g < -EDGE).length;
      // Paper is nearly always the brighter side of its own edge
      return Math.max(brighter, darker * 0.7) / found.length;
    });
    if (rims > 2) return null;
    // If the sides either side of this one carry straight on past it, the
    // paper does too: this is a shadow or a line of print, not the end of it
    const cutShort = q.some((a, i) => {
      const b = q[(i + 1) % 4];
      if (onRim(a, b)) return false;
      const goesOn = (from, to) => {
        const more = Math.max(14, dist(from, to) * 0.2);
        const by = more / (dist(from, to) || 1);
        const end = {
          x: to.x + (to.x - from.x) * by,
          y: to.y + (to.y - from.y) * by,
        };
        if (end.x < 1 || end.y < 1 || end.x > w - 2 || end.y > h - 2)
          return false;
        return [from, to, end];
      };
      const one = goesOn(q[(i + 3) % 4], a);
      const two = goesOn(q[(i + 2) % 4], b);
      if (!one || !two) return false;
      const share = (f) => f.filter((p) => p.g > EDGE).length / f.length;
      return (
        share(along(one[1], one[2], 2)) > 0.7 &&
        share(along(two[2], two[1], 2)) > 0.7
      );
    });
    const least = Math.min(...sides);
    const mean = sides.reduce((t, s) => t + s, 0) / 4;
    const big = Math.min(1, area(q) / (size * 0.35));
    return {
      q,
      least,
      mean,
      rims,
      cutShort,
      // Bigger is better between equals: the page, not a box printed on it
      score:
        (0.55 * mean + 0.45 * least) * (0.7 + 0.3 * big) * (cutShort ? 0.7 : 1),
    };
  };
  const inside = (p) => ({
    x: Math.min(w - 1, Math.max(0, p.x)),
    y: Math.min(h - 1, Math.max(0, p.y)),
  });
  /** Moves each side onto the edge it runs along */
  const snap = (q, reach) => {
    const lines = q.map((a, i) => {
      const b = q[(i + 1) % 4];
      if (onRim(a, b) || dist(a, b) < 18) return [a, b];
      const pts = along(a, b, reach).filter((f) => f.g > EDGE);
      if (pts.length < 6) return [a, b];
      // The line most of the points agree on
      let best = { n: 0 };
      const near = 1.6;
      for (let i1 = 0; i1 < pts.length; i1++)
        for (
          let i2 = i1 + Math.ceil(pts.length / 3);
          i2 < pts.length;
          i2 += 2
        ) {
          const p1 = pts[i1];
          const p2 = pts[i2];
          const len = dist(p1, p2) || 1;
          const nx = (p2.y - p1.y) / len;
          const ny = -(p2.x - p1.x) / len;
          const agree = pts.filter(
            (p) => Math.abs((p.x - p1.x) * nx + (p.y - p1.y) * ny) < near,
          );
          if (agree.length > best.n) best = { n: agree.length, agree };
        }
      if (best.n < pts.length * 0.4) return [a, b];
      // Best straight line through those points
      const m = best.agree;
      const cx = m.reduce((t, p) => t + p.x, 0) / m.length;
      const cy = m.reduce((t, p) => t + p.y, 0) / m.length;
      let sxx = 0;
      let syy = 0;
      let sxy = 0;
      m.forEach((p) => {
        sxx += (p.x - cx) ** 2;
        syy += (p.y - cy) ** 2;
        sxy += (p.x - cx) * (p.y - cy);
      });
      const turn = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      return [
        { x: cx, y: cy },
        { x: cx + Math.cos(turn) * 100, y: cy + Math.sin(turn) * 100 },
      ];
    });
    const out = lines.map((l, i) => {
      const before = lines[(i + 3) % 4];
      return crossing(before[0], before[1], l[0], l[1]);
    });
    return out.some((p) => !p) ? null : out.map(inside);
  };

  const options = [];
  masks.forEach((mask) =>
    patches(mask, w, h, size * 0.02)
      .slice(0, 3)
      .forEach((patch) => {
        const outline = hull(
          patch.map((i) => ({ x: i % w, y: Math.floor(i / w) })),
        );
        const four = outline.length > 3 && toFour(outline);
        if (!four) return;
        const q = inOrder(four.map(inside));
        [q, snap(q, 5), snap(q, 10)].forEach((one) => {
          const j = one && judge(one);
          if (j) options.push(j);
        });
      }),
  );
  if (!options.length) return null;
  options.sort((a, b) => b.score - a.score);
  // Stopped short? Slide that side outwards until it reaches a real edge
  options
    .filter((o) => o.cutShort)
    .slice(0, 4)
    .forEach(({ q }) =>
      q.forEach((a, i) => {
        const b = q[(i + 1) % 4];
        const d = q[(i + 3) % 4];
        const c = q[(i + 2) % 4];
        for (let by = 0.04; by <= 1; by += 0.04) {
          const next = [...q];
          next[i] = { x: a.x + (a.x - d.x) * by, y: a.y + (a.y - d.y) * by };
          next[(i + 1) % 4] = {
            x: b.x + (b.x - c.x) * by,
            y: b.y + (b.y - c.y) * by,
          };
          const one = snap(next.map(inside), 5);
          const j = one && judge(one);
          if (j) options.push(j);
        }
      }),
    );
  options.sort((a, b) => b.score - a.score);
  let best = options[0];
  // Once more, close in
  const fine = snap(best.q, 3);
  const again = fine && judge(fine);
  if (again && again.score >= best.score - 0.02) best = again;
  if (best.score < 0.5) return null; // too vague to be worth suggesting
  return {
    corners: inOrder(best.q).map((p) => ({
      // +0.5: the middle of the small picture's pixel
      x: Math.min(photo.width, Math.max(0, (p.x + 0.5) / scale)),
      y: Math.min(photo.height, Math.max(0, (p.y + 0.5) / scale)),
    })),
    sure:
      0.55 * best.mean + 0.45 * best.least >= 0.8 &&
      best.rims === 0 &&
      !best.cutShort,
  };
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

/**
 * Does the print run up and down the page? Smudged a little, letters join
 * into lines, and a line changes far more across it than along it.
 */
function isSideways(page) {
  const small = cleanUp(
    resize(page, Math.min(1, 700 / Math.max(page.width, page.height))),
  );
  const { width: w, height: h } = small;
  const px = context(small).getImageData(0, 0, w, h).data;
  const ink = new Float32Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = 255 - px[i * 4];
  // Away from the rim, where bits of table can show
  const mx = Math.round(w * 0.08);
  const my = Math.round(h * 0.08);
  let votes = 0;
  // Print can be small or large, so try a few amounts of smudge
  [2, 4, 6].forEach((r) => {
    const soft = blur(blur(ink, w, h, r), w, h, r);
    let across = 0;
    let down = 0;
    for (let y = my; y < h - my; y++)
      for (let x = mx; x < w - mx; x++) {
        const i = y * w + x;
        across += (soft[i + 1] - soft[i - 1]) ** 2;
        down += (soft[i + w] - soft[i - w]) ** 2;
      }
    if (across > down * 1.3) votes += 1;
  });
  return votes >= 2;
}

/**
 * Is the page upside down? Lines of print start level with each other and
 * end anywhere, so the more even margin should be the left one.
 */
function isUpsideDown(page) {
  const small = cleanUp(
    resize(page, Math.min(1, 700 / Math.max(page.width, page.height))),
  );
  const { width: w, height: h } = small;
  const px = context(small).getImageData(0, 0, w, h).data;
  const mx = Math.round(w * 0.04);
  const starts = [];
  const ends = [];
  for (let y = Math.round(h * 0.04); y < h * 0.96; y++) {
    const inked = [];
    for (let x = mx; x < w - mx; x++)
      if (px[(y * w + x) * 4] < 130) inked.push(x);
    if (inked.length < 4) continue;
    starts.push(inked[0]);
    ends.push(w - 1 - inked[inked.length - 1]);
  }
  if (starts.length < 30) return false;
  // How many lines begin at (nearly) the same place
  const level = (list) => {
    const edge = [...list].sort((a, b) => a - b)[Math.floor(list.length / 10)];
    return list.filter((v) => Math.abs(v - edge) < w * 0.03).length;
  };
  return level(ends) > level(starts) * 1.15;
}

/**
 * The same corners, starting from the one that puts the print the right way
 * round. A page lying sideways can be turned two ways: the one nearer to how
 * it lies in the photo, unless it's square on and the print says otherwise.
 */
export function upright(photo, corners) {
  const scale = Math.min(1, 900 / Math.max(photo.width, photo.height));
  const small = resize(photo, scale);
  const flat = (pts) =>
    straighten(
      small,
      pts.map((p) => ({ x: p.x * scale, y: p.y * scale })),
    );
  if (!isSideways(flat(corners))) return corners;
  const from = (k) => [...corners.slice(k), ...corners.slice(0, k)];
  const [one, two] = [from(1), from(3)];
  // How far up the photo the page points, 1 = straight up
  const rise = ([tl, tr, br, bl]) =>
    (bl.y + br.y - tl.y - tr.y) /
    (Math.hypot(tl.x + tr.x - bl.x - br.x, tl.y + tr.y - bl.y - br.y) || 1);
  if (rise(one) > 0.35) return one;
  if (rise(two) > 0.35) return two;
  return isUpsideDown(flat(one)) ? two : one;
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
