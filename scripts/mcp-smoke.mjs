// Copyright (c) 2026 Priyanshu Nandan
// SPDX-License-Identifier: MIT
// Live smoke test for the MCP server: spawns the real built binary, speaks real
// JSON-RPC over its stdio, and drives the flow the server exists for — open a
// document far too big to paste into a model, then learn its shape, query it,
// and read a few values.
//
// The assertion that matters is the last one: after touching a ~37 MB document
// end to end, every byte the server ever sent back fits in well under 50 KB.
// That is the whole bargain — the blob stays here, only answers travel.
//
//   node scripts/mcp-smoke.mjs
//   node scripts/mcp-smoke.mjs --extension   the same, on the server unpacked from
//                                           dist-mcpb/jsonloupe.mcpb (build:mcpb first)
//   node scripts/mcp-smoke.mjs --plugin      the same, on a copy of dist-plugin (build:plugin first)

import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const RESPONSE_BUDGET = 50_000;
/** ~37 MB of realistic routing payload — the size the viewer's demo opens. */
const TASKS = 70_000;
/** 2^53 + 1: the smallest integer a float cannot tell from its neighbour. */
const INT64 = '9007199254740993';

const asExtension = process.argv.includes('--extension');
const asPlugin = process.argv.includes('--plugin');

const failures = [];
function check(name, ok, detail = '') {
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
}

// ---------- fixture ----------

async function writeFixture(path) {
  const out = createWriteStream(path);
  const write = (s) => out.write(s) || once(out, 'drain');
  await write('{"generatedAt":"2026-08-02T00:00:00Z","tasks":[');
  const statuses = ['PENDING', 'IN_TRANSIT', 'DELIVERED', 'FAILED'];
  const reasons = ['ADDRESS_NOT_FOUND', 'CUSTOMER_UNAVAILABLE', 'VEHICLE_BREAKDOWN'];
  for (let i = 0; i < TASKS; i++) {
    const status = statuses[i % statuses.length];
    const task = {
      // The planted id is exact only if nothing floats it on the way back.
      id: i === 0 ? INT64 : String(9007199254740000 + i),
      orderId: `ORD-${String(i).padStart(8, '0')}`,
      status,
      failureReason: status === 'FAILED' ? reasons[i % reasons.length] : null,
      weightKg: `${(i % 900) / 10}`,
      loc: { lat: 28.4 + (i % 100) / 1000, lng: 77.0 + (i % 100) / 1000 },
      notes: `consignment ${i} · handed over at hub ${i % 40} · ${'-'.repeat(360)}`,
    };
    // ids and weights are written unquoted so they parse as numbers.
    const json =
      `{"id":${task.id},"orderId":"${task.orderId}","status":"${task.status}",` +
      `"failureReason":${task.failureReason === null ? 'null' : `"${task.failureReason}"`},` +
      `"weightKg":${task.weightKg},"loc":{"lat":${task.loc.lat},"lng":${task.loc.lng}},` +
      `"notes":"${task.notes}"}`;
    await write(i === 0 ? json : `,${json}`);
  }
  await write(']}');
  out.end();
  await once(out, 'finish');
}

// ---------- JSON-RPC over stdio ----------

function client(child) {
  let buffer = '';
  let bytes = 0;
  const waiting = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    bytes += Buffer.byteLength(chunk, 'utf8');
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const pending = waiting.get(msg.id);
      if (pending) {
        waiting.delete(msg.id);
        pending(msg);
      }
    }
  });
  let seq = 0;
  return {
    get bytes() {
      return bytes;
    },
    notify(method, params) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
    request(method, params) {
      const id = ++seq;
      const done = new Promise((resolve) => waiting.set(id, resolve));
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      return done;
    },
  };
}

const text = (res) => res.result?.content?.[0]?.text ?? `<no content: ${JSON.stringify(res)}>`;

// ---------- run ----------

const dir = await mkdtemp(join(tmpdir(), 'jsonloupe-smoke-'));
const fixture = join(dir, 'routing-payload.json');
const small = join(dir, 'other.json');
const csvOut = join(dir, 'failed.csv');
const specOut = join(dir, 'tasks.spec.json');
const xlsxOut = join(dir, 'tasks.xlsx');

try {
  process.stdout.write('generating fixture… ');
  await writeFixture(fixture);
  await writeFile(small, JSON.stringify({ tasks: [{ id: 1, status: 'DELIVERED' }] }));
  const size = (await stat(fixture)).size;
  console.log(`${(size / 1024 / 1024).toFixed(1)} MB at ${fixture}`);

  let entry = join(root, 'bin', 'jsonloupe-mcp.mjs');
  if (asExtension) {
    // Unpacked by someone else's unzip, outside the repository, and started
    // from the manifest: nothing here can lean on node_modules or on our writer.
    const unpacked = join(dir, 'extension');
    execFileSync('unzip', ['-q', join(root, 'dist-mcpb', 'jsonloupe.mcpb'), '-d', unpacked]);
    const manifest = JSON.parse(await readFile(join(unpacked, 'manifest.json'), 'utf8'));
    entry = manifest.server.mcp_config.args[0].replace('${__dirname}', unpacked);
    console.log(`extension ${manifest.version}, started from ${manifest.server.entry_point}`);
  }
  if (asPlugin) {
    // Installing a plugin copies its folder and nothing around it.
    const installed = join(dir, 'plugin');
    await cp(join(root, 'dist-plugin'), installed, { recursive: true });
    const { mcpServers } = JSON.parse(await readFile(join(installed, '.mcp.json'), 'utf8'));
    entry = mcpServers.jsonloupe.args[0].replace('${CLAUDE_PLUGIN_ROOT}', installed);
    console.log(`plugin, started from ${mcpServers.jsonloupe.args[0]}`);
  }
  const child = spawn(process.execPath, [entry], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const rpc = client(child);

  const init = await rpc.request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'jsonloupe-smoke', version: '0' },
  });
  check('initialize handshake', init.result?.serverInfo?.name === 'jsonloupe', JSON.stringify(init).slice(0, 200));
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  check('handshake reports the package version', init.result?.serverInfo?.version === version, init.result?.serverInfo?.version);
  rpc.notify('notifications/initialized', {});

  const list = await rpc.request('tools/list', {});
  const tools = list.result?.tools ?? [];
  const names = tools.map((t) => t.name);
  // inspect / draft_spec / convert were the names held unclaimed for the
  // converter host; it has landed, so they are part of the one frozen contract.
  check(
    'tools/list is the frozen contract',
    ['load_doc', 'get_schema', 'run_query', 'profile', 'sample', 'diff_docs', 'export_csv', 'export_result', 'inspect', 'draft_spec', 'convert', 'run_checks']
      .every((n) => names.includes(n)),
    names.join(','),
  );
  check('every tool publishes structured output', tools.every((tool) => tool.outputSchema?.required?.includes('ok')));

  const call = (name, args) => rpc.request('tools/call', { name, arguments: args });

  const loaded = text(await call('load_doc', { path: fixture }));
  check('load_doc returns d1 and the shape', /docId: d1/.test(loaded) && /rootType: object/.test(loaded), loaded);

  const schema = text(await call('get_schema', { docId: 'd1' }));
  check('get_schema is names and types only', schema.includes(`tasks: array(${TASKS})`) && !schema.includes('ORD-'), schema.slice(0, 200));

  const countedResponse = await call('run_query', { docId: 'd1', query: "$.tasks[?(@.status == 'FAILED')] | count" });
  const counted = text(countedResponse);
  check('run_query counts the failures', counted.includes(`count: ${TASKS / 4}`), counted);
  check(
    'run_query also returns bounded structured data',
    countedResponse.result?.structuredContent?.value === String(TASKS / 4),
    JSON.stringify(countedResponse.result?.structuredContent).slice(0, 300),
  );

  const grouped = text(await call('run_query', { docId: 'd1', query: "$.tasks[?(@.status == 'FAILED')] | group(@.failureReason)" }));
  check('run_query groups by reason', /ADDRESS_NOT_FOUND/.test(grouped), grouped.slice(0, 200));

  const ranked = text(await call('run_query', {
    docId: 'd1',
    query: '$.tasks[*] | top(@.weightKg, @.id)',
    limit: 3,
  }));
  check('run_query retains only a bounded top-K', /70000 rows, showing 3/.test(ranked), ranked.slice(0, 300));

  const explicitNull = text(await call('run_query', {
    docId: 'd1',
    query: '$.tasks[?(@.failureReason isNull)] | count',
  }));
  check('explicit null is distinct from missing and false', explicitNull.includes(`count: ${(TASKS * 3) / 4}`), explicitNull);

  const profiled = text(await call('profile', { docId: 'd1', query: '$.tasks[*]', fields: ['status', 'failureReason', 'weightKg'] }));
  check('profile replaces several local loops with one compact scan', /matched: 70000/.test(profiled) && /missing 0/.test(profiled), profiled.slice(0, 300));

  const sampled = text(await call('sample', { docId: 'd1', path: '$.tasks', n: 2 }));
  check(`sample keeps the int64 exact (${INT64})`, sampled.includes(INT64), sampled.slice(0, 300));

  const taught = text(await call('run_query', { docId: 'd1', query: '$.tasks | sumr(@.weightKg)' }));
  check('a bad query teaches the grammar', /suggestion: did you mean `\| sum`/.test(taught) && /Pipes: append AT MOST ONE/.test(taught), taught.slice(0, 300));

  // Isolation: a second document must not disturb the first.
  const second = text(await call('load_doc', { path: small }));
  check('second load_doc gets its own docId', /docId: d2/.test(second), second);

  const inspected = text(await call('inspect', { docId: 'd2' }));
  check('inspect finds converter tables without returning values', /tasks: 1 rows at \$\.tasks\[\]/.test(inspected) && !inspected.includes('DELIVERED'), inspected);
  const drafted = text(await call('draft_spec', { docId: 'd2', outPath: specOut }));
  check('draft_spec writes the reviewable mapping', drafted.includes(specOut), drafted);
  const converted = text(await call('convert', { docId: 'd2', specPath: specOut, outPath: xlsxOut }));
  check('convert writes deterministic output and returns counts only', /rows: 1/.test(converted) && !converted.includes('DELIVERED'), converted);
  check('the converted workbook is real', (await stat(xlsxOut)).size > 1_000);

  const stillThere = text(await call('run_query', { docId: 'd1', query: '$.tasks[*] | count' }));
  check('d1 is untouched by d2', stillThere.includes(`count: ${TASKS}`), stillThere);

  // Checks gate the big document in one call: a failure is still an answer
  // (ok, not an error), it names its first path, and the passes stay quiet.
  const gated = await call('run_checks', {
    docId: 'd1',
    maxEvidence: 1,
    checks: [
      { name: 'no failed tasks', query: "$.tasks[?(@.status == 'FAILED')]", expectation: { type: 'no-matches' } },
      { name: 'has tasks', query: '$.tasks[*]', expectation: { type: 'at-least-one' } },
      { name: 'four statuses at most', query: '$.tasks[*] | group(@.status)', expectation: { type: 'between', min: 1, max: 4 } },
    ],
  });
  const gatedText = text(gated);
  check(
    'run_checks fails the failed tasks at 17,500 and names the first one',
    gated.result?.isError === false &&
      gatedText.includes(`✕ no failed tasks — Fail — ${(TASKS / 4).toLocaleString('en-IN')} matches; expected no matches`) &&
      gatedText.includes('    $.tasks[3]\t'),
    gatedText.slice(0, 400),
  );
  check(
    'run_checks passes the rest and counts groups as groups',
    gatedText.includes('✓ has tasks — Pass') && gatedText.includes('✓ four statuses at most — Pass — 4 groups; expected between 1 and 4 groups'),
    gatedText.slice(0, 400),
  );
  check(
    'run_checks returns the verdict as structured data',
    gated.result?.structuredContent?.verdict === 'fail' &&
      gated.result?.structuredContent?.failed === 1 &&
      gated.result?.structuredContent?.failing?.[0] === 'no failed tasks',
    JSON.stringify(gated.result?.structuredContent).slice(0, 300),
  );

  const diffed = text(await call('diff_docs', { docIdA: 'd2', docIdB: 'd1', keySpec: 'id' }));
  check('diff_docs compares the two loads', /d2 → d1: \d+ changed/.test(diffed), diffed.slice(0, 200));

  const csv = text(await call('export_result', { docId: 'd1', query: "$.tasks[?(@.status == 'FAILED')] | pluck(@.id, @.failureReason)", format: 'csv', outPath: csvOut }));
  check(
    'export_result streams every row and returns only metadata',
    csv.includes(`rows: ${TASKS / 4}`) && csv.includes('complete: true') && csv.includes('atomic: true') && !csv.includes('ADDRESS_NOT_FOUND'),
    csv,
  );
  const csvBuf = await readFile(csvOut);
  check('the CSV on disk is real', csvBuf.length > 10_000, `${csvBuf.length} bytes`);
  const csvRows = csvBuf.toString('utf8').split('\r\n').filter(Boolean).length - 1;
  check('the CSV is complete beyond the old 5,000-row display cap', csvRows === TASKS / 4, `${csvRows} rows`);
  const refused = text(await call('export_result', {
    docId: 'd1',
    query: '$.tasks[*] | pluck(@.id)',
    format: 'csv',
    outPath: csvOut,
  }));
  check('exports refuse an existing path unless overwrite is explicit', /refusing to overwrite/.test(refused), refused);

  // Compressed intake: a document handed over as a Base64-Zstd blob, the way it
  // comes out of a database column. (Zstd in node:zlib is Node 22.15+; older
  // engines still decode it in the server's bundled wasm, just not in this test.)
  const { zstdCompressSync } = await import('node:zlib');
  if (typeof zstdCompressSync === 'function') {
    const blob = zstdCompressSync(Buffer.from(`{"ids":[${INT64}]}`)).toString('base64');
    const decoded = text(await call('load_doc', { text: blob }));
    check('load_doc decodes a Base64-Zstd payload', /decoded: base64-zstd/.test(decoded), decoded);
    const exact = text(await call('sample', { docId: 'd3', path: '$.ids[0]' }));
    check('digits survive decompress → parse → sample', exact.includes(INT64), exact);
  } else {
    console.log('skip  Base64-Zstd intake (this Node build has no zstd in zlib)');
  }

  const missing = text(await call('run_query', { docId: 'd9', query: '$' }));
  check('an unknown docId is a structured error, not a crash', /unknown docId 'd9'/.test(missing), missing);

  child.stdin.end();
  await once(child, 'exit');

  console.log(`\ntotal response bytes: ${rpc.bytes} (budget ${RESPONSE_BUDGET}) · fixture ${(size / 1024 / 1024).toFixed(1)} MB`);
  check(`every response together stays under ${RESPONSE_BUDGET} bytes`, rpc.bytes < RESPONSE_BUDGET, `${rpc.bytes} bytes`);

  if (!asExtension && !asPlugin) {
    // The same server through the main command, the way the MCP Registry starts
    // it (npx -y jsonloupe mcp). It must answer, and it must exit when the client
    // closes stdin instead of falling through to the viewer.
    const viaVerb = spawn(process.execPath, [join(root, 'bin', 'jsonloupe.mjs'), 'mcp'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const verbInit = await client(viaVerb).request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'jsonloupe-smoke', version: '0' },
    });
    check('`jsonloupe mcp` starts the same server', verbInit.result?.serverInfo?.name === 'jsonloupe', JSON.stringify(verbInit).slice(0, 200));
    viaVerb.stdin.end();
    const [verbExit] = await once(viaVerb, 'exit');
    check('`jsonloupe mcp` exits 0 when the client closes stdin', verbExit === 0, `exit ${verbExit}`);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nall checks passed');
