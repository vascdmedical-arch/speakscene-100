/**
 * Pure client-side ISO/IEC 18004 QR Code SVG Generator (Versions 2-L to 8-L, up to 192 UTF-8 bytes).
 * Runs 100% offline in the browser so sensitive URL fragments (like #k=API_KEY) never leave the device.
 */

// [totalDataCw, ecCwPerBlock, numBlocks, alignmentCenters, remainderBits]
const VERSION_L_SPECS = [
  null,
  null,
  [34, 10, 1, [6, 18], 7],
  [55, 15, 1, [6, 22], 7],
  [80, 20, 1, [6, 26], 7],
  [108, 26, 1, [6, 30], 7],
  [136, 18, 2, [6, 34], 7],
  [156, 20, 2, [6, 22, 38], 0],
  [194, 24, 2, [6, 24, 42], 0],
];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    EXP[i] = EXP[i - 255];
  }
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsGenPoly(nsym) {
  let g = [1];
  for (let i = 0; i < nsym; i++) {
    const ng = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      ng[j] ^= g[j];
      ng[j + 1] ^= gfMul(g[j], EXP[i]);
    }
    g = ng;
  }
  return g;
}

function rsEncode(msg, nsym) {
  const gen = rsGenPoly(nsym);
  const res = [...msg, ...new Array(nsym).fill(0)];
  for (let i = 0; i < msg.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(msg.length);
}

export function generateQrSvg(text, pixelSize = 220) {
  const bytes = new TextEncoder().encode(text);

  let ver = 2;
  while (ver <= 8) {
    const maxBytes = VERSION_L_SPECS[ver][0] - 2;
    if (bytes.length <= maxBytes) break;
    ver++;
  }
  if (ver > 8) {
    throw new Error('QRコードのデータが長すぎます。');
  }

  const [totalDataCw, ecPerBlk, numBlks, alignCoords] = VERSION_L_SPECS[ver];

  // 1. Encode Byte-mode bitstream
  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, totalDataCw * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataCw.push(v);
  }
  const pads = [0xec, 0x11];
  let pIdx = 0;
  while (dataCw.length < totalDataCw) {
    dataCw.push(pads[pIdx % 2]);
    pIdx++;
  }

  // 2. Split blocks, compute RS EC, and interleave
  const cwPerBlk = totalDataCw / numBlks;
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < numBlks; b++) {
    const blk = dataCw.slice(b * cwPerBlk, (b + 1) * cwPerBlk);
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlk));
  }

  const finalCw = [];
  for (let i = 0; i < cwPerBlk; i++) {
    for (let b = 0; b < numBlks; b++) finalCw.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < ecPerBlk; i++) {
    for (let b = 0; b < numBlks; b++) finalCw.push(ecBlocks[b][i]);
  }

  // 3. Build matrix
  const N = 17 + 4 * ver;
  const grid = Array.from({ length: N }, () => new Uint8Array(N));
  const isFunc = Array.from({ length: N }, () => new Uint8Array(N));

  const setFunc = (r, c, dark) => {
    grid[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r >= 0 && r < N && c >= 0 && c < N) {
          const dark =
            dr >= 0 &&
            dr <= 6 &&
            dc >= 0 &&
            dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, dark);
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  const lastAlign = alignCoords[alignCoords.length - 1];
  for (const ar of alignCoords) {
    for (const ac of alignCoords) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === lastAlign) || (ar === lastAlign && ac === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setFunc(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  for (let i = 8; i < N - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  setFunc(4 * ver + 9, 8, true);

  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) setFunc(8, N - 1 - i, false);
  for (let i = 0; i < 7; i++) setFunc(N - 1 - i, 8, false);

  if (ver >= 7) {
    let rem = ver << 12;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    const verBits = (ver << 12) | rem;
    for (let k = 0; k < 18; k++) {
      const dark = Boolean((verBits >> k) & 1);
      const r = Math.floor(k / 3);
      const c = N - 11 + (k % 3);
      setFunc(r, c, dark);
      setFunc(c, r, dark);
    }
  }

  // 4. Zig-zag data placement
  const streamBits = [];
  for (const cw of finalCw) {
    for (let i = 7; i >= 0; i--) streamBits.push((cw >> i) & 1);
  }

  let bPos = 0;
  let col = N - 1;
  let upward = true;
  while (col > 0) {
    if (col === 6) col--;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!isFunc[r][c]) {
          grid[r][c] = bPos < streamBits.length ? streamBits[bPos++] : 0;
        }
      }
    }
    upward = !upward;
    col -= 2;
  }

  // 5. Mask 0 ((r + c) % 2 === 0) + Format Info (EC Level L = 01, Mask = 000)
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        grid[r][c] ^= 1;
      }
    }
  }

  const fmtData = (0b01 << 3) | 0;
  let fmtRem = fmtData << 10;
  for (let i = 14; i >= 10; i--) {
    if ((fmtRem >> i) & 1) fmtRem ^= 0x537 << (i - 10);
  }
  const fmt = ((fmtData << 10) | fmtRem) ^ 0x5412;

  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coords2 = [
    [N - 1, 8], [N - 2, 8], [N - 3, 8], [N - 4, 8], [N - 5, 8], [N - 6, 8], [N - 7, 8],
    [8, N - 8], [8, N - 7], [8, N - 6], [8, N - 5], [8, N - 4], [8, N - 3], [8, N - 2], [8, N - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    grid[coords1[i][0]][coords1[i][1]] = bit;
    grid[coords2[i][0]][coords2[i][1]] = bit;
  }

  // 6. Render crisp SVG
  const q = 4;
  const size = N + q * 2;
  let rects = '';
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (grid[r][c]) {
        rects += `<rect x="${c + q}" y="${r + q}" width="1" height="1"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff"/><g fill="#000000">${rects}</g></svg>`;
}
