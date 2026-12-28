"use strict";

/**
 * Минимальный QR-код (Model 2, byte mode, коррекция L, версии 1–10)
 * без внешних зависимостей — для ссылки сопряжения с телефоном в терминале.
 *
 * Алгоритм: ISO/IEC 18004 (структура модулей/маски — как в проекте Nayuki QR
 * Code Generator, лицензия MIT).
 */

const ECC_L_FORMAT_BITS = 1; // индикатор уровня L в 5-битном поле format info
const MAX_VERSION = 10;

/** Число data-КБ в блоках и EC-КБ на блок для уровня L. */
const RS_BLOCKS = {
  1: { ec: 7, blocks: [19] },
  2: { ec: 10, blocks: [34] },
  3: { ec: 15, blocks: [55] },
  4: { ec: 20, blocks: [80] },
  5: { ec: 26, blocks: [108] },
  6: { ec: 18, blocks: [68, 68] },
  7: { ec: 20, blocks: [78, 78] },
  8: { ec: 24, blocks: [97, 97] },
  9: { ec: 30, blocks: [116, 116] },
  10: { ec: 18, blocks: [68, 68, 69, 69] },
};

/** Центры выравнивающих узоров (координаты по обеим осям). */
const ALIGNMENT = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

/** Арифметика GF(2^8), примитивный многочлен 0x11D. */
const GF_EXP = new Array(512).fill(0);
const GF_LOG = new Array(256).fill(0);
{
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Порождающий многочлен степени degree (без старшего члена). */
function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    for (let i = 0; i < divisor.length; i++) {
      result[i] ^= gfMul(divisor[i], factor);
    }
  }
  return result;
}

function capacityBits(version) {
  const spec = RS_BLOCKS[version];
  if (!spec) return 0;
  return spec.blocks.reduce((sum, size) => sum + size, 0) * 8;
}

function chooseVersion(byteLength) {
  for (let version = 1; version <= MAX_VERSION; version++) {
    const header = 4 + (version < 10 ? 8 : 16);
    if (header + byteLength * 8 <= capacityBits(version)) return version;
  }
  throw new Error("Текст слишком длинный для QR-кода (нужен меньший URL).");
}

function encodeDataCodewords(bytes, version) {
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const capacity = capacityBits(version);
  const terminator = Math.min(4, capacity - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }
  for (let pad = 0; codewords.length < capacity / 8; pad++) {
    codewords.push(pad % 2 === 0 ? 0xec : 0x11);
  }
  return codewords;
}

function interleaveCodewords(dataCodewords, version) {
  const spec = RS_BLOCKS[version];
  const divisor = rsDivisor(spec.ec);
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const size of spec.blocks) {
    const block = dataCodewords.slice(offset, offset + size);
    offset += size;
    dataBlocks.push(block);
    ecBlocks.push(rsRemainder(block, divisor));
  }
  const result = [];
  const maxData = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < maxData; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ec; i++) {
    for (const block of ecBlocks) result.push(block[i]);
  }
  return result;
}

function createMatrix(version) {
  const size = 17 + 4 * version;
  return {
    version,
    size,
    modules: Array.from({ length: size }, () => new Array(size).fill(false)),
    isFunction: Array.from({ length: size }, () => new Array(size).fill(false)),
  };
}

function setFunction(matrix, x, y, dark) {
  if (x < 0 || y < 0 || x >= matrix.size || y >= matrix.size) return;
  matrix.modules[y][x] = Boolean(dark);
  matrix.isFunction[y][x] = true;
}

function drawFinder(matrix, left, top) {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const x = left + dx;
      const y = top + dy;
      if (x < 0 || y < 0 || x >= matrix.size || y >= matrix.size) continue;
      const inner = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      const dark =
        inner &&
        (dx === 0 ||
          dx === 6 ||
          dy === 0 ||
          dy === 6 ||
          (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
      setFunction(matrix, x, y, dark);
    }
  }
}

function drawFunctionPatterns(matrix) {
  const size = matrix.size;
  drawFinder(matrix, 0, 0);
  drawFinder(matrix, size - 7, 0);
  drawFinder(matrix, 0, size - 7);

  for (let i = 8; i < size - 8; i++) {
    setFunction(matrix, i, 6, i % 2 === 0);
    setFunction(matrix, 6, i, i % 2 === 0);
  }

  const centers = ALIGNMENT[matrix.version] ?? [];
  for (const cy of centers) {
    for (const cx of centers) {
      if (
        (cx <= 7 && cy <= 7) ||
        (cx >= size - 8 && cy <= 7) ||
        (cx <= 7 && cy >= size - 8)
      ) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
          setFunction(matrix, cx + dx, cy + dy, dark);
        }
      }
    }
  }

  // Версия для >=7: две копии 18-битной информации (BCH(18,6)).
  if (matrix.version >= 7) {
    let rem = matrix.version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (matrix.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(matrix, a, b, bit);
      setFunction(matrix, b, a, bit);
    }
  }
}

function drawFormatBits(matrix, mask) {
  const data = (ECC_L_FORMAT_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const size = matrix.size;
  const get = (i) => ((bits >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i++) setFunction(matrix, 8, i, get(i));
  setFunction(matrix, 8, 7, get(6));
  setFunction(matrix, 8, 8, get(7));
  setFunction(matrix, 7, 8, get(8));
  for (let i = 9; i < 15; i++) setFunction(matrix, 14 - i, 8, get(i));
  for (let i = 0; i < 8; i++) setFunction(matrix, size - 1 - i, 8, get(i));
  for (let i = 8; i < 15; i++) setFunction(matrix, 8, size - 15 + i, get(i));
  setFunction(matrix, 8, size - 8, true);
}

function placeData(matrix, codewords) {
  const size = matrix.size;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!matrix.isFunction[y][x] && bitIndex < totalBits) {
          const byte = codewords[bitIndex >>> 3];
          matrix.modules[y][x] = ((byte >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex++;
        }
      }
    }
  }
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    case 7:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(matrix, mask) {
  for (let y = 0; y < matrix.size; y++) {
    for (let x = 0; x < matrix.size; x++) {
      if (matrix.isFunction[y][x]) continue;
      if (maskBit(mask, x, y)) matrix.modules[y][x] = !matrix.modules[y][x];
    }
  }
}

function penaltyScore(modules) {
  const size = modules.length;
  let score = 0;

  // Правило 1: серии одинаковых модулей длиннее 4 подряд (строки и столбцы).
  const scanRun = (get) => {
    let runColor = get(0);
    let runLen = 1;
    for (let i = 1; i < size; i++) {
      const color = get(i);
      if (color === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = color;
        runLen = 1;
      }
    }
  };
  for (let y = 0; y < size; y++) scanRun((x) => modules[y][x]);
  for (let x = 0; x < size; x++) scanRun((y) => modules[y][x]);

  // Правило 2: блоки 2×2 одного цвета.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const color = modules[y][x];
      if (
        color === modules[y][x + 1] &&
        color === modules[y + 1][x] &&
        color === modules[y + 1][x + 1]
      ) {
        score += 3;
      }
    }
  }

  // Правило 3: узор 1:1:3:1:1 с четырьмя светлыми модулями рядом.
  const patternA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const patternB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const matches = (get, start, pattern) => {
    for (let i = 0; i < 11; i++) {
      if ((get(start + i) ? 1 : 0) !== pattern[i]) return false;
    }
    return true;
  };
  for (let y = 0; y < size; y++) {
    const get = (x) => modules[y][x];
    for (let x = 0; x + 11 <= size; x++) {
      if (matches(get, x, patternA) || matches(get, x, patternB)) score += 40;
    }
  }
  for (let x = 0; x < size; x++) {
    const get = (y) => modules[y][x];
    for (let y = 0; y + 11 <= size; y++) {
      if (matches(get, y, patternA) || matches(get, y, patternB)) score += 40;
    }
  }

  // Правило 4: доля тёмных модулей в пределах 50 ± 5 %.
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++;
    }
  }
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

function cloneMatrix(matrix) {
  return {
    version: matrix.version,
    size: matrix.size,
    modules: matrix.modules.map((row) => row.slice()),
    isFunction: matrix.isFunction.map((row) => row.slice()),
  };
}

/** Кодирует строку (UTF-8) в QR-код; возвращает { version, size, modules }. */
function encode(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text ?? "")));
  const version = chooseVersion(bytes.length);
  const codewords = interleaveCodewords(encodeDataCodewords(bytes, version), version);
  const base = createMatrix(version);
  drawFunctionPatterns(base);
  drawFormatBits(base, 0); // резервируем области format info до раскладки данных
  placeData(base, codewords);

  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = cloneMatrix(base);
    applyMask(candidate, mask);
    drawFormatBits(candidate, mask);
    const score = penaltyScore(candidate.modules);
    if (!best || score < best.score) {
      best = { matrix: candidate, score };
    }
  }
  return {
    version,
    size: best.matrix.size,
    modules: best.matrix.modules.map((row) => row.map((value) => value === true)),
  };
}

/**
 * Рисует QR для терминала: полублоки «▀» с явными чёрным/белым цветом,
 * чтобы код читался и на тёмной, и на светлой теме (ANSI 30/37/40/47).
 */
function renderTerminal(qr, options = {}) {
  const quiet = options.quiet ?? 4;
  const size = qr.size;
  const padded = size + quiet * 2;
  const isDark = (row, col) => {
    const y = row - quiet;
    const x = col - quiet;
    if (y < 0 || y >= size || x < 0 || x >= size) return false;
    return qr.modules[y][x];
  };
  // чётная высота: добавляем светлую строку, если паддинг нечётный
  const totalRows = padded % 2 === 0 ? padded : padded + 1;
  const lines = [];
  for (let row = 0; row < totalRows; row += 2) {
    let line = "";
    for (let col = 0; col < padded; col++) {
      const top = isDark(row, col);
      const bottom = isDark(row + 1, col);
      line += `\x1b[${top ? 30 : 37};${bottom ? 40 : 47}m\u2580`;
    }
    lines.push(`${line}\x1b[0m`);
  }
  return lines.join("\n");
}

module.exports = {
  encode,
  renderTerminal,
  MAX_VERSION,
};
