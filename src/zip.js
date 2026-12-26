/**
 * Lightweight, zero-dependency ZIP reader for client-side parsing of
 * official social Data Export archives using Web Streams DecompressionStream.
 *
 * Supports both in-memory ArrayBuffers and Blob/File slice reading so multi-GB
 * Meta exports (videos, reels, stories, DMs) can extract just the tiny
 * follower/following JSON/HTML/CSV entries without loading the archive into RAM.
 */

const EOCD_SIG = 0x06054b50;
const ZIP64_EOCD_LOC_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const ZIP64_EXTRA_ID = 0x0001;
const UINT32_MAX = 0xffffffff;
const UINT16_MAX = 0xffff;
const TAIL_READ_BYTES = 65557 + 20;

const textDecoder = new TextDecoder('utf-8');

function readUint64LE(view, offset) {
  const lo = view.getUint32(offset, true);
  const hi = view.getUint32(offset + 4, true);
  return hi * 0x100000000 + lo;
}

/**
 * Find the End of Central Directory record offset inside a DataView.
 * @param {DataView} view
 * @returns {number}
 */
function findEocdOffset(view) {
  const minOffset = Math.max(0, view.byteLength - 65557);
  for (let i = view.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      return i;
    }
  }
  throw new Error('Invalid ZIP archive: End of Central Directory not found.');
}

/**
 * Resolve ZIP64 extra field overrides for a Central Directory entry.
 */
function applyZip64Extra(view, extraOffset, extraLen, fields) {
  let pos = extraOffset;
  const end = extraOffset + extraLen;
  while (pos + 4 <= end) {
    const id = view.getUint16(pos, true);
    const size = view.getUint16(pos + 2, true);
    pos += 4;
    if (id === ZIP64_EXTRA_ID) {
      let f = pos;
      if (fields.uncompressedSize === UINT32_MAX && f + 8 <= pos + size) {
        fields.uncompressedSize = readUint64LE(view, f);
        f += 8;
      }
      if (fields.compressedSize === UINT32_MAX && f + 8 <= pos + size) {
        fields.compressedSize = readUint64LE(view, f);
        f += 8;
      }
      if (fields.localHeaderOffset === UINT32_MAX && f + 8 <= pos + size) {
        fields.localHeaderOffset = readUint64LE(view, f);
      }
      break;
    }
    pos += size;
  }
  return fields;
}

/**
 * Inflate raw deflate bytes using the built-in Web Streams API.
 * @param {Uint8Array} compressed
 * @returns {Promise<Uint8Array>}
 */
async function inflateRaw(compressed) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream. Please unzip the archive and select the JSON files directly.');
  }
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Parse Central Directory entries from a CD buffer.
 */
function parseCentralDirectoryEntries(cdBytes, cdView, totalEntries, filterFn) {
  const entries = [];
  let cursor = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > cdView.byteLength || cdView.getUint32(cursor, true) !== CD_SIG) {
      break;
    }

    const compressionMethod = cdView.getUint16(cursor + 10, true);
    let compressedSize = cdView.getUint32(cursor + 20, true);
    let uncompressedSize = cdView.getUint32(cursor + 24, true);
    const nameLen = cdView.getUint16(cursor + 28, true);
    const extraLen = cdView.getUint16(cursor + 30, true);
    const commentLen = cdView.getUint16(cursor + 32, true);
    let localHeaderOffset = cdView.getUint32(cursor + 42, true);

    const fileName = textDecoder.decode(cdBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const extraOffset = cursor + 46 + nameLen;

    if (
      extraLen > 0 &&
      (compressedSize === UINT32_MAX || uncompressedSize === UINT32_MAX || localHeaderOffset === UINT32_MAX)
    ) {
      const resolved = applyZip64Extra(cdView, extraOffset, extraLen, {
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      });
      compressedSize = resolved.compressedSize;
      uncompressedSize = resolved.uncompressedSize;
      localHeaderOffset = resolved.localHeaderOffset;
    }

    cursor += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/') || !filterFn(fileName)) {
      continue;
    }

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  return entries;
}

async function decodeEntryBytes(compressionMethod, compressedSlice, fileName) {
  if (compressionMethod === 0) {
    return compressedSlice;
  }
  if (compressionMethod === 8) {
    return inflateRaw(compressedSlice);
  }
  throw new Error(`Unsupported ZIP compression method (${compressionMethod}) for ${fileName}.`);
}

/**
 * Extract matching text files from a ZIP ArrayBuffer.
 * @param {ArrayBuffer} arrayBuffer
 * @param {(filename: string) => boolean} [filterFn]
 * @returns {Promise<Array<{ name: string, text: string }>>}
 */
export async function extractZipTextFiles(arrayBuffer, filterFn = (name) => name.endsWith('.json')) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const eocdOffset = findEocdOffset(view);

  let totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdSize = view.getUint32(eocdOffset + 12, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    (totalEntries === UINT16_MAX || cdOffset === UINT32_MAX || cdSize === UINT32_MAX) &&
    eocdOffset >= 20 &&
    view.getUint32(eocdOffset - 20, true) === ZIP64_EOCD_LOC_SIG
  ) {
    const z64Offset = readUint64LE(view, eocdOffset - 12);
    if (z64Offset + 56 <= view.byteLength && view.getUint32(z64Offset, true) === ZIP64_EOCD_SIG) {
      totalEntries = readUint64LE(view, z64Offset + 32);
      cdSize = readUint64LE(view, z64Offset + 40);
      cdOffset = readUint64LE(view, z64Offset + 48);
    }
  }

  const cdBytes = bytes.subarray(cdOffset, Math.min(bytes.length, cdOffset + cdSize));
  const cdView = new DataView(arrayBuffer, cdBytes.byteOffset, cdBytes.byteLength);
  const entries = parseCentralDirectoryEntries(cdBytes, cdView, totalEntries, filterFn);

  const results = [];
  for (const entry of entries) {
    const { localHeaderOffset, fileName, compressionMethod, compressedSize } = entry;
    if (localHeaderOffset + 30 > view.byteLength || view.getUint32(localHeaderOffset, true) !== LFH_SIG) {
      continue;
    }

    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    const fileBytes = await decodeEntryBytes(compressionMethod, compressedSlice, fileName);
    results.push({
      name: fileName,
      text: textDecoder.decode(fileBytes),
    });
  }

  return results;
}

/**
 * Extract matching text files from a Blob/File using range slices.
 * Reads only the ZIP tail (EOCD), Central Directory, and matching entries —
 * safe for multi-GB full Meta archives without loading media into memory.
 *
 * @param {Blob} blob
 * @param {(filename: string) => boolean} [filterFn]
 * @param {(info: { phase: string, totalEntries?: number, matchedCount?: number, fileName?: string, size?: number }) => void} [onProgress]
 * @returns {Promise<Array<{ name: string, text: string, size: number }>>}
 */
export async function extractZipTextFilesFromBlob(
  blob,
  filterFn = (name) => name.endsWith('.json'),
  onProgress = null
) {
  const fileSize = Number(blob?.size) || 0;
  if (fileSize < 22) {
    throw new Error('Invalid ZIP archive: file is too small.');
  }

  const tailStart = Math.max(0, fileSize - TAIL_READ_BYTES);
  const tailBuffer = await blob.slice(tailStart, fileSize).arrayBuffer();
  const tailView = new DataView(tailBuffer);
  const relEocdOffset = findEocdOffset(tailView);

  let totalEntries = tailView.getUint16(relEocdOffset + 10, true);
  let cdSize = tailView.getUint32(relEocdOffset + 12, true);
  let cdOffset = tailView.getUint32(relEocdOffset + 16, true);

  if (
    (totalEntries === UINT16_MAX || cdOffset === UINT32_MAX || cdSize === UINT32_MAX) &&
    relEocdOffset >= 20 &&
    tailView.getUint32(relEocdOffset - 20, true) === ZIP64_EOCD_LOC_SIG
  ) {
    const z64Offset = readUint64LE(tailView, relEocdOffset - 12);
    const z64Buffer = await blob.slice(z64Offset, Math.min(fileSize, z64Offset + 56)).arrayBuffer();
    const z64View = new DataView(z64Buffer);
    if (z64View.byteLength >= 56 && z64View.getUint32(0, true) === ZIP64_EOCD_SIG) {
      totalEntries = readUint64LE(z64View, 32);
      cdSize = readUint64LE(z64View, 40);
      cdOffset = readUint64LE(z64View, 48);
    }
  }

  const cdEnd = Math.min(fileSize, cdOffset + cdSize);
  const cdBuffer = await blob.slice(cdOffset, cdEnd).arrayBuffer();
  const cdBytes = new Uint8Array(cdBuffer);
  const cdView = new DataView(cdBuffer);
  const entries = parseCentralDirectoryEntries(cdBytes, cdView, totalEntries, filterFn);

  if (typeof onProgress === 'function') {
    onProgress({ phase: 'scanned', totalEntries, matchedCount: entries.length });
  }

  const results = [];
  for (const entry of entries) {
    const { localHeaderOffset, fileName, compressionMethod, compressedSize, uncompressedSize } = entry;
    const lfhBuf = await blob.slice(localHeaderOffset, Math.min(fileSize, localHeaderOffset + 30)).arrayBuffer();
    const lfhView = new DataView(lfhBuf);
    if (lfhView.byteLength < 30 || lfhView.getUint32(0, true) !== LFH_SIG) {
      continue;
    }

    const lfhNameLen = lfhView.getUint16(26, true);
    const lfhExtraLen = lfhView.getUint16(28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = Math.min(fileSize, dataStart + compressedSize);
    const compressedBuf = await blob.slice(dataStart, dataEnd).arrayBuffer();

    const fileBytes = await decodeEntryBytes(compressionMethod, new Uint8Array(compressedBuf), fileName);
    const size = uncompressedSize || fileBytes.byteLength;
    results.push({
      name: fileName,
      text: textDecoder.decode(fileBytes),
      size,
    });

    if (typeof onProgress === 'function') {
      onProgress({ phase: 'extracted', fileName, size, matchedCount: entries.length });
    }
  }

  return results;
}
