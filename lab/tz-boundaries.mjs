/**
 * Full IANA Timezone Boundary & Transition Point Generator
 *
 * Uses Node's native `Temporal.ZonedDateTime.prototype.getTimeZoneTransition('next')`
 * across all `Intl.supportedValuesOf('timeZone')` IANA zones (418 zones in Node 26 / TZDB 2026e)
 * to extract exact rule transitions and synthesize critical boundary test points.
 */

export const ALL_IANA_ZONES = Object.freeze(Intl.supportedValuesOf("timeZone"));

export const CURATED_REPRESENTATIVE_ZONES = Object.freeze([
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Dublin", // negative DST
  "Australia/Lord_Howe", // 30-min DST
  "Pacific/Chatham", // +12:45 / +13:45
  "Asia/Kathmandu", // +05:45
  "America/St_Johns", // -03:30 / -02:30
  "America/Sao_Paulo", // midnight 00:00 -> 01:00 / 23:59 -> 23:00
  "America/Havana", // midnight 00:00 -> 01:00 and 01:00 -> 00:00
  "Asia/Amman", // midnight transitions
  "America/Scoresbysund", // 00:00 / 01:00 transitions
  "America/Santiago", // 00:00 transitions
  "Pacific/Apia", // 2011-12-30 full-day skip & 1892-07-04 full-day fold
  "Pacific/Kwajalein", // 1993-08-21 full-day skip & 1969-09-30 23h fold
  "Pacific/Kiritimati", // 1994-12-31 year-end full-day skip (+14:00)
  "Pacific/Fakaofo", // 2011-12-30 full-day skip
  "Africa/Abidjan", // 1912 sub-minute LMT (-00:16:08 -> +00:00)
  "Africa/Algiers", // 1911 sub-minute 23:xx fold (+00:09:21 -> +00:00)
  "Africa/Addis_Ababa", // 15-min & 30-min shifts + sub-minute LMT
  "America/Argentina/Salta", // 2-hour double shift
  "Asia/Tokyo", // historical DST (1948-1951), fixed modern
  "Asia/Shanghai", // historical DST + sub-minute LMT
]);

const NS_PER_MS = 1_000_000;
const NS_PER_SEC = 1_000_000_000;
const MS_PER_DAY = 86_400_000;

/**
 * Extract plain calendar fields from a Temporal.ZonedDateTime or Temporal.PlainDateTime.
 */
export function toWallObject(dt) {
  return {
    year: dt.year,
    month: dt.month,
    day: dt.day,
    hour: dt.hour,
    minute: dt.minute,
    second: dt.second,
    millisecond: dt.millisecond,
  };
}

/**
 * Classify a transition between `before` (transitionMs - 1ms) and `after` (transitionMs).
 */
export function classifyTransition(tz, before, after) {
  const beforeOffsetNs = before.offsetNanoseconds;
  const afterOffsetNs = after.offsetNanoseconds;
  const deltaNs = afterOffsetNs - beforeOffsetNs;
  const deltaMs = deltaNs / NS_PER_MS;
  const deltaSec = deltaNs / NS_PER_SEC;
  const beforeOffsetSec = beforeOffsetNs / NS_PER_SEC;
  const afterOffsetSec = afterOffsetNs / NS_PER_SEC;

  const kind = deltaNs > 0 ? "gap" : deltaNs < 0 ? "fold" : "zero";
  const absDeltaSec = Math.abs(deltaSec);

  const tags = new Set([kind]);

  if (beforeOffsetSec % 60 !== 0 || afterOffsetSec % 60 !== 0 || deltaSec % 60 !== 0) {
    tags.add("sub-minute");
  }
  if (absDeltaSec === 1800) {
    tags.add("half-hour");
  }
  if (deltaSec % 3600 !== 0 && deltaSec % 60 === 0 && absDeltaSec > 0) {
    tags.add("non-hour");
  }
  if (absDeltaSec === 7200) {
    tags.add("double-shift");
  }
  if (absDeltaSec > 3600 && absDeltaSec < 12 * 3600) {
    tags.add("multi-hour");
  }
  if (absDeltaSec >= 12 * 3600) {
    tags.add("day-skip");
  }

  // Midnight transitions:
  // - Spring-forward starting at 00:00:00 (before is 23:59:59.999 on previous day, or after is 00:xx/01:xx after 23:59:59.999)
  // - Fall-back landing on 00:00:00 (e.g. 00:59:59.999 -> 00:00:00, like America/Havana)
  // - Fall-back crossing midnight from 23:59:59.999 -> 23:00:00 (like America/Sao_Paulo)
  const beforeIsEndOfDay =
    before.hour === 23 &&
    before.minute === 59 &&
    before.second === 59 &&
    before.millisecond === 999;
  const afterIsMidnight =
    after.hour === 0 && after.minute === 0 && after.second === 0 && after.millisecond === 0;
  if (beforeIsEndOfDay || afterIsMidnight) {
    tags.add("midnight");
  }
  if (kind === "gap" && beforeIsEndOfDay) {
    tags.add("midnight-gap");
  }
  if (kind === "fold" && afterIsMidnight) {
    tags.add("midnight-fold");
  }
  if (kind === "fold" && before.hour === 23) {
    tags.add("late-night-fold");
  }

  if (before.year !== after.year || before.month !== after.month || before.day !== after.day) {
    tags.add("date-boundary");
  }
  if (before.month !== after.month) {
    tags.add("month-boundary");
  }
  if (before.year !== after.year) {
    tags.add("year-boundary");
  }
  if ((before.month === 2 && before.day === 29) || (after.month === 2 && after.day === 29)) {
    tags.add("leap-day");
  }

  if (after.year < 1900) {
    tags.add("pre-1900");
  } else if (after.year < 1970) {
    tags.add("historical");
  } else if (after.year >= 2000 && after.year <= 2026) {
    tags.add("modern");
  } else if (after.year > 2026) {
    tags.add("future");
  }

  return {
    tz,
    transitionMs: after.epochMilliseconds,
    kind,
    deltaNs,
    deltaMs,
    deltaSec,
    deltaMin: deltaSec / 60,
    beforeOffsetNs,
    afterOffsetNs,
    beforeOffsetSec,
    afterOffsetSec,
    beforeOffsetStr: before.offset,
    afterOffsetStr: after.offset,
    before: toWallObject(before),
    after: toWallObject(after),
    beforeIso: before.toString(),
    afterIso: after.toString(),
    tags: [...tags],
  };
}

/**
 * Extract all timezone transitions for `tz` in `[startYear-01-01T00:00Z, endYear-01-01T00:00Z)`.
 */
export function extractTransitions(tz, { startYear = 1880, endYear = 2038 } = {}) {
  const startMs = Date.UTC(startYear, 0, 1);
  const endMs = Date.UTC(endYear, 0, 1);
  const transitions = [];

  let cur = Temporal.Instant.fromEpochMilliseconds(startMs).toZonedDateTimeISO(tz);
  while (true) {
    const next = cur.getTimeZoneTransition("next");
    if (!next || next.epochMilliseconds >= endMs) break;
    const before = Temporal.Instant.fromEpochMilliseconds(
      next.epochMilliseconds - 1
    ).toZonedDateTimeISO(tz);
    transitions.push(classifyTransition(tz, before, next));
    cur = next;
  }
  return transitions;
}

/**
 * Add signed milliseconds to a PlainDateTime via exact UTC calendar math.
 */
function shiftPlainWall(wallObj, deltaMs) {
  const utcMs =
    Date.UTC(
      wallObj.year,
      wallObj.month - 1,
      wallObj.day,
      wallObj.hour,
      wallObj.minute,
      wallObj.second,
      wallObj.millisecond
    ) + deltaMs;
  const d = new Date(utcMs);
  if (wallObj.year >= 0 && wallObj.year < 100) {
    // Handle Date.UTC 0..99 legacy offset carefully via Temporal.PlainDateTime
    const pdt = Temporal.PlainDateTime.from(wallObj);
    const shifted =
      deltaMs >= 0 ? pdt.add({ milliseconds: deltaMs }) : pdt.subtract({ milliseconds: -deltaMs });
    return toWallObject(shifted);
  }
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    millisecond: d.getUTCMilliseconds(),
  };
}

/**
 * Generate comprehensive critical boundary test points around a single transition.
 *
 * Returns:
 *  - `instants`: array of `{ label, epochMs }`
 *  - `wallPoints`: array of `{ label, kind: 'gap'|'fold'|'day-anchor'|'adjacent-day', wall }`
 *  - `anchorDates`: array of `{ year, month, day, label }`
 */
export function buildTransitionTestPoints(tr) {
  const { transitionMs, kind, deltaMs, before, after } = tr;
  const absDeltaMs = Math.abs(deltaMs);

  const instants = [
    { label: "before_1s", epochMs: transitionMs - 1000 },
    { label: "before_1ms", epochMs: transitionMs - 1 },
    { label: "at_transition", epochMs: transitionMs },
    { label: "after_1ms", epochMs: transitionMs + 1 },
    { label: "after_1s", epochMs: transitionMs + 1000 },
  ];

  const wallPoints = [];
  let refWallForAdjacent = after;

  if (kind === "gap" && absDeltaMs > 0) {
    // Non-existent local wall interval: [before + 1ms, after - 1ms]
    const gapStart = shiftPlainWall(before, 1);
    const gapMid = shiftPlainWall(before, Math.max(1, Math.floor(absDeltaMs / 2)));
    const gapEnd = shiftPlainWall(after, -1);

    wallPoints.push({ label: "gap_start", kind: "gap", wall: gapStart });
    if (absDeltaMs >= 2) {
      wallPoints.push({ label: "gap_mid", kind: "gap", wall: gapMid });
    }
    if (absDeltaMs >= 3) {
      wallPoints.push({ label: "gap_end", kind: "gap", wall: gapEnd });
    }
    refWallForAdjacent = gapMid;
  } else if (kind === "fold" && absDeltaMs > 0) {
    // Repeated local wall interval: [after, before]
    // First occurrence instants: [transitionMs - absDeltaMs, transitionMs - 1]
    // Second occurrence instants: [transitionMs, transitionMs + absDeltaMs - 1]
    const half = Math.floor(absDeltaMs / 2);
    instants.push(
      { label: "fold_first_start", epochMs: transitionMs - absDeltaMs },
      { label: "fold_first_mid", epochMs: transitionMs - absDeltaMs + half },
      { label: "fold_second_mid", epochMs: transitionMs + half },
      { label: "fold_second_end", epochMs: transitionMs + absDeltaMs - 1 }
    );

    const foldStart = { ...after };
    const foldMid = shiftPlainWall(after, half);
    const foldEnd = { ...before };

    wallPoints.push({ label: "fold_start", kind: "fold", wall: foldStart });
    if (absDeltaMs >= 2) {
      wallPoints.push({ label: "fold_mid", kind: "fold", wall: foldMid });
    }
    if (absDeltaMs >= 3) {
      wallPoints.push({ label: "fold_end", kind: "fold", wall: foldEnd });
    }
    refWallForAdjacent = foldMid;
  }

  // Adjacent day same local time (prev day & next day)
  wallPoints.push(
    {
      label: "prev_day_same_wall",
      kind: "adjacent-day",
      wall: shiftPlainWall(refWallForAdjacent, -MS_PER_DAY),
    },
    {
      label: "next_day_same_wall",
      kind: "adjacent-day",
      wall: shiftPlainWall(refWallForAdjacent, MS_PER_DAY),
    }
  );

  // Transition day(s) anchors: 00:00:00, 12:00:00, 23:59:59.999
  const seenDates = new Set();
  const anchorDates = [];
  const addDate = (d, label) => {
    const key = `${d.year}-${d.month}-${d.day}`;
    if (!seenDates.has(key)) {
      seenDates.add(key);
      anchorDates.push({ year: d.year, month: d.month, day: d.day, label });
    }
  };
  addDate(before, "before_day");
  addDate(after, "after_day");
  // If a full day was skipped (e.g. Pacific/Apia 2011-12-30), include the skipped date too
  if (kind === "gap" && absDeltaMs >= 12 * 3600 * 1000) {
    const skippedMid = shiftPlainWall(before, Math.floor(absDeltaMs / 2));
    addDate(skippedMid, "skipped_day");
  }

  for (const d of anchorDates) {
    wallPoints.push(
      {
        label: `${d.label}_00_00_00`,
        kind: "day-anchor",
        wall: {
          year: d.year,
          month: d.month,
          day: d.day,
          hour: 0,
          minute: 0,
          second: 0,
          millisecond: 0,
        },
      },
      {
        label: `${d.label}_12_00_00`,
        kind: "day-anchor",
        wall: {
          year: d.year,
          month: d.month,
          day: d.day,
          hour: 12,
          minute: 0,
          second: 0,
          millisecond: 0,
        },
      },
      {
        label: `${d.label}_23_59_59_999`,
        kind: "day-anchor",
        wall: {
          year: d.year,
          month: d.month,
          day: d.day,
          hour: 23,
          minute: 59,
          second: 59,
          millisecond: 999,
        },
      }
    );
  }

  // Deduplicate instants by epochMs while preserving first label
  const seenInst = new Set();
  const uniqueInstants = [];
  for (const item of instants) {
    if (!seenInst.has(item.epochMs)) {
      seenInst.add(item.epochMs);
      uniqueInstants.push(item);
    }
  }

  return {
    instants: uniqueInstants,
    wallPoints,
    anchorDates,
  };
}

/**
 * Select a representative or full subset of transitions for a single zone.
 *
 * - `mode === 'full'`: keeps ALL unique rule shapes (every distinct (kind, deltaSec, before.hour, before.minute, after.hour, after.minute, special tags))
 *   plus earliest & latest of each shape, AND all transitions in 2018..2027, AND all exotic transitions (`day-skip`, `sub-minute`, `double-shift`, `non-hour`, `leap-day`, `year-boundary`).
 * - `mode === 'exhaustive'`: keeps literally EVERY single transition in [startYear, endYear).
 * - `mode === 'quick'`: keeps up to 1-2 representative transitions per exotic tag + most recent modern gap/fold + earliest gap/fold + 1 future transition.
 */
export function selectTransitionsForZone(transitions, mode = "full") {
  if (mode === "exhaustive" || transitions.length === 0) {
    return transitions;
  }

  const selectedIndices = new Set();
  const pick = (idx) => {
    if (idx >= 0 && idx < transitions.length) selectedIndices.add(idx);
  };

  // Always pick every day-skip, double-shift, leap-day, year-boundary transition
  const alwaysTags = new Set(["day-skip", "double-shift", "leap-day", "year-boundary"]);

  if (mode === "full") {
    const shapeFirst = new Map();
    const shapeLast = new Map();

    transitions.forEach((tr, idx) => {
      if (tr.tags.some((t) => alwaysTags.has(t))) {
        pick(idx);
      }
      if (
        tr.tags.includes("sub-minute") ||
        tr.tags.includes("non-hour") ||
        tr.tags.includes("half-hour")
      ) {
        pick(idx);
      }
      if (tr.after.year >= 2020 && tr.after.year <= 2027) {
        pick(idx);
      }
      const shapeKey = [
        tr.kind,
        tr.deltaSec,
        tr.beforeOffsetSec,
        tr.afterOffsetSec,
        tr.before.hour,
        tr.before.minute,
        tr.after.hour,
        tr.after.minute,
        tr.tags.includes("midnight") ? "M" : "",
        tr.tags.includes("midnight-gap") ? "MG" : "",
        tr.tags.includes("midnight-fold") ? "MF" : "",
        tr.tags.includes("late-night-fold") ? "LF" : "",
        tr.tags.includes("date-boundary") ? "DB" : "",
        tr.tags.includes("month-boundary") ? "MB" : "",
      ].join("|");
      if (!shapeFirst.has(shapeKey)) shapeFirst.set(shapeKey, idx);
      shapeLast.set(shapeKey, idx);
    });

    for (const idx of shapeFirst.values()) pick(idx);
    for (const idx of shapeLast.values()) pick(idx);
  } else {
    // 'quick' mode: fast CI gate covering every zone & every transition shape class
    const specialTags = [
      "day-skip",
      "sub-minute",
      "half-hour",
      "non-hour",
      "double-shift",
      "multi-hour",
      "midnight-gap",
      "midnight-fold",
      "late-night-fold",
      "year-boundary",
      "month-boundary",
      "leap-day",
    ];
    for (const tag of specialTags) {
      let first = -1;
      let last = -1;
      for (let i = 0; i < transitions.length; i++) {
        if (transitions[i].tags.includes(tag)) {
          if (first === -1) first = i;
          last = i;
        }
      }
      if (first !== -1) pick(first);
      if (last !== -1) pick(last);
    }

    // Earliest and latest gap & fold, plus latest modern gap & fold
    for (const kind of ["gap", "fold"]) {
      let first = -1;
      let lastModern = -1;
      let firstFuture = -1;
      for (let i = 0; i < transitions.length; i++) {
        if (transitions[i].kind !== kind) continue;
        if (first === -1) first = i;
        if (transitions[i].after.year <= 2026) lastModern = i;
        if (transitions[i].after.year > 2026 && firstFuture === -1) firstFuture = i;
      }
      if (first !== -1) pick(first);
      if (lastModern !== -1) pick(lastModern);
      if (firstFuture !== -1) pick(firstFuture);
    }
  }

  return [...selectedIndices].sort((a, b) => a - b).map((idx) => transitions[idx]);
}

/**
 * Baseline epoch timestamps tested across every IANA zone (including transition-free zones)
 * and curated calendar edge cases (leap days, negative years, small years 0..99, far future).
 */
export function getBaselineInstants() {
  return [
    { label: "pre_1900_lmt", epochMs: Date.UTC(1885, 5, 15, 12, 0, 0) },
    { label: "year_1900_non_leap", epochMs: Date.UTC(1900, 1, 28, 12, 0, 0) },
    { label: "pre_epoch_1ms", epochMs: -1 },
    { label: "unix_epoch", epochMs: 0 },
    { label: "leap_2000_02_29", epochMs: Date.UTC(2000, 1, 29, 12, 0, 0) },
    { label: "leap_2024_02_29", epochMs: Date.UTC(2024, 1, 29, 12, 0, 0) },
    { label: "modern_winter", epochMs: Date.UTC(2025, 0, 15, 12, 0, 0) },
    { label: "modern_summer", epochMs: Date.UTC(2025, 6, 15, 12, 0, 0) },
    { label: "y2038_signed32", epochMs: Date.UTC(2038, 0, 19, 3, 14, 7) },
  ];
}

/**
 * Curated extreme & calendar-boundary wall-clock dates tested on representative zones.
 */
export function getCalendarEdgeWallDates() {
  return [
    // Negative & small years (testing BC era parsing & JS Date 0..99 trap)
    {
      label: "neg_year_10000",
      wall: { year: -10000, month: 6, day: 15, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "neg_year_100",
      wall: { year: -100, month: 3, day: 15, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "neg_year_1",
      wall: { year: -1, month: 12, day: 31, hour: 23, minute: 59, second: 59, millisecond: 999 },
    },
    {
      label: "year_0_jan1",
      wall: { year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_0_leap_feb29",
      wall: { year: 0, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_1_jan1",
      wall: { year: 1, month: 1, day: 1, hour: 0, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_50_mid",
      wall: { year: 50, month: 7, day: 15, hour: 12, minute: 30, second: 0, millisecond: 0 },
    },
    {
      label: "year_99_dec31",
      wall: { year: 99, month: 12, day: 31, hour: 23, minute: 59, second: 59, millisecond: 999 },
    },
    {
      label: "year_100_non_leap",
      wall: { year: 100, month: 2, day: 28, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    // Historical & leap years
    {
      label: "year_1899_dec31",
      wall: { year: 1899, month: 12, day: 31, hour: 23, minute: 59, second: 59, millisecond: 999 },
    },
    {
      label: "year_1900_feb28",
      wall: { year: 1900, month: 2, day: 28, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_1969_dec31",
      wall: { year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59, millisecond: 999 },
    },
    {
      label: "year_2000_feb29",
      wall: { year: 2000, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_2024_jan31",
      wall: { year: 2024, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_2024_feb29",
      wall: { year: 2024, month: 2, day: 29, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_2023_jan31",
      wall: { year: 2023, month: 1, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_2024_mar31",
      wall: { year: 2024, month: 3, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    // ISO week year edge dates (53-week years 2015, 2020, 2026)
    {
      label: "iso_week_2015_dec31",
      wall: { year: 2015, month: 12, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "iso_week_2016_jan01",
      wall: { year: 2016, month: 1, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "iso_week_2020_dec31",
      wall: { year: 2020, month: 12, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "iso_week_2021_jan01",
      wall: { year: 2021, month: 1, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    // Far future
    {
      label: "year_2100_non_leap",
      wall: { year: 2100, month: 2, day: 28, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_9999_dec31",
      wall: { year: 9999, month: 12, day: 31, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_10000_jan01",
      wall: { year: 10000, month: 1, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
    {
      label: "year_100000_jun15",
      wall: { year: 100000, month: 6, day: 15, hour: 12, minute: 0, second: 0, millisecond: 0 },
    },
  ];
}

/**
 * Build the complete dataset across all (or filtered) IANA zones.
 */
export function buildBoundaryDataset({
  zones = ALL_IANA_ZONES,
  mode = "full",
  startYear = 1880,
  endYear = 2038,
} = {}) {
  const zoneEntries = [];
  let totalTransitionsExtracted = 0;
  let totalTransitionsSelected = 0;
  const tagCounts = {};

  for (const tz of zones) {
    const allTransitions = extractTransitions(tz, { startYear, endYear });
    totalTransitionsExtracted += allTransitions.length;
    const selected = selectTransitionsForZone(allTransitions, mode);
    totalTransitionsSelected += selected.length;

    const transitionsWithPoints = selected.map((tr) => {
      for (const tag of tr.tags) {
        tagCounts[tag] = (tagCounts[tag] || 0) + 1;
      }
      return {
        transition: tr,
        points: buildTransitionTestPoints(tr),
      };
    });

    zoneEntries.push({
      tz,
      totalTransitionsInZone: allTransitions.length,
      transitions: transitionsWithPoints,
    });
  }

  return {
    meta: {
      mode,
      startYear,
      endYear,
      zoneCount: zones.length,
      totalTransitionsExtracted,
      totalTransitionsSelected,
      tagCounts,
    },
    zoneEntries,
    baselineInstants: getBaselineInstants(),
    calendarEdgeWallDates: getCalendarEdgeWallDates(),
  };
}
