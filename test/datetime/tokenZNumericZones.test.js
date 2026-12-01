/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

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

const NUMERIC_IANA_ZONES = [
  "Etc/GMT+5",
  "Etc/GMT-14",
  "Etc/GMT+12",
  "Etc/GMT0",
  "Etc/GMT+0",
  "Etc/GMT-0",
  "Etc/GMT-1",
  "Etc/GMT+1",
  "EST5EDT",
  "CST6CDT",
  "MST7MDT",
  "PST8PDT",
  "GMT0",
  "GMT+0",
  "GMT-0",
];

describe("Token 'z' parsing for IANA zones containing digits", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips valid numeric IANA zones across toFormat/fromFormat formats", () => {
        withFrozenNow(nowTs, () => {
          const formats = [
            "yyyy-MM-dd HH:mm:ss z",
            "yyyy-MM-dd HH:mm:ss ZZ z",
            "yyyy-MM-dd'T'HH:mm:ss.SSSZZ[z]",
            "z yyyy-MM-dd HH:mm:ss",
          ];

          for (const zone of NUMERIC_IANA_ZONES) {
            const dt = DateTime.fromISO("2024-06-15T12:30:45Z", { zone });
            expect(dt.isValid).toBe(true);

            for (const fmt of formats) {
              const formatted = dt.toFormat(fmt);
              const parsed = DateTime.fromFormat(formatted, fmt, { setZone: true });
              expect(parsed.isValid).toBe(true);
              expect(parsed.zoneName).toBe(dt.zoneName);
              expect(parsed.offset).toBe(dt.offset);
              expect(parsed.toMillis()).toBe(dt.toMillis());

              // setZone: false converts to local/default zone while preserving instant
              const parsedLocal = DateTime.fromFormat(formatted, fmt, { setZone: false });
              expect(parsedLocal.isValid).toBe(true);
              expect(parsedLocal.toMillis()).toBe(dt.toMillis());
            }
          }
        });
      });

      test("round-trips DST fold disambiguation on EST5EDT and works with non-Latin numberingSystem", () => {
        withFrozenNow(nowTs, () => {
          const fmt = "yyyy-MM-dd HH:mm:ss ZZ z";
          const foldEdt = DateTime.fromISO("2024-11-03T01:30:45-04:00", { zone: "EST5EDT" });
          const foldEst = DateTime.fromISO("2024-11-03T01:30:45-05:00", { zone: "EST5EDT" });

          for (const dt of [foldEdt, foldEst]) {
            const parsed = DateTime.fromFormat(dt.toFormat(fmt), fmt, { setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.zoneName).toBe("EST5EDT");
            expect(parsed.offset).toBe(dt.offset);
            expect(parsed.toMillis()).toBe(dt.toMillis());

            // Also works under explicit non-Latin numberingSystem
            for (const ns of ["arab", "arabext"]) {
              const locDt = dt.reconfigure({ locale: "en-US", numberingSystem: ns });
              const parsedLoc = DateTime.fromFormat(locDt.toFormat(fmt), fmt, {
                locale: "en-US",
                numberingSystem: ns,
                setZone: true,
              });
              expect(parsedLoc.isValid).toBe(true);
              expect(parsedLoc.zoneName).toBe("EST5EDT");
              expect(parsedLoc.offset).toBe(dt.offset);
              expect(parsedLoc.toMillis()).toBe(dt.toMillis());
            }
          }
        });
      });

      test("round-trips every runtime Intl.supportedValuesOf('timeZone') through ZZ z", () => {
        withFrozenNow(nowTs, () => {
          const supported =
            typeof Intl.supportedValuesOf === "function"
              ? Intl.supportedValuesOf("timeZone")
              : NUMERIC_IANA_ZONES;
          const fmt = "yyyy-MM-dd HH:mm:ss ZZ z";

          for (const zone of supported) {
            const dt = DateTime.fromISO("2024-06-15T12:30:45Z", { zone });
            const parsed = DateTime.fromFormat(dt.toFormat(fmt), fmt, { setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.zoneName).toBe(dt.zoneName);
            expect(parsed.toMillis()).toBe(dt.toMillis());
          }
        });
      });

      test("handles separators, adjacent tokens, fromFormatExplain, and strict rejections", () => {
        withFrozenNow(nowTs, () => {
          // Separator and adjacent-token boundary checks
          const withTrailingYear = DateTime.fromFormat(
            "2024-06-15 08:30:00 Etc/GMT+5 2024",
            "yyyy-MM-dd HH:mm:ss z yyyy",
            { setZone: true }
          );
          expect(withTrailingYear.isValid).toBe(true);
          expect(withTrailingYear.zoneName).toBe("Etc/GMT+5");
          expect(withTrailingYear.year).toBe(2024);

          const withComma = DateTime.fromFormat("Etc/GMT+5, 2024", "z, yyyy", { setZone: true });
          expect(withComma.isValid).toBe(true);
          expect(withComma.zoneName).toBe("Etc/GMT+5");
          expect(withComma.year).toBe(2024);

          const withDot = DateTime.fromFormat("Etc/GMT-14.2024", "z.yyyy", { setZone: true });
          expect(withDot.isValid).toBe(true);
          expect(withDot.zoneName).toBe("Etc/GMT-14");
          expect(withDot.year).toBe(2024);

          const adjacentYear = DateTime.fromFormat("Etc/GMT+52024", "zyyyy", { setZone: true });
          expect(adjacentYear.isValid).toBe(true);
          expect(adjacentYear.zoneName).toBe("Etc/GMT+5");
          expect(adjacentYear.year).toBe(2024);

          const adjacentAfterOffset = DateTime.fromFormat(
            "2024-06-15T08:30:00-04:00EST5EDT",
            "yyyy-MM-dd'T'HH:mm:ssZZz",
            { setZone: true }
          );
          expect(adjacentAfterOffset.isValid).toBe(true);
          expect(adjacentAfterOffset.zoneName).toBe("EST5EDT");
          expect(adjacentAfterOffset.offset).toBe(-240);

          const ex = DateTime.fromFormatExplain("Etc/GMT+5 2024-06-15", "z yyyy-MM-dd");
          expect(ex.matches.z).toBe("Etc/GMT+5");
          expect(ex.zone.name).toBe("Etc/GMT+5");

          // Raw numeric offsets and digits-only strings MUST NOT match token 'z'
          // (guards against ECMA-402/ICU offset timeZones like "+05" or "-0400")
          for (const nonZone of ["+05", "-05", "+0500", "-0400", "+05:30", "12345", "05"]) {
            const dt = DateTime.fromFormat(
              `2024-06-15 08:30:00 ${nonZone}`,
              "yyyy-MM-dd HH:mm:ss z",
              { setZone: true }
            );
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
            expect(
              DateTime.fromFormatExplain(`2024-06-15 08:30:00 ${nonZone}`, "yyyy-MM-dd HH:mm:ss z")
                .rawMatches
            ).toBeNull();
          }

          // Comma and dot are not valid zone characters (fixes accidental +- / range)
          for (const badPunct of ["America/New_York,", "America/New_York."]) {
            const dt = DateTime.fromFormat(badPunct, "z", { setZone: true });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unparsable");
            expect(DateTime.fromFormatExplain(badPunct, "z").rawMatches).toBeNull();
          }

          // Syntactically matching non-IANA, non-FixedOffset specifiers fail with unsupported zone
          for (const badZone of ["UTC+24", "GMT+5", "Fantasia/Castle"]) {
            const dt = DateTime.fromFormat(`2024-06-15 ${badZone}`, "yyyy-MM-dd z", {
              setZone: true,
            });
            expect(dt.isValid).toBe(false);
            expect(dt.invalidReason).toBe("unsupported zone");
          }
        });
      });
    });
  }
});
