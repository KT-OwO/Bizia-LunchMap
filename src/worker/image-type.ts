const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

function validPng(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 45 || view.getBigUint64(0) !== 0x89504e470d0a1a0an ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
      view.getUint32(16) === 0 || view.getUint32(20) === 0) return false;
  let hasImageData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    const checksumOffset = offset + size + 8;
    if (checksumOffset + 4 > bytes.length) return false;
    let crc = 0xffffffff;
    for (let byte = offset + 4; byte < checksumOffset; byte++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[byte]) & 0xff];
    if (((crc ^ 0xffffffff) >>> 0) !== view.getUint32(checksumOffset)) return false;
    if (type === 0x49444154 && size > 0) hasImageData = true; // IDAT
    if (type === 0x49454e44) return size === 0 && checksumOffset + 4 === bytes.length && hasImageData; // IEND
    offset = checksumOffset + 4;
  }
  return false;
}

function validJpeg(bytes: Uint8Array, view: DataView) {
  const end = bytes.length - 2;
  if (bytes.length < 20 || view.getUint16(0) !== 0xffd8 || view.getUint16(end) !== 0xffd9) return false;
  let hasFrame = false;
  let hasScan = false;
  let offset = 2;
  while (offset < end) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff && offset < end) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > end) return false;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > end) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8 || view.getUint16(offset + 3) === 0 || view.getUint16(offset + 5) === 0) return false;
      hasFrame = true;
    }
    offset += length;
    if (marker !== 0xda) continue;
    if (!hasFrame || length < 6) return false;

    // Scan bytes continue through stuffed FF bytes and restart markers.
    let hasData = false;
    while (offset < end) {
      if (bytes[offset] !== 0xff) {
        hasData = true;
        offset++;
        continue;
      }
      const next = bytes[offset + 1];
      if (next === 0x00) hasData = true;
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) offset += 2;
      else if (next === 0xff) offset++;
      else break;
    }
    if (!hasData) return false;
    hasScan = true;
  }
  return offset === end && hasScan;
}

function hasWebpFrame(view: DataView, start: number, end: number, allowAnimation: boolean) {
  let offset = start;
  let hasImage = false;
  while (offset + 8 <= end) {
    const type = view.getUint32(offset);
    const size = view.getUint32(offset + 4, true);
    const data = offset + 8;
    const next = data + size + (size % 2);
    if (next > end) return false;
    if (type === 0x56503820) { // VP8
      if (size <= 10 || (view.getUint8(data) & 1) !== 0 || view.getUint8(data + 3) !== 0x9d ||
          view.getUint16(data + 4) !== 0x012a || !(view.getUint16(data + 6, true) & 0x3fff) ||
          !(view.getUint16(data + 8, true) & 0x3fff)) return false;
      hasImage = true;
    } else if (type === 0x5650384c) { // VP8L
      if (size <= 5 || view.getUint8(data) !== 0x2f || view.getUint32(data + 1, true) >>> 29 !== 0) return false;
      hasImage = true;
    } else if (type === 0x414e4d46 && allowAnimation) { // ANMF
      if (size < 16 || !hasWebpFrame(view, data + 16, data + size, false)) return false;
      hasImage = true;
    }
    offset = next;
  }
  return hasImage && offset === end;
}

export function imageType(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (validPng(bytes, view)) return "image/png";
  if (validJpeg(bytes, view)) return "image/jpeg";
  if (bytes.length >= 25 && view.getUint32(0) === 0x52494646 &&
      view.getUint32(4, true) === bytes.length - 8 && view.getUint32(8) === 0x57454250 &&
      hasWebpFrame(view, 12, bytes.length, true)) return "image/webp";
  return null;
}
