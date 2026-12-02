/* global test expect describe */

import { DateTime, FixedOffsetZone, Settings } from "../../src/luxon";
import { InvalidDateTimeError } from "../../src/errors";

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

const FIXED_OFFSET_CASES = [
  [0, "UTC"],
  [360, "UTC+6"],
  [-300, "UTC-5"],
  [840, "UTC+14"],
  [-720, "UTC-12"],
  [1380, "UTC+23"],
  [-1380, "UTC-23"],
  [630, "UTC+10:30"],
  [765, "UTC+12:45"],
  [825, "UTC+13:45"],
  [-210, "UTC-3:30"],
  [330, "UTC+5:30"],
  [570, "UTC+9:30"],
  [345, "UTC+5:45"],
  [-30, "UTC-0:30"],
  [30, "UTC+0:30"],
  [5, "UTC+0:05"],
  [-9, "UTC-0:09"],
  [65, "UTC+1:05"],
  [1439, "UTC+23:59"],
  [-1439, "UTC-23:59"],
];

describe("DateTime.fromSQL FixedOffsetZone specifier parsing", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips toSQL({ includeZone: true }) and toSQLTime({ includeZone: true }) for FixedOffsetZone", () => {
        withFrozenSettings(nowTs, () => {
          const baseUtc = DateTime.utc(2024, 4, 7, 1, 45, 12, 345);

          for (const [offsetMin, expectedName] of FIXED_OFFSET_CASES) {
            const dt = baseUtc.setZone(FixedOffsetZone.instance(offsetMin));
            expect(dt.zoneName).toBe(expectedName);

            for (const includeOffsetSpace of [true, false]) {
              const sql = dt.toSQL({ includeZone: true, includeOffsetSpace });
              const parsed = DateTime.fromSQL(sql, { setZone: true });
              expect(parsed.isValid).toBe(true);
              expect(parsed.zone.type).toBe("fixed");
              expect(parsed.zoneName).toBe(expectedName);
              expect(parsed.offset).toBe(offsetMin);
              expect(parsed.toMillis()).toBe(dt.toMillis());
              expect(parsed.equals(dt)).toBe(true);
              if (offsetMin === 0) {
                expect(parsed.zone).toBe(FixedOffsetZone.utcInstance);
                expect(Object.is(parsed.offset, 0)).toBe(true);
              }

              // setZone: false converts to target/default zone preserving the exact instant
              const converted = DateTime.fromSQL(sql, { zone: "Australia/Sydney" });
              expect(converted.isValid).toBe(true);
              expect(converted.zoneName).toBe("Australia/Sydney");
              expect(converted.toMillis()).toBe(dt.toMillis());

              // Bare SQL time with zone suffix
              const sqlTime = dt.toSQLTime({ includeZone: true, includeOffsetSpace });
              const parsedTime = DateTime.fromSQL(sqlTime, { setZone: true });
              expect(parsedTime.isValid).toBe(true);
              expect(parsedTime.zone.type).toBe("fixed");
              expect(parsedTime.zoneName).toBe(expectedName);
              expect(parsedTime.offset).toBe(offsetMin);
              expect(parsedTime.hour).toBe(dt.hour);
              expect(parsedTime.minute).toBe(dt.minute);
              expect(parsedTime.second).toBe(dt.second);
              expect(parsedTime.millisecond).toBe(dt.millisecond);
            }
          }
        });
      });

      test("round-trips all 2,879 valid integer-minute FixedOffsetZone offsets [-1439..+1439]", () => {
        withFrozenSettings(nowTs, () => {
          const baseUtc = DateTime.utc(2024, 10, 6, 12, 30, 45, 678);
          for (let offsetMin = -1439; offsetMin <= 1439; offsetMin++) {
            const dt = baseUtc.setZone(FixedOffsetZone.instance(offsetMin));
            const parsed = DateTime.fromSQL(dt.toSQL({ includeZone: true }), { setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.zone.type).toBe("fixed");
            expect(parsed.offset).toBe(offsetMin);
            expect(parsed.toMillis()).toBe(dt.toMillis());
          }
        });
      });

      test("normalizes case-insensitive UTC and zero-offset variants to FixedOffsetZone.utcInstance", () => {
        withFrozenSettings(nowTs, () => {
          const zeroSpecs = [
            "UTC",
            "utc",
            "Utc",
            "UTC+0",
            "UTC-0",
            "UTC+00",
            "UTC-00",
            "UTC+0:00",
            "UTC-0:00",
            "UTC+00:00",
            "UTC-00:00",
            "utc-0:00",
          ];
          const expectedMs = Date.UTC(2024, 9, 6, 14, 30, 0);

          for (const spec of zeroSpecs) {
            const dt = DateTime.fromSQL(`2024-10-06 14:30:00 ${spec}`, { setZone: true });
            expect(dt.isValid).toBe(true);
            expect(dt.zone).toBe(FixedOffsetZone.utcInstance);
            expect(dt.zoneName).toBe("UTC");
            expect(Object.is(dt.offset, 0)).toBe(true);
            expect(dt.toMillis()).toBe(expectedMs);
          }

          const padded = DateTime.fromSQL("2024-10-06 14:30:00 utc+05:30", { setZone: true });
          expect(padded.isValid).toBe(true);
          expect(padded.zone.type).toBe("fixed");
          expect(padded.zoneName).toBe("UTC+5:30");
          expect(padded.offset).toBe(330);

          const negSubHour = DateTime.fromSQL("2024-10-06 14:30:00 utc-00:30", { setZone: true });
          expect(negSubHour.isValid).toBe(true);
          expect(negSubHour.zone.type).toBe("fixed");
          expect(negSubHour.zoneName).toBe("UTC-0:30");
          expect(negSubHour.offset).toBe(-30);
        });
      });

      test("preserves IANA zones and standard numeric SQL offsets unchanged", () => {
        withFrozenSettings(nowTs, () => {
          const ianaZones = [
            "Etc/UTC",
            "GMT0",
            "GMT+0",
            "GMT-0",
            "Etc/GMT+5",
            "EST5EDT",
            "America/New_York",
            "Australia/Lord_Howe",
            "Pacific/Chatham",
            "America/Santiago",
            "America/Argentina/Buenos_Aires",
          ];

          for (const zoneName of ianaZones) {
            const orig = DateTime.fromISO("2024-04-07T01:45:00Z", { zone: zoneName });
            const parsed = DateTime.fromSQL(orig.toSQL({ includeZone: true }), { setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.zone.type).toBe("iana");
            expect(parsed.zoneName).toBe(zoneName);
            expect(parsed.toMillis()).toBe(orig.toMillis());
          }

          const gmtParsed = DateTime.fromSQL("2024-04-07 01:45:00 GMT", { setZone: true });
          expect(gmtParsed.isValid).toBe(true);
          expect(gmtParsed.zone.type).toBe("iana");
          expect(gmtParsed.zoneName).toBe("GMT");
          expect(gmtParsed.offset).toBe(0);

          const numOff = DateTime.fromSQL("2024-04-07 02:45:00 +13:45", { setZone: true });
          expect(numOff.isValid).toBe(true);
          expect(numOff.zone.type).toBe("fixed");
          expect(numOff.offset).toBe(825);

          // RFC 9557 ISO bracketed zones still reject UTC+H:MM
          const badIso = DateTime.fromISO("2024-06-15T12:30:00[UTC+5:30]", { setZone: true });
          expect(badIso.isValid).toBe(false);
          expect(badIso.invalidReason).toBe("unparsable");
        });
      });

      test("rejects malformed and out-of-range UTC FixedOffsetZone specifiers under both throwOnInvalid modes", () => {
        withFrozenSettings(nowTs, () => {
          const unparsableSpecs = [
            "UTC+24:00",
            "UTC-24:00",
            "UTC+25:00",
            "UTC+0:60",
            "UTC-0:60",
            "UTC+5:60",
            "UTC+5:3",
            "UTC+5:300",
            "UTC+5:30:00",
            "UTC:00",
            "UTC+005:30",
          ];

          for (const bad of unparsableSpecs) {
            const dt = DateTime.fromSQL(`2024-04-07 12:00:00 ${bad}`, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");

            const bare = DateTime.fromSQL(`12:00:00 ${bad}`, { setZone: true });
            expect(bare.isValid).toBe(false);
            expect(bare.invalidReason).toBe("unparsable");
          }

          for (const badWhole of ["UTC+24", "UTC-24", "UTC+25", "UTC-99", "UTC+100"]) {
            const dt = DateTime.fromSQL(`2024-04-07 12:00:00 ${badWhole}`, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }

          Settings.throwOnInvalid = true;
          expect(() =>
            DateTime.fromSQL("2024-04-07 12:00:00 UTC+25:00", { setZone: true })
          ).toThrow(InvalidDateTimeError);
          expect(() => DateTime.fromSQL("2024-04-07 12:00:00 UTC+0:60", { setZone: true })).toThrow(
            InvalidDateTimeError
          );
          expect(() => DateTime.fromSQL("2024-04-07 12:00:00 UTC+24", { setZone: true })).toThrow(
            InvalidDateTimeError
          );
        });
      });
    });
  }
});
