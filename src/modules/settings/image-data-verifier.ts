export type RasterImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

export type VerifiedRasterImage = {
  mime: RasterImageMime;
  width: number;
  height: number;
};

const maxBase64Length = 16 * 1024 * 1024;
const maxImageDimension = 100_000;

function base64Value(code: number): number {
  if (code >= 65 && code <= 90) {
    return code - 65;
  }
  if (code >= 97 && code <= 122) {
    return code - 71;
  }
  if (code >= 48 && code <= 57) {
    return code + 4;
  }
  if (code === 43) {
    return 62;
  }
  if (code === 47) {
    return 63;
  }
  return -1;
}

export function decodeCanonicalBase64(value: string): Uint8Array | null {
  if (
    value.length === 0 ||
    value.length > maxBase64Length ||
    value.length % 4 !== 0
  ) {
    return null;
  }

  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const payloadLength = value.length - padding;
  if (payloadLength === 0) {
    return null;
  }

  const output = new Uint8Array((value.length / 4) * 3 - padding);
  let outputOffset = 0;
  for (let offset = 0; offset < value.length; offset += 4) {
    const first = base64Value(value.charCodeAt(offset));
    const second = base64Value(value.charCodeAt(offset + 1));
    const isLast = offset + 4 === value.length;
    const thirdCode = value.charCodeAt(offset + 2);
    const fourthCode = value.charCodeAt(offset + 3);
    const third = thirdCode === 61 ? 0 : base64Value(thirdCode);
    const fourth = fourthCode === 61 ? 0 : base64Value(fourthCode);

    if (
      first < 0 ||
      second < 0 ||
      third < 0 ||
      fourth < 0 ||
      (!isLast && (thirdCode === 61 || fourthCode === 61)) ||
      (thirdCode === 61 && fourthCode !== 61) ||
      (isLast && padding === 0 && (thirdCode === 61 || fourthCode === 61)) ||
      (isLast && padding === 1 && fourthCode !== 61) ||
      (isLast && padding === 2 && (thirdCode !== 61 || fourthCode !== 61))
    ) {
      return null;
    }

    if (isLast && padding === 2 && (second & 0x0f) !== 0) {
      return null;
    }
    if (isLast && padding === 1 && (third & 0x03) !== 0) {
      return null;
    }

    output[outputOffset] = (first << 2) | (second >> 4);
    outputOffset += 1;
    if (outputOffset < output.length) {
      output[outputOffset] = ((second & 0x0f) << 4) | (third >> 2);
      outputOffset += 1;
    }
    if (outputOffset < output.length) {
      output[outputOffset] = ((third & 0x03) << 6) | fourth;
      outputOffset += 1;
    }
  }
  return output;
}

function validDimensions(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= maxImageDimension &&
    height <= maxImageDimension
  );
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return (
    bytes.length >= signature.length &&
    signature.every((byte, index) => bytes[index] === byte)
  );
}

function asciiEquals(bytes: Uint8Array, offset: number, value: string): boolean {
  if (offset + value.length > bytes.length) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (bytes[offset + index] !== value.charCodeAt(index)) {
      return false;
    }
  }
  return true;
}

function readUint24Le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] as number) |
    ((bytes[offset + 1] as number) << 8) |
    ((bytes[offset + 2] as number) << 16)
  );
}

const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < table.length; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let value = 0xffffffff;
  for (let offset = start; offset < end; offset += 1) {
    value =
      (value >>> 8) ^
      (crc32Table[(value ^ (bytes[offset] as number)) & 0xff] as number);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function isPngChunkType(bytes: Uint8Array, offset: number): boolean {
  for (let index = 0; index < 4; index += 1) {
    const code = bytes[offset + index] as number;
    if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122))) {
      return false;
    }
  }
  return true;
}

function validPngBitDepth(bitDepth: number, colorType: number): boolean {
  switch (colorType) {
    case 0:
      return [1, 2, 4, 8, 16].includes(bitDepth);
    case 2:
      return bitDepth === 8 || bitDepth === 16;
    case 3:
      return [1, 2, 4, 8].includes(bitDepth);
    case 4:
    case 6:
      return bitDepth === 8 || bitDepth === 16;
    default:
      return false;
  }
}

const maxPngInflatedBytes = 32 * 1024 * 1024;
const maxPngIdatChunks = 4_096;
const maxPngChunkWorkItems = maxPngIdatChunks + 2;

type PngScanlinePass = {
  rows: number;
  rowBytes: number;
};

function pngBitsPerPixel(bitDepth: number, colorType: number): number {
  const channels =
    colorType === 0 || colorType === 3
      ? 1
      : colorType === 2
        ? 3
        : colorType === 4
          ? 2
          : 4;
  return bitDepth * channels;
}

function pngScanlinePasses(
  width: number,
  height: number,
  bitsPerPixel: number,
  interlace: number,
): { passes: PngScanlinePass[]; byteLength: number } | null {
  const patterns =
    interlace === 0
      ? [[0, 0, 1, 1] as const]
      : [
          [0, 0, 8, 8] as const,
          [4, 0, 8, 8] as const,
          [0, 4, 4, 8] as const,
          [2, 0, 4, 4] as const,
          [0, 2, 2, 4] as const,
          [1, 0, 2, 2] as const,
          [0, 1, 1, 2] as const,
        ];
  const passes: PngScanlinePass[] = [];
  let byteLength = 0;
  for (const [startX, startY, stepX, stepY] of patterns) {
    const passWidth =
      width > startX ? Math.ceil((width - startX) / stepX) : 0;
    const rows = height > startY ? Math.ceil((height - startY) / stepY) : 0;
    if (passWidth === 0 || rows === 0) {
      continue;
    }
    const rowBytes = Math.ceil((passWidth * bitsPerPixel) / 8);
    const passBytes = rows * (1 + rowBytes);
    if (
      !Number.isSafeInteger(passBytes) ||
      passBytes > maxPngInflatedBytes - byteLength
    ) {
      return null;
    }
    passes.push({ rows, rowBytes });
    byteLength += passBytes;
  }
  return passes.length > 0 ? { passes, byteLength } : null;
}

class DeflateBitReader {
  private offset: number;
  private bitBuffer = 0;
  private bitCount = 0;

  constructor(
    private readonly bytes: Uint8Array,
    start: number,
    private readonly end: number,
  ) {
    this.offset = start;
  }

  readBits(count: number): number | null {
    while (this.bitCount < count) {
      if (this.offset >= this.end) {
        return null;
      }
      this.bitBuffer |= (this.bytes[this.offset] as number) << this.bitCount;
      this.bitCount += 8;
      this.offset += 1;
    }
    const value = this.bitBuffer & ((1 << count) - 1);
    this.bitBuffer >>>= count;
    this.bitCount -= count;
    return value;
  }

  alignToByte(): void {
    const padding = this.bitCount % 8;
    if (padding > 0) {
      this.bitBuffer >>>= padding;
      this.bitCount -= padding;
    }
  }

  finished(): boolean {
    return this.offset === this.end && this.bitBuffer === 0;
  }
}

type DeflateHuffmanTree = {
  tables: Array<Int16Array | null>;
  maxBits: number;
};

function reverseBits(value: number, length: number): number {
  let reversed = 0;
  for (let index = 0; index < length; index += 1) {
    reversed = (reversed << 1) | ((value >> index) & 1);
  }
  return reversed;
}

function buildDeflateHuffmanTree(
  lengths: ArrayLike<number>,
): DeflateHuffmanTree | null {
  const counts = new Uint16Array(16);
  let symbolCount = 0;
  let maxBits = 0;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index] as number;
    if (!Number.isInteger(length) || length < 0 || length > 15) {
      return null;
    }
    if (length > 0) {
      counts[length] += 1;
      symbolCount += 1;
      maxBits = Math.max(maxBits, length);
    }
  }
  if (symbolCount === 0) {
    return null;
  }

  let availableCodes = 1;
  for (let bits = 1; bits <= maxBits; bits += 1) {
    availableCodes = availableCodes * 2 - (counts[bits] as number);
    if (availableCodes < 0) {
      return null;
    }
  }

  const nextCodes = new Uint16Array(16);
  let code = 0;
  for (let bits = 1; bits <= maxBits; bits += 1) {
    code = (code + (counts[bits - 1] as number)) << 1;
    nextCodes[bits] = code;
  }

  const tables: Array<Int16Array | null> = Array.from(
    { length: maxBits + 1 },
    () => null,
  );
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const length = lengths[symbol] as number;
    if (length === 0) {
      continue;
    }
    const table = tables[length] ?? new Int16Array(1 << length).fill(-1);
    tables[length] = table;
    table[reverseBits(nextCodes[length] as number, length)] = symbol;
    nextCodes[length] += 1;
  }
  return { tables, maxBits };
}

function readDeflateHuffmanSymbol(
  reader: DeflateBitReader,
  tree: DeflateHuffmanTree,
): number | null {
  let code = 0;
  for (let length = 1; length <= tree.maxBits; length += 1) {
    const bit = reader.readBits(1);
    if (bit === null) {
      return null;
    }
    code |= bit << (length - 1);
    const symbol = tree.tables[length]?.[code] ?? -1;
    if (symbol >= 0) {
      return symbol;
    }
  }
  return null;
}

const fixedDeflateTrees = (() => {
  const literalLengths = new Uint8Array(288);
  literalLengths.fill(8, 0, 144);
  literalLengths.fill(9, 144, 256);
  literalLengths.fill(7, 256, 280);
  literalLengths.fill(8, 280);
  const distanceLengths = new Uint8Array(32).fill(5);
  return {
    literals: buildDeflateHuffmanTree(literalLengths),
    distances: buildDeflateHuffmanTree(distanceLengths),
  };
})();

function readDynamicDeflateTrees(
  reader: DeflateBitReader,
): { literals: DeflateHuffmanTree; distances: DeflateHuffmanTree } | null {
  const literalCountBits = reader.readBits(5);
  const distanceCountBits = reader.readBits(5);
  const codeLengthCountBits = reader.readBits(4);
  if (
    literalCountBits === null ||
    distanceCountBits === null ||
    codeLengthCountBits === null
  ) {
    return null;
  }
  const literalCount = literalCountBits + 257;
  const distanceCount = distanceCountBits + 1;
  const codeLengthCount = codeLengthCountBits + 4;
  const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const codeLengths = new Uint8Array(19);
  for (let index = 0; index < codeLengthCount; index += 1) {
    const length = reader.readBits(3);
    if (length === null) {
      return null;
    }
    codeLengths[order[index] as number] = length;
  }
  const codeLengthTree = buildDeflateHuffmanTree(codeLengths);
  if (codeLengthTree === null) {
    return null;
  }

  const total = literalCount + distanceCount;
  const lengths: number[] = [];
  while (lengths.length < total) {
    const symbol = readDeflateHuffmanSymbol(reader, codeLengthTree);
    if (symbol === null) {
      return null;
    }
    if (symbol <= 15) {
      lengths.push(symbol);
      continue;
    }
    const previous = lengths[lengths.length - 1];
    const extraBits = symbol === 16 ? 2 : symbol === 17 ? 3 : 7;
    const repeatBase = symbol === 16 ? 3 : symbol === 17 ? 3 : 11;
    const extra = reader.readBits(extraBits);
    if (extra === null || (symbol === 16 && previous === undefined)) {
      return null;
    }
    const repeat = repeatBase + extra;
    if (repeat > total - lengths.length) {
      return null;
    }
    lengths.push(...Array.from({ length: repeat }, () => symbol === 16 ? previous as number : 0));
  }

  const literalLengths = lengths.slice(0, literalCount);
  if ((literalLengths[256] ?? 0) === 0) {
    return null;
  }
  const literals = buildDeflateHuffmanTree(literalLengths);
  const distances = buildDeflateHuffmanTree(lengths.slice(literalCount));
  return literals && distances ? { literals, distances } : null;
}

const deflateLengthBases = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43,
  51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
];
const deflateLengthExtraBits = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4,
  4, 4, 5, 5, 5, 5, 0,
];
const deflateDistanceBases = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385,
  513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385,
  24577,
];
const deflateDistanceExtraBits = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9,
  10, 10, 11, 11, 12, 12, 13, 13,
];

function validatePngZlib(
  bytes: Uint8Array,
  scanlines: { passes: PngScanlinePass[]; byteLength: number },
): boolean {
  if (bytes.length < 6) {
    return false;
  }
  const cmf = bytes[0] as number;
  const flg = bytes[1] as number;
  if (
    (cmf & 0x0f) !== 8 ||
    (cmf >> 4) > 7 ||
    ((cmf << 8) | flg) % 31 !== 0 ||
    (flg & 0x20) !== 0
  ) {
    return false;
  }

  const reader = new DeflateBitReader(bytes, 2, bytes.length - 4);
  const history = new Uint8Array(32_768);
  let outputCount = 0;
  let passIndex = 0;
  let rowsRemaining = scanlines.passes[0]?.rows ?? 0;
  let rowBytesRemaining = 0;
  let expectingFilter = true;
  let adlerA = 1;
  let adlerB = 0;
  const advancePass = () => {
    while (rowsRemaining === 0 && passIndex + 1 < scanlines.passes.length) {
      passIndex += 1;
      rowsRemaining = (scanlines.passes[passIndex] as PngScanlinePass).rows;
    }
  };
  const emit = (byte: number): boolean => {
    if (outputCount >= scanlines.byteLength || rowsRemaining === 0) {
      return false;
    }
    if (expectingFilter) {
      if (byte > 4) {
        return false;
      }
      rowBytesRemaining = (
        scanlines.passes[passIndex] as PngScanlinePass
      ).rowBytes;
      expectingFilter = false;
    } else {
      rowBytesRemaining -= 1;
      if (rowBytesRemaining === 0) {
        rowsRemaining -= 1;
        expectingFilter = true;
        advancePass();
      }
    }
    history[outputCount & 0x7fff] = byte;
    outputCount += 1;
    adlerA = (adlerA + byte) % 65_521;
    adlerB = (adlerB + adlerA) % 65_521;
    return true;
  };

  let finalBlock = false;
  let operations = 0;
  while (!finalBlock) {
    const final = reader.readBits(1);
    const blockType = reader.readBits(2);
    if (final === null || blockType === null || blockType === 3) {
      return false;
    }
    finalBlock = final === 1;
    if (blockType === 0) {
      reader.alignToByte();
      const length = reader.readBits(16);
      const inverseLength = reader.readBits(16);
      if (
        length === null ||
        inverseLength === null ||
        (length ^ 0xffff) !== inverseLength
      ) {
        return false;
      }
      for (let index = 0; index < length; index += 1) {
        const byte = reader.readBits(8);
        if (byte === null || !emit(byte)) {
          return false;
        }
      }
      continue;
    }

    const trees =
      blockType === 1
        ? fixedDeflateTrees.literals && fixedDeflateTrees.distances
          ? {
              literals: fixedDeflateTrees.literals,
              distances: fixedDeflateTrees.distances,
            }
          : null
        : readDynamicDeflateTrees(reader);
    if (trees === null) {
      return false;
    }
    while (true) {
      operations += 1;
      if (operations > maxPngInflatedBytes) {
        return false;
      }
      const symbol = readDeflateHuffmanSymbol(reader, trees.literals);
      if (symbol === null) {
        return false;
      }
      if (symbol < 256) {
        if (!emit(symbol)) {
          return false;
        }
        continue;
      }
      if (symbol === 256) {
        break;
      }
      const lengthIndex = symbol - 257;
      if (lengthIndex < 0 || lengthIndex >= deflateLengthBases.length) {
        return false;
      }
      const lengthExtra = reader.readBits(
        deflateLengthExtraBits[lengthIndex] as number,
      );
      if (lengthExtra === null) {
        return false;
      }
      const distanceSymbol = readDeflateHuffmanSymbol(reader, trees.distances);
      if (
        distanceSymbol === null ||
        distanceSymbol >= deflateDistanceBases.length
      ) {
        return false;
      }
      const distanceExtra = reader.readBits(
        deflateDistanceExtraBits[distanceSymbol] as number,
      );
      if (distanceExtra === null) {
        return false;
      }
      const length = (deflateLengthBases[lengthIndex] as number) + lengthExtra;
      const distance =
        (deflateDistanceBases[distanceSymbol] as number) + distanceExtra;
      if (distance > Math.min(outputCount, history.length)) {
        return false;
      }
      for (let index = 0; index < length; index += 1) {
        const byte = history[(outputCount - distance) & 0x7fff] as number;
        if (!emit(byte)) {
          return false;
        }
      }
    }
  }

  const expectedAdler =
    ((bytes[bytes.length - 4] as number) << 24) |
    ((bytes[bytes.length - 3] as number) << 16) |
    ((bytes[bytes.length - 2] as number) << 8) |
    (bytes[bytes.length - 1] as number);
  return (
    reader.finished() &&
    outputCount === scanlines.byteLength &&
    rowsRemaining === 0 &&
    expectingFilter &&
    (((adlerB << 16) | adlerA) >>> 0) === (expectedAdler >>> 0)
  );
}

function verifyPng(bytes: Uint8Array): VerifiedRasterImage | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!startsWith(bytes, signature)) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = signature.length;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let sawHeader = false;
  let sawPalette = false;
  let sawImageData = false;
  let endedImageData = false;
  let imageDataLength = 0;
  let imageDataChunks = 0;
  let chunkWorkItems = 0;
  const imageDataRanges: number[] = [];

  while (offset + 12 <= bytes.length) {
    chunkWorkItems += 1;
    if (chunkWorkItems > maxPngChunkWorkItems) {
      return null;
    }
    const length = view.getUint32(offset);
    if (length > bytes.length - offset - 12) {
      return null;
    }
    const typeOffset = offset + 4;
    const dataOffset = offset + 8;
    const dataEnd = dataOffset + length;
    const chunkEnd = dataEnd + 4;
    if (!isPngChunkType(bytes, typeOffset)) {
      return null;
    }
    const imageDataChunk = asciiEquals(bytes, typeOffset, "IDAT");
    if (imageDataChunk) {
      imageDataChunks += 1;
      if (imageDataChunks > maxPngIdatChunks) {
        return null;
      }
    }

    const critical = ((bytes[typeOffset] as number) & 0x20) === 0;
    if (
      critical &&
      !asciiEquals(bytes, typeOffset, "IHDR") &&
      !asciiEquals(bytes, typeOffset, "PLTE") &&
      !asciiEquals(bytes, typeOffset, "IDAT") &&
      !asciiEquals(bytes, typeOffset, "IEND")
    ) {
      return null;
    }
    if (
      critical &&
      crc32(bytes, typeOffset, dataEnd) !== view.getUint32(dataEnd)
    ) {
      return null;
    }

    if (!sawHeader) {
      if (!asciiEquals(bytes, typeOffset, "IHDR") || length !== 13) {
        return null;
      }
      width = view.getUint32(dataOffset);
      height = view.getUint32(dataOffset + 4);
      bitDepth = bytes[dataOffset + 8] as number;
      colorType = bytes[dataOffset + 9] as number;
      interlace = bytes[dataOffset + 12] as number;
      if (
        !validDimensions(width, height) ||
        !validPngBitDepth(bitDepth, colorType) ||
        bytes[dataOffset + 10] !== 0 ||
        bytes[dataOffset + 11] !== 0 ||
        interlace !== 0 &&
          interlace !== 1
      ) {
        return null;
      }
      sawHeader = true;
    } else if (asciiEquals(bytes, typeOffset, "IHDR")) {
      return null;
    } else if (asciiEquals(bytes, typeOffset, "PLTE")) {
      if (
        sawPalette ||
        sawImageData ||
        colorType === 0 ||
        colorType === 4 ||
        length === 0 ||
        length % 3 !== 0 ||
        length > 768 ||
        (colorType === 3 && length / 3 > 2 ** bitDepth)
      ) {
        return null;
      }
      sawPalette = true;
    } else if (imageDataChunk) {
      if (endedImageData || length === 0) {
        return null;
      }
      sawImageData = true;
      imageDataLength += length;
      imageDataRanges.push(dataOffset, dataEnd);
    } else {
      if (sawImageData) {
        endedImageData = true;
      }
      if (asciiEquals(bytes, typeOffset, "IEND")) {
        if (
          length !== 0 ||
          !sawImageData ||
          (colorType === 3 && !sawPalette) ||
          chunkEnd !== bytes.length ||
          imageDataLength < 6
        ) {
          return null;
        }
        const scanlines = pngScanlinePasses(
          width,
          height,
          pngBitsPerPixel(bitDepth, colorType),
          interlace,
        );
        if (scanlines === null) {
          return null;
        }
        const imageData = new Uint8Array(imageDataLength);
        let imageDataOffset = 0;
        for (let index = 0; index < imageDataRanges.length; index += 2) {
          const data = bytes.subarray(
            imageDataRanges[index] as number,
            imageDataRanges[index + 1] as number,
          );
          imageData.set(data, imageDataOffset);
          imageDataOffset += data.length;
        }
        if (!validatePngZlib(imageData, scanlines)) {
          return null;
        }
        return { mime: "image/png", width, height };
      }
    }
    offset = chunkEnd;
  }
  return null;
}

function isJpegStartOfFrame(marker: number): boolean {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function parseJpegQuantizationTables(
  bytes: Uint8Array,
  start: number,
  end: number,
  tables: Uint8Array,
): boolean {
  let offset = start;
  while (offset < end) {
    const specification = bytes[offset] as number;
    offset += 1;
    const precision = specification >> 4;
    const tableId = specification & 0x0f;
    if (precision > 1 || tableId > 3) {
      return false;
    }
    const byteLength = 64 * (precision + 1);
    if (byteLength > end - offset) {
      return false;
    }
    tables[tableId] = 1;
    offset += byteLength;
  }
  return offset === end;
}

function parseJpegHuffmanTables(
  bytes: Uint8Array,
  start: number,
  end: number,
  dcTables: Uint8Array,
  acTables: Uint8Array,
): boolean {
  let offset = start;
  while (offset < end) {
    const specification = bytes[offset] as number;
    offset += 1;
    const tableClass = specification >> 4;
    const tableId = specification & 0x0f;
    if (tableClass > 1 || tableId > 3 || offset + 16 > end) {
      return false;
    }
    let symbolCount = 0;
    let availableCodes = 1;
    for (let index = 0; index < 16; index += 1) {
      const count = bytes[offset + index] as number;
      symbolCount += count;
      availableCodes = availableCodes * 2 - count;
      if (availableCodes < 0) {
        return false;
      }
    }
    offset += 16;
    if (symbolCount === 0 || symbolCount > end - offset) {
      return false;
    }
    if (tableClass === 0) {
      dcTables[tableId] = 1;
    } else {
      acTables[tableId] = 1;
    }
    offset += symbolCount;
  }
  return offset === end;
}

function verifyJpeg(bytes: Uint8Array): VerifiedRasterImage | null {
  if (!startsWith(bytes, [0xff, 0xd8])) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let width = 0;
  let height = 0;
  let frameMarker = 0;
  let frameComponents: Map<number, number> | null = null;
  const quantizationTables = new Uint8Array(4);
  const dcHuffmanTables = new Uint8Array(4);
  const acHuffmanTables = new Uint8Array(4);
  let sawScan = false;
  let sawEntropy = false;
  let pendingMarker: number | null = null;

  while (offset < bytes.length) {
    let marker: number;
    if (pendingMarker !== null) {
      marker = pendingMarker;
      pendingMarker = null;
    } else {
      if (bytes[offset] !== 0xff) {
        return null;
      }
      while (bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) {
        return null;
      }
      marker = bytes[offset] as number;
      offset += 1;
    }

    if (marker === 0xd9) {
      return frameComponents && sawScan && sawEntropy && offset === bytes.length
        ? { mime: "image/jpeg", width, height }
        : null;
    }
    if (
      marker === 0x00 ||
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      offset + 2 > bytes.length
    ) {
      return null;
    }

    const segmentLength = view.getUint16(offset);
    if (segmentLength < 2 || segmentLength > bytes.length - offset) {
      return null;
    }
    const dataOffset = offset + 2;
    const dataLength = segmentLength - 2;
    const dataEnd = dataOffset + dataLength;

    if (
      marker === 0xdb &&
      !parseJpegQuantizationTables(
        bytes,
        dataOffset,
        dataEnd,
        quantizationTables,
      )
    ) {
      return null;
    }
    if (
      marker === 0xc4 &&
      !parseJpegHuffmanTables(
        bytes,
        dataOffset,
        dataEnd,
        dcHuffmanTables,
        acHuffmanTables,
      )
    ) {
      return null;
    }

    if (isJpegStartOfFrame(marker)) {
      if (frameComponents !== null || dataLength < 6) {
        return null;
      }
      const precision = bytes[dataOffset] as number;
      height = view.getUint16(dataOffset + 1);
      width = view.getUint16(dataOffset + 3);
      const componentCount = bytes[dataOffset + 5] as number;
      if (
        (precision !== 8 && precision !== 12) ||
        !validDimensions(width, height) ||
        componentCount < 1 ||
        componentCount > 4 ||
        segmentLength !== 8 + 3 * componentCount
      ) {
        return null;
      }
      const components = new Map<number, number>();
      for (let index = 0; index < componentCount; index += 1) {
        const componentOffset = dataOffset + 6 + 3 * index;
        const id = bytes[componentOffset] as number;
        const sampling = bytes[componentOffset + 1] as number;
        const horizontal = sampling >> 4;
        const vertical = sampling & 0x0f;
        const table = bytes[componentOffset + 2] as number;
        if (
          components.has(id) ||
          horizontal < 1 ||
          horizontal > 4 ||
          vertical < 1 ||
          vertical > 4 ||
          table > 3
        ) {
          return null;
        }
        components.set(id, table);
      }
      frameMarker = marker;
      frameComponents = components;
    }

    if (marker === 0xda) {
      if (frameComponents === null || dataLength < 4) {
        return null;
      }
      const componentCount = bytes[dataOffset] as number;
      if (
        componentCount < 1 ||
        componentCount > frameComponents.size ||
        segmentLength !== 6 + 2 * componentCount
      ) {
        return null;
      }
      const scanComponents = new Set<number>();
      for (let index = 0; index < componentCount; index += 1) {
        const componentOffset = dataOffset + 1 + 2 * index;
        const id = bytes[componentOffset] as number;
        const tables = bytes[componentOffset + 1] as number;
        const dcTable = tables >> 4;
        const acTable = tables & 0x0f;
        const quantizationTable = frameComponents.get(id);
        if (
          !frameComponents.has(id) ||
          scanComponents.has(id) ||
          dcTable > 3 ||
          acTable > 3 ||
          quantizationTable === undefined ||
          quantizationTables[quantizationTable] !== 1 ||
          dcHuffmanTables[dcTable] !== 1 ||
          acHuffmanTables[acTable] !== 1
        ) {
          return null;
        }
        scanComponents.add(id);
      }
      const spectralOffset = dataOffset + 1 + 2 * componentCount;
      const spectralStart = bytes[spectralOffset] as number;
      const spectralEnd = bytes[spectralOffset + 1] as number;
      const approximation = bytes[spectralOffset + 2] as number;
      if (
        spectralStart > spectralEnd ||
        spectralEnd > 63 ||
        (approximation >> 4) > 13 ||
        (approximation & 0x0f) > 13 ||
        (frameMarker === 0xc0 &&
          (spectralStart !== 0 || spectralEnd !== 63 || approximation !== 0))
      ) {
        return null;
      }
    }

    offset += segmentLength;
    if (marker !== 0xda) {
      continue;
    }

    sawScan = true;
    let scanEntropy = false;
    while (offset < bytes.length) {
      const byte = bytes[offset] as number;
      offset += 1;
      if (byte !== 0xff) {
        scanEntropy = true;
        continue;
      }
      while (bytes[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= bytes.length) {
        return null;
      }
      const scanMarker = bytes[offset] as number;
      offset += 1;
      if (scanMarker === 0x00) {
        scanEntropy = true;
        continue;
      }
      if (scanMarker >= 0xd0 && scanMarker <= 0xd7) {
        continue;
      }
      if (!scanEntropy) {
        return null;
      }
      sawEntropy = true;
      if (scanMarker === 0xd9) {
        return frameComponents && offset === bytes.length
          ? { mime: "image/jpeg", width, height }
          : null;
      }
      pendingMarker = scanMarker;
      break;
    }
  }
  return null;
}

function verifyWebpLossy(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes.length <= 10 || !startsWith(bytes.subarray(3), [0x9d, 0x01, 0x2a])) {
    return null;
  }
  const frameTag = readUint24Le(bytes, 0);
  const partitionLength = frameTag >>> 5;
  const width =
    ((bytes[6] as number) | ((bytes[7] as number) << 8)) & 0x3fff;
  const height =
    ((bytes[8] as number) | ((bytes[9] as number) << 8)) & 0x3fff;
  if (
    (frameTag & 1) !== 0 ||
    ((frameTag >> 1) & 0x07) > 3 ||
    ((frameTag >> 4) & 1) !== 1 ||
    partitionLength === 0 ||
    partitionLength >= bytes.length - 10 ||
    !validDimensions(width, height)
  ) {
    return null;
  }
  return { width, height };
}

function verifyWebpLossless(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  // Full VP8L entropy decoding is intentionally out of scope; reject tiny,
  // non-credible payloads rather than treating a frame header as an image.
  if (bytes.length < 10 || bytes[0] !== 0x2f || ((bytes[4] as number) >> 5) !== 0) {
    return null;
  }
  const width =
    1 + (bytes[1] as number) + (((bytes[2] as number) & 0x3f) << 8);
  const height =
    1 +
    (((bytes[2] as number) & 0xc0) >> 6) +
    ((bytes[3] as number) << 2) +
    (((bytes[4] as number) & 0x0f) << 10);
  return validDimensions(width, height) ? { width, height } : null;
}

function verifyWebp(bytes: Uint8Array): VerifiedRasterImage | null {
  if (
    bytes.length < 20 ||
    !asciiEquals(bytes, 0, "RIFF") ||
    !asciiEquals(bytes, 8, "WEBP")
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) {
    return null;
  }

  let offset = 12;
  let dimensions: { width: number; height: number } | null = null;
  let extendedDimensions: { width: number; height: number } | null = null;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset + 4, true);
    if (length > bytes.length - offset - 8) {
      return null;
    }
    const dataOffset = offset + 8;
    const dataEnd = dataOffset + length;
    const chunkEnd = dataEnd + (length & 1);
    if (chunkEnd > bytes.length) {
      return null;
    }

    if (asciiEquals(bytes, offset, "VP8X")) {
      if (
        extendedDimensions !== null ||
        dimensions !== null ||
        length !== 10 ||
        ((bytes[dataOffset] as number) & 0xc1) !== 0 ||
        bytes[dataOffset + 1] !== 0 ||
        bytes[dataOffset + 2] !== 0 ||
        bytes[dataOffset + 3] !== 0
      ) {
        return null;
      }
      const width = 1 + readUint24Le(bytes, dataOffset + 4);
      const height = 1 + readUint24Le(bytes, dataOffset + 7);
      if (!validDimensions(width, height)) {
        return null;
      }
      extendedDimensions = { width, height };
    } else if (asciiEquals(bytes, offset, "VP8 ")) {
      if (dimensions !== null) {
        return null;
      }
      dimensions = verifyWebpLossy(bytes.subarray(dataOffset, dataEnd));
      if (dimensions === null) {
        return null;
      }
    } else if (asciiEquals(bytes, offset, "VP8L")) {
      if (dimensions !== null) {
        return null;
      }
      dimensions = verifyWebpLossless(bytes.subarray(dataOffset, dataEnd));
      if (dimensions === null) {
        return null;
      }
    }
    offset = chunkEnd;
  }

  if (
    offset !== bytes.length ||
    dimensions === null ||
    (extendedDimensions !== null &&
      (extendedDimensions.width !== dimensions.width ||
        extendedDimensions.height !== dimensions.height))
  ) {
    return null;
  }
  return { mime: "image/webp", ...dimensions };
}

const maxGifWorkItems = 8_192;
const maxGifLzwCodes = 1_000_000;

type GifWorkBudget = {
  remaining: number;
};

function consumeGifWork(budget: GifWorkBudget): boolean {
  if (budget.remaining <= 0) {
    return false;
  }
  budget.remaining -= 1;
  return true;
}

function skipGifSubBlocks(
  bytes: Uint8Array,
  start: number,
  budget: GifWorkBudget,
): number | null {
  let offset = start;
  while (offset < bytes.length) {
    if (!consumeGifWork(budget)) {
      return null;
    }
    const length = bytes[offset] as number;
    offset += 1;
    if (length === 0) {
      return offset;
    }
    if (length > bytes.length - offset) {
      return null;
    }
    offset += length;
  }
  return null;
}

type GifSubBlockCursor = {
  bytes: Uint8Array;
  offset: number;
  blockRemaining: number;
  ended: boolean;
  invalid: boolean;
  budget: GifWorkBudget;
};

function readGifSubBlockByte(cursor: GifSubBlockCursor): number | null {
  while (cursor.blockRemaining === 0) {
    if (cursor.ended || cursor.offset >= cursor.bytes.length) {
      return null;
    }
    if (!consumeGifWork(cursor.budget)) {
      cursor.invalid = true;
      return null;
    }
    const length = cursor.bytes[cursor.offset] as number;
    cursor.offset += 1;
    if (length === 0) {
      cursor.ended = true;
      return null;
    }
    if (length > cursor.bytes.length - cursor.offset) {
      cursor.invalid = true;
      return null;
    }
    cursor.blockRemaining = length;
  }

  const byte = cursor.bytes[cursor.offset] as number;
  cursor.offset += 1;
  cursor.blockRemaining -= 1;
  return byte;
}

function finishGifSubBlocks(cursor: GifSubBlockCursor): number | null {
  if (cursor.invalid) {
    return null;
  }
  cursor.offset += cursor.blockRemaining;
  cursor.blockRemaining = 0;
  if (cursor.ended) {
    return cursor.offset;
  }
  return skipGifSubBlocks(cursor.bytes, cursor.offset, cursor.budget);
}

function verifyGifLzw(
  bytes: Uint8Array,
  start: number,
  minimumCodeSize: number,
  requiredPixels: number,
  budget: GifWorkBudget,
): number | null {
  const cursor: GifSubBlockCursor = {
    bytes,
    offset: start,
    blockRemaining: 0,
    ended: false,
    invalid: false,
    budget,
  };
  let bitBuffer = 0;
  let bitCount = 0;
  const readCode = (size: number): number | null => {
    while (bitCount < size) {
      const byte = readGifSubBlockByte(cursor);
      if (byte === null) {
        return null;
      }
      bitBuffer |= byte << bitCount;
      bitCount += 8;
    }
    const code = bitBuffer & ((1 << size) - 1);
    bitBuffer >>>= size;
    bitCount -= size;
    return code;
  };

  const clearCode = 1 << minimumCodeSize;
  const endCode = clearCode + 1;
  const outputLengths = new Uint32Array(4_096);
  outputLengths.fill(1, 0, clearCode);
  let codeSize = minimumCodeSize + 1;
  let nextCode = endCode + 1;
  let previousCode: number | null = null;
  let decodedPixels = 0;
  let sawData = false;
  let expectFirstDataCode = false;

  for (let work = 0; work < maxGifLzwCodes; work += 1) {
    const code = readCode(codeSize);
    if (code === null) {
      return null;
    }
    if (!sawData && previousCode === null && !expectFirstDataCode) {
      if (code !== clearCode) {
        return null;
      }
      expectFirstDataCode = true;
      continue;
    }
    if (code === clearCode) {
      outputLengths.fill(0, clearCode);
      codeSize = minimumCodeSize + 1;
      nextCode = endCode + 1;
      previousCode = null;
      expectFirstDataCode = true;
      continue;
    }
    if (code === endCode) {
      return sawData &&
        previousCode !== null &&
        decodedPixels === requiredPixels
        ? finishGifSubBlocks(cursor)
        : null;
    }
    if (expectFirstDataCode) {
      if (code >= clearCode || decodedPixels >= requiredPixels) {
        return null;
      }
      decodedPixels += 1;
      sawData = true;
      previousCode = code;
      expectFirstDataCode = false;
      continue;
    }
    if (previousCode === null || code > nextCode || nextCode >= 4_096) {
      return null;
    }

    const previousLength = outputLengths[previousCode] as number;
    const outputLength =
      code === nextCode
        ? previousLength + 1
        : (outputLengths[code] as number);
    if (
      previousLength === 0 ||
      outputLength === 0 ||
      outputLength > requiredPixels - decodedPixels
    ) {
      return null;
    }
    decodedPixels += outputLength;
    outputLengths[nextCode] = previousLength + 1;
    nextCode += 1;
    if (nextCode === 1 << codeSize && codeSize < 12) {
      codeSize += 1;
    }
    sawData = true;
    previousCode = code;
  }
  return null;
}

function verifyGif(bytes: Uint8Array): VerifiedRasterImage | null {
  if (
    bytes.length < 14 ||
    (!asciiEquals(bytes, 0, "GIF87a") && !asciiEquals(bytes, 0, "GIF89a"))
  ) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  if (!validDimensions(width, height)) {
    return null;
  }

  const packed = bytes[10] as number;
  const hasGlobalColorTable = (packed & 0x80) !== 0;
  const globalColorTableSize = 2 ** ((packed & 0x07) + 1);
  let offset = 13;
  if (hasGlobalColorTable) {
    if ((bytes[11] as number) >= globalColorTableSize) {
      return null;
    }
    offset += 3 * globalColorTableSize;
  }
  if (offset > bytes.length) {
    return null;
  }

  const budget: GifWorkBudget = { remaining: maxGifWorkItems };
  let sawImage = false;
  while (offset < bytes.length) {
    if (!consumeGifWork(budget)) {
      return null;
    }
    const blockType = bytes[offset] as number;
    offset += 1;
    if (blockType === 0x3b) {
      return sawImage && offset === bytes.length
        ? { mime: "image/gif", width, height }
        : null;
    }
    if (blockType === 0x21) {
      if (offset >= bytes.length) {
        return null;
      }
      offset += 1;
      const nextOffset = skipGifSubBlocks(bytes, offset, budget);
      if (nextOffset === null) {
        return null;
      }
      offset = nextOffset;
      continue;
    }
    if (blockType !== 0x2c || offset + 9 > bytes.length) {
      return null;
    }

    const left = view.getUint16(offset, true);
    const top = view.getUint16(offset + 2, true);
    const imageWidth = view.getUint16(offset + 4, true);
    const imageHeight = view.getUint16(offset + 6, true);
    const imagePacked = bytes[offset + 8] as number;
    if (
      !validDimensions(imageWidth, imageHeight) ||
      left + imageWidth > width ||
      top + imageHeight > height ||
      (imagePacked & 0x18) !== 0
    ) {
      return null;
    }
    offset += 9;
    const hasLocalColorTable = (imagePacked & 0x80) !== 0;
    if (!hasGlobalColorTable && !hasLocalColorTable) {
      return null;
    }
    if (hasLocalColorTable) {
      offset += 3 * 2 ** ((imagePacked & 0x07) + 1);
    }
    if (offset >= bytes.length) {
      return null;
    }

    const minimumCodeSize = bytes[offset] as number;
    offset += 1;
    if (minimumCodeSize < 2 || minimumCodeSize > 8) {
      return null;
    }
    const nextOffset = verifyGifLzw(
      bytes,
      offset,
      minimumCodeSize,
      imageWidth * imageHeight,
      budget,
    );
    if (nextOffset === null) {
      return null;
    }
    offset = nextOffset;
    sawImage = true;
  }
  return null;
}
export function verifyRasterImage(
  bytes: Uint8Array,
): VerifiedRasterImage | null {
  return (
    verifyPng(bytes) ??
    verifyJpeg(bytes) ??
    verifyWebp(bytes) ??
    verifyGif(bytes)
  );
}
