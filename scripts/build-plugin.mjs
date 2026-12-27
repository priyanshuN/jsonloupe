// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Builds the Claude plugin into dist-plugin/: the folder Anthropic's directory
// reads and people install. The publish workflow commits it to the
// claude-plugin branch, which holds nothing else.
//
// The MCP server is bundled as in build-mcp.mjs, with three differences that
// let a reviewer read all of it: Node's own Zstd replaces the inlined wasm
// (src/mcp/zstd-native.ts), a validator the server never calls is left out, and
// Zod and the converter
// get files of their own.

import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeWasmPlugin } from './node-wasm-plugin.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'dist-plugin');
const nativeZstd = { '@bokuweb/zstd-wasm': join(root, 'src/mcp/zstd-native.ts') };

// The MCP SDK's server carries Ajv to check a form it asked the user to fill in.
// jsonloupe asks for none, and Ajv works by compiling text into functions, which
// is 260 KB of the last thing a reviewer wants to find. The stub is what a
// future call would meet, by name, instead of a silent pass.
const withoutAjv = {
  name: 'without-ajv',
  setup(plugin) {
    plugin.onLoad({ filter: /[\\/]validation[\\/]ajv-provider\.js$/ }, () => ({
      loader: 'js',
      contents: `export class AjvJsonSchemaValidator {
  getValidator() {
    throw new Error('this build of jsonloupe has no form validator');
  }
}
`,
    }));
  },
};

const shared = {
  absWorkingDir: root,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  minify: false,
  legalComments: 'inline',
  alias: nativeZstd,
  plugins: [nodeWasmPlugin, withoutAjv],
  logLevel: 'warning',
};

const facts = await build({ ...shared, entryPoints: ['src/mcp/plugin.ts'], write: false });
const source = Buffer.from(facts.outputFiles[0].contents).toString('base64');
const { MAX_PLUGIN_FILE_BYTES, PLUGIN_ENTRY, pluginManifest, pluginServers } = await import(`data:text/javascript;base64,${source}`);

await rm(out, { recursive: true, force: true });
await mkdir(join(out, '.claude-plugin'), { recursive: true });
await cp(join(root, 'claude-plugin'), out, { recursive: true, filter: (path) => !path.endsWith('.DS_Store') });

await build({
  ...shared,
  outdir: join(out, 'server'),
  splitting: true,
  chunkNames: 'shared-[hash]',
  // Naming a part here puts it in a file of its own, which the others import.
  entryPoints: {
    server: 'src/mcp/server.ts',
    'doc-thread': 'src/mcp/doc-thread.ts',
    'lib-convert': 'src/convert/index.ts',
    'lib-zod': 'node_modules/zod/v4/classic/schemas.js',
    'lib-zod-core': 'node_modules/zod/v4/core/schemas.js',
  },
});

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const launcher = `#!/usr/bin/env node
// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Starts the jsonloupe MCP server on stdio. It makes no network calls and opens
// only the files it is given by path. Source: ${pluginManifest(pkg).repository}

import { main } from './server.js';

main().catch((err) => {
  console.error(\`jsonloupe-mcp: \${err?.message ?? err}\`);
  process.exit(1);
});
`;
await writeFile(join(out, '.claude-plugin', 'plugin.json'), json(pluginManifest(pkg)));
await writeFile(join(out, '.mcp.json'), json(pluginServers()));
await writeFile(join(out, PLUGIN_ENTRY), launcher);
// Node reads "type" here to run the .js files beside it as ES modules.
await writeFile(join(out, 'server', 'package.json'), json({ private: true, type: 'module' }));
await cp(join(root, '.github/assets/extension-icon.png'), join(out, '.claude-plugin', 'icon.png'));
for (const name of ['LICENSE', 'THIRD_PARTY_LICENSES.md']) await cp(join(root, name), join(out, name));

let total = 0;
const tooLarge = [];
for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const { size } = await stat(path);
  total += size;
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${path.slice(out.length + 1)}`);
  if (size >= MAX_PLUGIN_FILE_BYTES) tooLarge.push(path.slice(out.length + 1));
}
console.log(`dist-plugin  ${(total / 1024).toFixed(0)} KB  jsonloupe ${pkg.version}`);
if (tooLarge.length > 0) {
  console.error(`too large for the directory's automatic checks (256 KB): ${tooLarge.join(', ')}`);
  process.exit(1);
}
