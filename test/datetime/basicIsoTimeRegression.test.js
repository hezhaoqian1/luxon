/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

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

describe("Basic ISO time with zone/offset regression (HUNT #8)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    const expectedDate = season === "winter" ? "2026-01-15" : "2026-07-15";
    const expectedNyOffset = season === "winter" ? -300 : -240;
    const expectedNyOffsetStr = season === "winter" ? "-05:00" : "-04:00";

    describe(`with frozen ${season} Settings.now()`, () => {
      test("parses basic HHMMSS and HHMM ISO time strings with Z/offset/[IANA] as today's time", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            ["092415Z", `${expectedDate}T09:24:15.000Z`, "UTC", 0],
            ["120510Z", `${expectedDate}T12:05:10.000Z`, "UTC", 0],
            ["0924Z", `${expectedDate}T09:24:00.000Z`, "UTC", 0],
            ["1530+02:00", `${expectedDate}T15:30:00.000+02:00`, "UTC+2", 120],
            ["1530+0200", `${expectedDate}T15:30:00.000+02:00`, "UTC+2", 120],
            ["1530-02:00", `${expectedDate}T15:30:00.000-02:00`, "UTC-2", -120],
            ["092415+02:00", `${expectedDate}T09:24:15.000+02:00`, "UTC+2", 120],
            ["092415-0400", `${expectedDate}T09:24:15.000-04:00`, "UTC-4", -240],
            [
              "092415[America/New_York]",
              `${expectedDate}T09:24:15.000${expectedNyOffsetStr}`,
              "America/New_York",
              expectedNyOffset,
            ],
            ["0924[UTC]", `${expectedDate}T09:24:00.000+00:00`, "UTC", 0],
            ["0000Z", `${expectedDate}T00:00:00.000Z`, "UTC", 0],
            ["000000Z", `${expectedDate}T00:00:00.000Z`, "UTC", 0],
            ["2359Z", `${expectedDate}T23:59:00.000Z`, "UTC", 0],
            ["235959Z", `${expectedDate}T23:59:59.000Z`, "UTC", 0],
          ];

          for (const [input, expectedIso, expectedZone, expectedOffset] of cases) {
            const dt = DateTime.fromISO(input, { setZone: true });
            expect(dt.isValid).toBe(true);
            expect(dt.toISO()).toBe(expectedIso);
            expect(dt.zoneName).toBe(expectedZone);
            expect(dt.offset).toBe(expectedOffset);
          }

          // setZone: false converts today's parsed instant into the target zone
          const localConverted = DateTime.fromISO("120510Z", { zone: "UTC" });
          expect(localConverted.isValid).toBe(true);
          expect(localConverted.toISO()).toBe(`${expectedDate}T12:05:10.000Z`);

          // RFC 9557 Z[IANA] on basic time string preserves UTC instant
          const utcTokyo = DateTime.fromISO("120510Z[Asia/Tokyo]", { setZone: true });
          expect(utcTokyo.isValid).toBe(true);
          expect(utcTokyo.toISO({ extendedZone: true })).toBe(
            `${expectedDate}T21:05:10.000+09:00[Asia/Tokyo]`
          );
        });
      });

      test("round-trips DateTime#toISOTime({ format: 'basic' }) with suppressed millis/seconds", () => {
        withFrozenSettings(nowTs, () => {
          const samples = [
            DateTime.fromISO(`${expectedDate}T09:24:15Z`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T12:05:10Z`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T09:23:00Z`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T15:30:00+02:00`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T05:23:00`, { zone: "America/New_York" }),
          ];

          for (const orig of samples) {
            const noMs = orig.toISOTime({ format: "basic", suppressMilliseconds: true });
            const rtNoMs = DateTime.fromISO(noMs, { setZone: true });
            expect(rtNoMs.isValid).toBe(true);
            expect(rtNoMs.toMillis()).toBe(orig.toMillis());
            expect(rtNoMs.offset).toBe(orig.offset);

            const secPrecision = orig.toISOTime({ format: "basic", precision: "second" });
            const rtSec = DateTime.fromISO(secPrecision, { setZone: true });
            expect(rtSec.isValid).toBe(true);
            expect(rtSec.toMillis()).toBe(orig.toMillis());

            if (orig.second === 0 && orig.offset >= 0) {
              const noSec = orig.toISOTime({ format: "basic", suppressSeconds: true });
              const rtNoSec = DateTime.fromISO(noSec, { setZone: true });
              expect(rtNoSec.isValid).toBe(true);
              expect(rtNoSec.toMillis()).toBe(orig.toMillis());
            }
          }

          const nyNoSec = DateTime.fromISO(`${expectedDate}T05:23:00`, {
            zone: "America/New_York",
          });
          const nyIanaStr = nyNoSec.toISOTime({
            format: "basic",
            suppressSeconds: true,
            includeOffset: false,
            extendedZone: true,
          });
          expect(nyIanaStr).toBe("0523[America/New_York]");
          const rtNyIana = DateTime.fromISO(nyIanaStr, { setZone: true });
          expect(rtNyIana.isValid).toBe(true);
          expect(rtNyIana.toMillis()).toBe(nyNoSec.toMillis());
          expect(rtNyIana.zoneName).toBe("America/New_York");
        });
      });

      test("parses Interval.fromISO with basic ISO time end endpoints", () => {
        withFrozenSettings(nowTs, () => {
          const ivSec = Interval.fromISO("2024-05-15T08:00:00Z/120510Z", { setZone: true });
          expect(ivSec.isValid).toBe(true);
          expect(ivSec.start.toISO()).toBe("2024-05-15T08:00:00.000Z");
          expect(ivSec.end.toISO()).toBe("2024-05-15T12:05:10.000Z");
          expect(ivSec.length("seconds")).toBe(4 * 3600 + 5 * 60 + 10);

          const ivMin = Interval.fromISO("2024-05-15T08:00:00Z/0924Z", { setZone: true });
          expect(ivMin.isValid).toBe(true);
          expect(ivMin.end.toISO()).toBe("2024-05-15T09:24:00.000Z");

          const ivOffset = Interval.fromISO("2024-05-15T08:00:00Z/1530+02:00", { setZone: true });
          expect(ivOffset.isValid).toBe(true);
          expect(ivOffset.end.toISO()).toBe("2024-05-15T15:30:00.000+02:00");

          const ivIana = Interval.fromISO("2024-05-15T08:00:00Z/092415[America/New_York]", {
            setZone: true,
          });
          expect(ivIana.isValid).toBe(true);
          expect(ivIana.end.toISO({ extendedZone: true })).toBe(
            "2024-05-15T09:24:15.000-04:00[America/New_York]"
          );
        });
      });

      test("preserves unambiguous date-only ISO strings with Z/offset/[IANA] and rejects malformed 2-digit date offsets", () => {
        withFrozenSettings(nowTs, () => {
          const validDateOnly = [
            ["2024-05-15Z", "2024-05-15T00:00:00.000Z"],
            ["2024-05-15+02:00", "2024-05-15T00:00:00.000+02:00"],
            ["2024-05-15-04:00", "2024-05-15T00:00:00.000-04:00"],
            ["2024-05-15[America/New_York]", "2024-05-15T00:00:00.000-04:00[America/New_York]"],
            ["2024-05-15Z[Asia/Tokyo]", "2024-05-15T09:00:00.000+09:00[Asia/Tokyo]"],
            ["2024-05Z", "2024-05-01T00:00:00.000Z"],
            ["2024-05[America/New_York]", "2024-05-01T00:00:00.000-04:00[America/New_York]"],
            ["1982-05[America/New_York]", "1982-05-01T00:00:00.000-04:00[America/New_York]"],
            ["2024-05-04:00", "2024-05-01T00:00:00.000-04:00"],
            ["20240515Z", "2024-05-15T00:00:00.000Z"],
            ["20240515-0400", "2024-05-15T00:00:00.000-04:00"],
            ["+002024-05-15Z", "2024-05-15T00:00:00.000Z"],
            ["+002024Z", "2024-01-01T00:00:00.000Z"],
          ];

          for (const [input, expected] of validDateOnly) {
            const dt = DateTime.fromISO(input, { setZone: true });
            expect(dt.isValid).toBe(true);
            const actual = expected.includes("[") ? dt.toISO({ extendedZone: true }) : dt.toISO();
            expect(actual).toBe(expected);
          }

          // Restores f427515 Invalid(unparsable) for malformed 4-part hyphenated dates / 2-digit date offsets
          const malformedDates = [
            "2024-05-15-05",
            "2024-05-15+05",
            "2024-05-15-05[America/New_York]",
            "20240515-05",
            "+002024-05-15-05",
          ];
          for (const bad of malformedDates) {
            const dt = DateTime.fromISO(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }

          const badIv = Interval.fromISO("2024-05-15T08:00:00Z/2024-05-15-05", { setZone: true });
          expect(badIv.isValid).toBe(false);
          expect(badIv.invalidReason).toBe("unparsable");

          Settings.throwOnInvalid = true;
          expect(() => DateTime.fromISO("2024-05-15-05", { setZone: true })).toThrow();
        });
      });
    });
  }
});
