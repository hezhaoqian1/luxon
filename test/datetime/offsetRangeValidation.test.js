/* global test expect describe */

import { DateTime, FixedOffsetZone, Interval, Settings } from "../../src/luxon";
import { InvalidDateTimeError, InvalidIntervalError } from "../../src/errors";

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

describe("Offset hour (<24) and minute (<60) range validation across parsers and FixedOffsetZone", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("rejects out-of-range offset minutes (>=60) and hours (>=24) in DateTime.fromISO and Interval.fromISO", () => {
        withFrozenSettings(nowTs, () => {
          const badIsoInputs = [
            "2024-06-01T12:00:00+01:60",
            "2024-06-01T12:00:00-01:60",
            "2024-06-01T12:00:00+00:60",
            "2024-06-01T12:00:00-00:60",
            "2024-06-01T12:00:00+00:99",
            "2024-06-01T12:00:00-00:99",
            "2024-06-01T12:00:00+12:75",
            "2024-06-01T12:00:00+0160",
            "2024-06-01T12:00:00-0060",
            "2024-06-01T12:00:00+24:00",
            "2024-06-01T12:00:00-24:00",
            "2024-06-01T12:00:00+25:00",
            "2024-06-01T12:00:00-25:30",
            "2024-06-01T12:00:00+24",
            "2024-06-01T12:00:00-24",
            "2024-06-01+01:60",
            "2024-06-01-00:60",
            "2024-06-01+24:00",
            "2024-06-01-24:00",
            "20240601+0160",
            "12:00:00+01:60",
            "12:00:00+24:00",
            // Paired with bracketed IANA zone (previously rolled over into fold or ignored)
            "2024-11-03T01:30:00-04:60[America/New_York]",
            "2024-04-07T02:30:00+10:60[Australia/Sydney]",
            "2024-06-01T12:00:00+00:60[Europe/London]",
            "2024-06-01T12:00:00+99:99[America/New_York]",
            "2024-06-01T12:00:00+25:00[Australia/Sydney]",
            "2024-06-01T12:00:00-24:00[Pacific/Auckland]",
          ];

          for (const bad of badIsoInputs) {
            for (const setZone of [true, false]) {
              const dt = DateTime.fromISO(bad, { setZone });
              expect(dt.isValid).toBe(false);
              expect(dt.invalidReason).toBe("unparsable");
            }
          }

          const badIntervals = [
            "2024-06-01T12:00:00+01:60/PT1H",
            "2024-06-01T12:00:00+99:99[America/New_York]/PT1H",
            "2024-06-01T12:00:00+01:00/13:00:00+01:60",
            "2024-11-03T01:30:00-04:00[America/New_York]/01:30:00-04:60[America/New_York]",
          ];

          for (const bad of badIntervals) {
            const iv = Interval.fromISO(bad, { setZone: true });
            expect(iv.isValid).toBe(false);
            expect(iv.invalidReason).toBe("unparsable");
          }
        });
      });

      test("rejects out-of-range offset minutes and hours in DateTime.fromSQL and DateTime.fromRFC2822", () => {
        withFrozenSettings(nowTs, () => {
          const badSql = [
            "2024-06-01 12:00:00+01:60",
            "2024-06-01 12:00:00 +01:60",
            "2024-06-01 12:00:00 -00:99",
            "2024-06-01 12:00:00+24:00",
            "2024-06-01 12:00:00 -25:00",
            "2024-06-01 12:00:00+24",
            "12:00:00+01:60",
            "12:00:00 -24:00",
          ];
          for (const bad of badSql) {
            const dt = DateTime.fromSQL(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }

          const badRfc = [
            "Sat, 01 Jun 2024 12:00:00 +0160",
            "Sat, 01 Jun 2024 12:00:00 -0099",
            "Sat, 01 Jun 2024 12:00:00 +1275",
            "Sat, 01 Jun 2024 12:00:00 +2400",
            "Sat, 01 Jun 2024 12:00:00 -2400",
            "Sat, 01 Jun 2024 12:00:00 +2530",
          ];
          for (const bad of badRfc) {
            const dt = DateTime.fromRFC2822(bad, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
          }
        });
      });

      test("rejects out-of-range offset minutes and hours in DateTime.fromFormat and fromFormatParser", () => {
        withFrozenSettings(nowTs, () => {
          const cases = [
            ["2024-06-01 12:00 +01:60", "yyyy-MM-dd HH:mm ZZ"],
            ["2024-06-01 12:00 -00:60", "yyyy-MM-dd HH:mm ZZ"],
            ["2024-06-01 12:00 +00:99", "yyyy-MM-dd HH:mm ZZ"],
            ["2024-06-01 12:00 +24:00", "yyyy-MM-dd HH:mm ZZ"],
            ["2024-06-01 12:00 -24:00", "yyyy-MM-dd HH:mm ZZ"],
            ["2024-06-01 12:00 +25", "yyyy-MM-dd HH:mm Z"],
            ["2024-06-01 12:00 -24", "yyyy-MM-dd HH:mm Z"],
            ["2024-06-01 12:00 +1:60", "yyyy-MM-dd HH:mm Z"],
            ["2024-06-01 12:00 +0160", "yyyy-MM-dd HH:mm ZZZ"],
            ["2024-06-01 12:00 +2400", "yyyy-MM-dd HH:mm ZZZ"],
            ["2024-06-01 12:00 +59", "yyyy-MM-dd HH:mm ZZZ"],
            // Paired with IANA zone z (previously ignored invalid ZZ!)
            ["2024-06-01 12:00 +99:99 America/New_York", "yyyy-MM-dd HH:mm ZZ z"],
            ["2024-11-03 01:30 -04:60 America/New_York", "yyyy-MM-dd HH:mm ZZ z"],
            ["2024-04-07 02:30 +10:60 Australia/Sydney", "yyyy-MM-dd HH:mm ZZ z"],
            ["2024-06-01 12:00 +24:00 Pacific/Auckland", "yyyy-MM-dd HH:mm ZZ z"],
          ];

          for (const [input, fmt] of cases) {
            const parser = DateTime.buildFormatParser(fmt);
            const dt = DateTime.fromFormat(input, fmt, { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");

            const dt2 = DateTime.fromFormatParser(input, parser, { setZone: true });
            expect(dt2.isValid).toBe(false);
            expect(dt2.invalidReason).toBe("unparsable");
          }

          // Non-Latin digits (Arabic-Indic)
          const badArabMin = DateTime.fromFormat("٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٠١:٦٠", "yyyy-MM-dd HH:mm ZZ", {
            locale: "ar-EG",
            numberingSystem: "arab",
            setZone: true,
          });
          expect(badArabMin.isValid).toBe(false);
          expect(badArabMin.invalidReason).toBe("unparsable");

          const badArabHr = DateTime.fromFormat("٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٢٤:٠٠", "yyyy-MM-dd HH:mm ZZ", {
            locale: "ar-EG",
            numberingSystem: "arab",
            setZone: true,
          });
          expect(badArabHr.isValid).toBe(false);
          expect(badArabHr.invalidReason).toBe("unparsable");

          // Valid non-Latin offset still parses
          const goodArab = DateTime.fromFormat("٢٠٢٤-٠٦-٠١ ١٢:٠٠ +١٣:٤٥", "yyyy-MM-dd HH:mm ZZ", {
            locale: "ar-EG",
            numberingSystem: "arab",
            setZone: true,
          });
          expect(goodArab.isValid).toBe(true);
          expect(goodArab.offset).toBe(825);
        });
      });

      test("rejects duplicate offset tokens and returns rawMatches: null in DateTime.fromFormatExplain", () => {
        withFrozenSettings(nowTs, () => {
          const duplicateCases = [
            ["2024-06-01 12:00 +01:60 +02:00", "yyyy-MM-dd HH:mm ZZ ZZ"],
            ["2024-06-01 12:00 +24 +02:00", "yyyy-MM-dd HH:mm Z ZZ"],
            ["2024-06-01 12:00 +99:99 +00:00", "yyyy-MM-dd HH:mm ZZZ ZZZ"],
            ["2024-06-01 12:00 +9999 +0000", "yyyy-MM-dd HH:mm ZZZ ZZZ"],
            ["2024-06-01 12:00 +99:99 +00:00", "yyyy-MM-dd HH:mm ZZ ZZ"],
            ["2024-06-01 12:00 +02:00 +01:60", "yyyy-MM-dd HH:mm ZZ ZZ"],
            ["2024-06-01 12:00 +02:00 +24", "yyyy-MM-dd HH:mm ZZ Z"],
            ["2024-06-01 12:00 +0000 +9999", "yyyy-MM-dd HH:mm ZZZ ZZZ"],
          ];

          for (const [input, fmt] of duplicateCases) {
            const parser = DateTime.buildFormatParser(fmt);
            for (const setZone of [true, false]) {
              const dt = DateTime.fromFormat(input, fmt, { setZone });
              expect(dt.isValid).toBe(false);
              expect(dt.invalidReason).toBe("unparsable");

              const dt2 = DateTime.fromFormatParser(input, parser, { setZone });
              expect(dt2.isValid).toBe(false);
              expect(dt2.invalidReason).toBe("unparsable");
            }

            const explained = DateTime.fromFormatExplain(input, fmt);
            expect(explained.rawMatches).toBeNull();
            expect(explained.matches).toEqual({});
            expect(explained.result).toEqual({});
          }

          // Duplicate non-Latin offset tokens (1st invalid + 2nd valid, and reverse)
          const arabOpts = { locale: "ar-EG", numberingSystem: "arab" };
          for (const [input, fmt] of [
            ["٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٠١:٦٠ +٠٢:٠٠", "yyyy-MM-dd HH:mm ZZ ZZ"],
            ["٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٢٤ +٠٢:٠٠", "yyyy-MM-dd HH:mm Z ZZ"],
            ["٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٩٩٩٩ +٠٠٠٠", "yyyy-MM-dd HH:mm ZZZ ZZZ"],
            ["٢٠٢٤-٠٦-٠١ ١٢:٠٠ +٠٢:٠٠ +٠١:٦٠", "yyyy-MM-dd HH:mm ZZ ZZ"],
          ]) {
            const dt = DateTime.fromFormat(input, fmt, { ...arabOpts, setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");

            const explained = DateTime.fromFormatExplain(input, fmt, arabOpts);
            expect(explained.rawMatches).toBeNull();
            expect(explained.matches).toEqual({});
            expect(explained.result).toEqual({});
          }

          // DateTime.fromFormatExplain rejects out-of-range offsets with rawMatches: null across Z/ZZ/ZZZ
          for (const token of ["Z", "ZZ", "ZZZ"]) {
            const fmt = `yyyy-MM-dd HH:mm ${token}`;
            for (const badOffset of ["+01:60", "+24", "+99:99"]) {
              const explained = DateTime.fromFormatExplain(`2024-06-01 12:00 ${badOffset}`, fmt);
              expect(explained.rawMatches).toBeNull();
              expect(explained.matches).toEqual({});
              expect(explained.result).toEqual({});
            }

            for (const badArabOffset of ["+٠١:٦٠", "+٢٤", "+٩٩:٩٩"]) {
              const explained = DateTime.fromFormatExplain(
                `٢٠٢٤-٠٦-٠١ ١٢:٠٠ ${badArabOffset}`,
                fmt,
                arabOpts
              );
              expect(explained.rawMatches).toBeNull();
              expect(explained.matches).toEqual({});
              expect(explained.result).toEqual({});
            }
          }

          // Compact out-of-range offsets for ZZZ (both Latin and Arabic-Indic digits)
          for (const badCompact of ["+0160", "+9999"]) {
            const explained = DateTime.fromFormatExplain(
              `2024-06-01 12:00 ${badCompact}`,
              "yyyy-MM-dd HH:mm ZZZ"
            );
            expect(explained.rawMatches).toBeNull();
            expect(explained.matches).toEqual({});
            expect(explained.result).toEqual({});
          }

          for (const badArabCompact of ["+٠١٦٠", "+٩٩٩٩"]) {
            const explained = DateTime.fromFormatExplain(
              `٢٠٢٤-٠٦-٠١ ١٢:٠٠ ${badArabCompact}`,
              "yyyy-MM-dd HH:mm ZZZ",
              arabOpts
            );
            expect(explained.rawMatches).toBeNull();
            expect(explained.matches).toEqual({});
            expect(explained.result).toEqual({});
          }
        });
      });

      test("rejects out-of-range minutes and hours in FixedOffsetZone.parseSpecifier and DateTime#setZone", () => {
        withFrozenSettings(nowTs, () => {
          const base = DateTime.utc(2024, 6, 1, 12, 0, 0);
          for (const spec of [
            "UTC+1:60",
            "UTC-0:60",
            "UTC+00:99",
            "UTC+12:75",
            "UTC+24",
            "UTC-24",
            "UTC+24:00",
            "UTC-25:30",
          ]) {
            expect(FixedOffsetZone.parseSpecifier(spec)).toBe(null);
            const dt = base.setZone(spec);
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }
        });
      });

      test("preserves valid boundary offsets and DST fall-back disambiguation across all parsers", () => {
        withFrozenSettings(nowTs, () => {
          const validOffsets = [
            ["+00:00", "+0000", "UTC+0:00", 0],
            ["-00:00", "-0000", "UTC-0:00", 0],
            ["+00:30", "+0030", "UTC+0:30", 30],
            ["-00:30", "-0030", "UTC-0:30", -30],
            ["-03:30", "-0330", "UTC-3:30", -210],
            ["+05:45", "+0545", "UTC+5:45", 345],
            ["+10:30", "+1030", "UTC+10:30", 630],
            ["+12:45", "+1245", "UTC+12:45", 765],
            ["+13:45", "+1345", "UTC+13:45", 825],
            ["+14:00", "+1400", "UTC+14:00", 840],
            ["-12:00", "-1200", "UTC-12:00", -720],
            ["+23:59", "+2359", "UTC+23:59", 1439],
            ["-23:59", "-2359", "UTC-23:59", -1439],
          ];

          for (const [colonOff, compactOff, utcSpec, expectedMin] of validOffsets) {
            const iso = DateTime.fromISO(`2024-06-01T12:00:00${colonOff}`, { setZone: true });
            expect(iso.isValid).toBe(true);
            expect(iso.offset).toBe(expectedMin);

            const sql = DateTime.fromSQL(`2024-06-01 12:00:00 ${colonOff}`, { setZone: true });
            expect(sql.isValid).toBe(true);
            expect(sql.offset).toBe(expectedMin);

            const rfc = DateTime.fromRFC2822(`Sat, 01 Jun 2024 12:00:00 ${compactOff}`, {
              setZone: true,
            });
            expect(rfc.isValid).toBe(true);
            expect(rfc.offset).toBe(expectedMin);

            const fmt = DateTime.fromFormat(`2024-06-01 12:00 ${colonOff}`, "yyyy-MM-dd HH:mm ZZ", {
              setZone: true,
            });
            expect(fmt.isValid).toBe(true);
            expect(fmt.offset).toBe(expectedMin);

            const fmtCompact = DateTime.fromFormat(
              `2024-06-01 12:00 ${compactOff}`,
              "yyyy-MM-dd HH:mm ZZZ",
              { setZone: true }
            );
            expect(fmtCompact.isValid).toBe(true);
            expect(fmtCompact.offset).toBe(expectedMin);

            const z = FixedOffsetZone.parseSpecifier(utcSpec);
            expect(z).not.toBe(null);
            expect(z.isValid).toBe(true);
            expect(z.offset()).toBe(expectedMin);
          }

          // Valid DST fall-back disambiguation still works accurately in Northern & Southern Hemispheres
          const ny1 = DateTime.fromISO("2024-11-03T01:30:00-04:00[America/New_York]", {
            setZone: true,
          });
          const ny2 = DateTime.fromISO("2024-11-03T01:30:00-05:00[America/New_York]", {
            setZone: true,
          });
          expect(ny1.isValid && ny2.isValid).toBe(true);
          expect(ny2.toMillis() - ny1.toMillis()).toBe(3600000);

          const syd1 = DateTime.fromISO("2024-04-07T02:30:00+11:00[Australia/Sydney]", {
            setZone: true,
          });
          const syd2 = DateTime.fromISO("2024-04-07T02:30:00+10:00[Australia/Sydney]", {
            setZone: true,
          });
          expect(syd1.isValid && syd2.isValid).toBe(true);
          expect(syd2.toMillis() - syd1.toMillis()).toBe(3600000);

          const lhi1 = DateTime.fromFormat(
            "2024-04-07 01:45 +11:00 Australia/Lord_Howe",
            "yyyy-MM-dd HH:mm ZZ z",
            { setZone: true }
          );
          const lhi2 = DateTime.fromFormat(
            "2024-04-07 01:45 +10:30 Australia/Lord_Howe",
            "yyyy-MM-dd HH:mm ZZ z",
            { setZone: true }
          );
          expect(lhi1.isValid && lhi2.isValid).toBe(true);
          expect(lhi2.toMillis() - lhi1.toMillis()).toBe(1800000);
        });
      });

      test("honors Settings.throwOnInvalid = true for out-of-range offsets", () => {
        withFrozenSettings(nowTs, () => {
          Settings.throwOnInvalid = true;
          expect(() => DateTime.fromISO("2024-06-01T12:00:00+01:60")).toThrow(InvalidDateTimeError);
          expect(() => DateTime.fromISO("2024-06-01T12:00:00+99:99[America/New_York]")).toThrow(
            InvalidDateTimeError
          );
          expect(() => DateTime.fromSQL("2024-06-01 12:00:00+01:60")).toThrow(InvalidDateTimeError);
          expect(() => DateTime.fromRFC2822("Sat, 01 Jun 2024 12:00:00 +0160")).toThrow(
            InvalidDateTimeError
          );
          expect(() =>
            DateTime.fromFormat("2024-06-01 12:00 +01:60", "yyyy-MM-dd HH:mm ZZ")
          ).toThrow(InvalidDateTimeError);
          expect(() =>
            DateTime.fromFormat("2024-06-01 12:00 +01:60 +02:00", "yyyy-MM-dd HH:mm ZZ ZZ", {
              setZone: true,
            })
          ).toThrow(InvalidDateTimeError);
          expect(() => DateTime.utc(2024, 6, 1).setZone("UTC+1:60")).toThrow(InvalidDateTimeError);
          expect(() => Interval.fromISO("2024-06-01T12:00:00+01:60/PT1H")).toThrow(
            InvalidIntervalError
          );
        });
      });
    });
  }
});
