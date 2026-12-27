// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import packageText from '../../package.json?raw';
import readme from '../../README.md?raw';
import ciWorkflow from '../../.github/workflows/ci.yml?raw';
import reproducible from '../../scripts/check-repeatable-build.mjs?raw';
import { EXTENSION_FILES, extensionManifest, packExtension, type PackageFacts } from './extension';
import { TOOLS } from './tools';

const pkg = JSON.parse(packageText) as PackageFacts;
const bytes = (text: string) => new TextEncoder().encode(text);
const files = new Map(EXTENSION_FILES.map((path) => [path as string, bytes(`contents of ${path}`)]));

/** Names and contents, read from the central directory as an installer does. */
function unzip(zip: Uint8Array): Map<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out = new Map<string, string>();
  const count = view.getUint16(zip.length - 12, true);
  let at = view.getUint32(zip.length - 6, true);
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const from = local + 30 + nameLength;
    const text = (a: number, b: number) => new TextDecoder().decode(zip.subarray(a, b));
    out.set(text(at + 46, at + 46 + nameLength), text(from, from + size));
    at += 46 + nameLength;
  }
  return out;
}

describe('the extension manifest', () => {
  const manifest = extensionManifest(pkg);

  it('takes its version from the package, so a release bumps one number', () => {
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.name).toBe(pkg.name);
  });

  it('lists exactly the tools the server offers', () => {
    expect(manifest.tools.map((tool) => tool.name)).toEqual(TOOLS.map((tool) => tool.name));
    for (const tool of manifest.tools) expect(tool.description).not.toBe('');
  });

  it('starts a file the package carries, from wherever it was unpacked', () => {
    expect(EXTENSION_FILES).toContain(manifest.server.entry_point);
    expect(manifest.server.mcp_config.args).toEqual([`\${__dirname}/${manifest.server.entry_point}`]);
  });

  it('points at a README section that exists', () => {
    expect(manifest.documentation).toMatch(/#claude-desktop-extension$/);
    expect(readme).toMatch(/^### Claude desktop extension$/m);
    expect(readme).toContain('https://github.com/priyanshuN/jsonloupe/releases/latest/download/jsonloupe.mcpb');
  });
});

describe('the packed extension', () => {
  it('holds the manifest at its root, the icon it names and every server file', () => {
    const contents = unzip(packExtension(pkg, bytes('icon'), files));
    expect([...contents.keys()]).toEqual(['manifest.json', 'package.json', 'icon.png', ...EXTENSION_FILES]);
    expect(JSON.parse(contents.get('manifest.json') ?? '')).toEqual(extensionManifest(pkg));
    expect(contents.has(extensionManifest(pkg).icon)).toBe(true);
    // Without this Node reads the bundled .js files as CommonJS and stops.
    expect(JSON.parse(contents.get('package.json') ?? '')).toMatchObject({ type: 'module' });
    expect(contents.get('dist-mcp/server.js')).toBe('contents of dist-mcp/server.js');
  });

  it('packs the same input to the same bytes', () => {
    expect(packExtension(pkg, bytes('icon'), files)).toEqual(packExtension(pkg, bytes('icon'), files));
    expect(reproducible).toContain("npm(checkout, 'run', 'build:mcpb');");
  });

  it('refuses to pack without a server file', () => {
    const missing = new Map(files);
    missing.delete('dist-mcp/doc-thread.js');
    expect(() => packExtension(pkg, bytes('icon'), missing)).toThrow('the extension needs dist-mcp/doc-thread.js');
  });

  it('has a 512 by 512 PNG to show', async () => {
    const png = await readFile(new URL('../../.github/assets/extension-icon.png', import.meta.url));
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it('is driven end to end in CI, unpacked', () => {
    expect(ciWorkflow).toContain('node scripts/build-mcpb.mjs && npm run smoke:mcp -- --extension');
  });
});
