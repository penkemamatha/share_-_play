import { describe, expect, it } from 'vitest';
import {
  calculateTotalChunks,
  computeSha256Hex,
  decodeChunkFrame,
  encodeChunkFrame,
  getMissingChunkIndices,
  hashTransferUuid,
  readFileChunk,
  reassembleChunksInOrder,
} from '../src/services/chunking.ts';

describe('Large File Chunking & Integrity', () => {
  it('calculates exact chunk counts for arbitrary file sizes', () => {
    expect(calculateTotalChunks(0, 65536)).toBe(0);
    expect(calculateTotalChunks(65536, 65536)).toBe(1);
    expect(calculateTotalChunks(65537, 65536)).toBe(2);
    expect(calculateTotalChunks(2 * 1024 * 1024 * 1024, 65536)).toBe(32768);
  });

  it('encodes and decodes binary chunk frames with transfer hash multiplexing', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    const payload = new Uint8Array([10, 20, 30, 40, 50]).buffer;
    const frame = encodeChunkFrame(uuid, 42, payload);
    const decoded = decodeChunkFrame(frame);

    expect(decoded.chunkIndex).toBe(42);
    expect(decoded.transferHash).toBe(hashTransferUuid(uuid));
    expect(Array.from(new Uint8Array(decoded.payload))).toEqual([10, 20, 30, 40, 50]);
  });

  it('detects only missing chunk indices for resumable transfers', () => {
    const missing = getMissingChunkIndices(6, [0, 2, 4]);
    expect(missing).toEqual([1, 3, 5]);
  });

  it('slices, reassembles out-of-order chunks in exact order, and verifies SHA-256', async () => {
    const sourceBytes = new Uint8Array(200);
    for (let i = 0; i < sourceBytes.length; i++) {
      sourceBytes[i] = (i * 7) % 256;
    }
    const sourceBlob = new Blob([sourceBytes]);
    const originalHash = await computeSha256Hex(sourceBlob);

    const chunkSize = 64;
    const total = calculateTotalChunks(sourceBlob.size, chunkSize);
    expect(total).toBe(4);

    // Simulate out-of-order chunk arrival
    const receivedMap = new Map<number, ArrayBuffer>();
    for (const idx of [3, 1, 0, 2]) {
      const slice = await readFileChunk(sourceBlob, idx, chunkSize);
      receivedMap.set(slice.index, slice.buffer);
    }

    const reassembled = reassembleChunksInOrder(total, (i) => receivedMap.get(i));
    const reassembledHash = await computeSha256Hex(reassembled);
    expect(reassembledHash).toBe(originalHash);
  });
});
