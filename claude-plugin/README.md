# jsonloupe

Ask Claude about JSON files on your computer, however large, and get exact
answers. jsonloupe opens the file where it is, runs the count, comparison or
export there, and returns only the result, so a file far too large to paste
never enters the conversation.

It reads JSON, JSONL and Zstd-compressed files, and keeps every digit of long
ids and decimals: `9007199254740993` stays `9007199254740993`.

## Try it

- "How many records in `~/Downloads/orders.json` have the status FAILED? Break
  them down by region."
- "Which fields in `~/exports/customers.jsonl` are ever empty, and how often?"
- "What changed between `config-old.json` and `config-new.json`? Match the
  entries by `id`."
- "Turn `~/Downloads/invoices.json` into an Excel workbook, with the line items
  on their own sheet."

## What you need

- **Node.js 18 or newer** on your computer, available as `node`. Zstd-compressed
  files need Node.js 22.15 or newer.
- **Claude Code, or Cowork running on your computer.** Chat on the web and on a
  phone cannot start a program on your computer, so the tools do not load there.

For the Claude desktop app, jsonloupe is also a
[desktop extension](https://github.com/priyanshuN/jsonloupe#claude-desktop-extension),
which needs no Node.js.

## What it runs, reads and sends

- **Runs:** one local program, `node server/jsonloupe-mcp.mjs`, which talks to
  Claude over standard input and output. There are no hooks and nothing is
  downloaded or installed.
- **Reads:** only the files whose paths Claude passes to it.
- **Writes:** only the export, workbook or mapping file you ask for, at the path
  Claude passes. It refuses to replace an existing file unless told to.
- **Sends:** nothing. The program makes no network calls and has no telemetry or
  account. Its answers (counts, field names, and the rows or values Claude asked
  for) go to Claude and become part of your conversation.
- **Keeps:** nothing after it exits. Open documents live in memory.

## Tools

| Tool | What it does |
|---|---|
| `load_doc` | Opens a document for several questions |
| `get_schema` | Field names and types, never values |
| `run_query` | Counts, filters, groups, sums and top lists |
| `profile` | Coverage, types, distinct and top values per field |
| `sample` | A few real values |
| `diff_docs` | Compares two documents, matching list entries by id |
| `run_checks` | Judges counts against what you expect: pass, fail or inconclusive |
| `export_result`, `export_csv` | Writes a query's complete result to a file |
| `inspect`, `draft_spec`, `convert` | Turns nested JSON into linked Excel or CSV tables |

## If something goes wrong

- **The tools do not appear:** run `node --version` in a terminal. If the command
  is not found, install Node.js and restart Claude.
- **"no such file":** give the full path, or one that starts with `~/`. A file
  attached to a chat is not on your disk under that name.
- **A count of 0 you do not believe:** ask Claude for the file's fields first. The
  field may have another name.

Questions and bugs: [GitHub issues](https://github.com/priyanshuN/jsonloupe/issues).
Security reports: security@jsonloupe.dev.

## Source

The files in `server/` are built, unminified, from
[github.com/priyanshuN/jsonloupe](https://github.com/priyanshuN/jsonloupe), where
the tests and the build script are. `npm ci && node scripts/build-plugin.mjs`
produces this folder. MIT licensed; bundled libraries are listed in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
