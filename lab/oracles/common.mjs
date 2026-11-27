/**
 * Shared utilities for Temporal <-> Luxon differential oracles:
 *  - Exact calendar & offset comparison
 *  - Temporal helpers (instant conversion, safe ZonedDateTime construction, wall formatting)
 *  - Root-cause deduplicating DivergenceCollector with minimal repro selection
 */

import { lookupDivergencePolicy } from "../known-divergences.mjs";

export const CALENDAR_FIELDS = ["year", "month", "day", "hour", "minute", "second", "millisecond"];

const NS_PER_MS = 1_000_000;
const NS_PER_MIN = 60_000_000_000;

/**
 * Format an integer year as ISO extended year string (`YYYY`, `-YYYYYY`, `+YYYYYY`).
 */
export function formatIsoYear(year) {
  if (year < 0) return "-" + String(-year).padStart(6, "0");
  if (year > 9999) return "+" + String(year).padStart(6, "0");
  return String(year).padStart(4, "0");
}

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function pad3(n) {
  return String(n).padStart(3, "0");
}

/**
 * Format a wall-clock object as `YYYY-MM-DDTHH:mm:ss.SSS`.
 */
export function formatWallIso(w) {
  return `${formatIsoYear(w.year)}-${pad2(w.month)}-${pad2(w.day)}T${pad2(w.hour)}:${pad2(
    w.minute
  )}:${pad2(w.second)}.${pad3(w.millisecond)}`;
}

/**
 * Format a Temporal ZonedDateTime with exact offset (including :ss if sub-minute) + [zone].
 */
export function formatTemporalExact(zdt) {
  const wall = formatWallIso(zdt);
  return `${wall}${zdt.offset}[${zdt.timeZoneId}]`;
}

/**
 * Format a Luxon DateTime compactly for diagnostics.
 */
export function formatLuxonDiag(dt) {
  if (!dt) return "null";
  if (!dt.isValid) {
    return `Invalid(${dt.invalidReason}: ${dt.invalidExplanation})`;
  }
  return {
    epochMs: dt.toMillis(),
    iso: dt.toISO({ extendedZone: true }),
    wall: formatWallIso(dt),
    offsetMin: dt.offset,
    offsetSec: Math.round(dt.offset * 60 * 1000) / 1000,
    zone: dt.zoneName,
    wasHole: dt.wasHole,
  };
}

/**
 * Format a Temporal.ZonedDateTime compactly for diagnostics.
 */
export function formatTemporalDiag(zdt) {
  if (!zdt) return "null";
  return {
    epochMs: zdt.epochMilliseconds,
    iso: formatTemporalExact(zdt),
    wall: formatWallIso(zdt),
    offsetMin: zdt.offsetNanoseconds / NS_PER_MIN,
    offsetSec: zdt.offsetNanoseconds / 1e9,
    offsetStr: zdt.offset,
    zone: zdt.timeZoneId,
  };
}

/**
 * Convert epoch ms to Temporal.ZonedDateTime in `tz`.
 */
export function instantToZdt(epochMs, tz) {
  return Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(tz);
}

/**
 * Build a Temporal.ZonedDateTime from a wall object and IANA timezone.
 */
export function wallToZdt(wall, tz, disambiguation = "compatible") {
  return Temporal.ZonedDateTime.from(
    {
      timeZone: tz,
      year: wall.year,
      month: wall.month,
      day: wall.day,
      hour: wall.hour ?? 0,
      minute: wall.minute ?? 0,
      second: wall.second ?? 0,
      millisecond: wall.millisecond ?? 0,
    },
    { disambiguation }
  );
}

/**
 * Compare a Luxon DateTime against a Temporal.ZonedDateTime on:
 *  - validity
 *  - epochMilliseconds
 *  - all 7 calendar fields
 *  - exact offset (in milliseconds, tolerating JS float division of seconds/60)
 */
export function compareDateTimeToTemporal(dt, zdt) {
  const diffs = [];
  if (!dt.isValid) {
    return {
      ok: false,
      diffs: [`luxon invalid: ${dt.invalidReason} (${dt.invalidExplanation})`],
    };
  }

  const dtMs = dt.toMillis();
  const zdtMs = zdt.epochMilliseconds;
  if (dtMs !== zdtMs) {
    diffs.push(`epochMs: luxon=${dtMs} vs temporal=${zdtMs} (delta=${dtMs - zdtMs}ms)`);
  }

  for (const field of CALENDAR_FIELDS) {
    if (dt[field] !== zdt[field]) {
      diffs.push(`${field}: luxon=${dt[field]} vs temporal=${zdt[field]}`);
    }
  }

  const dtOffsetMs = Math.round(dt.offset * 60_000);
  const zdtOffsetMs = zdt.offsetNanoseconds / NS_PER_MS;
  if (dtOffsetMs !== zdtOffsetMs) {
    diffs.push(
      `offset: luxon=${dt.offset}min (${dtOffsetMs / 1000}s) vs temporal=${zdt.offset} (${
        zdtOffsetMs / 1000
      }s)`
    );
  }

  return { ok: diffs.length === 0, diffs };
}

/**
 * Check if `wall` is in a gap or fold in `tz` according to Temporal.
 * Returns { status: 'normal' | 'gap' | 'fold', earlier, later, compatible }.
 */
export function probeWallInTemporal(wall, tz) {
  const earlier = wallToZdt(wall, tz, "earlier");
  const later = wallToZdt(wall, tz, "later");
  const compatible = wallToZdt(wall, tz, "compatible");

  const wallMatchesEarlier = CALENDAR_FIELDS.every((f) => earlier[f] === (wall[f] ?? 0));
  const wallMatchesLater = CALENDAR_FIELDS.every((f) => later[f] === (wall[f] ?? 0));

  if (earlier.epochMilliseconds === later.epochMilliseconds) {
    if (wallMatchesEarlier) {
      return { status: "normal", earlier, later, compatible };
    }
    // Single instant but shifted wall-clock -> gap where earlier/later agree (rare)
    return { status: "gap", earlier, later, compatible };
  }

  if (wallMatchesEarlier && wallMatchesLater) {
    return { status: "fold", earlier, later, compatible };
  }

  return { status: "gap", earlier, later, compatible };
}

/**
 * Score a repro candidate so the collector keeps the cleanest, simplest, most readable minimal repro.
 * Lower score = simpler / cleaner minimal repro.
 */
function reproSimplicityScore(sample) {
  let score = 0;
  const tz = sample.tz || "";
  // Prefer well-known canonical zones if available
  const preferred = [
    "America/New_York",
    "America/Havana",
    "America/Sao_Paulo",
    "Australia/Lord_Howe",
    "Europe/London",
    "Europe/Berlin",
    "Pacific/Apia",
    "Pacific/Kwajalein",
    "Pacific/Kiritimati",
    "Africa/Abidjan",
    "Africa/Algiers",
    "Asia/Amman",
    "UTC",
  ];
  const idx = preferred.indexOf(tz);
  score += idx >= 0 ? idx * 5 : 200;

  // Prefer modern dates (2000..2026) over ancient ones unless the bug is historical
  const y = sample.year ?? 2024;
  if (y >= 2020 && y <= 2026) score += 0;
  else if (y >= 2000 && y < 2020) score += 10;
  else if (y >= 1970) score += 20;
  else if (y >= 1900) score += 30;
  else score += 50;

  // Prefer clean zero seconds/ms
  if (sample.input && typeof sample.input === "string") {
    score += sample.input.length * 0.1;
  }
  return score;
}

/**
 * Collects and deduplicates divergences by root-cause `category`, tracking:
 *  - total checks run
 *  - total divergences per category
 *  - distinct affected time zones
 *  - minimal representative reproduction case (plus up to `maxExamples` extra diverse examples)
 */
export class DivergenceCollector {
  constructor({ maxExamples = 3 } = {}) {
    this.maxExamples = maxExamples;
    this.checksByOracle = {};
    this.groups = new Map();
  }

  recordCheck(oracle, count = 1) {
    this.checksByOracle[oracle] = (this.checksByOracle[oracle] || 0) + count;
  }

  recordDivergence({
    oracle,
    category,
    summary,
    preliminaryVerdict = "真 Luxon bug",
    tz,
    year,
    tags = [],
    input,
    luxonResult,
    temporalResult,
    details,
  }) {
    const policy = lookupDivergencePolicy(category);
    let group = this.groups.get(category);
    if (!group) {
      group = {
        oracle,
        category,
        summary,
        status: policy ? policy.status : "unexpected",
        bugId: policy?.bugId || null,
        plannedCommit: policy?.plannedCommit || null,
        decisionRef: policy?.decisionRef || null,
        preliminaryVerdict: policy ? policy.preliminaryVerdict : preliminaryVerdict,
        knownReason: policy ? policy.reason : null,
        count: 0,
        zones: new Set(),
        tags: new Set(),
        minimalRepro: null,
        minimalScore: Infinity,
        examples: [],
      };
      this.groups.set(category, group);
    }

    group.count++;
    if (tz) group.zones.add(tz);
    for (const t of tags) group.tags.add(t);

    const sample = {
      tz,
      year,
      tags,
      input,
      luxonResult,
      temporalResult,
      details,
    };

    const score = reproSimplicityScore(sample);
    if (score < group.minimalScore) {
      group.minimalScore = score;
      group.minimalRepro = sample;
    }

    if (group.examples.length < this.maxExamples && !group.examples.some((ex) => ex.tz === tz)) {
      group.examples.push(sample);
    }
  }

  getSummary() {
    const statusOrder = {
      unexpected: 0,
      "tracked-open-bug": 1,
      "documented-intentional": 2,
    };

    const groups = [...this.groups.values()]
      .map((g) => ({
        oracle: g.oracle,
        category: g.category,
        summary: g.summary,
        status: g.status,
        bugId: g.bugId,
        plannedCommit: g.plannedCommit,
        decisionRef: g.decisionRef,
        preliminaryVerdict: g.preliminaryVerdict,
        knownReason: g.knownReason,
        count: g.count,
        affectedZoneCount: g.zones.size,
        sampleZones: [...g.zones].slice(0, 10),
        tags: [...g.tags],
        minimalRepro: g.minimalRepro,
        examples: g.examples,
      }))
      .sort((a, b) => {
        if (a.status !== b.status) {
          return (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
        }
        if (a.bugId !== b.bugId) {
          return (a.bugId || "").localeCompare(b.bugId || "");
        }
        if (a.oracle !== b.oracle) return a.oracle.localeCompare(b.oracle);
        return b.count - a.count;
      });

    const totalChecks = Object.values(this.checksByOracle).reduce((s, n) => s + n, 0);
    const unexpectedGroups = groups.filter((g) => g.status === "unexpected");
    const trackedBugGroups = groups.filter((g) => g.status === "tracked-open-bug");
    const knownGroups = groups.filter((g) => g.status === "documented-intentional");

    // Aggregate tracked open bugs by bugId (BUG-1..BUG-6) using full per-group zone sets
    const trackedByBugId = {};
    for (const raw of this.groups.values()) {
      if (raw.status !== "tracked-open-bug") continue;
      const id = raw.bugId || "UNKNOWN";
      if (!trackedByBugId[id]) {
        trackedByBugId[id] = {
          bugId: id,
          plannedCommit: raw.plannedCommit,
          categories: [],
          totalSamples: 0,
          zones: new Set(),
        };
      }
      trackedByBugId[id].categories.push(raw.category);
      trackedByBugId[id].totalSamples += raw.count;
      for (const z of raw.zones) trackedByBugId[id].zones.add(z);
    }
    const trackedBugSummary = Object.values(trackedByBugId)
      .map((b) => ({
        bugId: b.bugId,
        plannedCommit: b.plannedCommit,
        categoryCount: b.categories.length,
        affectedZoneCount: b.zones.size,
        totalSamples: b.totalSamples,
        categories: b.categories.sort(),
      }))
      .sort((a, b) => a.bugId.localeCompare(b.bugId));

    return {
      totalChecks,
      checksByOracle: { ...this.checksByOracle },
      totalDivergenceGroups: groups.length,
      unexpectedGroupCount: unexpectedGroups.length,
      trackedBugGroupCount: trackedBugGroups.length,
      trackedBugIdCount: trackedBugSummary.length,
      knownGroupCount: knownGroups.length,
      unexpectedTotalCount: unexpectedGroups.reduce((s, g) => s + g.count, 0),
      trackedBugTotalCount: trackedBugGroups.reduce((s, g) => s + g.count, 0),
      knownTotalCount: knownGroups.reduce((s, g) => s + g.count, 0),
      unexpectedGroups,
      trackedBugGroups,
      trackedBugSummary,
      knownGroups,
      allGroups: groups,
    };
  }
}
