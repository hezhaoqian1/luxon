#!/usr/bin/env node
/**
 * Independent Mathematical & Temporal Reference Oracle for Luxon Duration.
 *
 * Differentially verifies Luxon's Duration API and Duration-driven DateTime
 * calendar arithmetic against:
 *   1. An independent exact greedy-conversion reference engine over transitive
 *      unit matrices (longterm accurateMatrix & exact custom workday matrix).
 *   2. Native Node Temporal (`Temporal.ZonedDateTime` / `Temporal.Duration`)
 *      calendar arithmetic and ISO 8601 duration parsing/serialization checks.
 *
 * Suites audited:
 *   - normalize_and_matrix: normalize(), reconfigure(), casual/longterm/custom
 *     matrices, sign consistency, integer higher-order units, idempotence,
 *     ms conservation, -0 residue, huge/tiny values.
 *   - shiftTo_and_rescale: shiftTo(), shiftToAll(), rescale(), as(), toMillis()/valueOf(),
 *     multi-unit combined overflow rollover, float near-integer carry, duplicate/unordered units.
 *   - calendar_plus_minus: DateTime#plus/minus(Duration) vs Temporal.ZonedDateTime.add/subtract
 *     across month-ends, leap days, negative cross-year months, mixed signs, DST zones,
 *     fractional longterm/custom-matrix forwarding, and Invalid Duration propagation.
 *   - iso_roundtrip_and_temporal: toISO()/fromISO()/toISOTime()/fromISOTime() roundtrips,
 *     >=1e20/1e21/1e306 extremes, tiny decimals, 21+ digit fractions, malformed empty/trailing-T/
 *     PT1.-5S/309-digit overflow rejection, Temporal.Duration.from interop.
 *   - arithmetic_and_api: plus(), minus(), negate(), mapUnits(), equals(), set(),
 *     fromObject(), fromDurationLike(), algebraic identities, Invalid/null/Infinity/NaN guards.
 *
 * Usage:
 *   node lab/duration-oracle.mjs [options]
 *
 * Options:
 *   --target=src|build        Import ../src/luxon.js or ../build/es6/luxon.mjs (default: src)
 *   --seed=<int>              Deterministic PRNG seed (default: 20261128)
 *   --trials=<int>            Randomized fuzz trial count per suite, >= 10 (default: 300)
 *   --strict                  Ignore TRACKED_DURATION_BUGS exemptions; fail (exit 1) if any tracked bug triggers
 *   --fail-on-bug=ID1,ID2     Fail (exit 1) if any specified tracked bug ID or batch (e.g. Duration-Batch-A) triggers
 *   --show-known              Display documented-intentional semantics in text output
 *   --json                    Output full JSON report to stdout
 *   --out=<path>              Write full JSON report to file
 *   --help, -h                Show usage and exit 0
 *
 * Exit codes:
 *   0  - Gate passed (0 unexpected findings; under --strict also requires 0 tracked bugs)
 *   1  - Gate failed (unexpected findings, or tracked bugs under --strict / --fail-on-bug)
 *   2  - CLI argument error
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveRepoRoot() {
  for (const candidate of [path.resolve(__dirname, ".."), process.cwd()]) {
    const pkgPath = path.join(candidate, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        if (pkg.name === "luxon") return candidate;
      } catch {
        // continue
      }
    }
  }
  throw new Error("Could not locate Luxon repository root (package.json with name 'luxon').");
}

const REPO_ROOT = resolveRepoRoot();

// ============================================================================
// Policy Registries: Documented Semantics vs Tracked Open Bugs
// ============================================================================

/**
 * Documented / upstream-tested intentional Duration semantics.
 * Always permitted by the CI gate (even under `--strict`).
 */
export const DOCUMENTED_DURATION_SEMANTICS = Object.freeze({
  toISO_per_unit_minus_vs_temporal_leading_minus: {
    status: "documented-intentional",
    method: "Duration#toISO",
    docRef:
      "src/duration.js:521-541; test/duration/format.test.js:45-53 (esp. L46); test/duration/parse.test.js:23-38",
    reason:
      "Luxon's Duration#toISO() intentionally emits per-unit signs ('P-3YT-45S') rather than ISO 8601 / Temporal leading-minus syntax ('-P3YT45S').",
  },
  fromISO_per_unit_sign_and_fractional_calendar_extensions: {
    status: "documented-intentional",
    method: "Duration.fromISO",
    docRef: "src/duration.js:308-315; test/duration/parse.test.js:23-84",
    reason:
      "Luxon's Duration.fromISO() intentionally accepts per-unit signs ('P-5Y-3M'), double-negatives ('-P-5Y-3M'), mixed signs ('PT-54M32S'), and fractional calendar units ('P1.5Y'), which Temporal.Duration.from rejects.",
  },
  casual_matrix_nontransitive_months_weeks_days: {
    status: "documented-intentional",
    method: "Duration#normalize",
    docRef: "src/duration.js:39-69 (casualMatrix); test/duration/units.test.js:83-89",
    reason:
      "Luxon's casualMatrix uses approximate human ratios (1m=4w=30d, 1y=52w=365d, 1q=3m=91d) that are non-transitive; mixing years/quarters/months + weeks + days under casual mode does not conserve total ms.",
  },
  equals_ignores_conversionAccuracy_and_matrix: {
    status: "documented-intentional",
    method: "Duration#equals",
    docRef: "src/duration.js:1045-1072; test/duration/equality.test.js:4-81",
    reason:
      "Duration#equals compares unit values and locale (this.loc.equals(other.loc)), not conversionAccuracy or matrix.",
  },
  calendar_plus_fold_disambiguation: {
    status: "documented-intentional",
    method: "DateTime#plus/minus",
    docRef:
      "docs/zones.md#ambiguous-times (L245-L259); docs/math.md#math-with-multiple-units (L76-L98)",
    reason:
      "When calendar math (or the calendar step of mixed calendar+time math) lands inside a DST fall-back fold, Luxon preserves the prior offset guess instead of Temporal's 'compatible' earlier occurrence.",
  },
});

/**
 * Confirmed Duration bugs scheduled across 3 clearing batches:
 *   - Duration-Batch-A: matrix sync, normalize, shiftTo, rescale, -0
 *   - Duration-Batch-B: ISO 8601 parsing & serialization extremes
 *   - Duration-Batch-C: Invalid propagation, DateTime#plus/minus forwarding, equals guard
 *
 * Every tracked bug ID is gated by a strict root-cause predicate in the suite
 * below (ZERO catch-all exemptions). Once each batch lands, REMOVE its entries
 * from TRACKED_DURATION_BUGS so both default mode and `--strict` enforce zero regression.
 */
export const TRACKED_DURATION_BUGS = Object.freeze({
  // --- Duration-Batch-A: matrix / normalize / shiftTo / rescale ---
  reconfigure_conversionAccuracy_keeps_stale_matrix: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#reconfigure",
    summary:
      "Duration#reconfigure({ conversionAccuracy }) passes old dur.matrix through clone(), keeping the stale matrix instead of switching to accurateMatrix/casualMatrix.",
  },
  normalize_mixed_signs_on_fractional_borrow: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#normalize",
    summary:
      "FUZZ-2: Pass 2 integer borrow formula borrows 0 when 0 < |unitValue| < 1, leaving mixed positive/negative signs (e.g. { seconds: 1, milliseconds: -0.5 }).",
  },
  normalize_mixed_signs_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#normalize",
    summary:
      "FUZZ-3: longterm normalize() leaves mixed positive/negative signs (e.g. { months: 2, weeks: -1, days: -28 }).",
  },
  normalize_fractional_higher_order_unit_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#normalize",
    summary:
      "FUZZ-3: Pass 4 up-conversion under non-integer longterm matrix leaves fractional remainders in non-smallest units.",
  },
  normalize_not_idempotent_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#normalize",
    summary:
      "FUZZ-3: longterm Duration#normalize() is not idempotent (d.normalize().normalize() !== d.normalize()).",
  },
  shiftTo_mixed_signs_longterm_or_frac_borrow: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#shiftTo",
    summary:
      "FUZZ-2/FUZZ-3: shiftTo() leaves mixed signs under longterm non-integer matrix or sub-unit fractional borrow.",
  },
  shiftTo_fractional_higher_unit_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#shiftTo",
    summary: "FUZZ-3: longterm shiftTo() leaves non-integer values in higher-order target units.",
  },
  shiftTo_multi_unit_rollover_or_float_carry_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#shiftTo",
    summary:
      "longterm shiftTo() fails to roll combined lower-unit overflow into higher units (e.g. 52w+1d+14.81h > 1y) or carry near-1000ms float drift.",
  },
  rescale_not_idempotent_longterm: {
    severity: "P0",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#rescale",
    summary:
      "FUZZ-3: longterm Duration#rescale() is not idempotent (d.rescale().rescale() !== d.rescale()).",
  },
  normalize_emits_negative_zero: {
    severity: "P2",
    plannedBatch: "Duration-Batch-A",
    method: "Duration#normalize",
    summary:
      "Duration#normalize/shiftTo emits -0 (Object.is(v, -0) === true) via Math.trunc(-0.5) or cancellation.",
  },

  // --- Duration-Batch-B: ISO 8601 parsing & serialization ---
  fromISO_accepts_empty_or_trailing_t: {
    severity: "P1",
    plannedBatch: "Duration-Batch-B",
    method: "Duration.fromISO",
    summary:
      "Duration.fromISO() accepts empty designators ('P', 'PT', '-P', '-PT') and trailing 'T' ('P1Y2MT', 'P1YT', 'P1DT').",
  },
  fromISO_throws_on_malformed_sign_pt1_neg5s: {
    severity: "P1",
    plannedBatch: "Duration-Batch-B",
    method: "Duration.fromISO",
    summary:
      "Duration.fromISO('PT1.-5S') throws InvalidArgumentError ('Invalid unit value NaN') instead of returning Invalid Duration.",
  },
  toISO_emits_scientific_notation_ge_1e21: {
    severity: "P1",
    plannedBatch: "Duration-Batch-B",
    method: "Duration#toISO",
    summary:
      "FUZZ-4: Duration#toISO() emits scientific notation (e.g. 'P1e+21Y') for magnitudes >= 1e21 because toFixed() keeps exponent form >= 1e21.",
  },
  toISO_seconds_roundTo_overflow_infinity: {
    severity: "P1",
    plannedBatch: "Duration-Batch-B",
    method: "Duration#toISO",
    summary:
      "Duration#toISO() calls roundTo(seconds + milliseconds / 1000, 3) which multiplies by 1000 and overflows >= 1e306 seconds into 'PTInfinityS'.",
  },
  fromISO_rejects_21plus_digit_toISO_output: {
    severity: "P1",
    plannedBatch: "Duration-Batch-B",
    method: "Duration#toISO/fromISO",
    summary:
      "FUZZ-4: regexParser.js caps ISO duration integer/fractional digits at {1,20}, rejecting toISO() output for >=1e20 integers and 21-digit fractions (e.g. quarters: -0.00001).",
  },
  toISO_tiny_negative_emits_negative_zero_string: {
    severity: "P2",
    plannedBatch: "Duration-Batch-B",
    method: "Duration#toISO",
    summary:
      "Duration#toISO() on tiny negative values (< 1e-20, e.g. -1e-22) truncates via toFixed(20) to '-0', emitting 'P-0D'.",
  },

  // --- Duration-Batch-C: Invalid propagation, DateTime forwarding, API guards ---
  reconfigure_resurrects_invalid_duration: {
    severity: "P0",
    plannedBatch: "Duration-Batch-C",
    method: "Duration#reconfigure",
    summary:
      "Duration.invalid('bad').reconfigure(...) omits if (!this.isValid) return this; and resurrects a VALID empty Duration ({}).",
  },
  duration_plus_invalid_rhs_throws: {
    severity: "P0",
    plannedBatch: "Duration-Batch-C",
    method: "Duration#plus",
    summary:
      "valid.plus(Duration.invalid(...)) throws TypeError on undefined dur.values instead of returning Invalid Duration.",
  },
  duration_minus_invalid_rhs_throws: {
    severity: "P0",
    plannedBatch: "Duration-Batch-C",
    method: "Duration#minus",
    summary:
      "valid.minus(Duration.invalid(...)) throws TypeError on undefined dur.values instead of returning Invalid Duration.",
  },
  datetime_plus_invalid_duration_throws: {
    severity: "P1",
    plannedBatch: "Duration-Batch-C",
    method: "DateTime#plus",
    summary:
      "DateTime#plus(Duration.invalid(...)) throws InvalidArgumentError ('Invalid unit value NaN') instead of returning Invalid DateTime.",
  },
  datetime_minus_invalid_duration_throws: {
    severity: "P1",
    plannedBatch: "Duration-Batch-C",
    method: "DateTime#minus",
    summary:
      "DateTime#minus(Duration.invalid(...)) throws InvalidArgumentError ('Invalid unit value NaN') instead of returning Invalid DateTime.",
  },
  datetime_plus_minus_drops_duration_conversionAccuracy: {
    severity: "P1",
    plannedBatch: "Duration-Batch-C",
    method: "DateTime#plus/minus",
    summary:
      "DateTime#plus/minus drops dur.conversionAccuracy ('longterm') inside adjustTime() when converting fractional calendar units to ms.",
  },
  datetime_plus_minus_drops_duration_custom_matrix: {
    severity: "P1",
    plannedBatch: "Duration-Batch-C",
    method: "DateTime#plus/minus",
    summary:
      "DateTime#plus/minus drops custom dur.matrix inside adjustTime() when converting fractional units to ms.",
  },
  equals_throws_on_null_or_undefined: {
    severity: "P2",
    plannedBatch: "Duration-Batch-C",
    method: "Duration#equals",
    summary:
      "Duration#equals(other) throws TypeError on null, undefined, or non-Duration objects with isValid=true (e.g. DateTime, { isValid: true }) instead of guarding via Duration.isDuration(other) and returning false.",
  },
});

export function lookupDurationPolicy(id) {
  if (DOCUMENTED_DURATION_SEMANTICS[id]) {
    return DOCUMENTED_DURATION_SEMANTICS[id];
  }
  if (TRACKED_DURATION_BUGS[id]) {
    return {
      status: "tracked-open-bug",
      ...TRACKED_DURATION_BUGS[id],
    };
  }
  return null;
}

// ============================================================================
// CLI Argument Parsing (strictly aligned with lab/interval-oracle.mjs)
// ============================================================================
const VALID_TARGETS = new Set(["src", "build"]);

function parseStrictInt(raw) {
  const trimmed = raw.trim();
  if (trimmed === "" || !/^-?\d+$/.test(trimmed)) return NaN;
  const val = Number(trimmed);
  return Number.isSafeInteger(val) ? val : NaN;
}

function parseArgs(argv) {
  const opts = {
    target: "src",
    seed: 20261128,
    trials: 300,
    strict: false,
    failOnBugs: new Set(),
    showKnown: false,
    json: false,
    out: null,
  };

  for (const arg of argv) {
    if (arg === "--strict") {
      opts.strict = true;
    } else if (arg === "--show-known") {
      opts.showKnown = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node lab/duration-oracle.mjs [--target=src|build] [--seed=20261128] [--trials=300] [--strict] [--fail-on-bug=ID1,ID2] [--show-known] [--json] [--out=report.json]"
      );
      process.exit(0);
    } else if (arg.startsWith("--target=")) {
      const val = arg.slice("--target=".length);
      if (!VALID_TARGETS.has(val)) {
        console.error(
          `Invalid --target value: "${val}". Expected one of: ${[...VALID_TARGETS].join(", ")}`
        );
        process.exit(2);
      }
      opts.target = val;
    } else if (arg.startsWith("--seed=")) {
      const raw = arg.slice("--seed=".length);
      const val = parseStrictInt(raw);
      if (!Number.isInteger(val)) {
        console.error(`Invalid --seed value: "${raw}". Expected an integer.`);
        process.exit(2);
      }
      opts.seed = val;
    } else if (arg.startsWith("--trials=")) {
      const raw = arg.slice("--trials=".length);
      const val = parseStrictInt(raw);
      if (!Number.isInteger(val) || val < 10) {
        console.error(`Invalid --trials value: "${raw}". Expected an integer >= 10.`);
        process.exit(2);
      }
      opts.trials = val;
    } else if (arg.startsWith("--fail-on-bug=")) {
      const items = arg
        .slice("--fail-on-bug=".length)
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (items.length === 0) {
        console.error(
          "Invalid --fail-on-bug value: expected at least one non-empty bug ID or batch label."
        );
        process.exit(2);
      }
      for (const item of items) {
        opts.failOnBugs.add(item);
      }
    } else if (arg.startsWith("--out=")) {
      const val = arg.slice("--out=".length).trim();
      if (!val) {
        console.error("Invalid --out value: path must be non-empty.");
        process.exit(2);
      }
      opts.out = val;
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }

  return opts;
}

// ============================================================================
// Constants & Exact Transitive Matrices
// ============================================================================
const ORDERED_UNITS = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];
const ALL_SHIFT_UNITS = [
  "years",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];
const LOW_ORDER_UNITS = ["weeks", "days", "hours", "minutes", "seconds", "milliseconds"];

const DAYS_IN_YEAR_ACCURATE = 146097.0 / 400; // 365.2425
const DAYS_IN_MONTH_ACCURATE = 146097.0 / 4800; // 30.436875

const LONGTERM_MS = {
  years: DAYS_IN_YEAR_ACCURATE * 86400_000,
  quarters: (DAYS_IN_YEAR_ACCURATE / 4) * 86400_000,
  months: DAYS_IN_MONTH_ACCURATE * 86400_000,
  weeks: 7 * 86400_000,
  days: 86400_000,
  hours: 3600_000,
  minutes: 60_000,
  seconds: 1000,
  milliseconds: 1,
};

function buildTransitiveMatrix(msPerUnit) {
  const m = {};
  for (let i = 0; i < ORDERED_UNITS.length - 1; i++) {
    const hi = ORDERED_UNITS[i];
    m[hi] = {};
    for (let j = i + 1; j < ORDERED_UNITS.length; j++) {
      const lo = ORDERED_UNITS[j];
      m[hi][lo] = msPerUnit[hi] / msPerUnit[lo];
    }
  }
  return m;
}

const EXACT_WORK_MS = {
  milliseconds: 1,
  seconds: 1000,
  minutes: 60_000,
  hours: 3600_000,
  days: 8 * 3600_000,
  weeks: 5 * 8 * 3600_000,
  months: 4 * 5 * 8 * 3600_000,
  quarters: 3 * 4 * 5 * 8 * 3600_000,
  years: 12 * 4 * 5 * 8 * 3600_000,
};
const EXACT_WORK_MATRIX = buildTransitiveMatrix(EXACT_WORK_MS);

// ============================================================================
// Deterministic Mulberry32 PRNG
// ============================================================================
function createRng(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    },
    sampleSubset(arr, minLen, maxLen) {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.slice(0, this.int(minLen, Math.min(maxLen, arr.length)));
    },
  };
}

// ============================================================================
// Independent Exact Reference Engine for Transitive Duration Shifting
// ============================================================================
const CALENDAR_UNITS_SET = new Set(["years", "quarters", "months"]);
const YEARS_QUARTERS_SET = new Set(["years", "quarters"]);
const NON_INT_LONGTERM_LOWER_SET = new Set(["weeks", "days", "hours", "minutes"]);
const ALL_LONGTERM_LOWER_SET = new Set([
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
]);

function hasNonIntegerLongtermPair(units) {
  let hasYearsOrQuarters = false;
  let hasMonths = false;
  let hasLower = false;
  let hasAnyLower = false;
  for (const u of units) {
    if (YEARS_QUARTERS_SET.has(u)) hasYearsOrQuarters = true;
    if (u === "months") hasMonths = true;
    if (NON_INT_LONGTERM_LOWER_SET.has(u)) hasLower = true;
    if (ALL_LONGTERM_LOWER_SET.has(u)) hasAnyLower = true;
  }
  return (hasYearsOrQuarters && hasAnyLower) || (hasMonths && hasLower);
}

function refTotalMs(vals, msPerUnit) {
  let sum = 0;
  for (const [k, v] of Object.entries(vals)) {
    if (v) sum += v * msPerUnit[k];
  }
  return sum;
}

function refShiftToTransitive(vals, targetUnits, msPerUnit) {
  const orderedTarget = ORDERED_UNITS.filter((u) => targetUnits.includes(u));
  if (orderedTarget.length === 0) return {};

  // Exact BigInt path when all msPerUnit are safe integers and all inputs are exact multiples of 1/1024
  // (covers all integers, 0.5, 0.25, 0.125, etc. with zero floating-point drift or snapping artifacts).
  const canUseBigInt =
    Object.values(msPerUnit).every((m) => Number.isSafeInteger(m)) &&
    Object.values(vals).every(
      (v) =>
        !v || (Number.isFinite(v) && Number.isInteger(v * 1024) && Number.isSafeInteger(v * 1024))
    );

  if (canUseBigInt) {
    const SCALE = 1024n;
    let totalScaled = 0n;
    for (const [k, v] of Object.entries(vals)) {
      if (v) {
        totalScaled += BigInt(Math.round(v * 1024)) * BigInt(msPerUnit[k]);
      }
    }
    const sign = totalScaled < 0n ? -1 : totalScaled > 0n ? 1 : 0;
    let remScaled = totalScaled < 0n ? -totalScaled : totalScaled;
    const out = {};

    for (let i = 0; i < orderedTarget.length; i++) {
      const u = orderedTarget[i];
      const unitScaled = BigInt(msPerUnit[u]) * SCALE;
      if (i < orderedTarget.length - 1) {
        const whole = remScaled / unitScaled;
        out[u] = whole === 0n ? 0 : sign * Number(whole);
        remScaled -= whole * unitScaled;
      } else {
        const whole = remScaled / unitScaled;
        const fracRem = remScaled - whole * unitScaled;
        const q = Number(whole) + Number(fracRem) / Number(unitScaled);
        out[u] = q === 0 ? 0 : sign * q;
      }
    }
    return out;
  }

  // General floating-point fallback with tight 1e-14 integer snapping
  const total = refTotalMs(vals, msPerUnit);
  const sign = Math.sign(total);
  let rem = Math.abs(total);
  const out = {};

  for (let i = 0; i < orderedTarget.length; i++) {
    const u = orderedTarget[i];
    const unitMs = msPerUnit[u];
    if (i < orderedTarget.length - 1) {
      let q = rem / unitMs;
      const nearest = Math.round(q);
      if (Math.abs(q - nearest) <= 1e-14 * Math.max(1, Math.abs(nearest))) {
        q = nearest;
      }
      const whole = Math.floor(q);
      out[u] = whole === 0 ? 0 : sign * whole;
      rem = Math.max(0, rem - whole * unitMs);
    } else {
      let q = rem / unitMs;
      const nearest = Math.round(q);
      if (Math.abs(q - nearest) <= 1e-14 * Math.max(1, Math.abs(nearest))) {
        q = nearest;
      }
      out[u] = q === 0 ? 0 : sign * q;
    }
  }
  return out;
}

function getSignSet(obj) {
  const signs = new Set();
  for (const v of Object.values(obj)) {
    if (v > 0) signs.add(1);
    else if (v < 0) signs.add(-1);
  }
  return signs;
}

function hasNegativeZero(obj) {
  return Object.entries(obj)
    .filter(([, v]) => Object.is(v, -0))
    .map(([k]) => k);
}

function hasSubUnitOppositeFrac(obj) {
  let domSign = 0;
  for (const u of ORDERED_UNITS) {
    const v = obj[u];
    if (v) {
      domSign = Math.sign(v);
      break;
    }
  }
  if (domSign === 0) return false;
  let hasOpposite = false;
  for (const v of Object.values(obj)) {
    if (v && Math.sign(v) === -domSign) {
      hasOpposite = true;
      if (!(Math.abs(v) > 0 && Math.abs(v) < 1)) return false;
    }
  }
  return hasOpposite;
}

function canonicalIsoUnits(obj) {
  const res = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!v) continue;
    if (k === "quarters") {
      res.months = (res.months || 0) + v * 3;
    } else if (k === "milliseconds") {
      res.seconds = (res.seconds || 0) + v / 1000;
    } else {
      res[k] = (res[k] || 0) + v;
    }
  }
  for (const k of Object.keys(res)) {
    if (res[k] === 0) delete res[k];
  }
  return res;
}

function objApproxEqual(a, b, tol = 1e-6, unitFloors = null) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return false;
    const k = ka[i];
    const va = a[k];
    const vb = b[k];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return false;
    const scale = Math.max(1, Math.abs(va), Math.abs(vb));
    const floor = unitFloors && unitFloors[k] ? unitFloors[k] : 0;
    if (Math.abs(va - vb) > Math.max(tol * scale, floor)) return false;
  }
  return true;
}

// ============================================================================
// Collector (routes every finding through DOCUMENTED vs TRACKED vs UNEXPECTED)
// ============================================================================
class OracleCollector {
  constructor() {
    this.checks = {};
    this.groups = new Map();
  }

  check(suite, n = 1) {
    this.checks[suite] = (this.checks[suite] || 0) + n;
  }

  totalChecks() {
    return Object.values(this.checks).reduce((a, b) => a + b, 0);
  }

  record(id, { severity = "P1", method, summary, example }) {
    if (!this.groups.has(id)) {
      const policy = lookupDurationPolicy(id);
      const status = policy ? policy.status : "unexpected";
      this.groups.set(id, {
        id,
        status, // "unexpected" | "tracked-open-bug" | "documented-intentional"
        severity:
          policy && policy.severity
            ? policy.severity
            : status === "documented-intentional"
            ? "INFO"
            : severity,
        plannedBatch: (policy && policy.plannedBatch) || null,
        method: (policy && policy.method) || method,
        docRef: (policy && policy.docRef) || null,
        summary: (policy && (policy.summary || policy.reason)) || summary,
        count: 0,
        examples: [],
      });
    }
    const g = this.groups.get(id);
    g.count += 1;
    if (g.examples.length < 3) {
      g.examples.push(example);
    }
  }

  buildReport(meta) {
    const all = Array.from(this.groups.values());
    const sevOrder = { P0: 0, P1: 1, P2: 2, INFO: 3 };
    const sorter = (a, b) =>
      (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9) ||
      (a.plannedBatch || "").localeCompare(b.plannedBatch || "") ||
      b.count - a.count;

    const unexpected = all.filter((g) => g.status === "unexpected").sort(sorter);
    const trackedBugs = all.filter((g) => g.status === "tracked-open-bug").sort(sorter);
    const documentedSemantics = all
      .filter((g) => g.status === "documented-intentional")
      .sort((a, b) => b.count - a.count);

    const trackedByBatch = {};
    for (const g of trackedBugs) {
      const key = g.plannedBatch || "Unscheduled";
      if (!trackedByBatch[key]) trackedByBatch[key] = [];
      trackedByBatch[key].push(g.id);
    }

    return {
      env: {
        node: process.version,
        icu: process.versions.icu,
        target: meta.target,
        seed: meta.seed,
        trials: meta.trials,
      },
      summary: {
        totalChecks: this.totalChecks(),
        checksBySuite: this.checks,
        elapsedMs: meta.elapsedMs,
        unexpectedGroupCount: unexpected.length,
        unexpectedTotalCount: unexpected.reduce((s, g) => s + g.count, 0),
        trackedBugGroupCount: trackedBugs.length,
        trackedBugTotalCount: trackedBugs.reduce((s, g) => s + g.count, 0),
        trackedByBatch,
        documentedGroupCount: documentedSemantics.length,
        documentedTotalCount: documentedSemantics.reduce((s, g) => s + g.count, 0),
      },
      unexpected,
      trackedBugs,
      documentedSemantics,
    };
  }
}

// ============================================================================
// Main Suite Runner (with full Settings snapshot/restore)
// ============================================================================
export async function runDurationOracle({ target = "src", seed = 20261128, trials = 300 } = {}) {
  const entryPath =
    target === "build"
      ? path.join(REPO_ROOT, "build", "es6", "luxon.mjs")
      : path.join(REPO_ROOT, "src", "luxon.js");
  const { DateTime, Duration, Settings } = await import(pathToFileURL(entryPath).href);

  const savedSettings = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
    twoDigitCutoffYear: Settings.twoDigitCutoffYear,
    throwOnInvalid: Settings.throwOnInvalid,
  };

  Settings.now = () => Date.UTC(2026, 0, 15, 12, 0, 0);
  Settings.defaultZone = "America/New_York";
  Settings.defaultLocale = "en-US";
  Settings.defaultNumberingSystem = null;
  Settings.defaultOutputCalendar = null;
  Settings.defaultWeekSettings = null;
  Settings.twoDigitCutoffYear = 60;
  Settings.throwOnInvalid = false;
  Settings.resetCaches();

  const collector = new OracleCollector();
  const rng = createRng(seed);
  const t0 = performance.now();

  try {
    runSuiteNormalizeAndMatrix({ Duration, collector, rng, trials });
    runSuiteShiftToAndRescale({ Duration, collector, rng, trials });
    runSuiteCalendarPlusMinus({ DateTime, Duration, collector, rng, trials, seed });
    runSuiteISOAndTemporal({ Duration, collector, rng, trials });
    runSuiteArithmeticAndAPI({ DateTime, Duration, collector, rng, trials });
  } finally {
    Settings.now = savedSettings.now;
    Settings.defaultZone = savedSettings.defaultZone;
    Settings.defaultLocale = savedSettings.defaultLocale;
    Settings.defaultNumberingSystem = savedSettings.defaultNumberingSystem;
    Settings.defaultOutputCalendar = savedSettings.defaultOutputCalendar;
    Settings.defaultWeekSettings = savedSettings.defaultWeekSettings;
    Settings.twoDigitCutoffYear = savedSettings.twoDigitCutoffYear;
    Settings.throwOnInvalid = savedSettings.throwOnInvalid;
    Settings.resetCaches();
  }

  return collector.buildReport({
    target,
    seed,
    trials,
    elapsedMs: Math.round(performance.now() - t0),
  });
}

// ============================================================================
// SUITE 1: Duration#normalize, Matrix Consistency, and reconfigure()
// ============================================================================
function runSuiteNormalizeAndMatrix({ Duration, collector, rng, trials }) {
  const S = "normalize_and_matrix";

  // 1A. Duration#reconfigure({ conversionAccuracy }) matrix sync & Invalid#reconfigure()
  {
    collector.check(S, 5);
    const casualToLong = Duration.fromObject({ years: 1 }).reconfigure({
      conversionAccuracy: "longterm",
    });
    const c2lDays = casualToLong.as("days");
    if (Math.abs(c2lDays - 365.2425) > 1e-9) {
      const isStaleCasual = casualToLong.conversionAccuracy === "longterm" && c2lDays === 365;
      collector.record(
        isStaleCasual
          ? "reconfigure_conversionAccuracy_keeps_stale_matrix"
          : "reconfigure_matrix_unexpected_value",
        {
          severity: "P0",
          method: "Duration#reconfigure",
          summary: "reconfigure({ conversionAccuracy: 'longterm' }) did not update matrix",
          example: {
            input:
              'Duration.fromObject({ years: 1 }).reconfigure({ conversionAccuracy: "longterm" }).as("days")',
            luxonAccuracy: casualToLong.conversionAccuracy,
            luxonDays: c2lDays,
            expectedDays: 365.2425,
          },
        }
      );
    }

    const longToCasual = Duration.fromObject(
      { years: 1 },
      { conversionAccuracy: "longterm" }
    ).reconfigure({ conversionAccuracy: "casual" });
    const l2cDays = longToCasual.as("days");
    if (Math.abs(l2cDays - 365) > 1e-9) {
      const isStaleLongterm =
        longToCasual.conversionAccuracy === "casual" && Math.abs(l2cDays - 365.2425) < 1e-9;
      collector.record(
        isStaleLongterm
          ? "reconfigure_conversionAccuracy_keeps_stale_matrix"
          : "reconfigure_matrix_unexpected_value",
        {
          severity: "P0",
          method: "Duration#reconfigure",
          summary: "reconfigure({ conversionAccuracy: 'casual' }) did not update matrix",
          example: {
            input:
              'Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" }).reconfigure({ conversionAccuracy: "casual" }).as("days")',
            luxonAccuracy: longToCasual.conversionAccuracy,
            luxonDays: l2cDays,
            expectedDays: 365,
          },
        }
      );
    }

    const customToLong = Duration.fromObject(
      { days: 1 },
      { matrix: EXACT_WORK_MATRIX }
    ).reconfigure({ conversionAccuracy: "longterm" });
    const custHours = customToLong.as("hours");
    if (Math.abs(custHours - 24) > 1e-9) {
      const isStaleCustom = customToLong.conversionAccuracy === "longterm" && custHours === 8;
      collector.record(
        isStaleCustom
          ? "reconfigure_conversionAccuracy_keeps_stale_matrix"
          : "reconfigure_matrix_unexpected_value",
        {
          severity: "P0",
          method: "Duration#reconfigure",
          summary: "reconfigure({ conversionAccuracy: 'longterm' }) kept stale custom matrix",
          example: {
            input:
              'customMatrix({ days: 1 }).reconfigure({ conversionAccuracy: "longterm" }).as("hours")',
            luxonHours: custHours,
            expectedHours: 24,
          },
        }
      );
    }

    // Locale-only reconfigure MUST preserve custom matrix
    const customLocaleOnly = Duration.fromObject(
      { days: 1 },
      { matrix: EXACT_WORK_MATRIX }
    ).reconfigure({ locale: "fr" });
    if (customLocaleOnly.as("hours") !== 8) {
      collector.record("reconfigure_locale_dropped_custom_matrix", {
        severity: "P0",
        method: "Duration#reconfigure",
        summary: "reconfigure({ locale }) unexpectedly dropped custom matrix",
        example: { luxonHours: customLocaleOnly.as("hours"), expectedHours: 8 },
      });
    }

    // Invalid#reconfigure() must NOT resurrect an Invalid Duration
    const invRecon = Duration.invalid("bad").reconfigure({ locale: "fr" });
    if (invRecon.isValid) {
      collector.record("reconfigure_resurrects_invalid_duration", {
        severity: "P0",
        method: "Duration#reconfigure",
        summary: "Invalid Duration#reconfigure() resurrected a valid Duration",
        example: {
          input: 'Duration.invalid("bad").reconfigure({ locale: "fr" })',
          luxonIsValid: invRecon.isValid,
          luxonObject: invRecon.toObject(),
          expectedIsValid: false,
        },
      });
    } else if (invRecon.invalidReason !== "bad") {
      collector.record("reconfigure_invalid_reason_lost", {
        severity: "P1",
        method: "Duration#reconfigure",
        summary: "Invalid Duration#reconfigure() lost original invalidReason",
        example: {
          luxonReason: invRecon.invalidReason,
          expectedReason: "bad",
        },
      });
    }
  }

  // 1B. Structured adversarial normalize cases
  const structuredNormalize = [
    // FUZZ-2: fractional borrow bug (0 < |unitValue| < 1)
    { name: "fuzz2_sec_ms_neg_half", obj: { seconds: 1, milliseconds: -0.5 }, opts: {} },
    { name: "fuzz2_hr_min_neg_half", obj: { hours: 1, minutes: -0.5 }, opts: {} },
    { name: "fuzz2_min_sec_pos_half", obj: { minutes: -1, seconds: 0.25 }, opts: {} },
    { name: "fuzz2_day_hr_neg_quarter", obj: { days: 2, hours: -0.25 }, opts: {} },
    { name: "fuzz2_multi_hop_frac_borrow", obj: { hours: 1, minutes: 0, seconds: -0.5 }, opts: {} },
    // FUZZ-3: longterm Pass 4 non-integer higher units & non-idempotence
    {
      name: "fuzz3_longterm_m2_w_neg1_d_neg28",
      obj: { months: 2, weeks: -1, days: -28 },
      opts: { conversionAccuracy: "longterm" },
    },
    {
      name: "fuzz3_longterm_y1_m_neg1_w_neg3_d_neg5",
      obj: { years: 1, months: -1, weeks: -3, days: -5 },
      opts: { conversionAccuracy: "longterm" },
    },
    {
      name: "fuzz3_longterm_q1_w_neg10_d_neg5",
      obj: { quarters: 1, weeks: -10, days: -5 },
      opts: { conversionAccuracy: "longterm" },
    },
    {
      name: "fuzz3_longterm_m1_w4_d3",
      obj: { months: 1, weeks: 4, days: 3 },
      opts: { conversionAccuracy: "longterm" },
    },
    // Multi-unit cascading edge case: { years: 2, months: -11, weeks: -51, days: -8 }
    {
      name: "cascade_y2_m_neg11_w_neg51_d_neg8_longterm",
      obj: { years: 2, months: -11, weeks: -51, days: -8 },
      opts: { conversionAccuracy: "longterm" },
    },
    {
      name: "cascade_y2_m_neg11_w_neg51_d_neg8_casual",
      obj: { years: 2, months: -11, weeks: -51, days: -8 },
      opts: { conversionAccuracy: "casual" },
    },
    // Casual non-transitivity documented probes
    {
      name: "casual_nontransitive_m1_w0_d_neg29",
      obj: { months: 1, weeks: 0, days: -29 },
      opts: { conversionAccuracy: "casual" },
    },
    {
      name: "casual_nontransitive_y1_w0_d_neg364_5",
      obj: { years: 1, weeks: 0, days: -364.5 },
      opts: { conversionAccuracy: "casual" },
    },
    // -0 hazards
    { name: "neg_zero_from_neg_frac", obj: { hours: -0.5, minutes: 0 }, opts: {} },
    { name: "neg_zero_cancel", obj: { hours: -1, minutes: 60 }, opts: {} },
    { name: "neg_zero_input", obj: { hours: -0, minutes: -0 }, opts: {} },
    // Zero, empty, huge, tiny
    { name: "empty_obj", obj: {}, opts: {} },
    { name: "all_zeros", obj: { years: 0, days: 0, milliseconds: 0 }, opts: {} },
    { name: "huge_ms_to_years", obj: { years: 0, milliseconds: 1e15 }, opts: {} },
    { name: "tiny_frac", obj: { hours: 1e-7, minutes: 0 }, opts: {} },
    // Custom exact transitive matrix
    {
      name: "custom_work_mixed",
      obj: { weeks: 2, days: -3, hours: -4.5 },
      opts: { matrix: EXACT_WORK_MATRIX },
    },
    {
      name: "custom_work_overflow",
      obj: { months: 0, weeks: 3, days: 11, hours: 10 },
      opts: { matrix: EXACT_WORK_MATRIX },
    },
  ];

  for (let i = 0; i < trials; i++) {
    const modePick = i % 3;
    const opts =
      modePick === 0
        ? { conversionAccuracy: "casual" }
        : modePick === 1
        ? { conversionAccuracy: "longterm" }
        : { matrix: EXACT_WORK_MATRIX };
    const unitPool = modePick === 0 ? LOW_ORDER_UNITS : ORDERED_UNITS;
    const chosen = rng.sampleSubset(unitPool, 2, 5);
    const obj = {};
    for (const u of chosen) {
      let val = rng.int(-40, 40);
      if (rng.next() < 0.35) {
        val += rng.pick([-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]);
      }
      obj[u] = val;
    }
    structuredNormalize.push({ name: `fuzz_norm_${modePick}_${i}`, obj, opts });
  }

  for (const tc of structuredNormalize) {
    collector.check(S, 5);
    const d = Duration.fromObject(tc.obj, tc.opts);
    const n1 = d.normalize();
    const n2 = n1.normalize();
    const o1 = n1.toObject();
    const o2 = n2.toObject();
    const presentOrdered = ORDERED_UNITS.filter((u) => u in o1);

    const badVals = Object.entries(o1).filter(([, v]) => !Number.isFinite(v));
    if (badVals.length > 0) {
      collector.record("normalize_non_finite_output", {
        severity: "P0",
        method: "Duration#normalize",
        summary: "Duration#normalize produced NaN or Infinity",
        example: { case: tc.name, input: tc.obj, opts: tc.opts, output: o1 },
      });
      continue;
    }

    // Strict root-cause routing for mixed signs (NO catch-all!)
    const isLongtermNonInt =
      d.conversionAccuracy === "longterm" &&
      !tc.opts.matrix &&
      hasNonIntegerLongtermPair(presentOrdered);
    const signs = getSignSet(o1);
    if (signs.size > 1) {
      const isFuzz2 = hasSubUnitOppositeFrac(o1);
      const id = isFuzz2
        ? "normalize_mixed_signs_on_fractional_borrow"
        : isLongtermNonInt
        ? "normalize_mixed_signs_longterm"
        : "normalize_mixed_signs_unexpected";
      collector.record(id, {
        severity: "P0",
        method: "Duration#normalize",
        summary: "Duration#normalize left mixed positive and negative signs",
        example: {
          case: tc.name,
          input: tc.obj,
          accuracy: d.conversionAccuracy,
          normalized: o1,
        },
      });
    }

    // Strict root-cause routing for fractional higher-order units
    if (presentOrdered.length >= 2) {
      const nonIntHigher = [];
      for (let i = 0; i < presentOrdered.length - 1; i++) {
        const u = presentOrdered[i];
        if (!Number.isInteger(o1[u])) nonIntHigher.push([u, o1[u]]);
      }
      if (nonIntHigher.length > 0) {
        collector.record(
          isLongtermNonInt
            ? "normalize_fractional_higher_order_unit_longterm"
            : "normalize_fractional_higher_order_unit_unexpected",
          {
            severity: "P0",
            method: "Duration#normalize",
            summary: "Duration#normalize left fractional value in a higher-order unit",
            example: {
              case: tc.name,
              input: tc.obj,
              accuracy: d.conversionAccuracy,
              normalized: o1,
              nonIntHigher,
            },
          }
        );
      }
    }

    // Strict root-cause routing for idempotence
    if (!objApproxEqual(o1, o2, 1e-9)) {
      collector.record(
        isLongtermNonInt
          ? "normalize_not_idempotent_longterm"
          : "normalize_not_idempotent_unexpected",
        {
          severity: "P0",
          method: "Duration#normalize",
          summary: "Duration#normalize is not idempotent",
          example: {
            case: tc.name,
            input: tc.obj,
            accuracy: d.conversionAccuracy,
            firstNormalize: o1,
            secondNormalize: o2,
          },
        }
      );
    }

    // Total ms conservation check (explicitly guard NaN / Infinity)
    const isTransitive =
      d.conversionAccuracy === "longterm" ||
      Boolean(tc.opts.matrix) ||
      presentOrdered.every((u) => LOW_ORDER_UNITS.includes(u));
    const msBefore = d.toMillis();
    const msAfter = n1.toMillis();
    const msTol = 1e-4 * Math.max(1, Math.abs(msBefore));
    if (
      !Number.isFinite(msBefore) ||
      !Number.isFinite(msAfter) ||
      Math.abs(msAfter - msBefore) > msTol
    ) {
      const hasCasualHigherAndWeeksOrDays =
        !isTransitive &&
        presentOrdered.some((u) => u === "years" || u === "quarters" || u === "months") &&
        presentOrdered.some((u) => u === "weeks" || u === "days");
      collector.record(
        hasCasualHigherAndWeeksOrDays
          ? "casual_matrix_nontransitive_months_weeks_days"
          : "normalize_breaks_ms_conservation_unexpected",
        {
          severity: hasCasualHigherAndWeeksOrDays ? "INFO" : "P0",
          method: "Duration#normalize",
          summary: "Total ms differed after normalize()",
          example: {
            case: tc.name,
            input: tc.obj,
            accuracy: d.conversionAccuracy,
            msBefore,
            msAfter,
            diffMs: msAfter - msBefore,
            normalized: o1,
          },
        }
      );
    }

    // Negative zero check
    const negZeros = hasNegativeZero(o1);
    if (negZeros.length > 0) {
      collector.record("normalize_emits_negative_zero", {
        severity: "P2",
        method: "Duration#normalize",
        summary: "Duration#normalize emitted -0",
        example: { case: tc.name, input: tc.obj, negZeroUnits: negZeros, normalized: o1 },
      });
    }

    // Negation equivariance on clean transitive outputs
    if (isTransitive && signs.size <= 1) {
      const negFirst = d.negate().normalize().toObject();
      const normFirst = n1.negate().toObject();
      if (!objApproxEqual(negFirst, normFirst, 1e-6)) {
        collector.record("normalize_breaks_negate_equivariance", {
          severity: "P1",
          method: "Duration#normalize",
          summary: "d.negate().normalize() !== d.normalize().negate()",
          example: { case: tc.name, input: tc.obj, negFirst, normFirst },
        });
      }
    }
  }
}

// ============================================================================
// SUITE 2: shiftTo / shiftToAll / rescale / as / valueOf
// ============================================================================
function runSuiteShiftToAndRescale({ Duration, collector, rng, trials }) {
  const S = "shiftTo_and_rescale";

  {
    collector.check(S, 5);
    const d = Duration.fromObject({ hours: 1, minutes: 30 });
    if (d.shiftTo("minutes", "minutes").minutes !== 90) {
      collector.record("shiftTo_duplicate_units_wrong", {
        severity: "P1",
        method: "Duration#shiftTo",
        summary: "Duration#shiftTo with duplicate unit names produced wrong value",
        example: { luxon: d.shiftTo("minutes", "minutes").toObject() },
      });
    }
    const rev = d.shiftTo("seconds", "hours");
    if (rev.hours !== 1 || rev.seconds !== 1800) {
      collector.record("shiftTo_unordered_units_wrong", {
        severity: "P1",
        method: "Duration#shiftTo",
        summary: "Duration#shiftTo with reverse-ordered units produced wrong result",
        example: { luxon: rev.toObject() },
      });
    }
    const emptyShifted = Duration.fromObject({}).shiftTo("hours", "minutes");
    if (emptyShifted.hours !== 0 || emptyShifted.minutes !== 0) {
      collector.record("shiftTo_empty_duration_wrong", {
        severity: "P1",
        method: "Duration#shiftTo",
        summary: "Empty Duration#shiftTo('hours', 'minutes') did not yield zeros",
        example: { luxon: emptyShifted.toObject() },
      });
    }
    const inv = Duration.invalid("bad-shift");
    for (const [m, res] of [
      ["shiftTo", inv.shiftTo("hours")],
      ["shiftToAll", inv.shiftToAll()],
      ["rescale", inv.rescale()],
      ["removeZeros", inv.removeZeros()],
    ]) {
      if (res.isValid || res.invalidReason !== "bad-shift") {
        collector.record(`${m}_loses_invalid`, {
          severity: "P1",
          method: `Duration#${m}`,
          summary: `Duration#${m} failed to propagate Invalid Duration`,
          example: { method: m, isValid: res.isValid, reason: res.invalidReason },
        });
      }
    }
  }

  const shiftTrials = [
    {
      name: "longterm_m2_w_neg1_d_neg28_toAll",
      obj: { months: 2, weeks: -1, days: -28 },
      opts: { conversionAccuracy: "longterm" },
      msMap: LONGTERM_MS,
      targets: ALL_SHIFT_UNITS,
    },
    {
      name: "longterm_frac_borrow_s1_ms_neg05",
      obj: { seconds: 1, milliseconds: -0.5 },
      opts: { conversionAccuracy: "longterm" },
      msMap: LONGTERM_MS,
      targets: ["seconds", "milliseconds"],
    },
    {
      name: "longterm_multi_unit_rollover_y_w_h_d",
      obj: { months: -15, quarters: -15, seconds: 30, hours: -9, milliseconds: -24 },
      opts: { conversionAccuracy: "longterm" },
      msMap: LONGTERM_MS,
      targets: ["years", "weeks", "hours", "days"],
    },
    {
      name: "longterm_float_carry_999_9999ms",
      obj: { weeks: 30.5 },
      opts: { conversionAccuracy: "longterm" },
      msMap: LONGTERM_MS,
      targets: ["months", "weeks", "days", "seconds", "milliseconds"],
    },
    {
      name: "custom_work_skip_units",
      obj: { months: 2, weeks: -3, days: 1.5, hours: -9 },
      opts: { matrix: EXACT_WORK_MATRIX },
      msMap: EXACT_WORK_MS,
      targets: ["months", "days", "minutes"],
    },
    {
      name: "quarters_to_years_months_days",
      obj: { quarters: 5, days: -12 },
      opts: { conversionAccuracy: "longterm" },
      msMap: LONGTERM_MS,
      targets: ["years", "months", "days"],
    },
  ];

  for (let i = 0; i < trials; i++) {
    const useCustom = i % 3 === 0;
    const opts = useCustom ? { matrix: EXACT_WORK_MATRIX } : { conversionAccuracy: "longterm" };
    const msMap = useCustom ? EXACT_WORK_MS : LONGTERM_MS;
    const srcUnits = rng.sampleSubset(ORDERED_UNITS, 1, 5);
    const obj = {};
    for (const u of srcUnits) {
      let v = rng.int(-30, 30);
      if (rng.next() < 0.3) v += rng.pick([-0.5, -0.25, 0.25, 0.5]);
      obj[u] = v;
    }
    const targets = rng.sampleSubset(ORDERED_UNITS, 1, 5);
    shiftTrials.push({ name: `fuzz_shift_${i}`, obj, opts, msMap, targets });
  }

  for (const tc of shiftTrials) {
    collector.check(S, 4);
    const d = Duration.fromObject(tc.obj, tc.opts);
    const shifted = d.shiftTo(...tc.targets);
    const luxObj = shifted.toObject();
    const refObj = refShiftToTransitive(tc.obj, tc.targets, tc.msMap);
    const isLongterm = !tc.opts.matrix && d.conversionAccuracy === "longterm";
    const isLongtermNonIntShift =
      isLongterm && hasNonIntegerLongtermPair([...Object.keys(tc.obj), ...tc.targets]);
    const totalRefMs = Math.abs(refTotalMs(tc.obj, tc.msMap));
    const orderedTargets = ORDERED_UNITS.filter((u) => tc.targets.includes(u));
    const smallestTarget = orderedTargets[orderedTargets.length - 1];
    const unitFloors =
      smallestTarget && tc.msMap[smallestTarget]
        ? { [smallestTarget]: (1e-14 * totalRefMs) / tc.msMap[smallestTarget] }
        : null;

    if (!objApproxEqual(luxObj, refObj, 1e-5, unitFloors)) {
      const signs = getSignSet(luxObj);
      const present = ORDERED_UNITS.filter((u) => u in luxObj);
      const hasFracHigher = present.slice(0, -1).some((u) => !Number.isInteger(luxObj[u]));
      const msBefore = d.toMillis();
      const msAfter = shifted.toMillis();
      const msConserved =
        Number.isFinite(msBefore) &&
        Number.isFinite(msAfter) &&
        Math.abs(msAfter - msBefore) <= 1e-3 * Math.max(1, Math.abs(msBefore));

      if (signs.size > 1) {
        const knownCause = isLongtermNonIntShift || hasSubUnitOppositeFrac(luxObj);
        collector.record(
          knownCause
            ? "shiftTo_mixed_signs_longterm_or_frac_borrow"
            : "shiftTo_mixed_signs_unexpected",
          {
            severity: "P0",
            method: "Duration#shiftTo",
            summary: "Duration#shiftTo produced mixed positive/negative signs",
            example: {
              case: tc.name,
              input: tc.obj,
              targets: tc.targets,
              luxon: luxObj,
              ref: refObj,
            },
          }
        );
      } else if (hasFracHigher) {
        collector.record(
          isLongtermNonIntShift
            ? "shiftTo_fractional_higher_unit_longterm"
            : "shiftTo_fractional_higher_unit_unexpected",
          {
            severity: "P0",
            method: "Duration#shiftTo",
            summary: "Duration#shiftTo left non-integer value in a higher-order unit",
            example: {
              case: tc.name,
              input: tc.obj,
              targets: tc.targets,
              luxon: luxObj,
              ref: refObj,
            },
          }
        );
      } else if (isLongtermNonIntShift && msConserved) {
        // Specifically verify it's either combined multi-unit rollover or near-integer smallest-unit float drift
        let isCombinedOverflowOrFloatCarry = false;
        for (let i = 0; i < present.length - 1; i++) {
          const hi = present[i];
          let lowerMs = 0;
          for (let j = i + 1; j < present.length; j++) {
            lowerMs += Math.abs(luxObj[present[j]]) * tc.msMap[present[j]];
          }
          if (lowerMs >= tc.msMap[hi] * (1 - 1e-6)) {
            isCombinedOverflowOrFloatCarry = true;
            break;
          }
        }
        collector.record(
          isCombinedOverflowOrFloatCarry
            ? "shiftTo_multi_unit_rollover_or_float_carry_longterm"
            : "shiftTo_magnitude_corrupted_unexpected",
          {
            severity: "P0",
            method: "Duration#shiftTo",
            summary: isCombinedOverflowOrFloatCarry
              ? "longterm shiftTo() failed combined multi-unit rollover or near-integer float carry"
              : "Duration#shiftTo disagreed unexpectedly with exact reference",
            example: {
              case: tc.name,
              input: tc.obj,
              targets: tc.targets,
              luxon: luxObj,
              ref: refObj,
            },
          }
        );
      } else {
        collector.record("shiftTo_magnitude_corrupted_unexpected", {
          severity: "P0",
          method: "Duration#shiftTo",
          summary:
            "Duration#shiftTo corrupted total magnitude or disagreed unexpectedly with exact reference",
          example: {
            case: tc.name,
            input: tc.obj,
            targets: tc.targets,
            msBefore,
            msAfter,
            luxon: luxObj,
            ref: refObj,
          },
        });
      }
    }

    // rescale() idempotence
    const r1 = d.rescale();
    const r2 = r1.rescale();
    if (!objApproxEqual(r1.toObject(), r2.toObject(), 1e-6)) {
      const isLongtermRescale =
        isLongterm &&
        (Object.keys(tc.obj).some((u) => CALENDAR_UNITS_SET.has(u)) ||
          Math.abs(d.toMillis()) >= LONGTERM_MS.months);
      collector.record(
        isLongtermRescale ? "rescale_not_idempotent_longterm" : "rescale_not_idempotent_unexpected",
        {
          severity: "P0",
          method: "Duration#rescale",
          summary: "Duration#rescale() is not idempotent",
          example: { case: tc.name, input: tc.obj, r1: r1.toObject(), r2: r2.toObject() },
        }
      );
    }

    // toMillis() === as("milliseconds") (explicitly guard NaN / Infinity)
    const m1 = d.toMillis();
    const m2 = d.as("milliseconds");
    if (
      !Number.isFinite(m1) ||
      !Number.isFinite(m2) ||
      Math.abs(m1 - m2) > 1e-5 * Math.max(1, Math.abs(m1))
    ) {
      collector.record("toMillis_differs_from_as_milliseconds", {
        severity: "P1",
        method: "Duration#toMillis/as",
        summary: "Duration#toMillis() disagrees with Duration#as('milliseconds')",
        example: { case: tc.name, input: tc.obj, toMillis: m1, asMilliseconds: m2 },
      });
    }
  }
}

// ============================================================================
// SUITE 3: DateTime#plus / minus with Duration vs Native Temporal
// ============================================================================
function runSuiteCalendarPlusMinus({ DateTime, Duration, collector, rng, trials, seed }) {
  const S = "calendar_plus_minus";

  // 3A. Fractional longterm & custom matrix forwarding + Invalid Duration propagation
  {
    collector.check(S, 6);
    const base = DateTime.utc(2024, 1, 1, 0, 0, 0);
    const halfYearLong = Duration.fromObject({ years: 0.5 }, { conversionAccuracy: "longterm" });
    const expectedLongMs = halfYearLong.as("milliseconds");
    const casualHalfYearMs = 0.5 * 365 * 86400_000;

    for (const [op, sign] of [
      ["plus", 1],
      ["minus", -1],
    ]) {
      const res = base[op](halfYearLong);
      const actualDelta = res.toMillis() - base.toMillis();
      if (Math.abs(actualDelta - sign * expectedLongMs) > 1) {
        const droppedToCasual = Math.abs(actualDelta - sign * casualHalfYearMs) <= 1;
        collector.record(
          droppedToCasual
            ? "datetime_plus_minus_drops_duration_conversionAccuracy"
            : "datetime_plus_minus_longterm_unexpected",
          {
            severity: "P1",
            method: "DateTime#plus/minus",
            summary: "DateTime#plus/minus dropped conversionAccuracy ('longterm')",
            example: {
              input: `DateTime.utc(2024,1,1).${op}(Duration.fromObject({ years: 0.5 }, { conversionAccuracy: "longterm" }))`,
              luxonDeltaMs: actualDelta,
              expectedLongtermDeltaMs: sign * expectedLongMs,
            },
          }
        );
      }
    }

    const halfDayWork = Duration.fromObject({ days: 0.5 }, { matrix: EXACT_WORK_MATRIX });
    for (const [op, sign] of [
      ["plus", 1],
      ["minus", -1],
    ]) {
      const resCustom = base[op](halfDayWork);
      const customDeltaH = (resCustom.toMillis() - base.toMillis()) / 3600_000;
      if (Math.abs(customDeltaH - sign * 4) > 1e-6) {
        const droppedToCasual = Math.abs(customDeltaH - sign * 12) <= 1e-6;
        collector.record(
          droppedToCasual
            ? "datetime_plus_minus_drops_duration_custom_matrix"
            : "datetime_plus_minus_custom_matrix_unexpected",
          {
            severity: "P1",
            method: "DateTime#plus/minus",
            summary: "DateTime#plus/minus dropped custom Duration matrix",
            example: {
              input: `DateTime.utc(2024,1,1).${op}(Duration.fromObject({ days: 0.5 }, { matrix: 8hDay }))`,
              luxonDeltaHours: customDeltaH,
              expectedDeltaHours: sign * 4,
            },
          }
        );
      }
    }

    const invDur = Duration.invalid("bad-dur");
    for (const op of ["plus", "minus"]) {
      let res = null;
      let err = null;
      try {
        res = base[op](invDur);
      } catch (e) {
        err = e;
      }
      if (err) {
        const isKnownNaNThrow = /Invalid unit value NaN/.test(err.message || "");
        collector.record(
          isKnownNaNThrow
            ? `datetime_${op}_invalid_duration_throws`
            : `datetime_${op}_invalid_duration_unexpected_throw`,
          {
            severity: "P1",
            method: `DateTime#${op}`,
            summary: `DateTime#${op}(Duration.invalid(...)) threw instead of returning Invalid DateTime`,
            example: { op, error: `${err.constructor.name}: ${err.message}` },
          }
        );
      } else if (res.isValid) {
        collector.record(`datetime_${op}_invalid_duration_returns_valid`, {
          severity: "P0",
          method: `DateTime#${op}`,
          summary: `DateTime#${op}(Duration.invalid(...)) returned valid DateTime`,
          example: { op, luxon: res.toISO() },
        });
      } else if (res.invalidReason !== "bad-dur") {
        collector.record("datetime_plus_minus_invalid_duration_loses_reason", {
          severity: "P1",
          method: `DateTime#${op}`,
          summary: "DateTime#plus/minus(Invalid Duration) lost original invalidReason",
          example: { op, luxonReason: res.invalidReason, expectedReason: "bad-dur" },
        });
      }
    }
  }

  // 3B. Calendar arithmetic vs Temporal.ZonedDateTime.add/subtract
  // High-value deterministic suite covering:
  //   (i)   Month-ends, leap days, cross-year negative months, mixed signs
  //   (ii)  DST transition days: midnight spring/fall, 00:01 fall-back, non-whole-hour DST, standard gaps/folds
  //   (iii) Southern hemisphere Mar/Apr autumn fall-back & Sep/Oct/Nov spring-forward
  //   (iv)  Historical rule changes (dateline skips/repeats, sub-minute LMT, cross-midnight, Ramadan, Moscow)
  const calendarCases = [
    // --- Existing core calendar edge cases ---
    { name: "jan31_plus_1m_nonleap", iso: "2023-01-31T12:00:00", z: "UTC", dur: { months: 1 } },
    { name: "jan31_plus_1m_leap", iso: "2024-01-31T12:00:00", z: "UTC", dur: { months: 1 } },
    { name: "mar31_minus_1m_leap", iso: "2024-03-31T12:00:00", z: "UTC", dur: { months: -1 } },
    { name: "mar31_minus_1m_nonleap", iso: "2023-03-31T12:00:00", z: "UTC", dur: { months: -1 } },
    { name: "leap_feb29_plus_1y", iso: "2024-02-29T12:00:00", z: "UTC", dur: { years: 1 } },
    { name: "leap_feb29_minus_1y", iso: "2024-02-29T12:00:00", z: "UTC", dur: { years: -1 } },
    { name: "leap_feb29_plus_4y", iso: "2024-02-29T12:00:00", z: "UTC", dur: { years: 4 } },
    { name: "leap_feb29_plus_76y_2100", iso: "2024-02-29T12:00:00", z: "UTC", dur: { years: 76 } },
    {
      name: "jan31_minus_11m_cross_year",
      iso: "2024-01-31T12:00:00",
      z: "UTC",
      dur: { months: -11 },
    },
    {
      name: "jan31_minus_13m_cross_year",
      iso: "2024-01-31T12:00:00",
      z: "UTC",
      dur: { months: -13 },
    },
    {
      name: "jan31_minus_23m_cross_2years",
      iso: "2024-01-31T12:00:00",
      z: "UTC",
      dur: { months: -23 },
    },
    {
      name: "jan31_plus_1m_minus_1d",
      iso: "2023-01-31T12:00:00",
      z: "UTC",
      dur: { months: 1, days: -1 },
    },
    {
      name: "mar31_minus_1m_plus_1d",
      iso: "2023-03-31T12:00:00",
      z: "UTC",
      dur: { months: -1, days: 1 },
    },
    { name: "dec31_plus_2m_nonleap", iso: "2022-12-31T12:00:00", z: "UTC", dur: { months: 2 } },
    {
      name: "ny_spring_plus_1d",
      iso: "2024-03-09T12:00:00",
      z: "America/New_York",
      dur: { days: 1 },
    },
    {
      name: "ny_spring_into_gap",
      iso: "2024-03-09T02:30:00",
      z: "America/New_York",
      dur: { days: 1 },
    },
    {
      name: "ny_fall_plus_1d",
      iso: "2024-11-02T12:00:00",
      z: "America/New_York",
      dur: { days: 1 },
    },
    {
      name: "sao_paulo_spring_plus_1d",
      iso: "2018-11-03T00:30:00",
      z: "America/Sao_Paulo",
      dur: { days: 1 },
    },
    {
      name: "havana_spring_plus_1m",
      iso: "2025-02-09T00:30:00",
      z: "America/Havana",
      dur: { months: 1 },
    },
    {
      name: "lord_howe_spring_plus_1d",
      iso: "2023-09-30T02:15:00",
      z: "Australia/Lord_Howe",
      dur: { days: 1 },
    },
    {
      name: "apia_skip_dec30_plus_1d",
      iso: "2011-12-29T12:00:00",
      z: "Pacific/Apia",
      dur: { days: 1 },
    },
    {
      name: "ny_fall_back_fold_minus_1d",
      iso: "2024-11-04T01:30:00",
      z: "America/New_York",
      dur: { days: 1 },
    },

    // --- Focus 1A: Midnight DST spring-forward & fall-back ---
    // America/Havana: 2024-03-10 00:00->01:00 (gap) & 2024-11-03 01:00->00:00 (fold)
    {
      name: "havana_midnight_spring_gap_fwd",
      iso: "2024-03-09T00:30:00",
      z: "America/Havana",
      dur: { days: 1 },
    },
    {
      name: "havana_midnight_spring_gap_bwd",
      iso: "2024-03-11T00:30:00",
      z: "America/Havana",
      dur: { days: -1 },
    },
    {
      name: "havana_midnight_spring_mixed",
      iso: "2024-03-09T00:30:00",
      z: "America/Havana",
      dur: { days: 1, hours: -1 },
    },
    {
      name: "havana_midnight_spring_cross_year",
      iso: "2023-03-10T00:30:00",
      z: "America/Havana",
      dur: { years: 1 },
    },
    {
      name: "havana_midnight_spring_edge_1ms",
      iso: "2024-03-09T23:59:59.999",
      z: "America/Havana",
      dur: { milliseconds: 1 },
    },
    {
      name: "havana_midnight_fall_fold_fwd",
      iso: "2024-11-02T00:30:00",
      z: "America/Havana",
      dur: { days: 1 },
    },
    {
      name: "havana_midnight_fall_fold_bwd",
      iso: "2024-11-04T00:30:00",
      z: "America/Havana",
      dur: { days: -1 },
    },
    {
      name: "havana_midnight_fall_fold_with_time",
      iso: "2024-11-04T00:30:00",
      z: "America/Havana",
      dur: { days: 1, hours: 1 },
    },
    {
      name: "havana_midnight_fall_cross_month",
      iso: "2024-12-03T00:30:00",
      z: "America/Havana",
      dur: { months: -1 },
    },
    {
      name: "havana_midnight_fall_fold_first_1ms",
      iso: "2024-11-03T00:59:59.999",
      disambiguation: "earlier",
      z: "America/Havana",
      dur: { milliseconds: 1 },
    },
    {
      name: "havana_midnight_fall_fold_second_1h",
      iso: "2024-11-03T00:30:00",
      disambiguation: "later",
      z: "America/Havana",
      dur: { hours: 1 },
    },
    // America/Sao_Paulo: 2018-11-04 00:00->01:00 (gap) & 2019-02-16 23:59->23:00 (fold)
    {
      name: "sao_paulo_midnight_spring_0000_gap",
      iso: "2018-11-03T00:00:00",
      z: "America/Sao_Paulo",
      dur: { days: 1 },
    },
    {
      name: "sao_paulo_midnight_spring_bwd",
      iso: "2018-11-05T00:30:00",
      z: "America/Sao_Paulo",
      dur: { days: -1 },
    },
    {
      name: "sao_paulo_midnight_spring_cross_month",
      iso: "2018-10-04T00:30:00",
      z: "America/Sao_Paulo",
      dur: { months: 1 },
    },
    {
      name: "sao_paulo_midnight_spring_mixed",
      iso: "2018-11-03T00:30:00",
      z: "America/Sao_Paulo",
      dur: { days: 1, hours: -1 },
    },
    {
      name: "sao_paulo_latenight_fall_fold_fwd",
      iso: "2019-02-15T23:30:00",
      z: "America/Sao_Paulo",
      dur: { days: 1 },
    },
    {
      name: "sao_paulo_latenight_fall_fold_bwd_time",
      iso: "2019-02-17T23:30:00",
      z: "America/Sao_Paulo",
      dur: { days: 1, hours: 2 },
    },
    {
      name: "sao_paulo_latenight_fall_cross_year",
      iso: "2018-02-16T23:30:00",
      z: "America/Sao_Paulo",
      dur: { years: 1 },
    },
    // America/Asuncion: 2024-03-23 23:59->23:00 (fold) & 2024-10-06 00:00->01:00 (gap)
    {
      name: "asuncion_fall_fold_fwd",
      iso: "2024-03-22T23:30:00",
      z: "America/Asuncion",
      dur: { days: 1 },
    },
    {
      name: "asuncion_fall_fold_bwd",
      iso: "2024-03-24T23:30:00",
      z: "America/Asuncion",
      dur: { days: -1 },
    },
    {
      name: "asuncion_spring_midnight_gap_fwd",
      iso: "2024-10-05T00:30:00",
      z: "America/Asuncion",
      dur: { days: 1 },
    },
    {
      name: "asuncion_spring_midnight_gap_cross_month",
      iso: "2024-11-06T00:30:00",
      z: "America/Asuncion",
      dur: { months: -1 },
    },
    {
      name: "asuncion_spring_midnight_mixed",
      iso: "2024-10-05T00:30:00",
      z: "America/Asuncion",
      dur: { days: 2, hours: -24 },
    },
    {
      name: "asuncion_spring_cross_year",
      iso: "2023-10-06T00:30:00",
      z: "America/Asuncion",
      dur: { years: 1 },
    },

    // --- Focus 1B: 00:01 fall-back (and 00:01 spring-forward) ---
    // America/Moncton 1995-10-29 00:00:59.999-03:00 -> 1995-10-28 23:01:00-04:00
    {
      name: "moncton_1995_0001_fall_2330_fwd",
      iso: "1995-10-27T23:30:00",
      z: "America/Moncton",
      dur: { days: 1 },
    },
    {
      name: "moncton_1995_0001_fall_2330_bwd",
      iso: "1995-10-29T23:30:00",
      z: "America/Moncton",
      dur: { days: -1 },
    },
    {
      name: "moncton_1995_0001_fall_tail_fwd",
      iso: "1995-10-28T00:00:30",
      z: "America/Moncton",
      dur: { days: 1 },
    },
    {
      name: "moncton_1995_0001_fall_tail_bwd",
      iso: "1995-10-30T00:00:30",
      z: "America/Moncton",
      dur: { days: -1 },
    },
    {
      name: "moncton_1995_0001_fall_edge_1ms",
      iso: "1995-10-29T00:00:59.999",
      disambiguation: "earlier",
      z: "America/Moncton",
      dur: { milliseconds: 1 },
    },
    {
      name: "moncton_1995_0001_fall_cross_month_mixed",
      iso: "1995-09-29T00:00:30",
      z: "America/Moncton",
      dur: { months: 1, minutes: -2 },
    },
    {
      name: "moncton_1995_0001_spring_gap",
      iso: "1995-04-01T00:30:00",
      z: "America/Moncton",
      dur: { days: 1 },
    },
    // America/St_Johns 1988-10-30 (2h 00:01->22:01 fold) & 1988-04-03 (2h 00:01->02:01 gap)
    {
      name: "stjohns_1988_0001_2h_fall_2230_fwd",
      iso: "1988-10-28T22:30:00",
      z: "America/St_Johns",
      dur: { days: 1 },
    },
    {
      name: "stjohns_1988_0001_2h_fall_2230_bwd",
      iso: "1988-10-30T22:30:00",
      z: "America/St_Johns",
      dur: { days: -1 },
    },
    {
      name: "stjohns_1988_0001_2h_fall_tail_bwd",
      iso: "1988-10-31T00:00:30",
      z: "America/St_Johns",
      dur: { days: -1 },
    },
    {
      name: "stjohns_1988_0001_2h_fall_edge_1ms",
      iso: "1988-10-30T00:00:59.999",
      disambiguation: "earlier",
      z: "America/St_Johns",
      dur: { milliseconds: 1 },
    },
    {
      name: "stjohns_1988_0001_2h_spring_gap",
      iso: "1988-04-02T01:30:00",
      z: "America/St_Johns",
      dur: { days: 1 },
    },
    {
      name: "stjohns_1988_0001_2h_fall_cross_month_mixed",
      iso: "1988-09-29T23:00:00",
      z: "America/St_Johns",
      dur: { months: 1, hours: -2 },
    },
    // America/St_Johns 2009-11-01 (1h 00:01->23:01 fold) & 2009-03-08 (1h 00:01->01:01 gap)
    {
      name: "stjohns_2009_0001_fall_2330_fwd",
      iso: "2009-10-30T23:30:00",
      z: "America/St_Johns",
      dur: { days: 1 },
    },
    {
      name: "stjohns_2009_0001_fall_2330_bwd",
      iso: "2009-11-01T23:30:00",
      z: "America/St_Johns",
      dur: { days: -1 },
    },
    {
      name: "stjohns_2009_0001_fall_tail_bwd",
      iso: "2009-11-02T00:00:30",
      z: "America/St_Johns",
      dur: { days: -1 },
    },
    {
      name: "stjohns_2009_0001_fall_edge_1ms",
      iso: "2009-11-01T00:00:59.999",
      disambiguation: "earlier",
      z: "America/St_Johns",
      dur: { milliseconds: 1 },
    },
    {
      name: "stjohns_2009_0001_fall_mixed_cross_year",
      iso: "2008-11-01T00:00:30",
      z: "America/St_Johns",
      dur: { years: 1, minutes: -5 },
    },

    // --- Focus 1C: Non-whole-hour DST (Lord Howe ±30m, Chatham +12:45/+13:45) ---
    {
      name: "lord_howe_fall_30m_fold_fwd",
      iso: "2024-04-06T01:45:00",
      z: "Australia/Lord_Howe",
      dur: { days: 1 },
    },
    {
      name: "lord_howe_fall_30m_fold_bwd",
      iso: "2024-04-08T01:45:00",
      z: "Australia/Lord_Howe",
      dur: { days: -1 },
    },
    {
      name: "lord_howe_fall_30m_edge_1ms",
      iso: "2024-04-07T01:59:59.999",
      disambiguation: "earlier",
      z: "Australia/Lord_Howe",
      dur: { milliseconds: 1 },
    },
    {
      name: "lord_howe_spring_30m_gap_bwd",
      iso: "2024-10-07T02:15:00",
      z: "Australia/Lord_Howe",
      dur: { days: -1 },
    },
    {
      name: "lord_howe_spring_30m_mixed_24h",
      iso: "2024-10-05T12:00:00",
      z: "Australia/Lord_Howe",
      dur: { days: 1, hours: -24 },
    },
    {
      name: "lord_howe_spring_30m_gap_mixed_min",
      iso: "2024-10-05T02:15:00",
      z: "Australia/Lord_Howe",
      dur: { days: 1, minutes: -30 },
    },
    {
      name: "lord_howe_spring_cross_month",
      iso: "2024-09-06T02:15:00",
      z: "Australia/Lord_Howe",
      dur: { months: 1 },
    },
    {
      name: "chatham_fall_fold_fwd",
      iso: "2024-04-06T03:15:00",
      z: "Pacific/Chatham",
      dur: { days: 1 },
    },
    {
      name: "chatham_fall_fold_bwd",
      iso: "2024-04-08T03:15:00",
      z: "Pacific/Chatham",
      dur: { days: -1 },
    },
    {
      name: "chatham_fall_edge_1ms",
      iso: "2024-04-07T03:44:59.999",
      disambiguation: "earlier",
      z: "Pacific/Chatham",
      dur: { milliseconds: 1 },
    },
    {
      name: "chatham_spring_gap_fwd",
      iso: "2024-09-28T03:15:00",
      z: "Pacific/Chatham",
      dur: { days: 1 },
    },
    {
      name: "chatham_spring_gap_bwd",
      iso: "2024-09-30T03:15:00",
      z: "Pacific/Chatham",
      dur: { days: -1 },
    },
    {
      name: "chatham_spring_cross_month_mixed",
      iso: "2024-08-29T03:15:00",
      z: "Pacific/Chatham",
      dur: { months: 1, minutes: -45 },
    },
    {
      name: "chatham_spring_cross_year",
      iso: "2023-09-29T03:15:00",
      z: "Pacific/Chatham",
      dur: { years: 1 },
    },

    // --- Focus 1D: Standard DST gaps & folds (New_York, London) ---
    {
      name: "ny_spring_gap_bwd",
      iso: "2024-03-11T02:30:00",
      z: "America/New_York",
      dur: { days: -1 },
    },
    {
      name: "ny_spring_gap_mixed",
      iso: "2024-03-09T02:30:00",
      z: "America/New_York",
      dur: { days: 1, hours: -1 },
    },
    {
      name: "ny_spring_23h_day_minus_24h",
      iso: "2024-03-09T12:00:00",
      z: "America/New_York",
      dur: { days: 1, hours: -24 },
    },
    {
      name: "ny_spring_cross_month_into_gap",
      iso: "2024-02-10T02:30:00",
      z: "America/New_York",
      dur: { months: 1 },
    },
    {
      name: "ny_spring_cross_year_into_gap",
      iso: "2023-03-10T02:30:00",
      z: "America/New_York",
      dur: { years: 1 },
    },
    {
      name: "ny_fall_fold_fwd",
      iso: "2024-11-02T01:30:00",
      z: "America/New_York",
      dur: { days: 1 },
    },
    {
      name: "ny_fall_fold_with_time",
      iso: "2024-11-04T01:30:00",
      z: "America/New_York",
      dur: { days: 1, hours: 1 },
    },
    {
      name: "ny_fall_fold_first_plus_1h",
      iso: "2024-11-03T01:30:00",
      disambiguation: "earlier",
      z: "America/New_York",
      dur: { hours: 1 },
    },
    {
      name: "ny_fall_fold_second_plus_1h",
      iso: "2024-11-03T01:30:00",
      disambiguation: "later",
      z: "America/New_York",
      dur: { hours: 1 },
    },
    {
      name: "london_spring_gap_fwd",
      iso: "2024-03-30T01:30:00",
      z: "Europe/London",
      dur: { days: 1 },
    },
    {
      name: "london_spring_gap_bwd",
      iso: "2024-04-01T01:30:00",
      z: "Europe/London",
      dur: { days: -1 },
    },
    {
      name: "london_spring_jan31_plus_2m_gap",
      iso: "2024-01-31T01:30:00",
      z: "Europe/London",
      dur: { months: 2 },
    },
    {
      name: "london_spring_mixed",
      iso: "2024-03-30T01:30:00",
      z: "Europe/London",
      dur: { days: 1, hours: -1 },
    },
    {
      name: "london_fall_fold_fwd",
      iso: "2024-10-26T01:30:00",
      z: "Europe/London",
      dur: { days: 1 },
    },
    {
      name: "london_fall_fold_bwd",
      iso: "2024-10-28T01:30:00",
      z: "Europe/London",
      dur: { days: -1 },
    },
    {
      name: "london_fall_cross_year",
      iso: "2023-10-27T01:30:00",
      z: "Europe/London",
      dur: { years: 1 },
    },

    // --- Focus 2: Southern Hemisphere Mar/Apr fall-back & Sep/Oct/Nov spring-forward ---
    {
      name: "santiago_apr_fall_fold_bwd",
      iso: "2024-04-07T23:30:00",
      z: "America/Santiago",
      dur: { days: -1 },
    },
    {
      name: "santiago_sep_spring_midnight_gap",
      iso: "2024-09-07T00:30:00",
      z: "America/Santiago",
      dur: { days: 1 },
    },
    {
      name: "auckland_apr_fall_fold_bwd",
      iso: "2024-04-08T02:30:00",
      z: "Pacific/Auckland",
      dur: { days: -1 },
    },
    {
      name: "auckland_sep_spring_gap_fwd",
      iso: "2024-09-28T02:30:00",
      z: "Pacific/Auckland",
      dur: { days: 1 },
    },
    {
      name: "sydney_apr_fall_fold_mixed",
      iso: "2024-04-08T02:30:00",
      z: "Australia/Sydney",
      dur: { days: -1, hours: 1 },
    },
    {
      name: "sydney_oct_spring_gap_cross_month",
      iso: "2024-09-06T02:30:00",
      z: "Australia/Sydney",
      dur: { months: 1 },
    },
    {
      name: "troll_mar_2h_spring_gap_jan31_2m",
      iso: "2024-01-31T02:30:00",
      z: "Antarctica/Troll",
      dur: { months: 2 },
    },
    {
      name: "troll_oct_2h_fall_fold_bwd",
      iso: "2024-10-28T01:30:00",
      z: "Antarctica/Troll",
      dur: { days: -1 },
    },
    {
      name: "apia_2020_apr_fall_fold",
      iso: "2020-04-06T03:30:00",
      z: "Pacific/Apia",
      dur: { days: -1 },
    },
    {
      name: "apia_2020_sep_spring_gap",
      iso: "2020-09-26T03:30:00",
      z: "Pacific/Apia",
      dur: { days: 1 },
    },

    // --- Focus 3: Historical Rule Changes ---
    // America/Anchorage 1867-10-18 dateline repeat (+14:00:24 -> -09:59:36, 24h fold)
    {
      name: "anchorage_1867_dateline_prev_p1d",
      iso: "1867-10-17T12:00:00",
      z: "America/Anchorage",
      dur: { days: 1 },
    },
    {
      name: "anchorage_1867_dateline_oct18_p1d",
      iso: "1867-10-18T20:00:00",
      disambiguation: "earlier",
      z: "America/Anchorage",
      dur: { days: 1 },
    },
    {
      name: "anchorage_1867_dateline_oct20_m1d",
      iso: "1867-10-20T12:00:00",
      z: "America/Anchorage",
      dur: { days: -1 },
    },
    {
      name: "anchorage_1867_dateline_edge_1ms",
      iso: "1867-10-19T14:31:36.999",
      disambiguation: "earlier",
      z: "America/Anchorage",
      dur: { milliseconds: 1 },
    },
    {
      name: "anchorage_1867_dateline_mixed_24h",
      iso: "1867-10-18T12:00:00",
      z: "America/Anchorage",
      dur: { days: 2, hours: -24 },
    },
    {
      name: "anchorage_1867_dateline_cross_month",
      iso: "1867-09-19T10:00:00",
      z: "America/Anchorage",
      dur: { months: 1 },
    },
    // Pacific/Apia 2011-12-29/31 full-day skip (Dec 30 skipped) & 1892-07-04 full-day repeat
    {
      name: "apia_2011_skip_dec29_p2d_mixed_24h",
      iso: "2011-12-29T12:00:00",
      z: "Pacific/Apia",
      dur: { days: 2, hours: -24 },
    },
    {
      name: "apia_2011_skip_dec31_m1d",
      iso: "2011-12-31T12:00:00",
      z: "Pacific/Apia",
      dur: { days: -1 },
    },
    {
      name: "apia_2011_skip_nov30_p1m",
      iso: "2011-11-30T12:00:00",
      z: "Pacific/Apia",
      dur: { months: 1 },
    },
    {
      name: "apia_2011_skip_cross_year",
      iso: "2010-12-30T12:00:00",
      z: "Pacific/Apia",
      dur: { years: 1 },
    },
    {
      name: "apia_2011_skip_edge_1ms",
      iso: "2011-12-29T23:59:59.999",
      z: "Pacific/Apia",
      dur: { milliseconds: 1 },
    },
    {
      name: "apia_1892_repeat_jul03_p1d",
      iso: "1892-07-03T12:00:00",
      z: "Pacific/Apia",
      dur: { days: 1 },
    },
    {
      name: "apia_1892_repeat_jul05_m1d",
      iso: "1892-07-05T12:00:00",
      z: "Pacific/Apia",
      dur: { days: -1 },
    },
    {
      name: "apia_1892_repeat_jul05_m1d2h",
      iso: "1892-07-05T12:00:00",
      z: "Pacific/Apia",
      dur: { days: -1, hours: -2 },
    },
    {
      name: "apia_1892_repeat_edge_1ms",
      iso: "1892-07-04T23:59:59.999",
      disambiguation: "earlier",
      z: "Pacific/Apia",
      dur: { milliseconds: 1 },
    },
    // Africa/Monrovia 1972-01-07 sub-minute LMT (-00:44:30 -> +00:00, 44.5m gap)
    {
      name: "monrovia_1972_submin_gap_fwd",
      iso: "1972-01-06T00:20:00",
      z: "Africa/Monrovia",
      dur: { days: 1 },
    },
    {
      name: "monrovia_1972_submin_gap_bwd",
      iso: "1972-01-08T00:20:00",
      z: "Africa/Monrovia",
      dur: { days: -1 },
    },
    {
      name: "monrovia_1972_submin_gap_last_ms",
      iso: "1972-01-06T00:44:29.999",
      z: "Africa/Monrovia",
      dur: { days: 1 },
    },
    {
      name: "monrovia_1972_submin_edge_1ms",
      iso: "1972-01-06T23:59:59.999",
      z: "Africa/Monrovia",
      dur: { milliseconds: 1 },
    },
    {
      name: "monrovia_1972_submin_mixed",
      iso: "1972-01-06T00:20:00",
      z: "Africa/Monrovia",
      dur: { days: 1, minutes: -15 },
    },
    {
      name: "monrovia_1972_submin_cross_year",
      iso: "1971-01-07T00:20:00",
      z: "Africa/Monrovia",
      dur: { years: 1 },
    },
    // America/Toronto 1919-03-30 cross-midnight spring-forward (23:29:59.999 -> 00:30:00)
    {
      name: "toronto_1919_cross_midnight_gap_pre_fwd",
      iso: "1919-03-29T23:45:00",
      z: "America/Toronto",
      dur: { days: 1 },
    },
    {
      name: "toronto_1919_cross_midnight_gap_pre_bwd",
      iso: "1919-03-31T23:45:00",
      z: "America/Toronto",
      dur: { days: -1 },
    },
    {
      name: "toronto_1919_cross_midnight_gap_post_fwd",
      iso: "1919-03-30T00:15:00",
      z: "America/Toronto",
      dur: { days: 1 },
    },
    {
      name: "toronto_1919_cross_midnight_edge_1ms",
      iso: "1919-03-30T23:29:59.999",
      z: "America/Toronto",
      dur: { milliseconds: 1 },
    },
    {
      name: "toronto_1919_cross_midnight_mixed",
      iso: "1919-03-29T23:45:00",
      z: "America/Toronto",
      dur: { days: 1, minutes: -30 },
    },
    // Europe/Moscow 2011-03-27 (permanent +04 gap) & 2014-10-26 (permanent +03 fold)
    {
      name: "moscow_2011_rule_gap_fwd",
      iso: "2011-03-26T02:30:00",
      z: "Europe/Moscow",
      dur: { days: 1 },
    },
    {
      name: "moscow_2011_rule_gap_bwd",
      iso: "2011-03-28T02:30:00",
      z: "Europe/Moscow",
      dur: { days: -1 },
    },
    {
      name: "moscow_2014_rule_fold_fwd",
      iso: "2014-10-25T01:30:00",
      z: "Europe/Moscow",
      dur: { days: 1 },
    },
    {
      name: "moscow_2014_rule_fold_bwd",
      iso: "2014-10-27T01:30:00",
      z: "Europe/Moscow",
      dur: { days: -1 },
    },
    {
      name: "moscow_2011_to_2014_cross_era",
      iso: "2011-03-26T01:30:00",
      z: "Europe/Moscow",
      dur: { years: 3, months: 7 },
    },
    // Africa/Casablanca Ramadan switches (2024-03-10 fold, 2024-04-14 gap, 2025-02-23 fold, 2025-04-06 gap)
    {
      name: "casablanca_2024_ramadan_start_fold_fwd",
      iso: "2024-03-09T02:30:00",
      z: "Africa/Casablanca",
      dur: { days: 1 },
    },
    {
      name: "casablanca_2024_ramadan_start_fold_bwd_time",
      iso: "2024-03-11T02:30:00",
      z: "Africa/Casablanca",
      dur: { days: -1, hours: -1 },
    },
    {
      name: "casablanca_2024_ramadan_end_gap_fwd",
      iso: "2024-04-13T02:30:00",
      z: "Africa/Casablanca",
      dur: { days: 1 },
    },
    {
      name: "casablanca_2024_ramadan_end_gap_mixed",
      iso: "2024-04-13T02:30:00",
      z: "Africa/Casablanca",
      dur: { days: 1, hours: -1 },
    },
    {
      name: "casablanca_2025_ramadan_switches_cross_month",
      iso: "2025-02-22T02:30:00",
      z: "Africa/Casablanca",
      dur: { months: 1, days: 15 },
    },
    // Pacific/Kwajalein 1993-08-20 skip day (Aug 21 skipped)
    {
      name: "kwajalein_1993_skip_aug20_p1d",
      iso: "1993-08-20T12:00:00",
      z: "Pacific/Kwajalein",
      dur: { days: 1 },
    },
    {
      name: "kwajalein_1993_skip_aug22_m1d",
      iso: "1993-08-22T12:00:00",
      z: "Pacific/Kwajalein",
      dur: { days: -1 },
    },
    {
      name: "kwajalein_1993_skip_jul21_p1m",
      iso: "1993-07-21T12:00:00",
      z: "Pacific/Kwajalein",
      dur: { months: 1 },
    },
    {
      name: "kwajalein_1993_skip_cross_year",
      iso: "1992-08-21T12:00:00",
      z: "Pacific/Kwajalein",
      dur: { years: 1 },
    },
    {
      name: "kwajalein_1993_skip_mixed",
      iso: "1993-08-20T12:00:00",
      z: "Pacific/Kwajalein",
      dur: { days: 1, hours: -3 },
    },
    {
      name: "kwajalein_1993_skip_edge_1ms",
      iso: "1993-08-20T23:59:59.999",
      z: "Pacific/Kwajalein",
      dur: { milliseconds: 1 },
    },
  ];

  // Expanded general randomized pool covering Northern + all 9 Southern Hemisphere representative zones
  const calZones = [
    "UTC",
    "America/New_York",
    "Europe/London",
    "America/Havana",
    "Australia/Lord_Howe",
    "Pacific/Chatham",
    "America/Santiago",
    "Pacific/Auckland",
    "America/Sao_Paulo",
    "Antarctica/Troll",
    "Pacific/Apia",
    "Australia/Sydney",
    "America/Asuncion",
  ];
  for (let i = 0; i < trials; i++) {
    const z = rng.pick(calZones);
    const y = rng.int(2018, 2028);
    const m = rng.int(1, 12);
    const d = rng.pick([1, 15, 28, 29, 30, 31]);
    const safeDay = Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate());
    const h = rng.int(0, 23);
    const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(
      safeDay
    ).padStart(2, "0")}T${String(h).padStart(2, "0")}:15:00`;
    const dur = {};
    if (rng.next() < 0.5) dur.years = rng.int(-3, 3);
    if (rng.next() < 0.7) dur.months = rng.int(-15, 15);
    if (rng.next() < 0.5) dur.weeks = rng.int(-4, 4);
    if (rng.next() < 0.7) dur.days = rng.int(-35, 35);
    if (rng.next() < 0.4) dur.hours = rng.int(-12, 12);
    if (Object.keys(dur).length === 0) dur.months = 1;
    calendarCases.push({ name: `fuzz_cal_${i}`, iso, z, dur });
  }

  // Dedicated transition-day + Southern Hemisphere seasonal + Historical rule-change fuzzer
  // Uses an isolated deterministic PRNG derived from `seed` so Suites 4 & 5 RNG streams are untouched.
  const tzRng = createRng(((seed ?? 20261128) ^ 0x517cc1b7) >>> 0);
  const southernZones = [
    "Australia/Lord_Howe",
    "Pacific/Chatham",
    "America/Santiago",
    "Pacific/Auckland",
    "America/Sao_Paulo",
    "Antarctica/Troll",
    "Pacific/Apia",
    "Australia/Sydney",
    "America/Asuncion",
  ];
  const transitionAnchors = [
    // DST transition days (midnight, 00:01, non-hour, standard)
    ["America/Havana", 2024, 3, 10],
    ["America/Havana", 2024, 11, 3],
    ["America/Sao_Paulo", 2018, 11, 4],
    ["America/Sao_Paulo", 2019, 2, 16],
    ["America/Asuncion", 2024, 3, 23],
    ["America/Asuncion", 2024, 10, 6],
    ["America/Moncton", 1995, 4, 2],
    ["America/Moncton", 1995, 10, 29],
    ["America/St_Johns", 1988, 4, 3],
    ["America/St_Johns", 1988, 10, 30],
    ["America/St_Johns", 2009, 3, 8],
    ["America/St_Johns", 2009, 11, 1],
    ["Australia/Lord_Howe", 2024, 4, 7],
    ["Australia/Lord_Howe", 2024, 10, 6],
    ["Pacific/Chatham", 2024, 4, 7],
    ["Pacific/Chatham", 2024, 9, 29],
    ["America/New_York", 2024, 3, 10],
    ["America/New_York", 2024, 11, 3],
    ["Europe/London", 2024, 3, 31],
    ["Europe/London", 2024, 10, 27],
    // Southern hemisphere seasonal transitions
    ["America/Santiago", 2024, 4, 6],
    ["America/Santiago", 2024, 9, 8],
    ["Pacific/Auckland", 2024, 4, 7],
    ["Pacific/Auckland", 2024, 9, 29],
    ["Antarctica/Troll", 2024, 3, 31],
    ["Antarctica/Troll", 2024, 10, 27],
    ["Pacific/Apia", 2020, 4, 5],
    ["Pacific/Apia", 2020, 9, 27],
    ["Australia/Sydney", 2024, 4, 7],
    ["Australia/Sydney", 2024, 10, 6],
    // Historical rule-change anchors
    ["America/Anchorage", 1867, 10, 18],
    ["Pacific/Apia", 2011, 12, 30],
    ["Pacific/Apia", 1892, 7, 4],
    ["Africa/Monrovia", 1972, 1, 7],
    ["America/Toronto", 1919, 3, 30],
    ["Europe/Moscow", 2011, 3, 27],
    ["Europe/Moscow", 2014, 10, 26],
    ["Africa/Casablanca", 2024, 3, 10],
    ["Africa/Casablanca", 2024, 4, 14],
    ["Pacific/Kwajalein", 1993, 8, 21],
  ];
  for (let i = 0; i < trials; i++) {
    let z, y, m, d, h, min, sec;
    if (tzRng.next() < 0.65) {
      // Anchor directly around DST transition / historical rule-change day (+/- 2 days)
      const [az, ay, am, ad] = tzRng.pick(transitionAnchors);
      const pd = Temporal.PlainDate.from({ year: ay, month: am, day: ad }).add({
        days: tzRng.int(-2, 2),
      });
      z = az;
      y = pd.year;
      m = pd.month;
      d = pd.day;
      h = tzRng.pick([0, 1, 2, 3, 12, 14, 22, 23]);
      min = tzRng.pick([0, 1, 15, 30, 44, 45, 59]);
      sec = tzRng.pick([0, 30, 36, 59]);
    } else {
      // Southern Hemisphere seasonal sweep: Mar/Apr autumn fall-back & Sep/Oct/Nov spring-forward (+ Feb for Sao Paulo)
      z = tzRng.pick(southernZones);
      y = tzRng.int(2018, 2026);
      m = tzRng.pick([2, 3, 4, 9, 10, 11]);
      const maxD = new Date(Date.UTC(y, m, 0)).getUTCDate();
      d = tzRng.int(1, maxD);
      h = tzRng.pick([0, 1, 2, 3, 12, 23]);
      min = tzRng.pick([0, 15, 30, 45]);
      sec = 0;
    }
    const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(
      2,
      "0"
    )}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(
      2,
      "0"
    )}`;
    const dur = {};
    const mode = tzRng.int(0, 3);
    if (mode === 0) {
      // Tight transition-crossing days/hours/minutes (same-sign or mixed-sign)
      dur.days = tzRng.pick([-2, -1, 0, 1, 2]);
      if (tzRng.next() < 0.7) dur.hours = tzRng.pick([-24, -2, -1, 1, 2, 24]);
      if (tzRng.next() < 0.5) dur.minutes = tzRng.pick([-45, -30, -15, 15, 30, 45]);
      if (tzRng.next() < 0.3) dur.seconds = tzRng.pick([-30, 30]);
    } else if (mode === 1) {
      // Cross-month / cross-year calendar jumps
      if (tzRng.next() < 0.5) dur.years = tzRng.int(-2, 2);
      if (tzRng.next() < 0.3) dur.quarters = tzRng.int(-2, 2);
      dur.months = tzRng.int(-13, 13);
      if (tzRng.next() < 0.6) dur.days = tzRng.int(-5, 5);
    } else if (mode === 2) {
      // Mixed-sign calendar + time stress
      dur.months = tzRng.pick([-2, -1, 1, 2]);
      dur.days = -Math.sign(dur.months) * tzRng.int(1, 3);
      if (tzRng.next() < 0.7) dur.hours = tzRng.pick([-24, -2, -1, 1, 2, 24]);
    } else {
      // Pure time boundary steps (ms / sec / min / hr)
      if (tzRng.next() < 0.5) dur.hours = tzRng.int(-25, 25);
      if (tzRng.next() < 0.5) dur.minutes = tzRng.int(-60, 60);
      if (tzRng.next() < 0.5) dur.seconds = tzRng.int(-60, 60);
      if (tzRng.next() < 0.5) dur.milliseconds = tzRng.pick([-1000, -1, 1, 500, 1000]);
    }
    if (Object.values(dur).every((v) => !v)) dur.days = 1;
    calendarCases.push({ name: `fuzz_tz_${i}`, iso, z, dur });
  }

  function wallMatchesTemporal(lux, tmp) {
    return (
      lux.year === tmp.year &&
      lux.month === tmp.month &&
      lux.day === tmp.day &&
      lux.hour === tmp.hour &&
      lux.minute === tmp.minute &&
      lux.second === tmp.second &&
      lux.millisecond === tmp.millisecond
    );
  }

  function resolveTemporalCalendarStep(
    zdt,
    z,
    totalMonths,
    totalDays,
    totalTimeMs,
    disambiguation
  ) {
    let ref = zdt;
    let isGenuineFold = false;
    if (totalMonths !== 0 || totalDays !== 0) {
      const pd = zdt.toPlainDate().add({ months: totalMonths }).add({ days: totalDays });
      const pdt = pd.toPlainDateTime(zdt.toPlainTime());
      if (disambiguation === "probe-later") {
        const earlier = pdt.toZonedDateTime(z, { disambiguation: "earlier" });
        const later = pdt.toZonedDateTime(z, { disambiguation: "later" });
        isGenuineFold =
          earlier.epochNanoseconds !== later.epochNanoseconds &&
          earlier.year === pdt.year &&
          earlier.month === pdt.month &&
          earlier.day === pdt.day &&
          earlier.hour === pdt.hour &&
          earlier.minute === pdt.minute &&
          earlier.second === pdt.second &&
          later.year === pdt.year &&
          later.month === pdt.month &&
          later.day === pdt.day &&
          later.hour === pdt.hour &&
          later.minute === pdt.minute &&
          later.second === pdt.second;
        ref = later;
      } else {
        ref = pdt.toZonedDateTime(z, { disambiguation });
      }
    }
    if (totalTimeMs !== 0) {
      ref = ref.add({ milliseconds: totalTimeMs });
    }
    return { ref, isGenuineFold };
  }

  for (const tc of calendarCases) {
    collector.check(S, 2);
    let dt;
    if (tc.disambiguation) {
      const startMs = Temporal.PlainDateTime.from(tc.iso).toZonedDateTime(tc.z, {
        disambiguation: tc.disambiguation,
      }).epochMilliseconds;
      dt = DateTime.fromMillis(startMs, { zone: tc.z });
    } else {
      dt = DateTime.fromISO(tc.iso, { zone: tc.z });
    }
    const zdt = Temporal.Instant.fromEpochMilliseconds(dt.toMillis()).toZonedDateTimeISO(tc.z);
    const durInstance = Duration.fromObject(tc.dur);
    const signs = getSignSet(tc.dur);
    const useDirectTemporal = signs.size <= 1 && !tc.dur.quarters;

    for (const [op, sign, tmpMethod] of [
      ["plus", 1, "add"],
      ["minus", -1, "subtract"],
    ]) {
      const lux = dt[op](durInstance);
      const totalMonths =
        sign * ((tc.dur.years || 0) * 12 + (tc.dur.quarters || 0) * 3 + (tc.dur.months || 0));
      const totalDays = sign * ((tc.dur.weeks || 0) * 7 + (tc.dur.days || 0));
      const totalTimeMs =
        sign *
        ((tc.dur.hours || 0) * 3600_000 +
          (tc.dur.minutes || 0) * 60_000 +
          (tc.dur.seconds || 0) * 1000 +
          (tc.dur.milliseconds || 0));

      const tmp = useDirectTemporal
        ? zdt[tmpMethod](tc.dur)
        : resolveTemporalCalendarStep(zdt, tc.z, totalMonths, totalDays, totalTimeMs, "compatible")
            .ref;

      const msMatch = lux.isValid && lux.toMillis() === tmp.epochMilliseconds;
      const wallMatch = lux.isValid && wallMatchesTemporal(lux, tmp);
      const offsetMatch =
        lux.isValid && Math.abs(lux.offset - tmp.offsetNanoseconds / 60e9) <= 1e-9;

      if (!msMatch || !wallMatch || !offsetMatch) {
        // Strict root-cause predicate for documented fold disambiguation (ZERO catch-all):
        // Only exempt when (1) calendar part is non-zero, (2) intermediate calendar wall time is a
        // genuine Temporal fold, and (3) Luxon matches Temporal's `later` fold resolution to the exact ms & wall clock.
        const hasCal = totalMonths !== 0 || totalDays !== 0;
        let isExactDocumentedFold = false;
        if (lux.isValid && hasCal) {
          const probe = resolveTemporalCalendarStep(
            zdt,
            tc.z,
            totalMonths,
            totalDays,
            totalTimeMs,
            "probe-later"
          );
          if (
            probe.isGenuineFold &&
            lux.toMillis() === probe.ref.epochMilliseconds &&
            wallMatchesTemporal(lux, probe.ref) &&
            Math.abs(lux.offset - probe.ref.offsetNanoseconds / 60e9) <= 1e-9
          ) {
            isExactDocumentedFold = true;
          }
        }

        if (isExactDocumentedFold) {
          collector.record("calendar_plus_fold_disambiguation", {
            severity: "INFO",
            method: `DateTime#${op}`,
            summary: "Documented DST fold disambiguation on calendar math",
            example: {
              case: tc.name,
              zone: tc.z,
              start: dt.toISO(),
              dur: tc.dur,
              luxon: lux.toISO(),
              temporal: tmp.toString(),
            },
          });
        } else if (useDirectTemporal) {
          collector.record(`calendar_${op}_differs_from_temporal`, {
            severity: "P0",
            method: `DateTime#${op}`,
            summary: `DateTime#${op}(dur) disagrees with Temporal.ZonedDateTime.${tmpMethod}(dur)`,
            example: {
              case: tc.name,
              zone: tc.z,
              start: dt.toISO(),
              dur: tc.dur,
              luxon: lux.isValid ? lux.toISO() : `Invalid(${lux.invalidReason})`,
              luxonMs: lux.toMillis(),
              temporal: tmp.toString(),
              temporalMs: tmp.epochMilliseconds,
            },
          });
        } else {
          collector.record(`calendar_${op}_mixed_sign_differs_from_temporal`, {
            severity: "P1",
            method: `DateTime#${op}`,
            summary: `Mixed-sign calendar DateTime#${op} disagreed with combined PlainDate/ZonedDateTime Temporal arithmetic`,
            example: {
              case: tc.name,
              zone: tc.z,
              start: dt.toISO(),
              dur: tc.dur,
              luxon: lux.isValid ? lux.toISO() : `Invalid(${lux.invalidReason})`,
              luxonMs: lux.toMillis(),
              temporal: tmp.toString(),
              temporalMs: tmp.epochMilliseconds,
            },
          });
        }
      }
    }
  }
}

// ============================================================================
// SUITE 4: ISO Roundtrip & Temporal.Duration Interop
// ============================================================================
function runSuiteISOAndTemporal({ Duration, collector, rng, trials }) {
  const S = "iso_roundtrip_and_temporal";

  const isoCases = [
    { name: "zero", obj: {} },
    {
      name: "standard_all",
      obj: {
        years: 1,
        months: 2,
        weeks: 1,
        days: 3,
        hours: 4,
        minutes: 5,
        seconds: 6,
        milliseconds: 7,
      },
    },
    {
      name: "neg_all",
      obj: { years: -1, months: -2, days: -3, hours: -4, seconds: -6, milliseconds: -500 },
    },
    { name: "mixed_sign", obj: { years: 3, seconds: -45 }, luxonExtension: true },
    { name: "huge_1e15_sec", obj: { seconds: 1e15 } },
    { name: "huge_max_safe_int_sec", obj: { seconds: Number.MAX_SAFE_INTEGER } },
    { name: "huge_1e20_years", obj: { years: 1e20 } },
    { name: "huge_1e21_years", obj: { years: 1e21 } },
    { name: "huge_1e21_days", obj: { days: 1e21 } },
    { name: "huge_neg_1e21_hours", obj: { hours: -1e21 } },
    { name: "huge_1e25_seconds", obj: { seconds: 1e25 } },
    { name: "huge_1e305_seconds", obj: { seconds: 1e305 } },
    { name: "huge_1e306_seconds_roundTo_overflow", obj: { seconds: 1e306 } },
    { name: "huge_neg_1e306_seconds_roundTo_overflow", obj: { seconds: -1e306 } },
    { name: "tiny_1e_neg7_years", obj: { years: 1e-7 }, luxonExtension: true },
    { name: "tiny_1e_neg15_hours", obj: { hours: 1e-15 }, luxonExtension: true },
    { name: "tiny_1e_neg21_years", obj: { years: 1e-21 }, luxonExtension: true },
    { name: "tiny_neg_1e_neg22_days", obj: { days: -1e-22 }, luxonExtension: true },
    { name: "fuzz4_quarters_neg_1e5", obj: { quarters: -0.00001 }, luxonExtension: true },
    { name: "canceling_sec_ms", obj: { seconds: 1, milliseconds: -1000 } },
    {
      name: "canceling_months_quarters_longterm",
      obj: { months: 3, quarters: -1 },
      opts: { conversionAccuracy: "longterm" },
    },
    { name: "sub_ms_only", obj: { milliseconds: 0.4 } },
    { name: "frac_sec_ms_round", obj: { seconds: 17, milliseconds: -548 } },
    { name: "neg_zero_sec", obj: { seconds: -0 } },
  ];

  for (let i = 0; i < trials; i++) {
    const chosen = rng.sampleSubset(ALL_SHIFT_UNITS, 1, 5);
    const sign = rng.pick([1, -1]);
    const obj = {};
    for (const u of chosen) obj[u] = sign * rng.int(1, 500);
    isoCases.push({ name: `fuzz_iso_${i}`, obj });
  }

  for (const tc of isoCases) {
    collector.check(S, 3);
    const d = Duration.fromObject(tc.obj, tc.opts || {});
    const iso = d.toISO();

    if (typeof iso !== "string") {
      collector.record("toISO_valid_returned_non_string", {
        severity: "P0",
        method: "Duration#toISO",
        summary: "Valid Duration#toISO() returned a non-string value",
        example: { case: tc.name, input: tc.obj, iso },
      });
      continue;
    }

    // Check Infinity overflow (strict predicate: only seconds >= 1e306 yielding PT[+-]InfinityS is tracked!)
    if (iso.includes("Infinity")) {
      const isSecondsOverflow =
        Math.abs(tc.obj.seconds || 0) >= 1e306 && (iso === "PTInfinityS" || iso === "PT-InfinityS");
      collector.record(
        isSecondsOverflow ? "toISO_seconds_roundTo_overflow_infinity" : "toISO_unexpected_infinity",
        {
          severity: "P1",
          method: "Duration#toISO",
          summary: "Duration#toISO() overflowed to Infinity",
          example: { case: tc.name, input: tc.obj, iso },
        }
      );
      continue;
    }

    // Check scientific notation (strict predicate: only magnitudes >= 1e21 are tracked!)
    if (/[eE]/.test(iso)) {
      const hasGe1e21 = Object.values(tc.obj).some((v) => Math.abs(v) >= 1e21);
      collector.record(
        hasGe1e21
          ? "toISO_emits_scientific_notation_ge_1e21"
          : "toISO_unexpected_scientific_notation",
        {
          severity: "P1",
          method: "Duration#toISO",
          summary: "Duration#toISO() emitted scientific notation",
          example: {
            case: tc.name,
            input: tc.obj,
            iso,
            fromISOValid: Duration.fromISO(iso).isValid,
          },
        }
      );
      continue;
    }

    const parsed = Duration.fromISO(iso, tc.opts || {});
    if (!parsed.isValid) {
      const has21PlusDigits = /\d{21,}/.test(iso);
      collector.record(
        has21PlusDigits
          ? "fromISO_rejects_21plus_digit_toISO_output"
          : "toISO_fromISO_roundtrip_unexpected_invalid",
        {
          severity: "P1",
          method: "Duration#toISO/fromISO",
          summary: "Duration#toISO() output failed to parse back via Duration.fromISO()",
          example: { case: tc.name, input: tc.obj, iso, invalidReason: parsed.invalidReason },
        }
      );
      continue;
    }

    // Check negative-zero string like "P-0D" (strict predicate: tiny negative < 1e-20)
    if (/-0(?=[YMWDHS])/.test(iso)) {
      const hasTinyNeg = Object.values(tc.obj).some((v) => v < 0 && Math.abs(v) < 1e-20);
      collector.record(
        hasTinyNeg
          ? "toISO_tiny_negative_emits_negative_zero_string"
          : "toISO_unexpected_negative_zero_string",
        {
          severity: "P2",
          method: "Duration#toISO",
          summary: "Duration#toISO() emitted '-0' unit string",
          example: { case: tc.name, input: tc.obj, iso },
        }
      );
    }

    // Value fidelity check (explicitly guard NaN / Infinity and handle huge-unit toMillis() overflow)
    const isSubMs = Object.entries(tc.obj).some(
      ([k, v]) => (k === "milliseconds" && !Number.isInteger(v)) || (v !== 0 && Math.abs(v) < 1e-18)
    );
    if (!isSubMs) {
      const mBefore = d.toMillis();
      const mAfter = parsed.toMillis();
      const hasCasualQuarters =
        tc.obj.quarters !== undefined &&
        tc.obj.quarters !== 0 &&
        d.conversionAccuracy !== "longterm";
      let valueMismatch = false;
      if (Number.isFinite(mBefore) && !hasCasualQuarters) {
        const tol = 1e-3 * Math.max(1, Math.abs(mBefore));
        valueMismatch = !Number.isFinite(mAfter) || Math.abs(mAfter - mBefore) > tol;
      } else {
        const canonBefore = canonicalIsoUnits(d.toObject());
        const canonAfter = canonicalIsoUnits(parsed.toObject());
        valueMismatch = !objApproxEqual(canonBefore, canonAfter, 1e-6);
      }
      if (valueMismatch) {
        collector.record("toISO_fromISO_roundtrip_value_loss", {
          severity: "P1",
          method: "Duration#toISO/fromISO",
          summary: "Duration#toISO -> Duration.fromISO roundtrip lost magnitude",
          example: {
            case: tc.name,
            input: tc.obj,
            iso,
            parsed: parsed.toObject(),
            mBefore,
            mAfter,
          },
        });
      }
    }

    // Temporal.Duration.from interop on single-sign all-negative ISO strings
    if (!tc.luxonExtension && Math.abs(d.toMillis()) < 1e15) {
      const signs = getSignSet(tc.obj);
      if (signs.size === 1 && signs.has(-1)) {
        let temporalAccepted = true;
        try {
          Temporal.Duration.from(iso);
        } catch {
          temporalAccepted = false;
        }
        if (!temporalAccepted) {
          collector.record("toISO_per_unit_minus_vs_temporal_leading_minus", {
            severity: "INFO",
            method: "Duration#toISO",
            summary: "Documented per-unit minus syntax vs Temporal leading minus",
            example: { input: tc.obj, luxonISO: iso },
          });
        }
      }
    }
  }

  // 4B. Documented Luxon fromISO extensions vs Temporal.Duration.from
  for (const iso of ["-P-5Y-3M", "P-5Y-3M", "PT-54M32S", "P1.5Y"]) {
    collector.check(S);
    const d = Duration.fromISO(iso);
    let tmpOk = true;
    try {
      Temporal.Duration.from(iso);
    } catch {
      tmpOk = false;
    }
    if (d.isValid && !tmpOk) {
      collector.record("fromISO_per_unit_sign_and_fractional_calendar_extensions", {
        severity: "INFO",
        method: "Duration.fromISO",
        summary: "Documented per-unit sign & fractional calendar ISO extensions",
        example: { iso, luxon: d.toObject(), temporalAccepted: false },
      });
    }
  }

  // 4C. Malformed ISO strings, PT1.-5S, and 309-digit overflow (strict root-cause routing!)
  const KNOWN_EMPTY_OR_TRAILING_T = new Set(["P", "PT", "-P", "-PT", "P1Y2MT", "P1YT", "P1DT"]);
  const badIsoInputs = [
    "",
    "P",
    "PT",
    "-P",
    "-PT",
    "P1Y2MT",
    "P1YT",
    "P1DT",
    "PT1.-5S",
    `P${"9".repeat(309)}Y`,
    `PT${"9".repeat(309)}S`,
    "P1Y2W3M",
    null,
    undefined,
    123,
    {},
  ];

  for (const bad of badIsoInputs) {
    collector.check(S);
    let d = null;
    let err = null;
    try {
      d = Duration.fromISO(bad);
    } catch (e) {
      err = e;
    }
    if (err) {
      const isKnownPt1Neg5 = bad === "PT1.-5S" && /Invalid unit value NaN/.test(err.message || "");
      collector.record(
        isKnownPt1Neg5
          ? "fromISO_throws_on_malformed_sign_pt1_neg5s"
          : "fromISO_unexpected_throw_on_bad_input",
        {
          severity: "P1",
          method: "Duration.fromISO",
          summary: "Duration.fromISO threw on malformed input instead of returning Invalid",
          example: {
            input: typeof bad === "string" && bad.length > 40 ? `${bad.slice(0, 30)}...` : bad,
            error: `${err.constructor.name}: ${err.message}`,
          },
        }
      );
      continue;
    }
    if (d.isValid) {
      const isKnownEmptyT = typeof bad === "string" && KNOWN_EMPTY_OR_TRAILING_T.has(bad);
      collector.record(
        isKnownEmptyT
          ? "fromISO_accepts_empty_or_trailing_t"
          : "fromISO_accepts_malformed_iso_unexpected",
        {
          severity: "P1",
          method: "Duration.fromISO",
          summary: "Duration.fromISO accepted malformed ISO string as valid",
          example: { input: bad, parsed: d.toObject() },
        }
      );
    }
  }

  // 4D. toISOTime / fromISOTime boundaries
  const isoTimeCases = [
    { name: "zero", obj: { milliseconds: 0 }, expectValid: true },
    { name: "neg_zero", obj: { milliseconds: -0 }, expectValid: true },
    {
      name: "mid_day",
      obj: { hours: 11, minutes: 22, seconds: 33, milliseconds: 444 },
      expectValid: true,
    },
    {
      name: "max_valid_ms",
      obj: { hours: 23, minutes: 59, seconds: 59, milliseconds: 999 },
      expectValid: true,
    },
    {
      name: "frac_below_24h",
      obj: { hours: 23, minutes: 59, seconds: 59, milliseconds: 999.9 },
      expectValid: true,
    },
    { name: "exact_24h", obj: { hours: 24 }, expectValid: false },
    { name: "neg_1ms", obj: { milliseconds: -1 }, expectValid: false },
    { name: "invalid_dur", inv: true, expectValid: false },
  ];
  for (const tc of isoTimeCases) {
    collector.check(S);
    const d = tc.inv ? Duration.invalid("bad") : Duration.fromObject(tc.obj);
    const s = d.toISOTime();
    if (tc.expectValid) {
      if (typeof s !== "string") {
        collector.record("toISOTime_valid_returned_null", {
          severity: "P1",
          method: "Duration#toISOTime",
          summary: "Duration#toISOTime returned null for duration in [0, 24h)",
          example: { case: tc.name, input: tc.obj, result: s },
        });
      } else if (!Duration.fromISOTime(s).isValid) {
        collector.record("toISOTime_fromISOTime_roundtrip_failed", {
          severity: "P1",
          method: "Duration#toISOTime/fromISOTime",
          summary: "Duration#toISOTime output failed to parse via Duration.fromISOTime",
          example: { case: tc.name, isoTime: s },
        });
      }
    } else if (s !== null) {
      collector.record("toISOTime_out_of_range_not_null", {
        severity: "P1",
        method: "Duration#toISOTime",
        summary: "Duration#toISOTime did not return null for out-of-range/invalid duration",
        example: { case: tc.name, result: s },
      });
    }
  }
}

// ============================================================================
// SUITE 5: Arithmetic, Invalid Propagation, and API Guards
// ============================================================================
function runSuiteArithmeticAndAPI({ DateTime, Duration, collector, rng, trials }) {
  const S = "arithmetic_and_api";
  const dValid = Duration.fromObject({ hours: 2, minutes: 30 });
  const dInv = Duration.invalid("bad-rhs");
  const dInvL = Duration.invalid("bad-lhs");

  // 5A. valid.plus/minus(invalid) & invalid.plus/minus(valid)
  for (const op of ["plus", "minus"]) {
    collector.check(S, 2);
    let err = null;
    let res = null;
    try {
      res = dValid[op](dInv);
    } catch (e) {
      err = e;
    }
    if (err) {
      const isKnownTypeErr = err instanceof TypeError;
      collector.record(
        isKnownTypeErr
          ? `duration_${op}_invalid_rhs_throws`
          : `duration_${op}_invalid_rhs_unexpected_error`,
        {
          severity: "P0",
          method: `Duration#${op}`,
          summary: `valid.${op}(Duration.invalid(...)) threw instead of returning Invalid Duration`,
          example: {
            input: `Duration.fromObject({ hours: 2, minutes: 30 }).${op}(Duration.invalid("bad-rhs"))`,
            luxon: `${err.name}: ${err.message}`,
          },
        }
      );
    } else if (res.isValid || res.invalidReason !== "bad-rhs") {
      collector.record(`duration_${op}_invalid_rhs_wrong`, {
        severity: "P1",
        method: `Duration#${op}`,
        summary: `valid.${op}(invalid) did not preserve invalidReason`,
        example: { isValid: res.isValid, reason: res.invalidReason },
      });
    }

    const lhsRes = dInvL[op](dValid);
    if (lhsRes.isValid || lhsRes.invalidReason !== "bad-lhs") {
      collector.record(`duration_${op}_invalid_lhs_wrong`, {
        severity: "P1",
        method: `Duration#${op}`,
        summary: `invalid.${op}(valid) failed to preserve invalid receiver`,
        example: { isValid: lhsRes.isValid, reason: lhsRes.invalidReason },
      });
    }
  }

  // 5B. Infinity / NaN rejection & equals(null/undefined/plain-object)
  {
    collector.check(S, 3);
    try {
      const infDur = Duration.fromObject({ hours: Infinity });
      collector.record("fromObject_accepts_infinity", {
        severity: "P1",
        method: "Duration.fromObject",
        summary: "Duration.fromObject accepted Infinity",
        example: { toObject: infDur.toObject() },
      });
    } catch {
      // Expected
    }
    try {
      const nanMapped = dValid.mapUnits(() => NaN);
      collector.record("mapUnits_accepts_nan", {
        severity: "P1",
        method: "Duration#mapUnits",
        summary: "Duration#mapUnits accepted NaN",
        example: { toObject: nanMapped.toObject() },
      });
    } catch {
      // Expected
    }
    try {
      const infMapped = dValid.mapUnits(() => Infinity);
      collector.record("mapUnits_accepts_infinity", {
        severity: "P1",
        method: "Duration#mapUnits",
        summary: "Duration#mapUnits accepted Infinity",
        example: { toObject: infMapped.toObject() },
      });
    } catch {
      // Expected
    }

    const nonDurationCases = [
      ["null", null],
      ["undefined", undefined],
      ["{ hours: 2 }", { hours: 2 }],
      ["DateTime.utc(2024, 1, 1)", DateTime.utc(2024, 1, 1)],
      ["{ isValid: true }", { isValid: true }],
    ];
    for (const [label, badOther] of nonDurationCases) {
      collector.check(S);
      try {
        const eq = dValid.equals(badOther);
        if (eq !== false) {
          collector.record("equals_non_duration_not_false", {
            severity: "P1",
            method: "Duration#equals",
            summary: "Duration#equals(nonDuration) did not return false",
            example: { arg: label, result: eq },
          });
        }
      } catch (err) {
        const isKnownNonDurationGuardBug =
          (badOther === null ||
            badOther === undefined ||
            (typeof badOther === "object" && badOther.isValid === true)) &&
          err instanceof TypeError;
        collector.record(
          isKnownNonDurationGuardBug
            ? "equals_throws_on_null_or_undefined"
            : "equals_unexpected_throw",
          {
            severity: "P2",
            method: "Duration#equals",
            summary:
              "Duration#equals threw TypeError on null/undefined or non-Duration with isValid=true",
            example: { arg: label, error: `${err.name}: ${err.message}` },
          }
        );
      }
    }
  }

  // 5C. Algebraic identities: commutativity, inverse, double-negation, minus === plus(negate)
  for (let i = 0; i < Math.floor(trials / 2); i++) {
    collector.check(S, 4);
    const u1 = rng.sampleSubset(ORDERED_UNITS, 1, 4);
    const u2 = rng.sampleSubset(ORDERED_UNITS, 1, 4);
    const o1 = {};
    const o2 = {};
    for (const u of u1) o1[u] = rng.int(-50, 50);
    for (const u of u2) o2[u] = rng.int(-50, 50);
    const a = Duration.fromObject(o1);
    const b = Duration.fromObject(o2);

    if (!a.plus(b).equals(b.plus(a))) {
      collector.record("plus_not_commutative", {
        severity: "P0",
        method: "Duration#plus",
        summary: "Duration#plus is not commutative",
        example: { a: o1, b: o2 },
      });
    }
    if (!a.plus(b).minus(b).equals(a)) {
      collector.record("plus_minus_not_inverse", {
        severity: "P0",
        method: "Duration#plus/minus",
        summary: "a.plus(b).minus(b) does not equal a",
        example: { a: o1, b: o2 },
      });
    }
    if (!a.negate().negate().equals(a)) {
      collector.record("double_negate_mismatch", {
        severity: "P0",
        method: "Duration#negate",
        summary: "a.negate().negate() does not equal a",
        example: { a: o1 },
      });
    }
    if (!a.minus(b).equals(a.plus(b.negate()))) {
      collector.record("minus_differs_from_plus_negate", {
        severity: "P0",
        method: "Duration#minus",
        summary: "a.minus(b) disagrees with a.plus(b.negate())",
        example: { a: o1, b: o2 },
      });
    }
  }

  // 5D. Documented behavior: equals() ignores conversionAccuracy/matrix
  {
    collector.check(S);
    const c = Duration.fromObject({ years: 1 }, { conversionAccuracy: "casual" });
    const l = Duration.fromObject({ years: 1 }, { conversionAccuracy: "longterm" });
    if (c.equals(l)) {
      collector.record("equals_ignores_conversionAccuracy_and_matrix", {
        severity: "INFO",
        method: "Duration#equals",
        summary: "Duration#equals compares unit values and loc only",
        example: { casualDays: c.as("days"), longtermDays: l.as("days"), equals: true },
      });
    }
  }
}

// ============================================================================
// Text Formatter & CLI Entrypoint
// ============================================================================
function printTextReport(report, { strict, failOnBugs, showKnown }) {
  const { env, summary } = report;
  console.log("========================================================================");
  console.log(" Luxon Duration Independent Reference Oracle Report");
  console.log("========================================================================");
  console.log(
    `Environment : Node ${env.node} | ICU ${env.icu} | target=${env.target} | seed=${env.seed} | trials=${env.trials}`
  );
  console.log(
    `Checks      : ${summary.totalChecks.toLocaleString()} total in ${
      summary.elapsedMs
    }ms (${Object.entries(summary.checksBySuite)
      .map(([k, v]) => `${k}=${v.toLocaleString()}`)
      .join(", ")})`
  );
  console.log(
    `Result      : unexpected=${summary.unexpectedGroupCount} (${summary.unexpectedTotalCount} hits) | ` +
      `tracked-bugs=${summary.trackedBugGroupCount} (${summary.trackedBugTotalCount} hits) | ` +
      `documented=${summary.documentedGroupCount} (${summary.documentedTotalCount} hits)`
  );

  if (report.unexpected.length > 0) {
    console.log("\n[UNEXPECTED FINDINGS — GATE FAILURE]");
    for (const g of report.unexpected) {
      console.log(`- [${g.severity}] ${g.id} (${g.method}, count=${g.count}): ${g.summary}`);
      console.log(`    MinRepro: ${JSON.stringify(g.examples[0])}`);
    }
  }

  if (report.trackedBugs.length > 0) {
    const header = strict
      ? "\n[TRACKED DURATION BUGS — STRICT MODE FAILURE]"
      : "\n[TRACKED DURATION BUGS (exempt in default gate; fail under --strict)]";
    console.log(header);
    const batches = Object.keys(summary.trackedByBatch).sort();
    for (const batch of batches) {
      const items = report.trackedBugs.filter((g) => (g.plannedBatch || "Unscheduled") === batch);
      console.log(`  --- ${batch} (${items.length} tracked) ---`);
      for (const g of items) {
        console.log(`  - [${g.severity}] ${g.id} (${g.method}, count=${g.count}): ${g.summary}`);
        if (strict || failOnBugs.has(g.id) || failOnBugs.has(batch)) {
          console.log(`      MinRepro: ${JSON.stringify(g.examples[0])}`);
        }
      }
    }
  }

  if (showKnown && report.documentedSemantics.length > 0) {
    console.log("\n[DOCUMENTED / INTENTIONAL DURATION SEMANTICS]");
    for (const g of report.documentedSemantics) {
      console.log(`- [${g.severity}] ${g.id} (${g.method}, count=${g.count}): ${g.summary}`);
      if (g.docRef) console.log(`    DocRef: ${g.docRef}`);
    }
  }
}

function shouldFailGate(report, { strict, failOnBugs }) {
  if (report.summary.unexpectedGroupCount > 0) return true;
  if (strict && report.summary.trackedBugGroupCount > 0) return true;
  if (failOnBugs.size > 0) {
    for (const g of report.trackedBugs) {
      if (failOnBugs.has(g.id) || (g.plannedBatch && failOnBugs.has(g.plannedBatch))) {
        return true;
      }
    }
  }
  return false;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  const report = await runDurationOracle({
    target: opts.target,
    seed: opts.seed,
    trials: opts.trials,
  });

  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(report, null, 2), "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printTextReport(report, opts);
  }

  process.exit(shouldFailGate(report, opts) ? 1 : 0);
}
