#!/usr/bin/env node
// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Starts the jsonloupe MCP server on stdio. It makes no network calls and opens
// only the files it is given by path. Source: https://github.com/priyanshuN/jsonloupe

import { main } from './server.js';

main().catch((err) => {
  console.error(`jsonloupe-mcp: ${err?.message ?? err}`);
  process.exit(1);
});
