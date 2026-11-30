/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

const HOUR_MS = 3600000;
const MAX_DATE = 8.64e15;

const NOW_SAMPLES = {
  winter: Date.UTC(2026, 0, 15, 12, 0, 0),
  summer: Date.UTC(2026, 6, 15, 12, 0, 0),
};

function withFrozenNow(ts, fn) {
  const oldNow = Settings.now;
  const oldZone = Settings.defaultZone;
  const oldLocale = Settings.defaultLocale;
  const oldNu = Settings.defaultNumberingSystem;
  const oldCal = Settings.defaultOutputCalendar;
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.now = () => ts;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.now = oldNow;
    Settings.defaultZone = oldZone;
    Settings.defaultLocale = oldLocale;
    Settings.defaultNumberingSystem = oldNu;
    Settings.defaultOutputCalendar = oldCal;
    Settings.throwOnInvalid = oldThrow;
    Settings.resetCaches();
  }
}

function withThrowOnInvalid(val, fn) {
  const oldThrow = Settings.throwOnInvalid;
  try {
    Settings.throwOnInvalid = val;
    return fn();
  } finally {
    Settings.throwOnInvalid = oldThrow;
  }
}

function formatFr(count, unit, numeric) {
  return new Intl.RelativeTimeFormat("fr", { numeric }).format(count, unit);
}

describe("DateTime#toRelative and DateTime#toRelativeCalendar boundary, padding, and invalid-base hardening", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("toRelativeCalendar remains accurate and non-throwing at -MAX_DATE and +MAX_DATE across zones, locales, and units", () => {
        withFrozenNow(nowTs, () => {
          const baseUtcEn = DateTime.utc(2024, 1, 1, { locale: "en-US" });
          const baseUtcFr = DateTime.utc(2024, 1, 1, { locale: "fr" });
          const baseP5En = DateTime.fromISO("2024-01-01T00:00:00+05:00", {
            setZone: true,
            locale: "en-US",
          });
          const baseP5Fr = DateTime.fromISO("2024-01-01T00:00:00+05:00", {
            setZone: true,
            locale: "fr",
          });
          const baseM5Fr = DateTime.fromISO("2024-01-01T00:00:00-05:00", {
            setZone: true,
            locale: "fr",
          });
          const baseParisFr = DateTime.fromISO("2024-01-01T00:00:00[Europe/Paris]", {
            setZone: true,
            locale: "fr",
          });

          const minUtcEn = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC",
            locale: "en-US",
          });
          const minUtcFr = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC",
            locale: "fr",
          });
          const maxUtcFr = DateTime.fromMillis(MAX_DATE, {
            zone: "UTC",
            locale: "fr",
          });
          const minP5En = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC+5",
            locale: "en-US",
          });
          const minP5Fr = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC+5",
            locale: "fr",
          });
          const minM5Fr = DateTime.fromMillis(-MAX_DATE + 5 * HOUR_MS, {
            zone: "UTC-5",
            locale: "fr",
          });
          const maxM5Fr = DateTime.fromMillis(MAX_DATE, {
            zone: "UTC-5",
            locale: "fr",
          });
          const minP530Fr = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC+5:30",
            locale: "fr",
          });
          const minParisFr = DateTime.fromMillis(-MAX_DATE, {
            zone: "Europe/Paris",
            locale: "fr",
          });

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              // Same-zone -MAX_DATE in UTC+5 must never degrade to "today" / "aujourd'hui" or throw RangeError
              expect(minP5En.toRelativeCalendar({ base: baseP5En })).toBe("273845 years ago");
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr })).toBe(
                formatFr(-273845, "years", "auto")
              );
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr, unit: "years" })).toBe(
                formatFr(-273845, "years", "auto")
              );
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr, unit: "quarters" })).toBe(
                formatFr(-1095379, "quarters", "auto")
              );
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr, unit: "months" })).toBe(
                formatFr(-3286137, "months", "auto")
              );
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr, unit: "weeks" })).toBe(
                formatFr(-14288532, "weeks", "auto")
              );
              expect(minP5Fr.toRelativeCalendar({ base: baseP5Fr, unit: "days" })).toBe(
                formatFr(-100019723, "days", "auto")
              );

              // Same-zone UTC, UTC-5, and LMT IANA (Europe/Paris +00:09:21) across -MAX_DATE and +MAX_DATE
              expect(minUtcEn.toRelativeCalendar({ base: baseUtcEn })).toBe("273845 years ago");
              expect(minUtcFr.toRelativeCalendar({ base: baseUtcFr, unit: "years" })).toBe(
                formatFr(-273845, "years", "auto")
              );
              expect(maxUtcFr.toRelativeCalendar({ base: minUtcFr })).toBe(
                formatFr(547581, "years", "auto")
              );
              expect(minUtcFr.toRelativeCalendar({ base: maxUtcFr })).toBe(
                formatFr(-547581, "years", "auto")
              );
              expect(minM5Fr.toRelativeCalendar({ base: baseM5Fr })).toBe(
                formatFr(-273845, "years", "auto")
              );
              expect(maxM5Fr.toRelativeCalendar({ base: baseM5Fr })).toBe(
                formatFr(273736, "years", "auto")
              );
              expect(minParisFr.toRelativeCalendar({ base: baseParisFr })).toBe(
                formatFr(-273845, "years", "auto")
              );

              // Cross-zone -MAX_DATE (calendar and sub-day units where startOf underflows -MAX_DATE)
              expect(minP5Fr.toRelativeCalendar({ base: baseUtcFr })).toBe(
                formatFr(-273845, "years", "auto")
              );
              expect(minP530Fr.toRelativeCalendar({ base: baseUtcFr, unit: "hours" })).toBe(
                formatFr(-2400473352, "hours", "auto")
              );
              expect(
                minParisFr.toRelativeCalendar({
                  base: baseUtcFr,
                  unit: "minutes",
                })
              ).toBe(formatFr(-144028401120, "minutes", "auto"));
            });
          }
        });
      });

      test("toRelative preserves locale, padding precision, and non-throwing behavior at +MAX_DATE and -MAX_DATE", () => {
        withFrozenNow(nowTs, () => {
          const baseUtcEn = DateTime.utc(2024, 1, 1, { locale: "en-US" });
          const baseUtcFr = DateTime.utc(2024, 1, 1, { locale: "fr" });
          const baseP5Fr = DateTime.fromISO("2024-01-01T00:00:00+05:00", {
            setZone: true,
            locale: "fr",
          });

          const maxUtcEn = DateTime.fromMillis(MAX_DATE, {
            zone: "UTC",
            locale: "en-US",
          });
          const maxUtcFr = DateTime.fromMillis(MAX_DATE, {
            zone: "UTC",
            locale: "fr",
          });
          const minUtcEn = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC",
            locale: "en-US",
          });
          const minUtcFr = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC",
            locale: "fr",
          });
          const maxP5Fr = DateTime.fromMillis(MAX_DATE - 5 * HOUR_MS, {
            zone: "UTC+5",
            locale: "fr",
          });
          const minP5Fr = DateTime.fromMillis(-MAX_DATE, {
            zone: "UTC+5",
            locale: "fr",
          });

          const nearMaxBaseFr = maxUtcFr.minus({ days: 1 }).plus(1);
          const nearMinBaseFr = minUtcFr.plus({ days: 1 }).minus(1);

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              // Padding at +MAX_DATE and -MAX_DATE must never throw InvalidDateTimeError or drop locale
              expect(maxUtcEn.toRelative({ base: baseUtcEn, padding: 10 })).toBe("in 273736 years");
              expect(maxUtcFr.toRelative({ base: baseUtcFr, padding: 10 })).toBe(
                formatFr(273736, "years", "always")
              );
              expect(minUtcEn.toRelative({ base: baseUtcEn, padding: 10 })).toBe(
                "273844 years ago"
              );
              expect(minUtcFr.toRelative({ base: baseUtcFr, padding: 10 })).toBe(
                formatFr(-273844, "years", "always")
              );

              // Positive and negative padding at exact boundary shifts base oppositely to keep padding exact
              expect(maxUtcFr.toRelative({ base: nearMaxBaseFr, padding: 10 })).toBe(
                formatFr(1, "days", "always")
              );
              expect(minUtcFr.toRelative({ base: nearMinBaseFr, padding: 10 })).toBe(
                formatFr(-1, "days", "always")
              );
              expect(maxUtcEn.toRelative({ base: maxUtcEn, padding: 1000 })).toBe("in 1 second");
              expect(minUtcEn.toRelative({ base: minUtcEn, padding: -1000 })).toBe("1 second ago");

              // Non-UTC max/min boundaries
              expect(maxP5Fr.toRelative({ base: baseP5Fr, padding: 10 })).toBe(
                formatFr(273736, "years", "always")
              );
              expect(minP5Fr.toRelative({ base: baseP5Fr, padding: 10 })).toBe(
                formatFr(-273844, "years", "always")
              );

              // Both endpoints at opposite extremes fall back cleanly without dropping locale
              expect(maxUtcFr.toRelative({ base: minUtcFr, padding: 10 })).toBe(
                formatFr(547581, "years", "always")
              );
              expect(minUtcFr.toRelative({ base: maxUtcFr, padding: 10 })).toBe(
                formatFr(-547581, "years", "always")
              );

              // Large finite padding exceeding single-sided +-MAX_DATE splits monotonically across endpoints
              // and overflows cleanly beyond 2 * MAX_DATE without reverting to "in 0 seconds"
              const d = DateTime.utc(2024, 6, 15, 12, { locale: "en-US" });
              expect(d.toRelative({ base: d, padding: 8e15 })).toBe("in 253509 years");
              expect(d.toRelative({ base: d, padding: 9e15 })).toBe("in 285198 years");
              expect(d.toRelative({ base: d, padding: 1e16 })).toBe("in 316887 years");
              expect(d.toRelative({ base: d, padding: 1e20 })).toBe("in 3168873850 years");
              expect(d.toRelative({ base: d, padding: 1e20, unit: "seconds" })).toBe(
                "in 100000000000000000 seconds"
              );
              expect(d.toRelative({ base: d, padding: -1e16 })).toBe("316887 years ago");
              expect(d.toRelative({ base: d, padding: -1e20 })).toBe("3168873850 years ago");
              expect(d.toRelative({ base: d, padding: Number.MAX_VALUE, round: false })).toMatch(
                /^in /
              );

              // Non-UTC / Southern Hemisphere IANA zones near +-MAX_DATE with overflowing finite padding
              for (const tz of ["Australia/Sydney", "Australia/Lord_Howe", "Pacific/Chatham"]) {
                const dtTz = DateTime.fromISO("2024-06-15T12:00:00", { zone: tz, locale: "en-US" });
                expect(dtTz.toRelative({ base: dtTz, padding: 1e16 })).toBe("in 316887 years");
                expect(dtTz.toRelative({ base: dtTz, padding: 1e20 })).toBe("in 3168873850 years");
              }

              // Non-finite or non-numeric padding degrades safely to 0 without throwing
              const fut5 = d.plus({ seconds: 5 });
              const past5 = d.minus({ seconds: 5 });
              for (const badPadding of [Infinity, -Infinity, NaN, "foo", true, {}]) {
                expect(fut5.toRelative({ base: d, padding: badPadding })).toBe("in 5 seconds");
                expect(past5.toRelative({ base: d, padding: badPadding })).toBe("5 seconds ago");
              }
            });
          }
        });
      });

      test("invalid or non-DateTime options.base returns null symmetrically under both throwOnInvalid modes and all locales", () => {
        withFrozenNow(nowTs, () => {
          const validEn = DateTime.utc(2024, 5, 14, 12, { locale: "en-US" });
          const validFr = DateTime.utc(2024, 5, 14, 12, { locale: "fr" });
          const invalidReason = DateTime.invalid("bad base");
          const invalidZone = DateTime.fromMillis(0, { zone: "Invalid/Zone" });

          const badBases = [invalidReason, invalidZone, {}, new Date(), "2024-05-14", 0, ""];

          for (const throwFlag of [false, true]) {
            withThrowOnInvalid(throwFlag, () => {
              // Invalid receiver always returns null
              expect(invalidReason.toRelative({ base: validEn })).toBeNull();
              expect(invalidReason.toRelativeCalendar({ base: validEn })).toBeNull();
              expect(invalidZone.toRelative({ base: validFr })).toBeNull();
              expect(invalidZone.toRelativeCalendar({ base: validFr })).toBeNull();

              // Invalid or non-DateTime options.base always returns null without leaking InvalidDurationError or RangeError
              for (const base of badBases) {
                expect(validEn.toRelative({ base })).toBeNull();
                expect(validFr.toRelative({ base })).toBeNull();
                expect(validEn.toRelative({ base, unit: "days" })).toBeNull();
                expect(validFr.toRelative({ base, unit: "days" })).toBeNull();
                expect(validEn.toRelative({ base, padding: 10 })).toBeNull();

                expect(validEn.toRelativeCalendar({ base })).toBeNull();
                expect(validFr.toRelativeCalendar({ base })).toBeNull();
                expect(validEn.toRelativeCalendar({ base, unit: "days" })).toBeNull();
                expect(validFr.toRelativeCalendar({ base, unit: "days" })).toBeNull();
                expect(validFr.toRelativeCalendar({ base, unit: "hours" })).toBeNull();
              }
            });
          }
        });
      });
    });
  }
});
