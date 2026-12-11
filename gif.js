// Minimal animated GIF encoder (GIF89a, 256-color global palette, LZW).
// No dependencies. Usage: encodeGif(width, height, frames[], delayMs) -> Uint8Array
// where each frame is an ImageData-like { data: Uint8ClampedArray } of size width*height*4.
(function (global) {
  'use strict';

  // Build a palette of up to 256 colours shared by all frames.
  // Exact if the animation uses <= 256 colours, otherwise the most used
  // 15-bit colour buckets are kept and every pixel maps to its nearest entry.
  function buildPalette(frames, transparent) {
    const LIMIT = transparent ? 255 : 256; // one slot is kept for 'see-through'
    const exact = new Map();
    let overflow = false;
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < d.length; i += 4) {
        if (transparent && d[i + 3] < 128) continue;
        const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        if (!exact.has(c)) {
          if (exact.size >= LIMIT) { overflow = true; break; }
          exact.set(c, exact.size);
        }
      }
      if (overflow) break;
    }

    if (!overflow) {
      const palette = [...exact.keys()];
      return {
        palette,
        index(r, g, b) { return exact.get((r << 16) | (g << 8) | b); }
      };
    }

    // Popularity on 5-bit-per-channel buckets.
    const counts = new Uint32Array(32768);
    const sums = new Float64Array(32768 * 3);
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < d.length; i += 4) {
        if (transparent && d[i + 3] < 128) continue;
        const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
        counts[k]++;
        sums[k * 3] += d[i];
        sums[k * 3 + 1] += d[i + 1];
        sums[k * 3 + 2] += d[i + 2];
      }
    }
    const used = [];
    for (let k = 0; k < 32768; k++) if (counts[k]) used.push(k);
    used.sort((a, b) => counts[b] - counts[a]);
    const top = used.slice(0, LIMIT);
    const pr = [], pg = [], pb = [];
    const palette = top.map(k => {
      const n = counts[k];
      const r = Math.round(sums[k * 3] / n), g = Math.round(sums[k * 3 + 1] / n), b = Math.round(sums[k * 3 + 2] / n);
      pr.push(r); pg.push(g); pb.push(b);
      return (r << 16) | (g << 8) | b;
    });
    const cache = new Int16Array(32768).fill(-1);
    return {
      palette,
      index(r, g, b) {
        const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        let v = cache[k];
        if (v >= 0) return v;
        let best = 0, bestD = Infinity;
        for (let i = 0; i < pr.length; i++) {
          const dr = pr[i] - r, dg = pg[i] - g, db = pb[i] - b;
          const dist = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (dist < bestD) { bestD = dist; best = i; }
        }
        cache[k] = best;
        return best;
      }
    };
  }

  function lzwEncode(indices, minCodeSize, out) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    let dict = new Map();
    const bytes = [];
    let cur = 0, curBits = 0;

    function write(code) {
      cur |= code << curBits;
      curBits += codeSize;
      while (curBits >= 8) {
        bytes.push(cur & 255);
        cur >>>= 8;
        curBits -= 8;
      }
    }

    write(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = prefix * 256 + k;
      const found = dict.get(key);
      if (found !== undefined) { prefix = found; continue; }
      write(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        write(clearCode);
        dict = new Map();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
    write(prefix);
    write(eoiCode);
    if (curBits > 0) bytes.push(cur & 255);

    out.push(minCodeSize);
    for (let i = 0; i < bytes.length; i += 255) {
      const n = Math.min(255, bytes.length - i);
      out.push(n);
      for (let j = 0; j < n; j++) out.push(bytes[i + j]);
    }
    out.push(0);
  }

  // delayMs: one number for every frame, or an array with one per frame.
  // opts.transparent: pixels less than half opaque become see-through (palette entry 0).
  function encodeGif(width, height, frames, delayMs, loop = true, opts = {}) {
    const tr = !!opts.transparent;
    const built = buildPalette(frames, tr);
    const palette = tr ? [0, ...built.palette] : built.palette.slice();
    const index = built.index;
    while (palette.length < 256) palette.push(0);

    const out = [];
    const u16 = v => { out.push(v & 255, (v >> 8) & 255); };
    const str = s => { for (const ch of s) out.push(ch.charCodeAt(0)); };

    str('GIF89a');
    u16(width); u16(height);
    out.push(0xF7, 0, 0); // global table, 8-bit colour, 256 entries
    for (const c of palette) out.push((c >> 16) & 255, (c >> 8) & 255, c & 255);

    if (loop) {
      out.push(0x21, 0xFF, 0x0B);
      str('NETSCAPE2.0');
      out.push(0x03, 0x01, 0, 0, 0x00);
    }

    const indices = new Uint8Array(width * height);
    frames.forEach((f, fi) => {
      const d = f.data;
      if (tr) {
        for (let p = 0, i = 0; p < indices.length; p++, i += 4) {
          indices[p] = d[i + 3] < 128 ? 0 : index(d[i], d[i + 1], d[i + 2]) + 1;
        }
      } else {
        for (let p = 0, i = 0; p < indices.length; p++, i += 4) {
          indices[p] = index(d[i], d[i + 1], d[i + 2]);
        }
      }
      const ms = Array.isArray(delayMs) ? delayMs[fi] : delayMs;
      // Graphic control: "do not dispose", or with transparency "clear to background" so the
      // last frame doesn't show through the see-through parts, and entry 0 as see-through.
      out.push(0x21, 0xF9, 0x04, tr ? 0x09 : 0x04);
      u16(Math.max(2, Math.round(ms / 10)));
      out.push(0, 0);
      out.push(0x2C);
      u16(0); u16(0); u16(width); u16(height);
      out.push(0);
      lzwEncode(indices, 8, out);
    });
    out.push(0x3B);
    return new Uint8Array(out);
  }

  global.encodeGif = encodeGif;
})(window);
