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
  let sawHeader = false;
  let sawPalette = false;
  let sawImageData = false;
  let endedImageData = false;
  let imageDataLength = 0;
  const zlibPrefix: number[] = [];

  while (offset + 12 <= bytes.length) {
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
      if (
        !validDimensions(width, height) ||
        !validPngBitDepth(bitDepth, colorType) ||
        bytes[dataOffset + 10] !== 0 ||
        bytes[dataOffset + 11] !== 0 ||
        ((bytes[dataOffset + 12] as number) !== 0 &&
          (bytes[dataOffset + 12] as number) !== 1)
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
    } else if (asciiEquals(bytes, typeOffset, "IDAT")) {
      if (endedImageData || length === 0) {
        return null;
      }
      sawImageData = true;
      imageDataLength += length;
      for (
        let dataIndex = dataOffset;
        dataIndex < dataEnd && zlibPrefix.length < 3;
        dataIndex += 1
      ) {
        zlibPrefix.push(bytes[dataIndex] as number);
      }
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
          imageDataLength < 7 ||
          zlibPrefix.length < 3
        ) {
          return null;
        }
        const cmf = zlibPrefix[0] as number;
        const flg = zlibPrefix[1] as number;
        const firstDeflateByte = zlibPrefix[2] as number;
        if (
          (cmf & 0x0f) !== 8 ||
          (cmf >> 4) > 7 ||
          ((cmf << 8) | flg) % 31 !== 0 ||
          (flg & 0x20) !== 0 ||
          ((firstDeflateByte >> 1) & 0x03) === 0x03
        ) {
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

function verifyJpeg(bytes: Uint8Array): VerifiedRasterImage | null {
  if (!startsWith(bytes, [0xff, 0xd8])) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let width = 0;
  let height = 0;
  let frameMarker = 0;
  let frameComponents: Set<number> | null = null;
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
      const components = new Set<number>();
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
        components.add(id);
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
        if (
          !frameComponents.has(id) ||
          scanComponents.has(id) ||
          (tables >> 4) > 3 ||
          (tables & 0x0f) > 3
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
    partitionLength > bytes.length - 10 ||
    !validDimensions(width, height)
  ) {
    return null;
  }
  return { width, height };
}

function verifyWebpLossless(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes.length <= 5 || bytes[0] !== 0x2f || ((bytes[4] as number) >> 5) !== 0) {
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

type GifSubBlocks = {
  nextOffset: number;
  ranges: Array<{ start: number; end: number }>;
  byteLength: number;
};

function readGifSubBlocks(bytes: Uint8Array, start: number): GifSubBlocks | null {
  const ranges: GifSubBlocks["ranges"] = [];
  let byteLength = 0;
  let offset = start;
  while (offset < bytes.length) {
    const length = bytes[offset] as number;
    offset += 1;
    if (length === 0) {
      return { nextOffset: offset, ranges, byteLength };
    }
    if (length > bytes.length - offset) {
      return null;
    }
    ranges.push({ start: offset, end: offset + length });
    byteLength += length;
    offset += length;
  }
  return null;
}

function verifyGifLzw(
  bytes: Uint8Array,
  ranges: GifSubBlocks["ranges"],
  byteLength: number,
  minimumCodeSize: number,
): boolean {
  if (byteLength === 0) {
    return false;
  }

  let rangeIndex = 0;
  let byteOffset = ranges[0]?.start ?? 0;
  let bitBuffer = 0;
  let bitCount = 0;
  const readByte = (): number | null => {
    while (rangeIndex < ranges.length) {
      const range = ranges[rangeIndex] as { start: number; end: number };
      if (byteOffset < range.end) {
        const value = bytes[byteOffset] as number;
        byteOffset += 1;
        return value;
      }
      rangeIndex += 1;
      byteOffset = ranges[rangeIndex]?.start ?? 0;
    }
    return null;
  };
  const readCode = (size: number): number | null => {
    while (bitCount < size) {
      const byte = readByte();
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
  let codeSize = minimumCodeSize + 1;
  let nextCode = endCode + 1;
  let previousCode: number | null = null;
  let sawData = false;
  let expectFirstDataCode = false;

  while (true) {
    const code = readCode(codeSize);
    if (code === null) {
      return false;
    }
    if (!sawData && previousCode === null && !expectFirstDataCode) {
      if (code !== clearCode) {
        return false;
      }
      expectFirstDataCode = true;
      continue;
    }
    if (code === clearCode) {
      codeSize = minimumCodeSize + 1;
      nextCode = endCode + 1;
      previousCode = null;
      expectFirstDataCode = true;
      continue;
    }
    if (code === endCode) {
      return sawData && previousCode !== null;
    }
    if (expectFirstDataCode) {
      if (code >= clearCode) {
        return false;
      }
      sawData = true;
      previousCode = code;
      expectFirstDataCode = false;
      continue;
    }
    if (previousCode === null || code > nextCode || nextCode >= 4096) {
      return false;
    }
    nextCode += 1;
    if (nextCode === 1 << codeSize && codeSize < 12) {
      codeSize += 1;
    }
    sawData = true;
    previousCode = code;
  }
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
  const globalColorTableSize = 2 ** ((packed & 0x07) + 1);
  let offset = 13;
  if ((packed & 0x80) !== 0) {
    if ((bytes[11] as number) >= globalColorTableSize) {
      return null;
    }
    offset += 3 * globalColorTableSize;
  }
  if (offset > bytes.length) {
    return null;
  }

  let sawImage = false;
  while (offset < bytes.length) {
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
      const subBlocks = readGifSubBlocks(bytes, offset);
      if (subBlocks === null) {
        return null;
      }
      offset = subBlocks.nextOffset;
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
      top + imageHeight > height
    ) {
      return null;
    }
    offset += 9;
    if ((imagePacked & 0x80) !== 0) {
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
    const subBlocks = readGifSubBlocks(bytes, offset);
    if (
      subBlocks === null ||
      !verifyGifLzw(
        bytes,
        subBlocks.ranges,
        subBlocks.byteLength,
        minimumCodeSize,
      )
    ) {
      return null;
    }
    offset = subBlocks.nextOffset;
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
