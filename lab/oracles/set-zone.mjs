/**
 * Oracle (b): DateTime#setZone Differential Verification
 *
 * Covers:
 *  - Instant-preserving setZone(targetZone) vs Temporal.ZonedDateTime#withTimeZone
 *  - Wall-preserving setZone(targetZone, { keepLocalTime: true }) vs Temporal.PlainDateTime#toZonedDateTime
 *    from UTC and from far-offset source zones (+14:00 / -11:00) into normal, gap, fold, sub-minute, and day-skip targets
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

const ORACLE = "setZone";

const INSTANT_TARGET_ZONES = [
  "UTC",
  "America/New_York",
  "Australia/Lord_Howe",
  "Pacific/Kiritimati",
  "America/Sao_Paulo",
  "Africa/Abidjan",
];

const KEEP_LOCAL_SRC_ZONES = ["UTC", "Pacific/Kiritimati", "Pacific/Pago_Pago"];

function checkKeepInstant(DateTime, collector, srcTz, targetTz, epochMs, label, tags = []) {
  collector.recordCheck(ORACLE);
  const dtSrc = DateTime.fromMillis(epochMs, { zone: srcTz });
  const dtRes = dtSrc.setZone(targetTz);
  const zdtTarget = instantToZdt(epochMs, srcTz).withTimeZone(targetTz);

  const cmp = compareDateTimeToTemporal(dtRes, zdtTarget);
  if (cmp.ok) return;

  const isSubMin = zdtTarget.offsetNanoseconds % 60_000_000_000 !== 0;
  let category;
  let summary;
  if (zdtTarget.year <= 0) {
    category = "setZone:keepInstant:bc-or-zero-year-mismatch";
    summary = "setZone(target) calendar/offset mismatch for year <= 0";
  } else if (isSubMin) {
    category = "setZone:keepInstant:sub-minute-offset-mismatch";
    summary = "setZone(target) mismatch on historical sub-minute offset";
  } else {
    category = "setZone:keepInstant:mismatch";
    summary = "setZone(target) disagrees with Temporal.ZonedDateTime#withTimeZone";
  }

  collector.recordDivergence({
    oracle: ORACLE,
    category,
    summary,
    tz: targetTz,
    year: zdtTarget.year,
    tags: [...tags, label, `src:${srcTz}`],
    input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(
      srcTz
    )} }).setZone(${JSON.stringify(targetTz)})`,
    luxonResult: formatLuxonDiag(dtRes),
    temporalResult: formatTemporalDiag(zdtTarget),
    details: cmp.diffs.join("; "),
  });
}

function checkKeepLocalTime(DateTime, collector, srcTz, targetTz, wall, label, tags = []) {
  if (srcTz === targetTz) return;
  // Ensure `wall` exists cleanly in srcTz first (UTC always exists; for non-UTC verify wall matches)
  const srcProbe = probeWallInTemporal(wall, srcTz);
  if (srcProbe.status !== "normal") return;

  collector.recordCheck(ORACLE);
  const dtSrc = DateTime.fromMillis(srcProbe.compatible.epochMilliseconds, { zone: srcTz });
  // Only test if source DateTime accurately represents `wall`
  if (
    !dtSrc.isValid ||
    dtSrc.year !== wall.year ||
    dtSrc.month !== wall.month ||
    dtSrc.day !== wall.day ||
    dtSrc.hour !== wall.hour ||
    dtSrc.minute !== wall.minute ||
    dtSrc.second !== wall.second ||
    dtSrc.millisecond !== wall.millisecond
  ) {
    return;
  }

  const dtRes = dtSrc.setZone(targetTz, { keepLocalTime: true });
  const targetProbe = probeWallInTemporal(wall, targetTz);

  if (!dtRes.isValid) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: "setZone:keepLocalTime:unexpected-invalid",
      summary: "setZone(target, { keepLocalTime: true }) returned Invalid DateTime",
      tz: targetTz,
      year: wall.year,
      tags: [...tags, label, `src:${srcTz}`],
      input: `DateTime.fromMillis(${
        srcProbe.compatible.epochMilliseconds
      }, { zone: ${JSON.stringify(srcTz)} }).setZone(${JSON.stringify(
        targetTz
      )}, { keepLocalTime: true })`,
      luxonResult: formatLuxonDiag(dtRes),
      temporalResult: formatTemporalDiag(targetProbe.compatible),
      details: `invalidReason=${dtRes.invalidReason}`,
    });
    return;
  }

  const isSubMin =
    targetProbe.compatible.offsetNanoseconds % 60_000_000_000 !== 0 ||
    targetProbe.earlier.offsetNanoseconds % 60_000_000_000 !== 0 ||
    targetProbe.later.offsetNanoseconds % 60_000_000_000 !== 0;

  if (targetProbe.status === "normal") {
    const cmp = compareDateTimeToTemporal(dtRes, targetProbe.compatible);
    if (!cmp.ok) {
      const category =
        wall.year <= 0
          ? "setZone:keepLocalTime:normal-bc-or-zero-year-mismatch"
          : isSubMin
          ? "setZone:keepLocalTime:normal-sub-minute-mismatch"
          : "setZone:keepLocalTime:normal-wall-mismatch";
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary:
          "setZone(target, { keepLocalTime: true }) mismatched on unambiguous target wall time",
        tz: targetTz,
        year: wall.year,
        tags: [...tags, label, `src:${srcTz}`],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(
          srcTz
        )} }).setZone(${JSON.stringify(targetTz)}, { keepLocalTime: true })`,
        luxonResult: formatLuxonDiag(dtRes),
        temporalResult: formatTemporalDiag(targetProbe.compatible),
        details: cmp.diffs.join("; "),
      });
    }
  } else if (targetProbe.status === "gap") {
    const cmp = compareDateTimeToTemporal(dtRes, targetProbe.compatible);
    if (!cmp.ok) {
      const category = tags.includes("day-skip")
        ? "setZone:keepLocalTime:gap-day-skip-mismatch"
        : isSubMin || tags.includes("sub-minute")
        ? "setZone:keepLocalTime:gap-sub-minute-mismatch"
        : "setZone:keepLocalTime:gap-resolution-mismatch";
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary:
          "setZone(target, { keepLocalTime: true }) mis-resolved gap wall time in target zone",
        tz: targetTz,
        year: wall.year,
        tags: [...tags, label, `src:${srcTz}`],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(
          srcTz
        )} }).setZone(${JSON.stringify(targetTz)}, { keepLocalTime: true })`,
        luxonResult: formatLuxonDiag(dtRes),
        temporalResult: formatTemporalDiag(targetProbe.compatible),
        details: cmp.diffs.join("; "),
      });
    }
  } else {
    // fold in targetZone
    const cmpEarlier = compareDateTimeToTemporal(dtRes, targetProbe.earlier);
    const cmpLater = compareDateTimeToTemporal(dtRes, targetProbe.later);
    if (!cmpEarlier.ok && !cmpLater.ok) {
      const category = tags.includes("day-skip")
        ? "setZone:keepLocalTime:fold-day-repeat-invalid"
        : isSubMin || tags.includes("sub-minute")
        ? "setZone:keepLocalTime:fold-sub-minute-invalid"
        : "setZone:keepLocalTime:fold-invalid-resolution";
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary:
          "setZone(target, { keepLocalTime: true }) on fold matched NEITHER earlier NOR later valid occurrence",
        tz: targetTz,
        year: wall.year,
        tags: [...tags, label, `src:${srcTz}`],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(
          srcTz
        )} }).setZone(${JSON.stringify(targetTz)}, { keepLocalTime: true })`,
        luxonResult: formatLuxonDiag(dtRes),
        temporalResult: {
          earlier: formatTemporalDiag(targetProbe.earlier),
          later: formatTemporalDiag(targetProbe.later),
        },
        details: `vs earlier: [${cmpEarlier.diffs.join(", ")}] | vs later: [${cmpLater.diffs.join(
          ", "
        )}]`,
      });
    } else if (!cmpEarlier.ok && cmpLater.ok) {
      collector.recordDivergence({
        oracle: ORACLE,
        category: "setZone:keepLocalTime:fold-disambiguation-later",
        summary:
          "setZone(target, { keepLocalTime: true }) picked later fold occurrence vs Temporal compatible (earlier)",
        tz: targetTz,
        year: wall.year,
        tags: [...tags, label, `src:${srcTz}`],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(
          srcTz
        )} }).setZone(${JSON.stringify(targetTz)}, { keepLocalTime: true })`,
        luxonResult: formatLuxonDiag(dtRes),
        temporalResult: formatTemporalDiag(targetProbe.earlier),
        details: `picked later=${targetProbe.later.toString()}`,
      });
    }
  }
}

export function runSetZoneOracle(luxon, dataset, collector) {
  const { DateTime } = luxon;

  for (const entry of dataset.zoneEntries) {
    const { tz, transitions } = entry;

    // Baseline instant conversions UTC <-> tz
    for (const base of dataset.baselineInstants) {
      checkKeepInstant(DateTime, collector, "UTC", tz, base.epochMs, base.label, ["baseline"]);
      checkKeepInstant(DateTime, collector, tz, "UTC", base.epochMs, base.label, ["baseline"]);
    }

    for (const { transition: tr, points } of transitions) {
      // Instant-preserving across key transition instants
      const keyInstants = points.instants.filter((p) =>
        ["before_1ms", "at_transition", "fold_first_mid", "fold_second_mid"].includes(p.label)
      );
      for (const pt of keyInstants) {
        checkKeepInstant(DateTime, collector, "UTC", tz, pt.epochMs, pt.label, tr.tags);
        // Convert from tz to 2 contrasting target zones
        for (const targetTz of INSTANT_TARGET_ZONES) {
          if (targetTz === tz) continue;
          // Keep full fan-out for representative/special transitions, and UTC+NY for all
          if (
            targetTz === "UTC" ||
            targetTz === "America/New_York" ||
            tr.tags.includes("day-skip") ||
            tr.tags.includes("sub-minute") ||
            tr.tags.includes("half-hour")
          ) {
            checkKeepInstant(DateTime, collector, tz, targetTz, pt.epochMs, pt.label, tr.tags);
          }
        }
      }

      // keepLocalTime: true from UTC (and far-offset zones on key points) into target tz
      for (const wp of points.wallPoints) {
        checkKeepLocalTime(DateTime, collector, "UTC", tz, wp.wall, wp.label, tr.tags);
        if (wp.kind === "gap" || wp.kind === "fold") {
          for (const farSrc of KEEP_LOCAL_SRC_ZONES) {
            if (farSrc === "UTC") continue;
            checkKeepLocalTime(DateTime, collector, farSrc, tz, wp.wall, wp.label, tr.tags);
          }
        }
      }
    }
  }

  // Calendar edge wall dates (BC, 0..99, leap day, far future) on representative zones
  const targetZones = new Set(dataset.zoneEntries.map((e) => e.tz));
  const repZones = CURATED_REPRESENTATIVE_ZONES.filter((z) => targetZones.has(z));
  for (const tz of repZones) {
    for (const item of dataset.calendarEdgeWallDates) {
      const zdtUtc = wallToZdt(item.wall, "UTC");
      checkKeepInstant(DateTime, collector, "UTC", tz, zdtUtc.epochMilliseconds, item.label, [
        "calendar-edge",
      ]);
      checkKeepLocalTime(DateTime, collector, "UTC", tz, item.wall, item.label, ["calendar-edge"]);
    }
  }
}
