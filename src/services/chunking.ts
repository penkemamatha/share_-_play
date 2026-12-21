export const DEFAULT_CHUNK_SIZE = 64 * 1024; // 64 KB safe for WebRTC DataChannel across all browsers

export interface ChunkSliceResult {
  index: number;
  buffer: ArrayBuffer;
  byteLength: number;
}

export function calculateTotalChunks(fileSize: number, chunkSize = DEFAULT_CHUNK_SIZE): number {
  if (fileSize <= 0) return 0;
  return Math.ceil(fileSize / chunkSize);
}

export async function readFileChunk(
  file: Blob,
  index: number,
  chunkSize = DEFAULT_CHUNK_SIZE
): Promise<ChunkSliceResult> {
  const start = index * chunkSize;
  const end = Math.min(start + chunkSize, file.size);
  const blob = file.slice(start, end);
  const buffer = await blob.arrayBuffer();
  return {
    index,
    buffer,
    byteLength: buffer.byteLength,
  };
}

/**
 * Encodes a binary chunk frame with an 8-byte header:
 * [0..3]: uint32 chunkIndex (big-endian)
 * [4..7]: uint32 transferHashPrefix (32-bit FNV-1a of transferUuid for multiplexing)
 * [8..N]: raw chunk payload
 */
export function encodeChunkFrame(
  transferUuid: string,
  chunkIndex: number,
  payload: ArrayBuffer
): ArrayBuffer {
  const frame = new ArrayBuffer(8 + payload.byteLength);
  const view = new DataView(frame);
  view.setUint32(0, chunkIndex, false);
  view.setUint32(4, hashTransferUuid(transferUuid), false);
  new Uint8Array(frame, 8).set(new Uint8Array(payload));
  return frame;
}

export function decodeChunkFrame(frame: ArrayBuffer): {
  chunkIndex: number;
  transferHash: number;
  payload: ArrayBuffer;
} {
  if (frame.byteLength < 8) {
    throw new Error('Malformed chunk frame');
  }
  const view = new DataView(frame);
  const chunkIndex = view.getUint32(0, false);
  const transferHash = view.getUint32(4, false);
  const payload = frame.slice(8);
  return { chunkIndex, transferHash, payload };
}

export function hashTransferUuid(uuid: string): number {
  let hash = 2166136261;
  for (let i = 0; i < uuid.length; i++) {
    hash ^= uuid.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export async function computeSha256Hex(data: Blob | ArrayBuffer): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  const buffer = data instanceof ArrayBuffer ? data : await data.arrayBuffer();
  const digest = await subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes missing chunk indices given totalChunks and a set/array of received indices.
 */
export function getMissingChunkIndices(
  totalChunks: number,
  receivedIndices: Iterable<number>
): number[] {
  const receivedSet = receivedIndices instanceof Set ? receivedIndices : new Set(receivedIndices);
  const missing: number[] = [];
  for (let i = 0; i < totalChunks; i++) {
    if (!receivedSet.has(i)) {
      missing.push(i);
    }
  }
  return missing;
}

/**
 * Reassembles chunks strictly in index order [0 .. totalChunks - 1] into a Blob.
 */
export function reassembleChunksInOrder(
  totalChunks: number,
  chunkLookup: (index: number) => ArrayBuffer | undefined,
  mimeType = 'application/octet-stream'
): Blob {
  const orderedBuffers: ArrayBuffer[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const chunk = chunkLookup(i);
    if (!chunk) {
      throw new Error(`Cannot reassemble file: missing chunk ${i}`);
    }
    orderedBuffers.push(chunk);
  }
  return new Blob(orderedBuffers, { type: mimeType });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'Calculating...';
  if (seconds < 1) return '< 1s';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  if (mins < 60) return `${mins}m ${secs}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}
