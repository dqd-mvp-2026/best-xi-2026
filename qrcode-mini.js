/**
 * 轻量零依赖 ISO/IEC 18004 标准二维码矩阵编码器 (Byte Mode · EC Level L · Version 1~10)
 * 专供分享海报 Canvas 离线实时绘制 100% 微信/系统相机可扫码识别的真实活动二维码。
 */
(function (global) {
  'use strict';

  // Version 1..10 (EC Level L): [totalCodewords, ecCodewordsPerBlock, numBlocksGroup1, dataCwGroup1, numBlocksGroup2, dataCwGroup2]
  const VERSION_TABLE_L = [
    null,
    [26, 7, 1, 19, 0, 0],
    [44, 10, 1, 34, 0, 0],
    [70, 15, 1, 55, 0, 0],
    [100, 20, 1, 80, 0, 0],
    [134, 26, 1, 108, 0, 0],
    [172, 18, 2, 68, 0, 0],
    [196, 20, 2, 78, 0, 0],
    [242, 24, 2, 97, 0, 0],
    [292, 30, 2, 116, 0, 0],
    [346, 18, 2, 68, 2, 69]
  ];

  const ALIGNMENT_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  // GF(256) with primitive polynomial 0x11D
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
      const next = new Uint8Array(poly.length + 1);
      const root = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) {
        rem[j] = rem[j + 1];
      }
      rem[ecLen - 1] = 0;
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return rem;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    const encoded = unescape(encodeURIComponent(str));
    for (let i = 0; i < encoded.length; i++) out.push(encoded.charCodeAt(i));
    return out;
  }

  function pickVersion(byteLen) {
    for (let ver = 1; ver <= 10; ver++) {
      const info = VERSION_TABLE_L[ver];
      const totalDataCw = info[2] * info[3] + info[4] * info[5];
      const lenBits = ver <= 9 ? 8 : 16;
      const capBytes = Math.floor((totalDataCw * 8 - 4 - lenBits) / 8);
      if (byteLen <= capBytes) return ver;
    }
    return 10;
  }

  function buildCodewords(bytes, ver) {
    const info = VERSION_TABLE_L[ver];
    const ecLen = info[1];
    const g1Blocks = info[2];
    const g1DataCw = info[3];
    const g2Blocks = info[4];
    const g2DataCw = info[5];
    const totalDataCw = g1Blocks * g1DataCw + g2Blocks * g2DataCw;
    const lenBits = ver <= 9 ? 8 : 16;
    const maxBytes = Math.floor((totalDataCw * 8 - 4 - lenBits) / 8);
    const payload = bytes.length > maxBytes ? bytes.slice(0, maxBytes) : bytes;

    const bits = [];
    const pushBits = (val, count) => {
      for (let i = count - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(payload.length, lenBits);
    for (let i = 0; i < payload.length; i++) pushBits(payload[i], 8);

    const maxDataBits = totalDataCw * 8;
    const term = Math.min(4, maxDataBits - bits.length);
    pushBits(0, term);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = new Uint8Array(totalDataCw);
    for (let i = 0; i < bits.length / 8; i++) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k];
      dataCw[i] = b;
    }
    let padIdx = 0;
    for (let i = bits.length / 8; i < totalDataCw; i++) {
      dataCw[i] = padIdx % 2 === 0 ? 0xec : 0x11;
      padIdx++;
    }

    const blocksData = [];
    const blocksEc = [];
    let offset = 0;
    for (let b = 0; b < g1Blocks + g2Blocks; b++) {
      const dLen = b < g1Blocks ? g1DataCw : g2DataCw;
      const slice = dataCw.slice(offset, offset + dLen);
      offset += dLen;
      blocksData.push(slice);
      blocksEc.push(rsComputeRemainder(slice, ecLen));
    }

    const interleaved = [];
    const maxBlockLen = Math.max(g1DataCw, g2DataCw);
    for (let i = 0; i < maxBlockLen; i++) {
      for (let b = 0; b < blocksData.length; b++) {
        if (i < blocksData[b].length) interleaved.push(blocksData[b][i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (let b = 0; b < blocksEc.length; b++) {
        interleaved.push(blocksEc[b][i]);
      }
    }
    return interleaved;
  }

  function createBaseMatrix(ver) {
    const size = ver * 4 + 17;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

    function setFunc(r, c, dark) {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      modules[r][c] = Boolean(dark);
      isFunc[r][c] = true;
    }

    function drawFinder(topR, leftC) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const dark = dist !== 2 && dist !== 4;
          setFunc(topR + dr, leftC + dc, dark);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    const coords = ALIGNMENT_POS[ver];
    for (let i = 0; i < coords.length; i++) {
      for (let j = 0; j < coords.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === coords.length - 1) || (i === coords.length - 1 && j === 0)) {
          continue;
        }
        const cr = coords[i];
        const cc = coords[j];
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setFunc(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    // Reserve format bits + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setFunc(8, i, false);
        setFunc(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunc(8, size - 1 - i, false);
    }
    for (let i = 0; i < 7; i++) {
      setFunc(size - 1 - i, 8, false);
    }
    setFunc(size - 8, 8, true); // Dark module

    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      const vBits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((vBits >>> i) & 1) !== 0;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunc(b, a, bit);
        setFunc(a, b, bit);
      }
    }

    return { size, modules, isFunc };
  }

  function writeFormatBits(modules, size, mask) {
    // EC Level L format indicator = 01
    const data = (0b01 << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bitAt = (idx) => ((bits >>> idx) & 1) !== 0;

    for (let i = 0; i <= 5; i++) modules[i][8] = bitAt(i);
    modules[7][8] = bitAt(6);
    modules[8][8] = bitAt(7);
    modules[8][7] = bitAt(8);
    for (let i = 9; i < 15; i++) modules[8][14 - i] = bitAt(i);

    for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = bitAt(i);
    for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = bitAt(i);
    modules[size - 8][8] = true;
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  }

  function calcPenalty(modules, size) {
    let score = 0;
    for (let r = 0; r < size; r++) {
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === modules[r][c - 1]) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === modules[r - 1][c]) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runLen = 1;
        }
      }
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    return score;
  }

  function encode(text) {
    const bytes = utf8Bytes(String(text || 'https://www.dongqiudi.com'));
    const ver = pickVersion(bytes.length);
    const codewords = buildCodewords(bytes, ver);
    const base = createBaseMatrix(ver);
    const size = base.size;

    // Zigzag placement
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          const upward = ((right + 1) & 2) === 0;
          const r = upward ? size - 1 - vert : vert;
          if (!base.isFunc[r][c] && bitIdx < totalBits) {
            const dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
            base.modules[r][c] = dark;
            bitIdx++;
          }
        }
      }
    }

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMatrix = null;

    for (let m = 0; m < 8; m++) {
      const copy = base.modules.map((row) => row.slice());
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!base.isFunc[r][c] && maskBit(m, r, c)) {
            copy[r][c] = !copy[r][c];
          }
        }
      }
      writeFormatBits(copy, size, m);
      const pen = calcPenalty(copy, size);
      if (pen < bestScore) {
        bestScore = pen;
        bestMask = m;
        bestMatrix = copy;
      }
    }

    return { size, modules: bestMatrix, version: ver, mask: bestMask };
  }

  global.MVP_QR = { encode };
})(typeof window !== 'undefined' ? window : globalThis);
