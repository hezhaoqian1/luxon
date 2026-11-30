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

const ALL_NON_LATIN_NS = [
  "arab",
  "arabext",
  "bali",
  "beng",
  "deva",
  "fullwide",
  "gujr",
  "hanidec",
  "khmr",
  "knda",
  "laoo",
  "limb",
  "mlym",
  "mong",
  "mymr",
  "orya",
  "tamldec",
  "telu",
  "thai",
  "tibt",
];

describe("Non-Latin numberingSystem offset tokens (Z, ZZ, ZZZ)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips toFormat/fromFormat with Z, ZZ, ZZZ, and ZZ z across all non-Latin numbering systems", () => {
        withFrozenNow(nowTs, () => {
          const samples = [
            // America/New_York fall-back DST fold (both -04:00 EDT and -05:00 EST)
            DateTime.fromISO("2024-11-03T01:30:45-04:00", { zone: "America/New_York" }),
            DateTime.fromISO("2024-11-03T01:30:45-05:00", { zone: "America/New_York" }),
            // Australia/Lord_Howe 30-minute fall-back DST fold (+11:00 and +10:30)
            DateTime.fromISO("2024-04-07T01:45:00+11:00", { zone: "Australia/Lord_Howe" }),
            DateTime.fromISO("2024-04-07T01:45:00+10:30", { zone: "Australia/Lord_Howe" }),
            // Sub-hour negative offset (-0:30 narrow, -00:30 short, -0030 techie)
            DateTime.utc(2024, 5, 14, 12, 30, 45).toUTC(-30),
            // +00:00
            DateTime.utc(2024, 5, 14, 12, 30, 45),
          ];

          for (const ns of ALL_NON_LATIN_NS) {
            for (const baseDt of samples) {
              const dt = baseDt.reconfigure({ locale: "en-US", numberingSystem: ns });
              const formats =
                baseDt.zone.type === "iana"
                  ? [
                      "yyyy-MM-dd HH:mm:ss Z",
                      "yyyy-MM-dd HH:mm:ss ZZ",
                      "yyyy-MM-dd HH:mm:ss ZZZ",
                      "yyyy-MM-dd HH:mm:ss ZZ z",
                    ]
                  : ["yyyy-MM-dd HH:mm:ss Z", "yyyy-MM-dd HH:mm:ss ZZ", "yyyy-MM-dd HH:mm:ss ZZZ"];

              for (const fmt of formats) {
                const formatted = dt.toFormat(fmt);
                const parsed = DateTime.fromFormat(formatted, fmt, {
                  locale: "en-US",
                  numberingSystem: ns,
                  setZone: true,
                });
                expect(parsed.isValid).toBe(true);
                expect(parsed.offset).toBe(dt.offset);
                expect(parsed.toMillis()).toBe(dt.toMillis());
                if (fmt.endsWith(" z")) {
                  expect(parsed.zoneName).toBe(dt.zoneName);
                }
              }
            }
          }
        });
      });

      test("round-trips BCP-47 -u-nu-*, Settings.defaultNumberingSystem, and buildFormatParser/fromFormatParser", () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.fromISO("2024-11-03T01:30:45-04:00", { zone: "America/New_York" });
          const fmt = "yyyy-MM-dd HH:mm:ss ZZ";

          // BCP-47 explicit -u-nu-* tag
          for (const locale of [
            "ar-EG-u-nu-arab",
            "en-US-u-nu-deva",
            "fa-u-ca-gregory-nu-arabext",
          ]) {
            const localized = dt.reconfigure({ locale });
            const formatted = localized.toFormat(fmt);
            const parsed = DateTime.fromFormat(formatted, fmt, { locale, setZone: true });
            expect(parsed.isValid).toBe(true);
            expect(parsed.offset).toBe(-240);
            expect(parsed.toMillis()).toBe(dt.toMillis());
          }

          // buildFormatParser / fromFormatParser
          const arabStr = dt
            .reconfigure({ locale: "en-US", numberingSystem: "arab" })
            .toFormat(fmt);
          const parser = DateTime.buildFormatParser(fmt, {
            locale: "en-US",
            numberingSystem: "arab",
          });
          const parsedViaParser = DateTime.fromFormatParser(arabStr, parser, {
            locale: "en-US",
            numberingSystem: "arab",
            setZone: true,
          });
          expect(parsedViaParser.isValid).toBe(true);
          expect(parsedViaParser.offset).toBe(-240);
          expect(parsedViaParser.toMillis()).toBe(dt.toMillis());

          // Settings.defaultNumberingSystem
          const oldNu = Settings.defaultNumberingSystem;
          try {
            Settings.defaultNumberingSystem = "arab";
            Settings.resetCaches();
            const defDt = DateTime.fromISO("2024-11-03T01:30:45-04:00", {
              zone: "America/New_York",
              locale: "en-US",
            });
            const formatted = defDt.toFormat(fmt);
            const parsed = DateTime.fromFormat(formatted, fmt, {
              locale: "en-US",
              setZone: true,
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.offset).toBe(-240);
            expect(parsed.toMillis()).toBe(defDt.toMillis());
          } finally {
            Settings.defaultNumberingSystem = oldNu;
            Settings.resetCaches();
          }
        });
      });

      test("preserves localized offset parsing and strictly rejects mixed-script or foreign-script offsets", () => {
        withFrozenNow(nowTs, () => {
          const explicitArab = { locale: "en-US", numberingSystem: "arab", setZone: true };
          const implicitArab = { locale: "ar-EG", setZone: true };

          // Both pure ASCII and pure localized offsets succeed under explicit and implicit arab
          for (const opts of [explicitArab, implicitArab]) {
            for (const [input, fmt, expectedOffset] of [
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -04:00", "yyyy-MM-dd HH:mm:ss ZZ", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠٤:٠٠", "yyyy-MM-dd HH:mm:ss ZZ", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -0400", "yyyy-MM-dd HH:mm:ss ZZZ", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠٤٠٠", "yyyy-MM-dd HH:mm:ss ZZZ", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -4", "yyyy-MM-dd HH:mm:ss Z", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٤", "yyyy-MM-dd HH:mm:ss Z", -240],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -00:00", "yyyy-MM-dd HH:mm:ss ZZ", 0],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠٠:٠٠", "yyyy-MM-dd HH:mm:ss ZZ", 0],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -0:30", "yyyy-MM-dd HH:mm:ss Z", -30],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠:٣٠", "yyyy-MM-dd HH:mm:ss Z", -30],
            ]) {
              const dt = DateTime.fromFormat(input, fmt, opts);
              expect(dt.isValid).toBe(true);
              expect(dt.offset).toBe(expectedOffset);
              if (expectedOffset === 0) {
                expect(Object.is(dt.offset, 0)).toBe(true);
              }
            }

            // Mixed scripts inside a single offset (within hour, within minute, or hour vs minute) MUST fail
            for (const [badInput, fmt] of [
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -0٤:00", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠4:00", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -04:0٠", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -04:٠0", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -04:٠٠", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠٤:00", "yyyy-MM-dd HH:mm:ss ZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -04٠٠", "yyyy-MM-dd HH:mm:ss ZZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -٠٤00", "yyyy-MM-dd HH:mm:ss ZZZ"],
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ -0٤", "yyyy-MM-dd HH:mm:ss Z"],
              // Foreign non-Latin script (Devanagari under arab) MUST fail
              ["٢٠٢٤-١١-٠٣ ٠١:٣٠:٤٥ +०५:३०", "yyyy-MM-dd HH:mm:ss ZZ"],
            ]) {
              expect(DateTime.fromFormat(badInput, fmt, opts).isValid).toBe(false);
              expect(DateTime.fromFormatExplain(badInput, fmt, opts).rawMatches).toBeNull();
            }
          }

          // Non-offset fields remain strictly single-script under explicit numberingSystem
          expect(
            DateTime.fromFormat(
              "2024-11-03 01:30:45 -04:00",
              "yyyy-MM-dd HH:mm:ss ZZ",
              explicitArab
            ).isValid
          ).toBe(false);

          // Explicit latn and unknown numberingSystem strictly reject Arabic offset digits
          for (const strictAsciiOpts of [
            { locale: "en-US", setZone: true },
            { locale: "ar-EG", numberingSystem: "latn", setZone: true },
            { locale: "ar-EG-u-nu-latn", setZone: true },
            { locale: "ar-EG", numberingSystem: "roman", setZone: true },
          ]) {
            expect(
              DateTime.fromFormat(
                "2024-11-03 01:30:45 +٠٥:٣٠",
                "yyyy-MM-dd HH:mm:ss ZZ",
                strictAsciiOpts
              ).isValid
            ).toBe(false);
            const ok = DateTime.fromFormat(
              "2024-11-03 01:30:45 +05:30",
              "yyyy-MM-dd HH:mm:ss ZZ",
              strictAsciiOpts
            );
            expect(ok.isValid).toBe(true);
            expect(ok.offset).toBe(330);
          }

          // Adjacent non-Latin digits immediately after an ASCII ZZZ offset are not swallowed
          const adj = DateTime.fromFormat("+04١٥", "ZZZdd", explicitArab);
          expect(adj.isValid).toBe(true);
          expect(adj.offset).toBe(240);
          expect(adj.day).toBe(15);
        });
      });
    });
  }
});
