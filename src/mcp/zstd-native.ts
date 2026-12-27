// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Zstd from Node itself, standing in for `@bokuweb/zstd-wasm` in the Claude
// plugin's build. zstd-node.ts carries the wasm inside the bundle, which works
// on every Node but is 300 KB of encoded binary that nobody reviewing the
// plugin can read. Node has decoded Zstd in node:zlib since 22.15, so the
// plugin uses that and holds only readable source. On an older Node everything
// but compressed files still works, and opening one says what to do.

import * as zlib from 'node:zlib';

const MISSING = 'reading Zstd-compressed files needs Node.js 22.15 or newer';

/** Signature-compatible with the package's `init(path?)`; there is nothing to load. */
export async function init(_path?: string): Promise<void> {
  if (typeof zlib.zstdDecompressSync !== 'function') throw new Error(`${MISSING}; this is ${process.version}`);
}

const plain = (bytes: Buffer): Uint8Array => new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** `defaultHeapSize` is the most the caller will accept, as it is for the wasm. */
export function decompress(bytes: Uint8Array, options: { defaultHeapSize?: number } = {}): Uint8Array {
  const limit = options.defaultHeapSize;
  return plain(zlib.zstdDecompressSync(bytes, limit === undefined ? {} : { maxOutputLength: Math.max(1, limit) }));
}

export function compress(bytes: Uint8Array, level = 3): Uint8Array {
  return plain(zlib.zstdCompressSync(bytes, { params: { [zlib.constants.ZSTD_c_compressionLevel]: level } }));
}
