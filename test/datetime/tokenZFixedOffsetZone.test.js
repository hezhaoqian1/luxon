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
  [600, "UTC+10"],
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

describe("DateTime.fromFormat token 'z' FixedOffsetZone parsing", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips DateTime#toFormat('z') for FixedOffsetZone across whole-hour, half-hour, quarter-hour, and sub-hour offsets", () => {
        withFrozenSettings(nowTs, () => {
          const baseUtc = DateTime.utc(2024, 4, 7, 1, 45, 12, 345);
          const formats = [
            "yyyy-MM-dd HH:mm:ss z",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            "yyyy-MM-dd'T'HH:mm:ss.SSSZZ[z]",
            "yyyy-MM-dd z HH:mm:ss",
            "z yyyy-MM-dd HH:mm:ss",
          ];

          for (const [offsetMin, expectedName] of FIXED_OFFSET_CASES) {
            const dt = baseUtc.setZone(FixedOffsetZone.instance(offsetMin));
            expect(dt.zoneName).toBe(expectedName);

            for (const fmt of formats) {
              const formatted = dt.toFormat(fmt);
              const parsed = DateTime.fromFormat(formatted, fmt, { setZone: true });
              expect(parsed.isValid).toBe(true);
              expect(parsed.zone.type).toBe("fixed");
              expect(parsed.zoneName).toBe(expectedName);
              expect(parsed.offset).toBe(offsetMin);
              if (offsetMin === 0) {
                expect(parsed.zone).toBe(FixedOffsetZone.utcInstance);
                expect(Object.is(parsed.offset, 0)).toBe(true);
              }
              const expectedDt = fmt.includes("SSS") ? dt : dt.set({ millisecond: 0 });
              expect(parsed.toMillis()).toBe(expectedDt.toMillis());
              expect(parsed.equals(expectedDt)).toBe(true);

              // setZone: false converts to target/default zone while preserving exact instant
              const parsedDefault = DateTime.fromFormat(formatted, fmt, { setZone: false });
              expect(parsedDefault.isValid).toBe(true);
              expect(parsedDefault.zoneName).toBe("America/New_York");
              expect(parsedDefault.toMillis()).toBe(expectedDt.toMillis());
            }
          }
        });
      });

      test("parses UTC, zero-offset variants, padded hours, and mixed casing into FixedOffsetZone", () => {
        withFrozenSettings(nowTs, () => {
          // Zero-offset variants all normalize to FixedOffsetZone.utcInstance with +0 offset
          for (const zeroSpec of [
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
          ]) {
            const dt = DateTime.fromFormat(
              `2024-04-07 01:45:00 ${zeroSpec}`,
              "yyyy-MM-dd HH:mm:ss z",
              {
                setZone: true,
              }
            );
            expect(dt.isValid).toBe(true);
            expect(dt.zone).toBe(FixedOffsetZone.utcInstance);
            expect(dt.zone.type).toBe("fixed");
            expect(dt.zoneName).toBe("UTC");
            expect(Object.is(dt.offset, 0)).toBe(true);
            expect(dt.toMillis()).toBe(Date.UTC(2024, 3, 7, 1, 45, 0));
          }

          // Padded hours and mixed casing
          const variants = [
            ["utc+10:30", 630, "UTC+10:30"],
            ["Utc-3:30", -210, "UTC-3:30"],
            ["uTc+0:05", 5, "UTC+0:05"],
            ["UTC+05:30", 330, "UTC+5:30"],
            ["UTC-03:30", -210, "UTC-3:30"],
            ["UTC+05", 300, "UTC+5"],
            ["UTC-00:30", -30, "UTC-0:30"],
          ];
          for (const [spec, offsetMin, canonicalName] of variants) {
            const dt = DateTime.fromFormat(`2024-04-07 01:45:00 ${spec}`, "yyyy-MM-dd HH:mm:ss z", {
              setZone: true,
            });
            expect(dt.isValid).toBe(true);
            expect(dt.zone.type).toBe("fixed");
            expect(dt.offset).toBe(offsetMin);
            expect(dt.zoneName).toBe(canonicalName);
          }

          // Standalone z token
          const solo = DateTime.fromFormat("UTC+10:30", "z", { setZone: true });
          expect(solo.isValid).toBe(true);
          expect(solo.zone.type).toBe("fixed");
          expect(solo.offset).toBe(630);
          expect(solo.zoneName).toBe("UTC+10:30");

          // Combined ZZ z with matching and conflicting ZZ offset (z zone takes precedence)
          const matching = DateTime.fromFormat(
            "2024-04-07 01:45:00 +10:30 UTC+10:30",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            { setZone: true }
          );
          expect(matching.isValid).toBe(true);
          expect(matching.offset).toBe(630);
          expect(matching.zoneName).toBe("UTC+10:30");
          expect(matching.toISO()).toBe("2024-04-07T01:45:00.000+10:30");

          const conflicting = DateTime.fromFormat(
            "2024-04-07 01:45:00 +08:00 UTC+10:30",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            { setZone: true }
          );
          expect(conflicting.isValid).toBe(true);
          expect(conflicting.offset).toBe(630);
          expect(conflicting.zoneName).toBe("UTC+10:30");

          // Non-Latin numberingSystem round-trip with FixedOffsetZone ZZ z
          for (const ns of ["arab", "arabext"]) {
            const orig = DateTime.utc(2024, 4, 7, 1, 45, 0)
              .toUTC(-30)
              .reconfigure({ locale: "en-US", numberingSystem: ns });
            const fmt = "yyyy-MM-dd HH:mm:ss ZZ z";
            const parsed = DateTime.fromFormat(orig.toFormat(fmt), fmt, {
              locale: "en-US",
              numberingSystem: ns,
              setZone: true,
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.zone.type).toBe("fixed");
            expect(parsed.zoneName).toBe("UTC-0:30");
            expect(parsed.offset).toBe(-30);
            expect(parsed.toMillis()).toBe(orig.toMillis());
          }
        });
      });

      test("supports fromFormatExplain, buildFormatParser, trailing colon literals, and adjacent tokens without greedy consumption", () => {
        withFrozenSettings(nowTs, () => {
          const exFixed = DateTime.fromFormatExplain(
            "2024-04-07 01:45:00 UTC+10:30",
            "yyyy-MM-dd HH:mm:ss z"
          );
          expect(exFixed.rawMatches).toBeInstanceOf(Array);
          expect(exFixed.matches.z).toBe("UTC+10:30");
          expect(exFixed.zone.type).toBe("fixed");
          expect(exFixed.zone.name).toBe("UTC+10:30");
          expect(exFixed.zone.offset()).toBe(630);

          const exUtc = DateTime.fromFormatExplain(
            "2024-04-07 01:45:00 UTC",
            "yyyy-MM-dd HH:mm:ss z"
          );
          expect(exUtc.matches.z).toBe("UTC");
          expect(exUtc.zone).toBe(FixedOffsetZone.utcInstance);

          // buildFormatParser / fromFormatParser parity
          const parser = DateTime.buildFormatParser("yyyy-MM-dd z HH:mm");
          const parsed = DateTime.fromFormatParser("2024-04-07 UTC+12:45 09:30", parser, {
            setZone: true,
          });
          expect(parsed.isValid).toBe(true);
          expect(parsed.zone.type).toBe("fixed");
          expect(parsed.zoneName).toBe("UTC+12:45");
          expect(parsed.offset).toBe(765);
          expect(parsed.hour).toBe(9);
          expect(parsed.minute).toBe(30);

          // Trailing ':foo' literal after UTC or UTC+10:30 must NOT be eaten by z
          const utcColonLit = DateTime.fromFormat(
            "2024-04-07 12:00 UTC:foo",
            "yyyy-MM-dd HH:mm z':foo'",
            { setZone: true }
          );
          expect(utcColonLit.isValid).toBe(true);
          expect(utcColonLit.zone).toBe(FixedOffsetZone.utcInstance);

          const offsetColonLit = DateTime.fromFormat(
            "2024-04-07 12:00 UTC+10:30:foo",
            "yyyy-MM-dd HH:mm z':foo'",
            { setZone: true }
          );
          expect(offsetColonLit.isValid).toBe(true);
          expect(offsetColonLit.zoneName).toBe("UTC+10:30");

          // Backtracking when ':00' belongs to a literal after whole-hour UTC+5
          const backtrackColon = DateTime.fromFormat("2024-04-07 UTC+5:00", "yyyy-MM-dd z':00'", {
            setZone: true,
          });
          expect(backtrackColon.isValid).toBe(true);
          expect(backtrackColon.zoneName).toBe("UTC+5");

          // Adjacent year token after UTC+10:30 and UTC+5
          const adjColon = DateTime.fromFormat("UTC+10:302024", "zyyyy", { setZone: true });
          expect(adjColon.isValid).toBe(true);
          expect(adjColon.zoneName).toBe("UTC+10:30");
          expect(adjColon.year).toBe(2024);

          const adjWhole = DateTime.fromFormat("UTC+52024", "zyyyy", { setZone: true });
          expect(adjWhole.isValid).toBe(true);
          expect(adjWhole.zoneName).toBe("UTC+5");
          expect(adjWhole.year).toBe(2024);

          // Existing IANA zones (including U-prefixed and GMT/Etc) remain IANAZone
          for (const ianaName of [
            "America/New_York",
            "US/Eastern",
            "Etc/UTC",
            "Etc/GMT+5",
            "GMT",
            "GMT0",
            "GMT+0",
            "EST5EDT",
          ]) {
            const dt = DateTime.fromFormat(`2024-04-07 12:00 ${ianaName}`, "yyyy-MM-dd HH:mm z", {
              setZone: true,
            });
            expect(dt.isValid).toBe(true);
            expect(dt.zone.type).toBe("iana");
            expect(dt.zoneName).toBe(ianaName);
          }
        });
      });

      test("rejects out-of-range and malformed UTC offsets under both default and throwOnInvalid modes", () => {
        withFrozenSettings(nowTs, () => {
          // Malformed or out-of-range colon forms fail regex as unparsable
          const unparsableSpecs = [
            "UTC+24:00",
            "UTC-24:00",
            "UTC+25:00",
            "UTC+0:60",
            "UTC-0:60",
            "UTC+5:60",
            "UTC+99:99",
            "UTC+10:3",
            "UTC+10:300",
            "UTC+100:30",
            "UTC+10:30/extra",
            "UTC:extra",
            "12:00:00",
          ];
          for (const bad of unparsableSpecs) {
            const dt = DateTime.fromFormat(`2024-04-07 ${bad}`, "yyyy-MM-dd z", { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
            expect(
              DateTime.fromFormatExplain(`2024-04-07 ${bad}`, "yyyy-MM-dd z").rawMatches
            ).toBeNull();
          }

          // Out-of-range whole-hour UTC offsets match IANA syntax but are rejected as unsupported zone
          for (const badWhole of ["UTC+24", "UTC-24", "UTC+25", "UTC-99", "UTC+100"]) {
            const dt = DateTime.fromFormat(`2024-04-07 ${badWhole}`, "yyyy-MM-dd z", {
              setZone: true,
            });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }

          // Settings.throwOnInvalid = true
          Settings.throwOnInvalid = true;
          expect(() =>
            DateTime.fromFormat("2024-04-07 01:45:00 UTC+10:30", "yyyy-MM-dd HH:mm:ss z", {
              setZone: true,
            })
          ).not.toThrow();
          expect(() =>
            DateTime.fromFormat("2024-04-07 01:45:00 UTC", "yyyy-MM-dd HH:mm:ss z", {
              setZone: true,
            })
          ).not.toThrow();
          expect(() =>
            DateTime.fromFormat("2024-04-07 UTC+25:00", "yyyy-MM-dd z", { setZone: true })
          ).toThrow(InvalidDateTimeError);
          expect(() =>
            DateTime.fromFormat("2024-04-07 UTC+0:60", "yyyy-MM-dd z", { setZone: true })
          ).toThrow(InvalidDateTimeError);
          expect(() =>
            DateTime.fromFormat("2024-04-07 UTC+25", "yyyy-MM-dd z", { setZone: true })
          ).toThrow(InvalidDateTimeError);
        });
      });
    });
  }
});
