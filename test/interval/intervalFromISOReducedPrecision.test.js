/* global test expect describe */

import { DateTime, Interval, Settings, Zone } from "../../src/luxon";

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenSettings(ts, fn) {
  const saved = {
    now: Settings.now,
    defaultZone: Settings.defaultZone,
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
    throwOnInvalid: Settings.throwOnInvalid,
    twoDigitCutoffYear: Settings.twoDigitCutoffYear,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.defaultNumberingSystem = null;
    Settings.defaultOutputCalendar = null;
    Settings.defaultWeekSettings = null;
    Settings.throwOnInvalid = false;
    Settings.twoDigitCutoffYear = 60;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.twoDigitCutoffYear = saved.twoDigitCutoffYear;
    Settings.resetCaches();
  }
}

describe("Interval.fromISO reduced-precision end inheritance across DST and offset boundaries", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("inherits start's calendar date across midnight and multi-hour DST fall-back folds", () => {
        withFrozenSettings(nowTs, () => {
          // America/Havana midnight fall-back: 2024-11-03 01:00-04:00 -> 00:00-05:00
          const havana = Interval.fromISO(
            "2024-11-03T00:30:00-04:00[America/Havana]/00:45:00-05:00",
            { setZone: true }
          );
          expect(havana.isValid).toBe(true);
          expect(havana.start.toISO({ extendedZone: true })).toBe(
            "2024-11-03T00:30:00.000-04:00[America/Havana]"
          );
          expect(havana.end.toISO()).toBe("2024-11-03T00:45:00.000-05:00");
          expect(havana.length("minutes")).toBe(75);

          // Same with leading T and with setZone: false (projected into UTC)
          const havanaT = Interval.fromISO(
            "2024-11-03T00:30:00-04:00[America/Havana]/T00:45:00-05:00",
            { setZone: true }
          );
          expect(havanaT.isValid).toBe(true);
          expect(havanaT.end.toISO()).toBe("2024-11-03T00:45:00.000-05:00");

          const havanaUtc = Interval.fromISO(
            "2024-11-03T00:30:00-04:00[America/Havana]/00:45:00-05:00",
            { zone: "UTC" }
          );
          expect(havanaUtc.isValid).toBe(true);
          expect(havanaUtc.start.toISO()).toBe("2024-11-03T04:30:00.000Z");
          expect(havanaUtc.end.toISO()).toBe("2024-11-03T05:45:00.000Z");

          // Antarctica/Casey 3-hour fall-back: 2019-03-17 03:00+11:00 -> 00:00+08:00
          const casey = Interval.fromISO(
            "2019-03-17T02:30:00+11:00[Antarctica/Casey]/00:30:00+08:00",
            { setZone: true }
          );
          expect(casey.isValid).toBe(true);
          expect(casey.start.toISO({ extendedZone: true })).toBe(
            "2019-03-17T02:30:00.000+11:00[Antarctica/Casey]"
          );
          expect(casey.end.toISO()).toBe("2019-03-17T00:30:00.000+08:00");
          expect(casey.length("minutes")).toBe(60);

          // America/Moncton 00:01 AM fall-back: 2006-10-29 00:01-03:00 -> 2006-10-28 23:01-04:00
          const moncton = Interval.fromISO(
            "2006-10-29T00:00:30-03:00[America/Moncton]/00:05:00-04:00",
            { setZone: true }
          );
          expect(moncton.isValid).toBe(true);
          expect(moncton.end.toISO()).toBe("2006-10-29T00:05:00.000-04:00");
          expect(moncton.length("seconds")).toBe(3870);

          // America/St_Johns 00:01 AM month-boundary fall-back (-02:30 -> -03:30)
          const stJohns = Interval.fromISO(
            "2009-11-01T00:00:30-02:30[America/St_Johns]/00:10:00-03:30",
            { setZone: true }
          );
          expect(stJohns.isValid).toBe(true);
          expect(stJohns.end.toISO()).toBe("2009-11-01T00:10:00.000-03:30");
          expect(stJohns.length("seconds")).toBe(4170);

          // Offset-only (no IANA bracket) fall-back & epoch-0 boundary
          const offsetOnly = Interval.fromISO("2024-11-03T00:30:00-04:00/00:45:00-05:00", {
            setZone: true,
          });
          expect(offsetOnly.isValid).toBe(true);
          expect(offsetOnly.end.toISO()).toBe("2024-11-03T00:45:00.000-05:00");

          const epoch0 = Interval.fromISO("1970-01-01T00:00:00Z/01:00:00-05:00", {
            setZone: true,
          });
          expect(epoch0.isValid).toBe(true);
          expect(epoch0.start.toMillis()).toBe(0);
          expect(epoch0.end.toISO()).toBe("1970-01-01T01:00:00.000-05:00");
          expect(epoch0.length("hours")).toBe(6);
        });
      });

      test("preserves same-zone DST fold disambiguation when end omits offset", () => {
        withFrozenSettings(nowTs, () => {
          const havanaFirstFold = Interval.fromISO(
            "2024-11-03T00:30:00-04:00[America/Havana]/00:45:00",
            { setZone: true }
          );
          expect(havanaFirstFold.isValid).toBe(true);
          expect(havanaFirstFold.end.toISO({ extendedZone: true })).toBe(
            "2024-11-03T00:45:00.000-04:00[America/Havana]"
          );
          expect(havanaFirstFold.length("minutes")).toBe(15);

          const havanaSecondFold = Interval.fromISO(
            "2024-11-03T00:30:00-05:00[America/Havana]/00:45:00",
            { setZone: true }
          );
          expect(havanaSecondFold.isValid).toBe(true);
          expect(havanaSecondFold.end.toISO({ extendedZone: true })).toBe(
            "2024-11-03T00:45:00.000-05:00[America/Havana]"
          );
          expect(havanaSecondFold.length("minutes")).toBe(15);

          const nySecondFold = Interval.fromISO(
            "2024-11-03T01:15:00-05:00[America/New_York]/01:45:00",
            { setZone: true }
          );
          expect(nySecondFold.isValid).toBe(true);
          expect(nySecondFold.end.toISO({ extendedZone: true })).toBe(
            "2024-11-03T01:45:00.000-05:00[America/New_York]"
          );
          expect(nySecondFold.length("minutes")).toBe(30);
        });
      });

      test("does not silently jump +24h, +1 month, or +1 year on late-night / month-end / year-end ends", () => {
        withFrozenSettings(nowTs, () => {
          // 2018-11-03T23:45:00-02:00 (01:45Z) is 45m before 2018-11-03T23:30:00-03:00 (02:30Z)
          const lateNight = Interval.fromISO("2018-11-03T23:30:00-03:00/23:45:00-02:00", {
            setZone: true,
          });
          expect(lateNight.isValid).toBe(false);
          expect(lateNight.invalidReason).toBe("end before start");
          expect(lateNight.invalidExplanation).toContain("end=2018-11-03T23:45:00.000-02:00");

          // Valid cross-midnight spring-forward in America/Sao_Paulo uses explicit day 04
          const saoPauloValid = Interval.fromISO("2018-11-03T23:30:00-03:00/04T01:15:00-02:00", {
            setZone: true,
          });
          expect(saoPauloValid.isValid).toBe(true);
          expect(saoPauloValid.end.toISO()).toBe("2018-11-04T01:15:00.000-02:00");
          expect(saoPauloValid.length("minutes")).toBe(45);

          // Month-end partial <DD>T<time>: must resolve to 2024-06-30 (end before start), NOT 2024-07-30
          const monthEnd = Interval.fromISO("2024-06-30T23:30:00-04:00/30T23:45:00+00:00", {
            setZone: true,
          });
          expect(monthEnd.isValid).toBe(false);
          expect(monthEnd.invalidReason).toBe("end before start");
          expect(monthEnd.invalidExplanation).toContain("end=2024-06-30T23:45:00.000Z");

          // Year-end partial <DD>T<time>: must resolve to 2024-12-31 (end before start), NOT 2025-01-31
          const yearEnd = Interval.fromISO("2024-12-31T23:30:00-04:00/31T23:45:00+00:00", {
            setZone: true,
          });
          expect(yearEnd.isValid).toBe(false);
          expect(yearEnd.invalidReason).toBe("end before start");
          expect(yearEnd.invalidExplanation).toContain("end=2024-12-31T23:45:00.000Z");

          // Same with setZone: false (must still inherit start's expressed calendar date, not UTC)
          const monthEndUtc = Interval.fromISO("2024-06-30T23:30:00-04:00/30T23:45:00+00:00", {
            zone: "UTC",
          });
          expect(monthEndUtc.isValid).toBe(false);
          expect(monthEndUtc.invalidReason).toBe("end before start");

          // Under throwOnInvalid, backwards reduced-precision end throws InvalidIntervalError
          Settings.throwOnInvalid = true;
          expect(() =>
            Interval.fromISO("2018-11-03T23:30:00-03:00/23:45:00-02:00", { setZone: true })
          ).toThrow(/Invalid Interval: end before start/);
        });
      });

      test("prevents silent -1 month / -1 year shrinkage and false invalidity on month/year/leap starts", () => {
        withFrozenSettings(nowTs, () => {
          // Month start: 2024-07-01T00:30+04:00 is 2024-06-30T20:30Z
          const monthStartDay2 = Interval.fromISO("2024-07-01T00:30:00+04:00/02T10:00:00+00:00", {
            setZone: true,
          });
          expect(monthStartDay2.isValid).toBe(true);
          expect(monthStartDay2.end.toISO()).toBe("2024-07-02T10:00:00.000Z");

          // Previously silently shrunk by 30 days to 2024-06-30T23:00:00Z!
          const monthStartDay30 = Interval.fromISO("2024-07-01T01:00:00+04:00/30T23:00:00+00:00", {
            setZone: true,
          });
          expect(monthStartDay30.isValid).toBe(true);
          expect(monthStartDay30.end.toISO()).toBe("2024-07-30T23:00:00.000Z");
          expect(monthStartDay30.length("hours")).toBe(29 * 24 + 26);

          // Previously rejected as unparsable (June 31 out of range)!
          const monthStartDay31 = Interval.fromISO("2024-07-01T00:30:00+04:00/31T10:00:00+00:00", {
            setZone: true,
          });
          expect(monthStartDay31.isValid).toBe(true);
          expect(monthStartDay31.end.toISO()).toBe("2024-07-31T10:00:00.000Z");

          // Year start: 2025-01-01T01:00+04:00 is 2024-12-31T21:00Z
          // Previously silently shrunk by 1 year to 2024-12-31T23:00:00Z!
          const yearStartDec31 = Interval.fromISO(
            "2025-01-01T01:00:00+04:00/12-31T23:00:00+00:00",
            { setZone: true }
          );
          expect(yearStartDec31.isValid).toBe(true);
          expect(yearStartDec31.end.toISO()).toBe("2025-12-31T23:00:00.000Z");

          // Leap year start: 2024-01-01T00:30+04:00 is 2023-12-31T20:30Z (2023 is non-leap!)
          const leapFeb29 = Interval.fromISO("2024-01-01T00:30:00+04:00/02-29T10:00:00+00:00", {
            setZone: true,
          });
          expect(leapFeb29.isValid).toBe(true);
          expect(leapFeb29.end.toISO()).toBe("2024-02-29T10:00:00.000Z");
        });
      });

      test("inherits start's week-date and ordinal-date calendar across cross-offset year boundaries", () => {
        withFrozenSettings(nowTs, () => {
          // 2024-12-30 in +04:00 is 2025-W01-1; in UTC it is 2024-12-29 (2024-W52-7)
          const weekDay = Interval.fromISO("2024-12-30T00:30:00+04:00/3T10:00:00Z", {
            setZone: true,
          });
          expect(weekDay.isValid).toBe(true);
          expect(weekDay.end.toISO()).toBe("2025-01-01T10:00:00.000Z");

          const weekNumAndDay = Interval.fromISO("2024-12-30T00:30:00+04:00/W01-3T10:00:00Z", {
            setZone: true,
          });
          expect(weekNumAndDay.isValid).toBe(true);
          expect(weekNumAndDay.end.toISO()).toBe("2025-01-01T10:00:00.000Z");

          // 2024-12-29T23:30-04:00 is 2024-W52-7 locally, 2025-W01-1 in UTC
          // Must inherit weekYear=2024 (end before start), NOT jump +1 year to 2025-W52-7
          const weekEndBackwards = Interval.fromISO("2024-12-29T23:30:00-04:00/W52-7T23:45:00Z", {
            setZone: true,
          });
          expect(weekEndBackwards.isValid).toBe(false);
          expect(weekEndBackwards.invalidReason).toBe("end before start");
          expect(weekEndBackwards.invalidExplanation).toContain("end=2024-12-29T23:45:00.000Z");

          // Ordinal date across year start: 2024-01-01T00:30+04:00 is 2023-12-31T20:30Z
          const ordinal = Interval.fromISO("2024-01-01T00:30:00+04:00/002T10:00:00Z", {
            setZone: true,
          });
          expect(ordinal.isValid).toBe(true);
          expect(ordinal.end.toISO()).toBe("2024-01-02T10:00:00.000Z");
        });
      });

      test("handles cross-IANA zone ends and RFC 9557 Z[IANA] intervals accurately", () => {
        withFrozenSettings(nowTs, () => {
          // Cross-IANA month boundary
          const tokyoToNy = Interval.fromISO(
            "2024-07-01T00:30:00+09:00[Asia/Tokyo]/02T01:00:00[America/New_York]",
            { setZone: true }
          );
          expect(tokyoToNy.isValid).toBe(true);
          expect(tokyoToNy.end.toISO({ extendedZone: true })).toBe(
            "2024-07-02T01:00:00.000-04:00[America/New_York]"
          );

          // Local start + Z[IANA] reduced-precision end
          const tokyoToUtcTokyo = Interval.fromISO(
            "2024-07-01T00:30:00+09:00[Asia/Tokyo]/01:00:00Z[Asia/Tokyo]",
            { setZone: true }
          );
          expect(tokyoToUtcTokyo.isValid).toBe(true);
          expect(tokyoToUtcTokyo.end.toISO({ extendedZone: true })).toBe(
            "2024-07-01T10:00:00.000+09:00[Asia/Tokyo]"
          );

          // RFC 9557 Z[IANA] start + Z[IANA] reduced-precision end preserves written UTC date
          const utcTokyoPair = Interval.fromISO(
            "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00Z[Asia/Tokyo]",
            { setZone: true }
          );
          expect(utcTokyoPair.isValid).toBe(true);
          expect(utcTokyoPair.start.toISO({ extendedZone: true })).toBe(
            "2025-01-01T07:30:00.000+09:00[Asia/Tokyo]"
          );
          expect(utcTokyoPair.end.toISO({ extendedZone: true })).toBe(
            "2025-01-01T08:30:00.000+09:00[Asia/Tokyo]"
          );
          expect(utcTokyoPair.length("hours")).toBe(1);

          const utcNyPair = Interval.fromISO(
            "2024-11-03T02:30:00Z[America/New_York]/03:30:00Z[America/New_York]",
            { setZone: true }
          );
          expect(utcNyPair.isValid).toBe(true);
          expect(utcNyPair.start.toISO({ extendedZone: true })).toBe(
            "2024-11-02T22:30:00.000-04:00[America/New_York]"
          );
          expect(utcNyPair.end.toISO({ extendedZone: true })).toBe(
            "2024-11-02T23:30:00.000-04:00[America/New_York]"
          );
          expect(utcNyPair.length("hours")).toBe(1);

          // RFC 9557 Z[IANA] start + +00:00 / -00:00 fixed-offset end preserves written UTC date (matching Z)
          const utcTokyoPlusZero = Interval.fromISO(
            "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00+00:00",
            { setZone: true }
          );
          expect(utcTokyoPlusZero.isValid).toBe(true);
          expect(utcTokyoPlusZero.end.toISO()).toBe("2024-12-31T23:30:00.000Z");
          expect(utcTokyoPlusZero.length("hours")).toBe(1);

          const utcTokyoMinusZero = Interval.fromISO(
            "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00-00:00",
            { setZone: true }
          );
          expect(utcTokyoMinusZero.isValid).toBe(true);
          expect(utcTokyoMinusZero.end.toISO()).toBe("2024-12-31T23:30:00.000Z");
          expect(utcTokyoMinusZero.length("hours")).toBe(1);

          const utcNyPlusZero = Interval.fromISO(
            "2020-01-01T01:00:00Z[America/New_York]/05:00:00+00:00",
            { setZone: true }
          );
          expect(utcNyPlusZero.isValid).toBe(true);
          expect(utcNyPlusZero.end.toISO()).toBe("2020-01-01T05:00:00.000Z");
          expect(utcNyPlusZero.length("hours")).toBe(4);

          const utcNyDayPlusZero = Interval.fromISO(
            "2020-01-01T01:00:00Z[America/New_York]/02T05:00:00+00:00",
            { setZone: true }
          );
          expect(utcNyDayPlusZero.isValid).toBe(true);
          expect(utcNyDayPlusZero.end.toISO()).toBe("2020-01-02T05:00:00.000Z");
          expect(utcNyDayPlusZero.length("hours")).toBe(28);

          // RFC 9557 Z[IANA] start + zoneless local time end uses start's projected local date
          const utcTokyoLocalEnd = Interval.fromISO("2024-12-31T22:30:00Z[Asia/Tokyo]/08:30:00", {
            setZone: true,
          });
          expect(utcTokyoLocalEnd.isValid).toBe(true);
          expect(utcTokyoLocalEnd.end.toISO({ extendedZone: true })).toBe(
            "2025-01-01T08:30:00.000+09:00[Asia/Tokyo]"
          );
          expect(utcTokyoLocalEnd.length("hours")).toBe(1);

          // RFC 9557 Z[IANA] start + +00:00[IANA] wall-clock end still uses start's projected IANA local date
          const utcTokyoIanaEnd = Interval.fromISO(
            "2024-12-31T22:30:00Z[Asia/Tokyo]/08:30:00+00:00[Asia/Tokyo]",
            { setZone: true }
          );
          expect(utcTokyoIanaEnd.isValid).toBe(true);
          expect(utcTokyoIanaEnd.end.toISO({ extendedZone: true })).toBe(
            "2025-01-01T08:30:00.000+09:00[Asia/Tokyo]"
          );
          expect(utcTokyoIanaEnd.length("hours")).toBe(1);

          // RFC 9557 Z[IANA] start + zero-offset bracketed IANA ends (+00:00[UTC]/[Etc/UTC]/[GMT]/[Europe/London] etc.)
          for (const endSuffix of [
            "23:30:00+00:00[UTC]",
            "23:30:00-00:00[UTC]",
            "T23:30:00+00:00[UTC]",
            "23:30:00+00:00[Etc/UTC]",
            "23:30:00+00:00[GMT]",
            "23:30:00+00:00[Etc/GMT]",
            "23:30:00+00:00[Atlantic/Reykjavik]",
            "23:30:00+00:00[Europe/London]",
          ]) {
            const iv = Interval.fromISO(`2024-12-31T22:30:00Z[Asia/Tokyo]/${endSuffix}`, {
              setZone: true,
            });
            expect(iv.isValid).toBe(true);
            expect(iv.end.year).toBe(2024);
            expect(iv.end.month).toBe(12);
            expect(iv.end.day).toBe(31);
            expect(iv.end.hour).toBe(23);
            expect(iv.end.minute).toBe(30);
            expect(iv.end.offset).toBe(0);
            expect(iv.length("minutes")).toBe(60);
          }

          // Cross-year negative-offset start with +00:00[UTC] under setZone: true and setZone: false
          const nyToUtcBracket = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/02:00:00+00:00[UTC]",
            { setZone: true }
          );
          expect(nyToUtcBracket.isValid).toBe(true);
          expect(nyToUtcBracket.end.toISO({ extendedZone: true })).toBe(
            "2024-01-01T02:00:00.000+00:00[UTC]"
          );
          expect(nyToUtcBracket.length("minutes")).toBe(60);

          const nyToUtcBracketProj = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/02:00:00+00:00[UTC]",
            { zone: "America/New_York" }
          );
          expect(nyToUtcBracketProj.isValid).toBe(true);
          expect(nyToUtcBracketProj.end.toISO({ extendedZone: true })).toBe(
            "2023-12-31T21:00:00.000-05:00[America/New_York]"
          );
          expect(nyToUtcBracketProj.length("minutes")).toBe(60);

          // Cross-year day+time, leap 02-29, ISO week, and ordinal reduced-precision +00:00[UTC] ends
          const nyDayUtc = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/02T05:00:00+00:00[UTC]",
            { setZone: true }
          );
          expect(nyDayUtc.isValid).toBe(true);
          expect(nyDayUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-01-02T05:00:00.000+00:00[UTC]"
          );
          expect(nyDayUtc.length("hours")).toBe(28);

          const nyLeapUtc = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/02-29T05:00:00+00:00[UTC]",
            { setZone: true }
          );
          expect(nyLeapUtc.isValid).toBe(true);
          expect(nyLeapUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-02-29T05:00:00.000+00:00[UTC]"
          );

          const nyWeekUtc = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/W01-2T05:00:00+00:00[UTC]",
            { setZone: true }
          );
          expect(nyWeekUtc.isValid).toBe(true);
          expect(nyWeekUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-01-02T05:00:00.000+00:00[UTC]"
          );

          const nyOrdinalUtc = Interval.fromISO(
            "2024-01-01T01:00:00Z[America/New_York]/002T05:00:00+00:00[UTC]",
            { setZone: true }
          );
          expect(nyOrdinalUtc.isValid).toBe(true);
          expect(nyOrdinalUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-01-02T05:00:00.000+00:00[UTC]"
          );

          // Non-leap UTC year rejects 02-29+00:00[UTC] (matching Z[UTC]) while leap Tokyo keeps 02-29+00:00[Asia/Tokyo]
          expect(
            Interval.fromISO("2023-12-31T22:30:00Z[Asia/Tokyo]/02-29T05:00:00+00:00[UTC]", {
              setZone: true,
            }).isValid
          ).toBe(false);

          Settings.throwOnInvalid = true;
          const leapTokyoEnd = Interval.fromISO(
            "2023-12-31T22:30:00Z[Asia/Tokyo]/02-29T08:30:00+00:00[Asia/Tokyo]",
            { setZone: true }
          );
          expect(leapTokyoEnd.isValid).toBe(true);
          expect(leapTokyoEnd.end.toISO({ extendedZone: true })).toBe(
            "2024-02-29T08:30:00.000+09:00[Asia/Tokyo]"
          );
          Settings.throwOnInvalid = false;

          // Cross-zone reduced-precision ends after Z[IANA] inherit the written UTC date consistently
          // (no +24h Tokyo date leak into Europe/London, Europe/Paris, America/New_York, or offset-less [UTC])
          const londonSummer = Interval.fromISO(
            "2024-07-01T22:30:00Z[Asia/Tokyo]/23:30:00+00:00[Europe/London]",
            { setZone: true }
          );
          expect(londonSummer.isValid).toBe(true);
          expect(londonSummer.end.toISO({ extendedZone: true })).toBe(
            "2024-07-01T23:30:00.000+01:00[Europe/London]"
          );
          expect(londonSummer.length("minutes")).toBe(0);

          const londonSummerOffset = Interval.fromISO(
            "2024-07-01T22:30:00Z[Asia/Tokyo]/23:45:00+01:00[Europe/London]",
            { setZone: true }
          );
          expect(londonSummerOffset.isValid).toBe(true);
          expect(londonSummerOffset.end.toISO({ extendedZone: true })).toBe(
            "2024-07-01T23:45:00.000+01:00[Europe/London]"
          );
          expect(londonSummerOffset.length("minutes")).toBe(15);

          // Offset-less UTC/IANA bracketed ends after Z[IANA] start (FM-1a & FM-1b)
          for (const [iso, opts, expEnd, expMin] of [
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00[UTC]",
              { setZone: true },
              "2024-12-31T23:30:00.000+00:00[UTC]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00[Etc/UTC]",
              { setZone: true },
              "2024-12-31T23:30:00.000+00:00[Etc/UTC]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00[Europe/London]",
              { setZone: true },
              "2024-12-31T23:30:00.000+00:00[Europe/London]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00[Atlantic/Reykjavik]",
              { setZone: true },
              "2024-12-31T23:30:00.000+00:00[Atlantic/Reykjavik]",
              60,
            ],
            [
              "2025-01-01T01:30:00Z[America/New_York]/02:30:00[UTC]",
              { setZone: true },
              "2025-01-01T02:30:00.000+00:00[UTC]",
              60,
            ],
            [
              "2025-01-01T01:30:00Z[America/New_York]/02:30:00[UTC]",
              { zone: "America/New_York" },
              "2024-12-31T21:30:00.000-05:00[America/New_York]",
              60,
            ],
            // DST spring-forward out of UTC+0 after Z[IANA] start (FM-2)
            [
              "2024-03-31T00:30:00Z[America/New_York]/02:30:00+01:00[Europe/London]",
              { setZone: true },
              "2024-03-31T02:30:00.000+01:00[Europe/London]",
              60,
            ],
            [
              "2024-03-31T00:30:00Z[America/New_York]/02:30:00[Europe/London]",
              { setZone: true },
              "2024-03-31T02:30:00.000+01:00[Europe/London]",
              60,
            ],
            [
              "2024-03-31T00:30:00Z[America/New_York]/03:30:00+02:00[Antarctica/Troll]",
              { setZone: true },
              "2024-03-31T03:30:00.000+02:00[Antarctica/Troll]",
              60,
            ],
            // Cross-zone non-UTC ends after Z[Tokyo]
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:45:00+01:00[Europe/Paris]",
              { setZone: true },
              "2024-12-31T23:45:00.000+01:00[Europe/Paris]",
              15,
            ],
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/18:30:00-05:00[America/New_York]",
              { setZone: true },
              "2024-12-31T18:30:00.000-05:00[America/New_York]",
              60,
            ],
            // Canonical zone aliases of start zone inherit start's local calendar date (not UTC)
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/08:30:00[Japan]",
              { setZone: true },
              "2025-01-01T08:30:00.000+09:00[Japan]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Australia/Lord_Howe]/10:30:00[Australia/LHI]",
              { setZone: true },
              "2025-01-01T10:30:00.000+11:00[Australia/LHI]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Pacific/Chatham]/13:15:00[NZ-CHAT]",
              { setZone: true },
              "2025-01-01T13:15:00.000+13:45[NZ-CHAT]",
              60,
            ],
            [
              "2024-12-31T22:30:00Z[Europe/Kyiv]/01:30:00[Europe/Kiev]",
              { setZone: true },
              "2025-01-01T01:30:00.000+02:00[Europe/Kiev]",
              60,
            ],
            // Explicit Z on alias end still inherits written UTC date
            [
              "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00Z[Japan]",
              { setZone: true },
              "2025-01-01T08:30:00.000+09:00[Japan]",
              60,
            ],
          ]) {
            const iv = Interval.fromISO(iso, opts);
            expect(iv.isValid).toBe(true);
            expect(iv.end.toISO({ extendedZone: true })).toBe(expEnd);
            expect(iv.length("minutes")).toBe(expMin);
          }

          // Minimal custom Zone subclass (omitting get type()) must not throw ZoneIsAbstractError on non-Z starts
          class MinimalCustomZone extends Zone {
            get isValid() {
              return true;
            }
            get isUniversal() {
              return true;
            }
            get name() {
              return "MinimalCustom";
            }
            offset() {
              return 120;
            }
            offsetName() {
              return "MCZ";
            }
            formatOffset() {
              return "+02:00";
            }
            equals(other) {
              return other === this;
            }
          }
          const customZone = new MinimalCustomZone();
          for (const iso of [
            "2024-01-01T10:00/12:00+02:00",
            "2024-01-01T10:00/12:00[Europe/Paris]",
          ]) {
            const iv = Interval.fromISO(iso, { zone: customZone, setZone: true });
            expect(iv.isValid).toBe(true);
          }

          // +-MAX_DATE boundaries under Settings.throwOnInvalid = true must not throw
          Settings.throwOnInvalid = true;
          const maxBoundIv = Interval.fromISO(
            "+275760-09-13T00:00:00.000Z[America/New_York]/00:00:00[UTC]",
            { setZone: true }
          );
          expect(maxBoundIv.isValid).toBe(true);
          expect(maxBoundIv.length("milliseconds")).toBe(0);

          const minBoundIv = Interval.fromISO(
            "-271821-04-20T00:00:00.000Z[Asia/Tokyo]/01:00:00[UTC]",
            { setZone: true }
          );
          expect(minBoundIv.isValid).toBe(true);
          expect(minBoundIv.length("hours")).toBe(1);
          Settings.throwOnInvalid = false;

          // Winter-start -> summer-end symmetry for seasonal UTC+0 IANA zone (inherits UTC year 2023 consistently)
          const londonWinterToSummer = Interval.fromISO(
            "2023-12-31T22:30:00Z[Asia/Tokyo]/07-01T23:30:00+00:00[Europe/London]",
            { setZone: true }
          );
          expect(londonWinterToSummer.isValid).toBe(false);
          expect(londonWinterToSummer.invalidReason).toBe("end before start");

          const londonFallBack = Interval.fromISO(
            "2024-10-27T00:30:00Z[America/New_York]/01:30:00+00:00[Europe/London]",
            { setZone: true }
          );
          expect(londonFallBack.isValid).toBe(true);
          expect(londonFallBack.end.toISO({ extendedZone: true })).toBe(
            "2024-10-27T01:30:00.000+00:00[Europe/London]"
          );
          expect(londonFallBack.length("minutes")).toBe(60);

          const azoresSpringIntoUtc = Interval.fromISO(
            "2024-03-31T00:30:00Z[America/New_York]/01:30:00+00:00[Atlantic/Azores]",
            { setZone: true }
          );
          expect(azoresSpringIntoUtc.isValid).toBe(true);
          expect(azoresSpringIntoUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-03-31T01:30:00.000+00:00[Atlantic/Azores]"
          );
          expect(azoresSpringIntoUtc.length("minutes")).toBe(60);

          const trollFallBackIntoUtc = Interval.fromISO(
            "2024-10-27T00:30:00Z[America/New_York]/01:30:00+00:00[Antarctica/Troll]",
            { setZone: true }
          );
          expect(trollFallBackIntoUtc.isValid).toBe(true);
          expect(trollFallBackIntoUtc.end.toISO({ extendedZone: true })).toBe(
            "2024-10-27T01:30:00.000+00:00[Antarctica/Troll]"
          );
          expect(trollFallBackIntoUtc.length("minutes")).toBe(60);

          // Invalid bracketed zone remains unparsable under both throwOnInvalid modes
          const invalidBracket = Interval.fromISO(
            "2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00+00:00[Invalid/Zone]",
            { setZone: true }
          );
          expect(invalidBracket.isValid).toBe(false);
          expect(invalidBracket.invalidReason).toBe("unparsable");

          Settings.throwOnInvalid = true;
          expect(() =>
            Interval.fromISO("2024-12-31T22:30:00Z[Asia/Tokyo]/23:30:00+00:00[Invalid/Zone]", {
              setZone: true,
            })
          ).toThrow(/Invalid Interval: unparsable/);
          Settings.throwOnInvalid = false;

          // Duration-first form continues to parse unaffected
          const durFirst = Interval.fromISO("PT1H/2024-11-03T00:45:00-05:00", { setZone: true });
          expect(durFirst.isValid).toBe(true);
          expect(durFirst.start.toISO()).toBe("2024-11-02T23:45:00.000-05:00");
          expect(durFirst.end.toISO()).toBe("2024-11-03T00:45:00.000-05:00");

          // Verify DateTime.fromObject remains unaffected by internal overrideNowObj
          const dt = DateTime.fromObject({ hour: 10 }, { zone: "UTC" });
          expect(dt.toISO()).toBe(
            season === "winter" ? "2026-01-15T10:00:00.000Z" : "2026-07-15T10:00:00.000Z"
          );
        });
      });
    });
  }
});
