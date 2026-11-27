/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

const ALL_UNITS = [
  "years",
  "quarters",
  "months",
  "weeks",
  "days",
  "hours",
  "minutes",
  "seconds",
  "milliseconds",
];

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

describe("Interval#count accuracy, monotonicity, empty/cross-zone, DST & historical offsets", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("empty intervals [t, t) consistently return 0 across all units while still validating bogus units", () => {
        withFrozenNow(nowTs, () => {
          const boundary = DateTime.utc(2024, 5, 1, 0, 0, 0, 0);
          const midUnit = DateTime.utc(2024, 5, 1, 12, 30, 45, 500);
          const dstMid = DateTime.fromISO("2024-11-03T01:30:00-05:00", {
            zone: "America/New_York",
          });

          for (const pt of [boundary, midUnit, dstMid]) {
            const empty = Interval.fromDateTimes(pt, pt);
            expect(empty.isEmpty()).toBe(true);
            for (const unit of ALL_UNITS) {
              expect(empty.count(unit)).toBe(0);
            }
            expect(empty.count("weeks", { useLocaleWeeks: true })).toBe(0);
          }

          // Empty valid interval still validates unit name (throws InvalidUnitError)
          const empty = Interval.fromDateTimes(boundary, boundary);
          let caught = null;
          try {
            empty.count("bogus");
          } catch (err) {
            caught = err;
          }
          expect(caught).not.toBeNull();
          expect(caught.constructor.name).toBe("InvalidUnitError");

          // Invalid interval short-circuits and returns NaN even for bogus unit
          expect(Number.isNaN(Interval.invalid("bad").count("bogus"))).toBe(true);
        });
      });

      test("cross-zone intervals align end into start.zone and return positive counts across all units", () => {
        withFrozenNow(nowTs, () => {
          // 30-minute positive interval where end's local date (June 1) < start's local date (June 2)
          const kiritimatiToNiue = Interval.fromDateTimes(
            DateTime.fromISO("2024-06-02T00:30:00+14:00", { zone: "Pacific/Kiritimati" }), // 2024-06-01T10:30Z
            DateTime.fromISO("2024-06-01T00:00:00-11:00", { zone: "Pacific/Niue" }) // 2024-06-01T11:00Z
          );
          expect(kiritimatiToNiue.length("minutes")).toBe(30);
          expect(kiritimatiToNiue.count("years")).toBe(1);
          expect(kiritimatiToNiue.count("quarters")).toBe(1);
          expect(kiritimatiToNiue.count("months")).toBe(1);
          expect(kiritimatiToNiue.count("weeks")).toBe(1);
          expect(kiritimatiToNiue.count("days")).toBe(1);
          expect(kiritimatiToNiue.count("hours")).toBe(1);
          expect(kiritimatiToNiue.count("minutes")).toBe(30);
          expect(kiritimatiToNiue.count("seconds")).toBe(1800);
          expect(kiritimatiToNiue.count("milliseconds")).toBe(1800000);

          // Asia/Tokyo -> America/Los_Angeles (2-hour positive span crossing midnight in LA vs afternoon in Tokyo)
          const tokyoToLa = Interval.fromDateTimes(
            DateTime.fromISO("2024-07-02T14:00:00+09:00", { zone: "Asia/Tokyo" }), // 2024-07-02T05:00Z
            DateTime.fromISO("2024-07-02T00:00:00-07:00", { zone: "America/Los_Angeles" }) // 2024-07-02T07:00Z
          );
          expect(tokyoToLa.count("days")).toBe(1);
          expect(tokyoToLa.count("hours")).toBe(2);

          // Year boundary cross-zone: Tokyo 2025-01-01 01:00+09 -> UTC 2024-12-31 18:00Z (2h later -> 03:00+09)
          const tokyoNewYear = Interval.fromDateTimes(
            DateTime.fromISO("2025-01-01T01:00:00+09:00", { zone: "Asia/Tokyo" }),
            DateTime.fromISO("2024-12-31T18:00:00Z", { zone: "UTC" })
          );
          expect(tokyoNewYear.count("years")).toBe(1);
          expect(tokyoNewYear.count("months")).toBe(1);
          expect(tokyoNewYear.count("days")).toBe(1);
          expect(tokyoNewYear.count("hours")).toBe(2);
        });
      });

      test("MAX_DATE positive-offset cross-zone (UTC+14 / Pacific/Kiritimati -> UTC) does not throw under Settings.throwOnInvalid=true", () => {
        withFrozenNow(nowTs, () => {
          const MAX_DATE = 8_640_000_000_000_000;
          const oldThrow = Settings.throwOnInvalid;
          try {
            Settings.throwOnInvalid = true;
            for (const zone of ["UTC+14", "Pacific/Kiritimati"]) {
              // start = +275760-09-12T23:00+14:00 (MAX_DATE - 15h), end = +275760-09-13T00:00Z (MAX_DATE)
              // Projecting end directly via end.setZone(zone) would overflow MAX_DATE (+14h > MAX_DATE)
              const start = DateTime.fromMillis(MAX_DATE - 15 * 3600_000, { zone });
              const end = DateTime.fromMillis(MAX_DATE, { zone: "UTC" });
              const iv = Interval.fromDateTimes(start, end);
              expect(iv.isValid).toBe(true);
              expect(iv.count("years")).toBe(1);
              expect(iv.count("months")).toBe(1);
              expect(iv.count("days")).toBe(2);
              expect(iv.count("hours")).toBe(15);
              expect(iv.count("minutes")).toBe(900);
              expect(iv.count("seconds")).toBe(54000);
              expect(iv.count("milliseconds")).toBe(54000000);

              // > 5-day span ending at MAX_DATE (first 5-day probe lands in MAX_DATE - 6h overflow band)
              const multiStepStart = DateTime.fromMillis(MAX_DATE - 5 * 86400_000 - 6 * 3600_000, {
                zone,
              });
              const multiStepIv = Interval.fromDateTimes(multiStepStart, end);
              expect(multiStepIv.isValid).toBe(true);
              expect(multiStepIv.count("hours")).toBe(126);
              expect(multiStepIv.count("days")).toBe(6);
            }
          } finally {
            Settings.throwOnInvalid = oldThrow;
          }
        });
      });

      test("floating-point and negative sub-millisecond intervals count touched unit ticks consistently", () => {
        withFrozenNow(nowTs, () => {
          // [100.2, 100.8) lies entirely inside millisecond tick 100 => every unit counts 1
          const insideMs = Interval.fromDateTimes(
            DateTime.fromMillis(100.2, { zone: "UTC" }),
            DateTime.fromMillis(100.8, { zone: "UTC" })
          );
          for (const unit of ALL_UNITS) {
            expect(insideMs.count(unit)).toBe(1);
          }

          // [-0.5, 0.5) straddles epoch 0 (1969-12-31T23:59:59.999Z -> 1970-01-01T00:00:00.000Z)
          // Note: Wed 1969-12-31 and Thu 1970-01-01 share ISO week 1970-W01 (weeks === 1); all other units === 2
          const crossEpoch = Interval.fromDateTimes(
            DateTime.fromMillis(-0.5, { zone: "UTC" }),
            DateTime.fromMillis(0.5, { zone: "UTC" })
          );
          for (const unit of [
            "years",
            "quarters",
            "months",
            "days",
            "hours",
            "minutes",
            "seconds",
            "milliseconds",
          ]) {
            expect(crossEpoch.count(unit)).toBe(2);
          }
          expect(crossEpoch.count("weeks")).toBe(1);

          // Straddling ISO week boundary (Sun 1970-01-04 23:59:59.9995Z -> Mon 1970-01-05 00:00:00.0005Z)
          const sunMonMs = 4 * 86400_000;
          const crossWeek = Interval.fromDateTimes(
            DateTime.fromMillis(sunMonMs - 0.5, { zone: "UTC" }),
            DateTime.fromMillis(sunMonMs + 0.5, { zone: "UTC" })
          );
          expect(crossWeek.count("weeks")).toBe(2);
          expect(crossWeek.count("days")).toBe(2);
          expect(crossWeek.count("milliseconds")).toBe(2);
        });
      });

      test("Australia/Lord_Howe 30-min spring & fall transitions preserve subset monotonicity A ⊂ B => count(A) <= count(B)", () => {
        withFrozenNow(nowTs, () => {
          // Spring forward 2023-10-01 02:00+10:30 -> 02:30+11:00
          const innerSpring = Interval.fromDateTimes(
            DateTime.fromISO("2023-10-01T01:30:00+10:30", { zone: "Australia/Lord_Howe" }),
            DateTime.fromISO("2023-10-01T02:45:00+11:00", { zone: "Australia/Lord_Howe" })
          );
          const outerSpring = Interval.fromDateTimes(
            DateTime.fromISO("2023-10-01T01:00:00+10:30", { zone: "Australia/Lord_Howe" }),
            DateTime.fromISO("2023-10-01T03:00:00+11:00", { zone: "Australia/Lord_Howe" })
          );
          expect(outerSpring.engulfs(innerSpring)).toBe(true);
          expect(innerSpring.count("hours")).toBe(2);
          expect(outerSpring.count("hours")).toBe(2);
          expect(innerSpring.count("hours")).toBeLessThanOrEqual(outerSpring.count("hours"));

          // Fall back 2023-04-02 02:00+11:00 -> 01:30+10:30 (1.5h spanning two distinct hour-01 offset slots)
          const lhFall = Interval.fromDateTimes(
            DateTime.fromISO("2023-04-02T01:00:00+11:00", { zone: "Australia/Lord_Howe" }),
            DateTime.fromISO("2023-04-02T02:00:00+10:30", { zone: "Australia/Lord_Howe" })
          );
          expect(lhFall.count("hours")).toBe(2);
          expect(lhFall.count("minutes")).toBe(90);
        });
      });

      test("America/New_York and America/Havana fall-back folds accurately count repeated hours", () => {
        withFrozenNow(nowTs, () => {
          // America/New_York 2024-11-03 fall back 02:00-04 -> 01:00-05
          const nyCrossFold = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:00:00-04:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" })
          );
          expect(nyCrossFold.count("hours")).toBe(2);

          const nySecondFoldOnly = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T01:30:00-05:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T02:00:00-05:00", { zone: "America/New_York" })
          );
          expect(nySecondFoldOnly.count("hours")).toBe(1);

          const nyFull25hDay = Interval.fromDateTimes(
            DateTime.fromISO("2024-11-03T00:00:00-04:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-04T00:00:00-05:00", { zone: "America/New_York" })
          );
          expect(nyFull25hDay.count("hours")).toBe(25);
          expect(nyFull25hDay.count("days")).toBe(1);

          // America/Havana 2020-11-01 midnight fall back 01:00-04 -> 00:00-05
          const havCrossFold = Interval.fromDateTimes(
            DateTime.fromISO("2020-11-01T00:00:00-04:00", { zone: "America/Havana" }),
            DateTime.fromISO("2020-11-01T00:30:00-05:00", { zone: "America/Havana" })
          );
          expect(havCrossFold.count("hours")).toBe(2);

          const havSecondFoldOnly = Interval.fromDateTimes(
            DateTime.fromISO("2020-11-01T00:30:00-05:00", { zone: "America/Havana" }),
            DateTime.fromISO("2020-11-01T01:00:00-05:00", { zone: "America/Havana" })
          );
          expect(havSecondFoldOnly.count("hours")).toBe(1);

          const havFull25hDay = Interval.fromDateTimes(
            DateTime.fromISO("2020-11-01T00:00:00-04:00", { zone: "America/Havana" }),
            DateTime.fromISO("2020-11-02T00:00:00-05:00", { zone: "America/Havana" })
          );
          expect(havFull25hDay.count("hours")).toBe(25);
          expect(havFull25hDay.count("days")).toBe(1);
        });
      });

      test("America/Recife 167h A->B->A round-trip DST bubble (2000-10-08..2000-10-15) does not miss transitions", () => {
        withFrozenNow(nowTs, () => {
          // Both endpoints share offset -03:00 while enclosing a 167h (-02:00) DST window
          const recifeBubble = Interval.fromDateTimes(
            DateTime.fromISO("2000-10-07T23:00:00-03:00", { zone: "America/Recife" }),
            DateTime.fromISO("2000-10-14T23:30:00-03:00", { zone: "America/Recife" })
          );
          // 1h (Oct 7 23:xx -03) + 167h (Oct 8 01:xx..Oct 14 23:xx -02) + 1h (Oct 14 23:00..23:30 -03) = 169
          expect(recifeBubble.count("hours")).toBe(169);

          const recifeFull9d = Interval.fromDateTimes(
            DateTime.fromISO("2000-10-07T00:00:00-03:00", { zone: "America/Recife" }),
            DateTime.fromISO("2000-10-16T00:00:00-03:00", { zone: "America/Recife" })
          );
          expect(recifeFull9d.count("hours")).toBe(216);
          expect(recifeFull9d.count("days")).toBe(9);
        });
      });

      test("historical sub-minute offset transitions (Africa/Monrovia 1972, Asia/Riyadh 1947) count exact local slots", () => {
        withFrozenNow(nowTs, () => {
          // Africa/Monrovia 1972-01-07 00:44:30Z: -00:44:30 -> +00:00
          // Local clocks: 22:15:30..23:59:59 (-00:44:30) [2h, 105m] + 00:44:30..01:59:59 (+00:00) [2h, 76m]
          const monrovia = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1972, 0, 6, 23, 0, 0), { zone: "Africa/Monrovia" }),
            DateTime.fromMillis(Date.UTC(1972, 0, 7, 2, 0, 0), { zone: "Africa/Monrovia" })
          );
          expect(monrovia.count("hours")).toBe(4);
          expect(monrovia.count("minutes")).toBe(181);
          expect(monrovia.count("seconds")).toBe(10800);
          expect(monrovia.count("days")).toBe(2);

          // Asia/Riyadh 1947-03-13 20:53:08Z: +03:06:52 -> +03:00
          // Local clocks: 23:06:52..23:59:59 (+03:06:52) [1h, 54m] + 23:53:08..00:59:59 (+03:00) [2h, 67m]
          const riyadh = Interval.fromDateTimes(
            DateTime.fromMillis(Date.UTC(1947, 2, 13, 20, 0, 0), { zone: "Asia/Riyadh" }),
            DateTime.fromMillis(Date.UTC(1947, 2, 13, 22, 0, 0), { zone: "Asia/Riyadh" })
          );
          expect(riyadh.count("hours")).toBe(3);
          expect(riyadh.count("minutes")).toBe(121);
          expect(riyadh.count("seconds")).toBe(7200);
          expect(riyadh.count("days")).toBe(2);
        });
      });

      test("low years 0..99 (avoiding Date.UTC 1900-offset pitfall) and useLocaleWeeks (en-US vs en-GB)", () => {
        withFrozenNow(nowTs, () => {
          // Year 0000 is a leap year (2000 - 2000), Feb 28..Mar 1 = 2 days (Feb 28, Feb 29)
          const year0Leap = Interval.fromDateTimes(DateTime.utc(0, 2, 28), DateTime.utc(0, 3, 1));
          expect(year0Leap.count("days")).toBe(2);
          expect(year0Leap.count("hours")).toBe(48);
          expect(year0Leap.count("years")).toBe(1);

          // Year 0050 non-leap, Jan 1..Jan 3 = 2 days
          const year50 = Interval.fromDateTimes(DateTime.utc(50, 1, 1), DateTime.utc(50, 1, 3));
          expect(year50.count("days")).toBe(2);
          expect(year50.count("hours")).toBe(48);
          expect(year50.count("years")).toBe(1);

          // Year 0099 -> 0100 boundary: [12:00, 12:00) half-open spans 24 hours (12..23 + 00..11)
          const y99to100 = Interval.fromDateTimes(
            DateTime.utc(99, 12, 31, 12),
            DateTime.utc(100, 1, 1, 12)
          );
          expect(y99to100.count("years")).toBe(2);
          expect(y99to100.count("days")).toBe(2);
          expect(y99to100.count("hours")).toBe(24);
          expect(
            Interval.fromDateTimes(
              DateTime.utc(99, 12, 31, 12),
              DateTime.utc(100, 1, 1, 12, 0, 1)
            ).count("hours")
          ).toBe(25);

          // useLocaleWeeks: 2024-06-08 (Sat) -> 2024-06-09 (Sun) 12:00
          // en-US (Sunday-start): Sat is week 1, Sun is week 2 => count("weeks") === 2
          // en-GB (Monday-start): Sat & Sun are in the SAME Mon..Sun week => count("weeks") === 1
          const satUs = DateTime.utc(2024, 6, 8, 12).reconfigure({ locale: "en-US" });
          const sunGb = DateTime.utc(2024, 6, 9, 12).reconfigure({ locale: "en-GB" });
          expect(
            Interval.fromDateTimes(satUs, sunGb).count("weeks", { useLocaleWeeks: true })
          ).toBe(2);

          const satGb = DateTime.utc(2024, 6, 8, 12).reconfigure({ locale: "en-GB" });
          const sunUs = DateTime.utc(2024, 6, 9, 12).reconfigure({ locale: "en-US" });
          expect(
            Interval.fromDateTimes(satGb, sunUs).count("weeks", { useLocaleWeeks: true })
          ).toBe(1);
        });
      });
    });
  }
});
