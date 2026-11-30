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
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    Settings.now = () => ts;
    Settings.defaultZone = "America/New_York";
    Settings.defaultLocale = "en-US";
    Settings.throwOnInvalid = false;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = saved.now;
    Settings.defaultZone = saved.defaultZone;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.resetCaches();
  }
}

describe("Basic ISO time with negative offset regression (Wave 5 #1)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    const expectedDate = season === "winter" ? "2026-01-15" : "2026-07-15";

    describe(`with frozen ${season} Settings.now()`, () => {
      test("parses basic HHmm-HHmm and HHmm+HHmm without misparsing as mixed YYYY-MMDD date", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            ["0130-0400", `${expectedDate}T01:30:00.000-04:00`, "UTC-4", -240],
            ["0130-0330", `${expectedDate}T01:30:00.000-03:30`, "UTC-3:30", -210],
            ["2331-0330", `${expectedDate}T23:31:00.000-03:30`, "UTC-3:30", -210],
            ["0130+0530", `${expectedDate}T01:30:00.000+05:30`, "UTC+5:30", 330],
            ["0000-0500", `${expectedDate}T00:00:00.000-05:00`, "UTC-5", -300],
            ["2359-1200", `${expectedDate}T23:59:00.000-12:00`, "UTC-12", -720],
            ["0130-0000", `${expectedDate}T01:30:00.000Z`, "UTC", 0],
            ["091105-04", `${expectedDate}T09:11:05.000-04:00`, "UTC-4", -240],
            ["091105-0400", `${expectedDate}T09:11:05.000-04:00`, "UTC-4", -240],
          ];

          for (const [input, expectedIso, expectedZone, expectedOffset] of cases) {
            const dt = DateTime.fromISO(input, { setZone: true });
            expect(dt.isValid).toBe(true);
            expect(dt.toISO()).toBe(expectedIso);
            expect(dt.zoneName).toBe(expectedZone);
            expect(dt.offset).toBe(expectedOffset);
          }

          // With extended [IANA] zone
          const stJohns = DateTime.fromISO("0130-0330[America/St_Johns]", { setZone: true });
          expect(stJohns.isValid).toBe(true);
          expect(stJohns.zoneName).toBe("America/St_Johns");
          expect(stJohns.hour).toBe(1);
          expect(stJohns.minute).toBe(30);
          expect(stJohns.year).toBe(2026);
        });
      });

      test("round-trips DateTime#toISOTime({ format: 'basic', suppressSeconds: true }) for negative offsets", () => {
        withFrozenSettings(nowTs, () => {
          const samples = [
            DateTime.fromISO(`${expectedDate}T01:30:00-04:00`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T01:30:00-03:30`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T23:31:00-03:30`, { setZone: true }),
            DateTime.fromISO(`${expectedDate}T01:30:00`, { zone: "America/New_York" }),
            DateTime.fromISO(`${expectedDate}T01:30:00`, { zone: "America/St_Johns" }),
            DateTime.fromISO(`${expectedDate}T01:30:00`, { zone: "Pacific/Honolulu" }),
            DateTime.fromISO(`${expectedDate}T01:30:00`, { zone: "Asia/Kolkata" }),
          ];

          for (const orig of samples) {
            const basicNoSec = orig.toISOTime({ format: "basic", suppressSeconds: true });
            const parsed = DateTime.fromISO(basicNoSec, { setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.toMillis()).toBe(orig.toMillis());
            expect(parsed.offset).toBe(orig.offset);

            if (orig.zone.type === "iana") {
              const basicExtZone = orig.toISOTime({
                format: "basic",
                suppressSeconds: true,
                extendedZone: true,
              });
              const parsedExt = DateTime.fromISO(basicExtZone, { setZone: true });
              expect(parsedExt.isValid).toBe(true);
              expect(parsedExt.toMillis()).toBe(orig.toMillis());
              expect(parsedExt.offset).toBe(orig.offset);
              expect(parsedExt.zoneName).toBe(orig.zoneName);
            }
          }
        });
      });

      test("preserves valid ISO 8601 dates and rejects invalid mixed basic/extended YMD dates", () => {
        withFrozenSettings(nowTs, () => {
          const validDates = [
            ["2024-05", { year: 2024, month: 5, day: 1 }],
            ["202405", { year: 2024, month: 5, day: 1 }],
            ["2024-05-25", { year: 2024, month: 5, day: 25 }],
            ["20240525", { year: 2024, month: 5, day: 25 }],
            ["+002024-05-25", { year: 2024, month: 5, day: 25 }],
            ["+0020240525", { year: 2024, month: 5, day: 25 }],
            ["-002024-05", { year: -2024, month: 5, day: 1 }],
            ["-0020240525", { year: -2024, month: 5, day: 25 }],
            ["+00202405", { year: 2024, month: 5, day: 1 }],
            ["+002024-05-25Z", { year: 2024, month: 5, day: 25 }],
            ["+0020240525Z", { year: 2024, month: 5, day: 25 }],
          ];

          for (const [input, expected] of validDates) {
            const dt = DateTime.fromISO(input, { setZone: true });
            expect(dt.isValid).toBe(true);
            expect({ year: dt.year, month: dt.month, day: dt.day }).toEqual(expected);
          }

          const invalidMixed = [
            "2024-0525T09:00:00",
            "202405-25T09:00:00",
            "+002024-0525T09:00:00",
            "+00202405-25T09:00:00",
            "+00202405-25",
            "+002024-0525Z",
            "+00202405-25Z",
            "-002024-0525Z",
          ];
          for (const bad of invalidMixed) {
            const dt = DateTime.fromISO(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }
        });
      });

      test("parses Interval.fromISO with basic HHmm-HHmm end endpoints", () => {
        withFrozenSettings(nowTs, () => {
          const ivNy = Interval.fromISO("2024-11-03T00:30:00-04:00/0130-0400", { setZone: true });
          expect(ivNy.isValid).toBe(true);
          expect(ivNy.start.toISO()).toBe("2024-11-03T00:30:00.000-04:00");
          expect(ivNy.end.toISO()).toBe("2024-11-03T01:30:00.000-04:00");
          expect(ivNy.length("hours")).toBe(1);

          const ivStJ = Interval.fromISO("2024-11-03T00:30:00-03:30/0130-0330", { setZone: true });
          expect(ivStJ.isValid).toBe(true);
          expect(ivStJ.end.toISO()).toBe("2024-11-03T01:30:00.000-03:30");
          expect(ivStJ.length("hours")).toBe(1);
        });
      });
    });
  }
});
