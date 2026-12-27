// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// jsonloupe as a Claude plugin, the form Anthropic's directory lists
// (https://claude.com/docs/directory/publish). It carries the same MCP server
// as the npm package and the desktop extension, built as readable modules, with
// a skill that says when it helps. The prose is in claude-plugin/; what has to
// agree with the package is here.

import type { PackageFacts } from './extension';

/** Where the server starts, inside the plugin. Not bin/: Claude's chat and Cowork refuse a plugin that has one. */
export const PLUGIN_ENTRY = 'server/jsonloupe-mcp.mjs';

/** Anthropic's checks hand any larger file to a person, for every version. */
export const MAX_PLUGIN_FILE_BYTES = 256 * 1024;

export function pluginManifest(pkg: PackageFacts) {
  return {
    name: pkg.name,
    displayName: 'jsonloupe',
    version: pkg.version,
    description:
      'Ask questions about JSON files on your computer, however large: exact counts, field profiles, comparisons, ' +
      'and Excel or CSV exports, without loading the file into the conversation.',
    author: { name: pkg.author, url: 'https://github.com/priyanshuN' },
    homepage: pkg.homepage,
    repository: 'https://github.com/priyanshuN/jsonloupe',
    license: pkg.license,
    keywords: ['json', 'jsonl', 'large-files', 'query', 'diff', 'csv', 'excel'],
  };
}

export function pluginServers() {
  return {
    mcpServers: {
      jsonloupe: { command: 'node', args: [`\${CLAUDE_PLUGIN_ROOT}/${PLUGIN_ENTRY}`] },
    },
  };
}
