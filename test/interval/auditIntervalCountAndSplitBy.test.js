/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import { InvalidArgumentError } from "../../src/errors";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_DATE = 8_640_000_000_000_000;
const YEAR365_MS = 365 * DAY_MS;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.throwOnInvalid = oldThrow;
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

describe("Audit Commit B: Interval#count multi-century monotonicity, backward day jumps, and splitBy MAX_DATE clamping", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval#count('hours') stays strictly monotonic with exact increments across 199y/200y/201y/250y/600y (Australia/Lord_Howe & Pacific/Chatham)", () => {
        withFrozenNow(nowTs, () => {
          for (const [zone, expectedYearlyDelta] of [
            ["Australia/Lord_Howe", 365 * 24 + 1],
            ["Pacific/Chatham", 365 * 24 + 2],
          ]) {
            const start = DateTime.fromISO("2090-06-15T12:00:00", { zone });
            const endAt = (ms) => DateTime.fromMillis(start.toMillis() + ms, { zone });

            const c199 = Interval.fromDateTimes(start, endAt(199 * YEAR365_MS)).count("hours");
            const c200m1h = Interval.fromDateTimes(start, endAt(200 * YEAR365_MS - HOUR_MS)).count(
              "hours"
            );
            const c200 = Interval.fromDateTimes(start, endAt(200 * YEAR365_MS)).count("hours");
            const c200p1h = Interval.fromDateTimes(start, endAt(200 * YEAR365_MS + HOUR_MS)).count(
              "hours"
            );
            const c200p2d = Interval.fromDateTimes(
              start,
              endAt(200 * YEAR365_MS + 2 * DAY_MS)
            ).count("hours");
            const c201 = Interval.fromDateTimes(start, endAt(201 * YEAR365_MS)).count("hours");
            const c250 = Interval.fromDateTimes(start, endAt(250 * YEAR365_MS)).count("hours");
            const c600 = Interval.fromDateTimes(start, endAt(600 * YEAR365_MS)).count("hours");

            expect(c200m1h).toBeGreaterThan(c199);
            expect(c200 - c200m1h).toBe(1);
            // Crossing the 200-year mark by +1h must advance by exactly +1 (never drop by -199h/-399h)
            expect(c200p1h - c200).toBe(1);
            expect(c200p2d - c200).toBe(48);
            expect(c200 - c199).toBe(expectedYearlyDelta);
            expect(c201 - c200).toBe(expectedYearlyDelta);
            expect(c250 - c200).toBe(50 * expectedYearlyDelta);
            expect(c600).toBeGreaterThan(c250);

            // Exact piecewise additivity across non-transition :00 boundaries (2090 -> 2290 -> 2690)
            const mid = DateTime.fromISO("2290-06-15T12:00:00", { zone });
            const far = DateTime.fromISO("2690-06-15T12:00:00", { zone });
            expect(Interval.fromDateTimes(start, far).count("hours")).toBe(
              Interval.fromDateTimes(start, mid).count("hours") +
                Interval.fromDateTimes(mid, far).count("hours")
            );
          }

          // Historical pre-1840 start across 200y boundary (Australia/Lord_Howe & Pacific/Apia)
          for (const zone of ["Australia/Lord_Howe", "Pacific/Apia"]) {
            const start = DateTime.fromISO("1824-06-15T12:00:00", { zone });
            const baseEndMs = start.toMillis() + 200 * YEAR365_MS;
            const cAt = Interval.fromDateTimes(
              start,
              DateTime.fromMillis(baseEndMs, { zone })
            ).count("hours");
            const cAfter1h = Interval.fromDateTimes(
              start,
              DateTime.fromMillis(baseEndMs + HOUR_MS, { zone })
            ).count("hours");
            expect(cAfter1h - cAt).toBe(1);
          }
        });
      });

      test("Interval#count('hours') stays monotonic and additive across Africa/Casablanca (2050/2087/2100), Asia/Gaza (2075/2100), and 1840 LMT historical boundaries", () => {
        withFrozenNow(nowTs, () => {
          // Far-future Ramadan/horizon anchors (2050, 2075, 2085, 2087, 2100, 2400)
          const horizonChains = [
            [
              "Africa/Casablanca",
              [
                "2045-06-15T12:00:00",
                "2050-06-15T12:00:00",
                "2085-06-15T12:00:00",
                "2087-06-15T12:00:00",
                "2100-06-15T12:00:00",
                "2400-06-15T12:00:00",
              ],
            ],
            [
              "Asia/Gaza",
              [
                "2045-06-15T12:00:00",
                "2050-06-15T12:00:00",
                "2075-06-15T12:00:00",
                "2100-06-15T12:00:00",
                "2400-06-15T12:00:00",
              ],
            ],
          ];

          for (const [zone, isos] of horizonChains) {
            const pts = isos.map((iso) => DateTime.fromISO(iso, { zone }));
            const s = pts[0];
            let prevCount = 0;
            let segmentSum = 0;
            for (let i = 1; i < pts.length; i++) {
              const cumulative = Interval.fromDateTimes(s, pts[i]).count("hours");
              const segment = Interval.fromDateTimes(pts[i - 1], pts[i]).count("hours");
              segmentSum += segment;
              expect(cumulative).toBeGreaterThan(prevCount);
              expect(cumulative).toBe(segmentSum);
              prevCount = cumulative;
            }
          }

          // 1840 LMT historical rule boundary + 2100 periodic horizon (America/New_York & Europe/London)
          for (const zone of ["America/New_York", "Europe/London"]) {
            const p1830 = DateTime.fromISO("1830-06-15T12:00:00", { zone });
            const p1839 = DateTime.fromISO("1839-06-15T12:00:00", { zone });
            const p1850 = DateTime.fromISO("1850-06-15T12:00:00", { zone });
            const p2105 = DateTime.fromISO("2105-06-15T12:00:00", { zone });
            const p2400 = DateTime.fromISO("2400-06-15T12:00:00", { zone });

            const c1830To1850 = Interval.fromDateTimes(p1830, p1850).count("hours");
            const c1830To2105 = Interval.fromDateTimes(p1830, p2105).count("hours");
            const c1830To2400 = Interval.fromDateTimes(p1830, p2400).count("hours");
            const c2105To2400 = Interval.fromDateTimes(p2105, p2400).count("hours");
            const c1830To1839 = Interval.fromDateTimes(p1830, p1839).count("hours");
            const c1839To2105 = Interval.fromDateTimes(p1839, p2105).count("hours");

            expect(c1830To2105).toBeGreaterThan(c1830To1850);
            expect(c1830To2400).toBe(c1830To2105 + c2105To2400);
            // Exact additivity across the 1830 -> 1839 -> 2105 pre-1840 LMT boundary
            expect(c1830To2105).toBe(c1830To1839 + c1839To2105);
          }
        });
      });

      test("Interval#count handles 00:01 AM fall-backs (Moncton 5m vs 65m monotonicity, St_Johns, Goose_Bay) and 1867 Alaska dateline jump", () => {
        withFrozenNow(nowTs, () => {
          // 1. America/Moncton 1995-10-29 & 2006-10-29 00:01 fall-backs:
          //    5m ends on Oct 28 (d2 < d1); 65m ends back on Oct 29 (d2 === d1) after visiting Oct 28.
          //    Both MUST return 2 (monotonicity forbids naive Math.abs(d2 - d1) + 1 which would drop 2 -> 1!).
          for (const preIso of ["1995-10-29T00:00:30-03:00", "2006-10-29T00:00:30-03:00"]) {
            const start = DateTime.fromISO(preIso, { zone: "America/Moncton" });
            const iv5m = Interval.fromDateTimes(start, start.plus({ minutes: 5 }));
            const iv65m = Interval.fromDateTimes(start, start.plus({ minutes: 65 }));
            expect(iv5m.count("days")).toBe(2);
            expect(iv65m.count("days")).toBe(2);
            expect(iv65m.count("days")).toBeGreaterThanOrEqual(iv5m.count("days"));
            expect(iv5m.count("weeks")).toBe(1);
            expect(iv65m.count("weeks")).toBe(1);
            expect(iv5m.count("months")).toBe(1);
            expect(iv65m.count("months")).toBe(1);
            expect(iv5m.count("years")).toBe(1);
            expect(iv65m.count("years")).toBe(1);
          }

          // Interval starting & ending on Oct 28 while passing through Oct 29 00:00:00..00:00:59.999-03:00
          const monctonOct28Wrap = Interval.fromDateTimes(
            DateTime.fromISO("1995-10-28T23:30:00-03:00", { zone: "America/Moncton" }),
            DateTime.fromISO("1995-10-28T23:30:00-04:00", { zone: "America/Moncton" })
          );
          expect(monctonOct28Wrap.count("days")).toBe(2);

          // 2. America/Goose_Bay 2006-10-29 00:01 fall-back (5m vs 65m)
          const gbStart = DateTime.fromISO("2006-10-29T00:00:30-03:00", {
            zone: "America/Goose_Bay",
          });
          expect(Interval.fromDateTimes(gbStart, gbStart.plus({ minutes: 5 })).count("days")).toBe(
            2
          );
          expect(Interval.fromDateTimes(gbStart, gbStart.plus({ minutes: 65 })).count("days")).toBe(
            2
          );

          // 3. America/St_Johns 1988-10-30 2-hour 00:01 fall-back (5m vs 125m)
          const sj1988 = DateTime.fromISO("1988-10-30T00:00:30-01:30", {
            zone: "America/St_Johns",
          });
          expect(Interval.fromDateTimes(sj1988, sj1988.plus({ minutes: 5 })).count("days")).toBe(2);
          expect(Interval.fromDateTimes(sj1988, sj1988.plus({ minutes: 125 })).count("days")).toBe(
            2
          );

          // 4. America/St_Johns 2009-11-01 00:01 fall-back crossing month & en-US Sunday-start week boundary
          const sj2009 = DateTime.fromISO("2009-11-01T00:00:30-02:30", {
            zone: "America/St_Johns",
            locale: "en-US",
          });
          for (const mins of [5, 65]) {
            const iv = Interval.fromDateTimes(sj2009, sj2009.plus({ minutes: mins }));
            expect(iv.count("days")).toBe(2);
            expect(iv.count("months")).toBe(2);
            expect(iv.count("weeks")).toBe(1); // ISO Monday-start: Sat Oct 31 & Sun Nov 1 share week
            expect(iv.count("weeks", { useLocaleWeeks: true })).toBe(2); // en-US Sunday-start splits Sat/Sun
            expect(iv.count("quarters")).toBe(1);
            expect(iv.count("years")).toBe(1);
          }

          // 5. America/Anchorage 1867-10-18 24h backward dateline jump (1867-10-19 +14:00 -> 1867-10-18 -10:00)
          const anchStart = DateTime.fromMillis(Date.UTC(1867, 9, 19, 0, 1, 37), {
            zone: "America/Anchorage",
            locale: "en-US",
          }).reconfigure({ weekSettings: { firstDay: 6, minimalDays: 4, weekend: [6, 7] } });
          const anch1h = Interval.fromDateTimes(anchStart, anchStart.plus({ hours: 1 }));
          const anch25h = Interval.fromDateTimes(anchStart, anchStart.plus({ hours: 25 }));
          for (const iv of [anch1h, anch25h]) {
            expect(iv.isValid).toBe(true);
            expect(iv.isEmpty()).toBe(false);
            expect(iv.count("days")).toBe(2);
            expect(iv.count("weeks")).toBe(1); // Fri Oct 18 & Sat Oct 19 share ISO week
            expect(iv.count("weeks", { useLocaleWeeks: true })).toBe(2); // firstDay=6 splits Fri/Sat
            expect(iv.count("months")).toBe(1);
            expect(iv.count("quarters")).toBe(1);
            expect(iv.count("years")).toBe(1);
          }
          expect(anch25h.count("hours")).toBeGreaterThan(anch1h.count("hours"));
        });
      });

      test("Interval#splitBy clamps positive MAX_DATE overflow, rejects negative mixed overflow, and guards Infinity/NaN", () => {
        withFrozenNow(nowTs, () => {
          const iv10d = Interval.fromDateTimes(
            DateTime.fromMillis(MAX_DATE - 10 * DAY_MS, { zone: "UTC" }),
            DateTime.fromMillis(MAX_DATE, { zone: "UTC" })
          );
          const iv36h = Interval.fromDateTimes(
            DateTime.fromMillis(MAX_DATE - 36 * HOUR_MS, { zone: "UTC" }),
            DateTime.fromMillis(MAX_DATE, { zone: "UTC" })
          );
          const iv1d = Interval.fromDateTimes(DateTime.utc(2024, 1, 1), DateTime.utc(2024, 1, 2));
          const ivNegMax = Interval.fromDateTimes(
            DateTime.fromMillis(-MAX_DATE, { zone: "UTC" }),
            DateTime.fromMillis(-MAX_DATE + 10 * DAY_MS, { zone: "UTC" })
          );

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              // 1. Pure positive duration near MAX_DATE clamps final tail [s, this.e)
              const parts10d = iv10d.splitBy({ days: 3 });
              expect(parts10d).toHaveLength(4);
              expect(parts10d[0].start.toMillis()).toBe(MAX_DATE - 10 * DAY_MS);
              expect(parts10d[3].end.toMillis()).toBe(MAX_DATE);
              for (let i = 1; i < parts10d.length; i++) {
                expect(parts10d[i].start.toMillis()).toBe(parts10d[i - 1].end.toMillis());
              }
              expect(parts10d.map((p) => p.length("days"))).toEqual([3, 3, 3, 1]);

              const parts36h = iv36h.splitBy({ days: 1 });
              expect(parts36h).toHaveLength(2);
              expect(parts36h[0].start.toMillis()).toBe(MAX_DATE - 36 * HOUR_MS);
              expect(parts36h[0].end.toMillis()).toBe(MAX_DATE - 12 * HOUR_MS);
              expect(parts36h[1].start.toMillis()).toBe(MAX_DATE - 12 * HOUR_MS);
              expect(parts36h[1].end.toMillis()).toBe(MAX_DATE);

              const partsHugeYears = iv1d.splitBy({ years: 500_000 });
              expect(partsHugeYears).toHaveLength(1);
              expect(partsHugeYears[0].equals(iv1d)).toBe(true);

              const partsHugeMs = iv1d.splitBy({ milliseconds: 1e308 });
              expect(partsHugeMs).toHaveLength(1);
              expect(partsHugeMs[0].equals(iv1d)).toBe(true);

              // 2. Mixed-sign duration: positive overflow clamps to [s, this.e); negative overflow returns []
              const partsMixedPos = iv10d.splitBy({ days: 15, hours: -12 });
              expect(partsMixedPos).toHaveLength(1);
              expect(partsMixedPos[0].equals(iv10d)).toBe(true);

              const partsMixedHugePos = iv1d.splitBy({ years: 500_000, days: -1 });
              expect(partsMixedHugePos).toHaveLength(1);
              expect(partsMixedHugePos[0].equals(iv1d)).toBe(true);

              // Net as('milliseconds') === +1d > 0, yet calendar step underflows -MAX_DATE due to leap years -> []
              expect(ivNegMax.splitBy({ years: -1_000_000, days: 365_000_001 })).toEqual([]);

              // Backwards mixed-calendar steps still return []
              expect(
                Interval.fromDateTimes(DateTime.utc(2024, 1, 31), DateTime.utc(2024, 5, 1)).splitBy(
                  { months: 1, days: -29 }
                )
              ).toEqual([]);
              expect(
                Interval.fromDateTimes(DateTime.utc(2023, 2, 1), DateTime.utc(2023, 3, 1)).splitBy({
                  months: 1,
                  days: -29,
                })
              ).toEqual([]);

              // 3. Overflowed Infinity/NaN Duration objects return [] safely; raw Infinity/NaN throw InvalidArgumentError
              const infDur = Duration.fromObject({ milliseconds: 1e308 }).plus({
                milliseconds: 1e308,
              });
              expect(iv1d.splitBy(infDur)).toEqual([]);
              expect(iv1d.splitBy(Duration.fromObject({ years: 1e308 }))).toEqual([]);

              for (const bad of [
                Infinity,
                -Infinity,
                NaN,
                { hours: Infinity },
                { hours: -Infinity },
                { hours: NaN },
              ]) {
                expect(() => iv1d.splitBy(bad)).toThrow(InvalidArgumentError);
              }
            });
          }
        });
      });

      test("Settings.resetCaches() preserves bit-exact Interval#count consistency across long-span cache rebuilds", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            [
              "Australia/Lord_Howe",
              "hours",
              DateTime.fromISO("2090-06-15T12:00:00", { zone: "Australia/Lord_Howe" }),
              DateTime.fromISO("2690-06-15T12:00:00", { zone: "Australia/Lord_Howe" }),
            ],
            [
              "Pacific/Chatham",
              "hours",
              DateTime.fromISO("2090-06-15T12:00:00", { zone: "Pacific/Chatham" }),
              DateTime.fromISO("2690-06-15T12:00:00", { zone: "Pacific/Chatham" }),
            ],
            [
              "America/New_York",
              "hours",
              DateTime.fromISO("1839-06-15T12:00:00", { zone: "America/New_York" }),
              DateTime.fromISO("2400-06-15T12:00:00", { zone: "America/New_York" }),
            ],
          ];

          // Cold pass
          const cold = cases.map(([, unit, s, e]) => Interval.fromDateTimes(s, e).count(unit));
          // Warm pass (cache hit)
          const warm = cases.map(([, unit, s, e]) => Interval.fromDateTimes(s, e).count(unit));
          expect(warm).toEqual(cold);

          // Clear all Luxon caches (including Interval periodic cache) and re-evaluate cold + warm
          Settings.resetCaches();
          const postResetCold = cases.map(([, unit, s, e]) =>
            Interval.fromDateTimes(s, e).count(unit)
          );
          const postResetWarm = cases.map(([, unit, s, e]) =>
            Interval.fromDateTimes(s, e).count(unit)
          );
          expect(postResetCold).toEqual(cold);
          expect(postResetWarm).toEqual(cold);
        });
      });
    });
  }
});
