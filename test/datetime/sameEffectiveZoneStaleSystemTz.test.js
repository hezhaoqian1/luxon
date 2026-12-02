/* global test expect describe jest */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, FixedOffsetZone, IANAZone, Interval, Settings, Zone } from "../../src/luxon";

const LUXON_ENTRY_URL = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;

function runTzSubprocess(body) {
  const script = `
import assert from "assert";
const { DateTime, IANAZone, Interval, Settings, SystemZone, Zone } = await import(${JSON.stringify(
    LUXON_ENTRY_URL
  )});
${body}
`;

  execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    stdio: "pipe",
    encoding: "utf8",
    env: { ...process.env, TZ: "UTC" },
  });
}

describe("sameEffectiveZone with mixed stale/live SystemZone across process.env.TZ switches", () => {
  test("handles mixed stale/live SystemZone in toRelativeCalendar, hasSame, and Interval#hasSame matching IANAZone", () => {
    runTzSubprocess(`
// 1. Core reproducer: America/New_York -> Australia/Sydney
process.env.TZ = "America/New_York";
const s1 = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 22, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const e1 = s1.plus({ minutes: 10 });
const h1 = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: "local", locale: "en-US" }
);

const s1Iana = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 22, minute: 0 },
  { zone: "America/New_York", locale: "en-US" }
);
const e1Iana = s1Iana.plus({ minutes: 10 });
const h1Iana = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: "America/New_York", locale: "en-US" }
);

process.env.TZ = "Australia/Sydney";
const s2 = s1.toLocal(); // same instant (delta = 0ms): 2024-07-16T12:00+10:00
const e2 = e1.toLocal(); // 2024-07-16T12:10+10:00
const h2 = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const s3 = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 23, minute: 0 },
  { zone: "local", locale: "en-US" }
);

const s2Iana = s1Iana.setZone("Australia/Sydney");
const e2Iana = e1Iana.setZone("Australia/Sydney");
const h2Iana = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: "Australia/Sydney", locale: "en-US" }
);

assert.strictEqual(s1.toMillis(), s2.toMillis());
assert.strictEqual(s1.offset, -240);
assert.strictEqual(s2.offset, 600);

// 1a. toRelativeCalendar on mixed stale/live SystemZone (0ms delta -> "today" in both directions)
assert.strictEqual(s2.toRelativeCalendar({ base: s1 }), "today");
assert.strictEqual(s1.toRelativeCalendar({ base: s2 }), "today");
assert.strictEqual(s2.toRelativeCalendar({ base: s1 }), s2Iana.toRelativeCalendar({ base: s1Iana }));
assert.strictEqual(s1.toRelativeCalendar({ base: s2 }), s1Iana.toRelativeCalendar({ base: s2Iana }));
for (const unit of ["days", "weeks", "months", "years"]) {
  assert.strictEqual(
    s2.toRelativeCalendar({ base: s1, unit }),
    s2Iana.toRelativeCalendar({ base: s1Iana, unit }),
    "s2 vs s1 unit=" + unit
  );
  assert.strictEqual(
    s1.toRelativeCalendar({ base: s2, unit }),
    s1Iana.toRelativeCalendar({ base: s2Iana, unit }),
    "s1 vs s2 unit=" + unit
  );
}

// Default omitted base (Settings.now() === s1.ts) evaluates consistently in live SystemZone
const savedNow = Settings.now;
try {
  Settings.now = () => s1.ts;
  assert.strictEqual(s1.toRelativeCalendar(), "today");
  assert.strictEqual(s2.toRelativeCalendar(), "today");
} finally {
  Settings.now = savedNow;
}

// Non-zero delta antisymmetry between stale s1 (Sydney Jul 16 12:00) and live s3 (Sydney Jul 15 23:00)
assert.strictEqual(s1.toRelativeCalendar({ base: s3 }), "tomorrow");
assert.strictEqual(s3.toRelativeCalendar({ base: s1 }), "yesterday");

// Cross-zone IANA/UTC base with stale SystemZone receiver refreshes both cleanly
const u = DateTime.fromMillis(s1.ts, { zone: "UTC", locale: "en-US" });
assert.strictEqual(s1.toRelativeCalendar({ base: u }), "today");
assert.strictEqual(s1.toRelativeCalendar({ base: s2Iana }), "today");
assert.strictEqual(s1.toRelativeCalendar({ base: s1Iana }), "today");

// 1b. DateTime#hasSame on mixed stale/live SystemZone matches IANAZone (ignores TZ per #584)
for (const unit of ["year", "quarter", "month", "week", "day", "hour", "minute", "second", "millisecond"]) {
  assert.strictEqual(h1.hasSame(h2, unit), h1Iana.hasSame(h2Iana, unit), "h1.hasSame(h2, " + unit + ")");
  assert.strictEqual(h2.hasSame(h1, unit), h2Iana.hasSame(h1Iana, unit), "h2.hasSame(h1, " + unit + ")");
  assert.strictEqual(h1.hasSame(h2, unit), true, "h1 vs h2 same local wall clock " + unit);
  assert.strictEqual(h2.hasSame(h1, unit), true, "h2 vs h1 same local wall clock " + unit);
}
assert.strictEqual(s1.hasSame(s2, "day"), s1Iana.hasSame(s2Iana, "day"));
assert.strictEqual(s2.hasSame(s1, "day"), s2Iana.hasSame(s1Iana, "day"));
assert.strictEqual(s1.hasSame(s2, "day"), false);
assert.strictEqual(s2.hasSame(s1, "day"), false);

// 1c. Interval#hasSame on empty and non-empty mixed stale/live SystemZone intervals evaluates
// uniformly in the live SystemZone (matching Interval#count, toRelativeCalendar, and DateTime#equals)
assert.strictEqual(s1.equals(s2), true);
assert.strictEqual(e1.equals(e2), true);
assert.strictEqual(
  Interval.fromDateTimes(s1, s2).equals(Interval.fromDateTimes(s2, s2)),
  true
);
for (const unit of ["year", "quarter", "month", "week", "day", "hour", "minute", "second", "millisecond"]) {
  assert.strictEqual(Interval.fromDateTimes(s1, s2).hasSame(unit), true, "empty [s1,s2) " + unit);
  assert.strictEqual(Interval.fromDateTimes(s2, s1).hasSame(unit), true, "empty [s2,s1) " + unit);
  assert.strictEqual(
    Interval.fromDateTimes(s1, s2).hasSame(unit),
    Interval.fromDateTimes(s2Iana, s2Iana).hasSame(unit),
    "empty [s1,s2) matches live IANA " + unit
  );
}
assert.strictEqual(Interval.fromDateTimes(s1, e2).count("days"), 1);
assert.strictEqual(Interval.fromDateTimes(s2, e1).count("days"), 1);
assert.strictEqual(Interval.fromDateTimes(s1, e2).hasSame("day"), true);
assert.strictEqual(Interval.fromDateTimes(s2, e1).hasSame("day"), true);
assert.strictEqual(
  Interval.fromDateTimes(s1, e2).hasSame("day"),
  Interval.fromDateTimes(s2Iana, e2Iana).hasSame("day")
);
assert.strictEqual(
  Interval.fromDateTimes(s2, e1).hasSame("day"),
  Interval.fromDateTimes(s2Iana, e2Iana).hasSame("day")
);
assert.strictEqual(e2.toRelativeCalendar({ base: s1 }), "today");
assert.strictEqual(e1.toRelativeCalendar({ base: s2 }), "today");

// Genuinely cross-zone intervals (!isSameSystemZone: stale SystemZone paired with IANAZone)
// continue to preserve the stale SystemZone snapshot offset
assert.strictEqual(Interval.fromDateTimes(s1, e2Iana).hasSame("day"), false);
assert.strictEqual(Interval.fromDateTimes(s2Iana, e1).hasSame("day"), false);
assert.strictEqual(Interval.fromDateTimes(s1, e1Iana).hasSame("day"), true);
assert.strictEqual(Interval.fromDateTimes(s1Iana, e1).hasSame("day"), true);

// 2. Two stale snapshots from DIFFERENT previous timezones after a third TZ switch (NY + Sydney -> London)
process.env.TZ = "Europe/London";
assert.strictEqual(s2.toRelativeCalendar({ base: s1 }), "today");
assert.strictEqual(s1.toRelativeCalendar({ base: s2 }), "today");
assert.strictEqual(h1.hasSame(h2, "hour"), true);
assert.strictEqual(h2.hasSame(h1, "hour"), true);

// 3-TZ monotonicity: [s1, s2) subset [s1, e2) both evaluate in live Europe/London
const sLonIana = DateTime.fromMillis(s1.ts, { zone: "Europe/London", locale: "en-US" });
const eLonIana = DateTime.fromMillis(e2.ts, { zone: "Europe/London", locale: "en-US" });
assert.strictEqual(Interval.fromDateTimes(s1, s2).hasSame("day"), true);
assert.strictEqual(Interval.fromDateTimes(s2, s1).hasSame("day"), true);
assert.strictEqual(Interval.fromDateTimes(s1, e2).count("days"), 1);
assert.strictEqual(Interval.fromDateTimes(s1, e2).hasSame("day"), true);
assert.strictEqual(Interval.fromDateTimes(s2, e1).count("days"), 1);
assert.strictEqual(Interval.fromDateTimes(s2, e1).hasSame("day"), true);
assert.strictEqual(
  Interval.fromDateTimes(s1, e2).hasSame("day"),
  Interval.fromDateTimes(sLonIana, eLonIana).hasSame("day")
);
assert.strictEqual(Interval.fromDateTimes(s1, s2).hasSame("hour"), true);
assert.strictEqual(Interval.fromDateTimes(s1, e2).count("hours"), 1);
assert.strictEqual(Interval.fromDateTimes(s1, e2).hasSame("hour"), true);

// 3. Real live SystemZone DST fall-back folds STILL distinguish distinct fold slots in hasSame()
for (const [tz, ts1, ts2] of [
  ["Australia/Sydney", Date.UTC(2024, 3, 6, 15, 30, 0), Date.UTC(2024, 3, 6, 16, 30, 0)],
  ["America/New_York", Date.UTC(2024, 10, 3, 5, 30, 0), Date.UTC(2024, 10, 3, 6, 30, 0)],
  ["Australia/Lord_Howe", Date.UTC(2024, 3, 6, 14, 45, 0), Date.UTC(2024, 3, 6, 15, 15, 0)],
]) {
  process.env.TZ = tz;
  const f1 = DateTime.fromMillis(ts1, { zone: "local", locale: "en-US" });
  const f2 = DateTime.fromMillis(ts2, { zone: "local", locale: "en-US" });
  assert.strictEqual(f1.hasSame(f2, "day"), true, tz + " fold same day");
  assert.strictEqual(f1.hasSame(f2, "hour"), false, tz + " fold distinct hour");
  assert.strictEqual(f2.hasSame(f1, "hour"), false, tz + " fold distinct hour rev");
  assert.strictEqual(f1.hasSame(f2, "minute"), false, tz + " fold distinct minute");
}

// 4. Co-stale NY snapshots in toRelativeCalendar refresh atomically to live Pacific/Honolulu
process.env.TZ = "America/New_York";
const sunNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 7, hour: 20, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const monNy = DateTime.fromObject(
  { year: 2024, month: 7, day: 8, hour: 1, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const weekOpts = { unit: "weeks", useLocaleWeeks: true, locale: "fr" };
process.env.TZ = "Pacific/Honolulu";
const sunHnlIana = DateTime.fromMillis(sunNy.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
const monHnlIana = DateTime.fromMillis(monNy.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
assert.strictEqual(monNy.toRelativeCalendar({ ...weekOpts, base: sunNy }), "cette semaine");
assert.strictEqual(sunNy.toRelativeCalendar({ ...weekOpts, base: monNy }), "cette semaine");
assert.strictEqual(
  monNy.toRelativeCalendar({ ...weekOpts, base: sunNy }),
  monHnlIana.toRelativeCalendar({ ...weekOpts, base: sunHnlIana })
);
assert.strictEqual(
  Interval.fromDateTimes(sunNy, monNy).count("weeks", { useLocaleWeeks: true }),
  1
);
assert.strictEqual(
  Interval.fromDateTimes(sunNy, monNy).hasSame("week", { useLocaleWeeks: true }),
  true
);
`);
  });

  test("routes co-stale cross-DST intervals and monotonicity consistently in live SystemZone", () => {
    runTzSubprocess(`
// R1-R4: Co-stale intervals spanning source-TZ DST transitions must satisfy
// hasSame(unit) === (count(unit) === 1) and match live IANAZone
const crossDstCases = [
  // R1: America/New_York fall-back fold [05:00Z, 06:00Z) -> Pacific/Honolulu
  [
    "America/New_York",
    "Pacific/Honolulu",
    Date.UTC(2024, 10, 3, 5, 0, 0),
    Date.UTC(2024, 10, 3, 6, 0, 0),
    ["hour", "day"],
  ],
  // R2: Australia/Sydney fall-back fold [15:00Z, 16:00Z) -> America/New_York
  [
    "Australia/Sydney",
    "America/New_York",
    Date.UTC(2024, 3, 6, 15, 0, 0),
    Date.UTC(2024, 3, 6, 16, 0, 0),
    ["hour", "day"],
  ],
  // R3a: America/Havana midnight spring-forward [04:00Z, 05:00Z) -> UTC
  [
    "America/Havana",
    "UTC",
    Date.UTC(2024, 2, 10, 4, 0, 0),
    Date.UTC(2024, 2, 10, 5, 0, 0),
    ["hour", "day"],
  ],
  // R3b: America/Havana midnight fall-back [04:00Z, 05:00Z) -> UTC
  [
    "America/Havana",
    "UTC",
    Date.UTC(2024, 10, 3, 4, 0, 0),
    Date.UTC(2024, 10, 3, 5, 0, 0),
    ["hour", "day"],
  ],
  // R4: America/New_York spring-forward [06:00Z, 07:00Z) -> UTC
  [
    "America/New_York",
    "UTC",
    Date.UTC(2024, 2, 10, 6, 0, 0),
    Date.UTC(2024, 2, 10, 7, 0, 0),
    ["hour", "day"],
  ],
  // R6a: Overlapping-offset Europe/London (+60/0) -> UTC (0) fall-back [00:00Z, 01:00Z)
  [
    "Europe/London",
    "UTC",
    Date.UTC(2024, 9, 27, 0, 0, 0),
    Date.UTC(2024, 9, 27, 1, 0, 0),
    ["hour", "day"],
  ],
  // R6b: Overlapping-offset Australia/Sydney (+660/+600) -> Australia/Brisbane (+600) [15:00Z, 16:00Z)
  [
    "Australia/Sydney",
    "Australia/Brisbane",
    Date.UTC(2024, 3, 6, 15, 0, 0),
    Date.UTC(2024, 3, 6, 16, 0, 0),
    ["hour", "day"],
  ],
  // R6c: Overlapping-offset America/New_York (-300/-240) -> America/Puerto_Rico (-240) spring-forward
  [
    "America/New_York",
    "America/Puerto_Rico",
    Date.UTC(2024, 2, 10, 6, 0, 0),
    Date.UTC(2024, 2, 10, 7, 0, 0),
    ["hour", "day"],
  ],
  // R6d: Overlapping-offset America/New_York (-240/-300) -> America/Jamaica (-300) fall-back
  [
    "America/New_York",
    "America/Jamaica",
    Date.UTC(2024, 10, 3, 5, 0, 0),
    Date.UTC(2024, 10, 3, 6, 0, 0),
    ["hour", "day"],
  ],
];

for (const [srcTz, dstTz, startMs, endMs, units] of crossDstCases) {
  process.env.TZ = srcTz;
  const s = DateTime.fromMillis(startMs, { zone: "local", locale: "en-US" });
  const e = DateTime.fromMillis(endMs, { zone: "local", locale: "en-US" });
  assert.notStrictEqual(s.offset, e.offset, srcTz + " precondition: distinct offsets across DST");
  const iv = Interval.fromDateTimes(s, e);

  process.env.TZ = dstTz;
  const sIana = DateTime.fromMillis(startMs, { zone: dstTz, locale: "en-US" });
  const eIana = DateTime.fromMillis(endMs, { zone: dstTz, locale: "en-US" });
  const ivIana = Interval.fromDateTimes(sIana, eIana);

  for (const unit of units) {
    const label = srcTz + "->" + dstTz + " " + unit;
    assert.strictEqual(iv.count(unit), 1, label + " count === 1");
    assert.strictEqual(iv.hasSame(unit), true, label + " hasSame === true");
    assert.strictEqual(iv.count(unit), ivIana.count(unit), label + " count matches IANA");
    assert.strictEqual(iv.hasSame(unit), ivIana.hasSame(unit), label + " hasSame matches IANA");
  }
}

// R5: Monotonicity [jan1, jan15) subset [jan1, jul15) + toRelativeCalendar "next year" consistency
process.env.TZ = "America/New_York";
const jan1 = DateTime.fromObject(
  { year: 2024, month: 1, day: 1, hour: 1, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const jan15 = DateTime.fromObject(
  { year: 2024, month: 1, day: 15, hour: 12, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const jul15 = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 12, minute: 0 },
  { zone: "local", locale: "en-US" }
);
assert.strictEqual(jan1.offset, jan15.offset);
assert.notStrictEqual(jan1.offset, jul15.offset);

const small = Interval.fromDateTimes(jan1, jan15);
const large = Interval.fromDateTimes(jan1, jul15);

process.env.TZ = "Pacific/Honolulu";
const jan1Hnl = DateTime.fromMillis(jan1.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
const jan15Hnl = DateTime.fromMillis(jan15.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
const jul15Hnl = DateTime.fromMillis(jul15.ts, { zone: "Pacific/Honolulu", locale: "en-US" });
const smallHnl = Interval.fromDateTimes(jan1Hnl, jan15Hnl);
const largeHnl = Interval.fromDateTimes(jan1Hnl, jul15Hnl);

// In Pacific/Honolulu, jan1 is 2023-12-31T20:00-10 while jan15 and jul15 are in 2024
assert.strictEqual(small.count("years"), 2);
assert.strictEqual(large.count("years"), 2);
assert.strictEqual(small.hasSame("year"), false);
assert.strictEqual(large.hasSame("year"), false);
assert.strictEqual(small.hasSame("year"), smallHnl.hasSame("year"));
assert.strictEqual(large.hasSame("year"), largeHnl.hasSame("year"));

assert.strictEqual(jan15.toRelativeCalendar({ base: jan1 }), "next year");
assert.strictEqual(jan15.toRelativeCalendar({ base: jan1, unit: "years" }), "next year");
assert.strictEqual(jan1.toRelativeCalendar({ base: jan15 }), "last year");
assert.strictEqual(jan1.toRelativeCalendar({ base: jan15, unit: "years" }), "last year");
assert.strictEqual(jul15.toRelativeCalendar({ base: jan1 }), "next year");
assert.strictEqual(jul15.toRelativeCalendar({ base: jan1, unit: "years" }), "next year");
assert.strictEqual(jan1.toRelativeCalendar({ base: jul15 }), "last year");
assert.strictEqual(jan1.toRelativeCalendar({ base: jul15, unit: "years" }), "last year");

assert.strictEqual(
  jan15.toRelativeCalendar({ base: jan1 }),
  jan15Hnl.toRelativeCalendar({ base: jan1Hnl })
);
assert.strictEqual(
  jul15.toRelativeCalendar({ base: jan1 }),
  jul15Hnl.toRelativeCalendar({ base: jan1Hnl })
);

// R7: Overlapping-offset Europe/London -> UTC monotonicity:
// [Oct 26 23:30Z, Oct 27 00:30Z) subset [Oct 26 23:30Z, Oct 27 01:30Z)
process.env.TZ = "Europe/London";
const lonStart = DateTime.fromMillis(Date.UTC(2024, 9, 26, 23, 30, 0), {
  zone: "local",
  locale: "en-US",
});
const lonMid = DateTime.fromMillis(Date.UTC(2024, 9, 27, 0, 30, 0), {
  zone: "local",
  locale: "en-US",
});
const lonEnd = DateTime.fromMillis(Date.UTC(2024, 9, 27, 1, 30, 0), {
  zone: "local",
  locale: "en-US",
});
assert.strictEqual(lonStart.offset, 60);
assert.strictEqual(lonMid.offset, 60);
assert.strictEqual(lonEnd.offset, 0);
const lonSmall = Interval.fromDateTimes(lonStart, lonMid);
const lonLarge = Interval.fromDateTimes(lonStart, lonEnd);

process.env.TZ = "UTC";
const utcSmall = Interval.fromDateTimes(
  DateTime.fromMillis(lonStart.ts, { zone: "UTC", locale: "en-US" }),
  DateTime.fromMillis(lonMid.ts, { zone: "UTC", locale: "en-US" })
);
const utcLarge = Interval.fromDateTimes(
  DateTime.fromMillis(lonStart.ts, { zone: "UTC", locale: "en-US" }),
  DateTime.fromMillis(lonEnd.ts, { zone: "UTC", locale: "en-US" })
);
assert.strictEqual(lonSmall.count("days"), 2);
assert.strictEqual(lonLarge.count("days"), 2);
assert.strictEqual(lonSmall.hasSame("day"), false);
assert.strictEqual(lonLarge.hasSame("day"), false);
assert.strictEqual(lonSmall.hasSame("day"), utcSmall.hasSame("day"));
assert.strictEqual(lonLarge.hasSame("day"), utcLarge.hasSame("day"));
assert.strictEqual(lonMid.toRelativeCalendar({ base: lonStart }), "tomorrow");
assert.strictEqual(lonEnd.toRelativeCalendar({ base: lonStart }), "tomorrow");

// R8: Overlapping-offset America/Santiago -> America/New_York monotonicity:
// [2024-01-01T03:30Z, 2024-01-15T15:00Z) subset [2024-01-01T03:30Z, 2024-07-15T16:00Z)
process.env.TZ = "America/Santiago";
const sclJan1 = DateTime.fromMillis(Date.UTC(2024, 0, 1, 3, 30, 0), {
  zone: "local",
  locale: "en-US",
});
const sclJan15 = DateTime.fromMillis(Date.UTC(2024, 0, 15, 15, 0, 0), {
  zone: "local",
  locale: "en-US",
});
const sclJul15 = DateTime.fromMillis(Date.UTC(2024, 6, 15, 16, 0, 0), {
  zone: "local",
  locale: "en-US",
});
assert.strictEqual(sclJan1.offset, -180);
assert.strictEqual(sclJan15.offset, -180);
assert.strictEqual(sclJul15.offset, -240);
const sclSmall = Interval.fromDateTimes(sclJan1, sclJan15);
const sclLarge = Interval.fromDateTimes(sclJan1, sclJul15);

process.env.TZ = "America/New_York";
const nySmall = Interval.fromDateTimes(
  DateTime.fromMillis(sclJan1.ts, { zone: "America/New_York", locale: "en-US" }),
  DateTime.fromMillis(sclJan15.ts, { zone: "America/New_York", locale: "en-US" })
);
const nyLarge = Interval.fromDateTimes(
  DateTime.fromMillis(sclJan1.ts, { zone: "America/New_York", locale: "en-US" }),
  DateTime.fromMillis(sclJul15.ts, { zone: "America/New_York", locale: "en-US" })
);
assert.strictEqual(sclSmall.count("years"), 2);
assert.strictEqual(sclLarge.count("years"), 2);
assert.strictEqual(sclSmall.hasSame("year"), false);
assert.strictEqual(sclLarge.hasSame("year"), false);
assert.strictEqual(sclSmall.hasSame("year"), nySmall.hasSame("year"));
assert.strictEqual(sclLarge.hasSame("year"), nyLarge.hasSame("year"));
assert.strictEqual(sclJan15.toRelativeCalendar({ base: sclJan1 }), "next year");
assert.strictEqual(sclJul15.toRelativeCalendar({ base: sclJan1 }), "next year");
`);
  });

  test("handles +-MAX_DATE boundaries safely under Settings.throwOnInvalid = false and true", () => {
    runTzSubprocess(`
const MAX_DATE = 8.64e15;

process.env.TZ = "America/New_York";
const maxNy = DateTime.fromMillis(MAX_DATE, { zone: "local", locale: "en-US" });
const nearMaxNy = DateTime.fromMillis(MAX_DATE - 3600000, { zone: "local", locale: "en-US" });
process.env.TZ = "UTC";
const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "local", locale: "en-US" });
const nearMaxUtc = DateTime.fromMillis(MAX_DATE - 3600000, { zone: "local", locale: "en-US" });
process.env.TZ = "Australia/Sydney";
const liveSydNearMax = DateTime.fromMillis(MAX_DATE - 12 * 3600000, {
  zone: "local",
  locale: "en-US",
});
const nowSyd = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
  zone: "local",
  locale: "en-US",
});

for (const throwOnInvalid of [false, true]) {
  Settings.throwOnInvalid = throwOnInvalid;
  // maxNy (+MAX_DATE in NY) overflows live Sydney (+600): must not throw
  assert.strictEqual(typeof liveSydNearMax.toRelativeCalendar({ base: maxNy }), "string");
  assert.strictEqual(typeof maxNy.toRelativeCalendar({ base: liveSydNearMax }), "string");
  assert.strictEqual(maxNy.toRelativeCalendar({ base: nowSyd }), "in 273736 years");
  assert.strictEqual(nowSyd.toRelativeCalendar({ base: maxNy }), "273736 years ago");
  assert.strictEqual(typeof maxNy.hasSame(liveSydNearMax, "hour"), "boolean");
  assert.strictEqual(Interval.fromDateTimes(liveSydNearMax, maxNy).count("days"), 2);
  assert.strictEqual(Interval.fromDateTimes(liveSydNearMax, maxNy).hasSame("day"), false);
  // Empty and non-empty intervals at +MAX_DATE stay consistent and never throw
  assert.strictEqual(Interval.fromDateTimes(maxNy, maxUtc).hasSame("day"), true);
  assert.strictEqual(Interval.fromDateTimes(maxNy, maxUtc).hasSame("hour"), true);
  assert.strictEqual(Interval.fromDateTimes(maxNy, maxUtc).hasSame("millisecond"), true);
  assert.strictEqual(Interval.fromDateTimes(nearMaxNy, nearMaxUtc).hasSame("day"), true);
  assert.strictEqual(Interval.fromDateTimes(nearMaxNy, maxNy).count("days"), 1);
  assert.strictEqual(Interval.fromDateTimes(nearMaxNy, maxNy).hasSame("day"), true);
  assert.strictEqual(Interval.fromDateTimes(nearMaxNy, maxNy).count("hours"), 1);
  assert.strictEqual(Interval.fromDateTimes(nearMaxNy, maxNy).hasSame("hour"), true);
}

// -MAX_DATE in Sydney (+600) under live NY (-240/-300) overflows live NY
process.env.TZ = "Australia/Sydney";
const minSyd = DateTime.fromMillis(-MAX_DATE, { zone: "local", locale: "en-US" });
const nearMinSyd = DateTime.fromMillis(-MAX_DATE + 3600000, { zone: "local", locale: "en-US" });
process.env.TZ = "UTC";
const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "local", locale: "en-US" });
process.env.TZ = "America/New_York";
const liveNyNearMin = DateTime.fromMillis(-MAX_DATE + 12 * 3600000, {
  zone: "local",
  locale: "en-US",
});
const nowNy = DateTime.fromMillis(Date.UTC(2024, 6, 15, 12, 0, 0), {
  zone: "local",
  locale: "en-US",
});

for (const throwOnInvalid of [false, true]) {
  Settings.throwOnInvalid = throwOnInvalid;
  assert.strictEqual(typeof liveNyNearMin.toRelativeCalendar({ base: minSyd }), "string");
  assert.strictEqual(typeof minSyd.toRelativeCalendar({ base: liveNyNearMin }), "string");
  assert.strictEqual(nowNy.toRelativeCalendar({ base: minSyd }), "in 273845 years");
  assert.strictEqual(minSyd.toRelativeCalendar({ base: nowNy }), "273845 years ago");
  assert.strictEqual(typeof minSyd.hasSame(liveNyNearMin, "hour"), "boolean");
  assert.strictEqual(typeof Interval.fromDateTimes(minSyd, liveNyNearMin).hasSame("day"), "boolean");
  assert.strictEqual(Interval.fromDateTimes(minSyd, minUtc).hasSame("day"), true);
  assert.strictEqual(Interval.fromDateTimes(minSyd, minUtc).hasSame("hour"), true);
  assert.strictEqual(Interval.fromDateTimes(minSyd, minUtc).hasSame("millisecond"), true);
  assert.strictEqual(Interval.fromDateTimes(minSyd, nearMinSyd).count("days"), 1);
  assert.strictEqual(Interval.fromDateTimes(minSyd, nearMinSyd).hasSame("day"), true);
}
Settings.throwOnInvalid = false;
`);
  });

  test("handles custom type='system' zone returning NaN offsets safely under throwOnInvalid = false/true", () => {
    const savedThrow = Settings.throwOnInvalid;
    try {
      let currentOffset = -240;
      class MutableSystemZone extends Zone {
        get type() {
          return "system";
        }
        get name() {
          return "Custom/MutableSystem";
        }
        get isUniversal() {
          return false;
        }
        get isValid() {
          return true;
        }
        offset() {
          return currentOffset;
        }
        offsetName() {
          return "MSZ";
        }
        formatOffset() {
          return "+00:00";
        }
        equals(other) {
          return other === this;
        }
      }

      const zone = new MutableSystemZone();
      const s1 = DateTime.fromMillis(Date.UTC(2024, 6, 16, 2, 0, 0), { zone, locale: "en-US" });
      const h1 = DateTime.fromObject(
        { year: 2024, month: 7, day: 15, hour: 8 },
        { zone, locale: "en-US" }
      );

      currentOffset = 600;
      const s2 = s1.setZone(zone);
      const e2 = s2.plus({ minutes: 10 });
      const e2Ms = s2.plus({ milliseconds: 1 });
      const h2 = DateTime.fromObject(
        { year: 2024, month: 7, day: 15, hour: 8 },
        { zone, locale: "en-US" }
      );

      expect(s2.toRelativeCalendar({ base: s1 })).toBe("today");
      expect(s1.toRelativeCalendar({ base: s2 })).toBe("today");
      expect(h1.hasSame(h2, "hour")).toBe(true);
      expect(h2.hasSame(h1, "hour")).toBe(true);
      expect(Interval.fromDateTimes(s1, s2).hasSame("day")).toBe(true);
      expect(Interval.fromDateTimes(s1, e2).count("days")).toBe(1);
      expect(Interval.fromDateTimes(s1, e2).hasSame("day")).toBe(true);

      // Now return NaN from offset(): must never throw under throwOnInvalid = false or true,
      // and empty + non-empty intervals must stay consistent with Interval#count and equals()
      currentOffset = NaN;
      for (const throwOnInvalid of [false, true]) {
        Settings.throwOnInvalid = throwOnInvalid;
        expect(h1.hasSame(h2, "hour")).toBe(true);
        expect(h2.hasSame(h1, "hour")).toBe(true);
        expect(typeof s2.toRelativeCalendar({ base: s1 })).toBe("string");
        expect(typeof s1.toRelativeCalendar({ base: s2 })).toBe("string");
        expect(Interval.fromDateTimes(s1, s1).equals(Interval.fromDateTimes(s1, s2))).toBe(true);
        expect(Number.isNaN(Interval.fromDateTimes(s1, e2).count("days"))).toBe(true);
        expect(Interval.fromDateTimes(s1, e2).hasSame("day")).toBe(false);
        expect(Interval.fromDateTimes(s1, s2).hasSame("day")).toBe(false);
        expect(Interval.fromDateTimes(s1, s1).hasSame("day")).toBe(false);
        expect(Interval.fromDateTimes(s1, s2).hasSame("second")).toBe(false);
        expect(Interval.fromDateTimes(s1, e2Ms).count("milliseconds")).toBe(1);
        expect(Interval.fromDateTimes(s1, e2Ms).hasSame("millisecond")).toBe(true);
        expect(Interval.fromDateTimes(s1, s2).hasSame("millisecond")).toBe(true);
        expect(Interval.fromDateTimes(s1, s1).hasSame("millisecond")).toBe(true);
      }
    } finally {
      Settings.throwOnInvalid = savedThrow;
    }
  });

  test("maintains symmetry when built-in SystemZone is paired with custom type='system' zone", () => {
    runTzSubprocess(`
let currentOffset = 600;
class MutableSystemZone extends Zone {
  get type() {
    return "system";
  }
  get name() {
    return "Custom/MutableSystem";
  }
  get isUniversal() {
    return false;
  }
  get isValid() {
    return true;
  }
  offset() {
    return currentOffset;
  }
  offsetName() {
    return "MSZ";
  }
  formatOffset() {
    return "+10:00";
  }
  equals(other) {
    return other === this;
  }
}

process.env.TZ = "UTC";
const customZone = new MutableSystemZone();
const instant = Date.UTC(2024, 6, 15, 22, 0, 0);

// 1. Interval#hasSame monotonicity: [s, e0) subset [s, e1)
const s = DateTime.fromMillis(instant, { zone: "local", locale: "en-US" });
const e0 = DateTime.fromMillis(instant, { zone: customZone, locale: "en-US" });
const e1 = e0.plus({ minutes: 10 });
assert.strictEqual(s.offset, 0);
assert.strictEqual(e0.offset, 600);
assert.strictEqual(s.day, 15);
assert.strictEqual(e0.day, 16);
assert.strictEqual(e1.day, 16);
assert.strictEqual(Interval.fromDateTimes(s, e0).hasSame("day"), false);
assert.strictEqual(Interval.fromDateTimes(s, e1).hasSame("day"), false);
assert.strictEqual(Interval.fromDateTimes(e0, s).hasSame("day"), false);

// 2. toRelativeCalendar 0ms-delta symmetry (both directions -> "today")
assert.strictEqual(e0.toRelativeCalendar({ base: s }), "today");
assert.strictEqual(s.toRelativeCalendar({ base: e0 }), "today");
assert.strictEqual(e0.toRelativeCalendar({ base: s, unit: "days" }), "today");
assert.strictEqual(s.toRelativeCalendar({ base: e0, unit: "days" }), "today");

// 3. DateTime#hasSame symmetry across sub-day units
const hSys = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: "local", locale: "en-US" }
);
const hCust = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: customZone, locale: "en-US" }
);
for (const unit of ["hour", "minute", "second", "millisecond"]) {
  assert.strictEqual(hSys.hasSame(hCust, unit), true, "hSys.hasSame(hCust, " + unit + ")");
  assert.strictEqual(hCust.hasSame(hSys, unit), true, "hCust.hasSame(hSys, " + unit + ")");
}

// 4. NaN-offset sub-day diffRelative symmetry (isSystemSubDay requires symmetric zone equality)
currentOffset = -600;
const hCustPlus = DateTime.fromObject(
  { year: 2024, month: 7, day: 15, hour: 8, minute: 0 },
  { zone: customZone, locale: "en-US" }
);
currentOffset = NaN;
for (const throwOnInvalid of [false, true]) {
  Settings.throwOnInvalid = throwOnInvalid;
  // Both hCust (+600, 10h earlier) and hCustPlus (-600, 10h later) share wall-clock 08:00 with hSys.
  // Without symmetric zone check on isSystemSubDay, hCustPlus (later than hSys) wrongly evaluates
  // countSubDayUnitsInZone in SystemZone ("in 10 hours") while hCust returns "in 0 hours".
  assert.strictEqual(hCust.toRelativeCalendar({ base: hSys, unit: "hours" }), "in 0 hours");
  assert.strictEqual(hCustPlus.toRelativeCalendar({ base: hSys, unit: "hours" }), "in 0 hours");
  assert.strictEqual(e0.toRelativeCalendar({ base: s, unit: "hours" }), "in 0 hours");
  assert.strictEqual(s.toRelativeCalendar({ base: e0, unit: "hours" }), "in 0 hours");
}
Settings.throwOnInvalid = false;
`);
  });

  test("makes 0 extra zone.offset() calls on IANAZone, FixedOffsetZone, and custom non-system Zone", () => {
    class CustomNonSystemZone extends Zone {
      get type() {
        return "custom";
      }
      get name() {
        return "Custom/Fixed";
      }
      get isUniversal() {
        return true;
      }
      get isValid() {
        return true;
      }
      offset() {
        return 120;
      }
      offsetName() {
        return "CFX";
      }
      formatOffset() {
        return "+02:00";
      }
      equals(other) {
        return other === this;
      }
    }

    const iana = IANAZone.create("America/New_York");
    const fixed = FixedOffsetZone.instance(330);
    const custom = new CustomNonSystemZone();

    const fold1 = DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), {
      zone: iana,
      locale: "en-US",
    });
    const fold2 = DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), {
      zone: iana,
      locale: "en-US",
    });
    const fixed1 = DateTime.fromMillis(Date.UTC(2024, 6, 15, 10, 0, 0), {
      zone: fixed,
      locale: "en-US",
    });
    const fixed2 = DateTime.fromMillis(Date.UTC(2024, 6, 16, 10, 0, 0), {
      zone: fixed,
      locale: "en-US",
    });
    const custom1 = DateTime.fromMillis(Date.UTC(2024, 6, 15, 10, 0, 0), {
      zone: custom,
      locale: "en-US",
    });
    const custom2 = DateTime.fromMillis(Date.UTC(2024, 6, 16, 10, 0, 0), {
      zone: custom,
      locale: "en-US",
    });

    const ianaSpy = jest.spyOn(iana, "offset");
    const fixedSpy = jest.spyOn(fixed, "offset");
    const customSpy = jest.spyOn(custom, "offset");
    try {
      expect(fold1.hasSame(fold2, "hour")).toBe(false);
      expect(fold2.toRelativeCalendar({ base: fold1, unit: "days" })).toBe("today");
      expect(ianaSpy).toHaveBeenCalledTimes(0);

      expect(fixed1.hasSame(fixed2, "day")).toBe(false);
      expect(fixed2.toRelativeCalendar({ base: fixed1 })).toBe("tomorrow");
      expect(Interval.fromDateTimes(fixed1, fixed2).hasSame("day")).toBe(false);
      expect(fixedSpy).toHaveBeenCalledTimes(0);

      expect(custom1.hasSame(custom2, "day")).toBe(false);
      expect(custom2.toRelativeCalendar({ base: custom1 })).toBe("tomorrow");
      expect(Interval.fromDateTimes(custom1, custom2).hasSame("day")).toBe(false);
      expect(customSpy).toHaveBeenCalledTimes(0);
    } finally {
      ianaSpy.mockRestore();
      fixedSpy.mockRestore();
      customSpy.mockRestore();
    }
  });
});
