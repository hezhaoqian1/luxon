/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.resetCaches();
  }
}

describe("Interval#count, DateTime#toRelativeCalendar, and DateTime#hasSame DST & locale accuracy", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("Interval#count accurately counts midnight spring-forward days/months and preserves weekSettings", () => {
        withFrozenNow(nowTs, () => {
          // America/Sao_Paulo 2018-11-04 springs forward 00:00 -> 01:00 (23h day)
          const spStart = DateTime.fromISO("2018-11-04T00:00:00[America/Sao_Paulo]", {
            setZone: true,
          }).startOf("day");
          const spEnd = DateTime.fromISO("2018-11-05T00:00:00[America/Sao_Paulo]", {
            setZone: true,
          }).startOf("day");
          expect(Interval.fromDateTimes(spStart, spEnd).count("days")).toBe(1);

          // America/Asuncion 2023-10-01 springs forward 00:00 -> 01:00 (short October)
          const asuStart = DateTime.fromISO("2023-10-01T00:00:00[America/Asuncion]", {
            setZone: true,
          }).startOf("month");
          const asuEnd = DateTime.fromISO("2023-11-01T00:00:00[America/Asuncion]", {
            setZone: true,
          }).startOf("month");
          expect(Interval.fromDateTimes(asuStart, asuEnd).count("months")).toBe(1);

          // useLocaleWeeks: true preserves start's custom weekSettings when aligning end
          const wsStart = DateTime.utc(2024, 5, 14).reconfigure({
            locale: "en-US",
            weekSettings: { firstDay: 3, minimalDays: 4, weekend: [6, 7] }, // Wednesday-start week
          });
          const wsEnd = DateTime.utc(2024, 5, 16); // Thursday -> next Wed-based week
          expect(
            Interval.fromDateTimes(wsStart, wsEnd).count("week", {
              useLocaleWeeks: true,
            })
          ).toBe(2);

          // Cross-zone endpoints (+14:00 -> -11:00, valid 1h interval): Commit #18 projects end into start.zone
          const czStart = DateTime.fromISO("2024-01-02T00:00:00+14:00", { setZone: true });
          const czEnd = DateTime.fromISO("2024-01-01T00:00:00-11:00", { setZone: true });
          expect(Interval.fromDateTimes(czStart, czEnd).count("days")).toBe(1);
        });
      });

      test("DateTime#toRelativeCalendar returns 'tomorrow'/'yesterday' across midnight spring-forward days", () => {
        withFrozenNow(nowTs, () => {
          // America/Sao_Paulo 2018-11-04 (23h midnight spring-forward day)
          const spNov4 = DateTime.fromISO("2018-11-04T12:00:00[America/Sao_Paulo]", {
            setZone: true,
            locale: "en-US",
          });
          const spNov5 = DateTime.fromISO("2018-11-05T12:00:00[America/Sao_Paulo]", {
            setZone: true,
            locale: "en-US",
          });
          expect(spNov5.toRelativeCalendar({ base: spNov4 })).toBe("tomorrow");
          expect(spNov4.toRelativeCalendar({ base: spNov5 })).toBe("yesterday");

          // America/Havana 2025-03-09 (23h midnight spring-forward day)
          const havMar9 = DateTime.fromISO("2025-03-09T12:00:00[America/Havana]", {
            setZone: true,
            locale: "en-US",
          });
          const havMar10 = DateTime.fromISO("2025-03-10T12:00:00[America/Havana]", {
            setZone: true,
            locale: "en-US",
          });
          expect(havMar10.toRelativeCalendar({ base: havMar9 })).toBe("tomorrow");
          expect(havMar9.toRelativeCalendar({ base: havMar10 })).toBe("yesterday");

          // Cross-zone endpoints (+14:00 -> -11:00, +24h later): evaluated in receiver zone UTC-11,
          // czBase is 2023-12-31T23:00-11:00 and czTarget is 2024-01-01T23:00-11:00 ("tomorrow")
          const czBase = DateTime.fromISO("2024-01-02T00:00:00+14:00", {
            setZone: true,
            locale: "en-US",
          });
          const czTarget = DateTime.fromISO("2024-01-01T23:00:00-11:00", {
            setZone: true,
            locale: "en-US",
          });
          expect(czTarget.toRelativeCalendar({ base: czBase, unit: "days" })).toBe("tomorrow");
        });
      });

      test("DateTime#hasSame is reflexive and symmetric on DST transitions while preserving #584 and useLocaleWeeks contracts", () => {
        withFrozenNow(nowTs, () => {
          // Australia/Lord_Howe 30-min fall-back fold (01:59+11 -> 01:30+10:30)
          const lhEarly = DateTime.fromISO("2023-04-02T01:15:00+11:00[Australia/Lord_Howe]", {
            setZone: true,
          });
          const lhLate = DateTime.fromISO("2023-04-02T01:45:00+10:30[Australia/Lord_Howe]", {
            setZone: true,
          });
          // Same-zone sub-day units distinguish DST fold offsets (matching upstream f427515);
          // calendar units (day/month/year) remain true and symmetric across the fold.
          expect(lhEarly.hasSame(lhEarly, "hour")).toBe(true);
          expect(lhLate.hasSame(lhLate, "hour")).toBe(true);
          expect(lhEarly.hasSame(lhLate, "hour")).toBe(false);
          expect(lhLate.hasSame(lhEarly, "hour")).toBe(false);
          for (const unit of ["day", "month", "year"]) {
            expect(lhEarly.hasSame(lhEarly, unit)).toBe(true);
            expect(lhLate.hasSame(lhLate, unit)).toBe(true);
            expect(lhEarly.hasSame(lhLate, unit)).toBe(true);
            expect(lhLate.hasSame(lhEarly, unit)).toBe(true);
          }

          // America/Havana midnight fold boundary (2020-10-31 vs 2020-11-01)
          const havOct31 = DateTime.fromISO("2020-10-31T23:30:00-04:00[America/Havana]", {
            setZone: true,
          });
          const havNov1First = DateTime.fromISO("2020-11-01T00:30:00-04:00[America/Havana]", {
            setZone: true,
          });
          const havNov1Second = DateTime.fromISO("2020-11-01T00:30:00-05:00[America/Havana]", {
            setZone: true,
          });
          expect(havOct31.hasSame(havOct31, "day")).toBe(true);
          expect(havOct31.hasSame(havNov1First, "day")).toBe(false);
          expect(havNov1First.hasSame(havOct31, "day")).toBe(false);
          expect(havOct31.hasSame(havNov1First, "month")).toBe(false);
          expect(havNov1First.hasSame(havOct31, "month")).toBe(false);
          expect(havNov1First.hasSame(havNov1Second, "hour")).toBe(false);
          expect(havNov1Second.hasSame(havNov1First, "hour")).toBe(false);
          expect(havNov1First.hasSame(havNov1Second, "day")).toBe(true);
          expect(havNov1Second.hasSame(havNov1First, "day")).toBe(true);

          // Guardrail #584: cross-zone hasSame compares local wall clock ignoring offset
          const helsinki = DateTime.fromISO("2019-10-01T12:00:00[Europe/Helsinki]", {
            setZone: true,
          });
          const chicago = DateTime.fromISO("2019-10-01T12:00:00[America/Chicago]", {
            setZone: true,
          });
          for (const unit of ["day", "hour", "second", "millisecond"]) {
            expect(helsinki.hasSame(chicago, unit)).toBe(true);
            expect(chicago.hasSame(helsinki, unit)).toBe(true);
          }

          // Guardrail localeWeek.test.js:61-66: useLocaleWeeks uses ONLY this.loc (not other's locale)
          const enSun = DateTime.fromISO("2023-06-11T03:00:00Z", {
            setZone: true,
            locale: "en-US",
          });
          const deWed = DateTime.fromISO("2023-06-14T03:00:00Z", {
            setZone: true,
            locale: "de-DE",
          });
          expect(enSun.hasSame(deWed, "week", { useLocaleWeeks: true })).toBe(true);
          expect(deWed.hasSame(enSun, "week", { useLocaleWeeks: true })).toBe(false);

          // Additional boundary checks: quarter, cross-year ISO week, Invalid DateTime, and InvalidUnitError
          expect(DateTime.utc(2024, 1, 1).hasSame(DateTime.utc(2024, 3, 31), "quarter")).toBe(true);
          expect(DateTime.utc(2024, 3, 31).hasSame(DateTime.utc(2024, 4, 1), "quarter")).toBe(
            false
          );
          expect(DateTime.utc(2020, 12, 31).hasSame(DateTime.utc(2021, 1, 1), "week")).toBe(true);
          expect(DateTime.invalid("bad").hasSame(enSun, "day")).toBe(false);
          expect(enSun.hasSame(DateTime.invalid("bad"), "day")).toBe(false);
          expect(() => enSun.hasSame(deWed, "bogus")).toThrow();
        });
      });
    });
  }
});
