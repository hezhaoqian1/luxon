#!/usr/bin/env node
/**
 * Independent Mathematical Reference Oracle for Luxon Interval.
 *
 * Differentially verifies Luxon's Interval API against:
 *   1. An independent half-open [s, e) epoch-ms set-algebra engine using
 *      coordinate compression / elementary-cell decomposition (zero shared
 *      algorithmic code with Luxon).
 *   2. Native Node Temporal (`Temporal.Instant` / `Temporal.ZonedDateTime`)
 *      calendar-unit counting and ISO 8601 interval parsing references.
 *
 * Methods audited:
 *   merge, xor, union, intersection, difference,
 *   splitBy, splitAt, divideEqually,
 *   overlaps, abutsStart, abutsEnd, engulfs, contains,
 *   isEmpty, isBefore, isAfter, mapEndpoints, lastDateTime,
 *   count, fromISO
 *
 * Usage:
 *   node lab/interval-oracle.mjs [options]
 *
 * Options:
 *   --target=src|build        Import ../src/luxon.js or ../build/es6/luxon.mjs (default: src)
 *   --seed=<int>              Deterministic PRNG seed (default: 20261128)
 *   --trials=<int>            Randomized fuzz trial count per suite, >= 10 (default: 400)
 *   --strict                  Ignore TRACKED_INTERVAL_BUGS exemptions; fail (exit 1) if any tracked bug triggers
 *   --fail-on-bug=ID1,ID2     Fail (exit 1) if any specified tracked bug ID or planned commit (e.g. Commit#16) triggers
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
const REPO_ROOT = path.resolve(__dirname, "..");

// ============================================================================
// Policy Registries: Documented Semantics vs Tracked Open Bugs
// ============================================================================

/**
 * Documented / upstream-tested intentional Interval semantics and Luxon core
 * conventions. Always permitted by the CI gate (even under `--strict`).
 */
export const DOCUMENTED_INTERVAL_SEMANTICS = Object.freeze({
  // --- 3 documented Interval semantics ---
  engulfs_empty_uses_endpoint_bounds: {
    status: "documented-intentional",
    method: "Interval#engulfs",
    docRef: "src/interval.js:689-697 (JSDoc L690); test/interval/many.test.js:220-236",
    reason:
      "engulfs() checks endpoint bounds (this.s <= other.s && this.e >= other.e), so an external empty interval [t,t) outside [s,e] returns false rather than pure set inclusion (∅ ⊆ A). Note: JSDoc L690 ('intersect ... is equal to the other Interval') holds strictly for non-empty intervals.",
  },
  xor_unique_coverage_vs_parity_xor: {
    status: "documented-intentional",
    method: "Interval.xor",
    docRef:
      "src/interval.js:785-820 (JSDoc L785-789); test/interval/many.test.js:158-167 (esp. L164)",
    reason:
      "Luxon defines Interval.xor as spans covered by EXACTLY ONE input interval (count === 1), not n-ary boolean parity symmetric difference (count % 2 === 1).",
  },
  merge_preserves_isolated_empty_interval: {
    status: "documented-intentional",
    method: "Interval.merge",
    docRef: "src/interval.js:754-783 (JSDoc L754-762); test/interval/many.test.js:93-111",
    reason:
      "Interval.merge preserves an isolated empty interval [t,t) that neither overlaps nor abuts any non-empty interval rather than discarding empty intervals as ∅.",
  },
  // --- 2 inherited DateTime floating-point millisecond behaviors (non-blocking P2 notes) ---
  divideEqually_fractional_ms_timestamps: {
    status: "documented-intentional",
    method: "Interval#divideEqually",
    docRef:
      "src/interval.js:626-657 (JSDoc L626-630); src/datetime.js:191-226 (L220); test/interval/many.test.js:399-403",
    reason:
      "divideEqually(n) computes partMs = (+this.e - +this.s) / n and steps via DateTime#plus({ milliseconds: fracMs + partMs * i }), which adds fractional milliseconds directly without integer rounding, matching existing upstream tests (e.g. 7 min / 17).",
  },
  splitBy_sub_ms_produces_fractional_timestamps: {
    status: "documented-intentional",
    method: "Interval#splitBy",
    docRef: "src/interval.js:584-624 (JSDoc L584-589); src/datetime.js:191-226 (L220)",
    reason:
      "DateTime#plus preserves floating-point millisecond offsets (e.g. { milliseconds: 0.4 }), so sub-millisecond splitBy steps yield non-integer DateTime timestamps.",
  },
});

/**
 * Confirmed Interval bugs tracked for remediation.
 *
 * All 17 originally tracked Interval bugs across Commits #16 (10), #17 (3),
 * and #18 (4) have been fixed and permanently removed from this registry.
 * Both default mode and `--strict` now enforce 0 open Interval bugs.
 */
export const TRACKED_INTERVAL_BUGS = Object.freeze({});

export function lookupIntervalPolicy(id) {
  if (DOCUMENTED_INTERVAL_SEMANTICS[id]) {
    return DOCUMENTED_INTERVAL_SEMANTICS[id];
  }
  if (TRACKED_INTERVAL_BUGS[id]) {
    return {
      status: "tracked-open-bug",
      ...TRACKED_INTERVAL_BUGS[id],
    };
  }
  return null;
}

// ============================================================================
// CLI Argument Parsing (aligned with lab/run-diff.mjs)
// ============================================================================
const VALID_TARGETS = new Set(["src", "build"]);

function parseArgs(argv) {
  const opts = {
    target: "src",
    seed: 20261128,
    trials: 400,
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
        "Usage: node lab/interval-oracle.mjs [--target=src|build] [--seed=20261128] [--trials=400] [--strict] [--fail-on-bug=ID1,ID2] [--show-known] [--json] [--out=report.json]"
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
      const val = Number(raw);
      if (raw === "" || !Number.isInteger(val)) {
        console.error(`Invalid --seed value: "${raw}". Expected an integer.`);
        process.exit(2);
      }
      opts.seed = val;
    } else if (arg.startsWith("--trials=")) {
      const raw = arg.slice("--trials=".length);
      const val = Number(raw);
      if (raw === "" || !Number.isInteger(val) || val < 10) {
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
          "Invalid --fail-on-bug value: expected at least one non-empty bug ID or commit label."
        );
        process.exit(2);
      }
      for (const item of items) {
        opts.failOnBugs.add(item);
      }
    } else if (arg.startsWith("--out=")) {
      const val = arg.slice("--out=".length);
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
    shuffle(arr) {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

// ============================================================================
// Independent Half-Open Interval [s, e) Mathematical Reference Engine
// ============================================================================
function toRef(iv) {
  if (!iv || !iv.isLuxonInterval || !iv.isValid) {
    return { valid: false };
  }
  return { valid: true, s: iv.start.toMillis(), e: iv.end.toMillis() };
}

function toRefArray(arr) {
  return arr.map((iv) =>
    iv && iv.isValid ? [iv.start.toMillis(), iv.end.toMillis()] : ["INVALID"]
  );
}

function spansEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

function fmtSpans(spans) {
  return (
    "[" + spans.map((x) => (x.length === 2 ? `[${x[0]},${x[1]})` : String(x))).join(", ") + "]"
  );
}

function fmtInterval(iv) {
  if (!iv || !iv.isLuxonInterval) return String(iv);
  if (!iv.isValid) return `Invalid(${iv.invalidReason})`;
  return `[${iv.start.toISO()} (${iv.start.zoneName}), ${iv.end.toISO()} (${iv.end.zoneName}))`;
}

// Elementary-cell decomposition: completely independent of Luxon's algorithms
function elementaryCells(validRefs) {
  const ptSet = new Set();
  for (const r of validRefs) {
    ptSet.add(r.s);
    ptSet.add(r.e);
  }
  const coords = Array.from(ptSet).sort((a, b) => a - b);
  const cells = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const lo = coords[i];
    const hi = coords[i + 1];
    let count = 0;
    for (const r of validRefs) {
      if (r.s <= lo && r.e >= hi) count++;
    }
    cells.push({ s: lo, e: hi, count });
  }
  return cells;
}

function coalesceCells(cells, pred) {
  const out = [];
  for (const c of cells) {
    if (!pred(c)) continue;
    if (out.length > 0 && out[out.length - 1][1] === c.s) {
      out[out.length - 1][1] = c.e;
    } else {
      out.push([c.s, c.e]);
    }
  }
  return out;
}

const Ref = {
  contains(r, tMs) {
    return r.valid && Number.isFinite(tMs) && tMs >= r.s && tMs < r.e;
  },
  isEmpty(r) {
    return r.valid && r.s === r.e;
  },
  isBefore(r, tMs) {
    return r.valid && Number.isFinite(tMs) && r.e <= tMs;
  },
  isAfter(r, tMs) {
    return r.valid && Number.isFinite(tMs) && r.s > tMs;
  },
  intersection(a, b) {
    if (!a.valid || !b.valid) return { valid: false };
    const s = Math.max(a.s, b.s);
    const e = Math.min(a.e, b.e);
    return s < e ? { valid: true, s, e } : null;
  },
  overlaps(a, b) {
    if (!a.valid || !b.valid) return false;
    return Math.max(a.s, b.s) < Math.min(a.e, b.e);
  },
  abutsStart(a, b) {
    return a.valid && b.valid && a.e === b.s;
  },
  abutsEnd(a, b) {
    return a.valid && b.valid && b.e === a.s;
  },
  engulfsEndpoints(a, b) {
    return a.valid && b.valid && a.s <= b.s && a.e >= b.e;
  },
  engulfsSetAlgebra(a, b) {
    if (!a.valid || !b.valid) return false;
    if (b.s === b.e) return true;
    return a.s <= b.s && a.e >= b.e;
  },
  unionBoundingHull(a, b) {
    if (!a.valid || !b.valid) return { valid: false };
    return { valid: true, s: Math.min(a.s, b.s), e: Math.max(a.e, b.e) };
  },
  mergePointSet(refs) {
    const valid = refs.filter((r) => r.valid && r.s < r.e);
    return coalesceCells(elementaryCells(valid), (c) => c.count >= 1);
  },
  mergeWithIsolatedEmpties(refs) {
    const nonEmpty = Ref.mergePointSet(refs);
    const empties = new Set();
    for (const r of refs) {
      if (r.valid && r.s === r.e) {
        const coveredOrAbutting = nonEmpty.some(([s, e]) => r.s >= s && r.s <= e);
        if (!coveredOrAbutting) empties.add(r.s);
      }
    }
    const combined = nonEmpty.slice();
    for (const t of empties) combined.push([t, t]);
    combined.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return combined;
  },
  xorUnique(refs) {
    const valid = refs.filter((r) => r.valid && r.s < r.e);
    return coalesceCells(elementaryCells(valid), (c) => c.count === 1);
  },
  xorParity(refs) {
    const valid = refs.filter((r) => r.valid && r.s < r.e);
    return coalesceCells(elementaryCells(valid), (c) => c.count % 2 === 1);
  },
  difference(base, subs) {
    if (!base.valid || base.s === base.e) return [];
    const validSubs = subs.filter((r) => r.valid && r.s < r.e);
    const all = [base, ...validSubs];
    const ptSet = new Set();
    for (const r of all) {
      ptSet.add(r.s);
      ptSet.add(r.e);
    }
    const coords = Array.from(ptSet).sort((a, b) => a - b);
    const cells = [];
    for (let i = 0; i < coords.length - 1; i++) {
      const lo = coords[i];
      const hi = coords[i + 1];
      const inBase = base.s <= lo && base.e >= hi;
      if (!inBase) continue;
      let inSub = false;
      for (const s of validSubs) {
        if (s.s <= lo && s.e >= hi) {
          inSub = true;
          break;
        }
      }
      if (!inSub) cells.push({ s: lo, e: hi, keep: true });
    }
    return coalesceCells(cells, (c) => c.keep);
  },
  splitAt(base, cutMsList) {
    if (!base.valid || base.s === base.e) return [];
    const cuts = Array.from(
      new Set(cutMsList.filter((t) => Number.isFinite(t) && t > base.s && t < base.e))
    ).sort((a, b) => a - b);
    const pts = [base.s, ...cuts, base.e];
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      out.push([pts[i], pts[i + 1]]);
    }
    return out;
  },
};

// ============================================================================
// Independent Temporal Reference for Interval#count
// ============================================================================
function toTemporalZoneId(luxonZoneName) {
  if (!luxonZoneName || luxonZoneName === "UTC" || luxonZoneName === "utc") return "UTC";
  const m = /^UTC([+-])(\d{1,2})(?::(\d{2}))?$/.exec(luxonZoneName);
  if (m) {
    const sign = m[1];
    const hh = m[2].padStart(2, "0");
    const mm = (m[3] || "00").padStart(2, "0");
    return `${sign}${hh}:${mm}`;
  }
  return luxonZoneName;
}

const ORACLE_DAY_MS = 86_400_000;
const ORACLE_MAX_DATE_MS = 8_640_000_000_000_000;
const CALENDAR_TRANSITION_PROBE_MS = 3 * ORACLE_DAY_MS;

function refCountWithTemporal(iv, unit, { firstDay = 1 } = {}) {
  if (!iv.isValid) return NaN;
  const sMs = iv.start.toMillis();
  const eMs = iv.end.toMillis();
  if (sMs === eMs) return 0;

  const firstTs = Math.floor(sMs);
  const lastTs = Math.max(firstTs, Math.ceil(eMs) - 1);

  if (unit === "milliseconds") return lastTs - firstTs + 1;
  if (unit === "seconds") return Math.floor(lastTs / 1000) - Math.floor(firstTs / 1000) + 1;

  const zId = toTemporalZoneId(iv.start.zoneName);
  const zFirst = Temporal.Instant.fromEpochMilliseconds(firstTs).toZonedDateTimeISO(zId);
  const zLast = Temporal.Instant.fromEpochMilliseconds(lastTs).toZonedDateTimeISO(zId);

  if (unit === "hours" || unit === "minutes") {
    const unitMs = unit === "hours" ? 3_600_000 : 60_000;
    let total = 0;
    let segStart = firstTs;
    let segOffsetMs = zFirst.offsetNanoseconds / 1_000_000;
    let cur = zFirst;
    while (true) {
      const tr = cur.getTimeZoneTransition("next");
      if (!tr || tr.epochMilliseconds > lastTs) break;
      const segEnd = tr.epochMilliseconds - 1;
      total +=
        Math.floor((segEnd + segOffsetMs) / unitMs) -
        Math.floor((segStart + segOffsetMs) / unitMs) +
        1;
      segStart = tr.epochMilliseconds;
      segOffsetMs = tr.offsetNanoseconds / 1_000_000;
      cur = tr;
    }
    total +=
      Math.floor((lastTs + segOffsetMs) / unitMs) -
      Math.floor((segStart + segOffsetMs) / unitMs) +
      1;
    return total;
  }

  // Calendar units (days/weeks/months/quarters/years): compute exact [minDate, maxDate]
  // hull of local dates touched across [firstTs, lastTs], probing transitions near both ends
  // (max IANA offset swing <= 26h < 3 days) so 00:01 AM fall-backs and 24h dateline rollbacks
  // are captured monotonically (A ⊂ B => [minDate(A), maxDate(A)] ⊆ [minDate(B), maxDate(B)]).
  let minDate = zFirst.toPlainDate();
  let maxDate = zLast.toPlainDate();
  if (Temporal.PlainDate.compare(maxDate, minDate) < 0) {
    [minDate, maxDate] = [maxDate, minDate];
  }

  const updateDateBounds = (z) => {
    const pd = z.toPlainDate();
    if (Temporal.PlainDate.compare(pd, minDate) < 0) minDate = pd;
    if (Temporal.PlainDate.compare(pd, maxDate) > 0) maxDate = pd;
  };

  const fwdLimit = Math.min(lastTs, firstTs + CALENDAR_TRANSITION_PROBE_MS);
  let curFwd = zFirst;
  while (true) {
    const tr = curFwd.getTimeZoneTransition("next");
    if (!tr || tr.epochMilliseconds > fwdLimit) break;
    updateDateBounds(tr);
    if (tr.epochMilliseconds - 1 >= firstTs) {
      updateDateBounds(
        Temporal.Instant.fromEpochMilliseconds(tr.epochMilliseconds - 1).toZonedDateTimeISO(zId)
      );
    }
    curFwd = tr;
  }

  const bwdLimit = Math.max(firstTs, lastTs - CALENDAR_TRANSITION_PROBE_MS);
  let curBwd =
    lastTs < ORACLE_MAX_DATE_MS
      ? Temporal.Instant.fromEpochMilliseconds(lastTs + 1).toZonedDateTimeISO(zId)
      : zLast;
  if (lastTs === ORACLE_MAX_DATE_MS && lastTs - 1 >= firstTs) {
    updateDateBounds(Temporal.Instant.fromEpochMilliseconds(lastTs - 1).toZonedDateTimeISO(zId));
  }
  while (true) {
    const tr = curBwd.getTimeZoneTransition("previous");
    if (!tr || tr.epochMilliseconds <= bwdLimit) break;
    if (tr.epochMilliseconds <= lastTs) {
      updateDateBounds(tr);
      if (tr.epochMilliseconds - 1 >= firstTs) {
        updateDateBounds(
          Temporal.Instant.fromEpochMilliseconds(tr.epochMilliseconds - 1).toZonedDateTimeISO(zId)
        );
      }
    }
    curBwd = tr;
  }

  switch (unit) {
    case "years":
      return maxDate.year - minDate.year + 1;
    case "quarters": {
      const q1 = minDate.year * 4 + Math.floor((minDate.month - 1) / 3);
      const q2 = maxDate.year * 4 + Math.floor((maxDate.month - 1) / 3);
      return q2 - q1 + 1;
    }
    case "months": {
      const m1 = minDate.year * 12 + (minDate.month - 1);
      const m2 = maxDate.year * 12 + (maxDate.month - 1);
      return m2 - m1 + 1;
    }
    case "weeks": {
      const w1 = minDate.subtract({ days: (minDate.dayOfWeek - firstDay + 7) % 7 });
      const w2 = maxDate.subtract({ days: (maxDate.dayOfWeek - firstDay + 7) % 7 });
      return Math.round(w2.since(w1, { largestUnit: "days" }).days / 7) + 1;
    }
    case "days": {
      // Exact visited local calendar days via native Temporal transition segments
      // (excludes skipped dateline days like Pacific/Apia 2011-12-30).
      const segments = [];
      let segStart = firstTs;
      let segOffsetMs = zFirst.offsetNanoseconds / 1_000_000;
      let cur = zFirst;
      while (true) {
        const tr = cur.getTimeZoneTransition("next");
        if (!tr || tr.epochMilliseconds > lastTs) break;
        const segEnd = tr.epochMilliseconds - 1;
        const dA = Math.floor((segStart + segOffsetMs) / ORACLE_DAY_MS);
        const dB = Math.floor((segEnd + segOffsetMs) / ORACLE_DAY_MS);
        segments.push([Math.min(dA, dB), Math.max(dA, dB)]);
        segStart = tr.epochMilliseconds;
        segOffsetMs = tr.offsetNanoseconds / 1_000_000;
        cur = tr;
      }
      const dA = Math.floor((segStart + segOffsetMs) / ORACLE_DAY_MS);
      const dB = Math.floor((lastTs + segOffsetMs) / ORACLE_DAY_MS);
      segments.push([Math.min(dA, dB), Math.max(dA, dB)]);
      segments.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let total = 0;
      let mStart = segments[0][0];
      let mEnd = segments[0][1];
      for (let i = 1; i < segments.length; i++) {
        if (segments[i][0] <= mEnd + 1) {
          if (segments[i][1] > mEnd) mEnd = segments[i][1];
        } else {
          total += mEnd - mStart + 1;
          mStart = segments[i][0];
          mEnd = segments[i][1];
        }
      }
      total += mEnd - mStart + 1;
      return total;
    }
    default:
      throw new Error(`Unsupported unit: ${unit}`);
  }
}

function intervalInvolvesOffsetTransitionOrFold(iv) {
  if (!iv.isValid) return false;
  const sMs = iv.start.toMillis();
  const eMs = iv.end.toMillis();
  if (eMs <= sMs) return false;
  const firstTs = Math.floor(sMs);
  const lastTs = Math.max(firstTs, Math.ceil(eMs) - 1);
  const zId = toTemporalZoneId(iv.start.zoneName);
  const zFirst = Temporal.Instant.fromEpochMilliseconds(firstTs).toZonedDateTimeISO(zId);
  const zLast = Temporal.Instant.fromEpochMilliseconds(lastTs).toZonedDateTimeISO(zId);
  if (zFirst.offsetNanoseconds !== zLast.offsetNanoseconds) return true;
  const nextTr = zFirst.getTimeZoneTransition("next");
  if (nextTr && nextTr.epochMilliseconds <= lastTs + 2 * 3_600_000) return true;
  const prevTr = zFirst.getTimeZoneTransition("previous");
  if (prevTr && prevTr.epochMilliseconds >= firstTs - 2 * 3_600_000) return true;
  return false;
}

function refExistingLocalDates(iv) {
  if (!iv.isValid || iv.isEmpty()) return 0;
  const sMs = iv.start.toMillis();
  const eMs = iv.end.toMillis();
  const zId = toTemporalZoneId(iv.start.zoneName);
  const dates = new Set();
  for (let t = sMs; t < eMs; t += 3600_000) {
    dates.add(
      Temporal.Instant.fromEpochMilliseconds(t).toZonedDateTimeISO(zId).toPlainDate().toString()
    );
  }
  dates.add(
    Temporal.Instant.fromEpochMilliseconds(eMs - 1)
      .toZonedDateTimeISO(zId)
      .toPlainDate()
      .toString()
  );
  return dates.size;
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
      const policy = lookupIntervalPolicy(id);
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
        plannedCommit: (policy && policy.plannedCommit) || null,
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
      (a.plannedCommit || "").localeCompare(b.plannedCommit || "") ||
      b.count - a.count;

    const unexpected = all.filter((g) => g.status === "unexpected").sort(sorter);
    const trackedBugs = all.filter((g) => g.status === "tracked-open-bug").sort(sorter);
    const documentedSemantics = all
      .filter((g) => g.status === "documented-intentional")
      .sort((a, b) => b.count - a.count);

    // Group tracked bugs by planned clearing commit for clear audit reporting
    const trackedByCommit = {};
    for (const g of trackedBugs) {
      const key = g.plannedCommit || "Unscheduled";
      if (!trackedByCommit[key]) trackedByCommit[key] = [];
      trackedByCommit[key].push(g.id);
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
        trackedByCommit,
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
// Anchor Zones & Extreme Epoch Pools (DST, Cross-Zone, Historical, Leap)
// ============================================================================
const ZONES = [
  "UTC",
  "America/New_York",
  "America/Havana",
  "America/Sao_Paulo",
  "Australia/Lord_Howe",
  "America/Moncton",
  "Pacific/Apia",
  "Asia/Tokyo",
  "Pacific/Kiritimati",
  "Pacific/Niue",
  "UTC+4:30",
];

const DST_ANCHORS = [
  { label: "NY-spring", zone: "America/New_York", iso: "2024-03-10T01:30:00-05:00" },
  { label: "NY-fall", zone: "America/New_York", iso: "2024-11-03T00:30:00-04:00" },
  { label: "Havana-spring", zone: "America/Havana", iso: "2025-03-09T01:00:00-04:00" },
  { label: "Havana-fall", zone: "America/Havana", iso: "2020-11-01T00:00:00-04:00" },
  { label: "SaoPaulo-spring", zone: "America/Sao_Paulo", iso: "2018-11-04T01:00:00-02:00" },
  { label: "LordHowe-spring", zone: "Australia/Lord_Howe", iso: "2023-10-01T01:45:00+10:30" },
  { label: "LordHowe-fall", zone: "Australia/Lord_Howe", iso: "2023-04-02T01:15:00+11:00" },
  { label: "Moncton-0001-fall", zone: "America/Moncton", iso: "2006-10-29T00:00:30-03:00" },
  { label: "Apia-skip-day", zone: "Pacific/Apia", iso: "2011-12-29T23:30:00-10:00" },
  { label: "Leap-2024", zone: "UTC", iso: "2024-02-29T00:00:00Z" },
  { label: "Epoch-0", zone: "UTC", iso: "1970-01-01T00:00:00Z" },
];

// ============================================================================
// Main Suite Runner
// ============================================================================
export async function runIntervalOracle({ target = "src", seed = 20261128, trials = 400 } = {}) {
  const entryPath =
    target === "build"
      ? path.join(REPO_ROOT, "build", "es6", "luxon.mjs")
      : path.join(REPO_ROOT, "src", "luxon.js");
  const { DateTime, Duration, Interval, Settings } = await import(pathToFileURL(entryPath).href);

  // Snapshot and lock Settings for host-independent repeatability
  const savedSettings = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    throwOnInvalid: Settings.throwOnInvalid,
  };

  Settings.now = () => Date.UTC(2026, 0, 15, 12, 0, 0);
  Settings.defaultZone = "America/New_York";
  Settings.defaultLocale = "en-US";
  Settings.throwOnInvalid = false;
  Settings.resetCaches();

  const collector = new OracleCollector();
  const rng = createRng(seed);
  const t0 = performance.now();

  try {
    runSuitePairwise({ DateTime, Interval, Settings, collector, rng, trials });
    runSuiteSetAlgebra({ DateTime, Interval, collector, rng, trials });
    runSuitePartitioning({ DateTime, Duration, Interval, collector, rng, trials });
    runSuiteCount({ DateTime, Interval, collector, rng, trials });
    runSuiteFromISO({ DateTime, Interval, Settings, collector, rng, trials });
  } finally {
    Settings.now = savedSettings.now;
    Settings.defaultZone = savedSettings.defaultZone;
    Settings.defaultLocale = savedSettings.defaultLocale;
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
// SUITE 1: Pairwise Relations & Predicates
// ============================================================================
function runSuitePairwise({ DateTime, Interval, Settings, collector, rng, trials }) {
  const S = "pairwise_and_predicates";
  const valid = Interval.fromDateTimes(DateTime.utc(2024, 6, 1, 10), DateTime.utc(2024, 6, 1, 12));
  const inv1 = Interval.invalid("bad1");
  const inv2 = Interval.invalid("bad2");
  const dt = DateTime.utc(2024, 6, 1, 11);

  // Invalid#isEmpty()
  collector.check(S);
  try {
    const r = inv1.isEmpty();
    if (r !== false) {
      collector.record("isEmpty_invalid_wrong_value", {
        severity: "P2",
        method: "Interval#isEmpty",
        summary: "Invalid Interval#isEmpty() returns non-false value",
        example: { input: "Interval.invalid('bad1').isEmpty()", luxon: r, expected: false },
      });
    }
  } catch (err) {
    collector.record("isEmpty_throws_on_invalid", {
      severity: "P1",
      method: "Interval#isEmpty",
      summary: "Invalid Interval#isEmpty() throws TypeError instead of returning false",
      example: {
        input: "Interval.invalid('bad1').isEmpty()",
        luxon: `${err.name}: ${err.message}`,
        expected: false,
      },
    });
  }

  // Invalid#mapEndpoints()
  collector.check(S);
  try {
    const mapped = inv1.mapEndpoints((d) => d.toUTC());
    if (mapped.isValid) {
      collector.record("mapEndpoints_invalid_valid", {
        severity: "P1",
        method: "Interval#mapEndpoints",
        summary: "Invalid Interval#mapEndpoints() unexpectedly returns valid Interval",
        example: {
          input: "Interval.invalid('bad1').mapEndpoints(d => d.toUTC())",
          luxon: fmtInterval(mapped),
        },
      });
    }
  } catch (err) {
    collector.record("mapEndpoints_throws_on_invalid", {
      severity: "P1",
      method: "Interval#mapEndpoints",
      summary:
        "Invalid Interval#mapEndpoints(d => d.toUTC()) throws TypeError instead of returning Invalid Interval",
      example: {
        input: "Interval.invalid('bad1').mapEndpoints(d => d.toUTC())",
        luxon: `${err.name}: ${err.message}`,
        expected: "Invalid Interval (this)",
      },
    });
  }

  // Pairwise predicates & binary ops with invalid receiver / invalid arg
  for (const [label, a, b] of [
    ["invalid_vs_valid", inv1, valid],
    ["valid_vs_invalid", valid, inv2],
    ["invalid_vs_invalid", inv1, inv2],
  ]) {
    for (const pred of ["overlaps", "abutsStart", "abutsEnd", "engulfs", "equals"]) {
      collector.check(S);
      try {
        const res = a[pred](b);
        if (res !== false) {
          collector.record(`${pred}_invalid_not_false`, {
            severity: "P1",
            method: `Interval#${pred}`,
            summary: `Interval#${pred} returns ${res} instead of false on invalid operand`,
            example: { case: label, luxon: res, expected: false },
          });
        }
      } catch (err) {
        collector.record(`${pred}_throws_on_invalid`, {
          severity: "P1",
          method: `Interval#${pred}`,
          summary: `Interval#${pred} throws on invalid operand (${label})`,
          example: { case: label, luxon: `${err.name}: ${err.message}`, expected: false },
        });
      }
    }

    for (const op of ["intersection", "union"]) {
      collector.check(S, 2);
      let noThrowErr = null;
      let noThrowRes = null;
      try {
        noThrowRes = a[op](b);
      } catch (err) {
        noThrowErr = `${err.name}: ${err.message}`;
      }

      Settings.throwOnInvalid = true;
      let throwErr = null;
      try {
        a[op](b);
      } catch (err) {
        throwErr = `${err.name}: ${err.message}`;
      } finally {
        Settings.throwOnInvalid = false;
      }

      if (noThrowErr) {
        const bugId =
          label === "valid_vs_invalid"
            ? `${op}_valid_vs_invalid_crashes`
            : `${op}_${label}_crashes`;
        collector.record(bugId, {
          severity: "P1",
          method: `Interval#${op}`,
          summary: `${label} ${op}() throws even with throwOnInvalid=false`,
          example: {
            case: label,
            input: `(${label}).${op}(...)`,
            withThrowOnInvalidFalse: `THROWS ${noThrowErr}`,
            withThrowOnInvalidTrue: throwErr ? `THROWS ${throwErr}` : "no throw",
          },
        });
      } else if (!noThrowRes || !noThrowRes.isLuxonInterval || noThrowRes.isValid) {
        collector.record(`${op}_invalid_unexpected`, {
          severity: "P1",
          method: `Interval#${op}`,
          summary: `Interval#${op} with invalid operand (${label}) does not return Invalid Interval`,
          example: { case: label, luxon: String(noThrowRes) },
        });
      } else if (label === "valid_vs_invalid" && noThrowRes.invalidReason !== inv2.invalidReason) {
        collector.record(`${op}_valid_vs_invalid_loses_reason`, {
          severity: "P2",
          method: `Interval#${op}`,
          summary: `valid.${op}(invalid) loses original invalidReason`,
          example: {
            input: `valid.${op}(Interval.invalid("bad2"))`,
            luxonReason: noThrowRes.invalidReason,
            expectedReason: inv2.invalidReason,
          },
        });
      }
    }
  }

  // Empty interval lastDateTime
  const emptySample = Interval.fromDateTimes(dt, dt);
  collector.check(S);
  if (
    emptySample.lastDateTime &&
    emptySample.lastDateTime.toMillis() < emptySample.start.toMillis()
  ) {
    collector.record("lastDateTime_before_start_on_empty_interval", {
      severity: "P2",
      method: "Interval#lastDateTime",
      summary: "Empty interval [t,t).lastDateTime returns t - 1ms (strictly before start)",
      example: {
        iv: fmtInterval(emptySample),
        startISO: emptySample.start.toISO(),
        lastDateTimeISO: emptySample.lastDateTime.toISO(),
        containsLastDateTime: emptySample.contains(emptySample.lastDateTime),
      },
    });
  }

  // contains/isBefore/isAfter with Invalid DateTime
  const badDt = DateTime.invalid("badDt");
  for (const pred of ["contains", "isBefore", "isAfter"]) {
    collector.check(S);
    const res = valid[pred](badDt);
    if (res !== false) {
      collector.record(`${pred}_invalid_dt_not_false`, {
        severity: "P1",
        method: `Interval#${pred}`,
        summary: `Interval#${pred}(Invalid DateTime) did not return false`,
        example: { luxon: res, expected: false },
      });
    }
  }

  // Exhaustive structured empty-interval, adjacency & cross-zone matrix
  const baseMs = Date.UTC(2024, 5, 1, 0, 0, 0);
  const H = 3600_000;
  const makeIv = (h1, h2, z1 = "UTC", z2 = z1) =>
    Interval.fromDateTimes(
      DateTime.fromMillis(baseMs + h1 * H, { zone: z1 }),
      DateTime.fromMillis(baseMs + h2 * H, { zone: z2 })
    );

  const structuredPool = [
    makeIv(0, 10, "UTC"),
    makeIv(0, 0, "UTC"),
    makeIv(5, 5, "UTC"),
    makeIv(10, 10, "UTC"),
    makeIv(12, 12, "UTC"),
    makeIv(0, 5, "America/New_York"),
    makeIv(5, 10, "Asia/Tokyo"),
    makeIv(5, 5, "Pacific/Kiritimati", "Pacific/Niue"),
    makeIv(3, 7, "UTC+4:30"),
    makeIv(10, 15, "Australia/Lord_Howe"),
  ];

  const randomPool = [];
  for (let i = 0; i < 30; i++) {
    const z1 = rng.pick(ZONES);
    const z2 = rng.next() < 0.35 ? rng.pick(ZONES) : z1;
    const anchor = DateTime.fromISO(rng.pick(DST_ANCHORS).iso, { setZone: true }).toMillis();
    const s = anchor + rng.int(-6, 6) * 1800_000;
    const dur = rng.next() < 0.25 ? 0 : rng.int(1, 12) * 1800_000;
    randomPool.push(
      Interval.fromDateTimes(
        DateTime.fromMillis(s, { zone: z1 }),
        DateTime.fromMillis(s + dur, { zone: z2 })
      )
    );
  }

  const allPairs = [...structuredPool, ...randomPool];
  const pairSamples = [];
  for (const a of structuredPool) {
    for (const b of structuredPool) pairSamples.push([a, b]);
  }
  for (let i = 0; i < trials; i++) {
    pairSamples.push([rng.pick(allPairs), rng.pick(allPairs)]);
  }

  for (const [a, b] of pairSamples) {
    const ra = toRef(a);
    const rb = toRef(b);

    // overlaps
    collector.check(S, 2);
    const luxOverlaps = a.overlaps(b);
    const refOverlaps = Ref.overlaps(ra, rb);
    if (luxOverlaps !== refOverlaps) {
      const hasEmpty = ra.s === ra.e || rb.s === rb.e;
      collector.record(hasEmpty ? "overlaps_true_for_empty_interval" : "overlaps_mismatch", {
        severity: hasEmpty ? "P1" : "P0",
        method: "Interval#overlaps",
        summary: hasEmpty
          ? "Interval#overlaps returns true for empty interval [t,t) strictly inside (a.s, a.e)"
          : "Interval#overlaps disagrees with half-open overlap",
        example: {
          a: fmtInterval(a),
          b: fmtInterval(b),
          luxonOverlaps: luxOverlaps,
          luxonIntersection: a.intersection(b) ? fmtInterval(a.intersection(b)) : null,
          refOverlaps,
        },
      });
    }
    if (luxOverlaps !== b.overlaps(a)) {
      collector.record("overlaps_not_symmetric", {
        severity: "P0",
        method: "Interval#overlaps",
        summary: "Interval#overlaps is asymmetric",
        example: { a: fmtInterval(a), b: fmtInterval(b), ab: luxOverlaps, ba: b.overlaps(a) },
      });
    }

    // intersection
    collector.check(S);
    const luxInter = a.intersection(b);
    const refInter = Ref.intersection(ra, rb);
    const interMatch =
      (luxInter === null && refInter === null) ||
      (luxInter !== null &&
        refInter !== null &&
        luxInter.isValid &&
        luxInter.start.toMillis() === refInter.s &&
        luxInter.end.toMillis() === refInter.e);
    if (!interMatch) {
      collector.record("intersection_mismatch", {
        severity: "P0",
        method: "Interval#intersection",
        summary: "Interval#intersection disagrees with [max(a.s,b.s), min(a.e,b.e))",
        example: {
          a: fmtInterval(a),
          b: fmtInterval(b),
          luxon: fmtInterval(luxInter),
          ref: refInter,
        },
      });
    }

    // union (bounding hull)
    collector.check(S);
    const luxUnion = a.union(b);
    const refUnion = Ref.unionBoundingHull(ra, rb);
    if (
      !luxUnion.isValid ||
      luxUnion.start.toMillis() !== refUnion.s ||
      luxUnion.end.toMillis() !== refUnion.e
    ) {
      collector.record("union_mismatch", {
        severity: "P0",
        method: "Interval#union",
        summary: "Interval#union disagrees with documented bounding hull [min(s), max(e))",
        example: {
          a: fmtInterval(a),
          b: fmtInterval(b),
          luxon: fmtInterval(luxUnion),
          ref: refUnion,
        },
      });
    }

    // abutsStart / abutsEnd + duality
    collector.check(S, 3);
    const luxAS = a.abutsStart(b);
    const luxAE = a.abutsEnd(b);
    if (luxAS !== Ref.abutsStart(ra, rb)) {
      collector.record("abutsStart_mismatch", {
        severity: "P0",
        method: "Interval#abutsStart",
        summary: "Interval#abutsStart disagrees with +a.e === +b.s",
        example: {
          a: fmtInterval(a),
          b: fmtInterval(b),
          luxon: luxAS,
          ref: Ref.abutsStart(ra, rb),
        },
      });
    }
    if (luxAE !== Ref.abutsEnd(ra, rb)) {
      collector.record("abutsEnd_mismatch", {
        severity: "P0",
        method: "Interval#abutsEnd",
        summary: "Interval#abutsEnd disagrees with +b.e === +a.s",
        example: { a: fmtInterval(a), b: fmtInterval(b), luxon: luxAE, ref: Ref.abutsEnd(ra, rb) },
      });
    }
    if (luxAS !== b.abutsEnd(a)) {
      collector.record("abuts_duality_violation", {
        severity: "P0",
        method: "Interval#abutsStart/abutsEnd",
        summary: "a.abutsStart(b) !== b.abutsEnd(a)",
        example: { a: fmtInterval(a), b: fmtInterval(b) },
      });
    }

    // engulfs
    collector.check(S);
    const luxEngulfs = a.engulfs(b);
    const refEngEp = Ref.engulfsEndpoints(ra, rb);
    const refEngSet = Ref.engulfsSetAlgebra(ra, rb);
    if (luxEngulfs !== refEngEp) {
      collector.record("engulfs_endpoint_mismatch", {
        severity: "P0",
        method: "Interval#engulfs",
        summary: "Interval#engulfs disagrees with a.s <= b.s && a.e >= b.e",
        example: { a: fmtInterval(a), b: fmtInterval(b), luxon: luxEngulfs, ref: refEngEp },
      });
    } else if (luxEngulfs !== refEngSet) {
      collector.record("engulfs_empty_uses_endpoint_bounds", {
        severity: "INFO",
        method: "Interval#engulfs",
        summary: "Endpoint-bounds engulfs on external empty interval",
        example: {
          a: fmtInterval(a),
          b: fmtInterval(b),
          luxon: luxEngulfs,
          setAlgebraEmptySubset: refEngSet,
        },
      });
    }

    // contains / isBefore / isAfter
    const testPts = [ra.s - 1, ra.s, Math.floor((ra.s + ra.e) / 2), ra.e - 1, ra.e, ra.e + 1];
    for (const t of testPts) {
      const z = rng.pick(ZONES);
      const tDt = DateTime.fromMillis(t, { zone: z });
      collector.check(S, 3);
      if (a.contains(tDt) !== Ref.contains(ra, t)) {
        collector.record("contains_mismatch", {
          severity: "P0",
          method: "Interval#contains",
          summary: "Interval#contains disagrees with half-open [s, e)",
          example: {
            a: fmtInterval(a),
            t: tDt.toISO(),
            luxon: a.contains(tDt),
            ref: Ref.contains(ra, t),
          },
        });
      }
      if (a.isBefore(tDt) !== Ref.isBefore(ra, t)) {
        collector.record("isBefore_mismatch", {
          severity: "P0",
          method: "Interval#isBefore",
          summary: "Interval#isBefore disagrees with e <= t",
          example: {
            a: fmtInterval(a),
            t: tDt.toISO(),
            luxon: a.isBefore(tDt),
            ref: Ref.isBefore(ra, t),
          },
        });
      }
      if (a.isAfter(tDt) !== Ref.isAfter(ra, t)) {
        collector.record("isAfter_mismatch", {
          severity: "P0",
          method: "Interval#isAfter",
          summary: "Interval#isAfter disagrees with s > t",
          example: {
            a: fmtInterval(a),
            t: tDt.toISO(),
            luxon: a.isAfter(tDt),
            ref: Ref.isAfter(ra, t),
          },
        });
      }
    }
  }
}

// ============================================================================
// SUITE 2: Set Algebra (Interval.merge, Interval.xor, Interval#difference)
// ============================================================================
function runSuiteSetAlgebra({ DateTime, Interval, collector, rng, trials }) {
  const S = "set_algebra";
  const baseMs = Date.UTC(2024, 5, 1, 0, 0, 0);
  const H = 3600_000;
  const iv = (h1, h2, z1 = "UTC", z2 = z1) =>
    Interval.fromDateTimes(
      DateTime.fromMillis(baseMs + h1 * H, { zone: z1 }),
      DateTime.fromMillis(baseMs + h2 * H, { zone: z2 })
    );
  const inv = Interval.invalid("bad");

  const structuredSets = [
    { name: "single_empty", list: [iv(5, 5)] },
    { name: "two_same_empty", list: [iv(5, 5), iv(5, 5)] },
    { name: "empty_before_nonempty_same_start", list: [iv(0, 0), iv(0, 10)] },
    { name: "nonempty_before_empty_same_start", list: [iv(0, 10), iv(0, 0)] },
    { name: "nonempty_empty_nonempty_same_start", list: [iv(0, 10), iv(0, 0), iv(0, 5)] },
    { name: "nonempty_empty_inside", list: [iv(0, 10), iv(5, 5)] },
    { name: "empty_inside_nonempty", list: [iv(5, 5), iv(0, 10)] },
    { name: "nonempty_empty_at_end", list: [iv(0, 10), iv(10, 10)] },
    { name: "empty_at_end_then_nonempty", list: [iv(10, 10), iv(0, 10)] },
    { name: "adjacent_with_empty_between", list: [iv(0, 5), iv(5, 5), iv(5, 10)] },
    { name: "adjacent_reversed_with_empty_between", list: [iv(5, 10), iv(5, 5), iv(0, 5)] },
    { name: "empty_sandwich_same_start_three", list: [iv(0, 10), iv(0, 0), iv(0, 5), iv(2, 12)] },
    {
      name: "adjacent_two_cross_zone",
      list: [iv(0, 5, "America/New_York"), iv(5, 10, "Asia/Tokyo")],
    },
    { name: "adjacent_three_reversed", list: [iv(10, 15), iv(5, 10), iv(0, 5)] },
    { name: "triple_overlap_documented_xor", list: [iv(5, 10), iv(9, 11), iv(9, 12)] },
    { name: "duplicate_pair_plus_adjacent", list: [iv(0, 5), iv(0, 5), iv(5, 10)] },
    { name: "adjacent_plus_duplicate_pair", list: [iv(5, 10), iv(0, 5), iv(0, 5)] },
    { name: "nested_russian_dolls", list: [iv(0, 20), iv(2, 18), iv(4, 16), iv(6, 14)] },
    { name: "invalid_only", list: [inv] },
    { name: "valid_invalid_valid_overlapping", list: [iv(0, 6), inv, iv(4, 10)] },
    { name: "invalid_first_then_valid", list: [inv, iv(4, 10), iv(0, 6)] },
    { name: "valid_invalid_adjacent", list: [iv(0, 5), inv, iv(5, 10)] },
    {
      name: "dst_ny_fall_adjacent",
      list: [
        Interval.fromDateTimes(
          DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
          DateTime.fromISO("2024-11-03T01:00:00-05:00", { zone: "America/New_York" })
        ),
        Interval.fromDateTimes(
          DateTime.fromISO("2024-11-03T01:00:00-05:00", { zone: "America/New_York" }),
          DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
        ),
      ],
    },
    {
      name: "dst_lord_howe_fold_overlap",
      list: [
        Interval.fromDateTimes(
          DateTime.fromISO("2023-04-02T01:00:00+11:00", { zone: "Australia/Lord_Howe" }),
          DateTime.fromISO("2023-04-02T01:45:00+10:30", { zone: "Australia/Lord_Howe" })
        ),
        Interval.fromDateTimes(
          DateTime.fromISO("2023-04-02T01:30:00+11:00", { zone: "Australia/Lord_Howe" }),
          DateTime.fromISO("2023-04-02T02:00:00+10:30", { zone: "Australia/Lord_Howe" })
        ),
      ],
    },
    {
      name: "epoch_zero_spans",
      list: [
        Interval.fromDateTimes(
          DateTime.fromMillis(0, { zone: "UTC" }),
          DateTime.fromMillis(3600_000, { zone: "UTC" })
        ),
        Interval.fromDateTimes(
          DateTime.fromMillis(-3600_000, { zone: "UTC" }),
          DateTime.fromMillis(0, { zone: "UTC" })
        ),
      ],
    },
  ];

  const allSets = [...structuredSets];
  for (let t = 0; t < trials; t++) {
    const anchor = DateTime.fromISO(rng.pick(DST_ANCHORS).iso, { setZone: true }).toMillis();
    const count = rng.int(1, 7);
    const list = [];
    const includeInvalid = rng.next() < 0.1;
    for (let i = 0; i < count; i++) {
      if (includeInvalid && i === 0) {
        list.push(Interval.invalid("fuzz-bad"));
        continue;
      }
      const sOff = rng.int(0, 6);
      const len = rng.next() < 0.25 ? 0 : rng.int(1, 4);
      const z1 = rng.pick(ZONES);
      const z2 = rng.next() < 0.3 ? rng.pick(ZONES) : z1;
      list.push(
        Interval.fromDateTimes(
          DateTime.fromMillis(anchor + sOff * 1800_000, { zone: z1 }),
          DateTime.fromMillis(anchor + (sOff + len) * 1800_000, { zone: z2 })
        )
      );
    }
    allSets.push({ name: `fuzz_${t}`, list });
  }

  for (const { name, list } of allSets) {
    const refs = list.map(toRef);
    const hasInvalid = refs.some((r) => !r.valid);
    const revList = list.slice().reverse();
    const shufList = rng.shuffle(list);

    // ---- Interval.merge ----
    collector.check(S, 3);
    const snapshot = list.slice();
    let merged = null;
    let mergeErr = null;
    try {
      merged = Interval.merge(list);
    } catch (err) {
      mergeErr = `${err.name}: ${err.message}`;
    }

    if (list.some((x, idx) => x !== snapshot[idx])) {
      collector.record("merge_mutates_input", {
        severity: "P1",
        method: "Interval.merge",
        summary: "Interval.merge mutates caller's input array",
        example: { case: name },
      });
    }

    if (mergeErr) {
      collector.record("merge_throws", {
        severity: "P1",
        method: "Interval.merge",
        summary: `Interval.merge throws: ${mergeErr}`,
        example: { case: name, input: list.map(fmtInterval), error: mergeErr },
      });
    } else {
      const luxSpans = toRefArray(merged);
      const refPointSet = Ref.mergePointSet(refs);
      const refWithIsoEmpty = Ref.mergeWithIsolatedEmpties(refs);

      let structuralFailure = null;
      for (let i = 0; i < merged.length; i++) {
        if (!merged[i] || !merged[i].isValid) {
          structuralFailure = `contains invalid interval at index ${i}`;
          break;
        }
        if (i > 0) {
          const prev = merged[i - 1];
          const cur = merged[i];
          if (cur.start.toMillis() <= prev.end.toMillis()) {
            structuralFailure = `adjacent/overlapping/unsorted output at [${
              i - 1
            }, ${i}]: [${prev.start.toMillis()},${prev.end.toMillis()}) then [${cur.start.toMillis()},${cur.end.toMillis()})`;
            break;
          }
        }
      }

      if (hasInvalid) {
        if (
          structuralFailure ||
          (!spansEqual(luxSpans, refPointSet) && !spansEqual(luxSpans, refWithIsoEmpty))
        ) {
          collector.record("merge_corrupted_by_invalid_interval", {
            severity: "P1",
            method: "Interval.merge",
            summary: "Interval.merge fails to filter Invalid Intervals",
            example: {
              case: name,
              input: list.map(fmtInterval),
              luxon: fmtSpans(luxSpans),
              expected: fmtSpans(refPointSet),
              structuralFailure,
            },
          });
        }
      } else if (structuralFailure) {
        collector.record("merge_empty_interval_breaks_minimality", {
          severity: "P0",
          method: "Interval.merge",
          summary: "Interval.merge returns overlapping/unmerged intervals with same-start empty",
          example: {
            case: name,
            input: list.map(fmtInterval),
            luxon: fmtSpans(luxSpans),
            expectedPointSet: fmtSpans(refPointSet),
            structuralFailure,
          },
        });
      } else if (!spansEqual(luxSpans, refPointSet)) {
        if (spansEqual(luxSpans, refWithIsoEmpty)) {
          collector.record("merge_preserves_isolated_empty_interval", {
            severity: "INFO",
            method: "Interval.merge",
            summary: "Preserves isolated empty interval [t,t)",
            example: {
              case: name,
              input: list.map(fmtInterval),
              luxon: fmtSpans(luxSpans),
              purePointSetUnion: fmtSpans(refPointSet),
            },
          });
        } else {
          collector.record("merge_wrong_result", {
            severity: "P0",
            method: "Interval.merge",
            summary: "Interval.merge result disagrees with mathematical union",
            example: {
              case: name,
              input: list.map(fmtInterval),
              luxon: fmtSpans(luxSpans),
              ref: fmtSpans(refPointSet),
            },
          });
        }
      }

      if (!hasInvalid) {
        const mRev = toRefArray(Interval.merge(revList));
        const mShuf = toRefArray(Interval.merge(shufList));
        if (!spansEqual(luxSpans, mRev) || !spansEqual(luxSpans, mShuf)) {
          collector.record("merge_order_dependent", {
            severity: "P0",
            method: "Interval.merge",
            summary: "Interval.merge output depends on input ordering",
            example: {
              case: name,
              orderA: list.map(fmtInterval),
              resultA: fmtSpans(luxSpans),
              resultReversed: fmtSpans(mRev),
              resultShuffled: fmtSpans(mShuf),
            },
          });
        }
      }
    }

    // ---- Interval.xor ----
    collector.check(S, 3);
    const luxXor = Interval.xor(list);
    const luxXorSpans = toRefArray(luxXor);
    const refXorUniq = Ref.xorUnique(refs);
    const refXorPar = Ref.xorParity(refs);

    if (!spansEqual(luxXorSpans, refXorUniq)) {
      collector.record("xor_disagrees_with_unique_coverage", {
        severity: "P0",
        method: "Interval.xor",
        summary: "Interval.xor disagrees with documented exact-1 coverage semantics",
        example: {
          case: name,
          input: list.map(fmtInterval),
          luxon: fmtSpans(luxXorSpans),
          refUnique: fmtSpans(refXorUniq),
        },
      });
    } else if (!spansEqual(refXorUniq, refXorPar)) {
      collector.record("xor_unique_coverage_vs_parity_xor", {
        severity: "INFO",
        method: "Interval.xor",
        summary: "Documented exact-1 coverage vs n-ary parity XOR",
        example: {
          case: name,
          input: list.map(fmtInterval),
          luxonUnique: fmtSpans(luxXorSpans),
          parityXor: fmtSpans(refXorPar),
        },
      });
    }

    const xorRevSpans = toRefArray(Interval.xor(revList));
    const xorShufSpans = toRefArray(Interval.xor(shufList));
    if (!spansEqual(luxXorSpans, xorRevSpans) || !spansEqual(luxXorSpans, xorShufSpans)) {
      collector.record("xor_order_dependent", {
        severity: "P0",
        method: "Interval.xor",
        summary: "Interval.xor output depends on input ordering",
        example: {
          case: name,
          input: list.map(fmtInterval),
          resultA: fmtSpans(luxXorSpans),
          resultRev: fmtSpans(xorRevSpans),
          resultShuf: fmtSpans(xorShufSpans),
        },
      });
    }

    // ---- Interval#difference ----
    if (list.length >= 2) {
      const base = list[0];
      const subs = list.slice(1);
      const refBase = refs[0];
      const refSubs = refs.slice(1);

      collector.check(S, 3);
      const luxDiff = base.difference(...subs);
      const luxDiffSpans = toRefArray(luxDiff);
      const refDiffSpans = Ref.difference(refBase, refSubs);

      if (!spansEqual(luxDiffSpans, refDiffSpans)) {
        collector.record("difference_mismatch", {
          severity: "P0",
          method: "Interval#difference",
          summary: "Interval#difference disagrees with exact set difference base \\ (⋃ subs)",
          example: {
            case: name,
            base: fmtInterval(base),
            subs: subs.map(fmtInterval),
            luxon: fmtSpans(luxDiffSpans),
            ref: fmtSpans(refDiffSpans),
          },
        });
      }

      const luxDiffRev = toRefArray(base.difference(...subs.slice().reverse()));
      if (!spansEqual(luxDiffSpans, luxDiffRev)) {
        collector.record("difference_order_dependent", {
          severity: "P0",
          method: "Interval#difference",
          summary: "Interval#difference output depends on order of subtracted intervals",
          example: {
            case: name,
            base: fmtInterval(base),
            subs: subs.map(fmtInterval),
            luxon: fmtSpans(luxDiffSpans),
            luxonRev: fmtSpans(luxDiffRev),
          },
        });
      }

      if (refBase.valid) {
        let seq = [base];
        for (const sub of subs) {
          seq = seq.flatMap((part) => part.difference(sub));
        }
        const seqSpans = toRefArray(Interval.merge(seq.filter((x) => x.isValid && !x.isEmpty())));
        if (!spansEqual(luxDiffSpans, seqSpans)) {
          collector.record("difference_not_sequentially_equivalent", {
            severity: "P0",
            method: "Interval#difference",
            summary: "base.difference(s1, s2, ...) disagrees with sequential subtraction",
            example: {
              case: name,
              base: fmtInterval(base),
              subs: subs.map(fmtInterval),
              simultaneous: fmtSpans(luxDiffSpans),
              sequential: fmtSpans(seqSpans),
            },
          });
        }
      }
    }
  }

  // Empty subtrahends & non-interval items (guardrail: test/interval/many.test.js:184-185)
  const baseIv = iv(8, 12);
  collector.check(S, 3);
  const diffWithEmpties = toRefArray(baseIv.difference(iv(8, 8), iv(10, 10), iv(12, 12)));
  if (!spansEqual(diffWithEmpties, [[baseIv.start.toMillis(), baseIv.end.toMillis()]])) {
    collector.record("difference_broken_by_empty_subtrahend", {
      severity: "P1",
      method: "Interval#difference",
      summary: "Subtracting empty intervals alters base interval",
      example: {
        luxon: fmtSpans(diffWithEmpties),
        expected: fmtSpans([[baseIv.start.toMillis(), baseIv.end.toMillis()]]),
      },
    });
  }
  const diffWithJunk = toRefArray(baseIv.difference(() => {}, 11, null, undefined, inv));
  if (!spansEqual(diffWithJunk, [[baseIv.start.toMillis(), baseIv.end.toMillis()]])) {
    collector.record("difference_broken_by_non_interval_args", {
      severity: "P1",
      method: "Interval#difference",
      summary: "Interval#difference fails to ignore non-interval/invalid args",
      example: { luxon: fmtSpans(diffWithJunk) },
    });
  }
  if (iv(8, 8).difference(iv(6, 10)).length !== 0) {
    collector.record("empty_interval_difference_nonempty", {
      severity: "P1",
      method: "Interval#difference",
      summary: "Empty interval difference returns non-empty array",
      example: { luxon: toRefArray(iv(8, 8).difference(iv(6, 10))) },
    });
  }
}

// ============================================================================
// SUITE 3: Partitioning (splitAt, splitBy, divideEqually)
// ============================================================================
function verifyPartitionInvariants(collector, method, iv, chunks, { allowEmpty = false, context }) {
  if (!iv.isValid || iv.isEmpty()) {
    if (chunks.length !== 0) {
      collector.record(`${method}_nonempty_for_empty_or_invalid`, {
        severity: "P1",
        method: `Interval#${method}`,
        summary: `Interval#${method} returned non-empty array for invalid or empty interval`,
        example: { context, iv: fmtInterval(iv), chunks: chunks.map(fmtInterval) },
      });
    }
    return false;
  }
  if (chunks.length === 0) return false;

  const sMs = iv.start.toMillis();
  const eMs = iv.end.toMillis();

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c || !c.isValid) {
      collector.record(`${method}_invalid_chunk`, {
        severity: "P0",
        method: `Interval#${method}`,
        summary: `Interval#${method} emitted an Invalid Interval chunk`,
        example: { context, iv: fmtInterval(iv), index: i, chunk: fmtInterval(c) },
      });
      return false;
    }
    if (!allowEmpty && c.isEmpty()) {
      collector.record(`${method}_emits_empty_chunk`, {
        severity: "P1",
        method: `Interval#${method}`,
        summary: `Interval#${method} emits spurious empty [t,t) chunk`,
        example: { context, iv: fmtInterval(iv), index: i, chunks: chunks.map(fmtInterval) },
      });
      return false;
    }
    if (i > 0 && chunks[i - 1].end.toMillis() !== c.start.toMillis()) {
      collector.record(`${method}_discontiguous_chunks`, {
        severity: "P0",
        method: `Interval#${method}`,
        summary: `Interval#${method} emitted gap/overlap between adjacent chunks`,
        example: {
          context,
          iv: fmtInterval(iv),
          prevEnd: chunks[i - 1].end.toMillis(),
          curStart: c.start.toMillis(),
        },
      });
      return false;
    }
  }
  if (chunks[0].start.toMillis() !== sMs || chunks[chunks.length - 1].end.toMillis() !== eMs) {
    collector.record(`${method}_incomplete_coverage`, {
      severity: "P0",
      method: `Interval#${method}`,
      summary: `Interval#${method} union of chunks does not cover original [start, end)`,
      example: {
        context,
        ivStartMs: sMs,
        ivEndMs: eMs,
        firstStartMs: chunks[0].start.toMillis(),
        lastEndMs: chunks[chunks.length - 1].end.toMillis(),
        tailDroppedMs: eMs - chunks[chunks.length - 1].end.toMillis(),
        chunkCount: chunks.length,
      },
    });
    return false;
  }
  return true;
}

function runSuitePartitioning({ DateTime, Duration, Interval, collector, rng, trials }) {
  const S = "partitioning";
  const base = Interval.fromDateTimes(DateTime.utc(2024, 6, 1, 8), DateTime.utc(2024, 6, 1, 14));

  // 3A. splitAt
  const splitAtCases = [
    { name: "splitAt_start_boundary", iv: base, pts: [DateTime.utc(2024, 6, 1, 8)] },
    { name: "splitAt_end_boundary", iv: base, pts: [DateTime.utc(2024, 6, 1, 14)] },
    {
      name: "splitAt_duplicate_mid",
      iv: base,
      pts: [DateTime.utc(2024, 6, 1, 10), DateTime.utc(2024, 6, 1, 10)],
    },
    {
      name: "splitAt_duplicate_cross_zone_same_instant",
      iv: base,
      pts: [DateTime.utc(2024, 6, 1, 10), DateTime.utc(2024, 6, 1, 10).setZone("Asia/Tokyo")],
    },
    {
      name: "splitAt_start_and_mid_unsorted",
      iv: base,
      pts: [
        DateTime.utc(2024, 6, 1, 12),
        DateTime.utc(2024, 6, 1, 8),
        DateTime.utc(2024, 6, 1, 10),
      ],
    },
    {
      name: "splitAt_with_invalid_dt",
      iv: base,
      pts: [DateTime.invalid("bad"), DateTime.utc(2024, 6, 1, 10)],
    },
    {
      name: "splitAt_empty_interval",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 6, 1, 8), DateTime.utc(2024, 6, 1, 8)),
      pts: [DateTime.utc(2024, 6, 1, 8)],
    },
    {
      name: "splitAt_dst_lord_howe_fold",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-04-02T00:00:00+11:00", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-04-02T04:00:00+10:30", { zone: "Australia/Lord_Howe" })
      ),
      pts: [
        DateTime.fromISO("2023-04-02T01:45:00+10:30", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-04-02T01:45:00+11:00", { zone: "Australia/Lord_Howe" }),
      ],
    },
    {
      name: "splitAt_dst_apia_skip",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2011-12-29T12:00:00-10:00", { zone: "Pacific/Apia" }),
        DateTime.fromISO("2011-12-31T12:00:00+14:00", { zone: "Pacific/Apia" })
      ),
      pts: [DateTime.fromISO("2011-12-31T00:00:00+14:00", { zone: "Pacific/Apia" })],
    },
  ];

  for (let i = 0; i < Math.floor(trials / 2); i++) {
    const anchor = DateTime.fromISO(rng.pick(DST_ANCHORS).iso, { setZone: true }).toMillis();
    const z1 = rng.pick(ZONES);
    const z2 = rng.next() < 0.3 ? rng.pick(ZONES) : z1;
    const dur = rng.next() < 0.1 ? 0 : rng.int(1, 20) * 1800_000;
    const iv = Interval.fromDateTimes(
      DateTime.fromMillis(anchor, { zone: z1 }),
      DateTime.fromMillis(anchor + dur, { zone: z2 })
    );
    const nPts = rng.int(0, 6);
    const pts = [];
    for (let k = 0; k < nPts; k++) {
      pts.push(DateTime.fromMillis(anchor + rng.int(-2, 22) * 1800_000, { zone: rng.pick(ZONES) }));
    }
    splitAtCases.push({ name: `fuzz_splitAt_${i}`, iv, pts });
  }

  for (const { name, iv, pts } of splitAtCases) {
    collector.check(S, 2);
    const chunks = iv.splitAt(...pts);
    const refSpans = Ref.splitAt(
      toRef(iv),
      pts.map((p) => (p && p.isValid ? p.toMillis() : NaN))
    );
    const luxSpans = toRefArray(chunks);

    if (!spansEqual(luxSpans, refSpans)) {
      const hasZeroLenChunk = chunks.some((c) => c.isValid && c.isEmpty());
      collector.record(
        hasZeroLenChunk ? "splitAt_emits_empty_chunk_on_start_or_duplicate" : "splitAt_mismatch",
        {
          severity: "P1",
          method: "Interval#splitAt",
          summary: hasZeroLenChunk
            ? "Interval#splitAt emits empty [t,t) chunks for interval.start or duplicate instants"
            : "Interval#splitAt disagrees with reference partition",
          example: {
            case: name,
            iv: fmtInterval(iv),
            pts: pts.map((p) => (p.isValid ? p.toISO() : "Invalid")),
            luxon: fmtSpans(luxSpans),
            ref: fmtSpans(refSpans),
          },
        }
      );
    }
    verifyPartitionInvariants(collector, "splitAt", iv, chunks, {
      allowEmpty: true,
      context: name,
    });
  }

  // 3B. splitBy
  const splitByCases = [
    {
      name: "ny_spring_1h",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-03-10T00:00:00-05:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-03-10T06:00:00-04:00", { zone: "America/New_York" })
      ),
      dur: { hours: 1 },
      expectNonEmpty: true,
    },
    {
      name: "ny_fall_1h",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-11-03T00:00:00-04:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-11-03T04:00:00-05:00", { zone: "America/New_York" })
      ),
      dur: { hours: 1 },
      expectNonEmpty: true,
    },
    {
      name: "lord_howe_fall_30m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-04-02T00:30:00+11:00", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-04-02T03:00:00+10:30", { zone: "Australia/Lord_Howe" })
      ),
      dur: { minutes: 30 },
      expectNonEmpty: true,
    },
    {
      name: "sao_paulo_spring_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2018-11-03T00:00:00-03:00", { zone: "America/Sao_Paulo" }),
        DateTime.fromISO("2018-11-07T00:00:00-02:00", { zone: "America/Sao_Paulo" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
    },
    {
      name: "havana_fall_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2020-10-31T00:00:00-04:00", { zone: "America/Havana" }),
        DateTime.fromISO("2020-11-03T00:00:00-05:00", { zone: "America/Havana" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
    },
    {
      name: "apia_skip_day_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2011-12-28T12:00:00-10:00", { zone: "Pacific/Apia" }),
        DateTime.fromISO("2012-01-02T12:00:00+14:00", { zone: "Pacific/Apia" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
    },
    {
      name: "kiritimati_skip_day_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1994-12-29T12:00:00-10:00", { zone: "Pacific/Kiritimati" }),
        DateTime.fromISO("1995-01-03T12:00:00+14:00", { zone: "Pacific/Kiritimati" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
    },
    {
      name: "kwajalein_skip_day_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1993-08-18T12:00:00-12:00", { zone: "Pacific/Kwajalein" }),
        DateTime.fromISO("1993-08-23T12:00:00+12:00", { zone: "Pacific/Kwajalein" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
    },
    {
      name: "leap_year_jan31_1m",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 1, 31), DateTime.utc(2024, 6, 1)),
      dur: { months: 1 },
      expectNonEmpty: true,
    },
    {
      name: "cross_zone_split_6h",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-06-01T00:00:00-04:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-06-02T13:00:00+09:00", { zone: "Asia/Tokyo" })
      ),
      dur: { hours: 6 },
      expectNonEmpty: true,
    },
    { name: "negative_hours", iv: base, dur: { hours: -1 }, expectEmpty: true },
    { name: "zero_ms", iv: base, dur: { milliseconds: 0 }, expectEmpty: true },
    {
      name: "mixed_sign_feb_backwards",
      iv: Interval.fromDateTimes(DateTime.utc(2023, 2, 1), DateTime.utc(2023, 3, 1)),
      dur: { months: 1, days: -29 },
      expectEmpty: true,
    },
    {
      name: "mixed_sign_jan_casual_zero",
      iv: Interval.fromDateTimes(DateTime.utc(2023, 1, 1), DateTime.utc(2023, 1, 5)),
      dur: { months: 1, days: -30 },
      isProbe: true,
    },
    {
      name: "sub_millisecond_duration",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(1000, { zone: "UTC" }),
        DateTime.fromMillis(1005, { zone: "UTC" })
      ),
      dur: { milliseconds: 0.4 },
      isProbe: true,
    },
    { name: "invalid_duration", iv: base, dur: Duration.invalid("bad"), expectEmpty: true },
    {
      name: "empty_interval_valid_dur",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 6, 1), DateTime.utc(2024, 6, 1)),
      dur: { hours: 1 },
      expectEmpty: true,
    },
    // MAX_DATE positive overflow clamping & mixed/Infinity/NaN guards (Audit Commit B / Bug #4c)
    {
      name: "max_date_10d_by_3d",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(ORACLE_MAX_DATE_MS - 10 * ORACLE_DAY_MS, { zone: "UTC" }),
        DateTime.fromMillis(ORACLE_MAX_DATE_MS, { zone: "UTC" })
      ),
      dur: { days: 3 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "max_date_36h_by_1d",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(ORACLE_MAX_DATE_MS - 36 * 3_600_000, { zone: "UTC" }),
        DateTime.fromMillis(ORACLE_MAX_DATE_MS, { zone: "UTC" })
      ),
      dur: { days: 1 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "huge_positive_years_500k",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2024, 1, 2)),
      dur: { years: 500_000 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "huge_positive_ms_1e308",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2024, 1, 2)),
      dur: { milliseconds: 1e308 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "max_date_mixed_positive_overflow",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(ORACLE_MAX_DATE_MS - 10 * ORACLE_DAY_MS, { zone: "UTC" }),
        DateTime.fromMillis(ORACLE_MAX_DATE_MS, { zone: "UTC" })
      ),
      dur: { days: 15, hours: -12 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "huge_mixed_positive_overflow",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2024, 1, 2)),
      dur: { years: 500_000, days: -1 },
      expectNonEmpty: true,
      allowPositiveOverflowClamp: true,
    },
    {
      name: "min_date_mixed_negative_overflow",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(-ORACLE_MAX_DATE_MS, { zone: "UTC" }),
        DateTime.fromMillis(-ORACLE_MAX_DATE_MS + 10 * ORACLE_DAY_MS, { zone: "UTC" })
      ),
      dur: { years: -1_000_000, days: 365_000_001 },
      expectEmpty: true,
    },
    {
      name: "overflowed_infinity_duration",
      iv: base,
      dur: Duration.fromObject({ milliseconds: 1e308 }).plus({ milliseconds: 1e308 }),
      expectEmpty: true,
    },
    {
      name: "overflowed_years_1e308_duration",
      iv: base,
      dur: Duration.fromObject({ years: 1e308 }),
      expectEmpty: true,
    },
  ];

  for (let i = 0; i < Math.floor(trials / 2); i++) {
    const anchor = DateTime.fromISO(rng.pick(DST_ANCHORS).iso, { setZone: true });
    const z1 = rng.pick(ZONES);
    const start = anchor.setZone(z1);
    const end = start.plus({ hours: rng.int(1, 96) });
    const durChoices = [
      { minutes: 45 },
      { hours: 1 },
      { hours: 3 },
      { hours: 12 },
      { days: 1 },
      { days: 2 },
      { weeks: 1 },
      { months: 1 },
    ];
    splitByCases.push({
      name: `fuzz_splitBy_${i}`,
      iv: Interval.fromDateTimes(start, end),
      dur: rng.pick(durChoices),
      expectNonEmpty: true,
    });
  }

  for (const tc of splitByCases) {
    collector.check(S, 2);
    const chunks = tc.iv.splitBy(tc.dur);
    if (tc.expectEmpty) {
      if (chunks.length !== 0) {
        collector.record("splitBy_should_be_empty", {
          severity: "P1",
          method: "Interval#splitBy",
          summary: `Interval#splitBy returned chunks when [] was expected (${tc.name})`,
          example: { case: tc.name, chunks: chunks.map(fmtInterval) },
        });
      }
      continue;
    }
    if (tc.isProbe) {
      if (tc.name === "sub_millisecond_duration") {
        const hasFloatTs = chunks.some(
          (c) => !Number.isInteger(c.start.toMillis()) || !Number.isInteger(c.end.toMillis())
        );
        if (hasFloatTs) {
          collector.record("splitBy_sub_ms_produces_fractional_timestamps", {
            severity: "INFO",
            method: "Interval#splitBy",
            summary: "Sub-millisecond splitBy produces fractional DateTime timestamps",
            example: {
              case: tc.name,
              chunkCount: chunks.length,
              firstChunkMs: [chunks[0].start.toMillis(), chunks[0].end.toMillis()],
              firstChunkISO: chunks[0].toISO(),
            },
          });
        }
      }
      if (chunks.length > 0) {
        verifyPartitionInvariants(collector, "splitBy", tc.iv, chunks, { context: tc.name });
      }
      continue;
    }

    if (tc.expectNonEmpty && chunks.length === 0) {
      const durObj = Duration.fromDurationLike(tc.dur);
      const endMs = tc.iv.end.toMillis();
      let prevMs = tc.iv.start.toMillis();
      let hasZeroStepCollision = false;
      for (let stepIdx = 1; stepIdx <= 20 && prevMs < endMs; stepIdx++) {
        const candidate = tc.iv.start.plus(durObj.mapUnits((x) => x * stepIdx));
        if (!candidate.isValid) break;
        const candMs = candidate.toMillis();
        if (candMs === prevMs) {
          hasZeroStepCollision = true;
          break;
        }
        if (candMs < prevMs) break;
        prevMs = candMs;
      }
      if (hasZeroStepCollision) {
        collector.record("splitBy_aborts_on_skipped_day_collision", {
          severity: "P0",
          method: "Interval#splitBy",
          summary:
            "Interval#splitBy({ days: 1 }) aborts and returns [] across 24h dateline-skip days",
          example: { case: tc.name, iv: fmtInterval(tc.iv), dur: tc.dur },
        });
      } else if (tc.allowPositiveOverflowClamp) {
        collector.record("splitBy_aborts_on_max_date_overflow", {
          severity: "P1",
          method: "Interval#splitBy",
          summary:
            "Interval#splitBy aborts and returns [] instead of clamping final chunk to interval.end on positive MAX_DATE overflow",
          example: { case: tc.name, iv: fmtInterval(tc.iv), dur: tc.dur },
        });
      } else {
        collector.record("splitBy_unexpected_empty", {
          severity: "P0",
          method: "Interval#splitBy",
          summary: "Interval#splitBy unexpectedly returned [] on non-colliding positive interval",
          example: { case: tc.name, iv: fmtInterval(tc.iv), dur: tc.dur },
        });
      }
      continue;
    }

    verifyPartitionInvariants(collector, "splitBy", tc.iv, chunks, { context: tc.name });

    // Independent boundary verification: build deduplicated strictly-increasing cutpoints
    // from start.plus(dur * k) so 24h dateline skips (where nextMs === prevMs) coalesce cleanly
    // and positive MAX_DATE overflow clamps cleanly to endMs.
    const durObj = Duration.fromDurationLike(tc.dur);
    const endMs = tc.iv.end.toMillis();
    const expectedPts = [tc.iv.start.toMillis()];
    for (let stepIdx = 1; expectedPts[expectedPts.length - 1] < endMs; stepIdx++) {
      const candidate = tc.iv.start.plus(durObj.mapUnits((x) => x * stepIdx));
      if (!candidate.isValid) {
        if (tc.allowPositiveOverflowClamp) {
          expectedPts.push(endMs);
        }
        break;
      }
      if (stepIdx > chunks.length + 10) break;
      const candMs = candidate.toMillis();
      const prevMs = expectedPts[expectedPts.length - 1];
      if (candMs === prevMs) continue; // deduplicate identical instant across 24h dateline skip
      if (candMs < prevMs) break;
      expectedPts.push(candMs > endMs ? endMs : candMs);
    }
    const expectedSpans = [];
    for (let k = 0; k < expectedPts.length - 1; k++) {
      expectedSpans.push([expectedPts[k], expectedPts[k + 1]]);
    }
    const luxSpans = toRefArray(chunks);
    if (!spansEqual(luxSpans, expectedSpans)) {
      collector.record("splitBy_boundary_mismatch", {
        severity: "P0",
        method: "Interval#splitBy",
        summary: "Interval#splitBy chunk boundaries disagree with deduplicated start.plus(dur * k)",
        example: {
          case: tc.name,
          luxon: fmtSpans(luxSpans),
          expected: fmtSpans(expectedSpans),
        },
      });
    }
  }

  // Non-finite duration inputs to splitBy must throw InvalidArgumentError cleanly (never hang)
  for (const [label, badDur] of [
    ["pos_inf", Infinity],
    ["neg_inf", -Infinity],
    ["nan", NaN],
    ["obj_pos_inf", { hours: Infinity }],
    ["obj_neg_inf", { hours: -Infinity }],
    ["obj_nan", { hours: NaN }],
  ]) {
    collector.check(S);
    let threw = false;
    try {
      const res = base.splitBy(badDur);
      collector.record("splitBy_nonfinite_did_not_throw", {
        severity: "P1",
        method: "Interval#splitBy",
        summary: "Interval#splitBy failed to reject non-finite duration argument",
        example: { case: label, resultCount: res.length },
      });
    } catch (err) {
      threw = true;
      if (!(err instanceof Error) || !/Invalid unit value/.test(err.message)) {
        collector.record("splitBy_nonfinite_unexpected_error", {
          severity: "P1",
          method: "Interval#splitBy",
          summary: "Interval#splitBy threw unexpected error for non-finite duration",
          example: { case: label, error: `${err.constructor?.name}: ${err.message}` },
        });
      }
    }
    if (!threw) continue;
  }

  // 3C. divideEqually
  const divCases = [
    { name: "7min_div_17", lenMs: 7 * 60_000, n: 17 },
    { name: "1000ms_div_49", lenMs: 1000, n: 49 },
    { name: "1000ms_div_3", lenMs: 1000, n: 3 },
    { name: "1000ms_div_7", lenMs: 1000, n: 7 },
    { name: "1000ms_div_29", lenMs: 1000, n: 29 },
    { name: "10ms_div_3", lenMs: 10, n: 3 },
    { name: "10ms_div_7", lenMs: 10, n: 7 },
    { name: "5ms_div_3", lenMs: 5, n: 3 },
    { name: "2ms_div_3", lenMs: 2, n: 3 },
    { name: "1ms_div_3", lenMs: 1, n: 3 },
    { name: "100ms_div_1", lenMs: 100, n: 1 },
    { name: "nonint_0_5", lenMs: 1000, n: 0.5, nonInt: true },
    { name: "nonint_1_5", lenMs: 1000, n: 1.5, nonInt: true },
    { name: "nonint_2_5", lenMs: 1000, n: 2.5, nonInt: true },
    { name: "nonint_3_9", lenMs: 1000, n: 3.9, nonInt: true },
    { name: "zero", lenMs: 1000, n: 0, expectEmpty: true },
    { name: "neg_1", lenMs: 1000, n: -1, expectEmpty: true },
    { name: "nan", lenMs: 1000, n: NaN, expectEmpty: true },
    { name: "inf", lenMs: 1000, n: Infinity, expectEmpty: true },
    { name: "neg_inf", lenMs: 1000, n: -Infinity, expectEmpty: true },
    { name: "empty_div_3", lenMs: 0, n: 3, expectEmpty: true },
  ];

  for (const lenMs of [100, 1000, 60_000, 3600_000, 86400_000]) {
    for (const n of [3, 6, 7, 9, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 49, 53, 59, 61, 97]) {
      divCases.push({ name: `sweep_${lenMs}_div_${n}`, lenMs, n });
    }
  }

  for (const tc of divCases) {
    collector.check(S, 3);
    const startMs = Date.UTC(2024, 5, 1, 12, 0, 0);
    const iv = Interval.fromDateTimes(
      DateTime.fromMillis(startMs, { zone: "UTC" }),
      DateTime.fromMillis(startMs + tc.lenMs, { zone: "UTC" })
    );
    const parts = iv.divideEqually(tc.n);

    if (tc.expectEmpty) {
      if (parts.length !== 0) {
        collector.record("divideEqually_should_be_empty", {
          severity: "P1",
          method: "Interval#divideEqually",
          summary: `Interval#divideEqually(${tc.n}) should return []`,
          example: { case: tc.name, lenMs: tc.lenMs, n: tc.n, count: parts.length },
        });
      }
      continue;
    }

    if (tc.nonInt) {
      // Unified contract: non-integer n should safely return [] (never silently drop tail).
      // Only flag when parts.length > 0 (e.g. 2.5 returning 2 parts dropping last 200ms).
      if (parts.length > 0) {
        const lastEnd = parts[parts.length - 1].end.toMillis();
        collector.record("divideEqually_non_integer_n_drops_tail", {
          severity: "P1",
          method: "Interval#divideEqually",
          summary:
            "Interval#divideEqually(nonInteger) silently drops trailing partial chunk via .slice(0, n)",
          example: {
            case: tc.name,
            lenMs: tc.lenMs,
            n: tc.n,
            partsCount: parts.length,
            coveredMs: lastEnd - startMs,
            droppedMs: startMs + tc.lenMs - lastEnd,
          },
        });
      }
      continue;
    }

    if (parts.length !== tc.n) {
      collector.record("divideEqually_wrong_part_count", {
        severity: "P1",
        method: "Interval#divideEqually",
        summary: "Interval#divideEqually(n) did not return n parts",
        example: { case: tc.name, lenMs: tc.lenMs, n: tc.n, actualCount: parts.length },
      });
    }

    if (parts.length > 0) {
      const lastEnd = parts[parts.length - 1].end.toMillis();
      const gapMs = startMs + tc.lenMs - lastEnd;
      if (gapMs !== 0) {
        collector.record("divideEqually_float_slice_drops_end", {
          severity: "P1",
          method: "Interval#divideEqually",
          summary: "Interval#divideEqually(n) last part end does not reach interval.end",
          example: {
            case: tc.name,
            lenMs: tc.lenMs,
            n: tc.n,
            expectedEndMs: startMs + tc.lenMs,
            actualLastEndMs: lastEnd,
            droppedMs: gapMs,
          },
        });
      }

      const nonIntEndpoints = parts.filter(
        (p) => !Number.isInteger(p.start.toMillis()) || !Number.isInteger(p.end.toMillis())
      );
      if (nonIntEndpoints.length > 0) {
        collector.record("divideEqually_fractional_ms_timestamps", {
          severity: "INFO",
          method: "Interval#divideEqually",
          summary: "Indivisible milliseconds yield fractional DateTime timestamps",
          example: {
            case: tc.name,
            lenMs: tc.lenMs,
            n: tc.n,
            firstEndMs: parts[0].end.toMillis(),
            firstEndISO: parts[0].end.toISO(),
          },
        });
      }

      for (let i = 1; i < parts.length; i++) {
        if (parts[i - 1].end.toMillis() !== parts[i].start.toMillis()) {
          collector.record("divideEqually_discontiguous", {
            severity: "P0",
            method: "Interval#divideEqually",
            summary: "Interval#divideEqually emitted discontiguous parts",
            example: { case: tc.name, index: i },
          });
          break;
        }
      }
    }
  }
}

// ============================================================================
// SUITE 4: Calendar Counting (Interval#count) vs Native Temporal
// ============================================================================
function runSuiteCount({ DateTime, Interval, collector, rng, trials }) {
  const S = "calendar_count";
  const units = [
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

  const structuredCountCases = [
    {
      name: "sao_paulo_2018_spring_day",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2018-11-04T00:00:00[America/Sao_Paulo]", { setZone: true }).startOf(
          "day"
        ),
        DateTime.fromISO("2018-11-05T00:00:00[America/Sao_Paulo]", { setZone: true }).startOf("day")
      ),
    },
    {
      name: "asuncion_2023_spring_month",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-10-01T00:00:00[America/Asuncion]", { setZone: true }).startOf(
          "month"
        ),
        DateTime.fromISO("2023-11-01T00:00:00[America/Asuncion]", { setZone: true }).startOf(
          "month"
        )
      ),
    },
    {
      name: "havana_2025_spring_day",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2025-03-09T01:00:00-04:00", { zone: "America/Havana" }),
        DateTime.fromISO("2025-03-10T00:00:00-04:00", { zone: "America/Havana" })
      ),
    },
    {
      name: "havana_2020_fall_day",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2020-11-01T00:00:00-04:00", { zone: "America/Havana" }),
        DateTime.fromISO("2020-11-02T00:00:00-05:00", { zone: "America/Havana" })
      ),
    },
    {
      name: "havana_2020_fall_fold_hours",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2020-11-01T00:00:00-04:00", { zone: "America/Havana" }),
        DateTime.fromISO("2020-11-01T00:30:00-05:00", { zone: "America/Havana" })
      ),
    },
    {
      name: "ny_2024_fall_fold_1h30m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" })
      ),
    },
    {
      name: "ny_2024_fall_full_2h_fold",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
      ),
    },
    {
      name: "ny_2024_spring_gap_1h",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-03-10T01:00:00-05:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-03-10T03:00:00-04:00", { zone: "America/New_York" })
      ),
    },
    {
      name: "lord_howe_fall_1h30m_exact",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-04-02T01:00:00+11:00", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-04-02T02:00:00+10:30", { zone: "Australia/Lord_Howe" })
      ),
    },
    {
      name: "lord_howe_fall_mid_hour",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-04-02T00:30:00+11:00", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-04-02T02:00:00+10:30", { zone: "Australia/Lord_Howe" })
      ),
    },
    {
      name: "lord_howe_spring_30m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2023-10-01T01:00:00+10:30", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-10-01T03:00:00+11:00", { zone: "Australia/Lord_Howe" })
      ),
    },
    {
      name: "moncton_2006_0001_fall",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2006-10-28T23:30:00-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("2006-10-29T00:30:00-04:00", { zone: "America/Moncton" })
      ),
    },
    {
      name: "moncton_1995_0001_5m_backward_day",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }).plus({
          minutes: 5,
        })
      ),
    },
    {
      name: "moncton_1995_0001_65m_superset",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }).plus({
          minutes: 65,
        })
      ),
    },
    {
      name: "moncton_1995_0001_oct28_wrapper",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1995-10-28T23:30:00-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("1995-10-28T23:30:00-04:00", { zone: "America/Moncton" })
      ),
    },
    {
      name: "st_johns_1988_0001_5m_2h_fallback",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }).plus({
          minutes: 5,
        })
      ),
    },
    {
      name: "st_johns_1988_0001_125m_superset",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }).plus({
          minutes: 125,
        })
      ),
    },
    {
      name: "st_johns_2009_0001_month_5m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }).plus({
          minutes: 5,
        })
      ),
    },
    {
      name: "st_johns_2009_0001_month_65m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }).plus({
          minutes: 65,
        })
      ),
    },
    {
      name: "anchorage_1867_dateline_1h",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }),
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }).plus({
          hours: 1,
        })
      ),
    },
    {
      name: "anchorage_1867_dateline_25h",
      iv: Interval.fromDateTimes(
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }),
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }).plus({
          hours: 25,
        })
      ),
    },
    {
      name: "havana_2020_midnight_fold_cross",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2020-10-31T23:55:00-04:00", { zone: "America/Havana" }),
        DateTime.fromISO("2020-11-01T00:05:00-05:00", { zone: "America/Havana" })
      ),
    },
    {
      name: "apia_2011_skipped_dec30",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2011-12-29T12:00:00-10:00", { zone: "Pacific/Apia" }),
        DateTime.fromISO("2011-12-31T12:00:00+14:00", { zone: "Pacific/Apia" })
      ),
      isSkippedDate: true,
    },
    {
      name: "leap_feb28_to_mar01",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 2, 28), DateTime.utc(2024, 3, 1)),
    },
    {
      name: "nonleap_feb28_to_mar01",
      iv: Interval.fromDateTimes(DateTime.utc(2023, 2, 28), DateTime.utc(2023, 3, 1)),
    },
    {
      name: "empty_at_midnight",
      iv: Interval.fromDateTimes(DateTime.utc(2024, 5, 1, 0, 0), DateTime.utc(2024, 5, 1, 0, 0)),
      isEmpty: true,
    },
    {
      name: "empty_at_noon",
      iv: Interval.fromDateTimes(
        DateTime.utc(2024, 5, 1, 12, 30, 45, 500),
        DateTime.utc(2024, 5, 1, 12, 30, 45, 500)
      ),
      isEmpty: true,
    },
    {
      name: "cross_zone_kiritimati_to_niue_30m",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-06-02T00:30:00+14:00", { zone: "Pacific/Kiritimati" }),
        DateTime.fromISO("2024-06-01T00:00:00-11:00", { zone: "Pacific/Niue" })
      ),
      isCrossZone: true,
    },
    {
      name: "cross_zone_utc_to_ny_1h",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2024-06-02T01:00:00Z", { zone: "UTC" }),
        DateTime.fromISO("2024-06-01T22:00:00-04:00", { zone: "America/New_York" })
      ),
      isCrossZone: true,
    },
    {
      name: "cross_zone_tokyo_to_utc_year_boundary",
      iv: Interval.fromDateTimes(
        DateTime.fromISO("2025-01-01T01:00:00+09:00", { zone: "Asia/Tokyo" }),
        DateTime.fromISO("2024-12-31T18:00:00Z", { zone: "UTC" })
      ),
      isCrossZone: true,
    },
  ];

  for (let i = 0; i < Math.floor(trials / 2); i++) {
    const anchor = rng.pick(DST_ANCHORS);
    const z = anchor.zone;
    const baseMs = DateTime.fromISO(anchor.iso, { setZone: true }).toMillis();
    const s = DateTime.fromMillis(baseMs + rng.int(-72, 24) * 3600_000 + rng.int(0, 59) * 60_000, {
      zone: z,
    });
    const e = DateTime.fromMillis(
      s.toMillis() + rng.int(1, 200) * 3600_000 + rng.int(0, 59) * 60_000,
      { zone: z }
    );
    structuredCountCases.push({ name: `fuzz_count_${i}`, iv: Interval.fromDateTimes(s, e) });
  }

  for (const tc of structuredCountCases) {
    for (const unit of units) {
      collector.check(S);
      const luxCount = tc.iv.count(unit);
      const refCount = refCountWithTemporal(tc.iv, unit);

      if (luxCount !== refCount) {
        if (tc.isEmpty) {
          collector.record("count_empty_interval_inconsistent", {
            severity: "P1",
            method: "Interval#count",
            summary: "Empty interval [t,t).count(unit) returns 1 mid-unit vs 0 on boundary",
            example: {
              case: tc.name,
              unit,
              iv: fmtInterval(tc.iv),
              luxon: luxCount,
              refEmptyCount: 0,
            },
          });
        } else if (tc.isCrossZone) {
          collector.record("count_cross_zone_zero_or_negative", {
            severity: "P0",
            method: "Interval#count",
            summary:
              "Cross-zone Interval#count() returns 0 or negative for valid positive interval",
            example: {
              case: tc.name,
              unit,
              iv: fmtInterval(tc.iv),
              lengthMinutes: tc.iv.length("minutes"),
              luxon: luxCount,
              refInStartZone: refCount,
            },
          });
        } else if (unit === "hours" && intervalInvolvesOffsetTransitionOrFold(tc.iv)) {
          collector.record("count_hours_dst_fold_mismatch", {
            severity: "P1",
            method: "Interval#count",
            summary: "Interval#count('hours') miscounts across DST fall-back fold or 30-min shift",
            example: {
              case: tc.name,
              unit,
              iv: fmtInterval(tc.iv),
              lengthHours: tc.iv.length("hours"),
              luxon: luxCount,
              refDistinctHourSlots: refCount,
            },
          });
        } else {
          collector.record(`count_${unit}_mismatch`, {
            severity: "P0",
            method: "Interval#count",
            summary: `Interval#count('${unit}') disagrees with independent Temporal calendar count`,
            example: {
              case: tc.name,
              unit,
              iv: fmtInterval(tc.iv),
              luxon: luxCount,
              ref: refCount,
            },
          });
        }
      }

      if (tc.isSkippedDate && unit === "days") {
        const existingDays = refExistingLocalDates(tc.iv);
        if (luxCount !== existingDays) {
          collector.record("count_days_skipped_dateline_mismatch", {
            severity: "P0",
            method: "Interval#count",
            summary:
              "Interval#count('days') disagrees with existing local dates across skipped dateline date",
            example: {
              case: tc.name,
              iv: fmtInterval(tc.iv),
              luxon: luxCount,
              ref: refCount,
              actualExistingLocalDates: existingDays,
            },
          });
        }
      }
    }
  }

  // 4B. useLocaleWeeks across custom firstDay 1..7 + DST & backward date-rollovers
  for (let firstDay = 1; firstDay <= 7; firstDay++) {
    for (const z of [
      "UTC",
      "America/New_York",
      "America/Sao_Paulo",
      "America/Havana",
      "Australia/Lord_Howe",
    ]) {
      collector.check(S);
      const s = DateTime.fromISO("2024-03-08T12:00:00", { zone: z, locale: "en-US" }).reconfigure({
        weekSettings: { firstDay, minimalDays: 4, weekend: [6, 7] },
      });
      const e = DateTime.fromISO("2024-03-22T12:00:00", { zone: z, locale: "de-DE" });
      const iv = Interval.fromDateTimes(s, e);
      const lux = iv.count("weeks", { useLocaleWeeks: true });
      const ref = refCountWithTemporal(iv, "weeks", { firstDay });
      if (lux !== ref) {
        collector.record("count_useLocaleWeeks_mismatch", {
          severity: "P1",
          method: "Interval#count",
          summary: "Interval#count('weeks', { useLocaleWeeks: true }) disagrees with Temporal",
          example: { zone: z, firstDay, iv: fmtInterval(iv), luxon: lux, ref },
        });
      }
    }
  }
  for (const [label, sBase, dur, firstDays] of [
    [
      "st_johns_2009_0001_5m",
      DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns", locale: "en-US" }),
      { minutes: 5 },
      [1, 7],
    ],
    [
      "st_johns_2009_0001_65m",
      DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns", locale: "en-US" }),
      { minutes: 65 },
      [1, 7],
    ],
    [
      "anchorage_1867_1h",
      DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), {
        zone: "America/Anchorage",
        locale: "en-US",
      }),
      { hours: 1 },
      [1, 6],
    ],
  ]) {
    for (const firstDay of firstDays) {
      collector.check(S);
      const s = sBase.reconfigure({ weekSettings: { firstDay, minimalDays: 4, weekend: [6, 7] } });
      const iv = Interval.fromDateTimes(s, s.plus(dur));
      const lux = iv.count("weeks", { useLocaleWeeks: true });
      const ref = refCountWithTemporal(iv, "weeks", { firstDay });
      if (lux !== ref) {
        collector.record("count_useLocaleWeeks_backward_jump_mismatch", {
          severity: "P1",
          method: "Interval#count",
          summary:
            "Interval#count('weeks', { useLocaleWeeks: true }) disagrees with Temporal across backward date rollover",
          example: { case: label, firstDay, iv: fmtInterval(iv), luxon: lux, ref },
        });
      }
    }
  }

  // 4C. Monotonicity invariant: A ⊂ B => count(A) <= count(B) (hours + calendar units on backward rollovers)
  const monotonicityPairs = [
    {
      name: "lord_howe_spring_subset_exceeds_superset",
      units: ["hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromISO("2023-10-01T01:30:00+10:30", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-10-01T02:45:00+11:00", { zone: "Australia/Lord_Howe" })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromISO("2023-10-01T01:00:00+10:30", { zone: "Australia/Lord_Howe" }),
        DateTime.fromISO("2023-10-01T03:00:00+11:00", { zone: "Australia/Lord_Howe" })
      ),
    },
    {
      name: "ny_fall_second_1am_30m_overcount",
      units: ["hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
        DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
      ),
    },
    {
      name: "moncton_1995_0001_5m_vs_65m",
      units: ["days", "weeks", "months", "quarters", "years", "hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }).plus({
          minutes: 5,
        })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }),
        DateTime.fromISO("1995-10-29T00:00:30-03:00", { zone: "America/Moncton" }).plus({
          minutes: 65,
        })
      ),
    },
    {
      name: "st_johns_1988_0001_5m_vs_125m",
      units: ["days", "weeks", "months", "quarters", "years", "hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }).plus({
          minutes: 5,
        })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("1988-10-30T00:00:30-01:30", { zone: "America/St_Johns" }).plus({
          minutes: 125,
        })
      ),
    },
    {
      name: "st_johns_2009_0001_month_5m_vs_65m",
      units: ["days", "weeks", "months", "quarters", "years", "hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }).plus({
          minutes: 5,
        })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }),
        DateTime.fromISO("2009-11-01T00:00:30-02:30", { zone: "America/St_Johns" }).plus({
          minutes: 65,
        })
      ),
    },
    {
      name: "anchorage_1867_1h_vs_25h",
      units: ["days", "weeks", "months", "quarters", "years", "hours"],
      inner: Interval.fromDateTimes(
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }),
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }).plus({
          hours: 1,
        })
      ),
      outer: Interval.fromDateTimes(
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }),
        DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), { zone: "America/Anchorage" }).plus({
          hours: 25,
        })
      ),
    },
  ];

  for (const mp of monotonicityPairs) {
    for (const unit of mp.units) {
      collector.check(S, 3);
      const cIn = mp.inner.count(unit);
      const cOut = mp.outer.count(unit);
      const refIn = refCountWithTemporal(mp.inner, unit);
      const refOut = refCountWithTemporal(mp.outer, unit);
      if (cIn > cOut) {
        collector.record(`count_${unit}_violates_monotonicity`, {
          severity: "P0",
          method: "Interval#count",
          summary: `Interval#count('${unit}') violates subset monotonicity (A ⊂ B yet count(A) > count(B))`,
          example: {
            case: mp.name,
            unit,
            inner: fmtInterval(mp.inner),
            outer: fmtInterval(mp.outer),
            innerCount: cIn,
            outerCount: cOut,
            refInner: refIn,
            refOuter: refOut,
          },
        });
      }
      if (cIn !== refIn) {
        collector.record(
          unit === "hours" ? "count_hours_dst_fold_mismatch" : `count_${unit}_mismatch`,
          {
            severity: unit === "hours" ? "P1" : "P0",
            method: "Interval#count",
            summary: `Interval#count('${unit}') disagrees with independent Temporal reference on subset`,
            example: {
              case: mp.name,
              unit,
              iv: fmtInterval(mp.inner),
              luxon: cIn,
              ref: refIn,
            },
          }
        );
      }
      if (cOut !== refOut) {
        collector.record(
          unit === "hours" ? "count_hours_dst_fold_mismatch" : `count_${unit}_mismatch`,
          {
            severity: unit === "hours" ? "P1" : "P0",
            method: "Interval#count",
            summary: `Interval#count('${unit}') disagrees with independent Temporal reference on superset`,
            example: {
              case: mp.name,
              unit,
              iv: fmtInterval(mp.outer),
              luxon: cOut,
              ref: refOut,
            },
          }
        );
      }
    }
  }

  // 4D. Multi-Century, Southern Hemisphere, Far-Future Horizon, and 1840 LMT Monotonicity
  //     (Audit Commit B / Bug #2a: zero 200-year cutoff cliff; exact delta parity vs Temporal)
  const YEAR365_MS = 365 * ORACLE_DAY_MS;
  const HOUR_MS = 3_600_000;
  const longSpanChains = [
    {
      name: "lord_howe_199y_to_600y",
      zone: "Australia/Lord_Howe",
      startIso: "2090-06-15T12:00:00",
      units: ["hours", "minutes"],
      spanOffsetsMs: [
        199 * YEAR365_MS,
        200 * YEAR365_MS,
        200 * YEAR365_MS + HOUR_MS,
        201 * YEAR365_MS,
        600 * YEAR365_MS,
      ],
    },
    {
      name: "lord_howe_historical_lmt_subminute",
      zone: "Australia/Lord_Howe",
      startIso: "1824-06-15T12:00:00",
      units: ["hours", "minutes"],
      endIsos: ["1845-06-15T12:00:00", "1900-06-15T12:00:00", "2105-06-15T12:00:30"],
    },
    {
      name: "chatham_199y_to_600y",
      zone: "Pacific/Chatham",
      startIso: "2090-06-15T12:00:00",
      units: ["hours"],
      spanOffsetsMs: [
        199 * YEAR365_MS,
        200 * YEAR365_MS,
        200 * YEAR365_MS + HOUR_MS,
        201 * YEAR365_MS,
        600 * YEAR365_MS,
      ],
    },
    {
      name: "casablanca_far_future_ramadan_horizon",
      zone: "Africa/Casablanca",
      startIso: "2045-06-15T12:00:00",
      units: ["hours"],
      endIsos: [
        "2050-06-15T12:00:00",
        "2085-06-15T12:00:00",
        "2087-06-15T12:00:00",
        "2100-06-15T12:00:00",
        "2400-06-15T12:00:00",
      ],
    },
    {
      name: "gaza_far_future_ramadan_horizon",
      zone: "Asia/Gaza",
      startIso: "2045-06-15T12:00:00",
      units: ["hours"],
      endIsos: [
        "2050-06-15T12:00:00",
        "2075-06-15T12:00:00",
        "2100-06-15T12:00:00",
        "2400-06-15T12:00:00",
      ],
    },
    {
      name: "ny_1840_lmt_historical_span",
      zone: "America/New_York",
      startIso: "1830-06-15T12:00:00",
      units: ["hours"],
      endIsos: ["1850-06-15T12:00:00", "2105-06-15T12:00:00"],
    },
    {
      name: "ny_1839_to_2105_boundary",
      zone: "America/New_York",
      startIso: "1839-06-15T12:00:00",
      units: ["hours"],
      endIsos: ["1850-06-15T12:00:00", "2105-06-15T12:00:00"],
    },
    {
      name: "london_1840_lmt_historical_span",
      zone: "Europe/London",
      startIso: "1830-06-15T12:00:00",
      units: ["hours", "minutes"],
      endIsos: ["1850-06-15T12:00:00"],
    },
    {
      name: "london_1839_to_2105_boundary",
      zone: "Europe/London",
      startIso: "1839-06-15T12:00:00",
      units: ["hours"],
      endIsos: ["1850-06-15T12:00:00", "2105-06-15T12:00:00"],
    },
  ];

  for (const chain of longSpanChains) {
    const start = DateTime.fromISO(chain.startIso, { zone: chain.zone });
    const ends = chain.spanOffsetsMs
      ? chain.spanOffsetsMs.map((ms) =>
          DateTime.fromMillis(start.toMillis() + ms, { zone: chain.zone })
        )
      : chain.endIsos.map((iso) => DateTime.fromISO(iso, { zone: chain.zone }));
    const ivs = ends.map((e) => Interval.fromDateTimes(start, e));

    for (const unit of chain.units) {
      let prevLux = null;
      let prevRef = null;
      let prevIv = null;
      for (const curIv of ivs) {
        collector.check(S, 2);
        const lux = curIv.count(unit);
        const ref = refCountWithTemporal(curIv, unit);
        if (lux !== ref) {
          collector.record(`count_long_span_${unit}_mismatch`, {
            severity: "P0",
            method: "Interval#count",
            summary: `Interval#count('${unit}') disagrees with exact Temporal segment sum on multi-century span`,
            example: {
              case: chain.name,
              unit,
              iv: fmtInterval(curIv),
              luxon: lux,
              ref,
              delta: lux - ref,
            },
          });
        }
        if (prevLux !== null && lux < prevLux) {
          collector.record(`count_long_span_${unit}_violates_monotonicity`, {
            severity: "P0",
            method: "Interval#count",
            summary: `Interval#count('${unit}') drops non-monotonically when extending multi-century interval`,
            example: {
              case: chain.name,
              unit,
              shorterIv: fmtInterval(prevIv),
              longerIv: fmtInterval(curIv),
              shorterCount: prevLux,
              longerCount: lux,
              drop: lux - prevLux,
              expectedDelta: ref - prevRef,
            },
          });
        }
        prevLux = lux;
        prevRef = ref;
        prevIv = curIv;
      }
    }
  }
}

// ============================================================================
// SUITE 5: Interval.fromISO Differential & Adversarial Oracle
// ============================================================================
function runSuiteFromISO({ DateTime, Interval, Settings, collector, rng, trials }) {
  const S = "fromISO";

  const validCases = [
    {
      text: "2020-01-01T00:00:00[America/New_York]/2020-01-02T00:00:00[America/New_York]",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2020-01-01T00:00:00[America/New_York]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2020-01-02T00:00:00[America/New_York]")
        .epochMilliseconds,
      expStartZone: "America/New_York",
      expEndZone: "America/New_York",
    },
    {
      text: "2020-01-01T00:00:00[America/Argentina/Buenos_Aires]/P1D",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2020-01-01T00:00:00[America/Argentina/Buenos_Aires]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from(
        "2020-01-01T00:00:00[America/Argentina/Buenos_Aires]"
      ).add({ days: 1 }).epochMilliseconds,
      expStartZone: "America/Argentina/Buenos_Aires",
      expEndZone: "America/Argentina/Buenos_Aires",
    },
    {
      text: "P1D/2020-01-02T00:00:00[America/Argentina/Buenos_Aires]",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from(
        "2020-01-02T00:00:00[America/Argentina/Buenos_Aires]"
      ).subtract({ days: 1 }).epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2020-01-02T00:00:00[America/Argentina/Buenos_Aires]")
        .epochMilliseconds,
      expStartZone: "America/Argentina/Buenos_Aires",
      expEndZone: "America/Argentina/Buenos_Aires",
    },
    {
      text: "2024-11-03T05:30:00Z[America/New_York]/2024-11-03T06:30:00Z[America/New_York]",
      opts: { setZone: true },
      expStart: Date.UTC(2024, 10, 3, 5, 30),
      expEnd: Date.UTC(2024, 10, 3, 6, 30),
      expStartZone: "America/New_York",
      expEndZone: "America/New_York",
    },
    {
      text: "2024-11-03T01:30:00-04:00[America/New_York]/2024-11-03T01:30:00-05:00[America/New_York]",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2024-11-03T01:30:00-04:00[America/New_York]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2024-11-03T01:30:00-05:00[America/New_York]")
        .epochMilliseconds,
      expStartZone: "America/New_York",
      expEndZone: "America/New_York",
    },
    {
      text: "2024-03-10T01:00:00[America/New_York]/PT2H",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2024-03-10T01:00:00[America/New_York]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2024-03-10T01:00:00[America/New_York]").add({ hours: 2 })
        .epochMilliseconds,
      expStartZone: "America/New_York",
      expEndZone: "America/New_York",
    },
    {
      text: "2024-06-01T12:00:00Z/PT0S",
      opts: { setZone: true },
      expStart: Date.UTC(2024, 5, 1, 12),
      expEnd: Date.UTC(2024, 5, 1, 12),
      expStartZone: "UTC",
      expEndZone: "UTC",
    },
    {
      text: "PT0S/2024-06-01T12:00:00Z",
      opts: { setZone: true },
      expStart: Date.UTC(2024, 5, 1, 12),
      expEnd: Date.UTC(2024, 5, 1, 12),
      expStartZone: "UTC",
      expEndZone: "UTC",
    },
    {
      text: "2024-03-10T01:30:00[America/New_York]/03:30",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2024-03-10T01:30:00[America/New_York]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2024-03-10T03:30:00[America/New_York]")
        .epochMilliseconds,
      expStartZone: "America/New_York",
      expEndZone: "America/New_York",
    },
    {
      text: "2024-06-01T09:00:00+02:00/17:30",
      opts: { zone: "Asia/Tokyo" },
      expStart: Date.UTC(2024, 5, 1, 7, 0),
      expEnd: Date.UTC(2024, 5, 1, 15, 30),
      expStartZone: "Asia/Tokyo",
      expEndZone: "Asia/Tokyo",
    },
    {
      text: "2024-02-29T00:00:00Z/P1Y",
      opts: { setZone: true },
      expStart: Date.UTC(2024, 1, 29),
      expEnd: Date.UTC(2025, 1, 28),
      expStartZone: "UTC",
      expEndZone: "UTC",
    },
    {
      text: "2024-06-01T09:00:00[America/New_York]/15:30[Europe/London]",
      opts: { setZone: true },
      expStart: Temporal.ZonedDateTime.from("2024-06-01T09:00:00[America/New_York]")
        .epochMilliseconds,
      expEnd: Temporal.ZonedDateTime.from("2024-06-01T15:30:00[Europe/London]").epochMilliseconds,
      expStartZone: "America/New_York",
      expEndZone: "Europe/London",
    },
  ];

  for (let i = 0; i < Math.floor(trials / 2); i++) {
    const z1 = rng.pick(ZONES.filter((z) => !z.startsWith("UTC+")));
    const z2 = rng.pick(ZONES.filter((z) => !z.startsWith("UTC+")));
    const anchor = DateTime.fromISO(rng.pick(DST_ANCHORS).iso, { setZone: true }).toMillis();
    const s = anchor + rng.int(-48, 48) * 1800_000;
    const e = s + rng.int(0, 72) * 1800_000;
    const sZdt = Temporal.Instant.fromEpochMilliseconds(s).toZonedDateTimeISO(z1);
    const eZdt = Temporal.Instant.fromEpochMilliseconds(e).toZonedDateTimeISO(z2);
    validCases.push({
      text: `${sZdt.toString()}/${eZdt.toString()}`,
      opts: { setZone: true },
      expStart: s,
      expEnd: e,
      expStartZone: z1,
      expEndZone: z2,
    });
  }

  for (const tc of validCases) {
    collector.check(S);
    const iv = Interval.fromISO(tc.text, tc.opts);
    if (!iv.isValid) {
      collector.record("fromISO_valid_rejected", {
        severity: "P1",
        method: "Interval.fromISO",
        summary: "Interval.fromISO rejected valid ISO 8601 interval string",
        example: {
          text: tc.text,
          opts: tc.opts,
          invalidReason: iv.invalidReason,
          explanation: iv.invalidExplanation,
        },
      });
      continue;
    }
    if (
      iv.start.toMillis() !== tc.expStart ||
      iv.end.toMillis() !== tc.expEnd ||
      iv.start.zoneName !== tc.expStartZone ||
      iv.end.zoneName !== tc.expEndZone
    ) {
      collector.record("fromISO_value_mismatch", {
        severity: "P0",
        method: "Interval.fromISO",
        summary: "Interval.fromISO parsed wrong instant or zone compared to Temporal",
        example: {
          text: tc.text,
          opts: tc.opts,
          luxon: {
            start: iv.start.toMillis(),
            end: iv.end.toMillis(),
            sZone: iv.start.zoneName,
            eZone: iv.end.zoneName,
          },
          expected: {
            start: tc.expStart,
            end: tc.expEnd,
            sZone: tc.expStartZone,
            eZone: tc.expEndZone,
          },
        },
      });
    }
  }

  const invalidCases = [
    { text: null, reason: "unparsable" },
    { text: undefined, reason: "unparsable" },
    { text: 12345, reason: "unparsable" },
    { text: "", reason: "unparsable" },
    { text: "/", reason: "unparsable" },
    { text: "/2020-01-02T00:00Z", reason: "unparsable" },
    { text: "2020-01-01T00:00Z/", reason: "unparsable" },
    { text: "R5/2008-03-01T13:00:00Z/P1Y", reason: "unparsable" },
    { text: "2020-01-01T00:00[America/New_York/2020-01-02T00:00", reason: "unparsable" },
    { text: "2020-01-01T00:00]/2020-01-02T00:00", reason: "unparsable" },
    { text: "2020-01-01T00:00[America/New_York]]/2020-01-02T00:00", reason: "unparsable" },
    { text: "2020-01-01/2020-01-02/2020-01-03", reason: "unparsable" },
    { text: "2020-01-02T00:00Z/2020-01-01T00:00Z", reason: "end before start" },
    { text: "2020-01-02T00:00Z/-P1D", reason: "end before start" },
    { text: "-P1D/2020-01-02T00:00Z", reason: "end before start" },
  ];

  for (const tc of invalidCases) {
    collector.check(S);
    let iv;
    try {
      iv = Interval.fromISO(tc.text, { setZone: true });
    } catch (err) {
      collector.record("fromISO_throws_on_bad_input", {
        severity: "P1",
        method: "Interval.fromISO",
        summary: "Interval.fromISO throws instead of returning Invalid Interval",
        example: { text: tc.text, error: `${err.name}: ${err.message}` },
      });
      continue;
    }
    if (iv.isValid) {
      collector.record("fromISO_accepted_invalid_input", {
        severity: "P1",
        method: "Interval.fromISO",
        summary: "Interval.fromISO accepted malformed/backwards input as valid",
        example: { text: tc.text, luxon: fmtInterval(iv) },
      });
    } else if (tc.reason && iv.invalidReason !== tc.reason) {
      collector.record("fromISO_wrong_invalid_reason", {
        severity: "P2",
        method: "Interval.fromISO",
        summary: "Interval.fromISO returned unexpected invalidReason",
        example: { text: tc.text, luxonReason: iv.invalidReason, expectedReason: tc.reason },
      });
    }
  }

  for (const text of [
    "2020-01-01T00:00:00[America/New_York]/P1D",
    "P1D/2020-01-02T00:00:00[America/New_York]",
    "2020-01-01T00:00:00[America/New_York]/2020-01-02T00:00:00[America/New_York]",
  ]) {
    collector.check(S);
    Settings.throwOnInvalid = true;
    try {
      const iv = Interval.fromISO(text, { setZone: true });
      if (!iv.isValid) {
        collector.record("fromISO_throwOnInvalid_invalid", {
          severity: "P1",
          method: "Interval.fromISO",
          summary: "Interval.fromISO returned invalid under throwOnInvalid=true",
          example: { text },
        });
      }
    } catch (err) {
      collector.record("fromISO_throws_valid_under_throwOnInvalid", {
        severity: "P1",
        method: "Interval.fromISO",
        summary: "Interval.fromISO throws on valid ISO interval when Settings.throwOnInvalid=true",
        example: { text, error: `${err.name}: ${err.message}` },
      });
    } finally {
      Settings.throwOnInvalid = false;
    }
  }

  // Under Settings.throwOnInvalid = true, malformed intervals must throw InvalidIntervalError (not InvalidDurationError)
  for (const text of ["2020-01-01/bad", "bad/2020-01-01"]) {
    collector.check(S);
    Settings.throwOnInvalid = true;
    try {
      Interval.fromISO(text);
      collector.record("fromISO_throwOnInvalid_did_not_throw", {
        severity: "P1",
        method: "Interval.fromISO",
        summary:
          "Interval.fromISO did not throw on malformed input under Settings.throwOnInvalid=true",
        example: { text },
      });
    } catch (err) {
      const ctorName = err && err.constructor ? err.constructor.name : "";
      if (ctorName === "InvalidDurationError") {
        collector.record("fromISO_throwOnInvalid_leaks_duration_error", {
          severity: "P1",
          method: "Interval.fromISO",
          summary:
            "Under Settings.throwOnInvalid=true, malformed Interval.fromISO throws InvalidDurationError instead of InvalidIntervalError",
          example: { text, errorType: ctorName, message: err.message },
        });
      } else if (
        ctorName !== "InvalidIntervalError" ||
        !/^Invalid Interval:/.test(err.message || "")
      ) {
        collector.record("fromISO_throwOnInvalid_unexpected_error", {
          severity: "P1",
          method: "Interval.fromISO",
          summary:
            "Under Settings.throwOnInvalid=true, malformed Interval.fromISO threw unexpected error",
          example: { text, errorType: ctorName, message: err && err.message },
        });
      }
    } finally {
      Settings.throwOnInvalid = false;
    }
  }
}

// ============================================================================
// Text Formatter & CLI Entrypoint
// ============================================================================
function printTextReport(report, { strict, failOnBugs, showKnown }) {
  const { env, summary } = report;
  console.log("========================================================================");
  console.log(" Luxon Interval Independent Reference Oracle Report");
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
      ? "\n[TRACKED INTERVAL BUGS — STRICT MODE FAILURE]"
      : "\n[TRACKED INTERVAL BUGS (exempt in default gate; fail under --strict)]";
    console.log(header);
    const commits = Object.keys(summary.trackedByCommit).sort();
    for (const commit of commits) {
      const items = report.trackedBugs.filter((g) => (g.plannedCommit || "Unscheduled") === commit);
      console.log(`  --- ${commit} (${items.length} tracked) ---`);
      for (const g of items) {
        console.log(`  - [${g.severity}] ${g.id} (${g.method}, count=${g.count}): ${g.summary}`);
        if (strict || failOnBugs.has(g.id) || failOnBugs.has(commit.replace(/\s+/g, ""))) {
          console.log(`      MinRepro: ${JSON.stringify(g.examples[0])}`);
        }
      }
    }
  }

  if (showKnown && report.documentedSemantics.length > 0) {
    console.log("\n[DOCUMENTED / INTENTIONAL INTERVAL SEMANTICS]");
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
      const compactCommit = (g.plannedCommit || "").replace(/\s+/g, "");
      if (failOnBugs.has(g.id) || (compactCommit && failOnBugs.has(compactCommit))) {
        return true;
      }
    }
  }
  return false;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  const report = await runIntervalOracle({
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
