import {
  LosslessNumber,
  isLosslessNumber,
  parse,
  stringify
} from "./shared-YOTTNXYT.js";

// src/convert/spec.ts
var IDENT = /^[^.^${}[\]]+$/;
var QUOTED_HINT = 'a quoted field name is a JSON string in brackets, like `["user.id"]`';
function isBare(name) {
  return IDENT.test(name) && name !== "*";
}
function readQuoted(s) {
  if (!s.startsWith('["')) return null;
  let i = 2;
  while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1;
  if (s[i + 1] !== "]") return null;
  try {
    return { name: JSON.parse(s.slice(1, i + 1)), len: i + 2 };
  } catch {
    return null;
  }
}
function joinPath(prefix, name) {
  if (!isBare(name)) return `${prefix}[${JSON.stringify(name)}]`;
  return prefix ? `${prefix}.${name}` : name;
}
function parseAnchor(s) {
  if (typeof s !== "string" || !s.startsWith("$")) return { ok: false, error: "anchor must start with `$`" };
  let rest = s.slice(1);
  const segs = [];
  while (rest.length) {
    if (rest.startsWith("[]")) {
      segs.push({ kind: "array" });
      rest = rest.slice(2);
    } else if (rest.startsWith("{}")) {
      segs.push({ kind: "map" });
      rest = rest.slice(2);
    } else if (rest.startsWith(".")) {
      const m = /^\.([^.[{]+)/.exec(rest);
      if (!m) return { ok: false, error: "expected a field name after `.`" };
      if (m[1] === "*") return { ok: false, error: "wildcards and recursive descent are not supported" };
      if (!IDENT.test(m[1])) return { ok: false, error: `invalid field name \`${m[1]}\`` };
      segs.push({ kind: "key", name: m[1] });
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('["')) {
      const q = readQuoted(rest);
      if (!q) return { ok: false, error: QUOTED_HINT };
      segs.push({ kind: "key", name: q.name });
      rest = rest.slice(q.len);
    } else if (/^\[\d/.test(rest)) {
      return { ok: false, error: "explicit indexes are not supported \u2014 use `[]` to iterate" };
    } else if (rest.startsWith("*") || rest.startsWith("..")) {
      return { ok: false, error: "wildcards and recursive descent are not supported" };
    } else {
      return { ok: false, error: `unexpected \`${rest[0]}\`` };
    }
  }
  return { ok: true, value: segs };
}
function anchorDepth(segs) {
  return segs.filter((s) => s.kind !== "key").length;
}
function parseFrom(s) {
  if (typeof s !== "string" || !s.length) return { ok: false, error: "empty path" };
  if (s.startsWith("$")) return { ok: false, error: "a column path is relative to the anchor \u2014 drop the `$.`" };
  let rest = s;
  let up = 0;
  const m = /^(\^+)\.?/.exec(rest);
  if (m) {
    up = m[1].length;
    if (up > 2) return { ok: false, error: "at most two levels (`^^`) may be climbed" };
    rest = rest.slice(m[0].length);
  }
  const segs = [];
  while (rest.length) {
    const q = readQuoted(rest);
    if (q) {
      segs.push({ kind: "key", name: q.name });
      rest = rest.slice(q.len);
    } else {
      const end = rest.search(/\.|\["/);
      const raw = end === -1 ? rest : rest.slice(0, end);
      if (!raw && rest.startsWith('["')) return { ok: false, error: QUOTED_HINT };
      if (raw === "{key}") {
        segs.push({ kind: "mapKey" });
      } else if (raw.includes("[]") || raw.includes("{}")) {
        return { ok: false, error: "`[]` and `{}` are anchor-only \u2014 a column yields one value" };
      } else if (raw === "*") {
        return { ok: false, error: "wildcards and recursive descent are not supported" };
      } else if (!IDENT.test(raw)) {
        return { ok: false, error: `invalid field name \`${raw}\`` };
      } else {
        segs.push({ kind: "key", name: raw });
      }
      rest = rest.slice(raw.length);
    }
    if (!rest.length) break;
    if (rest.startsWith(".")) {
      rest = rest.slice(1);
      if (!rest.length) return { ok: false, error: "invalid field name ``" };
    } else if (!rest.startsWith('["')) {
      return { ok: false, error: `unexpected \`${rest[0]}\`` };
    }
  }
  const keyAt = segs.findIndex((x) => x.kind === "mapKey");
  if (keyAt !== -1 && keyAt !== segs.length - 1) {
    return { ok: false, error: "`{key}` is a value, so it must come last" };
  }
  if (!up && !segs.length) return { ok: false, error: "empty path" };
  return { ok: true, value: { up, segs } };
}
function isAnchorPrefix(outer, inner) {
  if (outer.length >= inner.length) return false;
  return outer.every((s, i) => s.kind === inner[i].kind && (s.kind !== "key" || s.name === inner[i].name));
}
function formatAnchor(segs) {
  const key = (name) => isBare(name) ? "." + name : `[${JSON.stringify(name)}]`;
  return "$" + segs.map((s) => s.kind === "key" ? key(s.name) : s.kind === "array" ? "[]" : "{}").join("");
}
function pathLabel(path) {
  const f = parseFrom(path);
  if (!f.ok || f.value.up) return path;
  return f.value.segs.map((s) => s.kind === "key" ? s.name : "{key}").join(".");
}

// src/lossless.ts
var numberParser = (v) => {
  const f = parseFloat(v);
  return String(f) === v ? f : new LosslessNumber(v);
};
var keepLastDuplicate = ({ newValue }) => newValue;
function lparse(text, parseNumber = numberParser) {
  const value = parse(text, void 0, { parseNumber, onDuplicateKey: keepLastDuplicate });
  return mayNameProto(text) ? restoreProtoMembers(value, JSON.parse(text)) : value;
}
function mayNameProto(text) {
  return text.includes('"__proto__"') || text.includes("\\u00") && /\\u00(?:5[fF]|6[fF]|7[024])/.test(text);
}
function restoreProtoMembers(value, plain) {
  if (plain === null || typeof plain !== "object") return value;
  if (Array.isArray(plain)) {
    const array = value;
    for (let i = 0; i < plain.length; i++) array[i] = restoreProtoMembers(array[i], plain[i]);
    return array;
  }
  const object = value;
  const source = plain;
  const prototype = Object.getPrototypeOf(object);
  return Object.fromEntries(
    Object.keys(source).map((key) => {
      const member = key !== "__proto__" || Object.hasOwn(object, key) ? object[key] : prototype === Object.prototype ? source[key] : prototype;
      return [key, restoreProtoMembers(member, source[key])];
    })
  );
}

// src/csv.ts
var CSV_CAP = 5e7;
var UTF8_BOM = "\uFEFF";
function csvCell(v) {
  if (v === void 0 || v === null) return "";
  if (isLosslessNumber(v)) return v.toString();
  if (typeof v === "object") return stringify(v) ?? "";
  return String(v);
}
var CSV_FORMULA_LEAD = /^[ \t]*[=+\-@\t\r]/;
var CSV_PLAIN_NUMBER = /^ *[-+]?\d+(\.\d+)?([eE][-+]?\d+)? *$/;
function csvField(s) {
  const safe = CSV_FORMULA_LEAD.test(s) && !CSV_PLAIN_NUMBER.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}
function csvSerialize(cols, rows) {
  let size = 0;
  const lines = [];
  const push = (fields) => {
    const line = fields.map(csvField).join(",");
    size += line.length + 2;
    if (size > CSV_CAP) return false;
    lines.push(line);
    return true;
  };
  if (!push(cols)) return { ok: false, error: "too large for CSV" };
  for (const r of rows) {
    if (!push(r)) return { ok: false, error: "too large for CSV" };
  }
  return { ok: true, text: lines.map((l) => l + "\r\n").join("") };
}

// src/convert/coerce.ts
var MAX_HOURS = 168;
var MAX_MINUTES = 7 * 24 * 60;
function isScalar(v) {
  if (v === null || v === void 0) return true;
  if (isLosslessNumber(v)) return true;
  return typeof v !== "object";
}
function toNum(v) {
  if (isLosslessNumber(v)) {
    const n = parseFloat(v.toString());
    return Number.isFinite(n) ? n : null;
  }
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
var PLAIN_DECIMAL = /^-?(0|[1-9]\d{0,14})(\.\d{1,10})?$/;
function exactAsDouble(text) {
  if (!PLAIN_DECIMAL.test(text)) return false;
  return text.replace(/^-/, "").replace(".", "").replace(/^0+/, "").length <= 15;
}
function textCell(text) {
  return { text, kind: "text" };
}
function numberOrText(text) {
  return exactAsDouble(text) ? { text, kind: "number" } : { text, kind: "text" };
}
function cellText(v, arrayJoin) {
  if (Array.isArray(v) && v.every(isScalar)) return textCell(v.map(csvCell).join(arrayJoin));
  const text = csvCell(v);
  if (isLosslessNumber(v) || typeof v === "number") return numberOrText(text);
  return textCell(text);
}
var TOKENS = ["yyyy", "MM", "dd", "HH", "mm", "ss"];
var EPOCH_TOKENS = ["minutesOfDay", "epochMillis", "epochSeconds"];
function isEpochToken(s) {
  return EPOCH_TOKENS.includes(s);
}
var compiledCache = /* @__PURE__ */ new Map();
function compileFormat(fmt) {
  const cached = compiledCache.get(fmt);
  if (cached !== void 0) return cached;
  const order2 = [];
  let re = "";
  let i = 0;
  while (i < fmt.length) {
    const tok = TOKENS.find((t) => fmt.startsWith(t, i));
    if (tok) {
      order2.push(tok);
      re += tok === "yyyy" ? "(\\d{4})" : "(\\d{1,2})";
      i += tok.length;
    } else {
      re += fmt[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i++;
    }
  }
  const out = order2.length ? { re: new RegExp("^\\s*" + re + "\\s*$"), order: order2 } : null;
  compiledCache.set(fmt, out);
  return out;
}
function needsBaseDate(parse2) {
  if (isEpochToken(parse2)) return parse2 === "minutesOfDay";
  const c = compileFormat(parse2);
  return !c || !c.order.includes("yyyy");
}
function outNeedsDate(out) {
  if (isEpochToken(out)) return out !== "minutesOfDay";
  const c = compileFormat(out);
  return c ? c.order.some((t) => t === "yyyy" || t === "MM" || t === "dd") : false;
}
function parseBaseDate(v) {
  if (v === null || v === void 0) return null;
  const s = String(isLosslessNumber(v) ? v.toString() : v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? { y: +m[1], mo: +m[2], d: +m[3] } : null;
}
function today(now = /* @__PURE__ */ new Date()) {
  return { y: now.getFullYear(), mo: now.getMonth() + 1, d: now.getDate() };
}
function parseNaive(v, parse2) {
  if (v === null || v === void 0) return null;
  if (isEpochToken(parse2)) {
    const n = toNum(v);
    if (n === null) return null;
    if (parse2 === "minutesOfDay") {
      if (n < 0 || n > MAX_MINUTES) return null;
      const m2 = Math.round(n);
      return {
        y: null,
        mo: null,
        d: null,
        dayOffset: Math.floor(m2 / (24 * 60)),
        h: Math.floor(m2 % (24 * 60) / 60),
        mi: m2 % 60,
        s: 0
      };
    }
    const ms = parse2 === "epochSeconds" ? n * 1e3 : n;
    const dt = new Date(ms);
    if (!Number.isFinite(dt.getTime())) return null;
    return {
      y: dt.getUTCFullYear(),
      mo: dt.getUTCMonth() + 1,
      d: dt.getUTCDate(),
      h: dt.getUTCHours(),
      mi: dt.getUTCMinutes(),
      s: dt.getUTCSeconds(),
      dayOffset: 0
    };
  }
  const c = compileFormat(parse2);
  if (!c) return null;
  const m = c.re.exec(String(isLosslessNumber(v) ? v.toString() : v));
  if (!m) return null;
  const got = {};
  c.order.forEach((t, i) => got[t] = +m[i + 1]);
  const hours = got.HH ?? 0;
  const naive = {
    y: got.yyyy ?? null,
    mo: got.MM ?? null,
    d: got.dd ?? null,
    dayOffset: Math.floor(hours / 24),
    h: hours % 24,
    mi: got.mm ?? 0,
    s: got.ss ?? 0
  };
  if (naive.mo !== null && (naive.mo < 1 || naive.mo > 12)) return null;
  if (naive.d !== null && (naive.d < 1 || naive.d > 31)) return null;
  if (hours >= MAX_HOURS || naive.mi > 59 || naive.s > 59) return null;
  if (naive.dayOffset > 0 && naive.y !== null) return null;
  return naive;
}
var pad = (n, w = 2) => String(n).padStart(w, "0");
function applyOffset(n) {
  if (!n.dayOffset || n.y === null || n.mo === null || n.d === null) return n;
  const dt = new Date(Date.UTC(n.y, n.mo - 1, n.d + n.dayOffset));
  return { ...n, y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), dayOffset: 0 };
}
function renderNaive(raw, out) {
  const n = applyOffset(raw);
  const hh = n.h + n.dayOffset * 24;
  if (isEpochToken(out)) {
    if (out === "minutesOfDay") return String(hh * 60 + n.mi);
    if (n.y === null || n.mo === null || n.d === null) return null;
    const ms = Date.UTC(n.y, n.mo - 1, n.d, n.h, n.mi, n.s);
    return String(out === "epochSeconds" ? Math.floor(ms / 1e3) : ms);
  }
  let s = "";
  let i = 0;
  while (i < out.length) {
    const tok = TOKENS.find((t) => out.startsWith(t, i));
    if (!tok) {
      s += out[i];
      i++;
      continue;
    }
    if (tok === "yyyy") {
      if (n.y === null) return null;
      s += pad(n.y, 4);
    } else if (tok === "MM") {
      if (n.mo === null) return null;
      s += pad(n.mo);
    } else if (tok === "dd") {
      if (n.d === null) return null;
      s += pad(n.d);
    } else if (tok === "HH") s += pad(hh);
    else if (tok === "mm") s += pad(n.mi);
    else s += pad(n.s);
    i += tok.length;
  }
  return s;
}
function datetimeCell(text, out) {
  return isEpochToken(out) ? numberOrText(text) : { text, kind: "datetime" };
}
var LABELLED = /lat\s*[:=]?\s*(-?\d+(?:\.\d+)?)[^\d\-]+(?:lng|lon|long)\s*[:=]?\s*(-?\d+(?:\.\d+)?)/i;
var PAIR = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;
function parseGeo(v, form) {
  if (v === null || v === void 0) return null;
  if (Array.isArray(v)) {
    if (form && form !== "geojson") return null;
    if (v.length !== 2) return null;
    const a = toNum(v[0]);
    const b = toNum(v[1]);
    if (a === null || b === null) return null;
    return order(a, b, true);
  }
  const s = String(isLosslessNumber(v) ? v.toString() : v);
  if (form !== "pair") {
    const m2 = LABELLED.exec(s);
    if (m2) return order(+m2[1], +m2[2], false);
    if (form === "labelled") return null;
  }
  const m = PAIR.exec(s);
  if (m) return order(+m[1], +m[2], false);
  return null;
}
function geoCell(part) {
  return numberOrText(String(part));
}
function order(a, b, lngFirst) {
  let [lat, lng] = lngFirst ? [b, a] : [a, b];
  if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) [lat, lng] = [lng, lat];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

// src/convert/validate.ts
var ROOT_KEYS = ["specVersion", "source", "tables", "output"];
var SOURCE_KEYS = ["format"];
var OUTPUT_KEYS = ["format", "onMissing", "arrayJoin"];
var TABLE_KEYS = ["name", "anchor", "parent", "columns"];
var PARENT_KEYS = ["table", "key", "as"];
var COLUMN_KEYS = [
  "name",
  "from",
  "const",
  "onMissing",
  "skipRowIfMissing",
  "type",
  "parse",
  "baseDate",
  "out",
  "part",
  "form",
  "question"
];
var SOURCE_FORMATS = ["json", "jsonl", "csv"];
var OUTPUT_FORMATS = ["xlsx", "csv"];
var GEO_FORMS = ["pair", "labelled", "geojson"];
function isRecord(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function near(word, known) {
  let best;
  let bestD = 3;
  for (const k of known) {
    const d = distance(word.toLowerCase(), k.toLowerCase());
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}
function distance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}
function validateSpec(spec, inspection) {
  const errors = [];
  const err = (code, at, message, hint) => errors.push({ code, at, message, hint });
  if (!isRecord(spec)) {
    return { ok: false, errors: [{ code: "E_MISSING_KEY", at: "$", message: "this file is not a saved mapping" }] };
  }
  unknownKeys(spec, ROOT_KEYS, "", err);
  if (spec.specVersion !== 1) {
    err(
      "E_SPEC_VERSION",
      "specVersion",
      `this mapping was saved by a different version of the tool \u2014 it says version \`${String(spec.specVersion)}\`, and this one reads version 1`
    );
  }
  if (!isRecord(spec.source)) err("E_MISSING_KEY", "source", "this mapping does not say what kind of file it reads");
  else {
    unknownKeys(spec.source, SOURCE_KEYS, "source", err);
    if (!SOURCE_FORMATS.includes(String(spec.source.format))) {
      err("E_MISSING_KEY", "source.format", `the kind of file to read must be ${orList(SOURCE_FORMATS)}`);
    }
  }
  if (!isRecord(spec.output)) err("E_MISSING_KEY", "output", "this mapping does not say what kind of file it makes");
  else {
    unknownKeys(spec.output, OUTPUT_KEYS, "output", err);
    if (!OUTPUT_FORMATS.includes(String(spec.output.format))) {
      err("E_MISSING_KEY", "output.format", `the kind of file to make must be ${orList(OUTPUT_FORMATS)}`);
    }
    checkMissingDefault(spec.output.onMissing, "output.onMissing", err);
  }
  if (!Array.isArray(spec.tables) || !spec.tables.length) {
    err("E_MISSING_KEY", "tables", "this mapping has no tables in it, so there is nothing to make");
    return errors.length ? { ok: false, errors } : { ok: true };
  }
  const anchors = /* @__PURE__ */ new Map();
  const names = /* @__PURE__ */ new Map();
  spec.tables.forEach((t, ti) => {
    const at = `tables[${ti}]`;
    if (!isRecord(t)) {
      err("E_MISSING_KEY", at, "this table is not written the way the tool expects");
      return;
    }
    unknownKeys(t, TABLE_KEYS, at, err);
    const name = String(t.name ?? "");
    const taken = names.get(name.toLowerCase());
    if (!name) err("E_MISSING_KEY", `${at}.name`, "every table needs a name \u2014 it becomes the name of the sheet or file");
    else if (taken === name) {
      err("E_DUP_TABLE", `${at}.name`, `another table is already called \`${name}\` \u2014 give each table its own name`);
    } else if (taken !== void 0) {
      err(
        "E_DUP_TABLE",
        `${at}.name`,
        `this table is called \`${name}\` and another is called \`${taken}\` \u2014 a spreadsheet reads those as the same name, so one of them has to change`
      );
    } else names.set(name.toLowerCase(), name);
    const anchor = String(t.anchor ?? "");
    const a = parseAnchor(anchor);
    if (!a.ok) {
      err("E_BAD_PATH", `${at}.anchor`, `this table's rows come from \`${anchor}\`, which this tool cannot follow${because(a.error)}`);
      return;
    }
    anchors.set(name, a.value);
    const depth = anchorDepth(a.value);
    if (!depth) {
      err(
        "E_BAD_PATH",
        `${at}.anchor`,
        `\`${anchor}\` is a single value in the file, not a list of records \u2014 a table is made from a list`
      );
    }
    if (!Array.isArray(t.columns) || !t.columns.length) {
      err("E_MISSING_KEY", `${at}.columns`, "a table needs at least one column");
    } else {
      const cols = /* @__PURE__ */ new Set();
      t.columns.forEach((c, ci) => {
        validateColumn(c, `${at}.columns[${ci}]`, a.value, depth, cols, err);
      });
    }
  });
  spec.tables.forEach((t, ti) => {
    if (!isRecord(t) || t.parent === void 0) return;
    const at = `tables[${ti}].parent`;
    if (!isRecord(t.parent)) {
      err("E_MISSING_KEY", at, "the link back to the table these rows sit inside is not written the way the tool expects");
      return;
    }
    unknownKeys(t.parent, PARENT_KEYS, at, err);
    for (const k of PARENT_KEYS) {
      if (!t.parent[k]) err("E_MISSING_KEY", `${at}.${k}`, PARENT_MISSING[k]);
    }
    const outer = anchors.get(String(t.parent.table));
    const inner = anchors.get(String(t.name));
    if (!outer) {
      err(
        "E_PARENT_UNKNOWN",
        `${at}.table`,
        `these rows are linked to a table called \`${String(t.parent.table)}\`, and there is no table by that name`,
        near(String(t.parent.table), [...anchors.keys()])
      );
    } else if (inner && !isAnchorPrefix(outer, inner)) {
      err(
        "E_PARENT_NOT_ANCESTOR",
        `${at}.table`,
        `\`${String(t.name)}\` does not sit inside \`${String(t.parent.table)}\` in this file, so there is nothing to carry across from it`
      );
    }
  });
  if (inspection) checkPaths(spec, inspection, err);
  return errors.length ? { ok: false, errors } : { ok: true };
}
function orList(items) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}
function levels(n) {
  return `${n} level${n === 1 ? "" : "s"}`;
}
var PARENT_MISSING = {
  table: "this link does not say which table these rows sit inside",
  key: "this link does not say which value of the outer table to carry onto each row",
  as: "this link does not say what the carried-across column should be called"
};
function because(reason) {
  const plain = PATH_REASONS.find(([re]) => re.test(reason));
  return plain ? ` \u2014 ${reason.replace(plain[0], plain[1])}` : "";
}
var PATH_REASONS = [
  [/^anchor must start with `\$`$/, "it has to start with `$`, as in `$.orders[]`"],
  [/^expected a field name after `\.`$/, "every `.` has to be followed by a field name"],
  [/^wildcards and recursive descent are not supported$/, "`*` and `..` mean nothing here \u2014 name each field in full"],
  [/^invalid field name `(.+)`$/, "`$1` cannot be used as a field name"],
  [/^explicit indexes are not supported — use `\[\]` to iterate$/, "write `[]` to take every row, rather than picking one position"],
  [/^unexpected `(.+)`$/, "the `$1` does not belong there"],
  [/^empty path$/, "it is empty"],
  [/^a column path is relative to the anchor — drop the `\$\.`$/, "a column starts from its own table, so drop the `$.`"],
  [/^at most two levels \(`\^\^`\) may be climbed$/, "a column can reach at most two levels further out"],
  [/^`\[\]` and `\{\}` are anchor-only — a column yields one value$/, "`[]` and `{}` make rows, and a column holds a single value"],
  [/^`\{key\}` is a value, so it must come last$/, "the name a row is filed under has to come last"]
];
function unknownKeys(obj, known, prefix, err) {
  for (const k of Object.keys(obj)) {
    if (known.includes(k)) continue;
    const at = prefix ? `${prefix}.${k}` : k;
    err("E_UNKNOWN_KEY", at, `\`${k}\` is not a setting this tool knows about`, near(k, known));
  }
}
function checkMissingDefault(v, at, err) {
  if (v === void 0 || v === null || typeof v === "string") return;
  const typed = JSON.stringify(v);
  err("E_TYPE_PARAM", at, typeof v === "number" || typeof v === "boolean" ? `what to write where a value is missing has to be text \u2014 put the \`${typed}\` in quotes, as "${typed}"` : "what to write where a value is missing has to be text");
}
function validateColumn(c, at, anchor, depth, seen, err) {
  if (!isRecord(c)) {
    err("E_MISSING_KEY", at, "this column is not written the way the tool expects");
    return;
  }
  unknownKeys(c, COLUMN_KEYS, at, err);
  const name = String(c.name ?? "");
  if (!name) err("E_MISSING_KEY", `${at}.name`, "every column needs a name \u2014 it becomes the heading");
  else if (seen.has(name)) {
    err("E_DUP_COLUMN", `${at}.name`, `this table already has a column called \`${name}\` \u2014 give each one its own heading`);
  } else seen.add(name);
  const hasFrom = c.from !== void 0;
  const hasConst = c.const !== void 0;
  if (hasFrom && hasConst) {
    err("E_COLUMN_SOURCE", at, "this column both reads from the file and holds a fixed value \u2014 it can only do one");
  } else if (!hasFrom && !hasConst) {
    err("E_COLUMN_SOURCE", at, "this column has nothing to fill it \u2014 point it at a field in the file, or give it a fixed value");
  }
  if (hasFrom) {
    const from = String(c.from);
    const f = parseFrom(from);
    if (!f.ok) {
      err("E_BAD_PATH", `${at}.from`, `this column reads \`${from}\`, which this tool cannot follow${because(f.error)}`);
    } else {
      if (f.value.up > depth) {
        err(
          "E_ANCESTOR_DEPTH",
          `${at}.from`,
          `\`${from}\` reaches ${levels(f.value.up)} further out than this table sits, and it is only ${levels(depth)} in`
        );
      } else if (f.value.segs.some((s) => s.kind === "mapKey")) {
        const level = depth - f.value.up;
        if (level === 0) {
          err("E_BAD_PATH", `${at}.from`, "`{key}` reads the name a row is filed under, and the top of the file is not filed under one");
        } else {
          const seg = collectionSegs(anchor)[level - 1];
          if (seg.kind !== "map") {
            err(
              "E_BAD_PATH",
              `${at}.from`,
              "`{key}` reads the name a row is filed under, and these rows come from a plain list, which has none"
            );
          }
        }
      }
    }
  }
  if (c.skipRowIfMissing !== void 0 && typeof c.skipRowIfMissing !== "boolean") {
    err("E_TYPE_PARAM", `${at}.skipRowIfMissing`, "whether to drop rows with nothing in this column must be true or false");
  }
  checkMissingDefault(c.onMissing, `${at}.onMissing`, err);
  if (c.type === void 0) {
    for (const k of ["parse", "baseDate", "out"]) {
      if (c[k] !== void 0) err("E_TYPE_PARAM", `${at}.${k}`, `\`${k}\` only applies to a date column, and this column is plain text`);
    }
    for (const k of ["part", "form"]) {
      if (c[k] !== void 0) {
        err("E_TYPE_PARAM", `${at}.${k}`, `\`${k}\` only applies to a latitude or longitude column, and this column is plain text`);
      }
    }
    return;
  }
  if (c.type === "datetime") {
    const parse2 = String(c.parse ?? "");
    if (!parse2) err("E_MISSING_KEY", `${at}.parse`, "a date column has to say how the date is written in the file");
    else if (!EPOCH_TOKENS.includes(parse2) && !compileFormat(parse2)) {
      err(
        "E_TYPE_PARAM",
        `${at}.parse`,
        `\`${parse2}\` does not describe a date or a time \u2014 write it with yyyy MM dd HH mm ss, or use ${EPOCH_TOKENS.join(" / ")}`
      );
    }
    const out = String(c.out ?? "");
    if (!out) err("E_MISSING_KEY", `${at}.out`, "a date column has to say how the date should be written in the spreadsheet");
    else if (!EPOCH_TOKENS.includes(out) && !compileFormat(out)) {
      err("E_TYPE_PARAM", `${at}.out`, `\`${out}\` does not describe a date or a time \u2014 write it with yyyy MM dd HH mm ss`);
    }
    if (parse2 && needsBaseDate(parse2) && outNeedsDate(out)) {
      if (c.baseDate === void 0) {
        err(
          "E_MISSING_KEY",
          `${at}.baseDate`,
          `\`${parse2}\` is a time of day with no day attached, and \`${out}\` writes one \u2014 this column has to say which day these times belong to`
        );
      } else {
        const b = String(c.baseDate);
        if (b !== "today" && !parseBaseDate(b)) {
          const f = parseFrom(b);
          if (!f.ok) {
            err(
              "E_BAD_PATH",
              `${at}.baseDate`,
              `the day these times belong to has to be \`today\`, a date such as 2026-08-01, or a field in the file that holds one \u2014 \`${b}\` is none of those`
            );
          } else if (f.value.up > depth) {
            err(
              "E_ANCESTOR_DEPTH",
              `${at}.baseDate`,
              `\`${b}\` reaches ${levels(f.value.up)} further out than this table sits, and it is only ${levels(depth)} in`
            );
          }
        }
      }
    } else if (c.baseDate !== void 0) {
      err(
        "E_TYPE_PARAM",
        `${at}.baseDate`,
        needsBaseDate(parse2) ? `\`${out}\` does not write a day, so the day these times belong to has nothing to do here \u2014 remove it` : `\`${parse2}\` already carries its own day, so this column does not need one set for it \u2014 remove it`
      );
    }
    for (const k of ["part", "form"]) {
      if (c[k] !== void 0) {
        err("E_TYPE_PARAM", `${at}.${k}`, `\`${k}\` belongs to a latitude or longitude column, not a date one`);
      }
    }
    return;
  }
  if (c.type === "geo") {
    if (c.part !== "lat" && c.part !== "lng") {
      err("E_TYPE_PARAM", `${at}.part`, 'this column has to say whether it takes the latitude ("lat") or the longitude ("lng")');
    }
    if (c.form !== void 0 && !GEO_FORMS.includes(String(c.form))) {
      err(
        "E_TYPE_PARAM",
        `${at}.form`,
        `how the coordinate is written in the file must be ${orList(GEO_FORMS)} \u2014 \`${String(c.form)}\` is none of those`,
        near(String(c.form), GEO_FORMS)
      );
    }
    for (const k of ["parse", "baseDate", "out"]) {
      if (c[k] !== void 0) {
        err("E_TYPE_PARAM", `${at}.${k}`, `\`${k}\` belongs to a date column, not a latitude or longitude one`);
      }
    }
    return;
  }
  err(
    "E_TYPE_PARAM",
    `${at}.type`,
    `this tool cannot read a column as \`${String(c.type)}\` \u2014 a column is plain text unless it is a date, a latitude or a longitude`,
    near(String(c.type), ["datetime", "geo"])
  );
}
function collectionSegs(anchor) {
  return anchor.filter((s) => s.kind !== "key");
}
function checkPaths(spec, inspection, err) {
  const byAnchor = new Map(inspection.tables.map((t) => [t.anchor, t]));
  spec.tables.forEach((t, ti) => {
    const a = parseAnchor(t.anchor);
    if (!a.ok) return;
    const det = byAnchor.get(formatAnchor(a.value));
    if (!det) {
      err(
        "E_PATH_NOT_FOUND",
        `tables[${ti}].anchor`,
        `this table's rows are not in this file \u2014 nothing was found at \`${t.anchor}\``,
        near(t.anchor, [...byAnchor.keys()])
      );
      return;
    }
    const depth = anchorDepth(a.value);
    t.columns.forEach((c, ci) => {
      if (c.from === void 0) return;
      const f = parseFrom(c.from);
      if (!f.ok) return;
      if (f.value.segs.some((s) => s.kind === "mapKey")) return;
      const level = depth - f.value.up;
      const target = f.value.up === 0 ? det : byAnchor.get(ancestorAnchorOf(t.anchor, level));
      if (!target) return;
      const path = f.value.segs.reduce((p, s) => joinPath(p, s.name), "");
      if (!target.fields.some((fd) => fd.path === path)) {
        err(
          "E_PATH_NOT_FOUND",
          `tables[${ti}].columns[${ci}].from`,
          `nothing called \`${c.from}\` was found anywhere in this file`,
          near(path, target.fields.map((fd) => fd.path))
        );
      }
    });
  });
}
function ancestorAnchorOf(anchor, level) {
  const a = parseAnchor(anchor);
  if (!a.ok) return anchor;
  const out = [];
  let seen = 0;
  for (const s of a.value) {
    if (seen === level) break;
    out.push(s);
    if (s.kind !== "key") seen++;
  }
  return formatAnchor(out);
}

// src/convert/engine.ts
var SpecInvalid = class extends Error {
  constructor(errors) {
    super(`spec is invalid: ${errors.length} error(s) \u2014 ${errors[0]?.message ?? ""}`);
    this.errors = errors;
    this.name = "SpecInvalid";
  }
  errors;
};
function isRecord2(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !isLosslessNumber(v);
}
function loadSource(input) {
  if ("doc" in input) return input.doc;
  const fmt = input.format ?? "json";
  if (fmt === "csv") return parseCsv(input.text);
  if (fmt === "jsonl") {
    return input.text.split(/\r?\n/).filter((l) => l.trim().length).map((l) => lparse(l));
  }
  return lparse(input.text);
}
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const push = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    push();
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
    } else if (c === '"' && field === "") {
      quoted = true;
      i++;
    } else if (c === ",") {
      push();
      i++;
    } else if (c === "\r") {
      i++;
    } else if (c === "\n") {
      endRow();
      i++;
    } else {
      field += c;
      i++;
    }
  }
  if (field.length || row.length) endRow();
  if (!rows.length) return [];
  const header = rows[0];
  return rows.slice(1).map((r) => {
    const o = {};
    header.forEach((h, j) => o[h] = r[j] ?? "");
    return o;
  });
}
function* iterateRows(root, segs) {
  yield* walk(root, segs, 0, [{ value: root, key: null }]);
}
function* walk(node, segs, i, frames) {
  if (i === segs.length) {
    yield frames;
    return;
  }
  const s = segs[i];
  if (s.kind === "key") {
    if (!isRecord2(node)) return;
    yield* walk(node[s.name], segs, i + 1, frames);
  } else if (s.kind === "array") {
    if (!Array.isArray(node)) return;
    for (let j = 0; j < node.length; j++) {
      yield* walk(node[j], segs, i + 1, [...frames, { value: node[j], key: j }]);
    }
  } else {
    if (!isRecord2(node)) return;
    for (const [k, v] of Object.entries(node)) {
      yield* walk(v, segs, i + 1, [...frames, { value: v, key: k }]);
    }
  }
}
function resolveFrom(frames, p) {
  const base = frames[frames.length - 1 - p.up];
  if (!base) return void 0;
  let cur = base.value;
  for (const seg of p.segs) {
    if (seg.kind === "mapKey") return base.key === null ? void 0 : base.key;
    if (!isRecord2(cur)) return void 0;
    cur = cur[seg.name];
  }
  return cur;
}
function compile(spec) {
  const byName = new Map(spec.tables.map((t) => [t.name, t]));
  return spec.tables.map((t) => {
    const a = parseAnchor(t.anchor);
    if (!a.ok) throw new Error(`unreachable: validated anchor failed to parse (${t.anchor})`);
    let parentLevel = null;
    if (t.parent) {
      const p = byName.get(t.parent.table);
      const pa = p ? parseAnchor(p.anchor) : null;
      if (pa?.ok) parentLevel = anchorDepth(pa.value);
    }
    return {
      spec: t,
      segs: a.value,
      parentLevel,
      columns: t.columns.map((c) => {
        const from = c.from !== void 0 ? parseFrom(c.from) : null;
        const bd = c.type === "datetime" && c.baseDate && c.baseDate !== "today" && !parseBaseDate(c.baseDate) ? parseFrom(c.baseDate) : null;
        return {
          name: c.name,
          spec: c,
          from: from?.ok ? from.value : null,
          baseDatePath: bd?.ok ? bd.value : null
        };
      })
    };
  });
}
var Warnings = class {
  map = /* @__PURE__ */ new Map();
  add(table, code, column, sample) {
    const k = `${table}\0${column ?? ""}\0${code}`;
    const w = this.map.get(k);
    if (w) w.count++;
    else this.map.set(k, { table, column, code, count: 1, sample });
  }
  list() {
    return [...this.map.values()];
  }
};
function buildRow(t, frames, parentIndex, onMissing, arrayJoin, now, warn) {
  const cells = [];
  if (t.spec.parent && t.parentLevel !== null) {
    const pf = frames[t.parentLevel];
    let v;
    if (t.spec.parent.key === PARENT_ROW) {
      v = parentIndex?.get(pf?.value);
    } else if (t.spec.parent.key === MAP_KEY) {
      v = pf?.key ?? "";
    } else {
      v = isRecord2(pf?.value) ? pf.value[t.spec.parent.key] : void 0;
    }
    cells.push(v === void 0 || v === null ? textCell(onMissing) : cellText(v, arrayJoin));
  }
  for (const col of t.columns) {
    const c = col.spec;
    const miss = textCell(c.onMissing ?? onMissing);
    if (c.const !== void 0) {
      cells.push(textCell(String(c.const)));
      continue;
    }
    const raw = col.from ? resolveFrom(frames, col.from) : void 0;
    if (raw === void 0 || raw === null || raw === "") {
      if (c.skipRowIfMissing) return null;
      cells.push(miss);
      continue;
    }
    if (c.type === "datetime") {
      const n = parseNaive(raw, c.parse ?? "");
      if (!n) {
        warn.add(t.spec.name, "BAD_DATETIME", c.name, cellText(raw, arrayJoin).text);
        cells.push(miss);
        continue;
      }
      const filled = fillDate(n, c, col, frames, now, t.spec.name, warn);
      const out = renderNaive(filled, c.out ?? "");
      if (out === null) {
        warn.add(t.spec.name, "BAD_DATETIME", c.name, cellText(raw, arrayJoin).text);
        cells.push(miss);
        continue;
      }
      cells.push(datetimeCell(out, c.out ?? ""));
      continue;
    }
    if (c.type === "geo") {
      const g = parseGeo(raw, c.form);
      if (!g) {
        warn.add(t.spec.name, "BAD_GEO", c.name, cellText(raw, arrayJoin).text);
        cells.push(miss);
        continue;
      }
      cells.push(geoCell(c.part === "lat" ? g.lat : g.lng));
      continue;
    }
    cells.push(cellText(raw, arrayJoin));
  }
  return cells;
}
function fillDate(n, c, col, frames, now, table, warn) {
  if (n.y !== null) return n;
  const bd = c.baseDate;
  if (!bd) return n;
  if (bd === "today") return { ...n, ...today(now) };
  const lit = parseBaseDate(bd);
  if (lit) return { ...n, ...lit };
  const v = col.baseDatePath ? resolveFrom(frames, col.baseDatePath) : void 0;
  const got = parseBaseDate(v);
  if (got) return { ...n, ...got };
  warn.add(table, "BAD_BASEDATE", c.name, v === void 0 ? void 0 : String(v));
  return { ...n, ...today(now) };
}
var PARENT_ROW = "_parent_row";
var MAP_KEY = "{key}";
function dropsRow(t, frames) {
  return t.columns.some((col) => {
    if (!col.spec.skipRowIfMissing || col.spec.const !== void 0) return false;
    const raw = col.from ? resolveFrom(frames, col.from) : void 0;
    return raw === void 0 || raw === null || raw === "";
  });
}
function indexParentRows(root, parent) {
  const m = /* @__PURE__ */ new Map();
  let i = 0;
  for (const frames of iterateRows(root, parent.segs)) {
    if (dropsRow(parent, frames)) continue;
    const v = frames[frames.length - 1].value;
    if (!m.has(v)) m.set(v, i);
    i++;
  }
  return m;
}
function columnNames(t) {
  const names = t.columns.map((c) => c.name);
  return t.spec.parent ? [t.spec.parent.as, ...names] : names;
}
function prepare(input, spec, opts) {
  if (!opts.validated) {
    const v = validateSpec(spec, opts.inspection);
    if (!v.ok) throw new SpecInvalid(v.errors);
  }
  const root = loadSource(input);
  const tables = compile(spec);
  const byName = new Map(tables.map((t) => [t.spec.name, t]));
  const parentIndexes = /* @__PURE__ */ new Map();
  for (const t of tables) {
    if (t.spec.parent?.key === PARENT_ROW) {
      const p = byName.get(t.spec.parent.table);
      if (p) parentIndexes.set(t.spec.name, indexParentRows(root, p));
    }
  }
  return {
    root,
    tables,
    parentIndexes,
    onMissing: spec.output.onMissing ?? "",
    arrayJoin: spec.output.arrayJoin ?? "; ",
    now: opts.now ?? /* @__PURE__ */ new Date()
  };
}
async function convert(input, spec, sink, opts = {}) {
  const { root, tables, parentIndexes, onMissing, arrayJoin, now } = prepare(input, spec, opts);
  const warn = new Warnings();
  const report = { tables: [], warnings: [] };
  for (const t of tables) {
    const cols = columnNames(t);
    const writer = await sink.openTable({ name: t.spec.name, columns: cols });
    let rows = 0;
    let skipped = 0;
    const pIdx = parentIndexes.get(t.spec.name) ?? null;
    for (const frames of iterateRows(root, t.segs)) {
      const cells = buildRow(t, frames, pIdx, onMissing, arrayJoin, now, warn);
      if (!cells) {
        skipped++;
        continue;
      }
      await writer.writeRow(cells);
      rows++;
    }
    await writer.close();
    report.tables.push({ name: t.spec.name, rows, skipped });
  }
  await sink.finish?.();
  report.warnings = [...warn.list(), ...sink.outputWarnings?.() ?? []];
  return report;
}
async function preview(input, spec, opts = {}) {
  const limit = opts.rows ?? 20;
  const { root, tables, parentIndexes, onMissing, arrayJoin, now } = prepare(input, spec, opts);
  const warn = new Warnings();
  const out = [];
  for (const t of tables) {
    const rows = [];
    const columns = columnNames(t);
    let total = 0;
    let skipped = 0;
    let widestChars = -1;
    let widestColumn = "";
    const measure = (column, chars) => {
      if (chars > widestChars) {
        widestChars = chars;
        widestColumn = column;
      }
    };
    columns.forEach((c) => measure(c, c.length));
    const pIdx = parentIndexes.get(t.spec.name) ?? null;
    for (const frames of iterateRows(root, t.segs)) {
      const cells = buildRow(t, frames, pIdx, onMissing, arrayJoin, now, warn);
      if (!cells) {
        skipped++;
        continue;
      }
      total++;
      cells.forEach((cell, i) => measure(columns[i] ?? `column ${i + 1}`, cell.text.length));
      if (rows.length < limit) rows.push(cells.map((cell) => cell.text));
    }
    out.push({
      name: t.spec.name,
      columns,
      rows,
      total,
      skipped,
      widest: widestChars < 0 ? null : { column: widestColumn, chars: widestChars }
    });
  }
  return { tables: out, warnings: warn.list() };
}

// src/convert/inspect.ts
var ROW_CAP = 2e3;
var MAX_DEPTH = 6;
var SAMPLES = 5;
function isRecord3(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !isLosslessNumber(v);
}
function isScalarValue(v) {
  return v === null || isLosslessNumber(v) || typeof v !== "object";
}
function inspect(input, source = "json") {
  const root = loadSource(input);
  const tables = [];
  const state = { truncated: false };
  if (isCollectionOfObjects(Array.isArray(root) ? [root] : [])) {
    const items = root.filter(isRecord3);
    const unwrapped = unwrapIdMap(items);
    const segs = unwrapped ? [{ kind: "array" }, { kind: "map" }] : [{ kind: "array" }];
    const rows = unwrapped?.rows ?? items;
    tables.push(makeTable(segs, rows, null, state, unwrapped?.keys ?? []));
    exploreChildren(rows, segs, formatAnchor(segs), tables, state, 1);
  } else if (isRecord3(root)) {
    exploreChildren([root], [], null, tables, state, 1);
  }
  nameTables(tables);
  return { source, tables, truncated: state.truncated };
}
function isCollectionOfObjects(vals) {
  const items = vals.flatMap((v) => Array.isArray(v) ? v : []);
  if (!items.length) return false;
  return items.filter(isRecord3).length / items.length >= 0.8;
}
var ID_KEY = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
function isMapOfObjects(vals) {
  const entries = vals.flatMap((v) => isRecord3(v) ? Object.entries(v) : []);
  if (!entries.length) return false;
  const objs = entries.map(([, v]) => v).filter(isRecord3);
  if (objs.length / entries.length < 0.8) return false;
  if (entries.every(([k]) => ID_KEY.test(k))) return true;
  if (entries.length < 2) return false;
  return homogeneous(objs);
}
function unwrapIdMap(rows) {
  if (!rows.length) return null;
  const keys = [];
  const inner = [];
  for (const r of rows) {
    const entries = Object.entries(r);
    if (!entries.length) return null;
    for (const [k, v] of entries) {
      if (!ID_KEY.test(k) || !isRecord3(v)) return null;
      keys.push(k);
      inner.push(v);
    }
  }
  return { rows: inner, keys };
}
function homogeneous(objs) {
  if (objs.length < 2) return false;
  const first = new Set(Object.keys(objs[0]));
  if (!first.size) return false;
  let shared = 0;
  for (const o of objs.slice(1, 20)) {
    const keys = Object.keys(o);
    if (!keys.length) continue;
    const overlap = keys.filter((k) => first.has(k)).length / Math.max(keys.length, first.size);
    if (overlap >= 0.5) shared++;
  }
  return shared >= Math.min(objs.length - 1, 19) * 0.6;
}
function exploreChildren(instances, anchor, parentAnchor, tables, state, depth) {
  if (depth > MAX_DEPTH) return;
  const keys = /* @__PURE__ */ new Set();
  for (const o of instances.slice(0, 200)) for (const k of Object.keys(o)) keys.add(k);
  for (const k of keys) {
    const vals = instances.map((o) => o[k]).filter((v) => v !== void 0 && v !== null);
    if (!vals.length) continue;
    if (isCollectionOfObjects(vals)) {
      const segs = [...anchor, { kind: "key", name: k }, { kind: "array" }];
      const items = vals.flatMap((v) => Array.isArray(v) ? v : []).filter(isRecord3);
      const unwrapped = unwrapIdMap(items);
      if (unwrapped) segs.push({ kind: "map" });
      const rows = unwrapped?.rows ?? items;
      const t = makeTable(segs, rows, parentAnchor, state, unwrapped?.keys ?? []);
      tables.push(t);
      exploreChildren(rows, segs, t.anchor, tables, state, depth + 1);
    } else if (isMapOfObjects(vals)) {
      const segs = [...anchor, { kind: "key", name: k }, { kind: "map" }];
      const rows = vals.flatMap((v) => isRecord3(v) ? Object.values(v) : []).filter(isRecord3);
      const keys2 = vals.flatMap((v) => isRecord3(v) ? Object.keys(v) : []);
      const t = makeTable(segs, rows, parentAnchor, state, keys2);
      tables.push(t);
      exploreChildren(rows, segs, t.anchor, tables, state, depth + 1);
    } else if (vals.every(isRecord3)) {
      exploreChildren(
        vals,
        [...anchor, { kind: "key", name: k }],
        parentAnchor,
        tables,
        state,
        depth + 1
      );
    }
  }
}
function makeTable(segs, rows, parentAnchor, state, keys = []) {
  if (rows.length > ROW_CAP) state.truncated = true;
  const scanned = rows.slice(0, ROW_CAP);
  return {
    anchor: formatAnchor(segs),
    name: "",
    rows: rows.length,
    isMap: segs[segs.length - 1]?.kind === "map",
    keySamples: keys.slice(0, SAMPLES),
    parentAnchor,
    fields: fieldsOf(scanned)
  };
}
function fieldsOf(rows) {
  const acc = /* @__PURE__ */ new Map();
  const note = (path, v) => {
    let e = acc.get(path);
    if (!e) {
      e = { present: 0, kinds: /* @__PURE__ */ new Set(), samples: [], values: /* @__PURE__ */ new Set() };
      acc.set(path, e);
    }
    e.present++;
    e.kinds.add(kindOf(v));
    if (isScalarValue(v) && v !== null) {
      const s = String(isLosslessNumber(v) ? v.toString() : v);
      if (e.samples.length < SAMPLES && !e.samples.includes(s)) e.samples.push(s);
      if (e.values.size <= rows.length) e.values.add(s);
    }
  };
  const walk2 = (o, prefix, d) => {
    for (const [k, v] of Object.entries(o)) {
      const path = joinPath(prefix, k);
      note(path, v);
      if (isRecord3(v) && d < 3) walk2(v, path, d + 1);
    }
  };
  for (const r of rows) walk2(r, "", 1);
  return [...acc.entries()].map(([path, e]) => {
    const f = {
      path,
      present: e.present,
      kinds: [...e.kinds],
      samples: e.samples,
      unique: e.present === rows.length && e.values.size === rows.length && rows.length > 0
    };
    const s = suggestFor(path, rows, e.samples);
    if (s) f.suggest = s;
    return f;
  });
}
function kindOf(v) {
  if (v === null) return "null";
  if (isLosslessNumber(v)) return "number";
  if (Array.isArray(v)) return v.every(isScalarValue) ? "scalarArray" : "array";
  if (typeof v === "object") return "object";
  if (typeof v === "number") return "number";
  if (typeof v === "boolean") return "bool";
  return "string";
}
var AGREE = 0.9;
var DATE_PATTERNS = [
  { re: /^\d{4}-\d{2}-\d{2}T\d{1,2}:\d{2}:\d{2}$/, parse: "yyyy-MM-ddTHH:mm:ss" },
  { re: /^\d{4}-\d{2}-\d{2}T\d{1,2}:\d{2}$/, parse: "yyyy-MM-ddTHH:mm" },
  { re: /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}:\d{2}$/, parse: "yyyy-MM-dd HH:mm:ss" },
  { re: /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/, parse: "yyyy-MM-dd HH:mm" },
  { re: /^\d{4}-\d{2}-\d{2}$/, parse: "yyyy-MM-dd" },
  { re: /^\d{1,2}:\d{2}:\d{2}$/, parse: "HH:mm:ss" },
  { re: /^\d{1,2}:\d{2}$/, parse: "HH:mm" }
];
var SLASHED = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;
var TIMEISH = /start|end|eta|arriv|departur|slot|pickup|delivery|open|close/i;
function propose(samples, parse2, out) {
  if (agreement(samples, (s) => parseNaive(s, parse2) !== null) < AGREE) return void 0;
  return { type: "datetime", parse: parse2, out, needsBaseDate: needsBaseDate(parse2) && !!compileFormat(parse2) };
}
function suggestFor(path, rows, samples) {
  if (!samples.length) return void 0;
  const nums = samples.map(toNum);
  if (nums.every((n) => n !== null)) {
    const ns = nums;
    if (ns.every((n) => n >= 1e12 && n <= 2e12)) {
      return { type: "datetime", parse: "epochMillis", out: "yyyy-MM-dd HH:mm:ss", needsBaseDate: false };
    }
    if (ns.every((n) => n >= 1e9 && n <= 2e9)) {
      return { type: "datetime", parse: "epochSeconds", out: "yyyy-MM-dd HH:mm:ss", needsBaseDate: false };
    }
    if (TIMEISH.test(path) && samples.length >= 2 && ns.some((n) => n > 0) && ns.every((n) => Number.isInteger(n) && n >= 0 && n <= 1439)) {
      return { type: "datetime", parse: "minutesOfDay", out: "yyyy-MM-dd HH:mm:ss", needsBaseDate: true };
    }
    return void 0;
  }
  for (const { re, parse: parse2 } of DATE_PATTERNS) {
    if (agreement(samples, (s) => re.test(s)) < AGREE) continue;
    const proposed = propose(samples, parse2, "yyyy-MM-dd HH:mm:ss");
    if (proposed) return proposed;
  }
  if (agreement(samples, (s) => SLASHED.test(s)) >= AGREE) {
    const all = allValues(rows, path).filter((s) => SLASHED.test(s));
    let firstOver12 = false;
    let secondOver12 = false;
    for (const s of all) {
      const m = SLASHED.exec(s);
      if (+m[1] > 12) firstOver12 = true;
      if (+m[2] > 12) secondOver12 = true;
    }
    if (firstOver12 && secondOver12) return { ambiguous: "dayMonth" };
    if (firstOver12) return propose(samples, "dd/MM/yyyy", "yyyy-MM-dd HH:mm:ss");
    if (secondOver12) return propose(samples, "MM/dd/yyyy", "yyyy-MM-dd HH:mm:ss");
    return { ambiguous: "dayMonth" };
  }
  if (agreement(samples, (s) => /lat/i.test(s) && /lng|lon/i.test(s)) >= AGREE) {
    return { type: "geo", form: "labelled" };
  }
  if (agreement(samples, (s) => parseGeo(s, "pair") !== null) >= AGREE) {
    return { type: "geo", form: "pair" };
  }
  return void 0;
}
function agreement(samples, p) {
  return samples.filter(p).length / samples.length;
}
function allValues(rows, path) {
  const f = parseFrom(path);
  const segs = f.ok ? f.value.segs.flatMap((s) => s.kind === "key" ? [s.name] : []) : [];
  const out = [];
  for (const r of rows) {
    let cur = r;
    for (const s of segs) {
      if (!isRecord3(cur)) {
        cur = void 0;
        break;
      }
      cur = cur[s];
    }
    if (cur !== void 0 && cur !== null && isScalarValue(cur)) {
      out.push(String(isLosslessNumber(cur) ? cur.toString() : cur));
    }
  }
  return out;
}
function nameTables(tables) {
  const used = /* @__PURE__ */ new Set();
  for (const t of tables) {
    const leaf = leafName(t.anchor);
    let name = leaf;
    if (used.has(name)) {
      const parentLeaf = t.parentAnchor ? leafName(t.parentAnchor) : "";
      name = parentLeaf ? `${singular(parentLeaf)}_${leaf}` : leaf;
      let n = 2;
      while (used.has(name)) name = `${leaf}_${n++}`;
    }
    used.add(name);
    t.name = name;
  }
}
function leafName(anchor) {
  const a = parseAnchor(anchor);
  const parts = a.ok ? a.value.flatMap((s) => s.kind === "key" ? [s.name] : []) : [];
  return parts.length ? parts[parts.length - 1] : "rows";
}
function singular(s) {
  if (/ies$/.test(s)) return s.replace(/ies$/, "y");
  if (/([^s]ss|sh|ch|x|z)es$/.test(s)) return s.replace(/es$/, "");
  if (/[^s]s$/.test(s)) return s.slice(0, -1);
  return s;
}

// src/convert/draft.ts
var ID_EXACT = /^(id|_id|uuid|guid)$/i;
var ID_SUFFIX = /(^|_)id$|Id$/;
var SLASHED2 = /^(\d{1,2})[/-](\d{1,2})[/-]\d{4}$/;
var DATE_OUT = "yyyy-MM-dd HH:mm:ss";
function draftSpec(ins, hints = {}) {
  const wanted = hints.tables?.length ? ins.tables.filter((t) => hints.tables.includes(t.name) || hints.tables.includes(t.anchor)) : ins.tables;
  const byAnchor = new Map(ins.tables.map((t) => [t.anchor, t]));
  const drafted = wanted.map((t) => {
    const base = hints.baseDate ?? findBaseDate(t, ins) ?? "today";
    return { t, columns: columnsFor(t, hints.columns?.[t.name], base) };
  });
  const empty = new Set(drafted.filter((d) => !d.columns.length).map((d) => d.t.anchor));
  const kept = new Set(drafted.filter((d) => d.columns.length).map((d) => d.t.anchor));
  const tables = drafted.filter((d) => kept.has(d.t.anchor)).map(({ t, columns }) => {
    const spec = { name: t.name, anchor: t.anchor, columns };
    let up = t.parentAnchor ? byAnchor.get(t.parentAnchor) : void 0;
    while (up && empty.has(up.anchor)) up = up.parentAnchor ? byAnchor.get(up.parentAnchor) : void 0;
    if (up && kept.has(up.anchor)) spec.parent = parentLink(up);
    return spec;
  });
  return {
    specVersion: 1,
    source: { format: ins.source },
    tables,
    output: { format: hints.output ?? "xlsx" }
  };
}
function parentLink(parent) {
  const sing = singular(parent.name);
  const scalars = parent.fields.filter((f) => f.path.indexOf(".") === -1 && isScalarField(f));
  const exact = scalars.find((f) => ID_EXACT.test(f.path));
  if (exact) return { table: parent.name, key: exact.path, as: `${sing}_${exact.path.replace(/^_/, "")}` };
  const suffixed = scalars.filter((f) => ID_SUFFIX.test(f.path) && f.unique);
  if (suffixed.length) {
    const preferred = suffixed.find((f) => f.path.toLowerCase().includes(sing.toLowerCase())) ?? suffixed[0];
    return { table: parent.name, key: preferred.path, as: preferred.path };
  }
  if (parent.isMap) return { table: parent.name, key: "{key}", as: `${sing}_key` };
  return { table: parent.name, key: "_parent_row", as: "_parent_row" };
}
function isScalarField(f) {
  return !f.kinds.includes("object") && !f.kinds.includes("array");
}
function findBaseDate(t, ins) {
  const byAnchor = new Map(ins.tables.map((x) => [x.anchor, x]));
  const depthOf = (anchor) => {
    const a = parseAnchor(anchor);
    return a.ok ? anchorDepth(a.value) : 0;
  };
  const here = depthOf(t.anchor);
  let cur = t;
  while (cur) {
    const up = here - depthOf(cur.anchor);
    if (up > 2) return void 0;
    const hit = cur.fields.find(
      (f) => /date|day/i.test(f.path) && f.samples.length > 0 && parseBaseDate(f.samples[0]) !== null
    );
    if (hit) return up ? `${"^".repeat(up)}.${hit.path}` : hit.path;
    cur = cur.parentAnchor ? byAnchor.get(cur.parentAnchor) : void 0;
  }
  return void 0;
}
function columnsFor(t, targets, baseDate) {
  const cols = [];
  if (t.isMap && t.keySamples.length && !keyIsRedundant(t)) {
    cols.push({ name: `${singular(t.name)}_key`, from: "{key}" });
  }
  const seen = /* @__PURE__ */ new Set();
  const shared = /* @__PURE__ */ new Set();
  for (const f of t.fields.filter(isScalarField)) {
    const label = pathLabel(f.path);
    if (seen.has(label)) shared.add(label);
    seen.add(label);
  }
  for (const f of t.fields) {
    if (!isScalarField(f)) continue;
    const label = shared.has(pathLabel(f.path)) ? f.path : pathLabel(f.path);
    const name = matchTarget(label, targets) ?? label;
    if (f.suggest && !("ambiguous" in f.suggest) && f.suggest.type === "geo") {
      cols.push(
        { name: `${name}_latitude`, from: f.path, type: "geo", part: "lat", form: f.suggest.form },
        { name: `${name}_longitude`, from: f.path, type: "geo", part: "lng", form: f.suggest.form }
      );
      continue;
    }
    cols.push(applySuggestion({ name, from: f.path }, f, baseDate));
  }
  return cols;
}
function keyIsRedundant(t) {
  const keys = t.keySamples;
  return t.fields.some(
    (f) => f.samples.length === keys.length && f.samples.every((s, i) => s === keys[i])
  );
}
function applySuggestion(c, f, baseDate) {
  const s = f.suggest;
  if (!s) return c;
  if ("ambiguous" in s) {
    const question = dayMonthQuestion(f);
    return question ? { ...c, question } : c;
  }
  if (s.type === "geo") return c;
  const out = { ...c, type: "datetime", parse: s.parse, out: s.out };
  if (s.needsBaseDate) out.baseDate = baseDate;
  return out;
}
function dayMonthQuestion(f) {
  for (const sample of f.samples) {
    if (!SLASHED2.test(sample)) continue;
    const dayFirst = reading(sample, "dd/MM/yyyy");
    const monthFirst = reading(sample, "MM/dd/yyyy");
    if (!dayFirst || !monthFirst) continue;
    return { kind: "dayMonth", sample, choices: [dayFirst, monthFirst] };
  }
  return void 0;
}
function reading(sample, parse2) {
  const n = parseNaive(sample, parse2);
  const example = n ? renderNaive(n, DATE_OUT) : null;
  return example === null ? void 0 : { parse: parse2, out: DATE_OUT, example };
}
function matchTarget(source, targets) {
  if (!targets?.length) return void 0;
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const src = norm(source);
  const exact = targets.find((t) => norm(t) === src);
  if (exact) return exact;
  const tokens = (s) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const st = tokens(source);
  let best;
  let bestScore = 0.5;
  for (const t of targets) {
    const tt = tokens(t);
    const shared = [...st].filter((x) => tt.has(x)).length;
    const score = shared / Math.max(st.size, tt.size);
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

// src/convert/sinks.ts
var EXCEL_MAX_ROWS = 1048576;
var EXCEL_MAX_COLUMNS = 16384;
var EXCEL_MAX_CELL_CHARS = 32767;
var ZIP32_MAX_ENTRIES = 65535;
var ZIP32_MAX_SIZE = 4294967295;
var OutputLimitError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "OutputLimitError";
  }
};
function memorySink() {
  const tables = [];
  return {
    tables,
    byName: (name) => tables.find((t) => t.name === name),
    openTable(t) {
      const captured = { name: t.name, columns: t.columns, rows: [] };
      tables.push(captured);
      return {
        writeRow: (cells) => {
          captured.rows.push(cells.map((c) => c.text));
        },
        close: () => {
        }
      };
    }
  };
}
function excelLimits(columns) {
  let row = 0;
  const tooLong = (where, text, out) => {
    if (text.length > EXCEL_MAX_CELL_CHARS) out.push({ code: "CELL_TOO_LONG", where, size: text.length });
  };
  return {
    header() {
      const out = [];
      if (columns.length > EXCEL_MAX_COLUMNS) {
        out.push({ code: "TOO_MANY_COLUMNS", where: "header", size: columns.length });
      }
      for (const name of columns) tooLong("header", name, out);
      return out;
    },
    row(cells) {
      row++;
      const out = [];
      if (row >= EXCEL_MAX_ROWS) out.push({ code: "TOO_MANY_ROWS", where: `row ${row}`, size: row });
      cells.forEach((c, i) => tooLong(`${columns[i] ?? `column ${i + 1}`} row ${row}`, c.text, out));
      return out;
    }
  };
}
function xlsxMessage(table, b) {
  if (b.code === "TOO_MANY_COLUMNS") {
    return `${table}: ${b.size.toLocaleString()} columns exceed Excel's ${EXCEL_MAX_COLUMNS.toLocaleString()}-column limit`;
  }
  if (b.code === "TOO_MANY_ROWS") {
    return `${table}: more than ${(EXCEL_MAX_ROWS - 1).toLocaleString()} data rows cannot fit in one Excel sheet`;
  }
  return `${table}: ${b.where} contains ${b.size.toLocaleString()} characters; Excel cells allow ${EXCEL_MAX_CELL_CHARS.toLocaleString()}`;
}
function csvMessage(table, b) {
  if (b.code === "TOO_MANY_COLUMNS") {
    return `${table} has ${b.size.toLocaleString()} columns; Excel reads only the first ${EXCEL_MAX_COLUMNS.toLocaleString()} and leaves the rest behind`;
  }
  if (b.code === "TOO_MANY_ROWS") {
    return `${table} has more than ${(EXCEL_MAX_ROWS - 1).toLocaleString()} rows; Excel reads only the first ${(EXCEL_MAX_ROWS - 1).toLocaleString()} when it opens a CSV`;
  }
  return `${table}: ${b.where} contains ${b.size.toLocaleString()} characters; Excel shortens it to ${EXCEL_MAX_CELL_CHARS.toLocaleString()} when it opens a CSV`;
}
function warnInto(list, table, b) {
  const found = list.find((w) => w.table === table && w.code === b.code);
  if (found) {
    found.count++;
    return;
  }
  list.push({ table, code: b.code, count: 1, where: b.where, message: csvMessage(table, b) });
}
function csvTextSink() {
  const captured = memorySink();
  const files = [];
  const warnings = [];
  return {
    files,
    warnings,
    // `where` is the column the breach happened in, which is what the report's
    // reader wants; the prose message stays on the sink for anyone who wants it.
    outputWarnings: () => warnings.map((w) => ({ table: w.table, column: w.where, code: w.code, count: w.count })),
    openTable(t) {
      const limits = excelLimits(t.columns);
      for (const b of limits.header()) warnInto(warnings, t.name, b);
      const writer = captured.openTable(t);
      return {
        writeRow(cells) {
          for (const b of limits.row(cells)) warnInto(warnings, t.name, b);
          return writer.writeRow(cells);
        },
        close: () => writer.close()
      };
    },
    finish() {
      for (const t of captured.tables) {
        const r = csvSerialize(t.columns, t.rows);
        if (!r.ok) throw new Error(`${t.name}: ${r.error}`);
        files.push({ name: `${t.name}.csv`, text: UTF8_BOM + r.text });
      }
    }
  };
}
function xlsxSink() {
  const tables = [];
  let out = null;
  return {
    openTable(t) {
      const limits = excelLimits(t.columns);
      const bad = limits.header()[0];
      if (bad) throw new OutputLimitError(xlsxMessage(t.name, bad));
      const table = { name: t.name, columns: t.columns, rows: [] };
      tables.push(table);
      return {
        writeRow(cells) {
          const breach = limits.row(cells)[0];
          if (breach) throw new OutputLimitError(xlsxMessage(t.name, breach));
          table.rows.push(cells);
        },
        close: () => {
        }
      };
    },
    finish() {
      out = buildXlsx(tables);
    },
    bytes() {
      if (!out) throw new Error("xlsx sink: finish() has not run");
      return out;
    }
  };
}
var XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
var NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
var NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
var XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
function esc(s) {
  return s.replace(XML_ILLEGAL, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function colRef(i) {
  let s = "";
  let n = i;
  do {
    s = String.fromCharCode(65 + n % 26) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}
var EXCEL_EPOCH = Date.UTC(1899, 11, 30);
var FIRST_TRUSTWORTHY_SERIAL = 61;
var MS_PER_DAY = 864e5;
var STAMP = /^(?:(\d{4})([-/.])(\d{2})\2(\d{2})|(\d{2})([-/.])(\d{2})\6(\d{4}))(?:([ T])(\d{2}):(\d{2})(?::(\d{2}))?)?$/;
function readStamp(text) {
  const m = STAMP.exec(text);
  if (!m) return null;
  const yearFirst = m[1] !== void 0;
  const dateSep = yearFirst ? m[2] : m[6];
  const dtSep = m[9] ?? "";
  const hasSeconds = m[12] !== void 0;
  const h = m[10] === void 0 ? 0 : +m[10];
  const mi = m[11] === void 0 ? 0 : +m[11];
  const s = hasSeconds ? +m[12] : 0;
  if (h > 23 || mi > 59 || s > 59) return null;
  return {
    text,
    y: +(yearFirst ? m[1] : m[8]),
    a: +(yearFirst ? m[3] : m[5]),
    b: +(yearFirst ? m[4] : m[7]),
    yearFirst,
    dateSep,
    dtSep,
    hasSeconds,
    h,
    mi,
    s,
    shape: `${yearFirst ? "y" : "l"}|${dateSep}|${dtSep}|${hasSeconds ? "s" : ""}`
  };
}
function serial(y, mo, d, h, mi, s) {
  const utc = Date.UTC(y, mo - 1, d);
  const back = new Date(utc);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() + 1 !== mo || back.getUTCDate() !== d) return null;
  const days = (utc - EXCEL_EPOCH) / MS_PER_DAY;
  if (days < FIRST_TRUSTWORTHY_SERIAL) return null;
  const n = days + (h * 3600 + mi * 60 + s) / 86400;
  return n.toFixed(10).replace(/\.?0+$/, "");
}
function formatCode(s, dayFirst) {
  const sep = `\\${s.dateSep}`;
  const date = s.yearFirst ? `yyyy${sep}mm${sep}dd` : dayFirst ? `dd${sep}mm${sep}yyyy` : `mm${sep}dd${sep}yyyy`;
  if (!s.dtSep) return date;
  return `${date}${s.dtSep === "T" ? "\\T" : " "}hh:mm${s.hasSeconds ? ":ss" : ""}`;
}
function dateColumn(rows, i, formats) {
  const stamps = [];
  for (const row of rows) {
    const c = row[i];
    if (!c || c.kind !== "datetime" || c.text === "") continue;
    const stamp = readStamp(c.text);
    if (!stamp) return null;
    stamps.push(stamp);
  }
  const first = stamps[0];
  if (!first) return null;
  if (stamps.some((s) => s.shape !== first.shape)) return null;
  let dayFirst = true;
  if (!first.yearFirst) {
    const day = stamps.some((s) => s.a > 12);
    const month = stamps.some((s) => s.b > 12);
    if (day === month) return null;
    dayFirst = day;
  }
  const serials = /* @__PURE__ */ new Map();
  for (const s of stamps) {
    if (serials.has(s.text)) continue;
    const [mo, d] = first.yearFirst || !dayFirst ? [s.a, s.b] : [s.b, s.a];
    const v = serial(s.y, mo, d, s.h, s.mi, s.s);
    if (v === null) return null;
    serials.set(s.text, v);
  }
  return { style: formats.index(formatCode(first, dayFirst)), serials };
}
var NumberFormats = class {
  codes = /* @__PURE__ */ new Map();
  /** The style index for a format code, adding it on first sight. Style 0 is plain. */
  index(code) {
    const found = this.codes.get(code);
    if (found !== void 0) return found;
    const next = this.codes.size + 1;
    this.codes.set(code, next);
    return next;
  }
  xml() {
    const codes = [...this.codes.keys()];
    const numFmts = codes.length ? `<numFmts count="${codes.length}">` + codes.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(c)}"/>`).join("") + "</numFmts>" : "";
    const xfs = [
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
      ...codes.map(
        (_, i) => `<xf numFmtId="${164 + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
      )
    ];
    return `${XML_DECL}<styleSheet xmlns="${NS_MAIN}">${numFmts}<fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
};
function stringCell(ref, text) {
  if (text === "") return `<c r="${ref}"/>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
}
function cellXml(ref, c, date) {
  if (c.text === "") return `<c r="${ref}"/>`;
  if (date && c.kind === "datetime") {
    const v = date.serials.get(c.text);
    if (v !== void 0) return `<c r="${ref}" s="${date.style}"><v>${v}</v></c>`;
  }
  if ((c.kind === "number" || c.kind === "datetime") && exactAsDouble(c.text)) {
    return `<c r="${ref}"><v>${c.text}</v></c>`;
  }
  return stringCell(ref, c.text);
}
function sheetXml(t, formats) {
  const dates = t.columns.map((_, i) => dateColumn(t.rows, i, formats));
  const rows = [];
  rows.push(`<row r="1">${t.columns.map((name, i) => stringCell(`${colRef(i)}1`, name)).join("")}</row>`);
  t.rows.forEach((cells, i) => {
    const r = i + 2;
    const out = cells.map((c, j) => cellXml(`${colRef(j)}${r}`, c, dates[j] ?? null));
    rows.push(`<row r="${r}">${out.join("")}</row>`);
  });
  return `${XML_DECL}<worksheet xmlns="${NS_MAIN}"><sheetData>${rows.join("")}</sheetData></worksheet>`;
}
function sheetName(name, used) {
  let s = noEdgeApostrophe(name.replace(/[[\]:*?/\\]/g, "_").slice(0, 31)) || "Sheet";
  if (s.toLowerCase() === "history") s = "History_";
  if (used.has(s.toLowerCase())) {
    let n = 2;
    let candidate;
    do {
      const suffix = `_${n}`;
      candidate = noEdgeApostrophe(s.slice(0, 31 - suffix.length)) + suffix;
      n++;
    } while (used.has(candidate.toLowerCase()));
    s = candidate;
  }
  used.add(s.toLowerCase());
  return s;
}
function noEdgeApostrophe(s) {
  return s.replace(/^'/, "_").replace(/'$/, "_");
}
function buildXlsx(tables) {
  const list = tables.length ? tables : [{ name: "Sheet1", columns: [], rows: [] }];
  const used = /* @__PURE__ */ new Set();
  const names = list.map((t) => sheetName(t.name, used));
  const formats = new NumberFormats();
  const sheets = list.map((t) => sheetXml(t, formats));
  const stylesRel = `rId${list.length + 1}`;
  const parts = [];
  parts.push({
    path: "[Content_Types].xml",
    data: `${XML_DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` + list.map(
      (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join("") + "</Types>"
  });
  parts.push({
    path: "_rels/.rels",
    data: `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  });
  parts.push({
    path: "xl/workbook.xml",
    data: `${XML_DECL}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` + names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>"
  });
  parts.push({
    path: "xl/_rels/workbook.xml.rels",
    data: `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") + `<Relationship Id="${stylesRel}" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`
  });
  parts.push({ path: "xl/styles.xml", data: formats.xml() });
  sheets.forEach((data, i) => parts.push({ path: `xl/worksheets/sheet${i + 1}.xml`, data }));
  return zipFiles(parts.map((p) => ({ path: p.path, bytes: new TextEncoder().encode(p.data) })));
}
function zipTextFiles(files) {
  const enc = new TextEncoder();
  return zipFiles(files.map((f) => ({ path: f.name, bytes: enc.encode(f.text) })));
}
var CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 4294967295;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
var ZIP_UTF8_NAMES = 2048;
function zipFiles(entries) {
  const enc = new TextEncoder();
  const named = entries.map((e) => ({ ...e, name: enc.encode(e.path), crc: crc32(e.bytes) }));
  if (named.length > ZIP32_MAX_ENTRIES) {
    throw new OutputLimitError(`ZIP output has ${named.length.toLocaleString()} entries; ZIP64 is not supported`);
  }
  for (const entry of named) {
    if (entry.name.length > 65535) throw new OutputLimitError(`ZIP entry name is too long: ${entry.path}`);
    if (entry.bytes.length > ZIP32_MAX_SIZE) throw new OutputLimitError(`ZIP entry exceeds 4 GiB: ${entry.path}`);
  }
  const localSize = named.reduce((n, e) => n + 30 + e.name.length + e.bytes.length, 0);
  const centralSize = named.reduce((n, e) => n + 46 + e.name.length, 0);
  if (localSize > ZIP32_MAX_SIZE || centralSize > ZIP32_MAX_SIZE || localSize + centralSize + 22 > ZIP32_MAX_SIZE) {
    throw new OutputLimitError("ZIP output exceeds the 4 GiB ZIP32 limit; split the conversion into fewer tables");
  }
  const buf = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(buf.buffer);
  let off = 0;
  const offsets = [];
  const u16 = (v) => {
    view.setUint16(off, v, true);
    off += 2;
  };
  const u32 = (v) => {
    view.setUint32(off, v, true);
    off += 4;
  };
  const raw = (b) => {
    buf.set(b, off);
    off += b.length;
  };
  for (const e of named) {
    offsets.push(off);
    u32(67324752);
    u16(20);
    u16(ZIP_UTF8_NAMES);
    u16(0);
    u16(0);
    u16(33);
    u32(e.crc);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(e.name.length);
    u16(0);
    raw(e.name);
    raw(e.bytes);
  }
  const cdStart = off;
  named.forEach((e, i) => {
    u32(33639248);
    u16(20);
    u16(20);
    u16(ZIP_UTF8_NAMES);
    u16(0);
    u16(0);
    u16(33);
    u32(e.crc);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(e.name.length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i]);
    raw(e.name);
  });
  const cdSize = off - cdStart;
  u32(101010256);
  u16(0);
  u16(0);
  u16(named.length);
  u16(named.length);
  u32(cdSize);
  u32(cdStart);
  u16(0);
  return buf;
}

export {
  csvCell,
  csvField,
  numberParser,
  lparse,
  parseAnchor,
  anchorDepth,
  parseFrom,
  isAnchorPrefix,
  formatAnchor,
  isScalar,
  toNum,
  cellText,
  EPOCH_TOKENS,
  compileFormat,
  needsBaseDate,
  parseBaseDate,
  today,
  parseNaive,
  renderNaive,
  parseGeo,
  validateSpec,
  ancestorAnchorOf,
  SpecInvalid,
  loadSource,
  parseCsv,
  iterateRows,
  resolveFrom,
  convert,
  preview,
  inspect,
  singular,
  draftSpec,
  parentLink,
  matchTarget,
  EXCEL_MAX_ROWS,
  EXCEL_MAX_COLUMNS,
  EXCEL_MAX_CELL_CHARS,
  OutputLimitError,
  memorySink,
  csvTextSink,
  xlsxSink,
  colRef,
  sheetName,
  buildXlsx,
  zipTextFiles,
  crc32
};
