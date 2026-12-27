// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// jsonloupe as a Claude desktop extension: an .mcpb file, which is a zip of a
// manifest and a local MCP server (https://github.com/modelcontextprotocol/mcpb).
// The server inside is the npm package's own, file for file. This module only
// describes it, so everything a person reads before installing (the version,
// the tool list) comes from the code that will run, never from a second copy.

import { zipFiles } from '../convert/sinks';
import { TOOLS } from './tools';

/** The files an extension carries, by their path in the repository. */
export const EXTENSION_FILES = [
  'bin/jsonloupe-mcp.mjs',
  'dist-mcp/server.js',
  'dist-mcp/doc-thread.js',
  'LICENSE',
  'THIRD_PARTY_LICENSES.md',
] as const;

const ENTRY_POINT: (typeof EXTENSION_FILES)[number] = 'bin/jsonloupe-mcp.mjs';
const REPOSITORY = 'https://github.com/priyanshuN/jsonloupe';

export interface PackageFacts {
  name: string;
  version: string;
  author: string;
  license: string;
  homepage: string;
  engines: { node: string };
}

export function extensionManifest(pkg: PackageFacts) {
  return {
    manifest_version: '0.3',
    name: pkg.name,
    display_name: 'jsonloupe',
    version: pkg.version,
    description: 'Ask questions about JSON files on your computer, however large, and get exact answers.',
    long_description:
      'Name a JSON file on your computer and ask about it: how many orders failed, which fields are ever empty, ' +
      'what changed between two exports, or turn it into an Excel workbook. The file is opened and searched on your ' +
      'computer, and Claude receives only the answer: counts, field names, and the few rows or values it asks for. ' +
      'The extension itself makes no network calls.\n\n' +
      'It opens files too large to paste into a chat, keeps every digit of long ids, and reads JSONL and ' +
      'Zstd-compressed files. It opens only the paths it is given, and replaces an existing file only when told to.\n\n' +
      'Try: "How many records in ~/Downloads/orders.json have the status FAILED?"',
    author: { name: pkg.author, url: 'https://github.com/priyanshuN' },
    repository: { type: 'git', url: `${REPOSITORY}.git` },
    homepage: pkg.homepage,
    documentation: `${REPOSITORY}#claude-desktop-extension`,
    support: `${REPOSITORY}/issues`,
    icon: 'icon.png',
    server: {
      type: 'node',
      entry_point: ENTRY_POINT,
      mcp_config: { command: 'node', args: [`\${__dirname}/${ENTRY_POINT}`], env: {} },
    },
    tools: TOOLS.map((tool) => ({ name: tool.name, description: tool.annotations.title })),
    keywords: ['json', 'jsonl', 'large files', 'query', 'diff', 'csv', 'excel'],
    license: pkg.license,
    compatibility: {
      platforms: ['darwin', 'win32', 'linux'],
      runtimes: { node: pkg.engines.node },
    },
  };
}

/** The .mcpb bytes: the same input always packs to the same output. */
export function packExtension(pkg: PackageFacts, icon: Uint8Array, files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const json = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
  return zipFiles([
    { path: 'manifest.json', bytes: json(extensionManifest(pkg)) },
    // Node reads "type" here to run the bundles, which are .js, as ES modules.
    { path: 'package.json', bytes: json({ name: pkg.name, version: pkg.version, license: pkg.license, type: 'module' }) },
    { path: 'icon.png', bytes: icon },
    ...EXTENSION_FILES.map((path) => {
      const bytes = files.get(path);
      if (!bytes) throw new Error(`the extension needs ${path}`);
      return { path, bytes };
    }),
  ]);
}
