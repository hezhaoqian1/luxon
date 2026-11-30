/* global test expect describe */

import { execFileSync } from "child_process";
import path from "path";
import { pathToFileURL } from "url";
import { DateTime, Interval, Settings, Zone } from "../../src/luxon";
import { InvalidUnitError } from "../../src/errors";

const MAX_DATE = 8640000000000000;
const MINUTE_MS = 60000;
const HOUR_MS = 3600000;

class CountingCustomZone extends Zone {
  constructor(name = "Custom/Counting") {
    super();
    this._name = name;
    this.offsetCalls = 0;
  }

  get type() {
    return "custom";
  }

  get name() {
    return this._name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return true;
  }

  offsetName() {
    return "CST";
  }

  formatOffset() {
    return "+00:00";
  }

  offset(ts) {
    this.offsetCalls += 1;
    const month = new Date(ts).getUTCMonth();
    return month >= 3 && month <= 8 ? 60 : 0;
  }

  equals(otherZone) {
    return Boolean(otherZone && otherZone.type === this.type && otherZone.name === this.name);
  }
}

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const ALL_UNIT_PAIRS = [
  ["millisecond", "milliseconds"],
  ["second", "seconds"],
  ["minute", "minutes"],
  ["hour", "hours"],
  ["day", "days"],
  ["week", "weeks"],
  ["month", "months"],
  ["quarter", "quarters"],
  ["year", "years"],
];

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  const oldDefaultZone = Settings.defaultZone;
  const oldDefaultLocale = Settings.defaultLocale;
  const oldDefaultNumberingSystem = Settings.defaultNumberingSystem;
  const oldDefaultOutputCalendar = Settings.defaultOutputCalendar;
  const oldDefaultWeekSettings = Settings.defaultWeekSettings;
  const oldTwoDigitCutoffYear = Settings.twoDigitCutoffYear;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
    Settings.defaultZone = oldDefaultZone;
    Settings.defaultLocale = oldDefaultLocale;
    Settings.defaultNumberingSystem = oldDefaultNumberingSystem;
    Settings.defaultOutputCalendar = oldDefaultOutputCalendar;
    Settings.defaultWeekSettings = oldDefaultWeekSettings;
    Settings.twoDigitCutoffYear = oldTwoDigitCutoffYear;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

describe("Interval#hasSame same-zone backward rollover, dateline jump, unit matrix, and boundary contracts", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("00:01 AM fall-backs (Moncton 1995, St_Johns 2009) and 1867 Anchorage dateline jump agree with Interval#count", () => {
        withFrozenNow(nowTs, () => {
          // 1. America/Moncton 1995-10-28 23:30-03:00 -> 1995-10-28 23:45-04:00:
          //    both endpoints share local date 1995-10-28, yet the interval genuinely traverses 1995-10-29 00:00:00..00:00:59.999-03:00.
          const moncton = Interval.fromDateTimes(
            DateTime.fromISO("1995-10-28T23:30:00-03:00", { zone: "America/Moncton" }),
            DateTime.fromISO("1995-10-28T23:45:00-04:00", { zone: "America/Moncton" })
          );
          expect(moncton.start.toISODate()).toBe("1995-10-28");
          expect(moncton.lastDateTime.toISODate()).toBe("1995-10-28");
          expect(moncton.count("days")).toBe(2);
          expect(moncton.hasSame("day")).toBe(false);
          expect(moncton.hasSame("days")).toBe(false);
          expect(moncton.count("weeks")).toBe(1); // Sat Oct 28 & Sun Oct 29 share ISO week
          expect(moncton.hasSame("week")).toBe(true);
          expect(moncton.count("months")).toBe(1);
          expect(moncton.hasSame("month")).toBe(true);
          expect(moncton.count("quarters")).toBe(1);
          expect(moncton.hasSame("quarter")).toBe(true);
          expect(moncton.count("years")).toBe(1);
          expect(moncton.hasSame("year")).toBe(true);

          // Starting and ending on Oct 29 while looping back through Oct 28
          const monctonOct29LoopStart = DateTime.fromISO("1995-10-29T00:00:30-03:00", {
            zone: "America/Moncton",
          });
          const monctonOct29Loop = Interval.fromDateTimes(
            monctonOct29LoopStart,
            monctonOct29LoopStart.plus({ minutes: 65 })
          );
          expect(monctonOct29Loop.start.toISODate()).toBe("1995-10-29");
          expect(monctonOct29Loop.lastDateTime.toISODate()).toBe("1995-10-29");
          expect(monctonOct29Loop.count("days")).toBe(2);
          expect(monctonOct29Loop.hasSame("day")).toBe(false);
          expect(monctonOct29Loop.hasSame("month")).toBe(true);

          // 2. America/St_Johns 2009-10-31 23:30-02:30 -> 2009-10-31 23:45-03:30:
          //    both endpoints share local date 2009-10-31, yet the interval traverses 2009-11-01 00:00:00..00:00:59.999-02:30.
          const stJohns = Interval.fromDateTimes(
            DateTime.fromISO("2009-10-31T23:30:00-02:30", { zone: "America/St_Johns" }),
            DateTime.fromISO("2009-10-31T23:45:00-03:30", { zone: "America/St_Johns" })
          );
          expect(stJohns.start.toISODate()).toBe("2009-10-31");
          expect(stJohns.lastDateTime.toISODate()).toBe("2009-10-31");
          expect(stJohns.count("days")).toBe(2);
          expect(stJohns.count("months")).toBe(2);
          expect(stJohns.hasSame("day")).toBe(false);
          expect(stJohns.hasSame("month")).toBe(false);
          expect(stJohns.hasSame("months")).toBe(false);
          expect(stJohns.hasSame("week")).toBe(true); // Sat Oct 31 & Sun Nov 1 share ISO week
          expect(stJohns.hasSame("quarter")).toBe(true);
          expect(stJohns.hasSame("year")).toBe(true);

          // 3. America/Anchorage 1867-10-18 24h backward dateline jump (1867-10-19 +14:00 -> 1867-10-18 -09:59)
          // 3a. Starts & ends on Oct 19 after jumping back through Oct 18
          const anchOct19Start = DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), {
            zone: "America/Anchorage",
          });
          const anchOct19Loop = Interval.fromDateTimes(
            anchOct19Start,
            anchOct19Start.plus({ hours: 25 })
          );
          expect(anchOct19Loop.start.toISODate()).toBe("1867-10-19");
          expect(anchOct19Loop.lastDateTime.toISODate()).toBe("1867-10-19");
          expect(anchOct19Loop.count("days")).toBe(2);
          expect(anchOct19Loop.hasSame("day")).toBe(false);
          expect(anchOct19Loop.hasSame("week")).toBe(true); // Fri Oct 18 & Sat Oct 19 share ISO week
          expect(anchOct19Loop.hasSame("month")).toBe(true);
          expect(anchOct19Loop.hasSame("year")).toBe(true);

          // 3b. Starts & ends on Oct 18 while spending 14+ hours on Oct 19 before the dateline rollback
          const anchOct18Loop = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1867, 9, 18, 9, 0, 0), { zone: "America/Anchorage" }),
            DateTime.fromMillis(Date.UTC(1867, 9, 19, 9, 30, 0), { zone: "America/Anchorage" })
          );
          expect(anchOct18Loop.start.toISODate()).toBe("1867-10-18");
          expect(anchOct18Loop.lastDateTime.toISODate()).toBe("1867-10-18");
          expect(anchOct18Loop.count("days")).toBe(2);
          expect(anchOct18Loop.hasSame("day")).toBe(false);
          expect(anchOct18Loop.hasSame("month")).toBe(true);

          // 3c. Short 1h span directly across the dateline jump (Oct 19 -> Oct 18)
          const anchShort = Interval.fromDateTimes(
            anchOct19Start,
            anchOct19Start.plus({ hours: 1 })
          );
          expect(anchShort.count("days")).toBe(2);
          expect(anchShort.hasSame("day")).toBe(false);
          expect(anchShort.hasSame("month")).toBe(true);

          // 4. Canonical zone aliases across backward rollovers & dateline jumps
          // 4a. US/Alaska vs America/Anchorage (1867-10-18..19 dateline jump)
          for (const [zStart, zEnd] of [
            ["US/Alaska", "America/Anchorage"],
            ["America/Anchorage", "US/Alaska"],
          ]) {
            const ivAliasAnch = Interval.fromDateTimes(
              DateTime.fromMillis(Date.UTC(1867, 9, 18, 9, 0, 0), { zone: zStart }),
              DateTime.fromMillis(Date.UTC(1867, 9, 19, 9, 30, 0), { zone: zEnd })
            );
            expect(ivAliasAnch.start.toISODate()).toBe("1867-10-18");
            expect(ivAliasAnch.lastDateTime.toISODate()).toBe("1867-10-18");
            expect(ivAliasAnch.count("days")).toBe(2);
            expect(ivAliasAnch.hasSame("day")).toBe(false);
            expect(ivAliasAnch.hasSame("month")).toBe(true);
          }

          // 4b. America/St_Johns vs Canada/Newfoundland (1987-10-24 midnight backward rollover)
          for (const [zStart, zEnd] of [
            ["America/St_Johns", "Canada/Newfoundland"],
            ["Canada/Newfoundland", "America/St_Johns"],
          ]) {
            const ivAliasSj = Interval.fromDateTimes(
              DateTime.fromISO("1987-10-24T23:30:00-02:30", { zone: zStart }),
              DateTime.fromISO("1987-10-24T23:45:00-03:30", { zone: zEnd })
            );
            expect(ivAliasSj.start.toISODate()).toBe("1987-10-24");
            expect(ivAliasSj.lastDateTime.toISODate()).toBe("1987-10-24");
            expect(ivAliasSj.count("days")).toBe(2);
            expect(ivAliasSj.hasSame("day")).toBe(false);
            expect(ivAliasSj.hasSame("month")).toBe(true);
          }

          // 4c. US/Eastern vs America/New_York DST fall-back fold
          const ivAliasFold = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:30:00-04:00", { zone: "US/Eastern" }),
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" })
          );
          expect(ivAliasFold.count("hours")).toBe(2);
          expect(ivAliasFold.hasSame("hour")).toBe(false);
          expect(ivAliasFold.hasSame("day")).toBe(true);

          // 4d. SystemZone vs IANAZone on historical sub-minute LMT dateline jump (America/Juneau 1867)
          const luxonUrl = pathToFileURL(path.resolve(__dirname, "../../src/luxon.js")).href;
          execFileSync(
            process.execPath,
            [
              "--input-type=module",
              "-e",
              `
              import assert from "assert";
              const { DateTime, Interval, Settings } = await import(${JSON.stringify(luxonUrl)});
              Settings.now = () => ${nowTs};
              Settings.resetCaches();
              for (const [zStart, zEnd] of [
                ["local", "America/Juneau"],
                ["America/Juneau", "local"],
              ]) {
                const s = DateTime.fromMillis(Date.UTC(1867, 9, 18, 8, 50, 0), { zone: zStart });
                const e = DateTime.fromMillis(Date.UTC(1867, 9, 19, 8, 50, 0), { zone: zEnd });
                const iv = Interval.fromDateTimes(s, e);
                assert.strictEqual(iv.start.toISODate(), "1867-10-18");
                assert.strictEqual(iv.lastDateTime.toISODate(), "1867-10-18");
                assert.strictEqual(iv.count("days"), 2);
                assert.strictEqual(iv.hasSame("day"), false);
                assert.strictEqual(iv.hasSame("month"), true);
              }
            `,
            ],
            {
              env: { ...process.env, TZ: "America/Juneau" },
              stdio: "pipe",
              encoding: "utf8",
            }
          );
        });
      });

      test("covers all 9 units (millisecond through year, singular & plural), sub-millisecond spans, and DST fold hour/minute/second", () => {
        withFrozenNow(nowTs, () => {
          // 1. Millisecond and sub-millisecond boundaries
          const t = DateTime.utc(2024, 6, 15, 12, 34, 56, 500);

          // Single-millisecond [t, t+1): true for millisecond(s) and all coarser units
          const oneMs = Interval.fromDateTimes(t, t.plus({ milliseconds: 1 }));
          expect(oneMs.count("millisecond")).toBe(1);
          expect(oneMs.count("milliseconds")).toBe(1);
          for (const [singular, plural] of ALL_UNIT_PAIRS) {
            expect(oneMs.hasSame(singular)).toBe(true);
            expect(oneMs.hasSame(plural)).toBe(true);
          }

          // Two-millisecond [t, t+2): false for millisecond(s), true for second(s)..year(s)
          const twoMs = Interval.fromDateTimes(t, t.plus({ milliseconds: 2 }));
          expect(twoMs.count("millisecond")).toBe(2);
          expect(twoMs.hasSame("millisecond")).toBe(false);
          expect(twoMs.hasSame("milliseconds")).toBe(false);
          for (const [singular, plural] of ALL_UNIT_PAIRS.slice(1)) {
            expect(twoMs.hasSame(singular)).toBe(true);
            expect(twoMs.hasSame(plural)).toBe(true);
          }

          // Sub-millisecond inside a single millisecond tick [t, t+0.5) & [t+0.2, t+0.8)
          const subMsHalf = Interval.fromDateTimes(
            t,
            DateTime.fromMillis(t.toMillis() + 0.5, { zone: "UTC" })
          );
          expect(subMsHalf.count("millisecond")).toBe(1);
          for (const [singular, plural] of ALL_UNIT_PAIRS) {
            expect(subMsHalf.hasSame(singular)).toBe(true);
            expect(subMsHalf.hasSame(plural)).toBe(true);
          }

          const subMsInner = Interval.fromDateTimes(
            DateTime.fromMillis(t.toMillis() + 0.2, { zone: "UTC" }),
            DateTime.fromMillis(t.toMillis() + 0.8, { zone: "UTC" })
          );
          expect(subMsInner.hasSame("millisecond")).toBe(true);

          // Sub-millisecond straddling tick boundary [t+0.5, t+1.2) & epoch [-0.5, 0.5)
          const subMsCrossTick = Interval.fromDateTimes(
            DateTime.fromMillis(t.toMillis() + 0.5, { zone: "UTC" }),
            DateTime.fromMillis(t.toMillis() + 1.2, { zone: "UTC" })
          );
          expect(subMsCrossTick.count("millisecond")).toBe(2);
          expect(subMsCrossTick.hasSame("millisecond")).toBe(false);
          expect(subMsCrossTick.hasSame("second")).toBe(true);

          const crossEpoch = Interval.fromDateTimes(
            DateTime.fromMillis(-0.5, { zone: "UTC" }),
            DateTime.fromMillis(0.5, { zone: "UTC" })
          );
          expect(crossEpoch.hasSame("millisecond")).toBe(false);
          expect(crossEpoch.hasSame("day")).toBe(false);
          expect(crossEpoch.hasSame("year")).toBe(false);
          expect(crossEpoch.hasSame("week")).toBe(true); // Wed 1969-12-31 & Thu 1970-01-01 share ISO week

          // 2. Exact boundary checks for second, minute, hour, day, week, month, quarter, year
          const unitBoundaries = [
            ["second", "seconds", DateTime.utc(2024, 3, 15, 12, 34, 56, 0), { seconds: 1 }],
            ["minute", "minutes", DateTime.utc(2024, 3, 15, 12, 34, 0, 0), { minutes: 1 }],
            ["hour", "hours", DateTime.utc(2024, 3, 15, 12, 0, 0, 0), { hours: 1 }],
            ["day", "days", DateTime.utc(2024, 3, 15, 0, 0, 0, 0), { days: 1 }],
            ["week", "weeks", DateTime.utc(2024, 3, 11, 0, 0, 0, 0), { weeks: 1 }], // Mon -> Mon
            ["month", "months", DateTime.utc(2024, 3, 1, 0, 0, 0, 0), { months: 1 }],
            ["quarter", "quarters", DateTime.utc(2024, 1, 1, 0, 0, 0, 0), { quarters: 1 }],
            ["year", "years", DateTime.utc(2024, 1, 1, 0, 0, 0, 0), { years: 1 }],
          ];
          for (const [singular, plural, start, step] of unitBoundaries) {
            const exact = Interval.fromDateTimes(start, start.plus(step));
            const overBy1Ms = Interval.fromDateTimes(
              start,
              start.plus(step).plus({ milliseconds: 1 })
            );
            expect(exact.count(singular)).toBe(1);
            expect(exact.hasSame(singular)).toBe(true);
            expect(exact.hasSame(plural)).toBe(true);
            expect(overBy1Ms.count(singular)).toBe(2);
            expect(overBy1Ms.hasSame(singular)).toBe(false);
            expect(overBy1Ms.hasSame(plural)).toBe(false);
          }

          // 3. DST fall-back fold across hour / minute / second
          // 3a. America/New_York 2024-11-03 02:00-04:00 -> 01:00-05:00
          const nyFold1Start = DateTime.fromISO("2024-11-03T01:00:00-04:00", {
            zone: "America/New_York",
          });
          const nyFold2Start = DateTime.fromISO("2024-11-03T01:00:00-05:00", {
            zone: "America/New_York",
          });

          // Exact first folded hour [01:00-04, 01:00-05): single hour bucket
          const nyFirstHour = Interval.fromDateTimes(nyFold1Start, nyFold2Start);
          expect(nyFirstHour.hasSame("hour")).toBe(true);
          expect(nyFirstHour.hasSame("minute")).toBe(false);
          expect(nyFirstHour.hasSame("day")).toBe(true);

          // Crossing into second folded hour by 1ms: 2 distinct hour buckets
          const nyCrossHour = Interval.fromDateTimes(
            nyFold1Start,
            nyFold2Start.plus({ milliseconds: 1 })
          );
          expect(nyCrossHour.count("hours")).toBe(2);
          expect(nyCrossHour.hasSame("hour")).toBe(false);
          expect(nyCrossHour.hasSame("day")).toBe(true);

          // Same wall-clock hour/minute/second across DST fold (1h + 500ms)
          const nyRepeatedWall = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:30:15.000-04:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T01:30:15.500-05:00", { zone: "America/New_York" })
          );
          expect(nyRepeatedWall.hasSame("hour")).toBe(false);
          expect(nyRepeatedWall.hasSame("minute")).toBe(false);
          expect(nyRepeatedWall.hasSame("second")).toBe(false);
          expect(nyRepeatedWall.hasSame("millisecond")).toBe(false);
          expect(nyRepeatedWall.hasSame("day")).toBe(true);

          // Last minute & last second right up to the fall-back instant vs +1ms across it
          const nyLastMinStart = DateTime.fromISO("2024-11-03T01:59:00-04:00", {
            zone: "America/New_York",
          });
          expect(Interval.fromDateTimes(nyLastMinStart, nyFold2Start).hasSame("minute")).toBe(true);
          expect(
            Interval.fromDateTimes(nyLastMinStart, nyFold2Start.plus({ milliseconds: 1 })).hasSame(
              "minute"
            )
          ).toBe(false);

          const nyLastSecStart = DateTime.fromISO("2024-11-03T01:59:59-04:00", {
            zone: "America/New_York",
          });
          expect(Interval.fromDateTimes(nyLastSecStart, nyFold2Start).hasSame("second")).toBe(true);
          expect(
            Interval.fromDateTimes(nyLastSecStart, nyFold2Start.plus({ milliseconds: 1 })).hasSame(
              "second"
            )
          ).toBe(false);

          // Second folded hour [01:00-05, 02:00-05)
          const nySecondHour = Interval.fromDateTimes(
            nyFold2Start,
            DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
          );
          expect(nySecondHour.hasSame("hour")).toBe(true);
          expect(nySecondHour.hasSame("day")).toBe(true);

          // 3b. Australia/Lord_Howe 30-min fall-back fold (02:00+11:00 -> 01:30+10:30)
          const lhFold = Interval.fromDateTimes(
            DateTime.fromISO("2023-04-02T01:30:00+11:00", { zone: "Australia/Lord_Howe" }),
            DateTime.fromISO("2023-04-02T01:45:00+10:30", { zone: "Australia/Lord_Howe" })
          );
          expect(lhFold.count("hours")).toBe(2);
          expect(lhFold.hasSame("hour")).toBe(false);
          expect(lhFold.hasSame("minute")).toBe(false);
          expect(lhFold.hasSame("second")).toBe(false);
          expect(lhFold.hasSame("day")).toBe(true);
        });
      });

      test("preserves empty (same-zone & cross-zone), cross-zone non-empty (incl. -MAX_DATE throwOnInvalid), invalid Interval, and InvalidUnitError contracts", () => {
        withFrozenNow(nowTs, () => {
          // 1. Same-zone empty intervals return true for all 9 units
          const sameZoneEmpty = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" })
          );
          expect(sameZoneEmpty.isEmpty()).toBe(true);
          for (const [singular, plural] of ALL_UNIT_PAIRS) {
            expect(sameZoneEmpty.hasSame(singular)).toBe(true);
            expect(sameZoneEmpty.hasSame(plural)).toBe(true);
          }

          // 2. Cross-zone empty interval (UTC+2 12:15 vs UTC+1 11:15 at identical instant)
          const crossZoneEmpty = Interval.fromDateTimes(
            DateTime.fromISO("2023-01-01T10:15:00.000+00:00", { zone: "UTC+2" }),
            DateTime.fromISO("2023-01-01T10:15:00.000+00:00", { zone: "UTC+1" })
          );
          expect(crossZoneEmpty.isEmpty()).toBe(true);
          expect(crossZoneEmpty.hasSame("year")).toBe(true);
          expect(crossZoneEmpty.hasSame("quarter")).toBe(true);
          expect(crossZoneEmpty.hasSame("month")).toBe(true);
          expect(crossZoneEmpty.hasSame("week")).toBe(true);
          expect(crossZoneEmpty.hasSame("day")).toBe(true);
          expect(crossZoneEmpty.hasSame("hour")).toBe(false);
          expect(crossZoneEmpty.hasSame("minute")).toBe(false);
          expect(crossZoneEmpty.hasSame("second")).toBe(false);
          expect(crossZoneEmpty.hasSame("millisecond")).toBe(false);

          // Cross-zone empty interval straddling local day boundary (UTC+2 2023-01-02 00:30 vs UTC-2 2023-01-01 20:30)
          const crossZoneEmptyDay = Interval.fromDateTimes(
            DateTime.fromISO("2023-01-01T22:30:00.000Z", { zone: "UTC+2" }),
            DateTime.fromISO("2023-01-01T22:30:00.000Z", { zone: "UTC-2" })
          );
          expect(crossZoneEmptyDay.isEmpty()).toBe(true);
          expect(crossZoneEmptyDay.hasSame("day")).toBe(false);
          expect(crossZoneEmptyDay.hasSame("month")).toBe(true);
          expect(crossZoneEmptyDay.hasSame("year")).toBe(true);

          // 3. Cross-zone non-empty intervals preserve plusNoThrow(end, -1).hasSame(start, unit) local-wall semantics
          const crossSameLocalHour = Interval.fromDateTimes(
            DateTime.fromISO("2024-05-14T10:00:00+02:00", { zone: "UTC+2" }), // 08:00Z
            DateTime.fromISO("2024-05-14T10:30:00+01:00", { zone: "UTC+1" }) // 09:30Z -> end-1ms is 10:29:59.999+01:00
          );
          expect(crossSameLocalHour.hasSame("day")).toBe(true);
          expect(crossSameLocalHour.hasSame("hour")).toBe(true);
          expect(crossSameLocalHour.hasSame("minute")).toBe(false);

          const crossDiffLocalHour = Interval.fromDateTimes(
            DateTime.fromISO("2024-05-14T10:00:00+02:00", { zone: "UTC+2" }), // 08:00Z
            DateTime.fromISO("2024-05-14T11:30:00+01:00", { zone: "UTC+1" }) // 10:30Z -> end-1ms is 11:29:59.999+01:00
          );
          expect(crossDiffLocalHour.hasSame("day")).toBe(true);
          expect(crossDiffLocalHour.hasSame("hour")).toBe(false);

          // 4. -MAX_DATE cross-zone & same-zone boundaries under both throwOnInvalid=false and throwOnInvalid=true
          const minUtc = DateTime.fromMillis(-MAX_DATE, { zone: "UTC" });
          const crossZoneMinIv = Interval.fromDateTimes(
            minUtc,
            DateTime.fromMillis(-MAX_DATE + HOUR_MS, { zone: "UTC-1" })
          );
          const sameZoneMinOneMs = Interval.fromDateTimes(
            minUtc,
            DateTime.fromMillis(-MAX_DATE + 1, { zone: "UTC" })
          );
          expect(crossZoneMinIv.isValid).toBe(true);
          expect(sameZoneMinOneMs.isValid).toBe(true);

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              expect(() => crossZoneMinIv.hasSame("day")).not.toThrow();
              expect(crossZoneMinIv.hasSame("day")).toBe(false);
              expect(crossZoneMinIv.hasSame("year")).toBe(false);
              expect(crossZoneMinIv.hasSame("millisecond")).toBe(false);

              for (const [singular] of ALL_UNIT_PAIRS) {
                expect(() => sameZoneMinOneMs.hasSame(singular)).not.toThrow();
                expect(sameZoneMinOneMs.hasSame(singular)).toBe(true);
              }
            });
          }

          // 5. Invalid Interval returns false without validating unit (even under throwOnInvalid=true)
          const invalidIv = Interval.invalid("because");
          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              expect(invalidIv.hasSame("day")).toBe(false);
              expect(invalidIv.hasSame("millisecond")).toBe(false);
              expect(invalidIv.hasSame("bogus")).toBe(false);
              expect(invalidIv.hasSame("")).toBe(false);
              expect(invalidIv.hasSame(null)).toBe(false);
              expect(invalidIv.hasSame(undefined)).toBe(false);
              expect(invalidIv.hasSame()).toBe(false);
            });
          }

          // 6. Valid intervals throw InvalidUnitError for invalid/missing unit across all branches
          const sameZoneNonEmpty = Interval.fromDateTimes(
            DateTime.utc(2024, 5, 14, 10),
            DateTime.utc(2024, 5, 14, 11)
          );
          const validIntervals = [
            sameZoneNonEmpty,
            sameZoneEmpty,
            crossZoneEmpty,
            crossSameLocalHour,
            crossZoneMinIv,
          ];
          for (const iv of validIntervals) {
            expect(() => iv.hasSame("bogus")).toThrow(InvalidUnitError);
            expect(() => iv.hasSame("")).toThrow(InvalidUnitError);
            expect(() => iv.hasSame(null)).toThrow(InvalidUnitError);
            expect(() => iv.hasSame(undefined)).toThrow(InvalidUnitError);
            expect(() => iv.hasSame()).toThrow(InvalidUnitError);
          }
        });
      });

      test("short-circuits long-span hour/minute/second queries in O(1), matches count === 1 near 2*unit boundaries, and makes zero offset() calls on a 50-year custom non-universal Zone", () => {
        withFrozenNow(nowTs, () => {
          // 1. 200-year America/New_York (1850..2050) returns false for hour/minute/second
          const ny200y = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1850, 0, 1, 0, 0, 0), { zone: "America/New_York" }),
            DateTime.fromMillis(Date.UTC(2050, 0, 1, 0, 0, 0), { zone: "America/New_York" })
          );
          expect(ny200y.isValid).toBe(true);
          for (const unit of ["hour", "hours", "minute", "minutes", "second", "seconds"]) {
            expect(ny200y.hasSame(unit)).toBe(false);
          }

          // 2. Boundary consistency with count(unit) === 1 around 2 * HOUR_MS, 2 * MINUTE_MS, and 2000ms
          //    Tested across UTC, America/New_York (including across the 2024-11-03 DST fall-back fold),
          //    and a custom non-universal Zone.
          const boundaryZone = new CountingCustomZone("Custom/Boundary");
          const boundarySpecs = [
            {
              singular: "hour",
              plural: "hours",
              unitMs: HOUR_MS,
              starts: [
                DateTime.utc(2024, 6, 15, 12, 0, 0, 0),
                DateTime.utc(2024, 6, 15, 12, 30, 0, 0),
                DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
                DateTime.fromMillis(Date.UTC(2024, 3, 1, 0, 0, 0), { zone: boundaryZone }),
              ],
            },
            {
              singular: "minute",
              plural: "minutes",
              unitMs: MINUTE_MS,
              starts: [
                DateTime.utc(2024, 6, 15, 12, 34, 0, 0),
                DateTime.utc(2024, 6, 15, 12, 34, 30, 0),
                DateTime.fromISO("2024-11-03T01:59:00-04:00", { zone: "America/New_York" }),
                DateTime.fromMillis(Date.UTC(2024, 3, 1, 0, 0, 0), { zone: boundaryZone }),
              ],
            },
            {
              singular: "second",
              plural: "seconds",
              unitMs: 1000,
              starts: [
                DateTime.utc(2024, 6, 15, 12, 34, 56, 0),
                DateTime.utc(2024, 6, 15, 12, 34, 56, 500),
                DateTime.fromISO("2024-11-03T01:59:59-04:00", { zone: "America/New_York" }),
                DateTime.fromMillis(Date.UTC(2024, 3, 1, 0, 0, 0), { zone: boundaryZone }),
              ],
            },
          ];

          for (const { singular, plural, unitMs, starts } of boundarySpecs) {
            const spans = [
              unitMs - 1,
              unitMs,
              unitMs + 1,
              2 * unitMs - 1,
              2 * unitMs - 0.5,
              2 * unitMs,
              2 * unitMs + 0.5,
              2 * unitMs + 1,
              2 * unitMs + 10,
            ];
            for (const start of starts) {
              for (const spanMs of spans) {
                const end = DateTime.fromMillis(start.toMillis() + spanMs, { zone: start.zone });
                const iv = Interval.fromDateTimes(start, end);
                const expected = iv.count(singular) === 1;
                expect(iv.hasSame(singular)).toBe(expected);
                expect(iv.hasSame(plural)).toBe(expected);
                if (spanMs > 2 * unitMs) {
                  expect(expected).toBe(false);
                }
              }
            }
          }

          // 3. 50-year custom non-universal Zone: hasSame("hour"/"minute"/"second") must trigger 0 offset() calls
          const customZone = new CountingCustomZone("Custom/FiftyYears");
          const fiftyYearIv = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1980, 0, 1, 0, 0, 0), { zone: customZone }),
            DateTime.fromMillis(Date.UTC(2030, 0, 1, 0, 0, 0), { zone: customZone })
          );
          expect(fiftyYearIv.isValid).toBe(true);
          expect(customZone.isUniversal).toBe(false);

          const callsBefore = customZone.offsetCalls;
          for (const unit of ["hour", "hours", "minute", "minutes", "second", "seconds"]) {
            const beforeUnit = customZone.offsetCalls;
            expect(fiftyYearIv.hasSame(unit)).toBe(false);
            expect(customZone.offsetCalls - beforeUnit).toBe(0);
          }
          expect(customZone.offsetCalls - callsBefore).toBe(0);

          // Sanity check: a short interval in the same custom non-universal zone still evaluates accurately
          const customShortStart = DateTime.fromMillis(Date.UTC(2024, 5, 1, 10, 0, 0), {
            zone: customZone,
          });
          const customOneHour = Interval.fromDateTimes(
            customShortStart,
            customShortStart.plus({ hours: 1 })
          );
          expect(customOneHour.hasSame("hour")).toBe(true);
          expect(customOneHour.hasSame("minute")).toBe(false);
          expect(customOneHour.hasSame("second")).toBe(false);
        });
      });

      test("respects custom Zone mid-second offset jumps and sub-second universal offsets in count('seconds') and hasSame('seconds')", () => {
        withFrozenNow(nowTs, () => {
          class MidSecondJumpZone extends Zone {
            constructor(name, jumpMin, spoofType = "custom") {
              super();
              this._name = name;
              this._jumpMin = jumpMin;
              this._type = spoofType;
            }
            get type() {
              return this._type;
            }
            get name() {
              return this._name;
            }
            get isUniversal() {
              return false;
            }
            get isValid() {
              return true;
            }
            offsetName() {
              return "MSJ";
            }
            formatOffset() {
              return "+00:00";
            }
            offset(ts) {
              return ts < 500 ? 0 : this._jumpMin;
            }
            equals(otherZone) {
              return Boolean(
                otherZone && otherZone.type === this.type && otherZone.name === this.name
              );
            }
          }

          class HalfSecondUniversalZone extends Zone {
            get type() {
              return "custom";
            }
            get name() {
              return "Custom/HalfSec";
            }
            get isUniversal() {
              return true;
            }
            get isValid() {
              return true;
            }
            offsetName() {
              return "HSU";
            }
            formatOffset() {
              return "+00:00";
            }
            offset() {
              return 1 / 120;
            }
            equals(otherZone) {
              return Boolean(
                otherZone && otherZone.type === this.type && otherZone.name === this.name
              );
            }
          }

          for (const zone of [
            new MidSecondJumpZone("Custom/JumpPlus1", 1),
            new MidSecondJumpZone("Custom/JumpMinus1", -1),
            new MidSecondJumpZone("Custom/JumpHalfSec", 1 / 120),
            new MidSecondJumpZone("Custom/SpoofIana", 1, "iana"),
          ]) {
            const ivSpan = Interval.fromDateTimes(
              DateTime.fromMillis(0, { zone }),
              DateTime.fromMillis(1000, { zone })
            );
            expect(ivSpan.count("seconds")).toBe(2);
            expect(ivSpan.hasSame("seconds")).toBe(false);
            expect(ivSpan.hasSame("second")).toBe(false);

            const ivBefore = Interval.fromDateTimes(
              DateTime.fromMillis(0, { zone }),
              DateTime.fromMillis(500, { zone })
            );
            expect(ivBefore.count("seconds")).toBe(1);
            expect(ivBefore.hasSame("seconds")).toBe(true);

            const ivCross = Interval.fromDateTimes(
              DateTime.fromMillis(0, { zone }),
              DateTime.fromMillis(501, { zone })
            );
            expect(ivCross.count("seconds")).toBe(2);
            expect(ivCross.hasSame("seconds")).toBe(false);

            const ivAfter = Interval.fromDateTimes(
              DateTime.fromMillis(500, { zone }),
              DateTime.fromMillis(1000, { zone })
            );
            expect(ivAfter.count("seconds")).toBe(1);
            expect(ivAfter.hasSame("seconds")).toBe(true);
          }

          // Custom universal zone with constant +500ms offset crosses local second boundary at ts = 500
          const halfSecZone = new HalfSecondUniversalZone();
          const ivHalfSec = Interval.fromDateTimes(
            DateTime.fromMillis(0, { zone: halfSecZone }),
            DateTime.fromMillis(1000, { zone: halfSecZone })
          );
          expect(ivHalfSec.count("seconds")).toBe(2);
          expect(ivHalfSec.hasSame("seconds")).toBe(false);
        });
      });
    });
  }
});
