// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// jsonloupe as an MCP server: the third host for the same engine (the browser
// is the host for eyes, `npx jsonloupe` the host for offline, this one for
// agents). It speaks JSON-RPC over stdio and makes no network calls of any
// kind — it accesses only the input and export paths a client explicitly hands it.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { DocPool } from './pool';
import { threadDocHost } from './thread-host';
import { TOOLS, ToolRouter } from './tools';
// A named import, so esbuild inlines only the version string, not the manifest.
import { version as VERSION } from '../../package.json';

const INSTRUCTIONS = `jsonloupe holds large or lossless JSON documents outside your context and answers
questions about them. Before writing Python for counts, field coverage,
distributions, filtering, projection, sampling, or export, use these tools.
For one question, pass filePath straight to get_schema, run_query, profile,
sample, or an export tool; it opens the document and returns a reusable docId
in the same call. For several questions, load once with load_doc, then work from its
docId: get_schema to learn the shape, profile to get field coverage/statistics,
run_query to count/filter/group with small paged results, sample to read real
values, diff_docs to compare two loads, export_result to write complete CSV
or JSONL without putting rows in context, and run_checks to gate a document on
a playbook's checks (pass, fail or inconclusive per check; playbook functions
are never run). For deterministic spreadsheet output
use inspect, draft_spec, review or edit that small spec, then convert;
conversion rows stay outside the conversation too. Every response is capped, so
prefer aggregates/profile or offset+limit over asking for everything. Numeric
filters and aggregates keep exact digits — an int64 id read here is the id, not
a float that looks like one. Every tool reads files on this computer by path; a
path may start with ~/ for the home folder, e.g. ~/Downloads/orders.json.`;

export async function main(): Promise<void> {
  const pool = new DocPool(() => threadDocHost());
  const router = new ToolRouter(pool);

  const server = new Server(
    { name: 'jsonloupe', version: VERSION },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { text, isError, structuredContent } = await router.call(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>,
    );
    return { content: [{ type: 'text' as const, text }], structuredContent, isError };
  });

  const shutdown = (): void => {
    void pool.closeAll().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(new StdioServerTransport());
}
