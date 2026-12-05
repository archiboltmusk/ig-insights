/**
 * Lightweight, zero-dependency ZIP reader for client-side parsing of
 * official Instagram Data Export archives using Web Streams DecompressionStream.
 */

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

const textDecoder = new TextDecoder('utf-8');

/**
 * Find the End of Central Directory record offset.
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
 * Extract matching JSON files from a ZIP ArrayBuffer.
 * @param {ArrayBuffer} arrayBuffer
 * @param {(filename: string) => boolean} [filterFn]
 * @returns {Promise<Array<{ name: string, text: string }>>}
 */
export async function extractZipTextFiles(arrayBuffer, filterFn = (name) => name.endsWith('.json')) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const eocdOffset = findEocdOffset(view);

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const results = [];
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > view.byteLength || view.getUint32(cursor, true) !== CD_SIG) {
      break;
    }

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const fileName = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/') || !filterFn(fileName)) {
      continue;
    }

    if (localHeaderOffset + 30 > view.byteLength || view.getUint32(localHeaderOffset, true) !== LFH_SIG) {
      continue;
    }

    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let fileBytes;
    if (compressionMethod === 0) {
      fileBytes = compressedSlice;
    } else if (compressionMethod === 8) {
      fileBytes = await inflateRaw(compressedSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${compressionMethod}) for ${fileName}.`);
    }

    results.push({
      name: fileName,
      text: textDecoder.decode(fileBytes),
    });
  }

  return results;
}
