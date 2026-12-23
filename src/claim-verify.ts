// Apex claim verifier — pure, deterministic, dependency-free.
// This is the same apex-verify/1.1.0 engine the keyed Apex API and the
// hosted Apex Infrastructure MCP door run, vendored so verify_math_claim
// computes locally in this package with no key and no network.
// Shared by the api-v1 edge function (Deno) and the Vitest suite (Node), so it must not touch
// Deno, the network or the clock. All arithmetic is exact decimal on BigInt: no binary floats.
// Statuses: RECONCILED (within tolerance) · VARIANCE (outside tolerance) · INDETERMINATE (the
// supplied evidence cannot produce a number) · UNSUPPORTED (outside what this engine computes).
// Arithmetic agreement is not truth: a RECONCILED result says the numbers add up, nothing more.

export const ENGINE_VERSION = "apex-verify/1.1.0";
export const OPERATIONS = ["compare", "sum", "difference", "product", "ratio", "percent", "percent_change"] as const;
export type Operation = (typeof OPERATIONS)[number];
export type Status = "RECONCILED" | "VARIANCE" | "INDETERMINATE" | "UNSUPPORTED";
export type RoundingMode = "half_even" | "half_up";

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const DIV_PRECISION = 20;
const MAX_INPUTS = 100;

interface Dec { c: bigint; s: number } // value = c / 10^s

const pow10 = (n: number) => TEN ** BigInt(n);
const babs = (x: bigint) => (x < ZERO ? -x : x);

function normalize(d: Dec): Dec {
  let { c, s } = d;
  while (s > 0 && c % TEN === ZERO) { c /= TEN; s--; }
  return { c, s };
}

const NUM_RE = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/;

export function parseDecimal(v: unknown): Dec | null {
  let str: string;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    str = String(v);
  } else if (typeof v === "string") {
    str = v.trim();
  } else return null;
  if (str.length === 0 || str.length > 80) return null;
  const m = NUM_RE.exec(str);
  if (!m) return null;
  const [, sign, int, frac = "", exp = "0"] = m;
  let c = BigInt(int + frac);
  let s = frac.length - parseInt(exp, 10);
  if (s < 0) { c = c * pow10(-s); s = 0; }
  if (s > 60) return null;
  if (sign === "-") c = -c;
  return normalize({ c, s });
}

export function decToString(d: Dec): string {
  const n = normalize(d);
  const neg = n.c < ZERO;
  let digits = babs(n.c).toString();
  if (n.s > 0) {
    digits = digits.padStart(n.s + 1, "0");
    digits = `${digits.slice(0, -n.s)}.${digits.slice(-n.s)}`;
  }
  return neg ? `-${digits}` : digits;
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s);
  return [a.c * pow10(s - a.s), b.c * pow10(s - b.s), s];
}
const add = (a: Dec, b: Dec): Dec => { const [x, y, s] = align(a, b); return normalize({ c: x + y, s }); };
const sub = (a: Dec, b: Dec): Dec => { const [x, y, s] = align(a, b); return normalize({ c: x - y, s }); };
const mul = (a: Dec, b: Dec): Dec => normalize({ c: a.c * b.c, s: a.s + b.s });
const abs = (a: Dec): Dec => ({ c: babs(a.c), s: a.s });
const cmp = (a: Dec, b: Dec) => { const [x, y] = align(a, b); return x === y ? 0 : x < y ? -1 : 1; };
const isZero = (a: Dec) => a.c === ZERO;

function roundDiv(n: bigint, d: bigint, mode: RoundingMode): bigint {
  const q = n / d; // truncates toward zero
  const r = n % d;
  if (r === ZERO) return q;
  const twiceR = babs(r) * TWO;
  const ad = babs(d);
  const awayFromZero = (n < ZERO) !== (d < ZERO) ? q - ONE : q + ONE;
  if (twiceR > ad) return awayFromZero;
  if (twiceR < ad) return q;
  if (mode === "half_up") return awayFromZero;
  return babs(q) % TWO === ONE ? awayFromZero : q; // half_even
}

function div(a: Dec, b: Dec, precision = DIV_PRECISION): Dec | null {
  if (isZero(b)) return null;
  const num = a.c * pow10(precision + b.s);
  const den = b.c * pow10(a.s);
  return normalize({ c: roundDiv(num, den, "half_even"), s: precision });
}

export function roundTo(d: Dec, decimals: number, mode: RoundingMode): Dec {
  if (d.s <= decimals) return d;
  return normalize({ c: roundDiv(d.c, pow10(d.s - decimals), mode), s: decimals });
}

export interface VerifyResult {
  status: Status;
  operation: string;
  inputs: (string | null)[];
  claimed: string | null;
  computed: string | null;
  difference: string | null; // claimed − computed
  relative_difference: string | null; // difference ÷ |computed|
  tolerance: { absolute: string; relative: string | null };
  rounding: { decimals: number; mode: RoundingMode } | null;
  unit: string | null;
  label: string | null;
  reason: string;
  engine: string;
}

export type VerifyOutcome = { ok: true; result: VerifyResult } | { ok: false; error: string };

const bad = (error: string): VerifyOutcome => ({ ok: false, error });

export function verifyClaim(body: unknown): VerifyOutcome {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Body must be a JSON object");
  const b = body as Record<string, unknown>;

  const operation = typeof b.operation === "string" ? b.operation.trim().toLowerCase() : "";
  if (!operation) return bad("operation is required");
  if (!Array.isArray(b.inputs) || b.inputs.length < 1 || b.inputs.length > MAX_INPUTS) {
    return bad(`inputs must be an array of 1-${MAX_INPUTS} decimal numbers (strings recommended)`);
  }
  if (!("claimed" in b)) return bad("claimed is required");

  const label = typeof b.label === "string" ? b.label.slice(0, 160) : null;
  let unit = typeof b.unit === "string" && b.unit.trim() ? b.unit.trim().slice(0, 16) : null;

  // Tolerance
  const tol = (b.tolerance ?? {}) as Record<string, unknown>;
  if (typeof tol !== "object" || Array.isArray(tol)) return bad("tolerance must be an object");
  const absTol = tol.absolute === undefined ? { c: ZERO, s: 0 } : parseDecimal(tol.absolute);
  if (!absTol || absTol.c < ZERO) return bad("tolerance.absolute must be a non-negative decimal");
  let relTol: Dec | null = null;
  if (tol.relative !== undefined) {
    relTol = parseDecimal(tol.relative);
    if (!relTol || relTol.c < ZERO || cmp(relTol, { c: ONE, s: 0 }) > 0) {
      return bad("tolerance.relative must be a decimal between 0 and 1 (0.005 = 0.5%)");
    }
  }

  // Rounding
  let rounding: VerifyResult["rounding"] = null;
  if (b.rounding !== undefined) {
    const r = b.rounding as Record<string, unknown>;
    const decimals = r?.decimals;
    const mode = r?.mode ?? "half_even";
    if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 20) {
      return bad("rounding.decimals must be an integer 0-20");
    }
    if (mode !== "half_even" && mode !== "half_up") return bad("rounding.mode must be half_even or half_up");
    rounding = { decimals, mode };
  }

  const rawInputs = b.inputs as unknown[];
  const parsed = rawInputs.map(parseDecimal);
  const claimed = parseDecimal(b.claimed);
  const base: VerifyResult = {
    status: "INDETERMINATE",
    operation,
    inputs: parsed.map((p) => (p ? decToString(p) : null)),
    claimed: claimed ? decToString(claimed) : null,
    computed: null,
    difference: null,
    relative_difference: null,
    tolerance: { absolute: decToString(absTol), relative: relTol ? decToString(relTol) : null },
    rounding,
    unit,
    label,
    reason: "",
    engine: ENGINE_VERSION,
  };
  const done = (status: Status, reason: string, extra: Partial<VerifyResult> = {}): VerifyOutcome =>
    ({ ok: true, result: { ...base, ...extra, status, reason } });

  if (!(OPERATIONS as readonly string[]).includes(operation)) {
    return done("UNSUPPORTED", `Operation "${operation}" is not supported. Supported: ${OPERATIONS.join(", ")}.`);
  }
  const op = operation as Operation;

  const arity: Record<Operation, [number, number]> = {
    compare: [1, 1], sum: [1, MAX_INPUTS], difference: [2, MAX_INPUTS], product: [1, MAX_INPUTS], ratio: [2, 2], percent: [2, 2], percent_change: [2, 2],
  };
  const [min, max] = arity[op];
  if (rawInputs.length < min || rawInputs.length > max) {
    return bad(min === max ? `${op} takes exactly ${min} input(s)` : `${op} takes ${min}-${max} inputs`);
  }

  // Units: no conversion is ever performed. Additive operations require one unit.
  if (b.units !== undefined) {
    if (!Array.isArray(b.units) || b.units.length !== rawInputs.length || !b.units.every((u) => typeof u === "string")) {
      return bad("units must be an array of strings, one per input");
    }
    const distinct = Array.from(new Set((b.units as string[]).map((u) => u.trim().toUpperCase())));
    if (["compare", "sum", "difference"].includes(op) && distinct.length > 1) {
      return done("UNSUPPORTED", `Inputs are in different units (${distinct.join(", ")}). Apex performs no currency or unit conversion.`);
    }
    if (!unit && distinct.length === 1) unit = distinct[0];
    base.unit = unit;
  }

  const badIdx = parsed.findIndex((p) => p === null);
  if (badIdx >= 0) return done("INDETERMINATE", `inputs[${badIdx}] is not a finite decimal number, so nothing can be computed.`);
  if (!claimed) return done("INDETERMINATE", "claimed is not a finite decimal number, so there is nothing to compare.");
  const xs = parsed as Dec[];

  let computed: Dec | null;
  switch (op) {
    case "compare": computed = xs[0]; break;
    case "sum": computed = xs.reduce(add); break;
    case "difference": computed = xs.slice(1).reduce(sub, xs[0]); break;
    case "product": computed = xs.reduce(mul); break;
    case "ratio": computed = div(xs[0], xs[1]); break;
    case "percent": {
      const q = div(xs[0], xs[1]);
      computed = q ? mul(q, { c: BigInt(100), s: 0 }) : null;
      break;
    }
    case "percent_change": {
      const q = div(sub(xs[1], xs[0]), xs[0]);
      computed = q ? mul(q, { c: BigInt(100), s: 0 }) : null;
      break;
    }
  }
  if (!computed) return done("INDETERMINATE", "Division by zero: the supplied inputs do not define a result.");
  if (rounding) computed = roundTo(computed, rounding.decimals, rounding.mode);

  const diff = sub(claimed, computed);
  const rel = isZero(computed) ? null : div(diff, abs(computed), 12);
  const absDiff = abs(diff);
  const withinAbs = cmp(absDiff, absTol) <= 0;
  const withinRel = relTol !== null && cmp(absDiff, mul(relTol, abs(computed))) <= 0;
  const extra = { computed: decToString(computed), difference: decToString(diff), relative_difference: rel ? decToString(rel) : null };

  if (withinAbs || withinRel) {
    return done("RECONCILED", isZero(diff)
      ? "The claimed figure equals the recomputed figure exactly."
      : "The claimed figure differs from the recomputed figure by no more than the stated tolerance.", extra);
  }
  return done("VARIANCE", "The claimed figure differs from the recomputed figure by more than the stated tolerance. This is a difference between two numbers, not an allegation.", extra);
}

// RFC 8785-style canonical JSON for hashing: object keys sorted, no whitespace.
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}
