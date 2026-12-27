// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Packs the built MCP server into dist-mcpb/jsonloupe.mcpb, the file a person
// opens with the Claude desktop app to install jsonloupe. Run it after
// build-mcp.mjs (`npm run build:mcpb` does both). What goes in, and what the
// manifest says, is src/mcp/extension.ts.

import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { nodeWasmPlugin, zstdNodeAlias } from './node-wasm-plugin.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

const bundled = await build({
  entryPoints: [`${root}src/mcp/extension.ts`],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  alias: zstdNodeAlias(root),
  plugins: [nodeWasmPlugin],
  logLevel: 'warning',
});
const source = Buffer.from(bundled.outputFiles[0].contents).toString('base64');
const { EXTENSION_FILES, packExtension } = await import(`data:text/javascript;base64,${source}`);

const pkg = JSON.parse(await readFile(`${root}package.json`, 'utf8'));
const icon = await readFile(`${root}.github/assets/extension-icon.png`);
const files = new Map();
for (const path of EXTENSION_FILES) files.set(path, await readFile(`${root}${path}`));

const packed = packExtension(pkg, icon, files);
await mkdir(`${root}dist-mcpb`, { recursive: true });
await writeFile(`${root}dist-mcpb/jsonloupe.mcpb`, packed);
console.log(`dist-mcpb/jsonloupe.mcpb  ${(packed.length / 1024).toFixed(0)} KB  jsonloupe ${pkg.version}`);
