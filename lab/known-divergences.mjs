/**
 * Registry of adjudicated divergences and tracked open bugs for Luxon vs Temporal.
 *
 * Two distinct buckets:
 *  1. `DOCUMENTED_DIVERGENCES` (status: 'documented-intentional'):
 *     Explicitly documented in Luxon docs or adjudicated in DECISIONS.md as intentional
 *     Luxon semantics. Always permitted by the CI gate (even under `--strict`).
 *
 *  2. `TRACKED_OPEN_BUGS` (status: 'tracked-open-bug'):
 *     Confirmed Luxon bugs on `master` that are scheduled in the hardening commit queue.
 *     - Default CI gate (`node lab/run-diff.mjs --mode=quick`): prints tracked counts and
 *       exits 0 as long as ZERO new/unexpected divergences occur.
 *     - Audit mode (`--strict`): ignores `TRACKED_OPEN_BUGS` exemptions and exits 1 with
 *       full repros for every open bug.
 *     - Once a bug is fixed, REMOVE its entries from `TRACKED_OPEN_BUGS` so the CI gate
 *       permanently enforces zero regression!
 */

export const DOCUMENTED_DIVERGENCES = Object.freeze({
  // --- DST fold disambiguation (docs/zones.md#ambiguous-times L245-L259, DECISIONS.md 2026-11-28) ---
  "creation:fromObject:fold-disambiguation-later": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L245-L259)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (docs/zones.md#ambiguous-times)",
    reason:
      "Luxon explicitly documents that ambiguous (fall-back fold) local times have undefined disambiguation and may resolve to the later valid occurrence instead of Temporal's 'compatible' (earlier) occurrence.",
  },
  "creation:fromISO:no-offset-fold-disambiguation-later": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L245-L259) & docs/parsing.md#iso-8601 (L49)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (docs/zones.md#ambiguous-times)",
    reason:
      "ISO strings with [IANA] but no numeric offset delegate to fromObject() whose fold disambiguation is intentionally undefined.",
  },
  "setZone:keepLocalTime:fold-disambiguation-later": {
    status: "documented-intentional",
    docRef: "docs/zones.md#keeplocaltime (L185-L199) & #ambiguous-times (L245-L259)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (docs/zones.md#ambiguous-times)",
    reason:
      "setZone(..., { keepLocalTime: true }) resolving a fold wall time in the target zone may pick the later valid occurrence.",
  },
  "plusMinus:land-in-fold-disambiguation-later": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L249-L257)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (docs/zones.md#ambiguous-times)",
    reason:
      "Calendar math landing in an ambiguous fold preserves prior offset guess per docs/zones.md (explicitly illustrated with 2017-11-04 +1d => -4 vs 2017-11-06 -1d => -5).",
  },
  "plusMinus:land-in-fold-with-time-component-disambiguation": {
    status: "documented-intentional",
    docRef:
      "docs/zones.md#ambiguous-times (L249-L257) & docs/math.md#math-with-multiple-units (L76-L98)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (docs/zones.md#ambiguous-times)",
    reason:
      "Mixed calendar+time arithmetic is applied highest-to-lowest order; when the calendar step lands in a fold, fold disambiguation is undefined per docs/zones.md.",
  },
  "diff:single(days):highwater-fold-disambiguation": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L245-L259) & docs/math.md#diffs (L160-L185)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (DST fold 选边传导至 diff highWater 分母)",
    reason:
      "Fractional day diff denominator differs when highWater = a.plus({ days: k+1 }) lands in a fold and Luxon picks the later valid occurrence.",
  },
  "diff:single(months):highwater-fold-disambiguation": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L245-L259) & docs/math.md#diffs (L160-L185)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (DST fold 选边传导至 diff highWater 分母)",
    reason:
      "Fractional month diff denominator differs when highWater = a.plus({ months: k+1 }) lands in a fold and Luxon picks the later valid occurrence.",
  },
  "diff:single(years):highwater-fold-disambiguation": {
    status: "documented-intentional",
    docRef: "docs/zones.md#ambiguous-times (L245-L259) & docs/math.md#diffs (L160-L185)",
    decisionRef: "DECISIONS.md (2026-11-28)",
    preliminaryVerdict: "文档有意差异 (DST fold 选边传导至 diff highWater 分母)",
    reason:
      "Fractional year diff denominator differs when highWater = a.plus({ years: k+1 }) lands in a fold and Luxon picks the later valid occurrence.",
  },

  // --- B1 (DECISIONS.md 2026-11-28): historical sub-minute ISO offset syntax ---
  "creation:fromISO:sub-minute-offset-unparsable": {
    status: "documented-intentional",
    docRef: "docs/parsing.md#iso-8601 (L47) & docs/zones.md#terminology (L20)",
    decisionRef: "DECISIONS.md#B1 (2026-11-28)",
    preliminaryVerdict: "裁决有意差异 (DECISIONS.md B1: ISO 仅支持 ±HH:MM 偏移)",
    reason:
      "Luxon docs/parsing.md specifies ±HH:MM offsets (e.g. '+06:00') and FixedOffsetZone requires integer minute offsets; historical RFC 9557 sub-minute ISO offsets (e.g. -05:29:36[Zone]) are intentionally out of scope.",
  },

  // --- B2 (DECISIONS.md 2026-11-28): diff month-end / leap-day clamping ---
  "diff:multi(Mo:D:H:M:S:ms):month-end-clamping-vs-temporal": {
    status: "documented-intentional",
    docRef: "docs/math.md#how-to-think-about-calendar-math (L47-L57) & #diffs (L160-L185)",
    decisionRef: "DECISIONS.md#B2 (2026-11-28)",
    preliminaryVerdict:
      "裁决有意差异 (DECISIONS.md B2: 月末/闰日截断满足 earlier.plus(diff) === later)",
    reason:
      "Luxon (like Moment) defines 2023-01-31 -> 2023-02-28 as { months: 1 } so earlier.plus(diff) === later (verified by existing test/datetime/diff.test.js).",
  },
  "diff:multi(Y:Mo:D:H:M:S:ms):month-end-clamping-vs-temporal": {
    status: "documented-intentional",
    docRef: "docs/math.md#how-to-think-about-calendar-math (L47-L57) & #diffs (L160-L185)",
    decisionRef: "DECISIONS.md#B2 (2026-11-28)",
    preliminaryVerdict:
      "裁决有意差异 (DECISIONS.md B2: 月末/闰日截断满足 earlier.plus(diff) === later)",
    reason:
      "Luxon defines 2023-01-31 -> 2023-02-28 as { months: 1 } and 2024-02-29 -> 2025-02-28 as { years: 1 }, preserving earlier.plus(diff) === later.",
  },

  // --- B3 (DECISIONS.md 2026-11-28): diff fold whole-day counting ---
  "diff:multi(D:H:M:S:ms):fold-instant-vs-wall-day-count": {
    status: "documented-intentional",
    docRef: "docs/zones.md#math-across-dsts (L261-L272) & docs/math.md#diffs (L160-L185)",
    decisionRef: "DECISIONS.md#B3 (2026-11-28)",
    preliminaryVerdict: "裁决有意差异 (DECISIONS.md B3: 跨 fold 按 a.plus({days:1}) <= b 计整日)",
    reason:
      "When a.plus({ days: 1 }) <= b across a fall-back fold (e.g. Oct 31 01:30 EDT -> Nov 1 01:00 EST), Luxon counts { days: 1, minutes: 30 } preserving earlier.plus(diff) === later, whereas Temporal compares wall clock and yields PT24H30M.",
  },
});

export const TRACKED_OPEN_BUGS = Object.freeze({
  // --- BUG-2 (Commit #4): fromISO discards numeric offset when [IANA] is present ---
  "creation:fromISO:roundtrip-extendedZone-loses-fold-instant": {
    bugId: "BUG-2",
    plannedCommit: "Commit #4 (fromISO offset+[IANA])",
    summary:
      "DateTime.fromISO(dt.toISO({ extendedZone: true }), { setZone: true }) discards numeric offset and fails to round-trip fold instants",
  },
  "creation:fromISO:offset-plus-iana-ignores-offset-on-fold": {
    bugId: "BUG-2",
    plannedCommit: "Commit #4 (fromISO offset+[IANA])",
    summary:
      "DateTime.fromISO('...±HH:MM[IANA]', { setZone: true }) ignores numeric offset on folds",
  },
  "creation:fromISO:utc-Z-plus-iana-ignores-Z": {
    bugId: "BUG-2",
    plannedCommit: "Commit #4 (fromISO offset+[IANA])",
    summary:
      "DateTime.fromISO('...Z[IANA]', { setZone: true }) ignores 'Z' and parses UTC wall time as local time in [IANA]",
  },

  // --- BUG-3 (Commit #5): startOf / endOf calendar units on midnight 00:00 / 00:01 folds ---
  "startEndOf:startOf(day):not-earliest-on-midnight-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('day') picks second 00:00 occurrence on midnight fold day",
  },
  "startEndOf:startOf(day):not-earliest-on-sub-minute-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('day') picks second 00:00 occurrence on historical sub-minute midnight fold day",
  },
  "startEndOf:startOf(day):not-earliest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('day') misses earliest 00:00 on discontinuous 00:01 AM fallback day (e.g. America/Moncton, America/St_Johns)",
  },
  "startEndOf:endOf(day):escaped-into-next-unit": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('day') spills into next day (00:59:59.999) before a midnight fold day",
  },
  "startEndOf:endOf(day):not-latest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('day') misses second 23:59:59.999 on discontinuous 00:01 AM fallback day",
  },
  "startEndOf:startOf(week):not-earliest-on-midnight-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('week') picks second 00:00 occurrence on Monday midnight fold",
  },
  "startEndOf:startOf(week):not-earliest-on-sub-minute-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('week') picks second 00:00 occurrence on historical sub-minute Monday fold",
  },
  "startEndOf:endOf(week):escaped-into-next-unit": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('week') spills into next week before a Monday midnight fold",
  },
  "startEndOf:startOf(month):not-earliest-on-midnight-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('month') picks second 00:00 occurrence when 1st of month has midnight fold",
  },
  "startEndOf:startOf(month):not-earliest-on-sub-minute-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('month') picks second 00:00 occurrence on historical sub-minute 1st-of-month fold",
  },
  "startEndOf:startOf(month):not-earliest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('month') misses earliest 00:00 on discontinuous 00:01 AM 1st-of-month fallback",
  },
  "startEndOf:endOf(month):escaped-into-next-unit": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('month') spills into next month before a 1st-of-month midnight fold",
  },
  "startEndOf:endOf(month):not-latest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "endOf('month') misses second 23:59:59.999 on discontinuous 00:01 AM month-end fallback",
  },
  "startEndOf:startOf(year):not-earliest-on-sub-minute-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('year') picks second 00:00 occurrence on Jan 1 historical sub-minute fold",
  },
  "startEndOf:startOf(year):not-earliest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "startOf('year') misses earliest 00:00 on discontinuous Jan 1 00:01 AM fallback",
  },
  "startEndOf:endOf(year):escaped-into-next-unit": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('year') spills into next year before a Jan 1 midnight fold",
  },
  "startEndOf:endOf(year):not-latest-on-discontinuous-fold": {
    bugId: "BUG-3",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('year') misses second 23:59:59.999 on discontinuous Jan 1 00:01 AM fallback",
  },

  // --- BUG-4 (Commit #5): startOf / endOf hour & minute escape unit / jump into future ---
  "startEndOf:startOf(hour):escaped-unit": {
    bugId: "BUG-4",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('hour') jumps forward into next hour after non-hour-aligned spring-forward gap (e.g. Pacific/Chatham 03:45 -> 04:00)",
  },
  "startEndOf:endOf(hour):escaped-into-other-unit": {
    bugId: "BUG-4",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "endOf('hour') escapes into next hour across 30-min/non-hour transition (e.g. Australia/Lord_Howe 01:30 -> 02:59:59.999)",
  },
  "startEndOf:startOf(minute):escaped-unit": {
    bugId: "BUG-4",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary:
      "startOf('minute') jumps forward into future minute after sub-minute spring-forward gap",
  },
  "startEndOf:endOf(minute):escaped-into-other-unit": {
    bugId: "BUG-4",
    plannedCommit: "Commit #5 (startOf/endOf)",
    summary: "endOf('minute') escapes into another minute across sub-minute transition",
  },

  // --- BUG-5 (Commit #6): diff.js:78 highWater loses earlier anchor -> non-monotonicity & wrong fraction ---
  "diff:monotonicity(months):non-monotonic": {
    bugId: "BUG-5",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "diff('months') decreases when b increases across Feb 29 -> Mar 1 because diff.js:78 uses cursor.plus({ months: 1 }) instead of earlier.plus(...)",
  },
  "diff:single(days):fractional-part-mismatch": {
    bugId: "BUG-5",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "diff('days') fractional denominator loses original anchor time after DST gap because diff.js:78 uses cursor.plus({ days: 1 })",
  },
  "diff:single(days):sub-minute-mismatch": {
    bugId: "BUG-5",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "diff('days') fractional denominator loses original anchor after sub-minute gap (same diff.js:78 root cause)",
  },

  // --- BUG-6 (Commit #6): diff mixed-sign negative days on cross-zone & 00:01 AM fallback ---
  "diff:multi(D:H:M:S:ms):mixed-sign-components": {
    bugId: "BUG-6",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "diff(['days','hours',...]) returns negative days + >=24h on 00:01 AM fallback where later's local date < earlier's",
  },
  "diff:cross-zone:mixed-sign-components": {
    bugId: "BUG-6",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "Cross-zone diff(['days','hours',...]) returns negative days + >=24h when later >= earlier across wide UTC offsets",
  },
  "diff:cross-zone:underestimated-days-hours-gte-24": {
    bugId: "BUG-6",
    plannedCommit: "Commit #6 (diff)",
    summary:
      "Cross-zone diff(['days','hours',...]) underestimates days and leaves hours >= 24 across wide UTC offsets",
  },
});

// Backwards-compatible alias
export const KNOWN_DIVERGENCES = DOCUMENTED_DIVERGENCES;

export function lookupDivergencePolicy(category) {
  if (DOCUMENTED_DIVERGENCES[category]) {
    return DOCUMENTED_DIVERGENCES[category];
  }
  if (TRACKED_OPEN_BUGS[category]) {
    const info = TRACKED_OPEN_BUGS[category];
    return {
      status: "tracked-open-bug",
      bugId: info.bugId,
      plannedCommit: info.plannedCommit,
      preliminaryVerdict: `已建档待修真 Bug (${info.bugId} / ${info.plannedCommit})`,
      reason: info.summary,
    };
  }
  return null;
}
