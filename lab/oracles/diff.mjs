/**
 * Oracle (e): DateTime#diff Differential & Invariant Verification
 *
 * Tests single-unit and multi-unit `diff` across DST transitions (gaps, folds, midnight,
 * half-hour, day-skip, sub-minute), month-ends, leap years, and cross-zone pairs.
 *
 * Verifies:
 *  - Finiteness (no NaN / Infinity) and sign consistency (all components >= 0 for b >= a)
 *  - Round-trip invariant: a.plus(b.diff(a, multiUnits)).toMillis() === b.toMillis()
 *  - Monotonicity invariant: b1 < b2 => b1.diff(a, unit) < b2.diff(a, unit)
 *  - Anti-symmetry invariant: a.diff(b, units) === -b.diff(a, units)
 *  - Direct comparison against Temporal.ZonedDateTime#until (and .total({ relativeTo }))
 */

import { CURATED_REPRESENTATIVE_ZONES } from "../tz-boundaries.mjs";
import {
  compareDateTimeToTemporal,
  formatLuxonDiag,
  formatTemporalDiag,
  instantToZdt,
  probeWallInTemporal,
  wallToZdt,
} from "./common.mjs";

const ORACLE = "diff";

const SINGLE_UNIT_TO_TEMPORAL = {
  milliseconds: "millisecond",
  seconds: "second",
  minutes: "minute",
  hours: "hour",
  days: "day",
  months: "month",
  years: "year",
};

const MULTI_UNIT_SPECS = [
  {
    units: ["hours", "minutes", "seconds", "milliseconds"],
    temporalLargest: "hour",
    label: "H:M:S:ms",
  },
  {
    units: ["days", "hours", "minutes", "seconds", "milliseconds"],
    temporalLargest: "day",
    label: "D:H:M:S:ms",
  },
  {
    units: ["months", "days", "hours", "minutes", "seconds", "milliseconds"],
    temporalLargest: "month",
    label: "Mo:D:H:M:S:ms",
  },
  {
    units: ["years", "months", "days", "hours", "minutes", "seconds", "milliseconds"],
    temporalLargest: "year",
    label: "Y:Mo:D:H:M:S:ms",
  },
];

function approxEqual(a, b, tol = 1e-9) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

function temporalDurToObject(tDur, units) {
  const out = {};
  for (const u of units) {
    out[u] = tDur[u] ?? 0;
  }
  return out;
}

function safeTemporalUntil(zdtA, zdtB, largestUnit, units) {
  try {
    return {
      ok: true,
      obj: temporalDurToObject(zdtA.until(zdtB, { largestUnit }), units),
    };
  } catch (err) {
    return { ok: false, error: `${err.name}: ${err.message}` };
  }
}

function safeTemporalTotal(zdtA, zdtB, tUnit) {
  try {
    return zdtA.until(zdtB, { largestUnit: tUnit }).total({ unit: tUnit, relativeTo: zdtA });
  } catch (err) {
    return `TemporalError(${err.message})`;
  }
}

function objectsEqual(a, b, units) {
  for (const u of units) {
    if ((a[u] ?? 0) !== (b[u] ?? 0)) return false;
  }
  return true;
}

function checkSingleUnitDiff(DateTime, collector, tz, aMs, bMs, unit, label, tags = []) {
  if (bMs < aMs) return;
  const zdtA = instantToZdt(aMs, tz);
  const zdtB = instantToZdt(bMs, tz);
  const dtA = DateTime.fromMillis(aMs, { zone: tz });
  const dtB = DateTime.fromMillis(bMs, { zone: tz });
  if (!compareDateTimeToTemporal(dtA, zdtA).ok || !compareDateTimeToTemporal(dtB, zdtB).ok) return;

  collector.recordCheck(ORACLE);
  const luxonDur = dtB.diff(dtA, unit);
  const luxonVal = luxonDur.get(unit);

  const tUnit = SINGLE_UNIT_TO_TEMPORAL[unit];

  // 1. NaN / Infinity check (highest severity bug!)
  if (!Number.isFinite(luxonVal)) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:single(${unit}):nan-or-infinity`,
      summary: `DateTime#diff(..., '${unit}') returned ${luxonVal} (NaN/Infinity, likely 0 denominator in highWater - cursor)`,
      tz,
      year: zdtA.year,
      tags: [...tags, label, `unit:${unit}`],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        unit
      )})`,
      luxonResult: { [unit]: luxonVal },
      temporalResult: { [unit]: safeTemporalTotal(zdtA, zdtB, tUnit) },
      details: `a=${zdtA.toString()} b=${zdtB.toString()}`,
    });
    return;
  }

  // 2. Negative result when b >= a
  if (luxonVal < 0) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:single(${unit}):negative-for-nonnegative-span`,
      summary: `DateTime#diff(..., '${unit}') returned negative value (${luxonVal}) when later >= earlier`,
      tz,
      year: zdtA.year,
      tags: [...tags, label, `unit:${unit}`],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        unit
      )})`,
      luxonResult: { [unit]: luxonVal },
      temporalResult: { [unit]: safeTemporalTotal(zdtA, zdtB, tUnit) },
      details: `a=${zdtA.toString()} b=${zdtB.toString()}`,
    });
    return;
  }

  let temporalVal;
  try {
    const tDur = zdtA.until(zdtB, { largestUnit: tUnit });
    temporalVal = tDur.total({ unit: tUnit, relativeTo: zdtA });
  } catch {
    return;
  }

  // 3. Compare with Temporal's exact total
  if (!approxEqual(luxonVal, temporalVal, 1e-9)) {
    const isSubMin =
      zdtA.offsetNanoseconds % 60_000_000_000 !== 0 ||
      zdtB.offsetNanoseconds % 60_000_000_000 !== 0 ||
      tags.includes("sub-minute");
    const intDiff = Math.trunc(luxonVal) !== Math.trunc(temporalVal);

    // Check if fractional difference is solely due to highWater = a.plus({ [unit]: k+1 }) landing in a fold
    // and Luxon choosing 'later' vs Temporal 'earlier'
    let isHighWaterFoldDisambig = false;
    if (!intDiff && (unit === "days" || unit === "months" || unit === "years")) {
      const k = Math.trunc(luxonVal);
      const hwPdt = zdtA.toPlainDateTime().add({ [unit]: k + 1 });
      const hwProbe = probeWallInTemporal(hwPdt, tz);
      if (hwProbe.status === "fold") {
        const curMs = dtA.plus({ [unit]: k }).toMillis();
        const expectedWithLaterHw = k + (bMs - curMs) / (hwProbe.later.epochMilliseconds - curMs);
        if (approxEqual(luxonVal, expectedWithLaterHw, 1e-9)) {
          isHighWaterFoldDisambig = true;
        }
      }
    }

    let category;
    let summary;
    let verdict = "需主线程裁决";

    if (isHighWaterFoldDisambig) {
      category = `diff:single(${unit}):highwater-fold-disambiguation`;
      summary = `DateTime#diff(..., '${unit}') fractional denominator differs because highWater (a + ${unit}) landed in a fold and Luxon picked later occurrence`;
      verdict = "文档有意差异 (DST fold 选边传导至 diff highWater 分母)";
    } else if (tags.includes("day-skip")) {
      category = `diff:single(${unit}):day-skip-mismatch`;
      summary = `DateTime#diff(..., '${unit}') disagrees with Temporal across a full-day (>=12h) skip/repeat`;
      verdict = "真 Luxon bug";
    } else if (isSubMin) {
      category = `diff:single(${unit}):sub-minute-mismatch`;
      summary = `DateTime#diff(..., '${unit}') disagrees with Temporal across sub-minute offset transition`;
      verdict = "真 Luxon bug";
    } else if (intDiff) {
      category = `diff:single(${unit}):integer-part-mismatch`;
      summary = `DateTime#diff(..., '${unit}') integer part disagrees with Temporal.ZonedDateTime#until`;
      verdict = "真 Luxon bug (或高阶单位/折叠消歧差异，需裁决)";
    } else {
      category = `diff:single(${unit}):fractional-part-mismatch`;
      summary = `DateTime#diff(..., '${unit}') fractional remainder disagrees with Temporal.Duration#total (diff.js cursor.plus({ [unit]: 1 }) loses original anchor after DST gap / month-end clamp)`;
      verdict = "真 Luxon bug (diff.js line 78 highWater 未锚定 earlier)";
    }

    collector.recordDivergence({
      oracle: ORACLE,
      category,
      summary,
      preliminaryVerdict: verdict,
      tz,
      year: zdtA.year,
      tags: [...tags, label, `unit:${unit}`],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        unit
      )})`,
      luxonResult: { [unit]: luxonVal },
      temporalResult: { [unit]: temporalVal },
      details: `a=${zdtA.toString()} b=${zdtB.toString()} | delta=${luxonVal - temporalVal}`,
    });
  }
}

function checkMultiUnitDiff(DateTime, collector, tz, aMs, bMs, spec, label, tags = []) {
  if (bMs < aMs) return;
  const zdtA = instantToZdt(aMs, tz);
  const zdtB = instantToZdt(bMs, tz);
  const dtA = DateTime.fromMillis(aMs, { zone: tz });
  const dtB = DateTime.fromMillis(bMs, { zone: tz });
  if (!compareDateTimeToTemporal(dtA, zdtA).ok || !compareDateTimeToTemporal(dtB, zdtB).ok) return;

  collector.recordCheck(ORACLE);
  const luxonDur = dtB.diff(dtA, spec.units);
  const luxonObj = luxonDur.toObject();

  // 1. All components finite & non-negative when b >= a
  const nonFinite = spec.units.filter((u) => !Number.isFinite(luxonObj[u] ?? 0));
  const negUnits = spec.units.filter((u) => (luxonObj[u] ?? 0) < 0);

  if (nonFinite.length > 0) {
    const tSafe = safeTemporalUntil(zdtA, zdtB, spec.temporalLargest, spec.units);
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:multi(${spec.label}):nan-or-infinity`,
      summary: `DateTime#diff(..., [${spec.units.join(", ")}]) produced non-finite component(s)`,
      tz,
      year: zdtA.year,
      tags: [...tags, label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        spec.units
      )})`,
      luxonResult: luxonObj,
      temporalResult: tSafe.ok ? tSafe.obj : { temporalError: tSafe.error },
      details: `nonFinite=${nonFinite.join(",")}`,
    });
    return;
  }

  if (negUnits.length > 0) {
    const tSafe = safeTemporalUntil(zdtA, zdtB, spec.temporalLargest, spec.units);
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:multi(${spec.label}):mixed-sign-components`,
      summary: `DateTime#diff(..., [${spec.units.join(
        ", "
      )}]) produced negative component(s) when later >= earlier (overshot without sufficient backtracking)`,
      tz,
      year: zdtA.year,
      tags: [...tags, label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        spec.units
      )})`,
      luxonResult: luxonObj,
      temporalResult: tSafe.ok ? tSafe.obj : { temporalError: tSafe.error },
      details: `negative units: ${negUnits.join(", ")} | a=${zdtA.toString()} b=${zdtB.toString()}`,
    });
    return;
  }

  // 2. Round-trip invariant: a.plus(b.diff(a, units)) === b
  const rt = dtA.plus(luxonDur);
  if (rt.toMillis() !== dtB.toMillis()) {
    const tSafe = safeTemporalUntil(zdtA, zdtB, spec.temporalLargest, spec.units);
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:multi(${spec.label}):roundtrip-broken`,
      summary: `Round-trip invariant a.plus(b.diff(a, [${spec.units.join(", ")}])) === b failed`,
      tz,
      year: zdtA.year,
      tags: [...tags, label],
      input: `const a = DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(
        tz
      )} }); const b = DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }); a.plus(b.diff(a, ${JSON.stringify(spec.units)}))`,
      luxonResult: { diff: luxonObj, roundTrip: formatLuxonDiag(rt) },
      temporalResult: {
        diff: tSafe.ok ? tSafe.obj : { temporalError: tSafe.error },
        expectedB: formatTemporalDiag(zdtB),
      },
      details: `roundTripMs=${rt.toMillis()} vs bMs=${dtB.toMillis()} (delta=${
        rt.toMillis() - dtB.toMillis()
      }ms)`,
    });
  }

  // 3. Anti-symmetry: a.diff(b, units) === -b.diff(a, units)
  const revObj = dtA.diff(dtB, spec.units).toObject();
  const antiSymOk = spec.units.every((u) => (revObj[u] ?? 0) === -(luxonObj[u] ?? 0));
  if (!antiSymOk) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: `diff:multi(${spec.label}):antisymmetry-broken`,
      summary: `DateTime#diff failed anti-symmetry: a.diff(b) !== -b.diff(a)`,
      tz,
      year: zdtA.year,
      tags: [...tags, label],
      input: `a=${aMs}, b=${bMs}, tz=${tz}, units=${JSON.stringify(spec.units)}`,
      luxonResult: { bMinusA: luxonObj, aMinusB: revObj },
      temporalResult: null,
      details: "expected a.diff(b) === -b.diff(a)",
    });
  }

  // 4. Direct comparison with Temporal.ZonedDateTime#until
  const tSafe = safeTemporalUntil(zdtA, zdtB, spec.temporalLargest, spec.units);
  if (!tSafe.ok) return;
  const tObj = tSafe.obj;
  if (!objectsEqual(luxonObj, tObj, spec.units)) {
    const isSubMin =
      zdtA.offsetNanoseconds % 60_000_000_000 !== 0 ||
      zdtB.offsetNanoseconds % 60_000_000_000 !== 0 ||
      tags.includes("sub-minute");
    // Detect semantic difference 1: month-end / leap-day clamping (e.g. Jan 31 -> Feb 28: Luxon=1mo vs Temporal=28d; Feb 29 -> Feb 28: Luxon=1yr vs Temporal=11mo30d)
    const isMonthEndClampDiff =
      ((spec.temporalLargest === "month" || spec.temporalLargest === "year") &&
        (luxonObj.months ?? 0) === (tObj.months ?? 0) + 1 &&
        (luxonObj.days ?? 0) === 0 &&
        zdtA.day > zdtB.day) ||
      (spec.temporalLargest === "year" &&
        (luxonObj.years ?? 0) === (tObj.years ?? 0) + 1 &&
        (luxonObj.months ?? 0) === 0 &&
        (luxonObj.days ?? 0) === 0 &&
        zdtA.month === 2 &&
        zdtA.day === 29 &&
        zdtB.month === 2 &&
        zdtB.day === 28);
    // Detect semantic difference 2: fold wall-time vs instant-time day count
    // (e.g. Oct 31 01:30 EDT -> Nov 1 01:00 EST: a+1d = Nov 1 01:30 EDT < b, so Luxon=1d 30m, Temporal=0d 24h 30m;
    //  also cross-midnight multi-hour folds like Antarctica/Casey 2010-03-04 00:30+11 -> 2010-03-04 23:00+08).
    // Strictly restricted to true negative-offset fold transitions (never matches gaps or 24h day-skip gaps).
    const isFoldDayCountDiff =
      spec.temporalLargest === "day" &&
      !tags.includes("gap") &&
      tags.includes("fold") &&
      zdtA.offsetNanoseconds > zdtB.offsetNanoseconds &&
      Temporal.PlainDateTime.compare(
        zdtB.toPlainDateTime(),
        zdtA.toPlainDateTime().add({ days: luxonObj.days ?? 0 })
      ) < 0 &&
      (luxonObj.days ?? 0) === (tObj.days ?? 0) + 1 &&
      zdtA.add({ days: luxonObj.days }).epochMilliseconds <= zdtB.epochMilliseconds &&
      rt.toMillis() === dtB.toMillis() &&
      dtA.plus({ days: (luxonObj.days ?? 0) + 1 }).toMillis() > dtB.toMillis();

    let category;
    let summary;
    let verdict;
    if (isMonthEndClampDiff) {
      category = `diff:multi(${spec.label}):month-end-clamping-vs-temporal`;
      summary = `Month-end clamping diff semantics differ from Temporal (e.g. Jan 31 -> Feb 28: Luxon={months:1} vs Temporal={days:28})`;
      verdict = "需主线程裁决 (Luxon 与 Temporal 月末截断 diff 语义差异)";
    } else if (isFoldDayCountDiff) {
      category = `diff:multi(${spec.label}):fold-instant-vs-wall-day-count`;
      summary = `Across a fold where a.plus({days:1}) <= b despite b's wall time < a's wall time, Luxon counts 1 day (round-trip holds) whereas Temporal counts 0 days + >=24h`;
      verdict = "需主线程裁决 (Luxon 与 Temporal 跨 fold 整日计数语义差异)";
    } else if (tags.includes("day-skip")) {
      category = `diff:multi(${spec.label}):day-skip-vs-temporal`;
      summary = `DateTime#diff(..., [${spec.units.join(
        ", "
      )}]) decomposition disagrees with Temporal#until across day-skip`;
      verdict = "真 Luxon bug";
    } else if (isSubMin) {
      category = `diff:multi(${spec.label}):sub-minute-vs-temporal`;
      summary = `DateTime#diff(..., [${spec.units.join(
        ", "
      )}]) decomposition disagrees with Temporal#until across sub-minute offset`;
      verdict = "真 Luxon bug (或亚分钟偏移语义差异)";
    } else {
      category = `diff:multi(${spec.label}):vs-temporal`;
      summary = `DateTime#diff(..., [${spec.units.join(
        ", "
      )}]) decomposition disagrees with Temporal#until`;
      verdict = "真 Luxon bug (或高阶单位/折叠语义差异，需裁决)";
    }

    collector.recordDivergence({
      oracle: ORACLE,
      category,
      summary,
      preliminaryVerdict: verdict,
      tz,
      year: zdtA.year,
      tags: [...tags, label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tz
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tz)} }), ${JSON.stringify(
        spec.units
      )})`,
      luxonResult: luxonObj,
      temporalResult: tObj,
      details: `a=${zdtA.toString()} b=${zdtB.toString()}`,
    });
  }
}

function checkMonotonicity(
  DateTime,
  collector,
  tz,
  anchorMs,
  sortedTargetMs,
  units,
  label,
  tags = []
) {
  const dtA = DateTime.fromMillis(anchorMs, { zone: tz });
  const zdtA = instantToZdt(anchorMs, tz);
  if (!compareDateTimeToTemporal(dtA, zdtA).ok) return;

  for (const unit of units) {
    let prevMs = null;
    let prevVal = null;

    for (const bMs of sortedTargetMs) {
      if (bMs < anchorMs) continue;
      const dtB = DateTime.fromMillis(bMs, { zone: tz });
      const zdtB = instantToZdt(bMs, tz);
      if (!compareDateTimeToTemporal(dtB, zdtB).ok) continue;

      collector.recordCheck(ORACLE);
      const val = dtB.diff(dtA, unit).get(unit);

      if (prevVal !== null && Number.isFinite(prevVal) && Number.isFinite(val)) {
        if (bMs > prevMs && val <= prevVal) {
          collector.recordDivergence({
            oracle: ORACLE,
            category: `diff:monotonicity(${unit}):non-monotonic`,
            summary: `DateTime#diff(..., '${unit}') is NOT strictly monotonic (b2 > b1 yet diff(b2, a) <= diff(b1, a))`,
            tz,
            year: zdtA.year,
            tags: [...tags, label, `unit:${unit}`],
            input: `a=${zdtA.toString()} | b1=${instantToZdt(
              prevMs,
              tz
            ).toString()} (${prevMs}) < b2=${zdtB.toString()} (${bMs}) | unit=${JSON.stringify(
              unit
            )}`,
            luxonResult: { diff1: prevVal, diff2: val, delta: val - prevVal },
            temporalResult: {
              tDiff1: safeTemporalTotal(
                zdtA,
                instantToZdt(prevMs, tz),
                SINGLE_UNIT_TO_TEMPORAL[unit]
              ),
              tDiff2: safeTemporalTotal(zdtA, zdtB, SINGLE_UNIT_TO_TEMPORAL[unit]),
            },
            details: `b2 > b1 by ${bMs - prevMs}ms but luxon ${unit} went ${prevVal} -> ${val}`,
          });
          break; // one report per sequence/unit
        }
      }

      prevMs = bMs;
      prevVal = val;
    }
  }
}

function checkCrossZoneDiff(DateTime, collector, tzA, aMs, tzB, bMs, label) {
  if (bMs < aMs) return;
  const dtA = DateTime.fromMillis(aMs, { zone: tzA });
  const dtB = DateTime.fromMillis(bMs, { zone: tzB });
  const units = ["days", "hours", "minutes", "seconds", "milliseconds"];

  collector.recordCheck(ORACLE);
  const dur = dtB.diff(dtA, units);
  const obj = dur.toObject();
  const neg = units.filter((u) => (obj[u] ?? 0) < 0);
  if (neg.length > 0) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: "diff:cross-zone:mixed-sign-components",
      summary: "Cross-zone DateTime#diff produced negative component(s) when later >= earlier",
      tz: `${tzA}->${tzB}`,
      year: dtA.year,
      tags: ["cross-zone", label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tzB
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tzA)} }), ${JSON.stringify(
        units
      )})`,
      luxonResult: obj,
      temporalResult: { expectedAllNonNegative: true, exactMs: bMs - aMs },
      details: `negative units: ${neg.join(", ")}`,
    });
  } else if ((obj.hours ?? 0) >= 24) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: "diff:cross-zone:underestimated-days-hours-gte-24",
      summary:
        "Cross-zone DateTime#diff underestimated whole days, leaving hours >= 24 for non-negative span",
      tz: `${tzA}->${tzB}`,
      year: dtA.year,
      tags: ["cross-zone", label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tzB
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tzA)} }), ${JSON.stringify(
        units
      )})`,
      luxonResult: obj,
      temporalResult: { expectedHoursLessThan24: true, exactMs: bMs - aMs },
      details: `hours=${obj.hours} >= 24 | a=${dtA.toISO()} b=${dtB.toISO()}`,
    });
  }

  collector.recordCheck(ORACLE);
  const dayVal = dtB.diff(dtA, "days").get("days");
  if (!Number.isFinite(dayVal) || dayVal < 0) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: "diff:cross-zone:invalid-days-value",
      summary: `Cross-zone DateTime#diff(..., 'days') returned invalid value (${dayVal}) for later >= earlier`,
      tz: `${tzA}->${tzB}`,
      year: dtA.year,
      tags: ["cross-zone", label],
      input: `DateTime.fromMillis(${bMs}, { zone: ${JSON.stringify(
        tzB
      )} }).diff(DateTime.fromMillis(${aMs}, { zone: ${JSON.stringify(tzA)} }), 'days')`,
      luxonResult: { days: dayVal },
      temporalResult: { exactMs: bMs - aMs },
      details: `a=${dtA.toISO()} b=${dtB.toISO()}`,
    });
  }
}

export function runDiffOracle(luxon, dataset, collector) {
  const { DateTime } = luxon;
  const singleUnits = ["milliseconds", "seconds", "minutes", "hours", "days", "months", "years"];

  for (const entry of dataset.zoneEntries) {
    const { tz, transitions } = entry;

    for (const { transition: tr, points } of transitions) {
      const tags = tr.tags;
      const transMs = tr.transitionMs;

      // Key anchor pairs across the transition:
      //  - (prevDaySameWall, nextDaySameWall)
      //  - (before_1s, after_1s)
      //  - (before_1ms, at_transition)
      //  - (24h before transition, 24h after transition)
      //  - (12h before transition, 12h after transition)
      //  - (fold_first_mid, fold_second_mid) for folds
      const pairs = [
        { a: transMs - 1000, b: transMs + 1000, label: "across_2s" },
        { a: transMs - 12 * 3600_000, b: transMs + 12 * 3600_000, label: "across_24h_exact" },
        { a: transMs - 24 * 3600_000, b: transMs + 12 * 3600_000, label: "across_36h_exact" },
        { a: transMs - 24 * 3600_000, b: transMs + 24 * 3600_000, label: "across_48h_exact" },
      ];

      const prevWall = points.wallPoints.find((p) => p.label === "prev_day_same_wall");
      const nextWall = points.wallPoints.find((p) => p.label === "next_day_same_wall");
      if (prevWall && nextWall) {
        const aMs = wallToZdt(prevWall.wall, tz, "compatible").epochMilliseconds;
        const bMs = wallToZdt(nextWall.wall, tz, "compatible").epochMilliseconds;
        pairs.push({ a: aMs, b: bMs, label: "prevWall_to_nextWall" });
        // Also prevWall -> at_transition (lands right on gap/fold boundary!)
        if (transMs > aMs) {
          pairs.push({ a: aMs, b: transMs, label: "prevWall_to_transition" });
        }
        if (bMs > transMs) {
          pairs.push({ a: transMs, b: bMs, label: "transition_to_nextWall" });
        }
      }

      if (tr.kind === "fold") {
        const f1 = points.instants.find((p) => p.label === "fold_first_mid");
        const f2 = points.instants.find((p) => p.label === "fold_second_mid");
        if (f1 && f2) {
          pairs.push({ a: f1.epochMs, b: f2.epochMs, label: "foldFirst_to_foldSecond" });
        }
      }

      for (const pair of pairs) {
        if (pair.b < pair.a) continue;
        // Run single-unit diffs
        for (const u of singleUnits) {
          checkSingleUnitDiff(DateTime, collector, tz, pair.a, pair.b, u, pair.label, tags);
        }
        // Run multi-unit diffs (all 4 specs for key pairs, D:H:M:S:ms for all)
        for (const spec of MULTI_UNIT_SPECS) {
          if (
            spec.temporalLargest === "day" ||
            pair.label === "prevWall_to_nextWall" ||
            pair.label === "across_36h_exact"
          ) {
            checkMultiUnitDiff(DateTime, collector, tz, pair.a, pair.b, spec, pair.label, tags);
          }
        }
      }

      // Monotonicity sweep across transition: anchor = prevWall (or transMs - 24h), sweep across before/at/after
      const sweepAnchor = prevWall
        ? wallToZdt(prevWall.wall, tz, "compatible").epochMilliseconds
        : transMs - 24 * 3600_000;
      const absDelta = Math.abs(tr.deltaMs);
      const sweepTargets = [
        transMs - Math.max(3600_000, absDelta),
        transMs - Math.floor(absDelta / 2),
        transMs - 60_000,
        transMs - 1,
        transMs,
        transMs + 1,
        transMs + 60_000,
        transMs + Math.floor(absDelta / 2),
        transMs + Math.max(3600_000, absDelta),
        transMs + 24 * 3600_000,
      ]
        .filter((ms) => ms > sweepAnchor)
        .sort((x, y) => x - y);
      const uniqueSweep = [...new Set(sweepTargets)];
      checkMonotonicity(
        DateTime,
        collector,
        tz,
        sweepAnchor,
        uniqueSweep,
        ["days", "months", "years"],
        "transition_sweep",
        tags
      );
    }
  }

  // Curated calendar pairs: month-ends, leap years, year boundaries on representative zones
  const targetZones = new Set(dataset.zoneEntries.map((e) => e.tz));
  const repZones = CURATED_REPRESENTATIVE_ZONES.filter((z) => targetZones.has(z));
  const calendarPairSpecs = [
    {
      label: "jan31_to_feb28_nonleap",
      a: { year: 2023, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2023, month: 2, day: 28, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "jan31_to_mar01_nonleap",
      a: { year: 2023, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2023, month: 3, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "jan31_to_mar30_leap",
      a: { year: 2024, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2024, month: 3, day: 30, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "jan31_to_feb29_leap",
      a: { year: 2024, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2024, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "feb29_leap_to_next_year_feb28",
      a: { year: 2024, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2025, month: 2, day: 28, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "feb29_leap_to_next_year_mar01",
      a: { year: 2024, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2025, month: 3, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "feb29_2020_to_feb29_2024",
      a: { year: 2020, month: 2, day: 29, hour: 0, minute: 0, second: 0, millisecond: 0 },
      b: { year: 2024, month: 2, day: 29, hour: 0, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "across_dst_1month_ny_style",
      a: { year: 2024, month: 2, day: 10, hour: 2, minute: 30, second: 0, millisecond: 0 },
      b: { year: 2024, month: 3, day: 10, hour: 3, minute: 30, second: 0, millisecond: 0 },
    },
    {
      label: "across_dst_1year_spring",
      a: { year: 2024, month: 3, day: 10, hour: 1, minute: 30, second: 0, millisecond: 0 },
      b: { year: 2025, month: 3, day: 10, hour: 1, minute: 30, second: 0, millisecond: 0 },
    },
  ];

  for (const tz of repZones) {
    for (const pair of calendarPairSpecs) {
      const aMs = wallToZdt(pair.a, tz, "compatible").epochMilliseconds;
      const bMs = wallToZdt(pair.b, tz, "compatible").epochMilliseconds;
      for (const u of singleUnits) {
        checkSingleUnitDiff(DateTime, collector, tz, aMs, bMs, u, pair.label, ["calendar-edge"]);
      }
      for (const spec of MULTI_UNIT_SPECS) {
        checkMultiUnitDiff(DateTime, collector, tz, aMs, bMs, spec, pair.label, ["calendar-edge"]);
      }
    }

    // Month-end monotonicity sweep: Jan 31 -> Feb 27, Feb 28, Feb 29, Mar 1, Mar 2
    const jan31 = wallToZdt({ year: 2024, month: 1, day: 31, hour: 12 }, tz).epochMilliseconds;
    const sweep = [
      wallToZdt({ year: 2024, month: 2, day: 28, hour: 12 }, tz).epochMilliseconds,
      wallToZdt({ year: 2024, month: 2, day: 29, hour: 0 }, tz).epochMilliseconds,
      wallToZdt({ year: 2024, month: 2, day: 29, hour: 12 }, tz).epochMilliseconds,
      wallToZdt({ year: 2024, month: 2, day: 29, hour: 23, minute: 59, second: 59 }, tz)
        .epochMilliseconds,
      wallToZdt({ year: 2024, month: 3, day: 1, hour: 0 }, tz).epochMilliseconds,
      wallToZdt({ year: 2024, month: 3, day: 1, hour: 12 }, tz).epochMilliseconds,
    ];
    checkMonotonicity(
      DateTime,
      collector,
      tz,
      jan31,
      sweep,
      ["days", "months", "years"],
      "jan31_leap_sweep",
      ["calendar-edge"]
    );
  }

  // Cross-zone diff invariants (extreme offset spans +14:00 <-> -11:00 and NY <-> Berlin)
  const crossZonePairs = [
    ["Pacific/Kiritimati", "Pacific/Pago_Pago"],
    ["Pacific/Pago_Pago", "Pacific/Kiritimati"],
    ["America/New_York", "Europe/Berlin"],
    ["Australia/Lord_Howe", "America/Havana"],
  ];
  const baseTs = Date.UTC(2024, 2, 10, 6, 0, 0);
  for (const [tzA, tzB] of crossZonePairs) {
    for (const deltaH of [0, 1, 6, 12, 23, 24, 25, 36, 48]) {
      checkCrossZoneDiff(
        DateTime,
        collector,
        tzA,
        baseTs,
        tzB,
        baseTs + deltaH * 3600_000,
        `delta_${deltaH}h`
      );
    }
  }
}
