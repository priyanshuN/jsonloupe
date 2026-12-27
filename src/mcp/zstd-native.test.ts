// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as zlib from 'node:zlib';
import * as native from './zstd-native';
import * as wasm from '@bokuweb/zstd-wasm';

// The Claude plugin decodes Zstd with Node instead of the bundled wasm, so the
// two have to agree wherever the codec can tell them apart.

const text = '{"ids":[9007199254740993]}'.repeat(200);
const bytes = new TextEncoder().encode(text);

afterEach(() => {
  vi.doUnmock('node:zlib');
  vi.resetModules();
});

describe.runIf(typeof zlib.zstdDecompressSync === 'function')('Node\'s own Zstd', () => {
  it('reads what the wasm writes, and the reverse', async () => {
    await Promise.all([native.init(), wasm.init()]);
    expect(new TextDecoder().decode(native.decompress(wasm.compress(bytes, 3)))).toBe(text);
    expect(new TextDecoder().decode(wasm.decompress(native.compress(bytes)))).toBe(text);
  });

  it('returns plain bytes, whose slice() is a copy as the codec expects', () => {
    const out = native.decompress(native.compress(bytes));
    expect(out.constructor).toBe(Uint8Array);
    expect(out.slice().buffer).not.toBe(out.buffer);
  });

  it('stops at the caller\'s limit instead of filling memory', () => {
    const packed = native.compress(bytes);
    expect(native.decompress(packed, { defaultHeapSize: bytes.length })).toHaveLength(bytes.length);
    expect(() => native.decompress(packed, { defaultHeapSize: bytes.length - 1 })).toThrow(/larger than/);
    // An exhausted budget is a limit of nothing, not the lack of one.
    expect(() => native.decompress(packed, { defaultHeapSize: 0 })).toThrow(/larger than/);
  });
});

it('says which Node it needs when there is no Zstd in it', async () => {
  vi.resetModules();
  vi.doMock('node:zlib', () => ({ zstdDecompressSync: undefined }));
  const old = await import('./zstd-native');
  await expect(old.init()).rejects.toThrow('needs Node.js 22.15 or newer');
});
