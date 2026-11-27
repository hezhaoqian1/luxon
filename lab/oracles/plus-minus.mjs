/**
 * Oracle (c): DateTime#plus / DateTime#minus Differential Verification
 *
 * Compares Luxon `plus` / `minus` against `Temporal.ZonedDateTime#add` / `#subtract`
 * across DST gaps, folds, midnight shifts, half-hour shifts, full-day skips,
 * historical sub-minute transitions, leap days, month-ends, and mixed calendar+time units.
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

const ORACLE = "plusMinus";

const CALENDAR_KEYS = ["years", "months", "weeks", "days"];
const TIME_KEYS = ["hours", "minutes", "seconds", "milliseconds"];

function splitDuration(durObj) {
  const cal = {};
  const time = {};
  let hasCal = false;
  let hasTime = false;
  for (const k of CALENDAR_KEYS) {
    if (durObj[k]) {
      cal[k] = durObj[k];
      hasCal = true;
    }
  }
  for (const k of TIME_KEYS) {
    if (durObj[k]) {
      time[k] = durObj[k];
      hasTime = true;
    }
  }
  return { cal, time, hasCal, hasTime };
}

/**
 * Compute Temporal's result if the calendar part used `disambiguation` ('earlier' | 'later')
 * and then the exact time part was added/subtracted on the instant timeline.
 * Also reports whether the intermediate calendar step landed in a fold.
 */
function applyTemporalWithDisambiguation(zdt, op, durObj, disambiguation) {
  const { cal, time, hasCal, hasTime } = splitDuration(durObj);
  let cur = zdt;
  let intermediateFold = false;
  if (hasCal) {
    // Apply calendar arithmetic on PlainDateTime then re-attach zone with chosen disambiguation,
    // which models Temporal's calendar-then-time order with explicit fold disambiguation.
    const pdt = cur.toPlainDateTime();
    const shiftedPdt = op === "plus" ? pdt.add(cal) : pdt.subtract(cal);
    const probe = probeWallInTemporal(shiftedPdt, cur.timeZoneId);
    intermediateFold = probe.status === "fold";
    cur = disambiguation === "earlier" ? probe.earlier : probe.later;
  }
  if (hasTime) {
    cur = op === "plus" ? cur.add(time) : cur.subtract(time);
  }
  return { result: cur, intermediateFold };
}

function checkPlusOrMinus(DateTime, collector, tz, startEpochMs, op, durObj, label, tags = []) {
  collector.recordCheck(ORACLE);
  const zdtStart = instantToZdt(startEpochMs, tz);
  const dtStart = DateTime.fromMillis(startEpochMs, { zone: tz });

  // Skip if start itself couldn't be represented accurately by Luxon (covered by creation oracle)
  if (!compareDateTimeToTemporal(dtStart, zdtStart).ok) return;

  const dtRes = op === "plus" ? dtStart.plus(durObj) : dtStart.minus(durObj);
  const zdtExpected = op === "plus" ? zdtStart.add(durObj) : zdtStart.subtract(durObj);

  const cmp = compareDateTimeToTemporal(dtRes, zdtExpected);
  if (cmp.ok) return;

  // Check if this is purely a fold disambiguation difference (Luxon chose 'later' vs Temporal 'compatible'='earlier')
  const { hasCal, hasTime } = splitDuration(durObj);
  if (hasCal) {
    const laterEval = applyTemporalWithDisambiguation(zdtStart, op, durObj, "later");
    if (laterEval.intermediateFold && compareDateTimeToTemporal(dtRes, laterEval.result).ok) {
      const category = hasTime
        ? "plusMinus:land-in-fold-with-time-component-disambiguation"
        : "plusMinus:land-in-fold-disambiguation-later";
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary: hasTime
          ? "Mixed calendar+time arithmetic whose calendar step lands in a fold picked later fold occurrence"
          : "Calendar arithmetic landing in an ambiguous fold picked later occurrence vs Temporal compatible (earlier)",
        tz,
        year: zdtExpected.year,
        tags: [...tags, label, op],
        input: `DateTime.fromMillis(${startEpochMs}, { zone: ${JSON.stringify(
          tz
        )} }).${op}(${JSON.stringify(durObj)})`,
        luxonResult: formatLuxonDiag(dtRes),
        temporalResult: formatTemporalDiag(zdtExpected),
        details: cmp.diffs.join("; "),
      });
      return;
    }
  }

  // Classify real/unexpected divergence
  const isSubMin =
    zdtStart.offsetNanoseconds % 60_000_000_000 !== 0 ||
    zdtExpected.offsetNanoseconds % 60_000_000_000 !== 0 ||
    tags.includes("sub-minute");
  let category;
  let summary;
  let verdict = "真 Luxon bug";

  if (!dtRes.isValid) {
    category = "plusMinus:unexpected-invalid";
    summary = `DateTime#${op} returned Invalid DateTime for valid arithmetic`;
  } else if (zdtExpected.year <= 0 || zdtStart.year <= 0) {
    category = "plusMinus:bc-or-zero-year-mismatch";
    summary = `DateTime#${op} mismatch involving year <= 0`;
  } else if (tags.includes("day-skip")) {
    category = hasTime
      ? "plusMinus:day-skip-mixed-unit-mismatch"
      : "plusMinus:day-skip-calendar-mismatch";
    summary = `DateTime#${op} disagrees with Temporal across a full-day (>=12h) timezone skip/repeat`;
  } else if (isSubMin) {
    category = "plusMinus:sub-minute-offset-mismatch";
    summary = `DateTime#${op} disagrees with Temporal across a historical sub-minute offset transition`;
  } else if (!hasCal && hasTime) {
    category = "plusMinus:exact-time-unit-mismatch";
    summary = `DateTime#${op} with exact time units (hours/minutes/seconds/ms) disagrees with Temporal`;
  } else if (hasCal && hasTime) {
    category = "plusMinus:mixed-calendar-and-time-mismatch";
    summary = `DateTime#${op} with mixed calendar+time units disagrees with Temporal`;
  } else {
    category = "plusMinus:calendar-unit-mismatch";
    summary = `DateTime#${op} with calendar units disagrees with Temporal`;
  }

  collector.recordDivergence({
    oracle: ORACLE,
    category,
    summary,
    preliminaryVerdict: verdict,
    tz,
    year: zdtExpected.year,
    tags: [...tags, label, op],
    input: `DateTime.fromMillis(${startEpochMs}, { zone: ${JSON.stringify(
      tz
    )} }).${op}(${JSON.stringify(durObj)})`,
    luxonResult: formatLuxonDiag(dtRes),
    temporalResult: formatTemporalDiag(zdtExpected),
    details: cmp.diffs.join("; "),
  });
}

export function runPlusMinusOracle(luxon, dataset, collector) {
  const { DateTime } = luxon;

  for (const entry of dataset.zoneEntries) {
    const { tz, transitions } = entry;

    for (const { transition: tr, points } of transitions) {
      const tags = tr.tags;

      // 1. Exact time boundary steps around transitionMs
      const before1ms = tr.transitionMs - 1;
      const before1s = tr.transitionMs - 1000;
      const atTrans = tr.transitionMs;

      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        before1ms,
        "plus",
        { milliseconds: 1 },
        "before1ms+1ms",
        tags
      );
      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        before1s,
        "plus",
        { seconds: 1 },
        "before1s+1s",
        tags
      );
      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        atTrans,
        "minus",
        { milliseconds: 1 },
        "atTrans-1ms",
        tags
      );
      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        atTrans,
        "minus",
        { seconds: 1 },
        "atTrans-1s",
        tags
      );
      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        before1ms,
        "plus",
        { minutes: 30 },
        "before1ms+30m",
        tags
      );
      checkPlusOrMinus(
        DateTime,
        collector,
        tz,
        before1ms,
        "plus",
        { hours: 1 },
        "before1ms+1h",
        tags
      );
      checkPlusOrMinus(DateTime, collector, tz, atTrans, "minus", { hours: 1 }, "atTrans-1h", tags);

      // 2. Landing directly inside the gap or fold via +/- 1 day, +/- 1 week, +/- 1 month, +/- 1 year, and mixed units
      const prevWall = points.wallPoints.find((p) => p.label === "prev_day_same_wall");
      const nextWall = points.wallPoints.find((p) => p.label === "next_day_same_wall");

      if (prevWall) {
        const prevZdt = wallToZdt(prevWall.wall, tz, "compatible");
        const prevMs = prevZdt.epochMilliseconds;
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "plus",
          { days: 1 },
          "prevDay+1d_into_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "plus",
          { days: 2 },
          "prevDay+2d_over_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "plus",
          { hours: 24 },
          "prevDay+24h_over_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "plus",
          { days: 1, hours: 1 },
          "prevDay+1d1h",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "plus",
          { days: 1, minutes: 30 },
          "prevDay+1d30m",
          tags
        );
        // Also test negative duration passed to plus()
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          prevMs,
          "minus",
          { days: -1 },
          "prevDay-(-1d)",
          tags
        );

        // One week / one month / one year earlier landing into the transition
        const weekEarlier = prevZdt.subtract({ days: 6 }).epochMilliseconds;
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          weekEarlier,
          "plus",
          { weeks: 1 },
          "weekBefore+1w_into_trans",
          tags
        );

        const targetWall = prevZdt.toPlainDateTime().add({ days: 1 });
        const monthBefore = targetWall.subtract({ months: 1 }).toZonedDateTime(tz);
        if (monthBefore.day === targetWall.day) {
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            monthBefore.epochMilliseconds,
            "plus",
            { months: 1 },
            "monthBefore+1M_into_trans",
            tags
          );
        }
        const yearBefore = targetWall.subtract({ years: 1 }).toZonedDateTime(tz);
        if (yearBefore.month === targetWall.month && yearBefore.day === targetWall.day) {
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            yearBefore.epochMilliseconds,
            "plus",
            { years: 1 },
            "yearBefore+1Y_into_trans",
            tags
          );
        }
      }

      if (nextWall) {
        const nextZdt = wallToZdt(nextWall.wall, tz, "compatible");
        const nextMs = nextZdt.epochMilliseconds;
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          nextMs,
          "minus",
          { days: 1 },
          "nextDay-1d_into_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          nextMs,
          "minus",
          { days: 2 },
          "nextDay-2d_over_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          nextMs,
          "minus",
          { hours: 24 },
          "nextDay-24h_over_trans",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          nextMs,
          "minus",
          { days: 1, hours: 1 },
          "nextDay-1d1h",
          tags
        );
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          nextMs,
          "plus",
          { days: -1 },
          "nextDay+(-1d)",
          tags
        );
      }

      // 3. Noon-to-noon across the transition day (verifying 23h/25h/48h day math vs 24h exact math)
      const beforeNoon = points.wallPoints.find((p) => p.label === "before_day_12_00_00");
      if (beforeNoon) {
        const bnMs = wallToZdt(beforeNoon.wall, tz, "compatible").epochMilliseconds;
        checkPlusOrMinus(DateTime, collector, tz, bnMs, "plus", { days: 1 }, "beforeNoon+1d", tags);
        checkPlusOrMinus(DateTime, collector, tz, bnMs, "plus", { days: 2 }, "beforeNoon+2d", tags);
        checkPlusOrMinus(
          DateTime,
          collector,
          tz,
          bnMs,
          "plus",
          { hours: 24 },
          "beforeNoon+24h",
          tags
        );
      }

      // 4. For folds: arithmetic starting inside first half & second half of fold
      if (tr.kind === "fold") {
        const firstMid = points.instants.find((p) => p.label === "fold_first_mid");
        const secondMid = points.instants.find((p) => p.label === "fold_second_mid");
        if (firstMid) {
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            firstMid.epochMs,
            "plus",
            { hours: 1 },
            "foldFirst+1h",
            tags
          );
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            firstMid.epochMs,
            "plus",
            { days: 1 },
            "foldFirst+1d",
            tags
          );
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            firstMid.epochMs,
            "minus",
            { days: 1 },
            "foldFirst-1d",
            tags
          );
        }
        if (secondMid) {
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            secondMid.epochMs,
            "minus",
            { hours: 1 },
            "foldSecond-1h",
            tags
          );
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            secondMid.epochMs,
            "plus",
            { days: 1 },
            "foldSecond+1d",
            tags
          );
          checkPlusOrMinus(
            DateTime,
            collector,
            tz,
            secondMid.epochMs,
            "minus",
            { days: 1 },
            "foldSecond-1d",
            tags
          );
        }
      }
    }
  }

  // 5. Curated calendar edge cases (month-end clamping, leap day, year 0..99 rollover, negative years, mixed units)
  const targetZones = new Set(dataset.zoneEntries.map((e) => e.tz));
  const repZones = CURATED_REPRESENTATIVE_ZONES.filter((z) => targetZones.has(z));
  const edgeDurations = [
    { days: 1 },
    { months: 1 },
    { years: 1 },
    { years: 4 },
    { months: 1, days: 1 },
    { years: 1, months: 1, days: 1, hours: 1 },
    { weeks: 1, hours: 12 },
  ];

  for (const tz of repZones) {
    for (const item of dataset.calendarEdgeWallDates) {
      const zdt = wallToZdt(item.wall, tz, "compatible");
      for (const dur of edgeDurations) {
        checkPlusOrMinus(DateTime, collector, tz, zdt.epochMilliseconds, "plus", dur, item.label, [
          "calendar-edge",
        ]);
        checkPlusOrMinus(DateTime, collector, tz, zdt.epochMilliseconds, "minus", dur, item.label, [
          "calendar-edge",
        ]);
      }
    }
  }
}
