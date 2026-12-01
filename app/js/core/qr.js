// QR Code generator (ISO/IEC 18004, Model 2) — written for this project, no third-party code.
// Byte mode (UTF-8), versions 1–40, ECC levels L/M/Q/H, automatic mask selection.
// encodeQr and qrToSvg are DOM-free (they run in Node as well); only drawQrToCanvas touches a canvas.
// Everything is integer / bitwise arithmetic.

const MIN_VERSION = 1;
const MAX_VERSION = 40;

// Index into the tables below, and the 2-bit value written into the format information.
const ECC_ORDER = ['L', 'M', 'Q', 'H'];
const ECC_FORMAT_BITS = [1, 0, 3, 2];

// Error correction codewords per block, [ecc level][version] (index 0 unused).
const ECC_CODEWORDS_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

// Number of error correction blocks, [ecc level][version] (index 0 unused).
const NUM_ECC_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

// Mask penalty weights (N1..N4 in the standard).
const PENALTY_N1 = 3;
const PENALTY_N2 = 3;
const PENALTY_N3 = 40;
const PENALTY_N4 = 10;

/* ---------- capacity tables ---------- */

// Number of modules available for data + ECC (everything that is not a function pattern).
function numRawDataModules(ver) {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = ((ver / 7) | 0) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function numDataCodewords(ver, eccIdx) {
  return (numRawDataModules(ver) >>> 3) - ECC_CODEWORDS_PER_BLOCK[eccIdx][ver] * NUM_ECC_BLOCKS[eccIdx][ver];
}

// Centre coordinates of the alignment patterns (same list for rows and columns).
function alignmentPositions(ver) {
  if (ver === 1) return [];
  const numAlign = ((ver / 7) | 0) + 2;
  const size = ver * 4 + 17;
  const divisor = numAlign * 2 - 2;
  const step = ver === 32 ? 26 : (((ver * 4 + 4 + divisor - 1) / divisor) | 0) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

/* ---------- UTF-8 ---------- */

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const d = str.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd; // lone surrogate -> replacement character
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >>> 6), 0x80 | (c & 63));
    } else if (c < 0x10000) {
      out.push(0xe0 | (c >>> 12), 0x80 | ((c >>> 6) & 63), 0x80 | (c & 63));
    } else {
      out.push(0xf0 | (c >>> 18), 0x80 | ((c >>> 12) & 63), 0x80 | ((c >>> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

/* ---------- Reed–Solomon over GF(2^8), primitive polynomial x^8+x^4+x^3+x^2+1 (0x11D) ---------- */

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

// Generator polynomial (x - 2^0)(x - 2^1)...(x - 2^(degree-1)); leading coefficient omitted, highest power first.
function rsDivisor(degree) {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 2);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const degree = divisor.length;
  const result = new Uint8Array(degree);
  for (let k = 0; k < data.length; k++) {
    const factor = data[k] ^ result[0];
    result.copyWithin(0, 1);
    result[degree - 1] = 0;
    for (let i = 0; i < degree; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
}

// Splits the data codewords into blocks, appends ECC to each and interleaves them.
function addEccAndInterleave(data, ver, eccIdx) {
  const numBlocks = NUM_ECC_BLOCKS[eccIdx][ver];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[eccIdx][ver];
  const rawCodewords = numRawDataModules(ver) >>> 3;
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = (rawCodewords / numBlocks) | 0;
  const shortDataLen = shortBlockLen - blockEccLen;

  const divisor = rsDivisor(blockEccLen);
  const dataBlocks = [];
  const eccBlocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const len = shortDataLen + (i < numShortBlocks ? 0 : 1);
    const dat = data.subarray(k, k + len);
    k += len;
    dataBlocks.push(dat);
    eccBlocks.push(rsRemainder(dat, divisor));
  }

  const result = new Uint8Array(rawCodewords);
  let n = 0;
  for (let i = 0; i <= shortDataLen; i++) {
    for (let j = 0; j < numBlocks; j++) {
      if (i < dataBlocks[j].length) result[n++] = dataBlocks[j][i];
    }
  }
  for (let i = 0; i < blockEccLen; i++) {
    for (let j = 0; j < numBlocks; j++) result[n++] = eccBlocks[j][i];
  }
  return result;
}

/* ---------- matrix construction ---------- */

function buildMatrix(ver, eccIdx, codewords) {
  const size = ver * 4 + 17;
  const modules = new Uint8Array(size * size); // 1 = dark
  const isFunction = new Uint8Array(size * size); // 1 = function pattern (never masked)

  const setFunction = (x, y, dark) => {
    modules[y * size + x] = dark ? 1 : 0;
    isFunction[y * size + x] = 1;
  };

  const drawFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy)); // Chebyshev distance
        const xx = cx + dx;
        const yy = cy + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFunction(xx, yy, dist !== 2 && dist !== 4);
      }
    }
  };

  const drawAlignment = (cx, cy) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  };

  // 15-bit format information: ECC level + mask, BCH(15,5), XOR 0x5412. Written twice.
  const drawFormatBits = (mask) => {
    const data = (ECC_FORMAT_BITS[eccIdx] << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) !== 0;

    for (let i = 0; i <= 5; i++) setFunction(8, i, bit(i));
    setFunction(8, 7, bit(6));
    setFunction(8, 8, bit(7));
    setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(i));

    for (let i = 0; i < 8; i++) setFunction(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFunction(8, size - 15 + i, bit(i));
    setFunction(8, size - 8, true); // dark module
  };

  // 18-bit version information (versions 7+): BCH(18,6). Written twice.
  const drawVersionBits = () => {
    if (ver < 7) return;
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = (i / 3) | 0;
      setFunction(a, b, dark);
      setFunction(b, a, dark);
    }
  };

  // Function patterns.
  for (let i = 0; i < size; i++) {
    setFunction(6, i, i % 2 === 0);
    setFunction(i, 6, i % 2 === 0);
  }
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);
  const align = alignmentPositions(ver);
  const na = align.length;
  for (let i = 0; i < na; i++) {
    for (let j = 0; j < na; j++) {
      // The three corners occupied by finder patterns get no alignment pattern.
      if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
      drawAlignment(align[i], align[j]);
    }
  }
  drawFormatBits(0); // placeholder so that the cells are reserved; overwritten per mask
  drawVersionBits();

  // Codewords in the zigzag order, starting at the bottom-right corner.
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing column
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (isFunction[y * size + x] === 0 && bitIdx < totalBits) {
          modules[y * size + x] = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        // Remainder bits (0–7 of them) stay light, as left by the initialisation.
      }
    }
  }

  // XOR with a mask pattern; calling it twice with the same mask undoes it.
  const applyMask = (mask) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (isFunction[y * size + x] !== 0) continue;
        let invert;
        switch (mask) {
          case 0: invert = (x + y) % 2 === 0; break;
          case 1: invert = y % 2 === 0; break;
          case 2: invert = x % 3 === 0; break;
          case 3: invert = (x + y) % 3 === 0; break;
          case 4: invert = (((x / 3) | 0) + ((y / 2) | 0)) % 2 === 0; break;
          case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        if (invert) modules[y * size + x] ^= 1;
      }
    }
  };

  // Try all 8 masks and keep the one with the lowest penalty score.
  let bestMask = 0;
  let bestPenalty = -1;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask);
    drawFormatBits(mask);
    const penalty = penaltyScore(modules, size);
    if (bestPenalty < 0 || penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
    applyMask(mask); // undo
  }
  applyMask(bestMask);
  drawFormatBits(bestMask);

  return { modules, size, mask: bestMask };
}

/* ---------- mask penalty ---------- */

// history[0] is the most recent finished run, history[6] the oldest; runs alternate light/dark.
function historyPush(history, runLength, size) {
  if (history[0] === 0) runLength += size; // the very first light run also counts the quiet zone
  for (let i = 6; i > 0; i--) history[i] = history[i - 1];
  history[0] = runLength;
}

// Counts 1:1:3:1:1 (finder-like) patterns that have 4 light modules on one side and at least 1 on the other.
// Must be called right after a light run was pushed... i.e. when history[1] is a dark run.
function historyCountFinder(history) {
  const n = history[1];
  const core = n > 0 && history[2] === n && history[3] === n * 3 && history[4] === n && history[5] === n;
  if (!core) return 0;
  return (history[0] >= n * 4 && history[6] >= n ? 1 : 0) + (history[6] >= n * 4 && history[0] >= n ? 1 : 0);
}

function historyFinish(history, runDark, runLength, size) {
  if (runDark) {
    historyPush(history, runLength, size);
    runLength = 0;
  }
  historyPush(history, runLength + size, size); // trailing light run includes the quiet zone
  return historyCountFinder(history);
}

function penaltyScore(modules, size) {
  let result = 0;
  const history = [0, 0, 0, 0, 0, 0, 0];

  // Rule 1 (runs of 5+ in a line) and rule 3 (finder-like patterns), rows then columns.
  for (let pass = 0; pass < 2; pass++) {
    for (let a = 0; a < size; a++) {
      let runDark = 0;
      let runLen = 0;
      history.fill(0);
      for (let b = 0; b < size; b++) {
        const m = pass === 0 ? modules[a * size + b] : modules[b * size + a];
        if (m === runDark) {
          runLen++;
          if (runLen === 5) result += PENALTY_N1;
          else if (runLen > 5) result++;
        } else {
          historyPush(history, runLen, size);
          if (runDark === 0) result += historyCountFinder(history) * PENALTY_N3;
          runDark = m;
          runLen = 1;
        }
      }
      result += historyFinish(history, runDark !== 0, runLen, size) * PENALTY_N3;
    }
  }

  // Rule 2: 2x2 blocks of one colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y * size + x];
      if (c === modules[y * size + x + 1] && c === modules[(y + 1) * size + x] && c === modules[(y + 1) * size + x + 1]) {
        result += PENALTY_N2;
      }
    }
  }

  // Rule 4: dark/light balance, in 5 % steps away from 50 %.
  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const total = size * size;
  const diff = Math.abs(dark * 20 - total * 10);
  const k = (((diff + total - 1) / total) | 0) - 1;
  if (k > 0) result += k * PENALTY_N4;

  return result;
}

/* ---------- public API ---------- */

/**
 * Encodes text as a QR code in byte mode (UTF-8), using the smallest version that fits.
 * @param {string} text
 * @param {{ ecc?: 'L'|'M'|'Q'|'H', boostEcc?: boolean }} [options]
 *   ecc: minimum error correction level. boostEcc: raise the level as long as the data still fits in the chosen version.
 * @returns {{ version: number, size: number, ecc: string, mask: number, isDark(x: number, y: number): boolean }}
 *   size = modules per side (without quiet zone); isDark is false outside the matrix.
 */
export function encodeQr(text, { ecc = 'L', boostEcc = true } = {}) {
  let eccIdx = ECC_ORDER.indexOf(String(ecc).toUpperCase());
  if (eccIdx < 0) throw new Error(`QR: geçersiz hata düzeltme seviyesi "${ecc}" (L, M, Q ya da H olmalı)`);
  const bytes = utf8Bytes(String(text));

  // Bits needed: 4 (mode) + 8 or 16 (length) + 8 per byte.
  const usedBits = (ver) => 4 + (ver < 10 ? 8 : 16) + bytes.length * 8;

  let version = 0;
  for (let ver = MIN_VERSION; ver <= MAX_VERSION; ver++) {
    if (usedBits(ver) <= numDataCodewords(ver, eccIdx) * 8) {
      version = ver;
      break;
    }
  }
  if (version === 0) {
    const max = numDataCodewords(MAX_VERSION, eccIdx) - 3;
    throw new Error(`QR: metin çok uzun (${bytes.length} bayt; ${ECC_ORDER[eccIdx]} seviyesinde en çok ${max} bayt sığar)`);
  }

  if (boostEcc) {
    while (eccIdx < 3 && usedBits(version) <= numDataCodewords(version, eccIdx + 1) * 8) eccIdx++;
  }

  // Data codewords: mode indicator, character count, payload, terminator, bit padding, pad bytes.
  const capacity = numDataCodewords(version, eccIdx);
  const data = new Uint8Array(capacity);
  let bitLen = 0;
  const appendBits = (value, count) => {
    for (let i = count - 1; i >= 0; i--, bitLen++) {
      data[bitLen >>> 3] |= ((value >>> i) & 1) << (7 - (bitLen & 7));
    }
  };
  appendBits(0x4, 4);
  appendBits(bytes.length, version < 10 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) appendBits(bytes[i], 8);
  appendBits(0, Math.min(4, capacity * 8 - bitLen)); // terminator
  appendBits(0, (8 - (bitLen & 7)) & 7); // align to a byte boundary
  for (let pad = 0xec; bitLen < capacity * 8; pad ^= 0xec ^ 0x11) appendBits(pad, 8);

  const codewords = addEccAndInterleave(data, version, eccIdx);
  const { modules, size, mask } = buildMatrix(version, eccIdx, codewords);

  return {
    version,
    size,
    ecc: ECC_ORDER[eccIdx],
    mask,
    isDark(x, y) {
      return x >= 0 && x < size && y >= 0 && y < size && modules[y * size + x] === 1;
    },
  };
}

function checkMargin(margin) {
  const m = margin | 0;
  return m > 0 ? m : 0;
}

/**
 * Renders a QR code as a standalone SVG string: white background rect + one black path.
 * No width/height attributes — it scales through the viewBox; size it with CSS.
 */
export function qrToSvg(qr, { margin = 4 } = {}) {
  const m = checkMargin(margin);
  const size = qr.size;
  const dim = size + m * 2;
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(x, y)) continue;
      let run = 1;
      while (x + run < size && qr.isDark(x + run, y)) run++;
      d += `M${x + m} ${y + m}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR kod">` +
    `<rect width="${dim}" height="${dim}" fill="#fff"/>` +
    `<path d="${d}" fill="#000"/>` +
    `</svg>`
  );
}

/**
 * Draws a QR code onto a canvas. The canvas bitmap is resized to (size + 2*margin) * scale pixels per side;
 * its CSS size is left alone.
 */
export function drawQrToCanvas(canvas, qr, { scale = 8, margin = 4 } = {}) {
  const m = checkMargin(margin);
  const s = (scale | 0) > 0 ? scale | 0 : 1;
  const size = qr.size;
  const dim = (size + m * 2) * s;
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dim, dim);
  ctx.fillStyle = '#000000';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(x, y)) continue;
      let run = 1;
      while (x + run < size && qr.isDark(x + run, y)) run++;
      ctx.fillRect((x + m) * s, (y + m) * s, run * s, s);
      x += run;
    }
  }
}
