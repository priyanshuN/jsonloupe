import {
  ExactNumericStats,
  QUERY_GRAMMAR,
  QUERY_PIPES,
  canonicalExactNumeric,
  checkCountOf,
  exactNumericText,
  expectationText,
  isExactNumeric,
  measureQuery,
  planQueryExport,
  runCheckSet,
  runQuery,
  scanQuery
} from "./shared-5AOC7XAN.js";
import {
  convert,
  csvCell,
  csvField,
  csvTextSink,
  draftSpec,
  inspect,
  lparse,
  numberParser,
  preview,
  validateSpec,
  xlsxSink,
  zipTextFiles
} from "./shared-GCUXKURW.js";
import {
  isLosslessNumber,
  isSafeNumber,
  stringify
} from "./shared-YOTTNXYT.js";
import "./shared-GVRXV2KD.js";

// src/mcp/doc-thread.ts
import { parentPort } from "node:worker_threads";

// src/profile.ts
var DEFAULT_TOP = 10;
var MAX_TOP = 50;
var DEFAULT_CARDINALITY_CAP = 1e5;
var MAX_AUTO_FIELDS = 20;
var AUTO_FIELD_DEPTH = 2;
function fieldState(field, priorMissing = 0) {
  return {
    field,
    present: 0,
    missing: priorMissing,
    nulls: 0,
    types: /* @__PURE__ */ new Map(),
    frequencies: /* @__PURE__ */ new Map(),
    distinctComplete: true,
    containerValuesOmitted: 0,
    numbers: new ExactNumericStats(),
    lengths: { count: 0, sum: 0, min: Infinity, max: -Infinity }
  };
}
function profileQuery(root, query, fieldNames = [], top = DEFAULT_TOP, cardinalityCap = DEFAULT_CARDINALITY_CAP) {
  const scanned = scanQuery(root, query);
  if (!scanned.ok) return scanned;
  const explicitFields = fieldNames.length > 0;
  const parsed = [];
  for (const name of fieldNames) {
    const field = parseRelativeField(name);
    if (!field.ok) return field;
    parsed.push(field.field);
  }
  const states = parsed.map((field) => fieldState(field));
  const stateIds = new Set(states.map((state) => JSON.stringify(state.field.segments)));
  const fallback = fieldState({ label: "value", segments: [] });
  const safeTop = Math.max(0, Math.min(MAX_TOP, Math.floor(top)));
  const safeCardinalityCap = Math.max(1, Math.floor(cardinalityCap));
  let matched = 0;
  let autoRecordMode = null;
  let fieldDiscoveryComplete = true;
  for (const match of scanned.matches) {
    matched++;
    if (explicitFields) {
      for (const state of states) profileValue(state, resolve(match.value, state.field.segments), safeCardinalityCap);
      continue;
    }
    profileValue(fallback, match.value, safeCardinalityCap);
    if (!isRecord(match.value)) {
      autoRecordMode ??= false;
      for (const state of states) profileValue(state, void 0, safeCardinalityCap);
      continue;
    }
    autoRecordMode = true;
    if (fieldDiscoveryComplete) {
      for (const field of discoverFields(match.value)) {
        const id = JSON.stringify(field.segments);
        if (stateIds.has(id)) continue;
        if (states.length >= MAX_AUTO_FIELDS) {
          fieldDiscoveryComplete = false;
          break;
        }
        stateIds.add(id);
        states.push(fieldState(field, matched - 1));
      }
    }
    for (const state of states) profileValue(state, resolve(match.value, state.field.segments), safeCardinalityCap);
  }
  const selectedStates = explicitFields || autoRecordMode && states.length ? states : [fallback];
  let complete = true;
  if (!fieldDiscoveryComplete) complete = false;
  const fields = selectedStates.map((state) => {
    const numeric = state.numbers.summary();
    if (!state.distinctComplete || numeric.unsupported > 0) complete = false;
    return {
      field: state.field.label,
      present: state.present,
      missing: state.missing,
      nulls: state.nulls,
      types: Object.fromEntries(state.types),
      distinct: state.frequencies.size,
      distinctComplete: state.distinctComplete,
      containerValuesOmitted: state.containerValuesOmitted,
      numericCount: numeric.count,
      sum: numeric.sum,
      min: numeric.min,
      max: numeric.max,
      avg: numeric.avg,
      averageRounded: numeric.averageRounded,
      lengthCount: state.lengths.count,
      minLength: state.lengths.count ? state.lengths.min : null,
      maxLength: state.lengths.count ? state.lengths.max : null,
      avgLength: state.lengths.count ? state.lengths.sum / state.lengths.count : null,
      top: [...state.frequencies.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, safeTop)
    };
  });
  return {
    ok: true,
    matched,
    complete,
    autoFields: !explicitFields && autoRecordMode === true && states.length > 0,
    fieldDiscoveryComplete,
    fields
  };
}
function profileValue(state, value, cardinalityCap) {
  if (value === void 0) {
    state.missing++;
    return;
  }
  state.present++;
  const type = typeOf(value);
  state.types.set(type, (state.types.get(type) ?? 0) + 1);
  if (value === null) state.nulls++;
  state.numbers.add(value);
  const length = lengthOf(value);
  if (length !== null) {
    state.lengths.count++;
    state.lengths.sum += length;
    state.lengths.min = Math.min(state.lengths.min, length);
    state.lengths.max = Math.max(state.lengths.max, length);
  }
  if (Array.isArray(value) || isRecord(value)) {
    state.containerValuesOmitted++;
    state.distinctComplete = false;
    return;
  }
  const identity = identityOf(value);
  const existing = state.frequencies.get(identity.id);
  if (existing) {
    existing.count++;
  } else if (state.frequencies.size < cardinalityCap) {
    state.frequencies.set(identity.id, { value: identity.label, count: 1 });
  } else {
    state.distinctComplete = false;
  }
}
function* discoverFields(value) {
  function* visit(record, segments, depth) {
    for (const key of Object.keys(record)) {
      const next = [...segments, key];
      const child = record[key];
      if (isRecord(child) && depth < AUTO_FIELD_DEPTH - 1) yield* visit(child, next, depth + 1);
      else yield { label: relativeLabel(next), segments: next };
    }
  }
  yield* visit(value, [], 0);
}
function relativeLabel(segments) {
  return segments.map(
    (segment, index) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment) ? `${index ? "." : ""}${segment}` : `[${JSON.stringify(segment)}]`
  ).join("");
}
function lengthOf(value) {
  if (typeof value === "string" || Array.isArray(value)) return value.length;
  if (isRecord(value)) return Object.keys(value).length;
  return null;
}
function resolve(value, segments) {
  let current = value;
  for (const segment of segments) {
    if (typeof segment === "number") {
      if (!Array.isArray(current)) return void 0;
      const index = segment < 0 ? current.length + segment : segment;
      if (index < 0 || index >= current.length) return void 0;
      current = current[index];
    } else {
      if (!isRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) return void 0;
      current = current[segment];
    }
  }
  return current;
}
function parseRelativeField(source) {
  const label = source.trim();
  if (!label || label === "@" || label === "value") return { ok: true, field: { label: "value", segments: [] } };
  let text = label.startsWith("@.") ? label.slice(2) : label.startsWith("@") ? label.slice(1) : label;
  const segments = [];
  while (text.length) {
    if (text[0] === ".") text = text.slice(1);
    const ident = text.match(/^[A-Za-z_$][A-Za-z0-9_$]*/);
    if (ident) {
      segments.push(ident[0]);
      text = text.slice(ident[0].length);
      continue;
    }
    const jsonBracket = text.match(/^\[((?:"(?:\\.|[^"\\])*"))\]/);
    if (jsonBracket) {
      try {
        segments.push(JSON.parse(jsonBracket[1]));
      } catch {
        return { ok: false, error: `bad profile field '${source}' near '${text}'` };
      }
      text = text.slice(jsonBracket[0].length);
      continue;
    }
    const bracket = text.match(/^\[(?:'([^']*)'|(-?\d+))\]/);
    if (bracket) {
      segments.push(bracket[1] ?? Number(bracket[2]));
      text = text.slice(bracket[0].length);
      continue;
    }
    return { ok: false, error: `bad profile field '${source}' near '${text}'` };
  }
  return { ok: true, field: { label, segments } };
}
function identityOf(value) {
  if (value === null) return { id: "l:", label: "null" };
  if (isExactNumeric(value)) {
    return { id: `n:${canonicalExactNumeric(value)}`, label: exactNumericText(value) };
  }
  if (typeof value === "string") return { id: `s:${value}`, label: clip(value) };
  if (typeof value === "boolean") return { id: `b:${value}`, label: String(value) };
  const text = stringify(value) ?? String(value);
  return { id: `j:${text}`, label: clip(text) };
}
function typeOf(value) {
  if (value === null) return "null";
  if (isLosslessNumber(value) || typeof value === "number") return "number";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !isLosslessNumber(value);
}
function clip(value) {
  return value.length > 120 ? value.slice(0, 120) + `\u2026 (${value.length} chars)` : value;
}

// src/export-policy.ts
var MAX_EXPORT_BYTES = 5e7;
var EXPORT_CHUNK_BYTES = 256 * 1024;

// src/convert/session.ts
var cache = null;
function inspectionFor(doc) {
  if (cache && cache.doc === doc) return cache.inspection;
  const inspection = inspect({ doc });
  cache = { doc, inspection };
  return inspection;
}
function resetConvertCache() {
  cache = null;
}
function convertInspect(doc, hints) {
  const inspection = inspectionFor(doc);
  return { inspection, spec: draftSpec(inspection, hints) };
}
async function convertPreview(doc, spec, rows) {
  const check = validateSpec(spec, inspectionFor(doc));
  if (!check.ok) return { errors: check.errors };
  return preview({ doc }, spec, { rows, validated: true });
}
async function convertRun(doc, spec) {
  const check = validateSpec(spec, inspectionFor(doc));
  if (!check.ok) return { errors: check.errors };
  if (spec.output.format === "csv") {
    const sink2 = csvTextSink();
    const report2 = await convert({ doc }, spec, sink2, { validated: true });
    return { format: "csv", bytes: zipTextFiles(sink2.files), rows: total(report2.tables), report: report2 };
  }
  const sink = xlsxSink();
  const report = await convert({ doc }, spec, sink, { validated: true });
  return { format: "xlsx", bytes: sink.bytes(), rows: total(report.tables), report };
}
function total(tables) {
  return tables.reduce((n, t) => n + t.rows, 0);
}

// src/semantic.ts
var DEFAULT_NODE_CAP = 5e4;
var MAX_CANDIDATE_FIELDS = 24;
var MAX_PLAN_CANDIDATES = 12;
var RELIABLE_CONFIDENCE = 0.82;
var RELIABLE_COVERAGE = 0.75;
var RELIABLE_UNIQUENESS = 0.9;
var RELIABLE_OVERLAP = 0.6;
var RELIABLE_TYPE_CONSISTENCY = 0.9;
var EMBEDDED_JSON_MAX_CHARS = 1e6;
var naturalCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base"
});
var EMPTY_SUMMARY = () => ({
  changed: 0,
  added: 0,
  removed: 0,
  moved: 0,
  ambiguous: 0,
  typeChanged: 0,
  equal: 0
});
function compareSemantic(left, right, options = {}) {
  const cap = Number.isFinite(options.nodeCap) ? Math.max(1, Math.floor(options.nodeCap)) : DEFAULT_NODE_CAP;
  const ctx = {
    nextId: 1,
    cap,
    displayMode: options.displayMode ?? "aligned",
    defaultMode: options.mode ?? "auto",
    rules: normalizeRules(options.rules),
    summary: EMPTY_SUMMARY(),
    plans: [],
    truncated: false,
    omittedBranchesAtLeast: 0,
    truncationPaths: [],
    root: null
  };
  const rootLocation = {
    normalizedPath: "$",
    displayPath: "$",
    leftPath: "$",
    rightPath: "$",
    leftKey: null,
    rightKey: null,
    leftIndex: null,
    rightIndex: null,
    matchLabel: "$"
  };
  const root = buildNode(ctx, left, right, rootLocation, { countSummary: true });
  if (!root) throw new Error("semantic comparison could not materialize its root node");
  ctx.root = root;
  if (ctx.truncated) {
    root.truncated = true;
    root.status = "truncated";
  }
  return {
    root,
    verdict: root.status === "equal" ? "identical" : root.status === "moved" ? "reordered" : "different",
    summary: ctx.summary,
    plans: ctx.plans,
    nodeCount: ctx.nextId - 1,
    truncated: ctx.truncated,
    truncation: {
      cap,
      omittedBranchesAtLeast: ctx.omittedBranchesAtLeast,
      paths: ctx.truncationPaths
    }
  };
}
function semanticValueEqual(left, right) {
  if (scalarEqual(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) {
      if (!semanticValueEqual(left[i], right[i])) return false;
    }
    return true;
  }
  if (isJsonObject(left) || isJsonObject(right)) {
    if (!isJsonObject(left) || !isJsonObject(right)) return false;
    const leftKeys = Object.keys(left).sort(canonicalKeyCompare);
    const rightKeys = Object.keys(right).sort(canonicalKeyCompare);
    if (leftKeys.length !== rightKeys.length) return false;
    for (let i = 0; i < leftKeys.length; i++) {
      if (leftKeys[i] !== rightKeys[i]) return false;
      if (!semanticValueEqual(left[leftKeys[i]], right[rightKeys[i]])) return false;
    }
    return true;
  }
  return false;
}
function normalizeRules(rules) {
  const result = /* @__PURE__ */ new Map();
  if (!rules) return result;
  if (Array.isArray(rules)) {
    for (const rule of rules) {
      result.set(rule.path, {
        mode: rule.mode,
        keys: normalizeKeys(rule.keys)
      });
    }
    return result;
  }
  for (const [path, raw] of Object.entries(rules)) {
    result.set(
      path,
      typeof raw === "string" ? { mode: raw, keys: [] } : { mode: raw.mode, keys: normalizeKeys(raw.keys) }
    );
  }
  return result;
}
function normalizeKeys(keys) {
  const values = typeof keys === "string" ? keys.split(",") : keys ?? [];
  return [...new Set(values.map((key) => key.trim()).filter(Boolean))];
}
function buildNode(ctx, left, right, location, flags = {}) {
  const node = allocateNode(ctx, left, right, location, flags.forcedStatus ?? "equal");
  if (!node) return null;
  if (flags.forcedStatus === "added" || flags.forcedStatus === "removed") {
    if (flags.countSummary !== false) ctx.summary[flags.forcedStatus]++;
    buildOneSidedChildren(ctx, node, left, right, location, flags.forcedStatus);
    finishNode(node);
    return node;
  }
  if (flags.forcedStatus === "ambiguous") {
    if (flags.countSummary !== false) ctx.summary.ambiguous++;
    buildComparableChildren(ctx, node, left, right, location, false);
    node.status = "ambiguous";
    finishNode(node);
    return node;
  }
  const leftType = valueType(left);
  const rightType = valueType(right);
  if (leftType !== rightType) {
    node.status = "typeChanged";
    if (flags.countSummary !== false) ctx.summary.typeChanged++;
    buildEmbeddedChildren(ctx, node, left, right, location);
    finishNode(node);
    return node;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    buildArrayChildren(ctx, node, left, right, location);
    finishNode(node);
    return node;
  }
  if (isJsonObject(left) && isJsonObject(right)) {
    buildObjectChildren(ctx, node, left, right, location);
    finishNode(node);
    return node;
  }
  if (scalarEqual(left, right)) {
    node.status = "equal";
    if (flags.countSummary !== false) ctx.summary.equal++;
  } else {
    node.status = "changed";
    if (flags.countSummary !== false) ctx.summary.changed++;
    buildEmbeddedChildren(ctx, node, left, right, location);
  }
  finishNode(node);
  return node;
}
function buildEmbeddedChildren(ctx, node, left, right, location) {
  if (typeof left !== "string" && typeof right !== "string") return;
  const leftValue = typeof left === "string" ? embeddedJson(left) : left;
  const rightValue = typeof right === "string" ? embeddedJson(right) : right;
  if (!isContainer(leftValue) || !isContainer(rightValue)) return;
  if (semanticValueEqual(leftValue, rightValue)) {
    node.embedded = "same";
    return;
  }
  node.embedded = "differs";
  const status = node.status;
  const summary = { ...ctx.summary };
  const planCount = ctx.plans.length;
  if (Array.isArray(leftValue) && Array.isArray(rightValue)) {
    buildArrayChildren(ctx, node, leftValue, rightValue, location);
  } else if (isJsonObject(leftValue) && isJsonObject(rightValue)) {
    buildObjectChildren(ctx, node, leftValue, rightValue, location);
  }
  ctx.summary = summary;
  ctx.plans.length = planCount;
  if (node.status !== "truncated") node.status = status;
}
function embeddedJson(text) {
  if (text.length > EMBEDDED_JSON_MAX_CHARS) return void 0;
  const trimmed = text.trim();
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if (!(first === "{" && last === "}" || first === "[" && last === "]")) return void 0;
  try {
    return lparse(trimmed);
  } catch {
    return void 0;
  }
}
function isContainer(value) {
  return Array.isArray(value) || isJsonObject(value);
}
function buildComparableChildren(ctx, node, left, right, location, countSummary) {
  if (Array.isArray(left) && Array.isArray(right)) {
    buildPositionalRows(ctx, node, left, right, location, "position", countSummary);
  } else if (isJsonObject(left) && isJsonObject(right)) {
    buildObjectChildren(ctx, node, left, right, location, countSummary);
  }
}
function buildOneSidedChildren(ctx, node, left, right, location, forcedStatus) {
  const value = forcedStatus === "removed" ? left : right;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const childLocation = arrayChildLocation(
        location,
        forcedStatus === "removed" ? i : null,
        forcedStatus === "added" ? i : null,
        String(i)
      );
      const child = buildNode(
        ctx,
        forcedStatus === "removed" ? value[i] : void 0,
        forcedStatus === "added" ? value[i] : void 0,
        childLocation,
        { countSummary: false, forcedStatus }
      );
      if (!child) {
        markTruncated(ctx, node, location.normalizedPath, value.length - i);
        break;
      }
      node.children.push(child);
    }
  } else if (isJsonObject(value)) {
    const keys = Object.keys(value).sort(naturalCompare);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const childLocation = objectChildLocation(
        location,
        forcedStatus === "removed" ? key : null,
        forcedStatus === "added" ? key : null,
        key
      );
      const child = buildNode(
        ctx,
        forcedStatus === "removed" ? value[key] : void 0,
        forcedStatus === "added" ? value[key] : void 0,
        childLocation,
        { countSummary: false, forcedStatus }
      );
      if (!child) {
        markTruncated(ctx, node, location.normalizedPath, keys.length - i);
        break;
      }
      node.children.push(child);
    }
  }
}
function buildObjectChildren(ctx, node, left, right, location, countSummary = true) {
  const keys = [.../* @__PURE__ */ new Set([...Object.keys(left), ...Object.keys(right)])].sort(naturalCompare);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const hasLeft = Object.prototype.hasOwnProperty.call(left, key);
    const hasRight = Object.prototype.hasOwnProperty.call(right, key);
    const childLocation = objectChildLocation(
      location,
      hasLeft ? key : null,
      hasRight ? key : null,
      key
    );
    const child = buildNode(
      ctx,
      hasLeft ? left[key] : void 0,
      hasRight ? right[key] : void 0,
      childLocation,
      hasLeft && hasRight ? { countSummary } : {
        countSummary,
        forcedStatus: hasLeft ? "removed" : "added"
      }
    );
    if (!child) {
      markTruncated(ctx, node, location.normalizedPath, keys.length - i);
      break;
    }
    node.children.push(child);
  }
  node.status = aggregateStatus(node.children);
}
function buildArrayChildren(ctx, node, left, right, location) {
  const rule = resolveRule(ctx, location);
  const requestedMode = rule?.mode ?? ctx.defaultMode;
  const explicitKeys = rule?.keys ?? [];
  const objectArrays = allObjects(left) && allObjects(right) && left.length > 0 && right.length > 0;
  const oneSidedEmpty = left.length === 0 !== (right.length === 0);
  const primitiveArrays = allScalars(left) && allScalars(right);
  const tupleArrays = allArrays(left) && allArrays(right);
  const candidates = objectArrays ? discoverIdentityCandidates(left, right) : [];
  const bestCandidate = candidates[0];
  const warnings = [];
  let mode;
  let inferredKind;
  let keys = explicitKeys;
  let confidence = 1;
  if (requestedMode === "auto") {
    if (objectArrays && bestCandidate?.reliable) {
      mode = "identity";
      inferredKind = "entity";
      keys = bestCandidate.keys;
      confidence = bestCandidate.confidence;
    } else if (oneSidedEmpty) {
      mode = "position";
      inferredKind = "empty-unknown";
      confidence = 0;
    } else if (objectArrays) {
      mode = "position";
      inferredKind = left.length === 0 && right.length === 0 ? "empty-unknown" : "mixed-unknown";
      confidence = bestCandidate?.confidence ?? 0;
      warnings.push(
        "No high-confidence identity was found; object elements were compared positionally."
      );
    } else if (primitiveArrays) {
      mode = "position";
      inferredKind = left.length === 0 && right.length === 0 ? "empty-unknown" : "primitive-unknown";
      confidence = 0;
      warnings.push(
        "Primitive-array order is unknowable from JSON alone; compared positionally. Choose unordered explicitly for multiset semantics."
      );
    } else if (tupleArrays) {
      mode = "position";
      inferredKind = "tuple";
      confidence = 1;
    } else {
      mode = "position";
      inferredKind = left.length === 0 && right.length === 0 ? "empty-unknown" : "mixed-unknown";
      confidence = 0;
      warnings.push(
        "Heterogeneous-array semantics are unknowable from JSON alone; compared positionally."
      );
    }
  } else {
    mode = requestedMode;
    inferredKind = mode === "identity" ? "entity" : mode === "unordered" ? "unordered" : mode === "sequence" ? "sequence" : "position";
    if (mode === "identity" && keys.length === 0) {
      if (bestCandidate) {
        keys = bestCandidate.keys;
        confidence = bestCandidate.confidence;
        if (!bestCandidate.reliable) {
          warnings.push(
            "Identity mode is using the best available low-confidence key; missing and duplicate identities remain ambiguous."
          );
        }
      } else {
        warnings.push(
          "Identity mode could not find any direct scalar candidate key; positional comparison was used."
        );
        mode = "position";
        inferredKind = "mixed-unknown";
        confidence = 0;
      }
    } else if (mode === "identity" && !objectArrays) {
      confidence = 0;
      warnings.push(
        "Identity mode is configured for an array that is not object-only; elements without the configured scalar keys remain ambiguous."
      );
    } else if (mode === "sequence" && keys.length === 0 && bestCandidate?.reliable) {
      keys = bestCandidate.keys;
      confidence = bestCandidate.confidence;
    }
  }
  const metrics = keys.length > 0 ? candidates.find((candidate) => sameKeys(candidate.keys, keys)) ?? measureCandidate(left, right, keys)?.candidate : requestedMode === "auto" && objectArrays ? bestCandidate : void 0;
  const plan = {
    path: location.normalizedPath,
    instancePath: preferredInstancePath(location),
    requestedMode,
    mode,
    inferredKind,
    keys: [...keys],
    confidence: roundMetric(metrics?.confidence ?? confidence),
    coverage: roundMetric(metrics?.coverage.combined ?? (mode === "identity" ? 0 : confidence)),
    uniqueness: roundMetric(metrics?.uniqueness.combined ?? (mode === "identity" ? 0 : confidence)),
    overlap: roundMetric(metrics?.overlap ?? (mode === "identity" ? 0 : confidence)),
    typeConsistency: roundMetric(metrics?.typeConsistency ?? (mode === "identity" ? 0 : confidence)),
    warnings,
    equal: false,
    candidates: candidates.slice(0, MAX_PLAN_CANDIDATES),
    counts: {
      left: left.length,
      right: right.length,
      matched: 0,
      added: 0,
      removed: 0,
      moved: 0,
      ambiguous: 0
    }
  };
  ctx.plans.push(plan);
  node.arrayMode = mode;
  if (mode === "identity") {
    buildIdentityRows(ctx, node, left, right, location, keys, plan);
  } else if (mode === "unordered") {
    buildUnorderedRows(ctx, node, left, right, location, plan);
  } else if (mode === "sequence") {
    if (keys.length > 0) buildIdentityRows(ctx, node, left, right, location, keys, plan);
    else if (primitiveArrays) buildUnorderedRows(ctx, node, left, right, location, plan);
    else buildSequenceRows(ctx, node, left, right, location, plan);
  } else {
    buildPositionalRows(ctx, node, left, right, location, mode, true, plan);
  }
  node.status = aggregateStatus(node.children);
  if (node.status === "equal" && !node.truncated) {
    plan.equal = true;
    plan.warnings.length = 0;
  }
}
function buildIdentityRows(ctx, node, left, right, location, keys, plan) {
  const groups = groupIdentityValues(left, right, keys, location);
  const rows = [];
  for (const group of groups) {
    if (group.missing || group.left.length > 1 || group.right.length > 1) {
      const exact = pairCanonicalExact(group.left, group.right);
      for (const [leftValue2, rightValue2] of exact.pairs) {
        const moved = leftValue2.index !== rightValue2.index;
        rows.push({
          token: group.token,
          label: group.label,
          left: leftValue2,
          right: rightValue2,
          moved
        });
        plan.counts.matched++;
        if (moved) plan.counts.moved++;
      }
      const pairings = pairSameIndexFirst(exact.leftRemaining, exact.rightRemaining);
      for (const [leftValue2, rightValue2] of pairings) {
        rows.push({
          token: group.token,
          label: group.label,
          left: leftValue2,
          right: rightValue2,
          status: "ambiguous"
        });
        plan.counts.ambiguous++;
      }
      continue;
    }
    const leftValue = group.left[0];
    const rightValue = group.right[0];
    if (leftValue && rightValue) {
      const moved = leftValue.index !== rightValue.index;
      rows.push({
        token: group.token,
        label: group.label,
        left: leftValue,
        right: rightValue,
        moved
      });
      plan.counts.matched++;
      if (moved) plan.counts.moved++;
    } else if (leftValue) {
      rows.push({
        token: group.token,
        label: group.label,
        left: leftValue,
        status: "removed"
      });
      plan.counts.removed++;
    } else if (rightValue) {
      rows.push({
        token: group.token,
        label: group.label,
        right: rightValue,
        status: "added"
      });
      plan.counts.added++;
    }
  }
  sortAlignedRows(rows, ctx.displayMode);
  materializeAlignedRows(ctx, node, rows, location, plan);
}
function buildUnorderedRows(ctx, node, left, right, location, plan) {
  const leftGroups = groupByCanonical(left, location.leftPath);
  const rightGroups = groupByCanonical(right, location.rightPath);
  const tokens = [.../* @__PURE__ */ new Set([...leftGroups.keys(), ...rightGroups.keys()])].sort(
    (a, b) => naturalCompare(groupLabel(leftGroups.get(a), rightGroups.get(a)), groupLabel(leftGroups.get(b), rightGroups.get(b)))
  );
  const rows = [];
  for (const token of tokens) {
    const leftValues = leftGroups.get(token) ?? [];
    const rightValues = rightGroups.get(token) ?? [];
    const pairs = pairSameIndexFirst(leftValues, rightValues);
    for (let occurrence = 0; occurrence < pairs.length; occurrence++) {
      const [leftValue, rightValue] = pairs[occurrence];
      const label = `${previewValue(leftValue?.value ?? rightValue?.value)}${pairs.length > 1 ? ` #${occurrence + 1}` : ""}`;
      if (leftValue && rightValue) {
        const moved = leftValue.index !== rightValue.index;
        rows.push({ token, label, left: leftValue, right: rightValue, moved });
        plan.counts.matched++;
        if (moved) plan.counts.moved++;
      } else if (leftValue) {
        rows.push({ token, label, left: leftValue, status: "removed" });
        plan.counts.removed++;
      } else if (rightValue) {
        rows.push({ token, label, right: rightValue, status: "added" });
        plan.counts.added++;
      }
    }
  }
  if (ctx.displayMode === "original") sortAlignedRows(rows, "original");
  materializeAlignedRows(ctx, node, rows, location, plan);
}
function materializeAlignedRows(ctx, node, rows, location, plan) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const childLocation = arrayChildLocation(
      location,
      row.left?.index ?? null,
      row.right?.index ?? null,
      row.label
    );
    const forcedStatus = row.status;
    const child = buildNode(
      ctx,
      row.left?.value,
      row.right?.value,
      childLocation,
      forcedStatus ? { countSummary: true, forcedStatus } : { countSummary: true }
    );
    if (!child) {
      markTruncated(ctx, node, location.normalizedPath, rows.length - i);
      break;
    }
    if (row.moved) {
      child.moved = true;
      child.leftIndex = row.left?.index ?? null;
      child.rightIndex = row.right?.index ?? null;
      if (child.status === "equal") child.status = "moved";
      ctx.summary.moved++;
    }
    node.children.push(child);
  }
  plan.counts.moved = rows.filter((row) => row.moved).length;
}
function buildPositionalRows(ctx, node, left, right, location, mode, countSummary, plan) {
  const length = Math.max(left.length, right.length);
  if (plan) {
    plan.counts.matched = Math.min(left.length, right.length);
    plan.counts.removed = Math.max(0, left.length - right.length);
    plan.counts.added = Math.max(0, right.length - left.length);
  }
  for (let i = 0; i < length; i++) {
    const hasLeft = i < left.length;
    const hasRight = i < right.length;
    const childLocation = arrayChildLocation(
      location,
      hasLeft ? i : null,
      hasRight ? i : null,
      String(i)
    );
    const child = buildNode(
      ctx,
      hasLeft ? left[i] : void 0,
      hasRight ? right[i] : void 0,
      childLocation,
      hasLeft && hasRight ? { countSummary } : {
        countSummary,
        forcedStatus: hasLeft ? "removed" : "added"
      }
    );
    if (!child) {
      markTruncated(ctx, node, location.normalizedPath, length - i);
      break;
    }
    node.children.push(child);
  }
  node.arrayMode = mode;
}
function buildSequenceRows(ctx, node, left, right, location, plan) {
  const indexed = (values, basePath) => values.map((value, index) => ({ value, index, path: `${basePath}[${index}]` }));
  const exact = pairCanonicalExact(indexed(left, location.leftPath), indexed(right, location.rightPath));
  const rows = [];
  for (const [leftValue, rightValue] of exact.pairs) {
    const moved = leftValue.index !== rightValue.index;
    const label = moved ? `${leftValue.index} \u2192 ${rightValue.index}` : String(leftValue.index);
    rows.push({ token: label, label, left: leftValue, right: rightValue, moved });
    plan.counts.matched++;
  }
  const rightByIndex = new Map(exact.rightRemaining.map((value) => [value.index, value]));
  for (const leftValue of exact.leftRemaining) {
    const label = String(leftValue.index);
    const rightValue = rightByIndex.get(leftValue.index);
    if (rightValue) {
      rightByIndex.delete(leftValue.index);
      rows.push({ token: label, label, left: leftValue, right: rightValue });
      plan.counts.matched++;
    } else {
      rows.push({ token: label, label, left: leftValue, status: "removed" });
      plan.counts.removed++;
    }
  }
  for (const rightValue of rightByIndex.values()) {
    const label = String(rightValue.index);
    rows.push({ token: label, label, right: rightValue, status: "added" });
    plan.counts.added++;
  }
  sortAlignedRows(rows, ctx.displayMode);
  materializeAlignedRows(ctx, node, rows, location, plan);
}
function allocateNode(ctx, left, right, location, status) {
  if (ctx.nextId > ctx.cap) return null;
  const id = ctx.nextId++;
  return {
    id,
    path: location.normalizedPath,
    instancePath: location.displayPath,
    matchPath: location.normalizedPath,
    matchLabel: location.matchLabel,
    status,
    moved: false,
    left: sideOf(left, location.leftKey, location.leftIndex, location.leftPath),
    right: sideOf(right, location.rightKey, location.rightIndex, location.rightPath),
    leftKey: location.leftKey,
    rightKey: location.rightKey,
    leftIndex: location.leftIndex,
    rightIndex: location.rightIndex,
    leftPreview: left === void 0 ? "" : previewValue(left),
    rightPreview: right === void 0 ? "" : previewValue(right),
    children: [],
    hasChildren: false,
    childCount: 0
  };
}
function sideOf(value, key, index, path) {
  if (value === void 0) return null;
  return {
    key,
    index,
    path,
    type: valueType(value),
    preview: previewValue(value)
  };
}
function finishNode(node) {
  node.childCount = node.children.length;
  node.hasChildren = node.children.length > 0 || !!node.truncated;
  if (node.truncated) node.status = "truncated";
}
function markTruncated(ctx, node, path, omittedBranchesAtLeast) {
  ctx.truncated = true;
  ctx.omittedBranchesAtLeast += Math.max(1, omittedBranchesAtLeast);
  if (ctx.truncationPaths.length < 32 && !ctx.truncationPaths.includes(path)) {
    ctx.truncationPaths.push(path);
  }
  node.truncated = true;
  node.status = "truncated";
  node.hasChildren = true;
}
function aggregateStatus(children2) {
  if (children2.some((child) => child.status === "truncated")) return "truncated";
  if (children2.some((child) => child.status === "typeChanged")) return "changed";
  if (children2.some((child) => child.status === "added" || child.status === "removed" || child.status === "changed")) {
    return "changed";
  }
  if (children2.some((child) => child.status === "ambiguous")) return "ambiguous";
  if (children2.some((child) => child.status === "moved" || child.moved)) return "moved";
  return "equal";
}
function objectChildLocation(parent, leftKey, rightKey, label) {
  const key = leftKey ?? rightKey ?? label;
  const seg = formatObjectSegment(key);
  return {
    normalizedPath: `${parent.normalizedPath}${seg}`,
    displayPath: `${parent.displayPath}${seg}`,
    leftPath: leftKey === null ? parent.leftPath : `${parent.leftPath}${formatObjectSegment(leftKey)}`,
    rightPath: rightKey === null ? parent.rightPath : `${parent.rightPath}${formatObjectSegment(rightKey)}`,
    leftKey,
    rightKey,
    leftIndex: null,
    rightIndex: null,
    matchLabel: label
  };
}
function arrayChildLocation(parent, leftIndex, rightIndex, label) {
  const safeLabel = label.replace(/\\/g, "\\\\").replace(/\]/g, "\\]");
  return {
    normalizedPath: `${parent.normalizedPath}[*]`,
    displayPath: `${parent.displayPath}[${safeLabel}]`,
    leftPath: leftIndex === null ? parent.leftPath : `${parent.leftPath}[${leftIndex}]`,
    rightPath: rightIndex === null ? parent.rightPath : `${parent.rightPath}[${rightIndex}]`,
    leftKey: leftIndex,
    rightKey: rightIndex,
    leftIndex,
    rightIndex,
    matchLabel: label
  };
}
function formatObjectSegment(key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}
function preferredInstancePath(location) {
  if (location.leftPath !== "$" || location.rightPath === "$") return location.leftPath;
  return location.rightPath;
}
function resolveRule(ctx, location) {
  return ctx.rules.get(location.leftPath) ?? ctx.rules.get(location.rightPath) ?? ctx.rules.get(location.normalizedPath);
}
function discoverIdentityCandidates(left, right) {
  const fieldStats = /* @__PURE__ */ new Map();
  for (const value of [...left, ...right]) {
    if (!isJsonObject(value)) continue;
    for (const [key, fieldValue] of Object.entries(value)) {
      if (identityScalarToken(fieldValue) !== null) {
        fieldStats.set(key, (fieldStats.get(key) ?? 0) + 1);
      }
    }
  }
  const fields = [...fieldStats.entries()].sort((a, b) => b[1] - a[1] || naturalCompare(a[0], b[0])).slice(0, MAX_CANDIDATE_FIELDS).map(([key]) => key);
  const measured = [];
  for (const field of fields) {
    const measurement = measureCandidate(left, right, [field]);
    if (measurement) measured.push(measurement);
  }
  for (let i = 0; i < fields.length; i++) {
    for (let j = i + 1; j < fields.length; j++) {
      const measurement = measureCandidate(left, right, [fields[i], fields[j]]);
      if (measurement) measured.push(measurement);
    }
  }
  measured.sort(compareCandidateMeasurements);
  return measured.map(({ candidate }) => candidate);
}
function measureCandidate(left, right, keys) {
  if (keys.length === 0) return null;
  const leftTokens = identityTokens(left, keys);
  const rightTokens = identityTokens(right, keys);
  if (leftTokens.present === 0 && rightTokens.present === 0) return null;
  const leftCoverage = ratio(leftTokens.present, left.length);
  const rightCoverage = ratio(rightTokens.present, right.length);
  const coverage = Math.min(leftCoverage, rightCoverage);
  const leftUniqueness = ratio(leftTokens.counts.size, leftTokens.present);
  const rightUniqueness = ratio(rightTokens.counts.size, rightTokens.present);
  const uniqueness = Math.min(leftUniqueness, rightUniqueness);
  let matchedDistinct = 0;
  for (const token of leftTokens.counts.keys()) {
    if (rightTokens.counts.has(token)) matchedDistinct++;
  }
  const overlap = ratio(
    matchedDistinct,
    Math.max(leftTokens.counts.size, rightTokens.counts.size)
  );
  const typeConsistency = candidateTypeConsistency(left, right, keys);
  const confidence = coverage * 0.25 + uniqueness * 0.25 + overlap * 0.4 + typeConsistency * 0.1;
  const reliable = confidence >= RELIABLE_CONFIDENCE && coverage >= RELIABLE_COVERAGE && uniqueness >= RELIABLE_UNIQUENESS && overlap >= RELIABLE_OVERLAP && typeConsistency >= RELIABLE_TYPE_CONSISTENCY;
  return {
    candidate: {
      keys: [...keys],
      confidence,
      coverage: {
        left: leftCoverage,
        right: rightCoverage,
        combined: coverage
      },
      uniqueness: {
        left: leftUniqueness,
        right: rightUniqueness,
        combined: uniqueness
      },
      overlap,
      typeConsistency,
      matchedDistinct,
      leftDistinct: leftTokens.counts.size,
      rightDistinct: rightTokens.counts.size,
      reliable
    },
    nameHint: keys.reduce((sum, key) => sum + identityNameHint(key), 0)
  };
}
function compareCandidateMeasurements(a, b) {
  const ac = a.candidate;
  const bc = b.candidate;
  return compareMetricDesc(ac.confidence, bc.confidence) || compareMetricDesc(ac.coverage.combined, bc.coverage.combined) || compareMetricDesc(ac.uniqueness.combined, bc.uniqueness.combined) || compareMetricDesc(ac.overlap, bc.overlap) || compareMetricDesc(ac.typeConsistency, bc.typeConsistency) || ac.keys.length - bc.keys.length || b.nameHint - a.nameHint || naturalCompare(ac.keys.join("\0"), bc.keys.join("\0"));
}
function compareMetricDesc(a, b) {
  return Math.abs(a - b) < 1e-9 ? 0 : b - a;
}
function identityNameHint(key) {
  const normalized = key.toLowerCase().replace(/[_-]/g, "");
  if (/^(id|key|uuid)$/.test(normalized)) return 4;
  if (/(id|key|uuid|code|ref|sku)$/.test(normalized)) return 3;
  if (/(name|number|no)$/.test(normalized)) return 1;
  return 0;
}
function identityTokens(values, keys) {
  let present = 0;
  const counts = /* @__PURE__ */ new Map();
  for (const value of values) {
    const token = identityToken(value, keys);
    if (!token) continue;
    present++;
    counts.set(token.token, (counts.get(token.token) ?? 0) + 1);
  }
  return { present, counts };
}
function candidateTypeConsistency(left, right, keys) {
  let sum = 0;
  for (const key of keys) {
    const counts = /* @__PURE__ */ new Map();
    let total2 = 0;
    for (const value of [...left, ...right]) {
      if (!isJsonObject(value) || !Object.prototype.hasOwnProperty.call(value, key)) continue;
      const field = value[key];
      const token = identityScalarToken(field);
      if (token === null) continue;
      const type = scalarTypeTag(field);
      counts.set(type, (counts.get(type) ?? 0) + 1);
      total2++;
    }
    let dominant = 0;
    for (const count of counts.values()) dominant = Math.max(dominant, count);
    sum += ratio(dominant, total2);
  }
  return ratio(sum, keys.length);
}
function groupIdentityValues(left, right, keys, location) {
  const groups = /* @__PURE__ */ new Map();
  const add = (side, value, index) => {
    const identity = identityToken(value, keys);
    const missing = identity === null;
    const token = missing ? "\0missing" : identity.token;
    let group = groups.get(token);
    if (!group) {
      group = {
        token,
        label: missing ? `<missing ${keys.join(" + ")}>` : identity.label,
        left: [],
        right: [],
        missing
      };
      groups.set(token, group);
    }
    group[side].push({
      value,
      index,
      path: `${side === "left" ? location.leftPath : location.rightPath}[${index}]`
    });
  };
  left.forEach((value, index) => add("left", value, index));
  right.forEach((value, index) => add("right", value, index));
  return [...groups.values()];
}
function identityToken(value, keys) {
  if (!isJsonObject(value)) return null;
  const parts = [];
  const labels = [];
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) return null;
    const field = value[key];
    const token = identityScalarToken(field);
    if (token === null) return null;
    parts.push(`${key.length}:${key}=${token}`);
    labels.push(`${key}=${previewValue(field)}`);
  }
  return {
    token: parts.join("|"),
    label: labels.join(" + ")
  };
}
function identityScalarToken(value) {
  if (value === null || value === void 0) return null;
  if (isLosslessNumber(value)) return `n:${value.toString().length}:${value.toString()}`;
  switch (typeof value) {
    case "string":
      return `s:${value.length}:${value}`;
    case "number":
      return Number.isFinite(value) ? `n:${String(value).length}:${String(value)}` : null;
    case "boolean":
      return value ? "b:1" : "b:0";
    default:
      return null;
  }
}
function scalarTypeTag(value) {
  if (isLosslessNumber(value)) return "number";
  return typeof value;
}
function groupByCanonical(values, basePath) {
  const groups = /* @__PURE__ */ new Map();
  values.forEach((value, index) => {
    const token = canonicalValue(value);
    const group = groups.get(token) ?? [];
    group.push({ value, index, path: `${basePath}[${index}]` });
    groups.set(token, group);
  });
  return groups;
}
function pairCanonicalExact(left, right) {
  const rightByToken = /* @__PURE__ */ new Map();
  for (const value of right) {
    const token = canonicalValue(value.value);
    const group = rightByToken.get(token) ?? [];
    group.push(value);
    rightByToken.set(token, group);
  }
  const pairs = [];
  const leftRemaining = [];
  const usedRight = /* @__PURE__ */ new Set();
  for (const leftValue of left) {
    const candidates = rightByToken.get(canonicalValue(leftValue.value));
    if (!candidates?.length) {
      leftRemaining.push(leftValue);
      continue;
    }
    const sameIndex = candidates.findIndex((candidate) => candidate.index === leftValue.index);
    const [rightValue] = candidates.splice(sameIndex >= 0 ? sameIndex : 0, 1);
    usedRight.add(rightValue);
    pairs.push([leftValue, rightValue]);
  }
  return {
    pairs,
    leftRemaining,
    rightRemaining: right.filter((value) => !usedRight.has(value))
  };
}
function pairSameIndexFirst(left, right) {
  const rightRemaining = new Map(right.map((value) => [value.index, value]));
  const leftRemaining = [];
  const pairs = [];
  for (const leftValue of left) {
    const sameIndex = rightRemaining.get(leftValue.index);
    if (sameIndex) {
      pairs.push([leftValue, sameIndex]);
      rightRemaining.delete(leftValue.index);
    } else {
      leftRemaining.push(leftValue);
    }
  }
  const remainingRight = [...rightRemaining.values()].sort((a, b) => a.index - b.index);
  const count = Math.max(leftRemaining.length, remainingRight.length);
  for (let i = 0; i < count; i++) {
    pairs.push([leftRemaining[i], remainingRight[i]]);
  }
  return pairs;
}
function sortAlignedRows(rows, displayMode) {
  if (displayMode === "aligned") {
    rows.sort(
      (a, b) => naturalCompare(a.label, b.label) || (a.left?.index ?? Number.MAX_SAFE_INTEGER) - (b.left?.index ?? Number.MAX_SAFE_INTEGER) || (a.right?.index ?? Number.MAX_SAFE_INTEGER) - (b.right?.index ?? Number.MAX_SAFE_INTEGER)
    );
  } else {
    rows.sort(
      (a, b) => (a.left?.index ?? Number.MAX_SAFE_INTEGER) - (b.left?.index ?? Number.MAX_SAFE_INTEGER) || (a.right?.index ?? Number.MAX_SAFE_INTEGER) - (b.right?.index ?? Number.MAX_SAFE_INTEGER)
    );
  }
}
function groupLabel(left, right) {
  return previewValue(left?.[0]?.value ?? right?.[0]?.value);
}
function allObjects(values) {
  return values.every(isJsonObject);
}
function allScalars(values) {
  return values.every((value) => !Array.isArray(value) && !isJsonObject(value));
}
function allArrays(values) {
  return values.every(Array.isArray);
}
function isJsonObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !isLosslessNumber(value);
}
function scalarEqual(left, right) {
  if (isLosslessNumber(left) || isLosslessNumber(right)) {
    if (valueType(left) !== "number" || valueType(right) !== "number") return false;
    return exactNumberText(left) === exactNumberText(right);
  }
  return Object.is(left, right) || left === right;
}
function exactNumberText(value) {
  return isLosslessNumber(value) ? value.toString() : String(value);
}
function valueType(value) {
  if (value === null) return "null";
  if (isLosslessNumber(value)) return "number";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
function previewValue(value, maxLength = 120) {
  let text;
  if (value === void 0) return "";
  if (value === null) return "null";
  if (isLosslessNumber(value)) return value.toString();
  if (Array.isArray(value)) return `[${value.length} item${value.length === 1 ? "" : "s"}]`;
  if (isJsonObject(value)) {
    const count = Object.keys(value).length;
    return `{${count} key${count === 1 ? "" : "s"}}`;
  }
  if (typeof value === "string") text = JSON.stringify(value);
  else if (typeof value === "number") text = String(value);
  else if (typeof value === "boolean") text = String(value);
  else text = String(value);
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}\u2026`;
}
function canonicalValue(value) {
  if (value === null) return "z";
  if (isLosslessNumber(value)) {
    const text = value.toString();
    return `n${text.length}:${text}`;
  }
  switch (typeof value) {
    case "string":
      return `s${value.length}:${value}`;
    case "number": {
      const text = String(value);
      return `n${text.length}:${text}`;
    }
    case "boolean":
      return value ? "b1" : "b0";
    case "undefined":
      return "u";
    case "object":
      if (Array.isArray(value)) {
        return `a${value.length}:[${value.map(canonicalValue).join(",")}]`;
      }
      if (isJsonObject(value)) {
        const keys = Object.keys(value).sort(canonicalKeyCompare);
        return `o${keys.length}:{${keys.map((key) => `${key.length}:${key}=${canonicalValue(value[key])}`).join(",")}}`;
      }
      return `x:${String(value)}`;
    default:
      return `${typeof value}:${String(value)}`;
  }
}
function sameKeys(left, right) {
  return left.length === right.length && left.every((key, index) => key === right[index]);
}
function naturalCompare(left, right) {
  return naturalCollator.compare(left, right);
}
function canonicalKeyCompare(left, right) {
  return naturalCompare(left, right) || (left < right ? -1 : left > right ? 1 : 0);
}
function ratio(numerator, denominator) {
  return denominator === 0 ? 0 : numerator / denominator;
}
function roundMetric(value) {
  return Math.round(value * 1e4) / 1e4;
}

// unused-url:../node_modules/@bokuweb/zstd-wasm/dist/web/zstd.wasm?url
var zstd_default = "";

// src/mcp/zstd-native.ts
import * as zlib from "node:zlib";
var MISSING = "reading Zstd-compressed files needs Node.js 22.15 or newer";
async function init(_path) {
  if (typeof zlib.zstdDecompressSync !== "function") throw new Error(`${MISSING}; this is ${process.version}`);
}
var plain = (bytes) => new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
function decompress(bytes, options = {}) {
  const limit = options.defaultHeapSize;
  return plain(zlib.zstdDecompressSync(bytes, limit === void 0 ? {} : { maxOutputLength: Math.max(1, limit) }));
}
function compress(bytes, level = 3) {
  return plain(zlib.zstdCompressSync(bytes, { params: { [zlib.constants.ZSTD_c_compressionLevel]: level } }));
}

// src/codec.ts
var zstdP = null;
function loadZstd() {
  if (!zstdP) {
    zstdP = (async () => {
      await init(zstd_default);
      return {
        compress,
        decompress
      };
    })();
  }
  return zstdP;
}
var ZSTD_MAGIC = [40, 181, 47, 253];
var utf8Encoder = new TextEncoder();
var fatalUtf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
var DEFAULT_MAX_DECODED_BYTES = 64 * 1024 * 1024;
function hasZstdMagic(bytes) {
  return bytes.length >= ZSTD_MAGIC.length && ZSTD_MAGIC.every((byte, index) => bytes[index] === byte);
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let bin = "";
  const CHUNK2 = 32768;
  for (let i = 0; i < bytes.length; i += CHUNK2) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK2));
  }
  return btoa(bin);
}
function normalizeB64(s) {
  return s.replace(/\s+/g, "");
}
function inspectBase64Shape(input) {
  const compact = normalizeB64(input);
  if (!compact) return { error: "base64 value is empty" };
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(compact)) {
    return { error: "base64 contains invalid characters or padding" };
  }
  if (/[+/]/.test(compact) && /[-_]/.test(compact)) {
    return { error: "base64 mixes standard and URL-safe alphabets" };
  }
  const firstPadding = compact.indexOf("=");
  const core = firstPadding === -1 ? compact : compact.slice(0, firstPadding);
  const suppliedPadding = compact.length - core.length;
  if (core.length % 4 === 1) return { error: "base64 has an invalid length" };
  const requiredPadding = (4 - core.length % 4) % 4;
  if (suppliedPadding !== 0 && suppliedPadding !== requiredPadding) {
    return { error: "base64 has non-canonical padding" };
  }
  const variant = /[-_]/.test(core) ? "url-safe" : "standard";
  const canonical = core.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(requiredPadding);
  return { canonical, variant };
}
function decodeBase64(input) {
  const shape = inspectBase64Shape(input);
  if ("error" in shape) return shape;
  try {
    return { bytes: b64ToBytes(shape.canonical), variant: shape.variant };
  } catch {
    return { error: "base64 could not be decoded" };
  }
}
function sniffBase64Zstd(input) {
  const shape = inspectBase64Shape(input);
  if ("error" in shape) return { matches: false };
  try {
    const head = shape.canonical.slice(0, 8);
    const headPadded = head.replace(/=+$/, "") + "=".repeat((4 - head.replace(/=+$/, "").length % 4) % 4);
    return { matches: hasZstdMagic(b64ToBytes(headPadded)), variant: shape.variant };
  } catch {
    return { matches: false };
  }
}
function byteLength(text) {
  return utf8Encoder.encode(text).byteLength;
}
function stripOneBom(text) {
  return text.charCodeAt(0) === 65279 ? text.slice(1) : text;
}
function isValidJsonText(text) {
  try {
    JSON.parse(stripOneBom(text));
    return true;
  } catch {
    return false;
  }
}
function isJsonish(text) {
  const trimmed = stripOneBom(text).trimStart();
  const first = trimmed[0];
  if (!first) return false;
  if (/[\[{"\-0-9]/.test(first)) return true;
  return /^(?:true|false|null)\b/.test(trimmed);
}
function decodeSqlSingleQuoted(body) {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== "'") {
      out += body[i];
      continue;
    }
    if (body[i + 1] !== "'") return null;
    out += "'";
    i++;
  }
  return out;
}
function decodePostgresEscapeString(body) {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "'") {
      if (body[i + 1] !== "'") return null;
      out += "'";
      i++;
      continue;
    }
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    if (++i >= body.length) return null;
    const escaped = body[i];
    const simple = {
      b: "\b",
      f: "\f",
      n: "\n",
      r: "\r",
      t: "	",
      "\\": "\\",
      "'": "'",
      '"': '"'
    };
    if (simple[escaped] !== void 0) {
      out += simple[escaped];
      continue;
    }
    if (escaped === "x") {
      const hex = body.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 2;
      continue;
    }
    out += escaped;
  }
  return out;
}
function decodeDoubleQuotedCell(value) {
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed === "string") return parsed;
  } catch {
  }
  const body = value.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '"') {
      out += body[i];
      continue;
    }
    if (body[i + 1] !== '"') return null;
    out += '"';
    i++;
  }
  return out;
}
var MAX_STRINGIFIED_LAYERS = 8;
function peelStringifiedJson(literal) {
  let text = literal;
  let layers = 0;
  while (layers < MAX_STRINGIFIED_LAYERS && text.trimStart().startsWith('"')) {
    let inner;
    try {
      inner = JSON.parse(text);
    } catch {
      return null;
    }
    if (typeof inner !== "string") return null;
    text = inner;
    layers++;
  }
  const first = text.trimStart()[0];
  if (layers === 0 || first !== "{" && first !== "[" || !isValidJsonText(text)) return null;
  return { text, layers };
}
function startsBytea(value) {
  return /^\\{1,2}[xX]/.test(value);
}
function isStrongBase64ZstdPrefix(value) {
  const compact = normalizeB64(value);
  return compact.startsWith("KLUv/") || compact.startsWith("KLUv_");
}
function looksLikeEncodedText(value) {
  return sniffByteaZstd(value) || sniffBase64Zstd(value).matches;
}
function prepareText(input) {
  const trimmed = input.trim();
  const inputLength = byteLength(input);
  if (!trimmed) return { text: trimmed, wrapper: "none" };
  const eString = /^([eE])'/.test(trimmed);
  if (eString || trimmed.startsWith("'")) {
    if (!trimmed.endsWith("'") || trimmed.length < (eString ? 3 : 2)) {
      return {
        text: trimmed,
        wrapper: eString ? "postgres-e-string" : "sql-single-quoted",
        error: { code: "invalid-sql-cell", message: "quoted SQL cell is not terminated", stage: "sql-cell" }
      };
    }
    const start = eString ? 2 : 1;
    const body = trimmed.slice(start, -1);
    const text = eString ? decodePostgresEscapeString(body) : decodeSqlSingleQuoted(body);
    if (text === null) {
      return {
        text: trimmed,
        wrapper: eString ? "postgres-e-string" : "sql-single-quoted",
        error: { code: "invalid-sql-cell", message: "quoted SQL cell contains an invalid escape", stage: "sql-cell" }
      };
    }
    return {
      text,
      wrapper: eString ? "postgres-e-string" : "sql-single-quoted",
      layer: {
        kind: "sql-cell",
        inputByteLength: inputLength,
        outputByteLength: byteLength(text),
        detail: eString ? "PostgreSQL escape string" : "single-quoted SQL cell"
      }
    };
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    const originalIsJson = isValidJsonText(input);
    const peeled = originalIsJson ? peelStringifiedJson(trimmed) : null;
    if (peeled) {
      return {
        text: peeled.text,
        wrapper: "json-string",
        layer: {
          kind: "json-string",
          inputByteLength: inputLength,
          outputByteLength: byteLength(peeled.text),
          detail: peeled.layers === 1 ? "stringified JSON" : `stringified JSON \xD7${peeled.layers}`
        }
      };
    }
    const text = decodeDoubleQuotedCell(trimmed);
    const useful = text !== null && (looksLikeEncodedText(text) || !originalIsJson && isValidJsonText(text));
    if (useful && text !== null) {
      return {
        text,
        wrapper: "double-quoted-cell",
        layer: {
          kind: "sql-cell",
          inputByteLength: inputLength,
          outputByteLength: byteLength(text),
          detail: originalIsJson ? "quoted clipboard cell" : "CSV-style quoted cell"
        }
      };
    }
  }
  if (startsBytea(trimmed)) return { text: trimmed, wrapper: "none" };
  return { text: input, wrapper: "none" };
}
function byteaToBytes(input) {
  const prefix = input.match(/^(\\{1,2})[xX]/);
  if (!prefix) return { error: "PostgreSQL bytea must start with \\x" };
  const hex = input.slice(prefix[0].length);
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return { error: "PostgreSQL bytea hex is empty, odd-length, or malformed" };
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
function sniffByteaZstd(input) {
  const prefix = input.match(/^(\\{1,2})[xX]/);
  if (!prefix) return false;
  const hex = input.slice(prefix[0].length);
  return hex.length >= ZSTD_MAGIC.length * 2 && hex.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hex) && hex.slice(0, ZSTD_MAGIC.length * 2).toLowerCase() === "28b52ffd";
}
function firstPayloadCharacter(input) {
  let index = 0;
  if (input.charCodeAt(0) === 65279) index++;
  while (index < input.length) {
    const code = input.charCodeAt(index);
    if (code !== 9 && code !== 10 && code !== 13 && code !== 32) break;
    index++;
  }
  return index;
}
function quotedTextCouldWrapPayload(input, quoteIndex) {
  let index = quoteIndex + 1;
  while (index < input.length) {
    const code = input.charCodeAt(index);
    if (code !== 9 && code !== 10 && code !== 13 && code !== 32) break;
    index++;
  }
  if (input[index] === "{" || input[index] === "[") return true;
  if (input[index] === "\\" && input[index + 1] === '"') return true;
  if (input[index] === "\\" && (input[index + 1]?.toLowerCase() === "x" || input[index + 1] === "\\" && input[index + 2]?.toLowerCase() === "x")) {
    return true;
  }
  let prefix = "";
  while (index < input.length && prefix.length < 5) {
    const code = input.charCodeAt(index);
    if (code === 9 || code === 10 || code === 13 || code === 32) {
      index++;
      continue;
    }
    if (input[index] === "\\" && input[index + 1] === "/") {
      prefix += "/";
      index += 2;
      continue;
    }
    prefix += input[index++];
  }
  if (prefix === "KLUv/" || prefix === "KLUv_") return true;
  for (let cursor = quoteIndex + 1; cursor < input.length; cursor++) {
    if (input[cursor] === "\\") {
      cursor++;
      continue;
    }
    if (input[cursor] !== '"') continue;
    return input[cursor + 1] === '"';
  }
  return false;
}
function sniffOrdinaryJsonPrefix(input) {
  const index = firstPayloadCharacter(input);
  const first = input[index];
  if (!first) return false;
  if (first === "{" || first === "[" || first === "-" || first >= "0" && first <= "9") return true;
  if (first === "t") return input.startsWith("true", index);
  if (first === "f") return input.startsWith("false", index);
  if (first === "n") return input.startsWith("null", index);
  if (first === '"') return !quotedTextCouldWrapPayload(input, index);
  return false;
}
function sniffPayloadText(input) {
  if (sniffOrdinaryJsonPrefix(input)) {
    return { recognized: true, format: "json-text", wrapper: "none", requiresWasm: false };
  }
  const prepared = prepareText(input);
  if (prepared.error) {
    return { recognized: false, format: "unknown", wrapper: prepared.wrapper, requiresWasm: false };
  }
  const value = prepared.text;
  if (isValidJsonText(value)) {
    return { recognized: true, format: "json-text", wrapper: prepared.wrapper, requiresWasm: false };
  }
  if (startsBytea(value)) {
    if (sniffByteaZstd(value)) {
      return {
        recognized: true,
        format: "postgres-bytea-zstd",
        wrapper: prepared.wrapper,
        requiresWasm: true
      };
    }
    return { recognized: false, format: "unknown", wrapper: prepared.wrapper, requiresWasm: false };
  }
  const base64 = sniffBase64Zstd(value);
  if (base64.matches) {
    return {
      recognized: true,
      format: base64.variant === "url-safe" ? "base64url-zstd" : "base64-zstd",
      wrapper: prepared.wrapper,
      requiresWasm: true
    };
  }
  return { recognized: false, format: "unknown", wrapper: prepared.wrapper, requiresWasm: false };
}
function emptyMetadata(inputKind, inputByteLength, maxDecodedBytes) {
  return {
    format: "unknown",
    inputKind,
    inputByteLength,
    wrapper: "none",
    layers: [],
    maxDecodedBytes
  };
}
function failure(metadata, code, message, stage) {
  return { ok: false, error: { code, message, stage }, metadata };
}
function successFromJson(text, bytes, metadata) {
  metadata.decodedByteLength = bytes.byteLength;
  if (bytes.byteLength > metadata.maxDecodedBytes) {
    return failure(
      metadata,
      "too-large",
      `decoded payload is ${bytes.byteLength} bytes; limit is ${metadata.maxDecodedBytes} bytes`
    );
  }
  if (!isValidJsonText(text)) {
    return failure(metadata, "invalid-json", "decoded text is valid UTF-8 but not valid JSON", "json");
  }
  metadata.layers.push({
    kind: "json",
    inputByteLength: bytes.byteLength,
    outputByteLength: bytes.byteLength,
    detail: "syntax validated without parse/stringify"
  });
  return { ok: true, text, bytes: bytes.slice(), metadata };
}
function decodeUtf8(bytes) {
  try {
    return fatalUtf8Decoder.decode(bytes);
  } catch {
    return null;
  }
}
function readZstdFrameContentSize(bytes) {
  if (!hasZstdMagic(bytes) || bytes.length < 5) return null;
  const descriptor = bytes[4];
  if ((descriptor & 8) !== 0) return null;
  const contentSizeFlag = descriptor >>> 6;
  const singleSegment = (descriptor & 32) !== 0;
  const dictionaryFlag = descriptor & 3;
  let offset = 5;
  if (!singleSegment) offset++;
  const dictionarySize = dictionaryFlag === 0 ? 0 : dictionaryFlag === 1 ? 1 : dictionaryFlag === 2 ? 2 : 4;
  offset += dictionarySize;
  const contentSizeBytes = contentSizeFlag === 0 ? singleSegment ? 1 : 0 : contentSizeFlag === 1 ? 2 : contentSizeFlag === 2 ? 4 : 8;
  if (contentSizeBytes === 0) return null;
  if (offset + contentSizeBytes > bytes.length) return null;
  let size = 0n;
  for (let i = 0; i < contentSizeBytes; i++) size |= BigInt(bytes[offset + i]) << BigInt(8 * i);
  if (contentSizeBytes === 2) size += 256n;
  return size;
}
function splitZstdFrames(bytes) {
  const frames = [];
  let offset = 0;
  while (offset < bytes.length) {
    const frame = bytes.subarray(offset);
    if (frame.length >= 8 && (frame[0] & 240) === 80 && frame[1] === 42 && frame[2] === 77 && frame[3] === 24) {
      offset += 8 + ((frame[4] | frame[5] << 8 | frame[6] << 16 | frame[7] << 24) >>> 0);
      continue;
    }
    if (!hasZstdMagic(frame) || frame.length < 5) return null;
    const descriptor = frame[4];
    const singleSegment = (descriptor & 32) !== 0;
    const contentSizeFlag = descriptor >>> 6;
    const dictionaryFlag = descriptor & 3;
    let cursor = 5 + (singleSegment ? 0 : 1) + (dictionaryFlag === 3 ? 4 : dictionaryFlag) + (contentSizeFlag === 0 ? singleSegment ? 1 : 0 : 1 << contentSizeFlag);
    for (; ; ) {
      if (cursor + 3 > frame.length) return null;
      const header = frame[cursor] | frame[cursor + 1] << 8 | frame[cursor + 2] << 16;
      const blockType = header >>> 1 & 3;
      if (blockType === 3) return null;
      cursor += 3 + (blockType === 1 ? 1 : header >>> 3);
      if ((header & 1) !== 0) break;
    }
    if ((descriptor & 4) !== 0) cursor += 4;
    if (cursor > frame.length) return null;
    frames.push(frame.subarray(0, cursor));
    offset += cursor;
  }
  return offset === bytes.length && frames.length > 0 ? frames : null;
}
async function decompressJson(compressed, metadata) {
  const frames = splitZstdFrames(compressed) ?? [compressed];
  let declaredSize = 0n;
  let declaredSeen = 0n;
  for (const frame of frames) {
    const size = readZstdFrameContentSize(frame);
    if (size === null) declaredSize = null;
    else {
      declaredSeen += size;
      if (declaredSize !== null) declaredSize += size;
    }
  }
  if (declaredSize !== null) metadata.declaredDecodedByteLength = declaredSize.toString();
  if (declaredSeen > BigInt(metadata.maxDecodedBytes)) {
    return failure(
      metadata,
      "too-large",
      `Zstd ${frames.length === 1 ? "frame declares" : `${frames.length} frames declare`} ${declaredSeen} decoded bytes; limit is ${metadata.maxDecodedBytes} bytes`,
      "zstd"
    );
  }
  let bytes;
  try {
    const zstd = await loadZstd();
    const pieces = [];
    let decodedLength = 0;
    for (const frame of frames) {
      const piece = zstd.decompress(frame, { defaultHeapSize: metadata.maxDecodedBytes - decodedLength }).slice();
      pieces.push(piece);
      decodedLength += piece.byteLength;
      if (decodedLength > metadata.maxDecodedBytes) break;
    }
    bytes = pieces.length === 1 ? pieces[0] : new Uint8Array(decodedLength);
    if (pieces.length > 1) {
      let at = 0;
      for (const piece of pieces) {
        bytes.set(piece, at);
        at += piece.byteLength;
      }
    }
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return failure(metadata, "decompression-failed", `Zstd decompression failed: ${detail}`, "zstd");
  }
  metadata.layers.push({
    kind: "zstd",
    inputByteLength: compressed.byteLength,
    outputByteLength: bytes.byteLength,
    detail: declaredSize === null ? "bounded destination (frame size unavailable)" : "declared-size preflight"
  });
  metadata.decodedByteLength = bytes.byteLength;
  if (bytes.byteLength > metadata.maxDecodedBytes) {
    return failure(
      metadata,
      "too-large",
      `decoded payload is ${bytes.byteLength} bytes; limit is ${metadata.maxDecodedBytes} bytes`,
      "zstd"
    );
  }
  const text = decodeUtf8(bytes);
  if (text === null) {
    return failure(metadata, "invalid-utf8", "decompressed bytes are not valid UTF-8", "zstd");
  }
  return successFromJson(text, bytes, metadata);
}
async function decodeJsonPayload(input, options = {}) {
  const maxDecodedBytes = options.maxDecodedBytes ?? DEFAULT_MAX_DECODED_BYTES;
  if (!Number.isSafeInteger(maxDecodedBytes) || maxDecodedBytes < 0) {
    throw new RangeError("maxDecodedBytes must be a non-negative safe integer");
  }
  if (typeof input !== "string") {
    const source = input instanceof Uint8Array ? input.slice() : new Uint8Array(input.slice(0));
    const metadata2 = emptyMetadata("bytes", source.byteLength, maxDecodedBytes);
    if (source.byteLength === 0) return failure(metadata2, "empty-input", "payload is empty");
    if (hasZstdMagic(source)) {
      metadata2.format = "raw-zstd";
      metadata2.compressedByteLength = source.byteLength;
      return decompressJson(source, metadata2);
    }
    if (source.byteLength > maxDecodedBytes) {
      metadata2.format = "json-bytes";
      metadata2.decodedByteLength = source.byteLength;
      return failure(
        metadata2,
        "too-large",
        `decoded payload is ${source.byteLength} bytes; limit is ${maxDecodedBytes} bytes`
      );
    }
    const text = decodeUtf8(source);
    if (text === null) return failure(metadata2, "invalid-utf8", "input bytes are neither Zstd nor valid UTF-8");
    metadata2.format = "json-bytes";
    return successFromJson(text, source, metadata2);
  }
  const inputBytes = utf8Encoder.encode(input);
  const metadata = emptyMetadata("text", inputBytes.byteLength, maxDecodedBytes);
  if (!input.trim()) return failure(metadata, "empty-input", "payload is empty");
  const prepared = prepareText(input);
  metadata.wrapper = prepared.wrapper;
  if (prepared.layer) metadata.layers.push(prepared.layer);
  if (prepared.error) return { ok: false, error: prepared.error, metadata };
  const value = prepared.text;
  if (isValidJsonText(value)) {
    metadata.format = "json-text";
    return successFromJson(value, utf8Encoder.encode(value), metadata);
  }
  if (startsBytea(value)) {
    const decoded2 = byteaToBytes(value);
    if (!(decoded2 instanceof Uint8Array)) {
      return failure(metadata, "invalid-bytea", decoded2.error, "postgres-bytea-hex");
    }
    metadata.layers.push({
      kind: "postgres-bytea-hex",
      inputByteLength: byteLength(value),
      outputByteLength: decoded2.byteLength
    });
    if (!hasZstdMagic(decoded2)) {
      return failure(metadata, "not-zstd", "PostgreSQL bytea does not contain a Zstd frame", "postgres-bytea-hex");
    }
    metadata.format = "postgres-bytea-zstd";
    metadata.compressedByteLength = decoded2.byteLength;
    return decompressJson(decoded2, metadata);
  }
  const decoded = decodeBase64(value);
  if ("bytes" in decoded && hasZstdMagic(decoded.bytes)) {
    metadata.format = decoded.variant === "url-safe" ? "base64url-zstd" : "base64-zstd";
    metadata.compressedByteLength = decoded.bytes.byteLength;
    metadata.layers.push({
      kind: "base64",
      inputByteLength: byteLength(value),
      outputByteLength: decoded.bytes.byteLength,
      detail: decoded.variant
    });
    return decompressJson(decoded.bytes, metadata);
  }
  if (isStrongBase64ZstdPrefix(value) && !("bytes" in decoded)) {
    return failure(metadata, "invalid-base64", decoded.error, "base64");
  }
  if ("bytes" in decoded && isStrongBase64ZstdPrefix(value)) {
    return failure(metadata, "not-zstd", "base64 prefix resembles Zstd but frame magic is incomplete", "base64");
  }
  if ("bytes" in decoded) {
    const text = decodeUtf8(decoded.bytes);
    if (text !== null && isJsonish(text)) {
      metadata.format = decoded.variant === "url-safe" ? "base64url-json" : "base64-json";
      metadata.layers.push({
        kind: "base64",
        inputByteLength: byteLength(value),
        outputByteLength: decoded.bytes.byteLength,
        detail: decoded.variant
      });
      return successFromJson(text, decoded.bytes, metadata);
    }
  }
  if (isJsonish(value)) {
    metadata.format = "json-text";
    return failure(metadata, "invalid-json", "text resembles JSON but has invalid syntax", "json");
  }
  return failure(metadata, "unsupported-format", "payload is not JSON or a recognized Zstd encoding");
}
async function compressToBytes(text, level = 3) {
  const zstd = await loadZstd();
  return zstd.compress(utf8Encoder.encode(text), level);
}
function bytesToBytea(bytes) {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return `\\x${hex}`;
}
async function encodePayload(text, format, level = 3) {
  if (format === "base64") return bytesToB64(utf8Encoder.encode(text));
  const bytes = await compressToBytes(text, level);
  return format === "bytea-zstd" ? bytesToBytea(bytes) : bytesToB64(bytes);
}

// src/transport.ts
var KIBIBYTE = 1024;
var MEBIBYTE = 1024 * KIBIBYTE;
var DEFAULT_TRANSPORT_BUDGETS = Object.freeze([
  Object.freeze({
    id: "kafka-800-kib",
    label: "Kafka 800 KiB",
    limitBytes: 800 * KIBIBYTE,
    measure: "envelope",
    warnAtFraction: 0.8
  }),
  Object.freeze({
    id: "lambda-5-mib",
    label: "Lambda 5 MiB",
    limitBytes: 5 * MEBIBYTE,
    measure: "envelope",
    warnAtFraction: 0.8
  })
]);
var encoder = new TextEncoder();
var DEFAULT_ENVELOPE = Object.freeze({ kind: "none" });
var DEFAULT_WARNING_FRACTION = 0.8;
function utf8ByteLength(text) {
  return encoder.encode(text).byteLength;
}
function standardBase64Characters(byteLength2) {
  assertSafeByteLength(byteLength2, "byteLength");
  const characters = Math.ceil(byteLength2 / 3) * 4;
  assertSafeByteLength(characters, "Base64 character count");
  return characters;
}
function standardBase64PaddingCharacters(byteLength2) {
  assertSafeByteLength(byteLength2, "byteLength");
  if (byteLength2 === 0 || byteLength2 % 3 === 0) return 0;
  return 3 - byteLength2 % 3;
}
function inspectTransportWithZstdBytes(serializedJson, zstdByteLength, options = {}) {
  assertSafeByteLength(zstdByteLength, "zstdByteLength");
  const jsonBytes = utf8ByteLength(serializedJson);
  const base64Characters = standardBase64Characters(zstdByteLength);
  const envelopeSpec = options.envelope ?? DEFAULT_ENVELOPE;
  const envelope = measureEnvelope(base64Characters, envelopeSpec);
  const sizes = {
    json: jsonBytes,
    zstd: zstdByteLength,
    base64: base64Characters,
    envelope: envelope.bytes
  };
  return {
    json: { bytes: jsonBytes },
    zstd: {
      bytes: zstdByteLength,
      ratioToJson: ratio2(zstdByteLength, jsonBytes),
      factorVsJson: ratio2(jsonBytes, zstdByteLength),
      savedBytesVsJson: jsonBytes - zstdByteLength,
      savedFractionVsJson: jsonBytes === 0 ? null : (jsonBytes - zstdByteLength) / jsonBytes
    },
    base64: {
      characters: base64Characters,
      bytes: base64Characters,
      paddingCharacters: standardBase64PaddingCharacters(zstdByteLength),
      overheadBytesVsZstd: base64Characters - zstdByteLength,
      overheadFractionVsZstd: zstdByteLength === 0 ? null : (base64Characters - zstdByteLength) / zstdByteLength
    },
    envelope,
    budgets: evaluateTransportBudgets(sizes, options.budgets ?? DEFAULT_TRANSPORT_BUDGETS)
  };
}
async function inspectTransport(serializedJson, options = {}) {
  const compressionLevel = options.compressionLevel ?? 3;
  const compressed = await compressToBytes(serializedJson, compressionLevel);
  const inspection = inspectTransportWithZstdBytes(
    serializedJson,
    compressed.byteLength,
    options
  );
  return {
    ...inspection,
    zstd: {
      ...inspection.zstd,
      compressionLevel
    }
  };
}
function evaluateTransportBudgets(sizes, budgets) {
  return budgets.map((budget) => {
    assertBudget(budget);
    const measure = budget.measure ?? "envelope";
    const measuredBytes = sizes[measure];
    assertSafeByteLength(measuredBytes, `${measure} size`);
    const warnAtFraction = budget.warnAtFraction ?? DEFAULT_WARNING_FRACTION;
    const warnAtBytes = Math.ceil(budget.limitBytes * warnAtFraction);
    const exceeded = measuredBytes > budget.limitBytes;
    const nearLimit = !exceeded && measuredBytes >= warnAtBytes;
    return {
      id: budget.id,
      label: budget.label,
      measure,
      status: exceeded ? "exceeded" : nearLimit ? "near-limit" : "within",
      measuredBytes,
      limitBytes: budget.limitBytes,
      warnAtBytes,
      usageFraction: measuredBytes / budget.limitBytes,
      headroomBytes: budget.limitBytes - measuredBytes,
      overByBytes: Math.max(0, measuredBytes - budget.limitBytes)
    };
  });
}
function measureEnvelope(base64Bytes, envelope) {
  let framingBytes;
  switch (envelope.kind) {
    case "none":
      framingBytes = 0;
      break;
    case "prefix-suffix":
      framingBytes = checkedSum([
        utf8ByteLength(envelope.prefix ?? ""),
        utf8ByteLength(envelope.suffix ?? "")
      ]);
      break;
    case "template": {
      const placeholder = envelope.placeholder ?? "{{payload}}";
      if (!placeholder) throw new Error("Envelope template placeholder must not be empty");
      const first = envelope.template.indexOf(placeholder);
      if (first < 0 || envelope.template.indexOf(placeholder, first + placeholder.length) >= 0) {
        throw new Error("Envelope template must contain its placeholder exactly once");
      }
      framingBytes = checkedSum([
        utf8ByteLength(envelope.template.slice(0, first)),
        utf8ByteLength(envelope.template.slice(first + placeholder.length))
      ]);
      break;
    }
    case "json-field":
      framingBytes = jsonFieldFramingBytes(envelope);
      break;
    default:
      return assertNever(envelope);
  }
  const bytes = checkedSum([base64Bytes, framingBytes]);
  return {
    kind: envelope.kind,
    bytes,
    framingBytes,
    overheadBytesVsBase64: framingBytes
  };
}
function jsonFieldFramingBytes(envelope) {
  const before = envelope.beforeFields ?? [];
  const after = envelope.afterFields ?? [];
  const seen = /* @__PURE__ */ new Set();
  const beforeFragments = before.map((field) => serializeStaticField(field, seen));
  if (seen.has(envelope.fieldName)) {
    throw new Error(`Duplicate JSON envelope field: ${envelope.fieldName}`);
  }
  seen.add(envelope.fieldName);
  const afterFragments = after.map((field) => serializeStaticField(field, seen));
  const payloadKey = JSON.stringify(envelope.fieldName);
  const prefixMembers = beforeFragments.length ? `${beforeFragments.join(",")},` : "";
  const suffixMembers = afterFragments.length ? `,${afterFragments.join(",")}` : "";
  const exactPrefix = `{${prefixMembers}${payloadKey}:"`;
  const exactSuffix = `"${suffixMembers}}`;
  return checkedSum([utf8ByteLength(exactPrefix), utf8ByteLength(exactSuffix)]);
}
function serializeStaticField(field, seen) {
  if (seen.has(field.name)) throw new Error(`Duplicate JSON envelope field: ${field.name}`);
  seen.add(field.name);
  const serialized = JSON.stringify(field.value);
  if (serialized === void 0) {
    throw new Error(`JSON envelope field ${field.name} is not serializable`);
  }
  return `${JSON.stringify(field.name)}:${serialized}`;
}
function ratio2(numerator, denominator) {
  return denominator === 0 ? null : numerator / denominator;
}
function checkedSum(parts) {
  const total2 = parts.reduce((sum, part) => sum + part, 0);
  assertSafeByteLength(total2, "calculated byte length");
  return total2;
}
function assertSafeByteLength(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
}
function assertBudget(budget) {
  if (!budget.id || !budget.label) throw new Error("Transport budgets require an id and label");
  if (!Number.isSafeInteger(budget.limitBytes) || budget.limitBytes <= 0) {
    throw new RangeError(`Budget ${budget.id} limitBytes must be a positive safe integer`);
  }
  const warnAtFraction = budget.warnAtFraction ?? DEFAULT_WARNING_FRACTION;
  if (!Number.isFinite(warnAtFraction) || warnAtFraction <= 0 || warnAtFraction > 1) {
    throw new RangeError(`Budget ${budget.id} warnAtFraction must be greater than 0 and at most 1`);
  }
}
function assertNever(value) {
  throw new Error(`Unsupported envelope: ${String(value)}`);
}

// node_modules/jsonrepair/lib/esm/utils/JSONRepairError.js
var JSONRepairError = class extends Error {
  constructor(message, position) {
    super(`${message} at position ${position}`);
    this.position = position;
  }
};

// node_modules/jsonrepair/lib/esm/utils/stringUtils.js
var codeSpace = 32;
var codeNewline = 10;
var codeTab = 9;
var codeReturn = 13;
var codeNonBreakingSpace = 160;
var codeMongolianVowelSeparator = 6158;
var codeEnQuad = 8192;
var codeZeroWidthSpace = 8203;
var codeNarrowNoBreakSpace = 8239;
var codeMediumMathematicalSpace = 8287;
var codeIdeographicSpace = 12288;
var codeZeroWidthNoBreakSpace = 65279;
function isHex(char) {
  return /^[0-9A-Fa-f]$/.test(char);
}
function isDigit(char) {
  return char >= "0" && char <= "9";
}
function isValidStringCharacter(char) {
  return char >= " ";
}
function isDelimiter(char) {
  return ",:[]/{}()\n+".includes(char);
}
function isFunctionNameCharStart(char) {
  return char >= "a" && char <= "z" || char >= "A" && char <= "Z" || char === "_" || char === "$";
}
function isFunctionNameChar(char) {
  return char >= "a" && char <= "z" || char >= "A" && char <= "Z" || char === "_" || char === "$" || char >= "0" && char <= "9";
}
var regexUrlStart = /^(http|https|ftp|mailto|file|data|irc):\/\/$/;
var regexUrlChar = /^[A-Za-z0-9-._~:/?#@!$&'()*+;=]$/;
function isUnquotedStringDelimiter(char) {
  return ",[]/{}\n+".includes(char);
}
function isStartOfValue(char) {
  return isQuote(char) || regexStartOfValue.test(char);
}
var regexStartOfValue = /^[[{\w-]$/;
function isControlCharacter(char) {
  return char === "\n" || char === "\r" || char === "	" || char === "\b" || char === "\f";
}
function isWhitespace(text, index) {
  const code = text.charCodeAt(index);
  return code === codeSpace || code === codeNewline || code === codeTab || code === codeReturn;
}
function isWhitespaceExceptNewline(text, index) {
  const code = text.charCodeAt(index);
  return code === codeSpace || code === codeTab || code === codeReturn;
}
function isSpecialWhitespace(text, index) {
  const code = text.charCodeAt(index);
  return code === codeNonBreakingSpace || code === codeMongolianVowelSeparator || code >= codeEnQuad && code <= codeZeroWidthSpace || code === codeNarrowNoBreakSpace || code === codeMediumMathematicalSpace || code === codeIdeographicSpace || code === codeZeroWidthNoBreakSpace;
}
function isQuote(char) {
  return isDoubleQuoteLike(char) || isSingleQuoteLike(char);
}
function isDoubleQuoteLike(char) {
  return char === '"' || char === "\u201C" || char === "\u201D";
}
function isDoubleQuote(char) {
  return char === '"';
}
function isSingleQuoteLike(char) {
  return char === "'" || char === "\u2018" || char === "\u2019" || char === "`" || char === "\xB4";
}
function isSingleQuote(char) {
  return char === "'";
}
function stripLastOccurrence(text, textToStrip) {
  let stripRemainingText = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : false;
  const index = text.lastIndexOf(textToStrip);
  return index !== -1 ? text.substring(0, index) + (stripRemainingText ? "" : text.substring(index + 1)) : text;
}
function insertBeforeLastWhitespace(text, textToInsert) {
  let index = text.length;
  if (!isWhitespace(text, index - 1)) {
    return text + textToInsert;
  }
  while (isWhitespace(text, index - 1)) {
    index--;
  }
  return text.substring(0, index) + textToInsert + text.substring(index);
}
function removeAtIndex(text, start, count) {
  return text.substring(0, start) + text.substring(start + count);
}
function endsWithCommaOrNewline(text) {
  return /[,\n][ \t\r]*$/.test(text);
}
var namedHtmlEntities = {
  "&quot;": '"',
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&apos;": "'"
};
var maxHtmlEntityLength = 12;
function matchHtmlEntity(fragment) {
  if (fragment.charAt(0) !== "&") {
    return null;
  }
  const semicolon = fragment.indexOf(";");
  if (semicolon === -1) {
    return null;
  }
  const entity = fragment.substring(0, semicolon + 1);
  const named = namedHtmlEntities[entity];
  if (named !== void 0) {
    return {
      char: named,
      length: entity.length
    };
  }
  if (fragment.charAt(1) === "#") {
    const body = fragment.substring(2, semicolon);
    const hex = body.charAt(0) === "x" || body.charAt(0) === "X";
    const digits = hex ? body.substring(1) : body;
    if (digits.length > 0) {
      const code = Number.parseInt(digits, hex ? 16 : 10);
      if (!Number.isNaN(code) && code >= 0 && code <= 1114111) {
        return {
          char: String.fromCodePoint(code),
          length: entity.length
        };
      }
    }
  }
  return null;
}
function isDoubleQuoteEntity(match) {
  return match !== null && match.char === '"';
}
function isSingleQuoteEntity(match) {
  return match !== null && match.char === "'";
}
function countOccurrences(text, char) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charAt(i) === char) {
      count++;
    }
  }
  return count;
}
function isInsideUnclosedBracket(text, closeChar) {
  switch (closeChar) {
    case ")":
      return countOccurrences(text, "(") > countOccurrences(text, ")");
    case "]":
      return countOccurrences(text, "[") > countOccurrences(text, "]");
    case "}":
      return countOccurrences(text, "{") > countOccurrences(text, "}");
    default:
      return false;
  }
}

// node_modules/jsonrepair/lib/esm/regular/jsonrepair.js
var controlCharacters = {
  "\b": "\\b",
  "\f": "\\f",
  "\n": "\\n",
  "\r": "\\r",
  "	": "\\t"
};
var escapeCharacters = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "	"
  // note that \u is handled separately in parseString()
};
function jsonrepair(text) {
  let i = 0;
  let output = "";
  parseMarkdownCodeBlock(["```", "[```", "{```"]);
  const processed = parseValue();
  if (!processed) {
    throwUnexpectedEnd();
  }
  parseMarkdownCodeBlock(["```", "```]", "```}"]);
  const processedComma = parseCharacter(",");
  if (processedComma) {
    parseWhitespaceAndSkipComments();
  }
  if (isStartOfValue(text[i]) && endsWithCommaOrNewline(output)) {
    if (!processedComma) {
      output = insertBeforeLastWhitespace(output, ",");
    }
    parseNewlineDelimitedJSON();
  } else if (processedComma) {
    output = stripLastOccurrence(output, ",");
  }
  while (text[i] === "}" || text[i] === "]") {
    i++;
    parseWhitespaceAndSkipComments();
  }
  if (i >= text.length) {
    return output;
  }
  throwUnexpectedCharacter();
  function parseValue() {
    parseWhitespaceAndSkipComments();
    const processed2 = parseObject() || parseArray() || parseString() || parseNumber() || parseKeywords() || parseUnquotedString(false) || parseRegex();
    parseWhitespaceAndSkipComments();
    return processed2;
  }
  function parseWhitespaceAndSkipComments() {
    let skipNewline = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : true;
    const start = i;
    let changed = parseWhitespace(skipNewline);
    do {
      changed = parseComment();
      if (changed) {
        changed = parseWhitespace(skipNewline);
      }
    } while (changed);
    return i > start;
  }
  function parseWhitespace(skipNewline) {
    const _isWhiteSpace = skipNewline ? isWhitespace : isWhitespaceExceptNewline;
    let whitespace = "";
    while (true) {
      if (_isWhiteSpace(text, i)) {
        whitespace += text[i];
        i++;
      } else if (isSpecialWhitespace(text, i)) {
        whitespace += " ";
        i++;
      } else {
        break;
      }
    }
    if (whitespace.length > 0) {
      output += whitespace;
      return true;
    }
    return false;
  }
  function parseComment() {
    if (text[i] === "/" && text[i + 1] === "*") {
      while (i < text.length && !atEndOfBlockComment(text, i)) {
        i++;
      }
      i += 2;
      return true;
    }
    if (text[i] === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") {
        i++;
      }
      return true;
    }
    return false;
  }
  function parseMarkdownCodeBlock(blocks) {
    if (skipMarkdownCodeBlock(blocks)) {
      if (isFunctionNameCharStart(text[i])) {
        while (i < text.length && isFunctionNameChar(text[i])) {
          i++;
        }
      }
      parseWhitespaceAndSkipComments();
      return true;
    }
    return false;
  }
  function skipMarkdownCodeBlock(blocks) {
    parseWhitespace(true);
    for (const block of blocks) {
      const end = i + block.length;
      if (text.slice(i, end) === block) {
        i = end;
        return true;
      }
    }
    return false;
  }
  function parseCharacter(char) {
    if (text[i] === char) {
      output += text[i];
      i++;
      return true;
    }
    return false;
  }
  function skipCharacter(char) {
    if (text[i] === char) {
      i++;
      return true;
    }
    return false;
  }
  function skipEscapeCharacter() {
    return skipCharacter("\\");
  }
  function skipEllipsis() {
    parseWhitespaceAndSkipComments();
    if (text[i] === "." && text[i + 1] === "." && text[i + 2] === ".") {
      i += 3;
      parseWhitespaceAndSkipComments();
      skipCharacter(",");
      return true;
    }
    return false;
  }
  function parseObject() {
    if (text[i] === "{") {
      output += "{";
      i++;
      parseWhitespaceAndSkipComments();
      if (skipCharacter(",")) {
        parseWhitespaceAndSkipComments();
      }
      let initial = true;
      while (i < text.length && text[i] !== "}") {
        let processedComma2;
        if (!initial) {
          processedComma2 = parseCharacter(",");
          if (!processedComma2) {
            output = insertBeforeLastWhitespace(output, ",");
          }
          parseWhitespaceAndSkipComments();
        } else {
          processedComma2 = true;
        }
        skipEllipsis();
        const processedKey = parseString() || parseUnquotedString(true);
        if (!processedKey) {
          if (text[i] === "}" || text[i] === "{" || text[i] === "]" || text[i] === "[" || text[i] === void 0) {
            if (!initial) {
              output = stripLastOccurrence(output, ",");
            }
          } else {
            throwObjectKeyExpected();
          }
          break;
        }
        parseWhitespaceAndSkipComments();
        const processedColon = parseCharacter(":");
        const truncatedText = i >= text.length;
        if (!processedColon) {
          if (isStartOfValue(text[i]) || truncatedText) {
            output = insertBeforeLastWhitespace(output, ":");
          } else {
            throwColonExpected();
          }
        }
        const processedValue = parseValue();
        if (!processedValue) {
          if (processedColon || truncatedText) {
            output += "null";
          } else {
            throwColonExpected();
          }
        }
        initial = false;
      }
      if (text[i] === "}") {
        output += "}";
        i++;
      } else {
        output = insertBeforeLastWhitespace(output, "}");
      }
      return true;
    }
    return false;
  }
  function parseArray() {
    if (text[i] === "[") {
      output += "[";
      i++;
      parseWhitespaceAndSkipComments();
      if (skipCharacter(",")) {
        parseWhitespaceAndSkipComments();
      }
      let initial = true;
      while (i < text.length && text[i] !== "]") {
        if (!initial) {
          const processedComma2 = parseCharacter(",");
          if (!processedComma2) {
            output = insertBeforeLastWhitespace(output, ",");
          }
        }
        skipEllipsis();
        const processedValue = parseValue();
        if (!processedValue) {
          if (!initial) {
            output = stripLastOccurrence(output, ",");
          }
          break;
        }
        initial = false;
      }
      if (text[i] === "]") {
        output += "]";
        i++;
      } else {
        output = insertBeforeLastWhitespace(output, "]");
      }
      return true;
    }
    return false;
  }
  function parseNewlineDelimitedJSON() {
    let initial = true;
    let processedValue = true;
    while (processedValue) {
      if (!initial) {
        const processedComma2 = parseCharacter(",");
        if (!processedComma2) {
          output = insertBeforeLastWhitespace(output, ",");
        }
      } else {
        initial = false;
      }
      processedValue = parseValue();
    }
    if (!processedValue) {
      output = stripLastOccurrence(output, ",");
    }
    output = `[
${output}
]`;
  }
  function parseString() {
    let stopAtDelimiter = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : false;
    let stopAtIndex = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : -1;
    const skipEscapeChars = text[i] === "\\";
    if (skipEscapeChars) {
      i++;
      if (!isQuote(text[i])) {
        throwUnexpectedCharacter();
      }
    }
    const openEntity = text[i] === "&" ? matchHtmlEntity(text.slice(i, i + maxHtmlEntityLength)) : null;
    const openedByEntity = isDoubleQuoteEntity(openEntity) || isSingleQuoteEntity(openEntity);
    if (isQuote(text[i]) || openedByEntity) {
      const isEndQuote = isDoubleQuote(text[i]) ? isDoubleQuote : isSingleQuote(text[i]) ? isSingleQuote : isSingleQuoteLike(text[i]) ? isSingleQuoteLike : isDoubleQuoteLike;
      const iBefore = i;
      const oBefore = output.length;
      let str = '"';
      i += openedByEntity && openEntity ? openEntity.length : 1;
      while (true) {
        if (i >= text.length) {
          const iPrev = prevNonWhitespaceIndex(i - 1);
          if (!stopAtDelimiter && isDelimiter(text.charAt(iPrev))) {
            i = iBefore;
            output = output.substring(0, oBefore);
            return parseString(true);
          }
          str = insertBeforeLastWhitespace(str, '"');
          output += str;
          return true;
        }
        if (i === stopAtIndex) {
          str = insertBeforeLastWhitespace(str, '"');
          output += str;
          return true;
        }
        const entity = openedByEntity && text[i] === "&" ? matchHtmlEntity(text.slice(i, i + maxHtmlEntityLength)) : null;
        const isEnd = entity && openEntity ? entity.char === openEntity.char : isEndQuote(text[i]);
        if (isEnd) {
          const iQuote = i;
          const oQuote = str.length;
          str += '"';
          i += entity ? entity.length : 1;
          output += str;
          parseWhitespaceAndSkipComments(false);
          if (stopAtDelimiter || i >= text.length || isDelimiter(text[i]) && // only count the brackets inside the string when actually needed,
          // i.e. when the quote is directly followed by a closing bracket
          !isInsideUnclosedBracket(str, text[i]) || isQuote(text[i]) && !nextQuoteIsEndQuote(i) || isDigit(text[i])) {
            parseConcatenatedString();
            return true;
          }
          if (text[i] === "\\") {
            throwUnexpectedCharacter();
          }
          const iPrevChar = prevNonWhitespaceIndex(iQuote - 1);
          const prevChar = text.charAt(iPrevChar);
          if (prevChar === ",") {
            i = iBefore;
            output = output.substring(0, oBefore);
            return parseString(false, iPrevChar);
          }
          if (isDelimiter(prevChar)) {
            i = iBefore;
            output = output.substring(0, oBefore);
            return parseString(true);
          }
          output = output.substring(0, oBefore);
          i = iQuote + (entity ? entity.length : 1);
          str = `${str.substring(0, oQuote)}\\${str.substring(oQuote)}`;
        } else if (stopAtDelimiter && isUnquotedStringDelimiter(text[i])) {
          if (text[i - 1] === ":" && regexUrlStart.test(text.substring(iBefore + 1, i + 2))) {
            while (i < text.length && regexUrlChar.test(text[i])) {
              str += text[i];
              i++;
            }
          }
          str = insertBeforeLastWhitespace(str, '"');
          output += str;
          parseConcatenatedString();
          return true;
        } else if (entity) {
          const char = entity.char;
          if (char === '"') {
            str += '\\"';
          } else if (isControlCharacter(char)) {
            str += controlCharacters[char];
          } else {
            str += char;
          }
          i += entity.length;
        } else if (text[i] === "\\") {
          const char = text.charAt(i + 1);
          const escapeChar = escapeCharacters[char];
          if (escapeChar !== void 0) {
            str += text.slice(i, i + 2);
            i += 2;
          } else if (char === "u") {
            let j = 2;
            while (j < 6 && isHex(text[i + j])) {
              j++;
            }
            if (j === 6) {
              str += text.slice(i, i + 6);
              i += 6;
            } else if (i + j >= text.length) {
              i = text.length;
            } else {
              throwInvalidUnicodeCharacter();
            }
          } else if (char === "\n") {
            str += "\\n";
            i += 2;
          } else {
            str += char;
            i += 2;
          }
        } else {
          const char = text.charAt(i);
          if (char === '"' && text[i - 1] !== "\\") {
            str += `\\${char}`;
            i++;
          } else if (isControlCharacter(char)) {
            str += controlCharacters[char];
            i++;
          } else {
            if (!isValidStringCharacter(char)) {
              throwInvalidCharacter(char);
            }
            str += char;
            i++;
          }
        }
        if (skipEscapeChars) {
          skipEscapeCharacter();
        }
      }
    }
    return false;
  }
  function parseConcatenatedString() {
    let processed2 = false;
    parseWhitespaceAndSkipComments();
    while (text[i] === "+") {
      processed2 = true;
      i++;
      parseWhitespaceAndSkipComments();
      output = stripLastOccurrence(output, '"', true);
      const start = output.length;
      const parsedStr = parseString();
      if (parsedStr) {
        output = removeAtIndex(output, start, 1);
      } else {
        output = insertBeforeLastWhitespace(output, '"');
      }
    }
    return processed2;
  }
  function parseNumber() {
    const start = i;
    let num = "";
    let invalid = false;
    if (text[i] === "-") {
      num += text[i];
      i++;
      if (!isDigit(text[i]) && atEndOfNumber()) {
        num += "0";
      }
    }
    if (text[i] === "0" && isDigit(text[i + 1])) {
      invalid = true;
    }
    while (isDigit(text[i])) {
      num += text[i];
      i++;
    }
    if (text[i] === ".") {
      if (num === "" || num === "-") {
        num += "0";
      }
      num += text[i];
      i++;
      if (!isDigit(text[i])) {
        num += "0";
      }
      while (isDigit(text[i])) {
        num += text[i];
        i++;
      }
    }
    if (i > start) {
      if (text[i] === "e" || text[i] === "E") {
        if (num === "-") {
          invalid = true;
        }
        num += text[i];
        i++;
        if (text[i] === "-" || text[i] === "+") {
          num += text[i];
          i++;
        }
        if (!isDigit(text[i])) {
          num += "0";
        }
        while (isDigit(text[i])) {
          num += text[i];
          i++;
        }
      }
      if (!atEndOfNumber()) {
        i = start;
        return false;
      }
      output += invalid ? `"${text.substring(start, i)}"` : num;
      return true;
    }
    return false;
  }
  function parseKeywords() {
    return parseKeyword("true", "true") || parseKeyword("false", "false") || parseKeyword("null", "null") || // repair Python keywords True, False, None
    parseKeyword("True", "true") || parseKeyword("False", "false") || parseKeyword("None", "null");
  }
  function parseKeyword(name, value) {
    if (text.slice(i, i + name.length) === name && !isFunctionNameChar(text[i + name.length])) {
      output += value;
      i += name.length;
      return true;
    }
    return false;
  }
  function parseUnquotedString(isKey) {
    const start = i;
    if (isFunctionNameCharStart(text[i])) {
      while (i < text.length && isFunctionNameChar(text[i])) {
        i++;
      }
      let j = i;
      while (isWhitespace(text, j)) {
        j++;
      }
      if (text[j] === "(") {
        i = j + 1;
        parseValue();
        if (text[i] === ")") {
          i++;
          if (text[i] === ";") {
            i++;
          }
        }
        return true;
      }
    }
    while (i < text.length && !isUnquotedStringDelimiter(text[i]) && !isQuote(text[i]) && (!isKey || text[i] !== ":")) {
      i++;
    }
    if (text[i - 1] === ":" && regexUrlStart.test(text.substring(start, i + 2))) {
      while (i < text.length && regexUrlChar.test(text[i])) {
        i++;
      }
    }
    if (i > start) {
      while (isWhitespace(text, i - 1) && i > 0) {
        i--;
      }
      const symbol = text.slice(start, i);
      output += symbol === "undefined" ? "null" : JSON.stringify(symbol);
      if (text[i] === '"') {
        i++;
      }
      return true;
    }
  }
  function parseRegex() {
    if (text[i] === "/") {
      const start = i;
      i++;
      while (i < text.length && (text[i] !== "/" || text[i - 1] === "\\")) {
        i++;
      }
      i++;
      output += JSON.stringify(text.substring(start, i));
      return true;
    }
  }
  function prevNonWhitespaceIndex(start) {
    let prev = start;
    while (prev > 0 && isWhitespace(text, prev)) {
      prev--;
    }
    return prev;
  }
  function nextQuoteIsEndQuote(index) {
    let next = index + 1;
    while (next < text.length && isWhitespace(text, next)) {
      next++;
    }
    return next >= text.length || isDelimiter(text[next]);
  }
  function atEndOfNumber() {
    return i >= text.length || isDelimiter(text[i]) || isWhitespace(text, i);
  }
  function throwInvalidCharacter(char) {
    throw new JSONRepairError(`Invalid character ${JSON.stringify(char)}`, i);
  }
  function throwUnexpectedCharacter() {
    throw new JSONRepairError(`Unexpected character ${JSON.stringify(text[i])}`, i);
  }
  function throwUnexpectedEnd() {
    throw new JSONRepairError("Unexpected end of json string", text.length);
  }
  function throwObjectKeyExpected() {
    throw new JSONRepairError("Object key expected", i);
  }
  function throwColonExpected() {
    throw new JSONRepairError("Colon expected", i);
  }
  function throwInvalidUnicodeCharacter() {
    const chars = text.slice(i, i + 6);
    throw new JSONRepairError(`Invalid unicode character "${chars}"`, i);
  }
}
function atEndOfBlockComment(text, i) {
  return text[i] === "*" && text[i + 1] === "/";
}

// src/repair-summary.ts
var WINDOW = 160;
var ANCHOR = 12;
var LITERALS = {
  None: "null",
  True: "true",
  False: "false",
  undefined: "null",
  NaN: "null",
  Infinity: "null",
  "-Infinity": "null"
};
function nextRealChar(text, from) {
  for (let k = from; k < text.length; k++) {
    const c = text[k];
    if (c !== " " && c !== "\n" && c !== "\r" && c !== "	") return c;
  }
  return "";
}
function categorize(del, ins, original, endI) {
  const delTrim = del.trim();
  const insTrim = ins.trim();
  if (delTrim === "'" && insTrim === '"') return "requoted";
  if (delTrim === "" && insTrim === '"') return "quotePairs";
  if (insTrim === "" && delTrim === ",") {
    const next = nextRealChar(original, endI);
    return next === "}" || next === "]" ? "trailingCommas" : null;
  }
  if (delTrim === "" && insTrim === ",") return "insertedCommas";
  if (insTrim === "" && (delTrim.startsWith("//") || delTrim.startsWith("/*"))) return "comments";
  if (insTrim === "" && delTrim.startsWith("```")) return "fences";
  if (LITERALS[delTrim] === insTrim) return "literals";
  return null;
}
function commonRun(original, i, repaired, j) {
  let n = 0;
  while (n < ANCHOR && i + n < original.length && j + n < repaired.length && original[i + n] === repaired[j + n]) n++;
  return n;
}
function phrase(counts) {
  const n = (count, singular, plural = `${singular}s`) => `${count} ${count === 1 ? singular : plural}`;
  const parts = [];
  const pairs = Math.floor(counts.quotePairs / 2);
  const strings = Math.floor(counts.requoted / 2);
  if (pairs > 0) parts.push(`added ${n(pairs, "quote pair")}`);
  if (strings > 0) parts.push(`re-quoted ${n(strings, "string")}`);
  if (counts.trailingCommas > 0) parts.push(`removed ${n(counts.trailingCommas, "trailing comma")}`);
  if (counts.insertedCommas > 0) parts.push(`added ${n(counts.insertedCommas, "missing comma")}`);
  if (counts.literals > 0) parts.push(`rewrote ${n(counts.literals, "non-JSON literal")}`);
  if (counts.comments > 0) parts.push(`stripped ${n(counts.comments, "comment")}`);
  if (counts.fences > 0) parts.push("stripped code fences");
  if (counts.other > 0 || counts.quotePairs % 2 !== 0 || counts.requoted % 2 !== 0) return null;
  return parts.length > 0 ? parts.join(" \xB7 ") : null;
}
function summarizeRepair(original, repaired) {
  if (original === repaired) return null;
  if (original.length + repaired.length > 4e6) return null;
  const counts = {
    quotePairs: 0,
    requoted: 0,
    trailingCommas: 0,
    insertedCommas: 0,
    literals: 0,
    comments: 0,
    fences: 0,
    other: 0
  };
  let i = 0;
  let j = 0;
  outer: while (i < original.length || j < repaired.length) {
    if (i < original.length && j < repaired.length && original[i] === repaired[j]) {
      i++;
      j++;
      continue;
    }
    for (let total2 = 1; total2 <= WINDOW; total2++) {
      for (let di = 0; di <= total2; di++) {
        const dj = total2 - di;
        const endI = i + di;
        const endJ = j + dj;
        if (endI > original.length || endJ > repaired.length) continue;
        const bothEnded = endI === original.length && endJ === repaired.length;
        const run = commonRun(original, endI, repaired, endJ);
        if (run === 0 && !bothEnded) continue;
        const cat = categorize(original.slice(i, endI), repaired.slice(j, endJ), original, endI);
        if (cat !== null) {
          counts[cat]++;
          i = endI;
          j = endJ;
          continue outer;
        }
        if (run >= ANCHOR || bothEnded) {
          counts.other++;
          i = endI;
          j = endJ;
          continue outer;
        }
      }
    }
    return null;
  }
  return phrase(counts);
}

// src/worker.ts
var sawUnsafeNumber = false;
var trackedNumberParser = (v) => {
  const parsed = numberParser(v);
  if (!sawUnsafeNumber && isLosslessNumber(parsed) && !isSafeNumber(v)) sawUnsafeNumber = true;
  return parsed;
};
function lparse2(text) {
  return lparse(text, trackedNumberParser);
}
function parserBoundaryText(text) {
  return text.charCodeAt(0) === 65279 ? text.slice(1) : text;
}
var CHUNK = 1e4;
var nodes = /* @__PURE__ */ new Map();
var children = /* @__PURE__ */ new Map();
var expanded = /* @__PURE__ */ new Set();
var visible = [];
var nextId = 1;
var rootId = 0;
var searchPaths = [];
var filterSnapshot = null;
var keyCache = /* @__PURE__ */ new Map();
var semanticCompare = null;
var queryExportSessions = /* @__PURE__ */ new Map();
var nextQueryExportId = 0;
function clearCompareState() {
  semanticCompare = null;
}
var post = (d) => self.postMessage(d);
function clearState() {
  clearCompareState();
  resetConvertCache();
  queryExportSessions.clear();
  nodes = /* @__PURE__ */ new Map();
  children = /* @__PURE__ */ new Map();
  expanded = /* @__PURE__ */ new Set();
  visible = [];
  nextId = 1;
  rootId = 0;
  searchPaths = [];
  keyCache.clear();
  tableArr = null;
  tableCols = [];
  tableIdx = [];
  lastQueryPaths = [];
  lastQueryValues = [];
  lastQueryResult = null;
  lastQueryText = null;
  schemaCache = null;
  sizeCache.clear();
  filterSnapshot = null;
}
function containerKeys(containerId, src) {
  let ks = keyCache.get(containerId);
  if (!ks) {
    ks = Object.keys(src);
    keyCache.set(containerId, ks);
  }
  return ks;
}
function effChildCount(n) {
  if (n.chunk) return n.chunk.end - n.chunk.start;
  return childCount(effValue(n));
}
var undoStack = [];
var redoStack = [];
var UNDO_CAP = 100;
var UNDO_CHARS_CAP = 64e6;
function cmdChars(c) {
  return c.kind === "replaceDoc" ? c.oldText.length + c.newText.length : c.oldRaw.length + c.newRaw.length;
}
function trimUndo() {
  while (undoStack.length > UNDO_CAP) undoStack.shift();
  let total2 = 0;
  for (const c of undoStack) total2 += cmdChars(c);
  while (total2 > UNDO_CHARS_CAP && undoStack.length > 1) total2 -= cmdChars(undoStack.shift());
}
function pushUndo(cmd) {
  undoStack.push(cmd);
  redoStack = [];
  trimUndo();
}
function isContainer2(v) {
  return typeof v === "object" && v !== null && !isLosslessNumber(v);
}
function childCount(v) {
  if (Array.isArray(v)) return v.length;
  if (isContainer2(v)) return Object.keys(v).length;
  return 0;
}
function typeOf2(v) {
  if (v === null) return "null";
  if (isLosslessNumber(v)) return "number";
  if (Array.isArray(v)) return "array";
  const t = typeof v;
  if (t === "string" || t === "number" || t === "boolean" || t === "object") return t;
  return "null";
}
function leafEqual(a, b) {
  if (isLosslessNumber(a) || isLosslessNumber(b)) return String(a) === String(b);
  return a === b;
}
function effValue(n) {
  return n.unpacked !== void 0 ? n.unpacked : n.value;
}
function makeNode(key, value, depth, parent) {
  const n = { id: nextId++, key, value, depth, parent };
  nodes.set(n.id, n);
  return n;
}
function ensureChildren(id) {
  let ids = children.get(id);
  if (ids) return ids;
  const n = nodes.get(id);
  ids = [];
  if (n.chunk) {
    const src2 = n.value;
    const { start, end } = n.chunk;
    if (Array.isArray(src2)) {
      for (let i = start; i < end; i++) ids.push(makeNode(i, src2[i], n.depth + 1, id).id);
    } else {
      const keys = containerKeys(n.parent, src2);
      for (let i = start; i < end; i++) {
        ids.push(makeNode(keys[i], src2[keys[i]], n.depth + 1, id).id);
      }
    }
    children.set(id, ids);
    return ids;
  }
  const src = effValue(n);
  const cc = childCount(src);
  if (cc > CHUNK) {
    for (let start = 0; start < cc; start += CHUNK) {
      const c = makeNode(null, src, n.depth + 1, id);
      c.chunk = { start, end: Math.min(start + CHUNK, cc) };
      ids.push(c.id);
    }
    children.set(id, ids);
    return ids;
  }
  if (Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) ids.push(makeNode(i, src[i], n.depth + 1, id).id);
  } else if (isContainer2(src)) {
    for (const k of Object.keys(src)) {
      ids.push(makeNode(k, src[k], n.depth + 1, id).id);
    }
  }
  children.set(id, ids);
  return ids;
}
function collectVisible(id, out) {
  if (!expanded.has(id)) return;
  const stack = [{ ids: ensureChildren(id), i: 0 }];
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i >= f.ids.length) {
      stack.pop();
      continue;
    }
    const c = f.ids[f.i++];
    out.push(c);
    if (expanded.has(c) && effChildCount(nodes.get(c)) > 0) {
      stack.push({ ids: ensureChildren(c), i: 0 });
    }
  }
}
function expandAt(id, idx) {
  expanded.add(id);
  const ins = [];
  collectVisible(id, ins);
  visible = visible.slice(0, idx + 1).concat(ins, visible.slice(idx + 1));
}
function toggle(id, indexHint) {
  const n = nodes.get(id);
  if (!n || effChildCount(n) === 0) return visible.length;
  const idx = visible[indexHint] === id ? indexHint : visible.indexOf(id);
  if (idx === -1) return visible.length;
  if (expanded.has(id)) {
    let j = idx + 1;
    while (j < visible.length && nodes.get(visible[j]).depth > n.depth) j++;
    visible.splice(idx + 1, j - (idx + 1));
    expanded.delete(id);
  } else {
    expandAt(id, idx);
  }
  return visible.length;
}
function expandNode(id) {
  if (expanded.has(id)) return;
  const n = nodes.get(id);
  if (effChildCount(n) === 0) return;
  const idx = visible.indexOf(id);
  if (idx === -1) return;
  expandAt(id, idx);
}
function expandSubtree(idValue, capValue) {
  const id = Number(idValue);
  const cap = Math.max(1, Math.trunc(Number(capValue) || 5e4));
  const n = nodes.get(id);
  const idx = n ? visible.indexOf(id) : -1;
  if (!n || idx === -1 || effChildCount(n) === 0) return { totalRows: visible.length, capped: false, index: idx };
  let j = idx + 1;
  while (j < visible.length && nodes.get(visible[j]).depth > n.depth) j++;
  const shownBefore = j - idx - 1;
  let rows = 0;
  let capped = false;
  let level = [id];
  outer: while (level.length) {
    const next = [];
    for (const cur of level) {
      const c = effChildCount(nodes.get(cur));
      if (c === 0) continue;
      if (rows + c > cap) {
        capped = true;
        break outer;
      }
      rows += c;
      expanded.add(cur);
      next.push(...ensureChildren(cur));
    }
    level = next;
  }
  const ins = [];
  collectVisible(id, ins);
  visible = visible.slice(0, idx + 1).concat(ins, visible.slice(idx + 1 + shownBefore));
  return { totalRows: visible.length, capped, index: idx };
}
function collapseAll() {
  const root = nodes.get(rootId);
  expanded = /* @__PURE__ */ new Set();
  if (childCount(effValue(root)) > 0) {
    expanded.add(rootId);
    visible = [rootId, ...ensureChildren(rootId)];
  } else {
    visible = [rootId];
  }
  return visible.length;
}
function previewOf(v) {
  if (v === null) return "null";
  if (isLosslessNumber(v)) return v.toString();
  if (typeof v === "string") return JSON.stringify(v.length > 160 ? v.slice(0, 160) + "\u2026" : v);
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) return `[ ${v.length} item${v.length === 1 ? "" : "s"} ]`;
  const keys = Object.keys(v);
  const head = keys.slice(0, 5).join(", ");
  return `{ ${head}${keys.length > 5 ? ", \u2026" : ""} } \xB7 ${keys.length} key${keys.length === 1 ? "" : "s"}`;
}
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var LATLNG_KEY = /^(lat|latitude|lng|lon|long|longitude)$/i;
function looksBase64(s) {
  if (s.length < 24 || s.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return false;
  return /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s);
}
var WHEN_FMT = new Intl.DateTimeFormat(void 0, {
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZoneName: "short"
});
var REL_FMT = new Intl.RelativeTimeFormat(void 0, { numeric: "auto" });
var REL_STEPS = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 30],
  ["month", 12],
  ["year", Infinity]
];
function relOnly(ms) {
  return fmtWhen(ms).split(" \xB7 ").pop();
}
function fmtWhen(ms, now = Date.now()) {
  let delta = (ms - now) / 1e3;
  let rel = "";
  for (const [unit, size] of REL_STEPS) {
    if (Math.abs(delta) < size) {
      rel = REL_FMT.format(Math.round(delta), unit);
      break;
    }
    delta /= size;
  }
  return `${WHEN_FMT.format(ms)} \xB7 ${rel}`;
}
var ISO_DT_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
function hintOf(v, key) {
  if (typeof v === "number" && Number.isFinite(v)) {
    if (Number.isInteger(v)) {
      let ms = null;
      if (v >= 1e12 && v < 3e12) ms = v;
      else if (v >= 1e9 && v < 3e9) ms = v * 1e3;
      if (ms !== null) return fmtWhen(ms);
    }
    if (typeof key === "string" && LATLNG_KEY.test(key) && v >= -180 && v <= 180) {
      return /^lat/i.test(key) ? "latitude" : "longitude";
    }
  }
  if (typeof v === "string") {
    if (ISO_DT_RE.test(v)) {
      const ms = Date.parse(v);
      if (Number.isFinite(ms)) return relOnly(ms);
    }
    if (UUID_RE.test(v)) return "uuid";
    if (/^https?:\/\/\S+$/.test(v)) return "url";
    if (looksBase64(v)) return "base64?";
  }
  return void 0;
}
function byteLen(v) {
  if (v === null) return 4;
  if (isLosslessNumber(v)) return v.toString().length;
  const t = typeof v;
  if (t === "number") return String(v).length;
  if (t === "boolean") return v ? 4 : 5;
  if (t === "string") return v.length + 2;
  if (Array.isArray(v)) {
    let s2 = 2;
    for (const x of v) s2 += byteLen(x) + 1;
    return s2;
  }
  let s = 2;
  const o = v;
  for (const k of Object.keys(o)) s += k.length + 4 + byteLen(o[k]);
  return s;
}
var sizeCache = /* @__PURE__ */ new Map();
function nodeBytes(id) {
  const cached = sizeCache.get(id);
  if (cached !== void 0) return cached;
  const b = byteLen(effValue(nodes.get(id)));
  sizeCache.set(id, b);
  return b;
}
function isMaybeJson(s) {
  let i = 0;
  while (i < s.length && s.charCodeAt(i) <= 32) i++;
  if (i >= s.length) return false;
  const a = s[i];
  let j = s.length - 1;
  while (j > i && s.charCodeAt(j) <= 32) j--;
  const b = s[j];
  if (a === '"' && b === '"' && j > i) {
    const c = s[i + 1];
    return c === "{" || c === "[" || c === "\\" && s[i + 2] === '"';
  }
  return a === "{" && b === "}" || a === "[" && b === "]";
}
function rowFor(id, index) {
  const n = nodes.get(id);
  if (n.chunk) {
    return {
      id,
      index,
      depth: n.depth,
      key: null,
      type: "chunk",
      preview: `${n.chunk.start} \u2026 ${n.chunk.end - 1}`,
      hasChildren: true,
      childCount: n.chunk.end - n.chunk.start,
      expanded: expanded.has(id)
    };
  }
  const v = effValue(n);
  const cc = childCount(v);
  return {
    id,
    index,
    depth: n.depth,
    key: n.key,
    type: typeOf2(v),
    preview: previewOf(v),
    hasChildren: cc > 0,
    childCount: cc,
    expanded: expanded.has(id),
    hint: hintOf(v, n.key),
    // Weight for containers (subtree) and for fat string leaves (a base64 blob,
    // an embedded log) so the heavy node is findable either way.
    bytes: cc > 0 ? nodeBytes(id) : typeof v === "string" && v.length >= 1024 ? v.length + 2 : void 0,
    unpacked: n.unpacked !== void 0 || void 0,
    maybeJson: n.unpacked === void 0 && typeof v === "string" && isMaybeJson(v) || void 0
  };
}
function getRows(start, count) {
  const from = Math.max(0, start);
  const end = Math.min(visible.length, from + count);
  const rows = [];
  for (let i = from; i < end; i++) rows.push(rowFor(visible[i], i));
  return rows;
}
var STICKY_SCAN_CAP = 25e4;
function stickyRows(topValue, maxValue) {
  const top = Math.max(0, Math.trunc(Number(topValue) || 0));
  const max = Math.max(0, Math.min(12, Math.trunc(Number(maxValue) || 0)));
  const out = [];
  let budget = STICKY_SCAN_CAP;
  for (let slot = 0; slot < max; slot++) {
    const covered = top + slot;
    if (covered >= visible.length) break;
    const depth = slot + 1;
    let j = covered;
    while (j > 0 && budget-- > 0 && nodes.get(visible[j]).depth > depth) j--;
    if (budget <= 0 || j === covered || nodes.get(visible[j]).depth !== depth) break;
    out.push(rowFor(visible[j], j));
  }
  return out;
}
function errorInfo(text, err, positionOffset = 0) {
  const msg = err.message;
  const m = msg.match(/position (\d+)/);
  let line = null;
  let column = null;
  let context = null;
  if (m) {
    const pos = Math.min(+m[1] + positionOffset, text.length);
    line = 1;
    column = 1;
    let lineStart = 0;
    for (let i = 0; i < pos; i++) {
      if (text[i] === "\n") {
        line++;
        column = 1;
        lineStart = i + 1;
      } else {
        column++;
      }
    }
    const lineEnd = text.indexOf("\n", lineStart);
    context = text.slice(lineStart, lineEnd === -1 ? lineStart + 200 : Math.min(lineEnd, lineStart + 200));
  }
  return { ok: false, error: msg, line, column, context };
}
function tryJsonl(text) {
  const lines = text.split("\n").map((l) => l.replace(/^[\t\r ]+|[\t\r ]+$/g, "")).filter(Boolean);
  if (lines.length < 2) return null;
  const out = [];
  for (const l of lines) {
    try {
      out.push(lparse2(l));
    } catch {
      return null;
    }
  }
  return out;
}
function buildRoot(value, expandRows = 0) {
  const root = makeNode(null, value, 0, -1);
  rootId = root.id;
  visible = [rootId];
  expandNode(rootId);
  if (expandRows > 0) expandToFit(expandRows);
}
function expandToFit(budget) {
  let level = expanded.has(rootId) ? ensureChildren(rootId) : [];
  while (level.length) {
    const next = [];
    for (const id of level) {
      const c = effChildCount(nodes.get(id));
      if (c === 0) continue;
      if (visible.length + c > budget) return;
      expandNode(id);
      next.push(...ensureChildren(id));
    }
    level = next;
  }
}
function looksJsonish(text) {
  let i = 0;
  while (i < text.length && text.charCodeAt(i) <= 32) i++;
  const c = text[i];
  return c === "{" || c === "[";
}
function doParse(text, isApply, allowRepair, expandRows = 0) {
  let prevText = null;
  if (isApply) {
    const prev = nodes.get(rootId);
    if (prev) prevText = stringify(prev.value, void 0, 2) ?? "";
  }
  const t0 = performance.now();
  const parserText = parserBoundaryText(text);
  const positionOffset = parserText.length === text.length ? 0 : 1;
  sawUnsafeNumber = false;
  let value;
  let jsonl = false;
  let repaired = false;
  let repairSummary = null;
  try {
    value = lparse2(parserText);
  } catch (err) {
    const arr = tryJsonl(parserText);
    if (arr) {
      value = arr;
      jsonl = true;
    } else if (allowRepair && looksJsonish(parserText)) {
      try {
        const fixedText = jsonrepair(parserText);
        value = lparse2(fixedText);
        repaired = true;
        repairSummary = summarizeRepair(parserText, fixedText);
      } catch {
        return errorInfo(text, err, positionOffset);
      }
    } else {
      return errorInfo(text, err, positionOffset);
    }
  }
  const parseMs = Math.round(performance.now() - t0);
  clearState();
  buildRoot(value, expandRows);
  if (isApply) {
    if (prevText !== null) pushUndo({ kind: "replaceDoc", oldText: prevText, newText: text });
  } else {
    undoStack = [];
    redoStack = [];
  }
  return { ok: true, totalRows: visible.length, parseMs, jsonl, repaired, repairSummary, hasUnsafeNumbers: sawUnsafeNumber };
}
function formatStandalone(text) {
  try {
    const value = lparse2(parserBoundaryText(text));
    return { ok: true, text: stringify(value, void 0, 2) ?? "" };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
var COMPARE_FILTERS = /* @__PURE__ */ new Set([
  "all",
  "changed",
  "added-removed",
  "moved",
  "ambiguous"
]);
function comparisonValue(text) {
  const parserText = parserBoundaryText(text);
  try {
    return lparse2(parserText);
  } catch (originalError) {
    const jsonl = tryJsonl(parserText);
    if (jsonl) return jsonl;
    if (looksJsonish(parserText)) {
      try {
        return lparse2(jsonrepair(parserText));
      } catch {
      }
    }
    throw originalError;
  }
}
function makeCompareState(result, baselineValue, currentValue, rules, nodeCap, displayMode) {
  const nodesById = /* @__PURE__ */ new Map();
  const parentById = /* @__PURE__ */ new Map();
  const planWarningByInstance = /* @__PURE__ */ new Map();
  const planWarningByPath = /* @__PURE__ */ new Map();
  const plannedInstances = /* @__PURE__ */ new Set();
  for (const plan of result.plans) {
    plannedInstances.add(plan.instancePath);
    if (plan.warnings.length === 0) continue;
    const warning = plan.warnings.join(" ");
    planWarningByInstance.set(plan.instancePath, warning);
    if (!planWarningByPath.has(plan.path)) planWarningByPath.set(plan.path, warning);
  }
  const warningById = /* @__PURE__ */ new Map();
  const stack = [
    { node: result.root, depth: 0, parent: -1 }
  ];
  while (stack.length > 0) {
    const { node, depth, parent } = stack.pop();
    nodesById.set(node.id, node);
    if (parent !== -1) parentById.set(node.id, parent);
    const concretePath = node.left?.path ?? node.right?.path;
    const planWarning = node.arrayMode === void 0 ? void 0 : concretePath && plannedInstances.has(concretePath) ? planWarningByInstance.get(concretePath) : planWarningByPath.get(node.path);
    const truncationWarning = node.truncated ? `Comparison stopped at the ${result.truncation.cap.toLocaleString("en-US")} node safety cap.` : "";
    const warning = [planWarning, truncationWarning].filter(Boolean).join(" ");
    if (warning) warningById.set(node.id, warning);
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push({ node: node.children[i], depth: depth + 1, parent: node.id });
    }
  }
  const state = {
    result,
    baselineValue,
    currentValue,
    rules,
    nodeCap,
    displayMode,
    filter: "all",
    expanded: /* @__PURE__ */ new Set([result.root.id]),
    filterSnapshot: null,
    visible: [],
    nodesById,
    parentById,
    warningById
  };
  rebuildCompareVisible(state);
  return state;
}
function compareSelfMatches(node, filter) {
  switch (filter) {
    case "all":
      return true;
    case "changed":
      return node.status === "changed" || node.status === "typeChanged";
    case "added-removed":
      return node.status === "added" || node.status === "removed";
    case "moved":
      return node.status === "moved" || node.moved;
    case "ambiguous":
      return node.status === "ambiguous" || node.status === "truncated";
  }
}
function compareBranches(state) {
  if (state.filter === "all") return null;
  const ordered = [...state.nodesById.values()];
  const matches = /* @__PURE__ */ new Map();
  for (let i = ordered.length - 1; i >= 0; i--) {
    const node = ordered[i];
    let branchMatches = compareSelfMatches(node, state.filter);
    if (!branchMatches) {
      for (const child of node.children) {
        if (matches.get(child.id)) {
          branchMatches = true;
          break;
        }
      }
    }
    matches.set(node.id, branchMatches);
  }
  return matches;
}
function rebuildCompareVisible(state, branches = compareBranches(state)) {
  const rows = [];
  const stack = [{ node: state.result.root, depth: 0 }];
  while (stack.length > 0) {
    const entry = stack.pop();
    if (entry.node.id !== state.result.root.id && branches && !branches.get(entry.node.id)) {
      continue;
    }
    rows.push(entry);
    if (!state.expanded.has(entry.node.id)) continue;
    for (let i = entry.node.children.length - 1; i >= 0; i--) {
      const child = entry.node.children[i];
      if (!branches || branches.get(child.id)) {
        stack.push({ node: child, depth: entry.depth + 1 });
      }
    }
  }
  state.visible = rows;
}
function setCompareFilter(state, filter) {
  const previous = state.filter;
  if (previous === "all" && filter !== "all") {
    state.filterSnapshot = new Set(state.expanded);
  } else if (previous !== "all" && filter === "all") {
    state.expanded = state.filterSnapshot ?? /* @__PURE__ */ new Set([state.result.root.id]);
    state.filterSnapshot = null;
  }
  state.filter = filter;
  const branches = compareBranches(state);
  if (filter !== "all" && previous !== filter) {
    for (const node of state.nodesById.values()) {
      if (node.hasChildren && branches?.get(node.id)) state.expanded.add(node.id);
    }
  }
  rebuildCompareVisible(state, branches);
}
function compareStatus(node) {
  if (node.status === "typeChanged") return "type";
  if (node.status === "truncated") return "ambiguous";
  return node.status;
}
function compareMatchLabel(state, node) {
  const parentId = state.parentById.get(node.id);
  const parent = parentId === void 0 ? void 0 : state.nodesById.get(parentId);
  if (!parent?.arrayMode || !node.matchLabel) return void 0;
  if (parent.arrayMode === "position" && node.leftIndex === node.rightIndex) {
    return void 0;
  }
  return node.matchLabel;
}
function semanticRow(state, entry, index) {
  const { node, depth } = entry;
  const row = {
    id: node.id,
    index,
    depth,
    pathText: node.instancePath,
    status: compareStatus(node),
    hasChildren: node.hasChildren,
    expanded: state.expanded.has(node.id)
  };
  if (node.left) {
    row.leftKey = node.left.key;
    row.leftPreview = node.left.preview;
    if (node.left.index !== null) row.leftIndex = node.left.index;
  }
  if (node.right) {
    row.rightKey = node.right.key;
    row.rightPreview = node.right.preview;
    if (node.right.index !== null) row.rightIndex = node.right.index;
  }
  const matchLabel = compareMatchLabel(state, node);
  if (matchLabel) row.matchLabel = matchLabel;
  const warning = state.warningById.get(node.id);
  if (warning) row.warning = warning;
  if (node.embedded) row.embedded = node.embedded;
  return row;
}
function compareMeta(state) {
  return {
    totalRows: state.visible.length,
    verdict: state.result.verdict,
    nodeCount: state.result.nodeCount,
    summary: state.result.summary,
    plans: state.result.plans,
    truncated: state.result.truncated,
    truncation: state.result.truncation
  };
}
function expandCompareToFit(state, budget) {
  let count = state.visible.length;
  let level = state.result.root.children;
  outer: while (level.length) {
    const next = [];
    for (const node of level) {
      if (!node.hasChildren || node.status === "equal") continue;
      if (count + node.children.length > budget) break outer;
      state.expanded.add(node.id);
      count += node.children.length;
      next.push(...node.children);
    }
    level = next;
  }
  rebuildCompareVisible(state);
}
function doCompareInit(baselineText, rules, displayModeValue, nodeCapValue, expandRows = 0) {
  const currentRoot = nodes.get(rootId);
  if (!currentRoot) return { ok: false, error: "no document open" };
  clearCompareState();
  let baselineValue;
  try {
    baselineValue = comparisonValue(baselineText);
  } catch (error) {
    return {
      ok: false,
      error: `baseline is not valid JSON: ${error.message}`
    };
  }
  const displayMode = displayModeValue === "original" ? "original" : "aligned";
  const nodeCap = typeof nodeCapValue === "number" && Number.isFinite(nodeCapValue) ? nodeCapValue : void 0;
  try {
    const result = compareSemantic(baselineValue, currentRoot.value, {
      rules,
      displayMode,
      nodeCap
    });
    semanticCompare = makeCompareState(
      result,
      baselineValue,
      currentRoot.value,
      rules,
      nodeCap,
      displayMode
    );
    if (expandRows > 0) expandCompareToFit(semanticCompare, expandRows);
    return { ok: true, ...compareMeta(semanticCompare) };
  } catch (error) {
    clearCompareState();
    return { ok: false, error: `comparison failed: ${error.message}` };
  }
}
function doCompareSetView(filterValue, displayModeValue) {
  const state = semanticCompare;
  if (!state) return { ok: false, error: "no comparison open" };
  const filter = COMPARE_FILTERS.has(filterValue) ? filterValue : state.filter;
  const displayMode = displayModeValue === "aligned" || displayModeValue === "original" ? displayModeValue : state.displayMode;
  if (displayMode !== state.displayMode) {
    try {
      const result = compareSemantic(state.baselineValue, state.currentValue, {
        rules: state.rules,
        nodeCap: state.nodeCap,
        displayMode
      });
      semanticCompare = makeCompareState(
        result,
        state.baselineValue,
        state.currentValue,
        state.rules,
        state.nodeCap,
        displayMode
      );
      if (filter !== "all") setCompareFilter(semanticCompare, filter);
    } catch (error) {
      return { ok: false, error: `comparison failed: ${error.message}` };
    }
  } else {
    setCompareFilter(state, filter);
  }
  const active = semanticCompare;
  if (!active) return { ok: false, error: "no comparison open" };
  return { ok: true, ...compareMeta(active) };
}
function compareRows(startValue, countValue) {
  const state = semanticCompare;
  if (!state) return [];
  const start = Math.max(0, Math.trunc(Number(startValue) || 0));
  const count = Math.max(0, Math.trunc(Number(countValue) || 0));
  const end = Math.min(state.visible.length, start + count);
  const rows = [];
  for (let index = start; index < end; index++) {
    rows.push(semanticRow(state, state.visible[index], index));
  }
  return rows;
}
function compareToggle(idValue, indexValue) {
  const state = semanticCompare;
  if (!state) return 0;
  const id = Number(idValue);
  const hintedIndex = Number(indexValue);
  const node = state.visible[hintedIndex]?.node.id === id ? state.visible[hintedIndex].node : state.nodesById.get(id);
  if (!node?.hasChildren) return state.visible.length;
  if (state.expanded.has(id)) state.expanded.delete(id);
  else state.expanded.add(id);
  rebuildCompareVisible(state);
  return state.visible.length;
}
function compareCollapse() {
  const state = semanticCompare;
  if (!state) return 0;
  state.expanded = /* @__PURE__ */ new Set([state.result.root.id]);
  rebuildCompareVisible(state);
  return state.visible.length;
}
function pathSegs(id) {
  const segs = [];
  let cur = nodes.get(id);
  while (cur && cur.parent !== -1) {
    if (cur.chunk === void 0) segs.unshift(cur.key);
    cur = nodes.get(cur.parent);
  }
  return segs;
}
function formatPath(segs) {
  let out = "$";
  for (const s of segs) {
    if (typeof s === "number") out += `[${s}]`;
    else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) out += `.${s}`;
    else out += `[${JSON.stringify(s)}]`;
  }
  return out;
}
function keySegment(k) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`;
}
function nodePaths(id) {
  const segs = pathSegs(id);
  const jsonpath = formatPath(segs);
  const pointer = segs.length === 0 ? "" : "/" + segs.map((s) => String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
  let js = "";
  segs.forEach((s, i) => {
    if (typeof s === "number") js += `[${s}]`;
    else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) js += i === 0 ? s : `.${s}`;
    else js += `[${JSON.stringify(s)}]`;
  });
  return { jsonpath, pointer: pointer || "(root)", js: js || "(root)" };
}
var LINE_MAP_CAP = 2e5;
function serializeWithLines(rootVal) {
  const lines = [];
  let line = 1;
  let out = "";
  const nl = (indent) => {
    out += "\n";
    line++;
    out += "  ".repeat(indent);
  };
  const walk = (value, path, indent) => {
    if (lines.length < LINE_MAP_CAP) lines.push([path, line]);
    if (isLosslessNumber(value)) {
      out += value.toString();
      return;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        out += "[]";
        return;
      }
      out += "[";
      for (let i = 0; i < value.length; i++) {
        nl(indent + 1);
        walk(value[i], `${path}[${i}]`, indent + 1);
        if (i < value.length - 1) out += ",";
      }
      nl(indent);
      out += "]";
    } else if (value !== null && typeof value === "object") {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        out += "{}";
        return;
      }
      out += "{";
      for (let k = 0; k < keys.length; k++) {
        const key = keys[k];
        nl(indent + 1);
        out += `${JSON.stringify(key)}: `;
        walk(value[key], path + keySegment(key), indent + 1);
        if (k < keys.length - 1) out += ",";
      }
      nl(indent);
      out += "}";
    } else {
      out += JSON.stringify(value);
    }
  };
  walk(rootVal, "$", 0);
  return { text: out, lines };
}
function ancestorUnpacked(id) {
  let cur = nodes.get(id);
  cur = cur && cur.parent !== -1 ? nodes.get(cur.parent) : void 0;
  while (cur) {
    if (cur.unpacked !== void 0) return true;
    cur = cur.parent === -1 ? void 0 : nodes.get(cur.parent);
  }
  return false;
}
function writeLeaf(n, parsed) {
  clearCompareState();
  resetConvertCache();
  if (n.parent === -1) {
    n.value = parsed;
  } else {
    const parent = nodes.get(n.parent);
    if (parent) {
      const container = effValue(parent);
      if (Array.isArray(container)) container[n.key] = parsed;
      else if (isContainer2(container)) container[n.key] = parsed;
    }
    n.value = parsed;
  }
  n.unpacked = void 0;
  schemaCache = null;
  sizeCache.clear();
}
function setNodeValue(id, text, indexHint) {
  const n = nodes.get(id);
  if (!n) return { ok: false, error: "that node no longer exists" };
  if (effChildCount(n) > 0) return { ok: false, error: "not a leaf \u2014 edit structure in the code view" };
  if (ancestorUnpacked(id)) return { ok: false, error: "can't edit inside an un-stringified string" };
  let parsed;
  try {
    parsed = lparse2(text);
  } catch {
    return { ok: false, error: "not a valid JSON value" };
  }
  if (isContainer2(parsed)) {
    return { ok: false, error: "objects & arrays: use the code view" };
  }
  const oldRaw = stringify(n.value) ?? "null";
  const path = pathSegs(id);
  writeLeaf(n, parsed);
  pushUndo({ kind: "setValue", path, oldRaw, newRaw: stringify(parsed) ?? "null" });
  const idx = visible[indexHint] === id ? indexHint : visible.indexOf(id);
  return { ok: true, row: rowFor(id, idx === -1 ? indexHint : idx) };
}
function applySetValueRaw(id, raw) {
  const n = nodes.get(id);
  if (!n) return;
  let parsed;
  try {
    parsed = lparse2(raw);
  } catch {
    return;
  }
  writeLeaf(n, parsed);
}
function applyReplaceValueRaw(id, raw) {
  const n = nodes.get(id);
  if (!n) return;
  let parsed;
  try {
    parsed = lparse2(raw);
  } catch {
    return;
  }
  const idx = visible.indexOf(id);
  if (idx !== -1) {
    let end = idx + 1;
    while (end < visible.length && nodes.get(visible[end]).depth > n.depth) end++;
    visible.splice(idx + 1, end - idx - 1);
  }
  const stack = [...children.get(id) ?? []];
  while (stack.length) {
    const childId = stack.pop();
    stack.push(...children.get(childId) ?? []);
    children.delete(childId);
    keyCache.delete(childId);
    expanded.delete(childId);
    nodes.delete(childId);
  }
  expanded.delete(id);
  children.delete(id);
  keyCache.delete(id);
  writeLeaf(n, parsed);
}
function replaceDocValue(text) {
  let value;
  try {
    value = lparse2(parserBoundaryText(text));
  } catch {
    value = null;
  }
  clearState();
  buildRoot(value);
}
function resolveCmdLeaf(path) {
  const id = resolvePath(path);
  if (id === -1) return -1;
  return effChildCount(nodes.get(id)) > 0 ? -1 : id;
}
function doUndo() {
  const cmd = undoStack.pop();
  if (!cmd) return { did: null, totalRows: visible.length };
  if (cmd.kind === "setValue") {
    const id = resolveCmdLeaf(cmd.path);
    if (id === -1) return { did: null, reason: "gone", totalRows: visible.length };
    redoStack.push(cmd);
    applySetValueRaw(id, cmd.oldRaw);
    return { did: "setValue", id, totalRows: visible.length };
  }
  if (cmd.kind === "replaceValue") {
    const id = resolvePath(cmd.path);
    if (id === -1) return { did: null, reason: "gone", totalRows: visible.length };
    redoStack.push(cmd);
    applyReplaceValueRaw(id, cmd.oldRaw);
    return { did: "replaceValue", id, totalRows: visible.length };
  }
  redoStack.push(cmd);
  replaceDocValue(cmd.oldText);
  return { did: "replaceDoc", totalRows: visible.length };
}
function doRedo() {
  const cmd = redoStack.pop();
  if (!cmd) return { did: null, totalRows: visible.length };
  if (cmd.kind === "setValue") {
    const id = resolveCmdLeaf(cmd.path);
    if (id === -1) return { did: null, reason: "gone", totalRows: visible.length };
    undoStack.push(cmd);
    applySetValueRaw(id, cmd.newRaw);
    return { did: "setValue", id, totalRows: visible.length };
  }
  if (cmd.kind === "replaceValue") {
    const id = resolvePath(cmd.path);
    if (id === -1) return { did: null, reason: "gone", totalRows: visible.length };
    undoStack.push(cmd);
    applyReplaceValueRaw(id, cmd.newRaw);
    return { did: "replaceValue", id, totalRows: visible.length };
  }
  undoStack.push(cmd);
  replaceDocValue(cmd.newText);
  return { did: "replaceDoc", totalRows: visible.length };
}
var SEARCH_LIMIT = 300;
function parseRegexQuery(query) {
  if (query.length >= 2 && query[0] === "/") {
    const last = query.lastIndexOf("/");
    if (last > 0) {
      const pat = query.slice(1, last);
      const flags = query.slice(last + 1);
      if (pat.length > 0 && /^i?$/.test(flags)) {
        try {
          return { re: new RegExp(pat, flags) };
        } catch {
          return { error: "invalid regex" };
        }
      }
    }
  }
  return { literal: true };
}
function doSearch(query, limit = SEARCH_LIMIT, keep = true) {
  const paths = [];
  if (keep) searchPaths = paths;
  const results = [];
  if (!query) return { results };
  const parsed = parseRegexQuery(query);
  if ("error" in parsed) return { results, error: parsed.error };
  const re = "re" in parsed ? parsed.re : null;
  const needle = re ? "" : query.toLowerCase();
  const hit = (s) => re ? re.test(s) : s.toLowerCase().includes(needle);
  const root = nodes.get(rootId);
  if (!root) return { results };
  const add = (path, preview2, where) => {
    paths.push(path);
    results.push(keep ? { pathText: formatPath(path), preview: preview2, where } : { pathText: formatPath(path), preview: preview2, where, path });
  };
  let total2 = 0;
  const stack = [{ v: root.value, path: [] }];
  while (stack.length) {
    const { v, path } = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], path: [...path, i] });
    } else if (isContainer2(v)) {
      const keys = Object.keys(v);
      for (let i = keys.length - 1; i >= 0; i--) {
        const k = keys[i];
        const cv = v[k];
        if (hit(k)) {
          total2++;
          if (results.length < limit) add([...path, k], previewOf(cv), "key");
        }
        stack.push({ v: cv, path: [...path, k] });
      }
    } else {
      const s = v === null ? "null" : String(v);
      if (hit(s)) {
        total2++;
        if (results.length < limit) add(path, previewOf(v), "value");
      }
    }
  }
  return { results, total: total2 };
}
function stepInto(parentId, seg) {
  const kids = ensureChildren(parentId);
  const p = nodes.get(parentId);
  const src = effValue(p);
  if (kids.length && nodes.get(kids[0]).chunk !== void 0) {
    let ti;
    if (Array.isArray(src)) ti = seg;
    else ti = containerKeys(parentId, src).indexOf(seg);
    if (ti < 0 || ti >= childCount(src)) return { child: -1, via: -1 };
    const chunkId = kids[Math.floor(ti / CHUNK)];
    if (chunkId === void 0) return { child: -1, via: -1 };
    for (const k of ensureChildren(chunkId)) {
      if (nodes.get(k).key === seg) return { child: k, via: chunkId };
    }
    return { child: -1, via: chunkId };
  }
  if (Array.isArray(src)) return { child: kids[seg] ?? -1, via: -1 };
  for (const k of kids) {
    if (nodes.get(k).key === seg) return { child: k, via: -1 };
  }
  return { child: -1, via: -1 };
}
function nodeIdAtPath(path, expand) {
  let cur = rootId;
  for (const seg of path) {
    if (expand) expandNode(cur);
    const { child, via } = stepInto(cur, seg);
    if (via !== -1 && expand) expandNode(via);
    if (child === -1) break;
    cur = child;
  }
  return cur;
}
function resolvePath(path) {
  let cur = rootId;
  for (const seg of path) {
    const { child } = stepInto(cur, seg);
    if (child === -1) return -1;
    cur = child;
  }
  return cur;
}
function revealByPath(path) {
  const cur = nodeIdAtPath(path, true);
  return { rowIndex: visible.indexOf(cur), totalRows: visible.length };
}
function revealResult(index) {
  return revealByPath(searchPaths[index] ?? []);
}
function valueKey(v) {
  if (v === null) return "null";
  if (isLosslessNumber(v)) return "n:" + v.toString();
  const t = typeof v;
  if (t === "number") return "n:" + String(v);
  if (t === "boolean") return "b:" + String(v);
  if (t === "string") return "s:" + v;
  return null;
}
function sameValue(id) {
  const n = nodes.get(id);
  const root = nodes.get(rootId);
  if (!n || !root) return { results: [], total: 0 };
  const target = valueKey(effValue(n));
  if (target === null) return { results: [], total: 0, note: "select a scalar value (string / number / boolean / null)" };
  searchPaths = [];
  const results = [];
  let total2 = 0;
  const stack = [{ v: root.value, path: [] }];
  while (stack.length) {
    const { v, path } = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], path: [...path, i] });
    } else if (isContainer2(v)) {
      const keys = Object.keys(v);
      for (let i = keys.length - 1; i >= 0; i--) {
        stack.push({ v: v[keys[i]], path: [...path, keys[i]] });
      }
    } else if (valueKey(v) === target) {
      total2++;
      if (results.length < SEARCH_LIMIT) {
        searchPaths.push(path);
        results.push({ pathText: formatPath(path), preview: previewOf(v), where: "value" });
      }
    }
  }
  return { results, total: total2 };
}
function unpack(id, indexHint, commit) {
  const n = nodes.get(id);
  if (!n) return { ok: false, totalRows: visible.length, error: "unknown node" };
  if (n.unpacked === void 0) {
    if (typeof n.value !== "string") return { ok: false, totalRows: visible.length, error: "not a string" };
    let parsed = n.value;
    try {
      for (let layer = 0; layer < 8 && typeof parsed === "string"; layer++) parsed = lparse2(parsed);
    } catch {
      return { ok: false, totalRows: visible.length, error: "string is not valid JSON" };
    }
    if (!isContainer2(parsed)) return { ok: false, totalRows: visible.length, error: "parses to a primitive" };
    if (commit) {
      const path = pathSegs(id);
      const oldRaw = stringify(n.value) ?? "null";
      const newRaw = stringify(parsed) ?? "null";
      applyReplaceValueRaw(id, newRaw);
      pushUndo({ kind: "replaceValue", path, oldRaw, newRaw });
    } else {
      n.unpacked = parsed;
    }
    children.delete(id);
    sizeCache.clear();
  }
  if (!expanded.has(id)) {
    const idx = visible[indexHint] === id ? indexHint : visible.indexOf(id);
    if (idx !== -1) expandAt(id, idx);
  }
  return { ok: true, totalRows: visible.length };
}
var FILTER_CAP = 2e3;
function applyFilter(query) {
  const q = query.toLowerCase();
  if (!q) {
    if (filterSnapshot) {
      expanded = filterSnapshot.expanded;
      visible = filterSnapshot.visible;
      filterSnapshot = null;
      return { totalRows: visible.length, matches: -1 };
    }
    return { totalRows: collapseAll(), matches: -1 };
  }
  const root = nodes.get(rootId);
  if (!root) return { totalRows: 0, matches: 0 };
  if (!filterSnapshot) filterSnapshot = { expanded: new Set(expanded), visible: [...visible] };
  const matchPaths = [];
  const stack = [{ v: root.value, path: [] }];
  while (stack.length && matchPaths.length < FILTER_CAP) {
    const { v, path } = stack.pop();
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], path: [...path, i] });
    } else if (isContainer2(v)) {
      for (const k of Object.keys(v)) {
        if (matchPaths.length >= FILTER_CAP) break;
        if (k.toLowerCase().includes(q)) matchPaths.push([...path, k]);
        else stack.push({ v: v[k], path: [...path, k] });
      }
    } else {
      const s = v === null ? "null" : String(v);
      if (s.toLowerCase().includes(q)) matchPaths.push(path);
    }
  }
  return { totalRows: rebuildVisibleFromPaths(matchPaths), matches: matchPaths.length };
}
function rebuildVisibleFromPaths(matchPaths) {
  const ancestors = /* @__PURE__ */ new Set();
  const matches = /* @__PURE__ */ new Set();
  for (const path of matchPaths) {
    let cur = rootId;
    for (const seg of path) {
      ancestors.add(cur);
      const { child, via } = stepInto(cur, seg);
      if (via !== -1) ancestors.add(via);
      if (child === -1) break;
      cur = child;
    }
    matches.add(cur);
  }
  expanded = /* @__PURE__ */ new Set();
  const vis = [rootId];
  const walkVis = (id) => {
    if (!ancestors.has(id)) return;
    expanded.add(id);
    for (const c of ensureChildren(id)) {
      if (matches.has(c)) {
        vis.push(c);
        if (ancestors.has(c)) walkVis(c);
      } else if (ancestors.has(c)) {
        vis.push(c);
        walkVis(c);
      }
    }
  };
  walkVis(rootId);
  visible = vis;
  return visible.length;
}
function fmtSeg(k) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? "." + k : "[" + JSON.stringify(k) + "]";
}
var DIFF_CAP = 2e3;
function scalarKey(v) {
  if (v === null) return "null";
  if (isLosslessNumber(v)) return v.toString();
  const t = typeof v;
  if (t === "string" || t === "number" || t === "boolean") return String(v);
  return null;
}
function pickArrayKey(la, ra, candidates) {
  for (const key of candidates) {
    const okL = la.some((e) => isContainer2(e) && !Array.isArray(e) && scalarKey(e[key]) !== null);
    const okR = ra.some((e) => isContainer2(e) && !Array.isArray(e) && scalarKey(e[key]) !== null);
    if (okL && okR) return key;
  }
  return null;
}
function indexByKey(arr, key) {
  const m = /* @__PURE__ */ new Map();
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i];
    if (isContainer2(e) && !Array.isArray(e)) {
      const kv = scalarKey(e[key]);
      if (kv !== null && !m.has(kv)) m.set(kv, { item: e, idx: i });
    }
  }
  return m;
}
function doDiff(otherText, ignoreSpec, keySpec) {
  const root = nodes.get(rootId);
  if (!root) return { ok: false, error: "no document open" };
  let other;
  try {
    other = lparse2(parserBoundaryText(otherText));
  } catch (e) {
    return { ok: false, error: "baseline is not valid JSON: " + e.message };
  }
  const diffKeys = keySpec.split(",").map((s) => s.trim()).filter(Boolean);
  const ignoreKeys = /* @__PURE__ */ new Set();
  const ignorePrefixes = [];
  for (const raw of ignoreSpec.split(",")) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("$")) ignorePrefixes.push(t);
    else ignoreKeys.add(t);
  }
  const skip = (pathText, key) => {
    if (typeof key === "string" && ignoreKeys.has(key)) return true;
    for (const p of ignorePrefixes) {
      if (pathText === p || pathText.startsWith(p + ".") || pathText.startsWith(p + "[")) return true;
    }
    return false;
  };
  const added = [];
  const removed = [];
  const changed = [];
  let truncated = false;
  const full = () => {
    if (added.length + removed.length + changed.length >= DIFF_CAP) truncated = true;
    return truncated;
  };
  const walk = (l, r, pathText, segs, key) => {
    if (full() || skip(pathText, key)) return;
    const lt = typeOf2(l);
    const rt = typeOf2(r);
    if (lt !== rt) {
      changed.push({ pathText, path: segs, left: previewOf(l), right: previewOf(r) });
      return;
    }
    if (lt === "object") {
      const lo = l;
      const ro = r;
      for (const k of Object.keys(lo)) {
        if (full()) return;
        const pt = pathText + fmtSeg(k);
        if (!(k in ro)) {
          if (!skip(pt, k)) removed.push({ pathText: pt, path: [...segs, k], left: previewOf(lo[k]) });
        } else {
          walk(lo[k], ro[k], pt, [...segs, k], k);
        }
      }
      for (const k of Object.keys(ro)) {
        if (full()) return;
        if (!(k in lo)) {
          const pt = pathText + fmtSeg(k);
          if (!skip(pt, k)) added.push({ pathText: pt, path: [...segs, k], right: previewOf(ro[k]) });
        }
      }
    } else if (lt === "array") {
      const la = l;
      const ra = r;
      const key2 = diffKeys.length ? pickArrayKey(la, ra, diffKeys) : null;
      if (key2 !== null) {
        const lmap = indexByKey(la, key2);
        const rmap = indexByKey(ra, key2);
        for (const [kv, cur] of rmap) {
          if (full()) return;
          const pt = `${pathText}[${cur.idx}]`;
          const base = lmap.get(kv);
          if (base) walk(base.item, cur.item, pt, [...segs, cur.idx], cur.idx);
          else added.push({ pathText: pt, path: [...segs, cur.idx], right: previewOf(cur.item) });
        }
        for (const [kv, base] of lmap) {
          if (full()) return;
          if (!rmap.has(kv)) {
            removed.push({ pathText: `${pathText}[${base.idx}]`, path: [...segs, base.idx], left: previewOf(base.item) });
          }
        }
      } else {
        const n = Math.min(la.length, ra.length);
        for (let i = 0; i < n; i++) {
          if (full()) return;
          walk(la[i], ra[i], `${pathText}[${i}]`, [...segs, i], i);
        }
        for (let i = n; i < ra.length && !full(); i++) {
          added.push({ pathText: `${pathText}[${i}]`, path: [...segs, i], right: previewOf(ra[i]) });
        }
        for (let i = n; i < la.length && !full(); i++) {
          removed.push({ pathText: `${pathText}[${i}]`, path: [...segs, i], left: previewOf(la[i]) });
        }
      }
    } else if (!leafEqual(l, r)) {
      changed.push({ pathText, path: segs, left: previewOf(l), right: previewOf(r) });
    }
  };
  walk(other, root.value, "$", [], null);
  return { ok: true, added, removed, changed, truncated };
}
var lastQueryPaths = [];
var lastQueryValues = [];
var lastQueryResult = null;
var lastQueryText = null;
var QUERY_PANEL_CAP = 300;
function queryDisplayCell(value) {
  if (value === void 0) return "";
  if (value === null) return "null";
  if (isLosslessNumber(value)) return value.toString();
  if (typeof value === "string") return value;
  if (typeof value === "object") return stringify(value) ?? "";
  return String(value);
}
function doQuery(q, options) {
  const root = nodes.get(rootId);
  if (!root) {
    lastQueryResult = null;
    lastQueryText = null;
    return { ok: false, error: "no document open", pos: 0 };
  }
  const r = runQuery(root.value, q, options);
  lastQueryResult = r.ok ? r : null;
  lastQueryText = r.ok ? q : null;
  if (!r.ok) return r;
  const check = checkCountOf(q, r);
  if (r.kind === "matches") {
    lastQueryPaths = r.matches.map((m) => m.path);
    lastQueryValues = r.matches.slice(0, 1e3).map((m) => m.value);
    return {
      ok: true,
      kind: "matches",
      total: r.total,
      offset: r.offset,
      complete: r.complete,
      truncated: r.truncated,
      matches: r.matches.slice(0, QUERY_PANEL_CAP).map((m, i) => ({
        i,
        pathText: formatPath(m.path),
        preview: previewOf(m.value)
      })),
      check
    };
  }
  lastQueryPaths = [];
  lastQueryValues = [];
  if (r.kind === "rows") {
    return { ...r, rows: r.rows.map((row) => row.map(queryDisplayCell)), check };
  }
  return { ...r, check };
}
function doCheckMeasure(q, evidence, cardinalityCap) {
  const root = nodes.get(rootId);
  if (!root) return { ok: false, error: "no document open", pos: 0 };
  if (typeof q !== "string" || !q.trim()) return { ok: false, error: "a check needs a query", pos: 0 };
  const m = measureQuery(root.value, q, {
    evidence: typeof evidence === "number" ? evidence : 0,
    cardinalityCap: typeof cardinalityCap === "number" ? cardinalityCap : void 0
  });
  if (!m.ok) return m;
  return {
    ok: true,
    observed: m.observed,
    exact: m.exact,
    unit: m.unit,
    ...m.note ? { note: m.note } : {},
    // Segments for revealPath, text for reading; previewOf keeps int64 digits.
    evidence: m.evidence.map((e) => ({ path: e.path, pathText: formatPath(e.path), preview: previewOf(e.value) }))
  };
}
function queryReveal(i) {
  return revealByPath(lastQueryPaths[i] ?? []);
}
function queryFilter() {
  const paths = lastQueryPaths.slice(0, FILTER_CAP);
  if (!filterSnapshot) filterSnapshot = { expanded: new Set(expanded), visible: [...visible] };
  return { totalRows: rebuildVisibleFromPaths(paths), matches: paths.length };
}
function queryCopy() {
  return { text: stringify(lastQueryValues, void 0, 2) ?? "", count: lastQueryValues.length };
}
function querySample(n, chars, q) {
  const result = lastQueryResult;
  if (!result || !result.ok || result.kind !== "matches") {
    return { ok: false, error: "no path query result" };
  }
  if (typeof q === "string" && q !== lastQueryText) {
    return { ok: false, error: "another query replaced this one; run it again" };
  }
  if (result.total === 0 || lastQueryValues.length === 0) return { ok: false, error: "no matches" };
  const take = Math.max(0, Math.floor(n));
  const json = (v) => {
    const text = stringify(v, void 0, 2) ?? "null";
    return chars > 0 && text.length > chars ? `${text.slice(0, chars)}\u2026` : text;
  };
  if (result.total > 1) {
    const values = [];
    let type = "null";
    for (let i = 0; i < Math.min(take, lastQueryValues.length); i++) {
      type = typeOf2(lastQueryValues[i]);
      values.push({ path: formatPath(lastQueryPaths[i] ?? []), json: json(lastQueryValues[i]) });
    }
    return { ok: true, type, total: result.total, values };
  }
  const only = lastQueryValues[0];
  const path = lastQueryPaths[0] ?? [];
  if (!isContainer2(only)) {
    return { ok: true, type: typeOf2(only), total: 1, values: [{ path: formatPath(path), json: json(only) }] };
  }
  const entries = Array.isArray(only) ? only.map((v, i) => [i, v]) : Object.entries(only);
  return {
    ok: true,
    type: typeOf2(only),
    total: entries.length,
    values: entries.slice(0, take).map(([key, v]) => ({ path: formatPath([...path, key]), json: json(v) }))
  };
}
function viewState() {
  return { filtered: filterSnapshot !== null };
}
function queryRowsCopy() {
  const result = lastQueryResult;
  if (!result || !result.ok || result.kind !== "rows") {
    return { ok: false, error: "no row query result" };
  }
  const objects = result.rows.map(
    (row) => Object.fromEntries(result.cols.map((column, index) => [column, row[index]]))
  );
  return {
    ok: true,
    text: stringify(objects, void 0, 2) ?? "[]",
    count: result.rows.length
  };
}
var SCHEMA_DEPTH = 8;
var SCHEMA_KEYS = 60;
var SCHEMA_SAMPLE = 30;
var SCHEMA_CHARS = 4e3;
var TRUNCATED = "\u2026 (shape truncated here)";
function specOf(v, depth) {
  if (depth >= SCHEMA_DEPTH) return { kind: "prim", types: /* @__PURE__ */ new Set([TRUNCATED]) };
  if (Array.isArray(v)) {
    let elem = null;
    for (const item of v.slice(0, SCHEMA_SAMPLE)) {
      const s = specOf(item, depth + 1);
      elem = elem ? mergeSpec(elem, s) : s;
    }
    return { kind: "arr", len: v.length, elem };
  }
  if (isContainer2(v)) {
    const fields = /* @__PURE__ */ new Map();
    const keys = Object.keys(v);
    for (const k of keys.slice(0, SCHEMA_KEYS)) {
      fields.set(k, specOf(v[k], depth + 1));
    }
    return { kind: "obj", fields, extra: Math.max(0, keys.length - SCHEMA_KEYS) };
  }
  return { kind: "prim", types: /* @__PURE__ */ new Set([v === null ? "null" : isLosslessNumber(v) ? "number" : typeof v]) };
}
function mergeSpec(a, b) {
  if (a.kind === "prim" && b.kind === "prim") {
    for (const t of b.types) a.types.add(t);
    return a;
  }
  if (a.kind === "obj" && b.kind === "obj") {
    for (const [k, s] of b.fields) {
      const cur = a.fields.get(k);
      a.fields.set(k, cur ? mergeSpec(cur, s) : s);
    }
    a.extra = Math.max(a.extra, b.extra);
    return a;
  }
  if (a.kind === "arr" && b.kind === "arr") {
    a.len = Math.max(a.len, b.len);
    a.elem = a.elem && b.elem ? mergeSpec(a.elem, b.elem) : a.elem ?? b.elem;
    return a;
  }
  return { kind: "prim", types: /* @__PURE__ */ new Set(["mixed"]) };
}
var SCHEMA_KEY_CHARS = 120;
function safeKey(k) {
  const flat = k.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").replace(/ {2,}/g, " ").trim();
  return flat.length > SCHEMA_KEY_CHARS ? `${flat.slice(0, SCHEMA_KEY_CHARS)}\u2026` : flat;
}
function renderSpec(s, indent) {
  if (s.kind === "prim") return [...s.types].join("|");
  if (s.kind === "arr") {
    const inner = s.elem ? renderSpec(s.elem, indent) : "unknown";
    return `array(${s.len}) of ${inner}`;
  }
  const pad = indent + "  ";
  const lines = ["{"];
  for (const [k, f] of s.fields) lines.push(`${pad}${safeKey(k)}: ${renderSpec(f, pad)}`);
  if (s.extra) lines.push(`${pad}\u2026 +${s.extra} more keys`);
  lines.push(indent + "}");
  return lines.join("\n");
}
function hasPath(value, path) {
  let current = value;
  for (const raw of path.split(".")) {
    const intoArray = raw.endsWith("[]");
    const key = intoArray ? raw.slice(0, -2) : raw;
    if (typeof current !== "object" || current === null || Array.isArray(current)) return false;
    if (!Object.prototype.hasOwnProperty.call(current, key)) return false;
    current = current[key];
    if (intoArray) {
      if (!Array.isArray(current)) return false;
      if (current.length === 0) return true;
      current = current[0];
    }
  }
  return true;
}
function pathsPresent(paths) {
  const root = nodes.get(rootId);
  const present = [];
  const missing = [];
  for (const p of paths) (root && hasPath(root.value, p) ? present : missing).push(p);
  return { present, missing };
}
var schemaCache = null;
function capSchema(text) {
  if (text.length <= SCHEMA_CHARS) return text;
  return `${text.slice(0, SCHEMA_CHARS)}
${TRUNCATED} \u2014 the document has more fields than are shown`;
}
function buildSchema(path) {
  const root = nodes.get(rootId);
  if (!root) return { text: "(no document)" };
  if (!path?.trim()) {
    if (schemaCache === null) schemaCache = capSchema(renderSpec(specOf(root.value, 0), ""));
    return { text: schemaCache };
  }
  const scanned = scanQuery(root.value, path);
  if (!scanned.ok) return scanned;
  let spec = null;
  let sampled = 0;
  for (const m of scanned.matches) {
    const s = specOf(m.value, 0);
    spec = spec ? mergeSpec(spec, s) : s;
    if (++sampled >= SCHEMA_SAMPLE) break;
  }
  if (!spec) return { ok: false, error: `no match for ${path}`, pos: 0 };
  return { text: capSchema(renderSpec(spec, "")) };
}
function jsPropertyAccess(key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}
function buildRunExample() {
  const root = nodes.get(rootId)?.value;
  if (Array.isArray(root)) return { code: "data.length" };
  if (isContainer2(root)) {
    const record = root;
    const arrayKey = Object.keys(record).find((key) => Array.isArray(record[key]));
    if (arrayKey !== void 0) return { code: `data${jsPropertyAccess(arrayKey)}.length` };
    return { code: "Object.keys(data).length" };
  }
  return { code: "data" };
}
var tableArr = null;
var tableCols = [];
var tableIdx = [];
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !isLosslessNumber(v);
}
function tableInit(id) {
  const n = nodes.get(id);
  if (!n) return { ok: false };
  const v = effValue(n);
  if (!Array.isArray(v)) return { ok: false };
  const cols = [];
  const seen = /* @__PURE__ */ new Set();
  let hasPrimitive = false;
  for (const item of v.slice(0, 500)) {
    if (isPlainObject(item)) {
      for (const k of Object.keys(item)) {
        if (cols.length >= 40) break;
        if (!seen.has(k)) {
          seen.add(k);
          cols.push(k);
        }
      }
    } else {
      hasPrimitive = true;
    }
  }
  if (hasPrimitive || cols.length === 0) cols.unshift("(value)");
  tableArr = v;
  tableCols = cols;
  tableIdx = v.map((_, i) => i);
  return { ok: true, cols, count: v.length, pathText: formatPath(pathSegs(id)) };
}
function tableCell(origIdx, col) {
  const item = tableArr[origIdx];
  if (col === "(value)") return isPlainObject(item) ? void 0 : item;
  return isPlainObject(item) ? item[col] : void 0;
}
function cmpCell(a, b) {
  if (a === void 0 && b === void 0) return 0;
  if (a === void 0) return 1;
  if (b === void 0) return -1;
  const na = isLosslessNumber(a) ? parseFloat(a.toString()) : a;
  const nb = isLosslessNumber(b) ? parseFloat(b.toString()) : b;
  if (typeof na === "number" && typeof nb === "number") return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function tableSort(col, dir) {
  if (!tableArr) return { count: 0 };
  if (col === null) {
    tableIdx = tableArr.map((_, i) => i);
  } else {
    tableIdx.sort((a, b) => {
      const va = tableCell(a, col);
      const vb = tableCell(b, col);
      if (va === void 0 !== (vb === void 0)) return va === void 0 ? 1 : -1;
      return dir * cmpCell(va, vb) || a - b;
    });
  }
  return { count: tableIdx.length };
}
function cellText(v) {
  if (v === void 0) return "";
  if (v === null) return "null";
  if (isLosslessNumber(v)) return v.toString();
  if (typeof v === "string") return v.length > 80 ? v.slice(0, 80) + "\u2026" : v;
  if (typeof v !== "object") return String(v);
  return Array.isArray(v) ? `[${v.length}]` : `{${Object.keys(v).length}}`;
}
function tableRows(start, count) {
  if (!tableArr) return [];
  const from = Math.max(0, start);
  const end = Math.min(tableIdx.length, from + count);
  const out = [];
  for (let i = from; i < end; i++) {
    const orig = tableIdx[i];
    out.push({ index: orig, cells: tableCols.map((c) => cellText(tableCell(orig, c))) });
  }
  return out;
}
function* csvLines(cols, rows) {
  yield { text: cols.map(csvField).join(",") + "\r\n", row: false };
  for (const row of rows) {
    yield { text: row.map(csvCell).map(csvField).join(",") + "\r\n", row: true };
  }
}
function* jsonlLines(values) {
  for (const value of values) yield { text: (stringify(value) ?? "null") + "\n", row: true };
}
function queryExportLines(query, format) {
  const root = nodes.get(rootId);
  if (!root) return { ok: false, error: "no document open" };
  const plan = planQueryExport(root.value, query);
  if (!plan.ok) return { ok: false, error: plan.error };
  if (format === "csv") {
    if (plan.kind !== "table") {
      return { ok: false, error: "CSV needs a table query; append | pluck(...), | group(...) or | distinct" };
    }
    return { ok: true, lines: csvLines(plan.columns, plan.rows) };
  }
  if (plan.kind === "values") return { ok: true, lines: jsonlLines(plan.values) };
  const objects = (function* () {
    for (const row of plan.rows) yield Object.fromEntries(plan.columns.map((column, index) => [column, row[index]]));
  })();
  return { ok: true, lines: jsonlLines(objects) };
}
var utf8 = new TextEncoder();
function collectExport(lines, format) {
  let bytes = 0;
  let rows = 0;
  const chunks = [];
  for (const line of lines) {
    bytes += utf8.encode(line.text).byteLength;
    if (bytes > MAX_EXPORT_BYTES) return { ok: false, error: `too large for ${format}` };
    chunks.push(line.text);
    if (line.row) rows++;
  }
  return { ok: true, text: chunks.join(""), rows };
}
function buildQueryExport(query, format) {
  const prepared = queryExportLines(query, format);
  return prepared.ok ? collectExport(prepared.lines, format === "csv" ? "CSV" : "JSONL") : prepared;
}
function startQueryExport(query, format) {
  const prepared = queryExportLines(query, format);
  if (!prepared.ok) return prepared;
  const exportId = `e${++nextQueryExportId}`;
  queryExportSessions.set(exportId, {
    iterator: prepared.lines[Symbol.iterator](),
    rows: 0,
    bytes: 0,
    pendingOffset: 0
  });
  return { ok: true, exportId };
}
function nextQueryExport(exportId) {
  const session = queryExportSessions.get(exportId);
  if (!session) return { ok: false, error: `unknown or expired export '${exportId}'` };
  const chunks = [];
  let chunkBytes = 0;
  try {
    while (chunkBytes < EXPORT_CHUNK_BYTES) {
      if (!session.pending) {
        const next = session.iterator.next();
        if (next.done) {
          queryExportSessions.delete(exportId);
          return { ok: true, text: chunks.join(""), rows: session.rows, bytes: session.bytes, done: true };
        }
        session.pending = next.value;
        session.pendingOffset = 0;
      }
      const part = utf8Prefix(session.pending.text, session.pendingOffset, EXPORT_CHUNK_BYTES - chunkBytes);
      if (!part.text) break;
      if (session.bytes + part.bytes > MAX_EXPORT_BYTES) {
        queryExportSessions.delete(exportId);
        return { ok: false, error: `too large for export (${MAX_EXPORT_BYTES} byte limit)` };
      }
      chunks.push(part.text);
      chunkBytes += part.bytes;
      session.bytes += part.bytes;
      session.pendingOffset = part.end;
      if (session.pendingOffset === session.pending.text.length) {
        if (session.pending.row) session.rows++;
        session.pending = void 0;
      }
    }
    return { ok: true, text: chunks.join(""), rows: session.rows, bytes: session.bytes, done: false };
  } catch (error) {
    queryExportSessions.delete(exportId);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
function utf8Prefix(text, start, maxBytes) {
  let end = start;
  let bytes = 0;
  while (end < text.length) {
    const first = text.charCodeAt(end);
    const pair = first >= 55296 && first <= 56319 && end + 1 < text.length && text.charCodeAt(end + 1) >= 56320 && text.charCodeAt(end + 1) <= 57343;
    const width = pair ? 4 : first < 128 ? 1 : first < 2048 ? 2 : 3;
    if (bytes + width > maxBytes) break;
    bytes += width;
    end += pair ? 2 : 1;
  }
  return { text: text.slice(start, end), end, bytes };
}
function buildCsv(source) {
  if (source === "table") {
    if (!tableArr) return { ok: false, error: "no table open" };
    const rows = tableIdx.map((orig) => tableCols.map((c) => tableCell(orig, c)));
    return collectExport(csvLines(tableCols, rows), "CSV");
  }
  if (source === "query") {
    if (!lastQueryText) return { ok: false, error: "no query result to export" };
    return buildQueryExport(lastQueryText, "csv");
  }
  return { ok: false, error: "unknown csv source" };
}
function handle(msg) {
  switch (msg.type) {
    case "parse":
      return doParse(
        msg.text,
        msg.apply === true,
        msg.repair !== false,
        typeof msg.expandRows === "number" ? msg.expandRows : 0
      );
    case "formatText":
      return formatStandalone(msg.text);
    case "rows":
      return { rows: getRows(msg.start, msg.count) };
    case "sticky":
      return { rows: stickyRows(msg.top, msg.max) };
    case "toggle":
      return { totalRows: toggle(msg.id, msg.index) };
    case "collapseAll":
      return { totalRows: collapseAll() };
    case "expandSubtree":
      return expandSubtree(msg.id ?? rootId, msg.cap);
    case "search":
      return doSearch(msg.query);
    case "find":
      return doSearch(msg.query, Math.min(50, Math.max(1, Number(msg.limit) || 8)), false);
    case "reveal":
      return revealResult(msg.index);
    case "sameValue":
      return sameValue(msg.id);
    case "nodePaths":
      return nodePaths(msg.id);
    case "revealPath":
      return revealByPath(msg.path);
    case "unpack":
      return unpack(msg.id, msg.index, msg.commit === true);
    case "filter":
      return applyFilter(msg.query);
    case "diff":
      return doDiff(msg.otherText, msg.ignore, msg.keys ?? "");
    case "compareInit":
      return doCompareInit(
        typeof msg.baselineText === "string" ? msg.baselineText : "",
        msg.rules,
        msg.displayMode,
        msg.nodeCap,
        typeof msg.expandRows === "number" ? msg.expandRows : 0
      );
    case "compareRows":
      return { rows: compareRows(msg.start, msg.count) };
    case "compareToggle":
      return { totalRows: compareToggle(msg.id, msg.index) };
    case "compareSetView":
      return doCompareSetView(msg.filter, msg.displayMode);
    case "compareCollapse":
      return { totalRows: compareCollapse() };
    case "compareClose":
      clearCompareState();
      return { ok: true, totalRows: 0 };
    case "tableInit":
      return tableInit(msg.id);
    case "tableSort":
      return tableSort(msg.col, msg.dir);
    case "tableRows":
      return { rows: tableRows(msg.start, msg.count) };
    case "csv":
      return buildCsv(msg.source);
    case "exportQuery":
      return buildQueryExport(msg.query, msg.format);
    case "exportStart":
      return startQueryExport(msg.query, msg.format);
    case "exportNext":
      return nextQueryExport(msg.exportId);
    case "exportAbort":
      return { ok: queryExportSessions.delete(msg.exportId) };
    case "checkMeasure":
      return doCheckMeasure(msg.q, msg.evidence, msg.cardinalityCap);
    case "query":
      return doQuery(msg.q, {
        offset: msg.offset,
        limit: msg.limit,
        cardinalityCap: msg.cardinalityCap
      });
    case "profile": {
      const root = nodes.get(rootId);
      if (!root) return { ok: false, error: "no document open" };
      return profileQuery(
        root.value,
        msg.query,
        msg.fields ?? [],
        msg.top
      );
    }
    case "queryReveal":
      return queryReveal(msg.i);
    case "queryFilter":
      return queryFilter();
    case "queryCopy":
      return queryCopy();
    case "querySample":
      return querySample(msg.n, msg.chars ?? 0, msg.q);
    case "viewState":
      return viewState();
    case "queryRowsCopy":
      return queryRowsCopy();
    case "schema":
      return buildSchema(msg.path);
    case "runExample":
      return buildRunExample();
    case "hasPaths":
      return pathsPresent(msg.paths ?? []);
    case "undo":
      return doUndo();
    case "redo":
      return doRedo();
    case "stringify": {
      const root = nodes.get(rootId);
      return { text: stringify(root.value, void 0, msg.space || void 0) ?? "" };
    }
    case "stringifyLines": {
      const root = nodes.get(rootId);
      return serializeWithLines(root.value);
    }
    case "setValue":
      return setNodeValue(msg.id, msg.text, msg.index);
    case "nodeValue": {
      const n = nodes.get(msg.id);
      return { text: n ? stringify(n.value, void 0, 2) ?? "" : "" };
    }
    case "nodePath":
      return { text: formatPath(pathSegs(msg.id)) };
    default:
      return { error: `unknown message: ${msg.type}` };
  }
}
async function handleAsync(msg) {
  if (msg.type === "convertInspect" || msg.type === "convertPreview" || msg.type === "convertRun") {
    const root = nodes.get(rootId);
    if (!root) return { error: "no document open" };
    const doc = effValue(root);
    if (msg.type === "convertInspect") {
      return convertInspect(doc, msg.hints);
    }
    const spec = msg.spec;
    if (msg.type === "convertPreview") {
      return convertPreview(doc, spec, msg.rows ?? 20);
    }
    return convertRun(doc, spec);
  }
  if (msg.type === "compressPayload") {
    if (typeof msg.text !== "string") throw new TypeError("compressPayload requires text");
    if (!isValidJsonText(msg.text)) {
      return {
        ok: false,
        error: "enter valid JSON before compressing"
      };
    }
    const level = typeof msg.level === "number" ? msg.level : void 0;
    try {
      const format = msg.format ?? "base64-zstd";
      return {
        ok: true,
        b64: await encodePayload(msg.text, format, level),
        sourceBytes: new TextEncoder().encode(msg.text).length
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  if (msg.type === "decodePayload") {
    const input = msg.input;
    if (typeof input !== "string" && !(input instanceof ArrayBuffer) && !(input instanceof Uint8Array)) {
      throw new TypeError("decodePayload input must be a string, ArrayBuffer, or Uint8Array");
    }
    const decodeOptions = typeof msg.options === "object" && msg.options !== null ? msg.options : {};
    const result = await decodeJsonPayload(input, decodeOptions);
    if (!result.ok) return result;
    const { bytes: _decodedBytes, ...response } = result;
    return response;
  }
  if (msg.type !== "transportInspect") return handle(msg);
  if (typeof msg.text !== "string") {
    throw new TypeError("transportInspect requires serialized JSON text");
  }
  const options = typeof msg.options === "object" && msg.options !== null ? msg.options : {};
  const zstdByteLength = msg.zstdByteLength;
  if (zstdByteLength !== void 0) {
    if (typeof zstdByteLength !== "number" || !Number.isSafeInteger(zstdByteLength) || zstdByteLength < 0) {
      throw new RangeError("transportInspect zstdByteLength must be a non-negative safe integer");
    }
    const { compressionLevel: _unusedCompressionLevel, ...measurementOptions } = options;
    return inspectTransportWithZstdBytes(
      msg.text,
      zstdByteLength,
      measurementOptions
    );
  }
  return inspectTransport(msg.text, options);
}
if (typeof self !== "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === "transportInspect" || msg.type === "decodePayload" || msg.type === "compressPayload" || msg.type === "convertInspect" || msg.type === "convertPreview" || msg.type === "convertRun") {
      void handleAsync(msg).then(
        (result) => post({ reqId: msg.reqId, ...result }),
        (err) => post({ reqId: msg.reqId, error: String(err) })
      );
      return;
    }
    try {
      post({ reqId: msg.reqId, ...handle(msg) });
    } catch (err) {
      post({ reqId: msg.reqId, error: String(err) });
    }
  };
}

// src/mcp/doc-ops.ts
import { link, lstat, open, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve as resolve2 } from "node:path";

// src/intake.ts
function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
var MAX_DOC_BYTES = 200 * 1024 * 1024;
function oversizeMessage(size) {
  return `this document is ${fmtBytes(size)} \u2014 beyond the ~${fmtBytes(MAX_DOC_BYTES)} a browser tab can hold as live objects. Extract the part you need (e.g. with jq) and open that instead.`;
}
function hasRawZstdMagic(bytes) {
  return bytes.length >= 4 && bytes[0] === 40 && bytes[1] === 181 && bytes[2] === 47 && bytes[3] === 253;
}
function payloadSniffNeedsDecode(sniff) {
  return sniff.recognized && (sniff.format !== "json-text" || sniff.wrapper !== "none");
}

// src/mcp/doc-ops.ts
var TOP_LEVEL_KEYS = 40;
var DIFF_SHOWN = 25;
var SAMPLE_VALUE_CHARS = 2e3;
var CELL_CHARS = 200;
function fail(error, hint) {
  return { ok: false, error, hint };
}
function cell(v) {
  if (typeof v === "string") return v.length > CELL_CHARS ? v.slice(0, CELL_CHARS) + "\u2026" : v;
  const text = stringify(v) ?? "null";
  return text.length > CELL_CHARS ? text.slice(0, CELL_CHARS) + "\u2026" : text;
}
function clip2(text, max) {
  return text.length > max ? text.slice(0, max) + `\u2026 (${text.length} chars)` : text;
}
async function loadDoc(engine2, source) {
  let text;
  let decoded;
  try {
    const raw = await readSource(source);
    if (!raw.ok) return raw;
    text = raw.text;
    decoded = raw.decoded;
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
  if (text.length > MAX_DOC_BYTES) return fail(oversizeMessage(text.length));
  const parsed = engine2({ type: "parse", text });
  if (!parsed.ok) {
    const at = parsed.line ? ` at line ${parsed.line}, column ${parsed.column}` : "";
    return fail(`${parsed.error}${at}`);
  }
  const root = engine2({ type: "rows", start: 0, count: 1 }).rows[0];
  const result = {
    ok: true,
    bytes: text.length,
    rootType: root.type,
    parseMs: parsed.parseMs ?? 0,
    repaired: parsed.repaired === true,
    jsonl: parsed.jsonl === true,
    decoded
  };
  if (root.type === "array") result.length = root.childCount;
  if (root.type === "object") {
    result.keys = engine2({ type: "rows", start: 1, count: TOP_LEVEL_KEYS }).rows.filter((r) => r.depth === 1 && r.type !== "chunk").map((r) => String(r.key));
  }
  return result;
}
async function readSource(source) {
  if (source.path && source.text !== void 0) {
    return fail("load_doc takes either path or text, not both");
  }
  if (source.text !== void 0) return decodeIfWrapped(source.text, source.text.length);
  if (!source.path) return fail("load_doc needs a path or text");
  let handle2;
  try {
    handle2 = await open(source.path, "r");
    const info = await handle2.stat();
    if (info.size > MAX_DOC_BYTES) return fail(oversizeMessage(info.size));
    const bytes = await handle2.readFile();
    if (hasRawZstdMagic(bytes)) return decodeBytes(bytes, info.size);
    return decodeIfWrapped(bytes.toString("utf8"), info.size);
  } finally {
    if (handle2) await handle2.close().catch(() => void 0);
  }
}
async function decodeIfWrapped(text, inputBytes) {
  if (!payloadSniffNeedsDecode(sniffPayloadText(text))) return { ok: true, text };
  return decodeBytes(text, inputBytes);
}
async function decodeBytes(input, inputBytes) {
  const result = await decodeJsonPayload(input, { maxDecodedBytes: MAX_DOC_BYTES });
  if (!result.ok) return fail(result.error.message);
  return {
    ok: true,
    text: result.text,
    decoded: `${result.metadata.format} \xB7 ${fmtBytes(inputBytes)} \u2192 ${fmtBytes(result.text.length)}`
  };
}
function getSchema(engine2, path) {
  const res = engine2({ type: "schema", path });
  if (res.text === void 0) return fail(res.error ?? "schema failed");
  return { ok: true, text: res.text };
}
function runQuery2(engine2, query, options = {}) {
  const r = engine2({ type: "query", q: query, ...options });
  if (!r.ok) return queryError(query, r.error ?? "query failed", r.pos ?? 0);
  switch (r.kind) {
    case "matches":
      return {
        ok: true,
        kind: "matches",
        total: r.total ?? 0,
        offset: r.offset ?? 0,
        complete: r.complete !== false,
        truncated: r.truncated === true,
        matches: (r.matches ?? []).map((m) => ({ path: m.pathText, preview: clip2(m.preview, CELL_CHARS) }))
      };
    case "value":
      return {
        ok: true,
        kind: "value",
        label: r.label ?? "",
        value: r.value === null || r.value === void 0 ? "null" : String(r.value),
        complete: r.complete !== false,
        note: r.note
      };
    case "groups":
      return {
        ok: true,
        kind: "groups",
        label: r.label ?? "",
        total: r.total ?? (r.groups?.length ?? 0),
        offset: r.offset ?? 0,
        complete: r.complete !== false,
        truncated: r.truncated === true,
        groups: (r.groups ?? []).map((g) => [clip2(g.key, CELL_CHARS), g.count])
      };
    case "rows":
      return {
        ok: true,
        kind: "rows",
        cols: r.cols ?? [],
        total: r.total ?? 0,
        offset: r.offset ?? 0,
        complete: r.complete !== false,
        truncated: r.truncated === true,
        note: r.note,
        rows: (r.rows ?? []).map((row) => row.map(cell))
      };
    default:
      return fail(`unexpected query result '${r.kind}'`);
  }
}
function profile(engine2, query, fields, top) {
  const result = engine2({ type: "profile", query, fields, top });
  if (!result.ok && typeof result.pos === "number") return queryError(query, result.error, result.pos);
  return result;
}
function sample(engine2, path, n) {
  const r = engine2({ type: "query", q: path });
  if (!r.ok) return queryError(path, r.error ?? "query failed", r.pos ?? 0);
  if (r.kind !== "matches") {
    return fail("sample takes a path, not an aggregate pipe", "run_query answers aggregates.");
  }
  const total2 = r.total ?? 0;
  if (total2 === 0) return fail(`no match for ${path}`, "get_schema shows which paths exist.");
  const s = engine2({ type: "querySample", n, chars: 0, q: path });
  if (!s.ok) return fail(`could not sample ${path}: ${s.error}`);
  return {
    ok: true,
    path,
    type: s.type,
    total: s.total,
    values: s.values.map((v) => ({ path: v.path, json: clip2(v.json, SAMPLE_VALUE_CHARS) }))
  };
}
function documentText(engine2) {
  return engine2({ type: "stringify", space: 0 }).text;
}
function diffAgainst(engine2, baselineText, keySpec) {
  const r = engine2({ type: "diff", otherText: baselineText, ignore: "", keys: keySpec });
  if (!r.ok) return fail(r.error ?? "diff failed");
  const changed = r.changed ?? [];
  const added = r.added ?? [];
  const removed = r.removed ?? [];
  const first = [
    ...changed.map((c) => ({ kind: "~", path: c.pathText, left: c.left, right: c.right })),
    ...added.map((c) => ({ kind: "+", path: c.pathText, right: c.right })),
    ...removed.map((c) => ({ kind: "-", path: c.pathText, left: c.left }))
  ].slice(0, DIFF_SHOWN);
  return {
    ok: true,
    added: added.length,
    removed: removed.length,
    changed: changed.length,
    truncated: r.truncated === true,
    first
  };
}
async function exportCsv(engine2, query, outPath, overwrite = false) {
  return exportResult(engine2, query, outPath, "csv", overwrite);
}
async function exportResult(engine2, query, outPath, format, overwrite = false) {
  const target = resolve2(outPath);
  try {
    if (!overwrite && await pathExists(target)) {
      return fail(`refusing to overwrite existing path '${target}'`, "Choose a new outPath or set overwrite=true explicitly.");
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  let started;
  try {
    started = engine2({ type: "exportStart", query, format });
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  if (!started.ok || !started.exportId) {
    const hint = format === "csv" ? "Project columns first: `| pluck(@.id, @.status)`, or aggregate with `| group(@.x)`." : void 0;
    return fail(started.error ?? `${format.toUpperCase()} export failed`, hint);
  }
  const exportId = started.exportId;
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomUUID()}.tmp`);
  let file;
  let tempExists = false;
  let rows = 0;
  let bytes = 0;
  try {
    file = await open(temp, "wx", 384);
    tempExists = true;
    for (; ; ) {
      const next = engine2({ type: "exportNext", exportId });
      if (!next.ok || next.text === void 0) throw new ExportFailure(next.error ?? `${format.toUpperCase()} export failed`);
      const chunkBytes = Buffer.byteLength(next.text, "utf8");
      if (bytes + chunkBytes > MAX_EXPORT_BYTES) {
        throw new ExportFailure(`too large for export (${MAX_EXPORT_BYTES} byte limit)`);
      }
      if (next.text) await file.writeFile(next.text, { encoding: "utf8" });
      bytes += chunkBytes;
      rows = next.rows ?? rows;
      if (next.done) break;
    }
    await file.sync();
    await file.close();
    file = void 0;
    if (overwrite) {
      await rename(temp, target);
      tempExists = false;
    } else {
      try {
        await link(temp, target);
      } catch (error) {
        if (hasCode(error, "EEXIST")) {
          throw new ExportFailure(`refusing to overwrite existing path '${target}'`);
        }
        throw error;
      }
      await unlink(temp).catch(() => void 0);
      tempExists = await pathExists(temp);
    }
    return { ok: true, format, outPath: target, rows, bytes, atomic: true };
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : String(error),
      error instanceof ExportFailure && error.message.includes("overwrite") ? "Choose a new outPath or set overwrite=true explicitly." : void 0
    );
  } finally {
    try {
      engine2({ type: "exportAbort", exportId });
    } catch {
    }
    if (file) await file.close().catch(() => void 0);
    if (tempExists) await unlink(temp).catch(() => void 0);
  }
}
var ExportFailure = class extends Error {
};
function hasCode(error, code) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
async function pathExists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (hasCode(error, "ENOENT")) return false;
    throw error;
  }
}
async function runChecks(engine2, checks, evidence, cardinalityCap) {
  const report = await runCheckSet(
    checks,
    (q) => engine2({
      type: "checkMeasure",
      q,
      evidence,
      ...cardinalityCap !== void 0 ? { cardinalityCap } : {}
    })
  );
  return {
    ok: true,
    summary: report.summary,
    checks: report.outcomes.map((o) => ({
      name: o.name,
      verdict: o.verdict,
      observed: o.observed,
      exact: o.exact,
      unit: o.unit,
      expected: expectationText(o.expectation, o.unit),
      summary: o.summary,
      ...o.note ? { note: o.note } : {},
      ...o.error ? { error: o.error } : {},
      ms: o.ms,
      evidence: o.verdict === "pass" ? [] : o.evidence.map((e) => ({ path: e.pathText, preview: clip2(e.preview, CELL_CHARS) }))
    }))
  };
}
async function inspectConversion(engine2, hints) {
  const result = await engine2({ type: "convertInspect", hints });
  if (!result.inspection || !result.spec) return fail(result.error ?? "converter inspection failed");
  return { ok: true, inspection: result.inspection, spec: result.spec };
}
async function convertToFile(engine2, spec, outPath, overwrite = false) {
  const result = await engine2({ type: "convertRun", spec });
  if (result.errors?.length) {
    return fail(
      `mapping has ${result.errors.length} problem(s): ${result.errors[0].at} \u2014 ${result.errors[0].message}`,
      result.errors.slice(1, 6).map((item) => `${item.at}: ${item.message}`).join("\n") || void 0
    );
  }
  if (!result.bytes || !result.format || !result.report) return fail(result.error ?? "conversion failed");
  try {
    await writeFile(outPath, result.bytes, { flag: overwrite ? "w" : "wx" });
  } catch (error) {
    const code = error.code;
    if (code === "EEXIST") return fail(`output already exists: ${outPath}`, "pass overwrite=true only when replacement is intended.");
    return fail(error instanceof Error ? error.message : String(error));
  }
  return {
    ok: true,
    outPath,
    format: result.format,
    bytes: result.bytes.byteLength,
    rows: result.rows ?? result.report.tables.reduce((total2, table) => total2 + table.rows, 0),
    report: result.report
  };
}
async function runDocOp(engine2, request, asyncEngine) {
  switch (request.op) {
    case "load":
      return loadDoc(engine2, { path: request.path, text: request.text });
    case "schema":
      return getSchema(engine2, request.path);
    case "query":
      return runQuery2(engine2, request.query, {
        offset: request.offset,
        limit: request.limit,
        cardinalityCap: request.cardinalityCap
      });
    case "profile":
      return profile(
        engine2,
        request.query,
        request.fields ?? [],
        request.top
      );
    case "sample":
      return sample(engine2, request.path, request.n);
    case "text":
      return { ok: true, text: documentText(engine2) };
    case "diff":
      return diffAgainst(engine2, request.baselineText, request.keySpec);
    case "csv":
      return exportCsv(engine2, request.query, request.outPath, request.overwrite === true);
    case "export":
      return exportResult(
        engine2,
        request.query,
        request.outPath,
        request.format,
        request.overwrite === true
      );
    case "checks":
      return runChecks(
        engine2,
        request.checks,
        request.evidence,
        request.cardinalityCap
      );
    case "convertInspect":
      return asyncEngine ? inspectConversion(asyncEngine, request.hints) : fail("converter operations are unavailable in this document host");
    case "convertRun":
      return asyncEngine ? convertToFile(
        asyncEngine,
        request.spec,
        request.outPath,
        request.overwrite === true
      ) : fail("converter operations are unavailable in this document host");
    default:
      return fail(`unknown document operation '${request.op}'`);
  }
}
function queryError(query, error, pos) {
  const lines = [`  ${query}`, `  ${" ".repeat(Math.max(0, Math.min(pos, query.length)))}^`];
  const near = nearMiss(query, error);
  if (near) lines.push(`suggestion: ${near}`);
  lines.push("", QUERY_GRAMMAR);
  return fail(`${error} (at ${pos})`, lines.join("\n"));
}
function nearMiss(query, error) {
  const unknownPipe = error.match(/unknown pipe function '([^']+)'/);
  if (unknownPipe) {
    const closest = closestWord(unknownPipe[1], [...QUERY_PIPES]);
    return closest ? `did you mean \`| ${closest}\`?` : null;
  }
  if (!query.trimStart().startsWith("$")) return "every query starts at the root: `$.field`";
  if (/\[\?\(/.test(query) && !/\)\]/.test(query)) return "a predicate closes with `)]` \u2014 `[?(@.x == 1)]`";
  if (/=[^=~]/.test(query)) return "comparison is `==`, not `=`";
  if (/"/.test(query)) return "string literals use single quotes: `@.status == 'FAILED'`";
  return null;
}
function closestWord(word, candidates) {
  let best = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const score = editDistance(word, candidate);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return bestScore <= Math.max(1, Math.floor(word.length / 3)) ? best : null;
}
function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

// src/mcp/doc-thread.ts
var engine = (msg) => handle(msg);
var port = parentPort;
if (!port) throw new Error("doc-thread must be started as a worker thread");
port.on("message", (request) => {
  void runDocOp(engine, request, handleAsync).then(
    (result) => port.postMessage({ id: request.id, result }),
    (err) => port.postMessage({ id: request.id, error: errorText(err) })
  );
});
function errorText(err) {
  return err instanceof Error ? err.message : String(err);
}
