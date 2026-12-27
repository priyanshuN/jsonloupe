import {
  LosslessNumber,
  compareLosslessNumber,
  isLosslessNumber,
  stringify
} from "./shared-YOTTNXYT.js";

// src/check.ts
var V3_EXPECTATION_TYPES = /* @__PURE__ */ new Set(["no-matches", "at-least-one", "exact-count"]);
function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
function validExpectation(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const expectation = value;
  const keys = Object.keys(expectation).length;
  switch (expectation.type) {
    case "no-matches":
    case "at-least-one":
      return keys === 1;
    case "exact-count":
    case "at-most":
      return keys === 2 && isCount(expectation.count);
    case "at-least":
      return keys === 2 && isCount(expectation.count) && expectation.count >= 1;
    case "between":
      return keys === 3 && isCount(expectation.min) && isCount(expectation.max) && expectation.min <= expectation.max;
    default:
      return false;
  }
}
function expectationBounds(expectation) {
  switch (expectation.type) {
    case "no-matches":
      return { lo: 0, hi: 0 };
    case "at-least-one":
      return { lo: 1, hi: Infinity };
    case "exact-count":
      return { lo: expectation.count, hi: expectation.count };
    case "at-most":
      return { lo: 0, hi: expectation.count };
    case "at-least":
      return { lo: expectation.count, hi: Infinity };
    case "between":
      return { lo: expectation.min, hi: expectation.max };
  }
}
var NOUNS = {
  match: ["match", "matches"],
  group: ["group", "groups"],
  distinct: ["distinct value", "distinct values"]
};
function noun(unit, n) {
  return NOUNS[unit][n === 1 ? 0 : 1];
}
function figure(n) {
  return n.toLocaleString("en-IN");
}
function expectationText(expectation, unit = "match") {
  switch (expectation.type) {
    case "no-matches":
      return `no ${NOUNS[unit][1]}`;
    case "at-least-one":
      return `at least one ${NOUNS[unit][0]}`;
    case "exact-count":
      return `exactly ${figure(expectation.count)} ${noun(unit, expectation.count)}`;
    case "at-most":
      return `at most ${figure(expectation.count)} ${noun(unit, expectation.count)}`;
    case "at-least":
      return `at least ${figure(expectation.count)} ${noun(unit, expectation.count)}`;
    case "between":
      return `between ${figure(expectation.min)} and ${figure(expectation.max)} ${NOUNS[unit][1]}`;
  }
}
var VERDICT_WORD = {
  pass: "Pass",
  fail: "Fail",
  inconclusive: "Inconclusive"
};
function evaluateCheck(expectation, observed, options = {}) {
  if (!isCount(observed)) {
    throw new Error("a check result count must be a non-negative safe integer");
  }
  if (!validExpectation(expectation)) throw new Error("a check expectation must be one jsonloupe knows");
  const exact = options.exact ?? true;
  const unit = options.unit ?? "match";
  const { lo, hi } = expectationBounds(expectation);
  let verdict;
  if (exact) verdict = observed >= lo && observed <= hi ? "pass" : "fail";
  else if (observed > hi) verdict = "fail";
  else if (hi === Infinity && observed >= lo) verdict = "pass";
  else verdict = "inconclusive";
  return {
    verdict,
    pass: verdict === "pass",
    observed,
    exact,
    unit,
    summary: `${VERDICT_WORD[verdict]} \u2014 ${exact ? "" : "at least "}${figure(observed)} ${noun(unit, observed)}; expected ${expectationText(expectation, unit)}`
  };
}

// src/query-grammar.ts
var QUERY_GRAMMAR = `Paths: $.key  $['odd key']  $[3]  $[-1]  $[1:5]  $.arr[*]  $..key (recursive)
  A [...] step attaches directly to what precedes it: $['odd key'], $.a['b c'] \u2014 never $.['odd key'].
  Any key that is not a plain identifier (space, '-', '.') must be bracketed: $['line-items'], @['unit price'].
  $.arr is the array itself; $.arr[*] is its elements \u2014 $.orders[*] | count counts the orders, $.orders | count is 1.
Predicates filter the CHILDREN of the current node: $.tasks[?(...)]
  A [?(...)] step already yields the matched elements \u2014 never follow it with [*].
  Operators: == != > >= < <=   (numbers and strings)
  Boolean: && || !   Grouping: ( )   \u2014 there is no !~; negate with !( \u2026 )
  Strings: @.name contains 'x'  |  startsWith  |  endsWith  |  @.name =~ /safe-regex/i
  Membership: @.status in ['A','B']    Arrays: @.tags contains 'x'
  Set: @.field \u2014 true unless the key is missing, null or false ('' and 0 count as set)
  Explicit: @.field present (key exists) | missing (no key) | isNull (value is null)
  Fields compare to fields: @.capacity.used > @.capacity.max
  A predicate holds one level only: no predicate inside a predicate, no $ path inside it
Pipes: append AT MOST ONE, at the very end. Pipes never chain \u2014 \`| top(...) | pluck(...)\` is invalid.
  | count   | sum(@.x)  | avg(@.x)  | min(@.x)  | max(@.x)
  | distinct   | group(@.x, @.y)   | top(@.score, @.id)   | bottom(@.score, @.id)
  | pluck(@.a, @.b.c)
  top/bottom/pluck already name their output columns \u2014 never add a second pipe to project them.
  A pipe argument is one plain field path (@.a.b) \u2014 no [*], no arithmetic, no second query.
  A pipe without args operates on the matched values themselves: $.a[*].n | sum`;
var QUERY_PIPES = [
  "count",
  "sum",
  "avg",
  "min",
  "max",
  "distinct",
  "group",
  "top",
  "bottom",
  "pluck"
];
var QUERY_EXAMPLES = `"how many tasks have no route" \u2192 $.tasks[?(!@.routeId)] | count
"how many orders are there" \u2192 $.orders[*] | count
"failed tasks by reason" \u2192 $.tasks[?(@.status =~ /^failed$/i)] | group(@.failureReason)
"tasks that are not cancelled" \u2192 $.tasks[?(!(@.status =~ /^cancelled$/i))]
"top delayed tasks" \u2192 $.tasks[*] | top(@.delayMinutes, @.id, @.status)
"highest value orders showing just their id and amount" \u2192 $.orders[*] | top(@.amount, @.id)
"all statuses that appear" \u2192 $..status | distinct
"ids and etas of pending tasks" \u2192 $.tasks[?(@.status =~ /^pending$/i)] | pluck(@.id, @.eta)
"total line value of failed orders" \u2192 $.orders[?(@.status =~ /^failed$/i)].items[*].lineTotal | sum
"sum of the line-total column" \u2192 $['line-items'][*] | sum(@['line-total'])
"the run id" \u2192 $['meta data']['run id']
"tasks outside india" \u2192 $.tasks[?(@.loc.lat < 8 || @.loc.lat > 37)]`;

// src/exact-number.ts
var MAX_POWER = 1e4;
var AVG_SCALE = 18;
var POW10 = /* @__PURE__ */ new Map([[0, 1n]]);
function isExactNumeric(value) {
  return typeof value === "number" && Number.isFinite(value) || isLosslessNumber(value);
}
function exactNumericText(value) {
  return isLosslessNumber(value) ? value.toString() : String(value);
}
function compareExactNumeric(a, b) {
  if (!isExactNumeric(a) || !isExactNumeric(b)) return null;
  const left = exactNumericText(a);
  const right = exactNumericText(b);
  const leftSign = numericSign(left);
  const rightSign = numericSign(right);
  if (leftSign === 0 || rightSign === 0) return leftSign === rightSign ? 0 : leftSign > rightSign ? 1 : -1;
  return compareLosslessNumber(new LosslessNumber(left), new LosslessNumber(right));
}
function numericSign(text) {
  if (/^-?[0.]+(?:[eE][+-]?\d+)?$/.test(text)) return 0;
  return text.startsWith("-") ? -1 : 1;
}
function canonicalExactNumeric(value) {
  const text = exactNumericText(value);
  const decimal = parseDecimal(text);
  return decimal ? decimalText(decimal) : text;
}
var ExactNumericStats = class {
  count = 0;
  unsupported = 0;
  sumValue = { coefficient: 0n, scale: 0 };
  minValue = null;
  maxValue = null;
  add(value) {
    if (!isExactNumeric(value)) return false;
    this.count++;
    if (this.minValue === null || compareExactNumeric(value, this.minValue) < 0) this.minValue = value;
    if (this.maxValue === null || compareExactNumeric(value, this.maxValue) > 0) this.maxValue = value;
    const decimal = parseDecimal(exactNumericText(value));
    const sum = decimal ? addDecimal(this.sumValue, decimal) : null;
    if (sum === null) this.unsupported++;
    else this.sumValue = sum;
    return true;
  }
  summary() {
    if (this.count === 0) {
      return { count: 0, unsupported: 0, sum: null, min: null, max: null, avg: null, averageRounded: false };
    }
    const min = displayNumber(exactNumericText(this.minValue));
    const max = displayNumber(exactNumericText(this.maxValue));
    if (this.unsupported > 0) {
      return {
        count: this.count,
        unsupported: this.unsupported,
        sum: null,
        min,
        max,
        avg: null,
        averageRounded: false
      };
    }
    const sumText = decimalText(this.sumValue);
    const average = divideDecimal(this.sumValue, this.count, AVG_SCALE);
    return {
      count: this.count,
      unsupported: 0,
      sum: displayNumber(sumText),
      min,
      max,
      avg: displayNumber(decimalText(average.value)),
      averageRounded: !average.exact
    };
  }
};
function parseDecimal(text) {
  const match = text.match(/^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return null;
  const exponent = Number(match[4] ?? 0);
  if (!Number.isSafeInteger(exponent)) return null;
  const fraction = match[3] ?? "";
  const digits = (match[2] + fraction).replace(/^0+(?=\d)/, "");
  let coefficient = BigInt((match[1] === "-" ? "-" : "") + digits);
  let scale = fraction.length - exponent;
  if (Math.abs(scale) > MAX_POWER) return null;
  if (scale < 0) {
    coefficient *= pow10(-scale);
    scale = 0;
  }
  return normalize({ coefficient, scale });
}
function addDecimal(a, b) {
  const scale = Math.max(a.scale, b.scale);
  const shiftA = scale - a.scale;
  const shiftB = scale - b.scale;
  if (shiftA > MAX_POWER || shiftB > MAX_POWER) return null;
  return normalize({
    coefficient: a.coefficient * pow10(shiftA) + b.coefficient * pow10(shiftB),
    scale
  });
}
function divideDecimal(value, divisor, precision) {
  const denominator = BigInt(divisor) * pow10(value.scale);
  const scaled = value.coefficient * pow10(precision);
  let quotient = scaled / denominator;
  const remainder = scaled % denominator;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  if (absRemainder * 2n >= denominator) quotient += value.coefficient < 0n ? -1n : 1n;
  return { value: normalize({ coefficient: quotient, scale: precision }), exact: remainder === 0n };
}
function normalize(value) {
  let { coefficient, scale } = value;
  while (scale > 0 && coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale--;
  }
  return { coefficient, scale };
}
function decimalText(value) {
  const normalized = normalize(value);
  const negative = normalized.coefficient < 0n;
  const digits = (negative ? -normalized.coefficient : normalized.coefficient).toString();
  if (normalized.scale === 0) return (negative ? "-" : "") + digits;
  const padded = digits.padStart(normalized.scale + 1, "0");
  const at = padded.length - normalized.scale;
  return `${negative ? "-" : ""}${padded.slice(0, at)}.${padded.slice(at)}`;
}
function displayNumber(text) {
  const value = Number(text);
  if (!Number.isFinite(value)) return text;
  if (/^-?\d+$/.test(text)) return Number.isSafeInteger(value) ? value : text;
  return String(value) === text ? value : text;
}
function pow10(power) {
  const cached = POW10.get(power);
  if (cached !== void 0) return cached;
  const value = 10n ** BigInt(power);
  POW10.set(power, value);
  return value;
}

// src/query.ts
var MATCH_CAP = 5e3;
var GROUP_CAP = 1e3;
var ROW_CAP = 5e3;
var CARDINALITY_CAP = 1e5;
var RANK_CAP = 5e3;
var RANK_DEFAULT = 10;
var QErr = class extends Error {
  constructor(msg, pos) {
    super(msg);
    this.pos = pos;
  }
  pos;
};
var WORD_OPS = /* @__PURE__ */ new Set(["in", "contains", "startsWith", "endsWith", "present", "missing", "isNull"]);
var MAX_REGEX_CHARS = 256;
var SAFE_REGEX_FLAGS = /^[imsu]*$/;
function hasNestedUnboundedQuantifier(body) {
  const groups = [];
  let inClass = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "(") groups.push(false);
    else if (c === ")") {
      const inner = groups.pop() ?? false;
      if (inner && /^\s*(?:[+*]|\{)/.test(body.slice(i + 1))) return true;
      if (inner && groups.length) groups[groups.length - 1] = true;
    } else if ((c === "+" || c === "*") && groups.length) groups[groups.length - 1] = true;
  }
  return false;
}
function regexSafetyError(body, flags) {
  if (body.length > MAX_REGEX_CHARS) return `regex is longer than ${MAX_REGEX_CHARS} characters`;
  if (!SAFE_REGEX_FLAGS.test(flags)) return "regex flags are limited to i, m, s and u";
  if (/\\[1-9]/.test(body)) return "regex backreferences are not supported";
  if (hasNestedUnboundedQuantifier(body)) return "regex contains nested unbounded quantifiers";
  return null;
}
function lex(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const pos = i;
    if (c === " " || c === "	" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (c === ".") {
      if (src[i + 1] === ".") {
        toks.push({ t: "punct", v: "..", pos });
        i += 2;
      } else {
        toks.push({ t: "punct", v: ".", pos });
        i++;
      }
      continue;
    }
    if ("$[]()*:,@?".includes(c)) {
      toks.push({ t: "punct", v: c, pos });
      i++;
      continue;
    }
    if (c === "|") {
      if (src[i + 1] === "|") {
        toks.push({ t: "op", v: "||", pos });
        i += 2;
      } else {
        toks.push({ t: "punct", v: "|", pos });
        i++;
      }
      continue;
    }
    if (c === "&") {
      if (src[i + 1] !== "&") throw new QErr("expected '&&'", pos);
      toks.push({ t: "op", v: "&&", pos });
      i += 2;
      continue;
    }
    if (c === "!") {
      if (src[i + 1] === "=") {
        toks.push({ t: "op", v: "!=", pos });
        i += 2;
      } else {
        toks.push({ t: "punct", v: "!", pos });
        i++;
      }
      continue;
    }
    if (c === "=") {
      if (src[i + 1] === "=") {
        toks.push({ t: "op", v: "==", pos });
        i += 2;
        continue;
      }
      if (src[i + 1] === "~") {
        i += 2;
        while (i < src.length && src[i] === " ") i++;
        if (src[i] !== "/") throw new QErr("expected /regex/ after =~", i);
        let j = i + 1;
        let body = "";
        while (j < src.length && src[j] !== "/") {
          if (src[j] === "\\") {
            body += src[j] + (src[j + 1] ?? "");
            j += 2;
          } else {
            body += src[j];
            j++;
          }
        }
        if (j >= src.length) throw new QErr("unterminated regex", i);
        j++;
        let flags = "";
        while (j < src.length && /[a-z]/i.test(src[j])) flags += src[j++];
        const unsafe = regexSafetyError(body, flags);
        if (unsafe) throw new QErr(unsafe, i);
        let re;
        try {
          re = new RegExp(body, flags);
        } catch (e) {
          throw new QErr(`bad regex: ${String(e)}`, i);
        }
        toks.push({ t: "op", v: "=~", pos });
        toks.push({ t: "regex", v: body, re, pos: i });
        i = j;
        continue;
      }
      throw new QErr("expected '==' or '=~'", pos);
    }
    if (c === ">") {
      if (src[i + 1] === "=") {
        toks.push({ t: "op", v: ">=", pos });
        i += 2;
      } else {
        toks.push({ t: "op", v: ">", pos });
        i++;
      }
      continue;
    }
    if (c === "<") {
      if (src[i + 1] === "=") {
        toks.push({ t: "op", v: "<=", pos });
        i += 2;
      } else {
        toks.push({ t: "op", v: "<", pos });
        i++;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") {
          const n = src[j + 1];
          s += n === "n" ? "\n" : n === "t" ? "	" : n ?? "";
          j += 2;
        } else {
          s += src[j++];
        }
      }
      if (j >= src.length) throw new QErr("unterminated string", pos);
      toks.push({ t: "str", v: s, pos });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c) || c === "-" && /[0-9]/.test(src[i + 1] ?? "")) {
      let j = i + 1;
      while (j < src.length && /[0-9.eE+-]/.test(src[j])) {
        if ((src[j] === "-" || src[j] === "+") && !/[eE]/.test(src[j - 1])) break;
        j++;
      }
      const n = Number(src.slice(i, j));
      if (!Number.isFinite(n)) throw new QErr("bad number", pos);
      toks.push({ t: "num", v: src.slice(i, j), n, pos });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      const w = src.slice(i, j);
      toks.push(WORD_OPS.has(w) ? { t: "op", v: w, pos } : { t: "ident", v: w, pos });
      i = j;
      continue;
    }
    throw new QErr(`unexpected '${c}'`, pos);
  }
  toks.push({ t: "end", v: "", pos: src.length });
  return toks;
}
function isKeyToken(token) {
  return token.t === "ident" || token.t === "op" && WORD_OPS.has(token.v);
}
var Parser = class {
  constructor(toks) {
    this.toks = toks;
  }
  toks;
  k = 0;
  peek() {
    return this.toks[this.k];
  }
  next() {
    return this.toks[this.k++];
  }
  isPunct(v) {
    const t = this.peek();
    return t.t === "punct" && t.v === v;
  }
  eatPunct(v) {
    if (!this.isPunct(v)) throw new QErr(`expected '${v}'`, this.peek().pos);
    this.next();
  }
  parseQuery() {
    this.eatPunct("$");
    const segs = [];
    for (; ; ) {
      if (this.isPunct(".")) {
        this.next();
        if (this.isPunct("*")) {
          this.next();
          segs.push({ kind: "wild" });
        } else {
          const t = this.next();
          if (!isKeyToken(t)) throw new QErr("expected key after .", t.pos);
          segs.push({ kind: "key", name: t.v, pos: t.pos });
        }
      } else if (this.isPunct("..")) {
        this.next();
        if (this.isPunct("*")) {
          const star = this.next();
          segs.push({ kind: "recur", name: null, pos: star.pos });
        } else {
          const t = this.next();
          if (!isKeyToken(t)) throw new QErr("expected key after ..", t.pos);
          segs.push({ kind: "recur", name: t.v, pos: t.pos });
        }
      } else if (this.isPunct("[")) {
        this.next();
        segs.push(this.parseBracket());
        this.eatPunct("]");
      } else {
        break;
      }
    }
    let pipe = null;
    if (this.isPunct("|")) {
      this.next();
      const t = this.next();
      if (t.t !== "ident") throw new QErr("expected pipe function after |", t.pos);
      const args = [];
      if (this.isPunct("(")) {
        this.next();
        for (; ; ) {
          this.eatPunct("@");
          args.push(this.parseTail());
          if (this.isPunct(",")) {
            this.next();
            continue;
          }
          break;
        }
        this.eatPunct(")");
      }
      pipe = { fn: t.v, args };
    }
    const end = this.peek();
    if (end.t !== "end") throw new QErr(`unexpected '${end.v}'`, end.pos);
    return { segs, pipe };
  }
  parseBracket() {
    if (this.isPunct("*")) {
      this.next();
      return { kind: "wild" };
    }
    if (this.isPunct("?")) {
      this.next();
      this.eatPunct("(");
      const expr = this.parseOr();
      this.eatPunct(")");
      return { kind: "pred", expr };
    }
    const t = this.peek();
    if (t.t === "str") {
      this.next();
      return { kind: "key", name: t.v, pos: t.pos };
    }
    if (this.isPunct(":")) {
      this.next();
      const e = this.peek();
      if (e.t === "num") {
        this.next();
        return { kind: "slice", start: null, end: e.n };
      }
      return { kind: "slice", start: null, end: null };
    }
    if (t.t === "num") {
      this.next();
      if (this.isPunct(":")) {
        this.next();
        const e = this.peek();
        if (e.t === "num") {
          this.next();
          return { kind: "slice", start: t.n, end: e.n };
        }
        return { kind: "slice", start: t.n, end: null };
      }
      if (!Number.isInteger(t.n)) throw new QErr("index must be an integer", t.pos);
      return { kind: "index", i: t.n };
    }
    throw new QErr("expected index, slice, string key, * or ?(\u2026)", t.pos);
  }
  parseTail() {
    const tail = [];
    for (; ; ) {
      if (this.isPunct(".")) {
        this.next();
        const t = this.next();
        if (!isKeyToken(t)) throw new QErr("expected key after .", t.pos);
        tail.push({ kind: "key", name: t.v, pos: t.pos });
      } else if (this.isPunct("[")) {
        this.next();
        const t = this.next();
        if (t.t === "num" && Number.isInteger(t.n)) tail.push({ kind: "index", i: t.n, pos: t.pos });
        else if (t.t === "str") tail.push({ kind: "key", name: t.v, pos: t.pos });
        else throw new QErr("expected index or string key", t.pos);
        this.eatPunct("]");
      } else {
        return tail;
      }
    }
  }
  parseOr() {
    const parts = [this.parseAnd()];
    while (this.peek().t === "op" && this.peek().v === "||") {
      this.next();
      parts.push(this.parseAnd());
    }
    return parts.length === 1 ? parts[0] : { kind: "or", parts };
  }
  parseAnd() {
    const parts = [this.parseUnary()];
    while (this.peek().t === "op" && this.peek().v === "&&") {
      this.next();
      parts.push(this.parseUnary());
    }
    return parts.length === 1 ? parts[0] : { kind: "and", parts };
  }
  parseUnary() {
    if (this.isPunct("!")) {
      this.next();
      return { kind: "not", e: this.parseUnary() };
    }
    if (this.isPunct("(")) {
      this.next();
      const e = this.parseOr();
      this.eatPunct(")");
      return e;
    }
    return this.parseCmp();
  }
  parseCmp() {
    const l = this.parseOperand();
    const t = this.peek();
    if (t.t === "op" && ["present", "missing", "isNull"].includes(t.v)) {
      this.next();
      return t.v === "present" ? { kind: "present", o: l } : t.v === "missing" ? { kind: "missing", o: l } : { kind: "null", o: l };
    }
    if (t.t === "op" && ["==", "!=", ">", ">=", "<", "<=", "contains", "startsWith", "endsWith"].includes(t.v)) {
      this.next();
      const r = this.parseOperand();
      return { kind: "cmp", op: t.v, l, r };
    }
    if (t.t === "op" && t.v === "in") {
      this.next();
      this.eatPunct("[");
      const list = [];
      for (; ; ) {
        const lt = this.next();
        if (lt.t === "str") list.push(lt.v);
        else if (lt.t === "num") list.push(new LosslessNumber(lt.v));
        else if (lt.t === "ident" && ["true", "false", "null"].includes(lt.v)) {
          list.push(lt.v === "true" ? true : lt.v === "false" ? false : null);
        } else throw new QErr("expected literal in list", lt.pos);
        if (this.isPunct(",")) {
          this.next();
          continue;
        }
        break;
      }
      this.eatPunct("]");
      return { kind: "in", l, list };
    }
    if (t.t === "op" && t.v === "=~") {
      this.next();
      const rt = this.next();
      if (rt.t !== "regex") throw new QErr("expected /regex/", rt.pos);
      return { kind: "match", l, re: rt.re };
    }
    return { kind: "exists", o: l };
  }
  parseOperand() {
    const t = this.peek();
    if (this.isPunct("@")) {
      this.next();
      return { kind: "path", tail: this.parseTail() };
    }
    if (t.t === "str") {
      this.next();
      return { kind: "lit", value: t.v };
    }
    if (t.t === "num") {
      this.next();
      return { kind: "lit", value: new LosslessNumber(t.v) };
    }
    if (t.t === "ident" && ["true", "false", "null"].includes(t.v)) {
      this.next();
      return { kind: "lit", value: t.v === "true" ? true : t.v === "false" ? false : null };
    }
    throw new QErr("expected @path or literal", t.pos);
  }
};
function isObj(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !isLosslessNumber(v);
}
function resolveTail(v, tail) {
  for (const s of tail) {
    if (s.kind === "key") {
      if (isObj(v) && Object.prototype.hasOwnProperty.call(v, s.name)) v = v[s.name];
      else return void 0;
    } else {
      if (Array.isArray(v)) {
        const i = s.i < 0 ? v.length + s.i : s.i;
        if (i >= 0 && i < v.length) v = v[i];
        else return void 0;
      } else return void 0;
    }
  }
  return v;
}
function operandValue(o, cur) {
  return o.kind === "lit" ? o.value : resolveTail(cur, o.tail);
}
function eq(a, b) {
  if (a === void 0 || b === void 0) return false;
  const numeric = compareExactNumeric(a, b);
  if (numeric !== null) return numeric === 0;
  return a === b;
}
function evalExpr(e, cur) {
  switch (e.kind) {
    case "or":
      return e.parts.some((p) => evalExpr(p, cur));
    case "and":
      return e.parts.every((p) => evalExpr(p, cur));
    case "not":
      return !evalExpr(e.e, cur);
    case "exists": {
      const v = operandValue(e.o, cur);
      return v !== void 0 && v !== null && v !== false;
    }
    case "present":
      return operandValue(e.o, cur) !== void 0;
    case "missing":
      return operandValue(e.o, cur) === void 0;
    case "null":
      return operandValue(e.o, cur) === null;
    case "in": {
      const v = operandValue(e.l, cur);
      return e.list.some((x) => eq(x, v));
    }
    case "match": {
      const v = operandValue(e.l, cur);
      return typeof v === "string" && e.re.test(v);
    }
    case "cmp": {
      const a = operandValue(e.l, cur);
      const b = operandValue(e.r, cur);
      switch (e.op) {
        case "==":
          return eq(a, b);
        case "!=":
          return !eq(a, b) || a === void 0 && b === void 0;
        case ">":
        case ">=":
        case "<":
        case "<=": {
          const numeric = compareExactNumeric(a, b);
          if (numeric !== null)
            return e.op === ">" ? numeric > 0 : e.op === ">=" ? numeric >= 0 : e.op === "<" ? numeric < 0 : numeric <= 0;
          if (typeof a === "string" && typeof b === "string") {
            return e.op === ">" ? a > b : e.op === ">=" ? a >= b : e.op === "<" ? a < b : a <= b;
          }
          return false;
        }
        case "contains": {
          if (typeof a === "string") return typeof b === "string" && a.includes(b);
          if (Array.isArray(a)) return a.some((x) => eq(x, b));
          return false;
        }
        case "startsWith":
          return typeof a === "string" && typeof b === "string" && a.startsWith(b);
        case "endsWith":
          return typeof a === "string" && typeof b === "string" && a.endsWith(b);
        default:
          return false;
      }
    }
  }
}
function* children(v) {
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) yield [i, v[i]];
    return;
  }
  if (isObj(v)) {
    for (const key of Object.keys(v)) yield [key, v[key]];
  }
}
function* walk(root, segs) {
  function* at(value, path, index) {
    if (index === segs.length) {
      yield { path, value };
      return;
    }
    const seg = segs[index];
    switch (seg.kind) {
      case "key":
        if (isObj(value) && Object.prototype.hasOwnProperty.call(value, seg.name)) {
          yield* at(value[seg.name], [...path, seg.name], index + 1);
        }
        return;
      case "index": {
        if (!Array.isArray(value)) return;
        const i = seg.i < 0 ? value.length + seg.i : seg.i;
        if (i >= 0 && i < value.length) yield* at(value[i], [...path, i], index + 1);
        return;
      }
      case "slice": {
        if (!Array.isArray(value)) return;
        const n = value.length;
        const norm = (x) => x < 0 ? Math.max(0, n + x) : Math.min(x, n);
        const start = seg.start === null ? 0 : norm(seg.start);
        const end = seg.end === null ? n : norm(seg.end);
        for (let i = start; i < end; i++) yield* at(value[i], [...path, i], index + 1);
        return;
      }
      case "wild":
        for (const [key, child] of children(value)) yield* at(child, [...path, key], index + 1);
        return;
      case "pred":
        for (const [key, child] of children(value)) {
          if (evalExpr(seg.expr, child)) yield* at(child, [...path, key], index + 1);
        }
        return;
      case "recur": {
        const stack = [
          { iterator: children(value), path }
        ];
        while (stack.length) {
          const parent = stack[stack.length - 1];
          const next = parent.iterator.next();
          if (next.done) {
            stack.pop();
            continue;
          }
          const [key, child] = next.value;
          const childPath = [...parent.path, key];
          if (seg.name === null || key === seg.name) yield* at(child, childPath, index + 1);
          stack.push({ iterator: children(child), path: childPath });
        }
      }
    }
  }
  yield* at(root, [], 0);
}
function tailLabel(tail) {
  if (!tail.length) return "value";
  return tail.map((s) => s.kind === "key" ? s.name : `[${s.i}]`).join(".");
}
function bucketOf(value) {
  if (value === void 0) return { id: "u:", label: "(absent)", value: "(absent)" };
  if (value === null) return { id: "l:", label: "null", value: null };
  if (isExactNumeric(value)) {
    const text2 = canonicalExactNumeric(value);
    return { id: `n:${text2}`, label: exactNumericText(value), value };
  }
  if (typeof value === "string") return { id: `s:${value}`, label: value, value };
  if (typeof value === "boolean") return { id: `b:${value}`, label: String(value), value };
  const text = stringify(value) ?? String(value);
  return { id: `j:${text}`, label: text.length > 120 ? text.slice(0, 120) + "\u2026" : text, value };
}
function rankKind(value) {
  if (isExactNumeric(value)) return "number";
  return typeof value === "string" ? "string" : null;
}
function compareRankKeys(a, b, kind) {
  if (kind === "number") return compareExactNumeric(a, b) ?? 0;
  return a < b ? -1 : a > b ? 1 : 0;
}
function compareRanked(a, b, kind, top) {
  const compared = compareRankKeys(a.key, b.key, kind);
  if (compared !== 0) return top ? -compared : compared;
  return a.sequence - b.sequence;
}
function retainRanked(heap, candidate, capacity, compare) {
  if (capacity === 0) return;
  if (heap.length < capacity) {
    heap.push(candidate);
    let child = heap.length - 1;
    while (child > 0) {
      const parent2 = Math.floor((child - 1) / 2);
      if (compare(heap[parent2], heap[child]) >= 0) break;
      [heap[parent2], heap[child]] = [heap[child], heap[parent2]];
      child = parent2;
    }
    return;
  }
  if (compare(candidate, heap[0]) >= 0) return;
  heap[0] = candidate;
  let parent = 0;
  for (; ; ) {
    const left = parent * 2 + 1;
    const right = left + 1;
    let worst = parent;
    if (left < heap.length && compare(heap[left], heap[worst]) > 0) worst = left;
    if (right < heap.length && compare(heap[right], heap[worst]) > 0) worst = right;
    if (worst === parent) break;
    [heap[parent], heap[worst]] = [heap[worst], heap[parent]];
    parent = worst;
  }
}
function window(options, fallbackLimit) {
  const offset = Number.isFinite(options?.offset) ? Math.max(0, Math.floor(options.offset)) : 0;
  const limit = Number.isFinite(options?.limit) ? Math.max(0, Math.floor(options.limit)) : fallbackLimit;
  return { offset, limit };
}
function windowIsTruncated(total, offset, shown, complete) {
  return !complete || offset > 0 || offset + shown < total;
}
function applyPipe(matches, pipe, options) {
  const arg = pipe.args[0] ?? [];
  const pick = (m) => arg.length ? resolveTail(m.value, arg) : m.value;
  const counted = options?.onCounted;
  switch (pipe.fn) {
    case "count": {
      if (pipe.args.length) return { ok: false, error: "count does not take a field argument; put the field in the path", pos: 0 };
      let total = 0;
      for (const match of matches) {
        total++;
        counted?.(match);
      }
      return { ok: true, kind: "value", label: "count", value: total, complete: true };
    }
    case "sum":
    case "avg":
    case "min":
    case "max": {
      if (pipe.args.length > 1) return { ok: false, error: `${pipe.fn} accepts at most one @path argument`, pos: 0 };
      let total = 0;
      const stats = new ExactNumericStats();
      for (const match of matches) {
        total++;
        stats.add(pick(match));
      }
      const summary = stats.summary();
      const skipped = total - summary.count;
      const notes = [
        `${summary.count} numeric value${summary.count === 1 ? "" : "s"}${skipped ? `, ${skipped} skipped` : ""}`
      ];
      if (summary.unsupported) notes.push(`${summary.unsupported} extreme exponent value${summary.unsupported === 1 ? "" : "s"} could not be aggregated exactly`);
      if (pipe.fn === "avg" && summary.averageRounded) notes.push("average rounded to 18 decimal places");
      const value = pipe.fn === "sum" ? summary.sum : pipe.fn === "avg" ? summary.avg : pipe.fn === "min" ? summary.min : summary.max;
      return { ok: true, kind: "value", label: pipe.fn, value, complete: summary.unsupported === 0, note: notes.join("; ") };
    }
    case "distinct": {
      const cap = Math.max(1, options?.cardinalityCap ?? CARDINALITY_CAP);
      const seen = /* @__PURE__ */ new Map();
      let complete = true;
      for (const match of matches) {
        counted?.(match);
        const bucket = bucketOf(pick(match));
        if (seen.has(bucket.id)) continue;
        if (seen.size >= cap) {
          complete = false;
          continue;
        }
        seen.set(bucket.id, bucket);
      }
      const detail = window(options, ROW_CAP);
      const values = [...seen.values()];
      const rows = values.slice(detail.offset, detail.offset + detail.limit).map((entry) => [entry.value]);
      return {
        ok: true,
        kind: "rows",
        cols: [tailLabel(arg)],
        rows,
        total: seen.size,
        offset: detail.offset,
        complete,
        truncated: windowIsTruncated(seen.size, detail.offset, rows.length, complete)
      };
    }
    case "group": {
      const cap = Math.max(1, options?.cardinalityCap ?? CARDINALITY_CAP);
      const groups = /* @__PURE__ */ new Map();
      const fields = pipe.args.length ? pipe.args : [[]];
      let complete = true;
      for (const match of matches) {
        counted?.(match);
        const buckets = fields.map((field) => bucketOf(field.length ? resolveTail(match.value, field) : match.value));
        const id = JSON.stringify(buckets.map((bucket) => bucket.id));
        const label = buckets.length === 1 ? buckets[0].label : stringify(buckets.map((bucket) => bucket.value)) ?? buckets.map((bucket) => bucket.label).join(" | ");
        const existing = groups.get(id);
        if (existing) {
          existing.count++;
          continue;
        }
        if (groups.size >= cap) {
          complete = false;
          continue;
        }
        groups.set(id, { label, count: 1 });
      }
      const sorted = [...groups.values()].map(({ label, count }) => ({ key: label, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
      const detail = window(options, GROUP_CAP);
      const shown = sorted.slice(detail.offset, detail.offset + detail.limit);
      return {
        ok: true,
        kind: "groups",
        label: fields.map(tailLabel).join(", "),
        total: sorted.length,
        offset: detail.offset,
        complete,
        groups: shown,
        truncated: windowIsTruncated(sorted.length, detail.offset, shown.length, complete)
      };
    }
    case "top":
    case "bottom": {
      const fields = pipe.args.length ? pipe.args : [[]];
      const detail = window(options, RANK_DEFAULT);
      if (detail.limit > 0 && detail.offset + detail.limit > RANK_CAP) {
        return { ok: false, error: `top/bottom retain at most ${RANK_CAP} ranked rows; narrow the query or export first`, pos: 0 };
      }
      const capacity = detail.limit === 0 ? 0 : detail.offset + detail.limit;
      const retained = [];
      let kind = null;
      let total = 0;
      let skipped = 0;
      let sequence = 0;
      for (const match of matches) {
        const key = fields[0].length ? resolveTail(match.value, fields[0]) : match.value;
        const candidateKind = rankKind(key);
        if (candidateKind === null || kind !== null && candidateKind !== kind) {
          skipped++;
          continue;
        }
        kind ??= candidateKind;
        const candidate = {
          key,
          values: fields.map((field) => field.length ? resolveTail(match.value, field) : match.value),
          sequence: sequence++
        };
        total++;
        counted?.(match);
        retainRanked(
          retained,
          candidate,
          capacity,
          (a, b) => compareRanked(a, b, kind, pipe.fn === "top")
        );
      }
      if (kind) retained.sort((a, b) => compareRanked(a, b, kind, pipe.fn === "top"));
      const rows = retained.slice(detail.offset, detail.offset + detail.limit).map((entry) => entry.values);
      return {
        ok: true,
        kind: "rows",
        cols: fields.map(tailLabel),
        rows,
        total,
        offset: detail.offset,
        complete: true,
        truncated: windowIsTruncated(total, detail.offset, rows.length, true),
        note: skipped ? `${skipped} unrankable or type-mismatched value${skipped === 1 ? "" : "s"} skipped` : void 0
      };
    }
    case "pluck": {
      if (!pipe.args.length) return { ok: false, error: "pluck needs at least one @path argument", pos: 0 };
      const cols = pipe.args.map(tailLabel);
      const detail = window(options, ROW_CAP);
      const rows = [];
      let total = 0;
      for (const match of matches) {
        if (total >= detail.offset && rows.length < detail.limit) {
          rows.push(pipe.args.map((field) => resolveTail(match.value, field)));
        }
        total++;
        counted?.(match);
      }
      return {
        ok: true,
        kind: "rows",
        cols,
        rows,
        total,
        offset: detail.offset,
        complete: true,
        truncated: windowIsTruncated(total, detail.offset, rows.length, true)
      };
    }
    default:
      return unknownPipe(pipe.fn);
  }
}
function unknownPipe(fn) {
  return { ok: false, error: `unknown pipe function '${fn}' (count, sum, avg, min, max, distinct, group, top, bottom, pluck)`, pos: 0 };
}
function parseQuery(src) {
  try {
    return { ok: true, query: new Parser(lex(src)).parseQuery() };
  } catch (error) {
    if (error instanceof QErr) return { ok: false, error: error.message, pos: error.pos };
    return { ok: false, error: String(error), pos: 0 };
  }
}
function runQuery(root, src, options) {
  const parsed = parseQuery(src);
  if (!parsed.ok) return parsed;
  const q = parsed.query;
  if (q.pipe) return applyPipe(walk(root, q.segs), q.pipe, options);
  const detail = window(options, MATCH_CAP);
  const matches = [];
  let total = 0;
  for (const match of walk(root, q.segs)) {
    if (total >= detail.offset && matches.length < detail.limit) matches.push(match);
    total++;
  }
  return {
    ok: true,
    kind: "matches",
    total,
    offset: detail.offset,
    complete: true,
    truncated: windowIsTruncated(total, detail.offset, matches.length, true),
    matches
  };
}
function scanQuery(root, src) {
  const parsed = parseQuery(src);
  if (!parsed.ok) return parsed;
  const query = parsed.query;
  if (query.pipe) return { ok: false, error: "this operation takes a path/predicate query, not an aggregate pipe", pos: 0 };
  return { ok: true, matches: walk(root, query.segs) };
}
function planQueryExport(root, src) {
  const parsed = parseQuery(src);
  if (!parsed.ok) return parsed;
  const query = parsed.query;
  if (!query.pipe) {
    return {
      ok: true,
      kind: "values",
      values: (function* () {
        for (const match of walk(root, query.segs)) yield match.value;
      })()
    };
  }
  if (query.pipe.fn === "pluck") {
    if (!query.pipe.args.length) return { ok: false, error: "pluck needs at least one @path argument", pos: 0 };
    const fields = query.pipe.args;
    return {
      ok: true,
      kind: "table",
      columns: fields.map(tailLabel),
      rows: (function* () {
        for (const match of walk(root, query.segs)) yield fields.map((field) => resolveTail(match.value, field));
      })()
    };
  }
  if (query.pipe.fn === "group" || query.pipe.fn === "distinct") {
    const result = applyPipe(walk(root, query.segs), query.pipe, {
      offset: 0,
      limit: CARDINALITY_CAP,
      cardinalityCap: CARDINALITY_CAP
    });
    if (!result.ok) return result;
    if (!result.complete) {
      return {
        ok: false,
        error: `export has more than ${CARDINALITY_CAP} distinct values; narrow the query first`,
        pos: 0
      };
    }
    if (result.kind === "groups") {
      return {
        ok: true,
        kind: "table",
        columns: [result.label, "count"],
        rows: result.groups.map((group) => [group.key, group.count])
      };
    }
    if (result.kind === "rows") {
      return { ok: true, kind: "table", columns: result.cols, rows: result.rows };
    }
  }
  return {
    ok: false,
    error: `a ${query.pipe.fn} result is a scalar, not an exportable collection`,
    pos: 0
  };
}
var MAX_CHECK_EVIDENCE = 100;
var CHECK_UNIT_OF_PIPE = {
  count: "match",
  pluck: "match",
  top: "match",
  bottom: "match",
  group: "group",
  distinct: "distinct",
  sum: null,
  avg: null,
  min: null,
  max: null
};
function cappedCount(total, complete) {
  return complete ? total : total + 1;
}
function checkUnitOf(fn) {
  return Object.hasOwn(CHECK_UNIT_OF_PIPE, fn) ? CHECK_UNIT_OF_PIPE[fn] : void 0;
}
function measureQuery(root, src, options = {}) {
  const parsed = parseQuery(src);
  if (!parsed.ok) return parsed;
  const { segs, pipe } = parsed.query;
  const keep = Math.min(MAX_CHECK_EVIDENCE, Math.max(0, Math.floor(Number(options.evidence) || 0)));
  const evidence = [];
  const keepEvidence = (match) => {
    if (evidence.length < keep) evidence.push(match);
  };
  if (!pipe) {
    let observed2 = 0;
    for (const match of walk(root, segs)) {
      observed2++;
      keepEvidence(match);
    }
    return { ok: true, observed: observed2, exact: true, unit: "match", evidence };
  }
  const unit = checkUnitOf(pipe.fn);
  if (unit === void 0) return unknownPipe(pipe.fn);
  if (unit === null) {
    return {
      ok: false,
      error: `\`| ${pipe.fn}\` gives one value, not a count \u2014 a check counts matches; end the query with \`| count\`, or drop the pipe`,
      pos: 0
    };
  }
  const cap = Math.max(1, Number.isFinite(options.cardinalityCap) ? Math.floor(options.cardinalityCap) : CARDINALITY_CAP);
  const result = applyPipe(walk(root, segs), pipe, { offset: 0, limit: 0, cardinalityCap: cap, onCounted: keepEvidence });
  if (!result.ok) return result;
  const exact = result.complete;
  const observed = result.kind === "value" ? Number(result.value) : cappedCount(result.total, exact);
  const note = !exact ? `stopped counting at ${cap.toLocaleString("en-IN")} ${unit === "group" ? "groups" : "distinct values"} (the cardinality cap) \u2014 narrow the query` : result.kind === "rows" ? result.note : void 0;
  return { ok: true, observed, exact, unit, evidence, ...note ? { note } : {} };
}
function checkCountOf(src, result) {
  if (!result.ok) return null;
  const parsed = parseQuery(src);
  if (!parsed.ok) return null;
  const { pipe } = parsed.query;
  const unit = pipe ? checkUnitOf(pipe.fn) : "match";
  if (!unit) return null;
  if (result.kind === "value") {
    return typeof result.value === "number" ? { observed: result.value, exact: result.complete, unit } : null;
  }
  return { observed: cappedCount(result.total, result.complete), exact: result.complete, unit };
}

// src/playbook-run.ts
var DEFAULT_EVIDENCE = 3;
var VERDICT_MARK = {
  pass: "\u2713",
  fail: "\u2715",
  inconclusive: "?",
  error: "\u2717"
};
function errorOutcome(check, error, ms) {
  return {
    ...check.id !== void 0 ? { id: check.id } : {},
    name: check.name,
    query: check.query,
    expectation: check.expectation,
    verdict: "error",
    observed: null,
    exact: false,
    unit: "match",
    evidence: [],
    summary: `Could not run \u2014 ${error}`,
    error,
    ms
  };
}
function replyError(reply) {
  const error = typeof reply.error === "string" && reply.error ? reply.error : "the engine gave no reason";
  return reply.pos > 0 ? `${error} (at ${reply.pos})` : error;
}
function judgeCheck(check, reply, ms) {
  if (!reply.ok) return errorOutcome(check, replyError(reply), ms);
  let evaluation;
  try {
    evaluation = evaluateCheck(check.expectation, reply.observed, { exact: reply.exact, unit: reply.unit });
  } catch (error) {
    return errorOutcome(check, error instanceof Error ? error.message : String(error), ms);
  }
  return {
    ...check.id !== void 0 ? { id: check.id } : {},
    name: check.name,
    query: check.query,
    expectation: check.expectation,
    verdict: evaluation.verdict,
    observed: evaluation.observed,
    exact: evaluation.exact,
    unit: evaluation.unit,
    evidence: reply.evidence,
    summary: evaluation.summary,
    ...reply.note ? { note: reply.note } : {},
    ms
  };
}
function summarizeRun(outcomes, ms) {
  let passed = 0;
  let failed = 0;
  let inconclusive = 0;
  let errored = 0;
  for (const outcome of outcomes) {
    if (outcome.verdict === "pass") passed++;
    else if (outcome.verdict === "fail") failed++;
    else if (outcome.verdict === "inconclusive") inconclusive++;
    else errored++;
  }
  const total = outcomes.length;
  const verdict = failed ? "fail" : inconclusive || errored || total === 0 ? "inconclusive" : "pass";
  return { total, passed, failed, inconclusive, errored, ms, verdict };
}
async function runCheckSet(checks, measure, options = {}) {
  const now = options.now ?? (() => performance.now());
  const keepGoing = options.keepGoing ?? (() => true);
  const started = now();
  const outcomes = [];
  const report = (aborted) => {
    const summary = summarizeRun(outcomes, Math.round(now() - started));
    if (aborted && summary.verdict === "pass") summary.verdict = "inconclusive";
    return { outcomes, summary, aborted };
  };
  for (const [index, check] of checks.entries()) {
    if (!keepGoing()) return report(true);
    const before = now();
    let reply = null;
    let failure = null;
    try {
      reply = await measure(check.query);
    } catch (error) {
      failure = `the engine did not answer: ${error instanceof Error ? error.message : String(error)}`;
    }
    const ms = Math.max(0, Math.round(now() - before));
    if (!keepGoing()) return report(true);
    const outcome = reply ? judgeCheck(check, reply, ms) : errorOutcome(check, failure ?? "the engine did not answer", ms);
    outcomes.push(outcome);
    options.onOutcome?.(outcome, index, checks.length);
  }
  return report(false);
}
function outcomeLine(outcome) {
  return `${VERDICT_MARK[outcome.verdict]} ${outcome.name} \u2014 ${outcome.summary}${outcome.note ? ` \xB7 ${outcome.note}` : ""}`;
}

export {
  V3_EXPECTATION_TYPES,
  validExpectation,
  expectationText,
  QUERY_GRAMMAR,
  QUERY_PIPES,
  QUERY_EXAMPLES,
  isExactNumeric,
  exactNumericText,
  canonicalExactNumeric,
  ExactNumericStats,
  runQuery,
  scanQuery,
  planQueryExport,
  measureQuery,
  checkCountOf,
  DEFAULT_EVIDENCE,
  runCheckSet,
  outcomeLine
};
