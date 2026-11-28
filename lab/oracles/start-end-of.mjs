/**
 * Oracle (d): DateTime#startOf / DateTime#endOf Differential & Invariant Verification
 *
 * Units: day, week (ISO), month, year, hour, minute, second.
 * Checks both exact Temporal boundary parity AND mathematical invariants:
 *  - Same unit invariant (startOf/endOf stays within the same calendar unit)
 *  - Containment invariant (startOf <= dt <= endOf)
 *  - Tightness invariant (startOf - 1ms is earlier unit; endOf + 1ms is next unit)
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

const ORACLE = "startEndOf";

const CALENDAR_UNITS = ["day", "week", "month", "year"];
const SUBDAY_UNITS = ["hour", "minute", "second"];
const SUBDAY_UNIT_MS = {
  hour: 3_600_000,
  minute: 60_000,
  second: 1_000,
};

function temporalCalendarBounds(zdt, unit) {
  const tz = zdt.timeZoneId;
  let startDate;
  let nextStartDate;

  if (unit === "day") {
    startDate = zdt.toPlainDate();
    nextStartDate = startDate.add({ days: 1 });
  } else if (unit === "week") {
    // ISO week: Monday = 1 .. Sunday = 7
    startDate = zdt.toPlainDate().subtract({ days: zdt.dayOfWeek - 1 });
    nextStartDate = startDate.add({ days: 7 });
  } else if (unit === "month") {
    startDate = Temporal.PlainDate.from({ year: zdt.year, month: zdt.month, day: 1 });
    nextStartDate = startDate.add({ months: 1 });
  } else if (unit === "year") {
    startDate = Temporal.PlainDate.from({ year: zdt.year, month: 1, day: 1 });
    nextStartDate = startDate.add({ years: 1 });
  } else {
    throw new Error(`Unknown calendar unit: ${unit}`);
  }

  // PlainDate.toZonedDateTime(tz) yields the exact earliest existing instant of that date
  // (or the next existing instant if the date itself was skipped by a >=24h gap).
  const expectedStart = startDate.toZonedDateTime(tz);
  const nextStartEarlier = nextStartDate.toZonedDateTime(tz);
  // Check for discontinuous 00:01 AM fallbacks (e.g. America/Moncton 2006-10-29, America/St_Johns 2009-11-01)
  // where the previous day/month/year reappears AFTER the first 00:00 of nextStartDate.
  // The true global latest instant of `unit` is (nextStartLater - 1ms) if that instant is still in `unit`.
  const nextStartLater = nextStartDate
    .toPlainDateTime("00:00:00")
    .toZonedDateTime(tz, { disambiguation: "later" });
  const endCandidateLater = instantToZdt(nextStartLater.epochMilliseconds - 1, tz);
  const expectedEnd = sameUnit(endCandidateLater, zdt, unit)
    ? endCandidateLater
    : instantToZdt(nextStartEarlier.epochMilliseconds - 1, tz);

  return { expectedStart, expectedEnd, nextStart: nextStartEarlier };
}

function sameUnit(a, b, unit) {
  switch (unit) {
    case "year":
      return a.year === b.year;
    case "month":
      return a.year === b.year && a.month === b.month;
    case "week":
      return (
        (a.weekYear ?? a.yearOfWeek) === (b.weekYear ?? b.yearOfWeek) &&
        (a.weekNumber ?? a.weekOfYear) === (b.weekNumber ?? b.weekOfYear)
      );
    case "day":
      return a.year === b.year && a.month === b.month && a.day === b.day;
    case "hour":
      return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour;
    case "minute":
      return (
        a.year === b.year &&
        a.month === b.month &&
        a.day === b.day &&
        a.hour === b.hour &&
        a.minute === b.minute
      );
    case "second":
      return (
        a.year === b.year &&
        a.month === b.month &&
        a.day === b.day &&
        a.hour === b.hour &&
        a.minute === b.minute &&
        a.second === b.second
      );
    default:
      return false;
  }
}

function checkCalendarStartEnd(DateTime, collector, tz, epochMs, unit, label, tags = []) {
  const zdt = instantToZdt(epochMs, tz);
  const dt = DateTime.fromMillis(epochMs, { zone: tz });
  if (!compareDateTimeToTemporal(dt, zdt).ok) return;

  const { expectedStart, expectedEnd } = temporalCalendarBounds(zdt, unit);

  // --- startOf(unit) ---
  collector.recordCheck(ORACLE);
  const dtStart = dt.startOf(unit);
  const cmpStart = compareDateTimeToTemporal(dtStart, expectedStart);

  if (!cmpStart.ok) {
    const violations = [];
    if (!dtStart.isValid) {
      violations.push(`invalid(${dtStart.invalidReason})`);
    } else {
      const startAsZdt = instantToZdt(dtStart.toMillis(), tz);
      if (!sameUnit(startAsZdt, zdt, unit)) violations.push(`escaped-${unit}`);
      if (dtStart.toMillis() > dt.toMillis()) violations.push("start-after-dt");
      const prevZdt = instantToZdt(dtStart.toMillis() - 1, tz);
      if (sameUnit(prevZdt, zdt, unit)) violations.push("not-earliest-instant-in-unit");
    }

    const startProbe = dtStart.isValid ? probeWallInTemporal(expectedStart, tz) : null;
    const isDiscontinuousFoldStart =
      startProbe?.status === "fold" &&
      dtStart.toMillis() === startProbe.later.epochMilliseconds &&
      expectedStart.epochMilliseconds === startProbe.earlier.epochMilliseconds;

    let category;
    let summary;
    if (!dtStart.isValid) {
      category = `startEndOf:startOf(${unit}):unexpected-invalid`;
      summary = `DateTime#startOf('${unit}') returned Invalid DateTime`;
    } else if (violations.includes("escaped-" + unit)) {
      category = `startEndOf:startOf(${unit}):escaped-unit`;
      summary = `DateTime#startOf('${unit}') landed outside the original ${unit}`;
    } else if (violations.includes("not-earliest-instant-in-unit")) {
      const isSubMin =
        expectedStart.offsetNanoseconds % 60_000_000_000 !== 0 || tags.includes("sub-minute");
      category = isSubMin
        ? `startEndOf:startOf(${unit}):not-earliest-on-sub-minute-fold`
        : `startEndOf:startOf(${unit}):not-earliest-on-midnight-fold`;
      summary = `DateTime#startOf('${unit}') returned the SECOND occurrence of 00:00 (not the earliest valid instant of the ${unit})`;
    } else if (isDiscontinuousFoldStart) {
      category = `startEndOf:startOf(${unit}):not-earliest-on-discontinuous-fold`;
      summary = `DateTime#startOf('${unit}') returned the SECOND occurrence of 00:00 on a discontinuous 00:01 AM fallback ${unit}`;
    } else if (zdt.year <= 0) {
      category = `startEndOf:startOf(${unit}):bc-or-zero-year-mismatch`;
      summary = `DateTime#startOf('${unit}') mismatch for year <= 0`;
    } else {
      category = `startEndOf:startOf(${unit}):temporal-mismatch`;
      summary = `DateTime#startOf('${unit}') disagrees with Temporal earliest instant of ${unit}`;
    }

    collector.recordDivergence({
      oracle: ORACLE,
      category,
      summary,
      tz,
      year: zdt.year,
      tags: [...tags, label, `unit:${unit}`, ...violations],
      input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
        tz
      )} }).startOf(${JSON.stringify(unit)})`,
      luxonResult: formatLuxonDiag(dtStart),
      temporalResult: formatTemporalDiag(expectedStart),
      details: `[${violations.join(", ")}] ${cmpStart.diffs.join("; ")}`,
    });
  }

  // --- endOf(unit) ---
  collector.recordCheck(ORACLE);
  const dtEnd = dt.endOf(unit);
  const cmpEnd = compareDateTimeToTemporal(dtEnd, expectedEnd);

  if (!cmpEnd.ok) {
    const violations = [];
    if (!dtEnd.isValid) {
      violations.push(`invalid(${dtEnd.invalidReason})`);
    } else {
      const endAsZdt = instantToZdt(dtEnd.toMillis(), tz);
      if (!sameUnit(endAsZdt, zdt, unit)) violations.push(`escaped-${unit}`);
      if (dtEnd.toMillis() < dt.toMillis()) violations.push("end-before-dt");
      const nextZdt = instantToZdt(dtEnd.toMillis() + 1, tz);
      if (sameUnit(nextZdt, zdt, unit)) violations.push("not-latest-instant-in-unit");
    }

    const endProbe = dtEnd.isValid ? probeWallInTemporal(expectedEnd, tz) : null;
    const isDiscontinuousFoldEnd =
      endProbe?.status === "fold" &&
      dtEnd.toMillis() === endProbe.earlier.epochMilliseconds &&
      expectedEnd.epochMilliseconds === endProbe.later.epochMilliseconds;

    let category;
    let summary;
    if (!dtEnd.isValid) {
      category = `startEndOf:endOf(${unit}):unexpected-invalid`;
      summary = `DateTime#endOf('${unit}') returned Invalid DateTime`;
    } else if (violations.includes("escaped-" + unit)) {
      category = `startEndOf:endOf(${unit}):escaped-into-next-unit`;
      summary = `DateTime#endOf('${unit}') spilled into a DIFFERENT ${unit} (e.g. next day/month/year when next unit starts with a midnight fold)`;
    } else if (violations.includes("not-latest-instant-in-unit")) {
      category = `startEndOf:endOf(${unit}):not-latest-instant-in-unit`;
      summary = `DateTime#endOf('${unit}') is NOT the latest valid millisecond of the ${unit} (end + 1ms is still in the same ${unit})`;
    } else if (isDiscontinuousFoldEnd) {
      category = `startEndOf:endOf(${unit}):not-latest-on-discontinuous-fold`;
      summary = `DateTime#endOf('${unit}') returned the FIRST occurrence of 23:59:59.999 on a discontinuous 00:01 AM fallback ${unit}`;
    } else if (zdt.year <= 0) {
      category = `startEndOf:endOf(${unit}):bc-or-zero-year-mismatch`;
      summary = `DateTime#endOf('${unit}') mismatch for year <= 0`;
    } else {
      category = `startEndOf:endOf(${unit}):temporal-mismatch`;
      summary = `DateTime#endOf('${unit}') disagrees with Temporal latest instant of ${unit}`;
    }

    collector.recordDivergence({
      oracle: ORACLE,
      category,
      summary,
      tz,
      year: zdt.year,
      tags: [...tags, label, `unit:${unit}`, ...violations],
      input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
        tz
      )} }).endOf(${JSON.stringify(unit)})`,
      luxonResult: formatLuxonDiag(dtEnd),
      temporalResult: formatTemporalDiag(expectedEnd),
      details: `[${violations.join(", ")}] ${cmpEnd.diffs.join("; ")}`,
    });
  }
}

function checkSubdayStartEnd(DateTime, collector, tz, epochMs, unit, label, tags = []) {
  const zdt = instantToZdt(epochMs, tz);
  const dt = DateTime.fromMillis(epochMs, { zone: tz });
  if (!compareDateTimeToTemporal(dt, zdt).ok) return;

  const unitMs = SUBDAY_UNIT_MS[unit];

  // --- startOf(hour|minute|second) ---
  collector.recordCheck(ORACLE);
  const dtStart = dt.startOf(unit);
  if (!dtStart.isValid) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: `startEndOf:startOf(${unit}):unexpected-invalid`,
      summary: `DateTime#startOf('${unit}') returned Invalid DateTime`,
      tz,
      year: zdt.year,
      tags: [...tags, label, `unit:${unit}`],
      input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
        tz
      )} }).startOf(${JSON.stringify(unit)})`,
      luxonResult: formatLuxonDiag(dtStart),
      temporalResult: formatTemporalDiag(zdt),
      details: `invalidReason=${dtStart.invalidReason}`,
    });
  } else {
    const startZdt = instantToZdt(dtStart.toMillis(), tz);
    const prevZdt = instantToZdt(dtStart.toMillis() - 1, tz);
    const cmpStart = compareDateTimeToTemporal(dtStart, startZdt);
    const escaped = !sameUnit(startZdt, zdt, unit);
    const afterDt = dtStart.toMillis() > dt.toMillis();
    const crossedOffset = startZdt.offsetNanoseconds !== zdt.offsetNanoseconds;
    const spanExceeded = dt.toMillis() - dtStart.toMillis() >= unitMs;
    const notTightSameOffset =
      sameUnit(prevZdt, startZdt, unit) && prevZdt.offsetNanoseconds === startZdt.offsetNanoseconds;

    if (!cmpStart.ok || escaped || afterDt || crossedOffset || spanExceeded || notTightSameOffset) {
      const reasons = [];
      if (!cmpStart.ok) reasons.push("temporal-self-mismatch");
      if (escaped) reasons.push(`escaped-${unit}`);
      if (afterDt) reasons.push("start-after-dt");
      if (crossedOffset) reasons.push("crossed-offset");
      if (spanExceeded) reasons.push("span-exceeded");
      if (notTightSameOffset) reasons.push("not-tight-start");

      const category = !cmpStart.ok
        ? `startEndOf:startOf(${unit}):temporal-self-mismatch`
        : escaped
        ? `startEndOf:startOf(${unit}):escaped-unit`
        : afterDt
        ? `startEndOf:startOf(${unit}):start-after-input`
        : crossedOffset
        ? `startEndOf:startOf(${unit}):crossed-offset`
        : spanExceeded
        ? `startEndOf:startOf(${unit}):span-exceeded`
        : `startEndOf:startOf(${unit}):not-tight-start`;
      const detailParts = [...reasons];
      if (!cmpStart.ok) detailParts.push(cmpStart.diffs.join("; "));
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary: `DateTime#startOf('${unit}') violated ${reasons.join("/")} invariant`,
        tz,
        year: zdt.year,
        tags: [...tags, label, `unit:${unit}`, ...reasons],
        input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
          tz
        )} }).startOf(${JSON.stringify(unit)})`,
        luxonResult: formatLuxonDiag(dtStart),
        temporalResult: {
          inputZdt: formatTemporalDiag(zdt),
          startZdt: formatTemporalDiag(startZdt),
          startMinus1msZdt: formatTemporalDiag(prevZdt),
        },
        details: detailParts.join("; "),
      });
    }
  }

  // --- endOf(hour|minute|second) ---
  collector.recordCheck(ORACLE);
  const dtEnd = dt.endOf(unit);
  if (!dtEnd.isValid) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: `startEndOf:endOf(${unit}):unexpected-invalid`,
      summary: `DateTime#endOf('${unit}') returned Invalid DateTime`,
      tz,
      year: zdt.year,
      tags: [...tags, label, `unit:${unit}`],
      input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
        tz
      )} }).endOf(${JSON.stringify(unit)})`,
      luxonResult: formatLuxonDiag(dtEnd),
      temporalResult: formatTemporalDiag(zdt),
      details: `invalidReason=${dtEnd.invalidReason}`,
    });
  } else {
    const endZdt = instantToZdt(dtEnd.toMillis(), tz);
    const nextZdt = instantToZdt(dtEnd.toMillis() + 1, tz);
    const cmpEnd = compareDateTimeToTemporal(dtEnd, endZdt);
    const escaped = !sameUnit(endZdt, zdt, unit);
    const beforeDt = dtEnd.toMillis() < dt.toMillis();
    const crossedOffset = endZdt.offsetNanoseconds !== zdt.offsetNanoseconds;
    const spanExceeded = dtEnd.toMillis() - dt.toMillis() >= unitMs;
    const notTightSameOffset =
      sameUnit(nextZdt, endZdt, unit) && nextZdt.offsetNanoseconds === endZdt.offsetNanoseconds;

    if (!cmpEnd.ok || escaped || beforeDt || crossedOffset || spanExceeded || notTightSameOffset) {
      const reasons = [];
      if (!cmpEnd.ok) reasons.push("temporal-self-mismatch");
      if (escaped) reasons.push(`escaped-${unit}`);
      if (beforeDt) reasons.push("end-before-dt");
      if (crossedOffset) reasons.push("crossed-offset");
      if (spanExceeded) reasons.push("span-exceeded");
      if (notTightSameOffset) reasons.push("not-tight-end");

      const category = !cmpEnd.ok
        ? `startEndOf:endOf(${unit}):temporal-self-mismatch`
        : escaped
        ? `startEndOf:endOf(${unit}):escaped-into-other-unit`
        : beforeDt
        ? `startEndOf:endOf(${unit}):end-before-input`
        : crossedOffset
        ? `startEndOf:endOf(${unit}):crossed-offset`
        : spanExceeded
        ? `startEndOf:endOf(${unit}):span-exceeded`
        : `startEndOf:endOf(${unit}):not-tight-end`;
      const detailParts = [...reasons];
      if (!cmpEnd.ok) detailParts.push(cmpEnd.diffs.join("; "));
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary: `DateTime#endOf('${unit}') violated ${reasons.join(
          "/"
        )} invariant (e.g. non-hour/sub-minute/fold transition causes wrong subday bound)`,
        tz,
        year: zdt.year,
        tags: [...tags, label, `unit:${unit}`, ...reasons],
        input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
          tz
        )} }).endOf(${JSON.stringify(unit)})`,
        luxonResult: formatLuxonDiag(dtEnd),
        temporalResult: {
          inputZdt: formatTemporalDiag(zdt),
          endZdt: formatTemporalDiag(endZdt),
          endPlus1msZdt: formatTemporalDiag(nextZdt),
        },
        details: detailParts.join("; "),
      });
    }
  }

  // --- combined span check: endOf(unit) - startOf(unit) must strictly stay < unitMs ---
  if (dtStart.isValid && dtEnd.isValid) {
    collector.recordCheck(ORACLE);
    const totalSpanMs = dtEnd.toMillis() - dtStart.toMillis();
    if (totalSpanMs < 0 || totalSpanMs >= unitMs) {
      collector.recordDivergence({
        oracle: ORACLE,
        category: `startEndOf:span(${unit}):span-exceeded`,
        summary: `DateTime#endOf('${unit}') - startOf('${unit}') span out of [0, ${unitMs})`,
        tz,
        year: zdt.year,
        tags: [...tags, label, `unit:${unit}`, "span-exceeded"],
        input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
          tz
        )} }) startOf/endOf(${JSON.stringify(unit)})`,
        luxonResult: {
          start: formatLuxonDiag(dtStart),
          end: formatLuxonDiag(dtEnd),
          spanMs: totalSpanMs,
        },
        temporalResult: {
          inputZdt: formatTemporalDiag(zdt),
          maxAllowedSpanMs: unitMs - 1,
        },
        details: `spanMs=${totalSpanMs} (expected 0 <= spanMs < ${unitMs})`,
      });
    }
  }
}

export function runStartEndOfOracle(luxon, dataset, collector) {
  const { DateTime } = luxon;

  for (const entry of dataset.zoneEntries) {
    const { tz, transitions } = entry;

    for (const { transition: tr, points } of transitions) {
      const tags = tr.tags;

      // Collect unique anchor instants on transition day(s) & adjacent days:
      //  - before_1ms, at_transition, fold_first_start/mid, fold_second_mid
      //  - day before transition at 12:00, transition day(s) at 00:00/12:00/23:59:59.999, day after at 12:00
      const testInstants = [];
      const seenMs = new Set();
      const addInst = (epochMs, label) => {
        if (!seenMs.has(epochMs)) {
          seenMs.add(epochMs);
          testInstants.push({ epochMs, label });
        }
      };

      for (const pt of points.instants) {
        if (
          [
            "before_1s",
            "before_1ms",
            "at_transition",
            "fold_first_start",
            "fold_first_mid",
            "fold_second_mid",
          ].includes(pt.label)
        ) {
          addInst(pt.epochMs, pt.label);
        }
      }

      // Add noon on day before, transition day(s), and day after — especially catches
      // day-before.endOf('day') spilling into midnight-fold day & noon.startOf('day') on midnight-fold day!
      for (const d of points.anchorDates) {
        const pd = Temporal.PlainDate.from({ year: d.year, month: d.month, day: d.day });
        for (const offsetDay of [-1, 0, 1]) {
          const curPd = offsetDay === 0 ? pd : pd.add({ days: offsetDay });
          const noon = curPd.toZonedDateTime({ timeZone: tz, plainTime: "12:00:00" });
          if (noon.year === curPd.year && noon.month === curPd.month && noon.day === curPd.day) {
            addInst(
              noon.epochMilliseconds,
              `${d.label}_d${offsetDay >= 0 ? "+" : ""}${offsetDay}_noon`
            );
          }
          const startOfDay = curPd.toZonedDateTime(tz);
          if (
            startOfDay.year === curPd.year &&
            startOfDay.month === curPd.month &&
            startOfDay.day === curPd.day
          ) {
            addInst(
              startOfDay.epochMilliseconds,
              `${d.label}_d${offsetDay >= 0 ? "+" : ""}${offsetDay}_start`
            );
          }
        }
      }

      // Also add 45m / 30m / 30s before transition for half-hour / non-hour / sub-minute subday checks
      // (before_45m specifically catches e.g. Australia/Lord_Howe 2023-04-02T01:15+11:00 endOf('hour') < dt)
      addInst(tr.transitionMs - 45 * 60_000, "before_45m");
      addInst(tr.transitionMs - 30 * 60_000, "before_30m");
      addInst(tr.transitionMs - 30_000, "before_30s");

      for (const inst of testInstants) {
        for (const unit of CALENDAR_UNITS) {
          checkCalendarStartEnd(DateTime, collector, tz, inst.epochMs, unit, inst.label, tags);
        }
        // Run sub-day checks on points close to the transition instant
        if (Math.abs(inst.epochMs - tr.transitionMs) <= 2 * 3600_000) {
          for (const unit of SUBDAY_UNITS) {
            checkSubdayStartEnd(DateTime, collector, tz, inst.epochMs, unit, inst.label, tags);
          }
        }
      }
    }
  }

  // Curated calendar edges (leap day, ISO 53-week year boundaries, year 0..99, negative years)
  const targetZones = new Set(dataset.zoneEntries.map((e) => e.tz));
  const repZones = CURATED_REPRESENTATIVE_ZONES.filter((z) => targetZones.has(z));
  for (const tz of repZones) {
    for (const item of dataset.calendarEdgeWallDates) {
      const zdt = wallToZdt(item.wall, tz, "compatible");
      for (const unit of CALENDAR_UNITS) {
        checkCalendarStartEnd(DateTime, collector, tz, zdt.epochMilliseconds, unit, item.label, [
          "calendar-edge",
        ]);
      }
    }
  }
}
