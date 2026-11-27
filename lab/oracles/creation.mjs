/**
 * Oracle (a): DateTime Creation & Offset Verification
 *
 * Covers:
 *  - DateTime.fromMillis(epochMs, { zone })
 *  - DateTime.fromObject(wallObj, { zone }) across normal, gap, fold, historical sub-minute, negative/far years
 *  - DateTime.prototype.getPossibleOffsets() on fold & non-fold instants
 *  - DateTime.fromISO(iso, opts) across pure offset, [IANA], offset+[IANA], Z+[IANA], sub-minute offset, extended years
 */

import { CURATED_REPRESENTATIVE_ZONES } from "../tz-boundaries.mjs";
import {
  compareDateTimeToTemporal,
  formatLuxonDiag,
  formatTemporalDiag,
  formatTemporalExact,
  formatWallIso,
  instantToZdt,
  probeWallInTemporal,
  wallToZdt,
} from "./common.mjs";

const ORACLE = "creation";

function checkFromMillis(DateTime, collector, tz, epochMs, label, tags = []) {
  collector.recordCheck(ORACLE);
  const zdt = instantToZdt(epochMs, tz);
  const dt = DateTime.fromMillis(epochMs, { zone: tz });
  const cmp = compareDateTimeToTemporal(dt, zdt);
  if (cmp.ok) return;

  const isSubMin = zdt.offsetNanoseconds % 60_000_000_000 !== 0;
  let category;
  let summary;
  let verdict = "真 Luxon bug";

  if (!dt.isValid) {
    category = "creation:fromMillis:unexpected-invalid";
    summary = "DateTime.fromMillis returned Invalid DateTime for a valid Temporal instant";
  } else if (zdt.year <= 0) {
    category = "creation:fromMillis:bc-or-zero-year-mismatch";
    summary = "DateTime.fromMillis offset/calendar mismatch for year <= 0 (BC / year 0)";
  } else if (zdt.year >= 10000) {
    category = "creation:fromMillis:far-future-year-mismatch";
    summary = "DateTime.fromMillis offset/calendar mismatch for year >= 10000";
  } else if (isSubMin) {
    category = "creation:fromMillis:sub-minute-offset-mismatch";
    summary = "DateTime.fromMillis mismatch on historical sub-minute UTC offset";
  } else {
    category = "creation:fromMillis:calendar-or-offset-mismatch";
    summary =
      "DateTime.fromMillis calendar/offset disagrees with Temporal.Instant.toZonedDateTimeISO";
  }

  collector.recordDivergence({
    oracle: ORACLE,
    category,
    summary,
    preliminaryVerdict: verdict,
    tz,
    year: zdt.year,
    tags: [...tags, label],
    input: `DateTime.fromMillis(${epochMs}, { zone: ${JSON.stringify(tz)} })`,
    luxonResult: formatLuxonDiag(dt),
    temporalResult: formatTemporalDiag(zdt),
    details: cmp.diffs.join("; "),
  });
}

function checkFromObject(DateTime, collector, tz, wall, label, tags = []) {
  collector.recordCheck(ORACLE);
  const probe = probeWallInTemporal(wall, tz);
  const dt = DateTime.fromObject(wall, { zone: tz });

  if (!dt.isValid) {
    collector.recordDivergence({
      oracle: ORACLE,
      category: "creation:fromObject:unexpected-invalid",
      summary: "DateTime.fromObject returned Invalid DateTime for valid wall-clock fields",
      tz,
      year: wall.year,
      tags: [...tags, label],
      input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
      luxonResult: formatLuxonDiag(dt),
      temporalResult: formatTemporalDiag(probe.compatible),
      details: `invalidReason=${dt.invalidReason}`,
    });
    return;
  }

  const isSubMin =
    probe.compatible.offsetNanoseconds % 60_000_000_000 !== 0 ||
    probe.earlier.offsetNanoseconds % 60_000_000_000 !== 0 ||
    probe.later.offsetNanoseconds % 60_000_000_000 !== 0;

  if (probe.status === "normal") {
    const cmp = compareDateTimeToTemporal(dt, probe.compatible);
    if (!cmp.ok) {
      let category;
      let summary;
      if (wall.year <= 0) {
        category = "creation:fromObject:normal-bc-or-zero-year-mismatch";
        summary = "DateTime.fromObject mismatch on normal wall time for year <= 0";
      } else if (wall.year >= 10000) {
        category = "creation:fromObject:normal-far-future-year-mismatch";
        summary = "DateTime.fromObject mismatch on normal wall time for year >= 10000";
      } else if (isSubMin) {
        category = "creation:fromObject:normal-sub-minute-offset-mismatch";
        summary =
          "DateTime.fromObject mismatch on normal wall time with historical sub-minute offset";
      } else {
        category = "creation:fromObject:normal-wall-mismatch";
        summary = "DateTime.fromObject mismatch on unambiguous existing wall time";
      }
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary,
        tz,
        year: wall.year,
        tags: [...tags, label],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(probe.compatible),
        details: cmp.diffs.join("; "),
      });
    } else if (dt.wasHole) {
      collector.recordDivergence({
        oracle: ORACLE,
        category: "creation:fromObject:normal-marked-as-hole",
        summary: "DateTime.fromObject set wasHole=true on an existing unambiguous wall time",
        tz,
        year: wall.year,
        tags: [...tags, label],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(probe.compatible),
        details: "wasHole=true for normal existing wall time",
      });
    }
  } else if (probe.status === "gap") {
    const cmp = compareDateTimeToTemporal(dt, probe.compatible);
    if (!cmp.ok) {
      let category;
      let summary;
      if (tags.includes("day-skip")) {
        category = "creation:fromObject:gap-day-skip-mismatch";
        summary =
          "DateTime.fromObject mis-resolves non-existent wall time during a full-day (>=12h) skip";
      } else if (isSubMin || tags.includes("sub-minute")) {
        category = "creation:fromObject:gap-sub-minute-mismatch";
        summary =
          "DateTime.fromObject mis-resolves non-existent wall time during a historical sub-minute gap";
      } else {
        category = "creation:fromObject:gap-resolution-mismatch";
        summary =
          "DateTime.fromObject gap (spring-forward) resolution disagrees with Temporal 'compatible'";
      }
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary,
        tz,
        year: wall.year,
        tags: [...tags, label],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(probe.compatible),
        details: cmp.diffs.join("; "),
      });
    } else if (!dt.wasHole) {
      collector.recordDivergence({
        oracle: ORACLE,
        category: "creation:fromObject:gap-wasHole-false",
        summary: "DateTime.fromObject resolved gap correctly but reported wasHole=false",
        tz,
        year: wall.year,
        tags: [...tags, label],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(probe.compatible),
        details: "wasHole=false on non-existent gap wall time",
      });
    }
  } else {
    // fold (ambiguous wall time)
    const cmpEarlier = compareDateTimeToTemporal(dt, probe.earlier);
    const cmpLater = compareDateTimeToTemporal(dt, probe.later);

    if (!cmpEarlier.ok && !cmpLater.ok) {
      const category = tags.includes("day-skip")
        ? "creation:fromObject:fold-day-repeat-invalid-resolution"
        : isSubMin || tags.includes("sub-minute")
        ? "creation:fromObject:fold-sub-minute-invalid-resolution"
        : "creation:fromObject:fold-invalid-resolution";
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary:
          "DateTime.fromObject on ambiguous fold wall time returned an instant matching NEITHER earlier NOR later occurrence",
        tz,
        year: wall.year,
        tags: [...tags, label],
        input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: {
          earlier: formatTemporalDiag(probe.earlier),
          later: formatTemporalDiag(probe.later),
        },
        details: `vs earlier: [${cmpEarlier.diffs.join(", ")}] | vs later: [${cmpLater.diffs.join(
          ", "
        )}]`,
      });
    } else {
      if (dt.wasHole) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromObject:fold-marked-as-hole",
          summary:
            "DateTime.fromObject set wasHole=true on an ambiguous fold (existing repeated) wall time",
          tz,
          year: wall.year,
          tags: [...tags, label],
          input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
          luxonResult: formatLuxonDiag(dt),
          temporalResult: formatTemporalDiag(cmpEarlier.ok ? probe.earlier : probe.later),
          details: "wasHole=true for fold wall time",
        });
      }
      if (!cmpEarlier.ok && cmpLater.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromObject:fold-disambiguation-later",
          summary:
            "DateTime.fromObject picked later (post-transition) fold instant vs Temporal compatible (earlier)",
          tz,
          year: wall.year,
          tags: [...tags, label],
          input: `DateTime.fromObject(${JSON.stringify(wall)}, { zone: ${JSON.stringify(tz)} })`,
          luxonResult: formatLuxonDiag(dt),
          temporalResult: formatTemporalDiag(probe.earlier),
          details: `luxon picked later=${probe.later.toString()} vs temporal compatible=${probe.earlier.toString()}`,
        });
      }
    }
  }
}

function checkPossibleOffsetsOnFold(DateTime, collector, tz, wall, label, tags = []) {
  collector.recordCheck(ORACLE);
  const probe = probeWallInTemporal(wall, tz);
  if (probe.status !== "fold") return;

  const dtEarlier = DateTime.fromMillis(probe.earlier.epochMilliseconds, { zone: tz });
  const possible = dtEarlier.getPossibleOffsets();
  const expectedSet = [probe.earlier.epochMilliseconds, probe.later.epochMilliseconds].sort(
    (a, b) => a - b
  );
  const actualSet = possible.map((d) => d.toMillis()).sort((a, b) => a - b);

  const match =
    actualSet.length === 2 && actualSet[0] === expectedSet[0] && actualSet[1] === expectedSet[1];
  if (!match) {
    const isSubMin =
      probe.earlier.offsetNanoseconds % 60_000_000_000 !== 0 ||
      probe.later.offsetNanoseconds % 60_000_000_000 !== 0;
    const category = tags.includes("day-skip")
      ? "creation:getPossibleOffsets:day-repeat-fold-miss"
      : isSubMin || tags.includes("sub-minute")
      ? "creation:getPossibleOffsets:sub-minute-fold-miss"
      : "creation:getPossibleOffsets:fold-miss";
    collector.recordDivergence({
      oracle: ORACLE,
      category,
      summary:
        "DateTime#getPossibleOffsets() failed to return both valid instants of an ambiguous fold",
      tz,
      year: wall.year,
      tags: [...tags, label],
      input: `DateTime.fromMillis(${probe.earlier.epochMilliseconds}, { zone: ${JSON.stringify(
        tz
      )} }).getPossibleOffsets()`,
      luxonResult: possible.map(formatLuxonDiag),
      temporalResult: [formatTemporalDiag(probe.earlier), formatTemporalDiag(probe.later)],
      details: `got ${actualSet.length} instants [${actualSet.join(
        ", "
      )}] vs expected [${expectedSet.join(", ")}]`,
    });
  }
}

function checkFromISOTransition(DateTime, collector, tz, tr, points) {
  const tags = tr.tags;

  // 1. Test RFC 9557 / Temporal format: YYYY-MM-DDTHH:mm:ss.SSS±HH:MM[IANA] (exact offset + [IANA])
  // Especially critical for BOTH halves of a fold AND normal instants!
  const isoInstantsToTest =
    tr.kind === "fold"
      ? points.instants.filter((p) =>
          [
            "fold_first_start",
            "fold_first_mid",
            "at_transition",
            "fold_second_mid",
            "before_1ms",
          ].includes(p.label)
        )
      : points.instants.filter((p) => ["before_1ms", "at_transition"].includes(p.label));

  for (const pt of isoInstantsToTest) {
    const zdt = instantToZdt(pt.epochMs, tz);
    const hasSubMinOffset = zdt.offsetNanoseconds % 60_000_000_000 !== 0;
    const exactIso = formatTemporalExact(zdt); // includes :ss if sub-minute offset

    // (a) Exact offset + [IANA] with { setZone: true }
    collector.recordCheck(ORACLE);
    const dt = DateTime.fromISO(exactIso, { setZone: true });
    const cmp = compareDateTimeToTemporal(dt, zdt);
    if (!cmp.ok) {
      let category;
      let summary;
      let verdict = "真 Luxon bug";
      if (hasSubMinOffset && !dt.isValid && dt.invalidReason === "unparsable") {
        category = "creation:fromISO:sub-minute-offset-unparsable";
        summary =
          "DateTime.fromISO cannot parse RFC 9557 / ISO offsets with seconds (e.g. +00:09:21[Zone])";
        verdict = "需主线程裁决 (RFC 9557 秒级偏移支持)";
      } else if (tr.kind === "fold") {
        category = "creation:fromISO:offset-plus-iana-ignores-offset-on-fold";
        summary =
          "DateTime.fromISO('...±HH:MM[IANA]', { setZone: true }) discards the numeric offset and resolves fold to the wrong occurrence";
      } else {
        category = "creation:fromISO:offset-plus-iana-mismatch";
        summary =
          "DateTime.fromISO('...±HH:MM[IANA]', { setZone: true }) disagrees with Temporal.ZonedDateTime.from";
      }
      collector.recordDivergence({
        oracle: ORACLE,
        category,
        summary,
        preliminaryVerdict: verdict,
        tz,
        year: zdt.year,
        tags: [...tags, pt.label],
        input: `DateTime.fromISO(${JSON.stringify(exactIso)}, { setZone: true })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(zdt),
        details: cmp.diffs.join("; "),
      });
    }

    // (b) Also test round-trip of Luxon's own toISO({ extendedZone: true }) for exact minute offsets
    if (!hasSubMinOffset) {
      collector.recordCheck(ORACLE);
      const dtOrig = DateTime.fromMillis(pt.epochMs, { zone: tz });
      const luxonIso = dtOrig.toISO({ extendedZone: true });
      const dtRt = DateTime.fromISO(luxonIso, { setZone: true });
      const cmpRt = compareDateTimeToTemporal(dtRt, zdt);
      if (!cmpRt.ok) {
        const isFold = tr.kind === "fold";
        const isBug1FalseHole = !isFold && luxonIso === exactIso && dtRt.isValid && dtRt.wasHole;
        const category = isFold
          ? "creation:fromISO:roundtrip-extendedZone-loses-fold-instant"
          : isBug1FalseHole
          ? "creation:fromISO:roundtrip-extendedZone-fixOffset-hole"
          : "creation:fromISO:roundtrip-extendedZone-non-fold-mismatch";
        const summary = isFold
          ? "DateTime.fromISO(dt.toISO({ extendedZone: true }), { setZone: true }) fails to round-trip fold instant (offset discarded when [IANA] present)"
          : isBug1FalseHole
          ? "DateTime.fromISO(dt.toISO({ extendedZone: true }), { setZone: true }) hit fixOffset single-step false-hole bug on existing non-fold instant"
          : "DateTime.fromISO(dt.toISO({ extendedZone: true }), { setZone: true }) failed to round-trip a non-fold instant";
        collector.recordDivergence({
          oracle: ORACLE,
          category,
          summary,
          tz,
          year: zdt.year,
          tags: [...tags, pt.label],
          input: `DateTime.fromISO(${JSON.stringify(luxonIso)}, { setZone: true })`,
          luxonResult: formatLuxonDiag(dtRt),
          temporalResult: formatTemporalDiag(zdt),
          details: cmpRt.diffs.join("; "),
        });
      }

      // (c) Pure numeric offset (no [IANA]) with { zone: tz }
      const offsetOnlyIso = `${formatWallIso(zdt)}${zdt.offset}`;
      collector.recordCheck(ORACLE);
      const dtOff = DateTime.fromISO(offsetOnlyIso, { zone: tz });
      const cmpOff = compareDateTimeToTemporal(dtOff, zdt);
      if (!cmpOff.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromISO:numeric-offset-with-zone-opt-mismatch",
          summary: "DateTime.fromISO('...±HH:MM', { zone }) disagrees with Temporal",
          tz,
          year: zdt.year,
          tags: [...tags, pt.label],
          input: `DateTime.fromISO(${JSON.stringify(offsetOnlyIso)}, { zone: ${JSON.stringify(
            tz
          )} })`,
          luxonResult: formatLuxonDiag(dtOff),
          temporalResult: formatTemporalDiag(zdt),
          details: cmpOff.diffs.join("; "),
        });
      }
    }
  }

  // 2. Test Z[IANA] format (RFC 9557 UTC instant with IANA zone annotation, e.g. 2024-03-10T07:00:00.000Z[America/New_York])
  {
    const zdt = instantToZdt(tr.transitionMs, tz);
    const utcZdt = instantToZdt(tr.transitionMs, "UTC");
    const zWithIana = `${formatWallIso(utcZdt)}Z[${tz}]`;
    collector.recordCheck(ORACLE);
    const dt = DateTime.fromISO(zWithIana, { setZone: true });
    const cmp = compareDateTimeToTemporal(dt, zdt);
    if (!cmp.ok) {
      collector.recordDivergence({
        oracle: ORACLE,
        category: "creation:fromISO:utc-Z-plus-iana-ignores-Z",
        summary:
          "DateTime.fromISO('...Z[IANA]', { setZone: true }) ignores 'Z' and misinterprets UTC wall time as local time in [IANA]",
        preliminaryVerdict: "真 Luxon bug (或 RFC 9557 偏移+时区解析缺陷，需裁决)",
        tz,
        year: zdt.year,
        tags: [...tags, "z-plus-iana"],
        input: `DateTime.fromISO(${JSON.stringify(zWithIana)}, { setZone: true })`,
        luxonResult: formatLuxonDiag(dt),
        temporalResult: formatTemporalDiag(zdt),
        details: cmp.diffs.join("; "),
      });
    }
  }

  // 3. Test wall time + [IANA] (no offset) on gap_mid and fold_mid
  for (const wp of points.wallPoints) {
    if (wp.label !== "gap_mid" && wp.label !== "fold_mid") continue;
    const wallIsoIana = `${formatWallIso(wp.wall)}[${tz}]`;
    const probe = probeWallInTemporal(wp.wall, tz);
    collector.recordCheck(ORACLE);
    const dt = DateTime.fromISO(wallIsoIana, { setZone: true });

    if (probe.status === "gap") {
      const cmp = compareDateTimeToTemporal(dt, probe.compatible);
      if (!cmp.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: tags.includes("day-skip")
            ? "creation:fromISO:iana-only-day-skip-gap-mismatch"
            : "creation:fromISO:iana-only-gap-mismatch",
          summary:
            "DateTime.fromISO('wall[IANA]', { setZone: true }) on gap disagrees with Temporal",
          tz,
          year: wp.wall.year,
          tags: [...tags, wp.label],
          input: `DateTime.fromISO(${JSON.stringify(wallIsoIana)}, { setZone: true })`,
          luxonResult: formatLuxonDiag(dt),
          temporalResult: formatTemporalDiag(probe.compatible),
          details: cmp.diffs.join("; "),
        });
      }
    } else if (probe.status === "fold") {
      const cmpEarlier = compareDateTimeToTemporal(dt, probe.earlier);
      const cmpLater = compareDateTimeToTemporal(dt, probe.later);
      if (!cmpEarlier.ok && !cmpLater.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromISO:iana-only-fold-invalid",
          summary:
            "DateTime.fromISO('wall[IANA]', { setZone: true }) on fold matched neither valid instant",
          tz,
          year: wp.wall.year,
          tags: [...tags, wp.label],
          input: `DateTime.fromISO(${JSON.stringify(wallIsoIana)}, { setZone: true })`,
          luxonResult: formatLuxonDiag(dt),
          temporalResult: {
            earlier: formatTemporalDiag(probe.earlier),
            later: formatTemporalDiag(probe.later),
          },
          details: `vs earlier: [${cmpEarlier.diffs.join(", ")}] | vs later: [${cmpLater.diffs.join(
            ", "
          )}]`,
        });
      } else if (!cmpEarlier.ok && cmpLater.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromISO:no-offset-fold-disambiguation-later",
          summary:
            "DateTime.fromISO('wall[IANA]', { setZone: true }) on fold picked later vs Temporal earlier",
          tz,
          year: wp.wall.year,
          tags: [...tags, wp.label],
          input: `DateTime.fromISO(${JSON.stringify(wallIsoIana)}, { setZone: true })`,
          luxonResult: formatLuxonDiag(dt),
          temporalResult: formatTemporalDiag(probe.earlier),
          details: `picked later=${probe.later.toString()}`,
        });
      }
    }
  }
}

export function runCreationOracle(luxon, dataset, collector) {
  const { DateTime } = luxon;

  // 1. All zones: baseline instants + all selected transition points
  for (const entry of dataset.zoneEntries) {
    const { tz, transitions } = entry;

    for (const base of dataset.baselineInstants) {
      checkFromMillis(DateTime, collector, tz, base.epochMs, base.label, ["baseline"]);
    }

    for (const { transition: tr, points } of transitions) {
      for (const pt of points.instants) {
        checkFromMillis(DateTime, collector, tz, pt.epochMs, pt.label, tr.tags);
      }

      for (const wp of points.wallPoints) {
        checkFromObject(DateTime, collector, tz, wp.wall, wp.label, tr.tags);
        if (wp.kind === "fold") {
          checkPossibleOffsetsOnFold(DateTime, collector, tz, wp.wall, wp.label, tr.tags);
        }
      }

      checkFromISOTransition(DateTime, collector, tz, tr, points);
    }
  }

  // 2. Curated calendar edge cases (BC/negative years, 0..99, leap days, far future) on representative zones
  const targetZones = new Set(dataset.zoneEntries.map((e) => e.tz));
  const repZones = CURATED_REPRESENTATIVE_ZONES.filter((z) => targetZones.has(z));

  for (const tz of repZones) {
    for (const item of dataset.calendarEdgeWallDates) {
      const zdt = wallToZdt(item.wall, tz, "compatible");
      checkFromMillis(DateTime, collector, tz, zdt.epochMilliseconds, item.label, [
        "calendar-edge",
      ]);
      checkFromObject(DateTime, collector, tz, item.wall, item.label, ["calendar-edge"]);

      // Also test extended-year ISO parsing in UTC & with [IANA]
      const utcIso = `${formatWallIso(item.wall)}Z`;
      const zdtUtc = Temporal.Instant.from(utcIso).toZonedDateTimeISO("UTC");
      collector.recordCheck(ORACLE);
      const dtIso = DateTime.fromISO(utcIso, { zone: "utc" });
      const cmp = compareDateTimeToTemporal(dtIso, zdtUtc);
      if (!cmp.ok) {
        collector.recordDivergence({
          oracle: ORACLE,
          category: "creation:fromISO:extended-year-mismatch",
          summary:
            "DateTime.fromISO failed or mismatched on extended/negative/edge year ISO string",
          tz: "UTC",
          year: item.wall.year,
          tags: ["calendar-edge", item.label],
          input: `DateTime.fromISO(${JSON.stringify(utcIso)}, { zone: 'utc' })`,
          luxonResult: formatLuxonDiag(dtIso),
          temporalResult: formatTemporalDiag(zdtUtc),
          details: cmp.diffs.join("; "),
        });
      }
    }
  }
}
