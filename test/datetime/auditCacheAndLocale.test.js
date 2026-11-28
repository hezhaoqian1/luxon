/* global test expect describe */

import { DateTime, Duration, Settings } from "../../src/luxon";
import { InvalidArgumentError } from "../../src/errors";
import { parseDigits } from "../../src/impl/digits";
import Locale from "../../src/impl/locale";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_DATE = 8_640_000_000_000_000;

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

describe("Audit Commit D: fromFormatParser explicitNumberingSystem, Locale/cache hardening, parseDigits, and MAX_DATE diff", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("dummyDateTimeCache resists poisoning under invalid Settings.defaultZone and Settings.resetCaches() cleanly rebuilds intlLFCache", () => {
        withFrozenNow(nowTs, () => {
          const oldZone = Settings.defaultZone;
          try {
            Settings.defaultZone = "Invalid/Zone";
            Settings.resetCaches();

            // Even while Settings.defaultZone is invalid, DateTime.parseFormatForOpts must still succeed
            let fmtUnderInvalidZone;
            expect(() => {
              fmtUnderInvalidZone = DateTime.parseFormatForOpts(DateTime.DATETIME_FULL, {
                locale: "en-US",
              });
            }).not.toThrow();
            expect(typeof fmtUnderInvalidZone).toBe("string");
            expect(fmtUnderInvalidZone.length).toBeGreaterThan(0);

            // Trigger macro parsing under invalid defaultZone (may return Invalid or throw)
            try {
              DateTime.fromFormat("1/2/2024", "D");
            } catch {
              // ignored; key invariant is post-recovery health below
            }

            // Restore valid defaultZone WITHOUT calling Settings.resetCaches()
            Settings.defaultZone = "America/New_York";

            let parsed;
            expect(() => {
              parsed = DateTime.fromFormat("1/2/2024", "D", {
                locale: "en-US",
              });
            }).not.toThrow();
            expect(parsed.isValid).toBe(true);
            expect(parsed.toISODate()).toBe("2024-01-02");

            let fmtAfterRecovery;
            expect(() => {
              fmtAfterRecovery = DateTime.parseFormatForOpts(DateTime.DATETIME_FULL, {
                locale: "en-US",
              });
            }).not.toThrow();
            expect(fmtAfterRecovery).toBe(fmtUnderInvalidZone);

            let expandedJa;
            expect(() => {
              expandedJa = DateTime.expandFormat("DD", { locale: "ja" });
            }).not.toThrow();
            expect(typeof expandedJa).toBe("string");
            expect(expandedJa.length).toBeGreaterThan(0);
          } finally {
            Settings.defaultZone = oldZone;
            Settings.resetCaches();
          }

          // Settings.resetCaches() clears intlLFCache and Duration#toHuman() cleanly rebuilds
          const durEn = Duration.fromObject({ hours: 1, minutes: 2 }, { locale: "en-US" });
          const humanBefore = durEn.toHuman();
          expect(humanBefore).toBe("1 hour, 2 minutes");

          Settings.resetCaches();

          const humanAfter = durEn.toHuman();
          expect(humanAfter).toBe(humanBefore);
          const humanFr = Duration.fromObject({ hours: 1, minutes: 2 }, { locale: "fr" }).toHuman();
          expect(typeof humanFr).toBe("string");
          expect(humanFr.length).toBeGreaterThan(0);
        });
      });

      test("DateTime.fromFormatParser validates explicitNumberingSystem parity (ar-EG-u-ca-* and Settings.defaultNumberingSystem)", () => {
        withFrozenNow(nowTs, () => {
          for (const tag of ["ar-EG-u-ca-gregory", "ar-EG-u-ca-islamic"]) {
            const implicitParser = DateTime.buildFormatParser("yyyy-MM-dd", {
              locale: tag,
            });
            const explicitParser = DateTime.buildFormatParser("yyyy-MM-dd", {
              locale: tag,
              numberingSystem: "arab",
            });

            // Matching parity succeeds
            const okImplicit = DateTime.fromFormatParser("2024-05-14", implicitParser, {
              locale: tag,
              zone: "UTC",
            });
            expect(okImplicit.isValid).toBe(true);
            expect(okImplicit.toISODate()).toBe("2024-05-14");

            const okExplicit = DateTime.fromFormatParser("٢٠٢٤-٠٥-١٤", explicitParser, {
              locale: tag,
              numberingSystem: "arab",
              zone: "UTC",
            });
            expect(okExplicit.isValid).toBe(true);
            expect(okExplicit.toISODate()).toBe("2024-05-14");

            // Cross-calling implicit parser with explicit numberingSystem (or vice versa) throws InvalidArgumentError
            expect(() =>
              DateTime.fromFormatParser("2024-05-14", implicitParser, {
                locale: tag,
                numberingSystem: "arab",
                zone: "UTC",
              })
            ).toThrow(InvalidArgumentError);

            expect(() =>
              DateTime.fromFormatParser("2024-05-14", explicitParser, {
                locale: tag,
                zone: "UTC",
              })
            ).toThrow(InvalidArgumentError);
          }

          // Mutating Settings.defaultNumberingSystem between buildFormatParser and fromFormatParser
          // changes explicitNumberingSystem parity and must throw InvalidArgumentError
          const oldNu = Settings.defaultNumberingSystem;
          try {
            Settings.defaultNumberingSystem = null;
            Settings.resetCaches();
            const builtImplicit = DateTime.buildFormatParser("yyyy-MM-dd", {
              locale: "ar-EG-u-ca-gregory",
            });

            Settings.defaultNumberingSystem = "arab";
            Settings.resetCaches();
            expect(() =>
              DateTime.fromFormatParser("2024-05-14", builtImplicit, {
                locale: "ar-EG-u-ca-gregory",
                zone: "UTC",
              })
            ).toThrow(InvalidArgumentError);
          } finally {
            Settings.defaultNumberingSystem = oldNu;
            Settings.resetCaches();
          }
        });
      });

      test("private-use locale 'x-u-nu-arab' does not throw RangeError and setLocale('en-US') does not leak implicit numberingSystem or outputCalendar", () => {
        withFrozenNow(nowTs, () => {
          // Pure private-use BCP-47 tag must not crash with RangeError
          let dtPrivate;
          expect(() => {
            dtPrivate = DateTime.fromObject({ year: 2024 }, { locale: "x-u-nu-arab", zone: "UTC" });
          }).not.toThrow();
          expect(dtPrivate.isValid).toBe(true);
          expect(dtPrivate.year).toBe(2024);

          // Switching from ar-EG-u-ca-gregory to en-US must NOT leak implicit "arab"
          const fromGreg = DateTime.utc(2024, 5, 15)
            .setLocale("ar-EG-u-ca-gregory")
            .setLocale("en-US");
          expect(fromGreg.locale).toBe("en-US");
          expect(fromGreg.numberingSystem).toBe(null);
          expect(fromGreg.toFormat("yyyy-MM-dd")).toBe("2024-05-15");

          // Switching from ar-EG-u-ca-islamic to en-US preserves explicit outputCalendar="islamic"
          // while clearing implicit numberingSystem so digits format in ASCII ("1445-11-07")
          const fromIslamic = DateTime.utc(2024, 5, 15)
            .setLocale("ar-EG-u-ca-islamic")
            .setLocale("en-US");
          expect(fromIslamic.locale).toBe("en-US");
          expect(fromIslamic.outputCalendar).toBe("islamic");
          expect(fromIslamic.numberingSystem).toBe(null);
          expect(fromIslamic.toFormat("yyyy-MM-dd")).toBe("1445-11-07");

          // Explicit -u-ca-buddhist is preserved across setLocale("en-US")
          const fromBuddhistExplicit = DateTime.utc(2024, 5, 1)
            .setLocale("th-TH-u-ca-buddhist")
            .setLocale("en-US");
          expect(fromBuddhistExplicit.locale).toBe("en-US");
          expect(fromBuddhistExplicit.outputCalendar).toBe("buddhist");
          expect(fromBuddhistExplicit.numberingSystem).toBe(null);
          expect(fromBuddhistExplicit.toFormat("yyyy-MM-dd")).toBe("2567-05-01");

          // NEW #3: implicit outputCalendar from th-TH-u-nu-thai / fa-IR-u-nu-latn must NOT leak into en-US
          const fromThaiNu = DateTime.utc(2024, 5, 1, { locale: "th-TH-u-nu-thai" }).setLocale(
            "en-US"
          );
          expect(fromThaiNu.locale).toBe("en-US");
          expect(fromThaiNu.outputCalendar).toBe(null);
          expect(fromThaiNu.numberingSystem).toBe("thai");
          expect(fromThaiNu.toFormat("yyyy-MM-dd")).toBe("๒๐๒๔-๐๕-๐๑");
          expect(fromThaiNu.toLocaleString()).toBe("๕/๑/๒๐๒๔");

          const fromPersianNu = DateTime.utc(2024, 5, 1, { locale: "fa-IR-u-nu-latn" }).setLocale(
            "en-US"
          );
          expect(fromPersianNu.locale).toBe("en-US");
          expect(fromPersianNu.outputCalendar).toBe(null);
          expect(fromPersianNu.numberingSystem).toBe("latn");
          expect(fromPersianNu.toLocaleString()).toBe("5/1/2024");
          expect(fromPersianNu.toFormat("yyyy-MM-dd")).toBe("2024-05-01");

          // Explicit numberingSystem via reconfigure({ numberingSystem: "arab" }) MUST be preserved
          const explicitArab = DateTime.utc(2024, 5, 15)
            .reconfigure({ numberingSystem: "arab" })
            .setLocale("en-US");
          expect(explicitArab.locale).toBe("en-US");
          expect(explicitArab.numberingSystem).toBe("arab");
          expect(explicitArab.toFormat("yyyy-MM-dd")).toBe("٢٠٢٤-٠٥-١٥");

          // Boundary 1: explicit -u-nu-arab in BCP-47 tag MUST still be preserved across setLocale("en-US")
          const explicitTagArab = DateTime.utc(2024, 5, 15)
            .setLocale("ar-EG-u-nu-arab")
            .setLocale("en-US");
          expect(explicitTagArab.locale).toBe("en-US");
          expect(explicitTagArab.numberingSystem).toBe("arab");
          expect(explicitTagArab.toFormat("yyyy-MM-dd")).toBe("٢٠٢٤-٠٥-١٥");

          // Boundary 2: Settings.defaultLocale = "ar-EG-u-ca-gregory" must not leak implicit
          // numberingSystem when switching to "en-US" via reconfigure / setLocale / Locale#redefaultToEN
          const oldDefaultLocale = Settings.defaultLocale;
          try {
            Settings.defaultLocale = "ar-EG-u-ca-gregory";
            Settings.resetCaches();

            const dtFromDefault = DateTime.fromMillis(Date.UTC(2024, 4, 15), { zone: "UTC" });
            const dtReconfEn = dtFromDefault.reconfigure({}).setLocale("en-US");
            expect(dtReconfEn.locale).toBe("en-US");
            expect(dtReconfEn.numberingSystem).toBe(null);
            expect(dtReconfEn.toFormat("yyyy-MM-dd")).toBe("2024-05-15");
            expect(dtFromDefault.toFormat("yyyy-MM-dd", { locale: "en-US" })).toBe("2024-05-15");

            const locDefault = Locale.create(null, null, null);
            const locRedefaultedEn = locDefault.redefaultToEN({ locale: "en-US" });
            expect(locRedefaultedEn.locale).toBe("en-US");
            expect(locRedefaultedEn.numberingSystem).toBe(null);
          } finally {
            Settings.defaultLocale = oldDefaultLocale;
            Settings.resetCaches();
          }
        });
      });

      test("toRelative and toRelativeCalendar whitelist RTF cache keys (BigInt extra options do not throw and styles never collide)", () => {
        withFrozenNow(nowTs, () => {
          const base = DateTime.utc(2024, 1, 1);
          const target = DateTime.utc(2024, 1, 3);

          // BigInt metadata in options must not crash JSON.stringify cache key generation
          expect(() => target.toRelative({ base, locale: "fr", meta: 1n })).not.toThrow();
          expect(target.toRelative({ base, locale: "fr", meta: 1n })).toBe("dans 2 jours");

          // Varying padding with BigInt extra property works cleanly without cache pollution
          for (const padding of [0, 100, 1000]) {
            expect(target.toRelative({ base, locale: "fr", padding, meta: 1n })).toBe(
              "dans 2 jours"
            );
          }

          // Distinct styles ("long" / "short" / "narrow") remain properly isolated in cache
          const refLong = target.toRelative({ base, locale: "fr", style: "long" });
          const refShort = target.toRelative({ base, locale: "fr", style: "short" });
          const refNarrow = target.toRelative({ base, locale: "fr", style: "narrow" });
          expect(refLong).toBe("dans 2 jours");
          expect(refShort).not.toBe(refLong);
          expect(refNarrow).not.toBe(refLong);
          expect(refNarrow).not.toBe(refShort);

          expect(target.toRelative({ base, locale: "fr", style: "short", meta: 1n })).toBe(
            refShort
          );
          expect(target.toRelative({ base, locale: "fr", style: "narrow", meta: 1n })).toBe(
            refNarrow
          );
          expect(target.toRelative({ base, locale: "fr", style: "long", meta: 1n })).toBe(refLong);

          // toRelativeCalendar with BigInt extra property also succeeds cleanly
          const refCalFr = target.toRelativeCalendar({ base, locale: "fr" });
          expect(() => target.toRelativeCalendar({ base, locale: "fr", meta: 1n })).not.toThrow();
          expect(target.toRelativeCalendar({ base, locale: "fr", meta: 1n })).toBe(refCalFr);
          expect(refCalFr).toBe("après-demain");
        });
      });

      test("parseDigits rejects mixed-script and trailing non-digit characters symmetrically with NaN and ZZ offset parsing matches", () => {
        withFrozenNow(nowTs, () => {
          expect(parseDigits("2024")).toBe(2024);
          expect(parseDigits("٢٠٢٤")).toBe(2024);
          expect(Number.isNaN(parseDigits("2٠24"))).toBe(true);
          expect(Number.isNaN(parseDigits("٢0٢4"))).toBe(true);
          expect(Number.isNaN(parseDigits("20x8"))).toBe(true);
          expect(Number.isNaN(parseDigits("٢٠x٨"))).toBe(true);
          expect(Number.isNaN(parseDigits(""))).toBe(true);

          // Pure Arabic-Indic vs mixed-script ZZ offset parsing
          const arabOffsetImplicit = DateTime.fromFormat("+٠٥:٣٠", "ZZ", {
            locale: "ar-EG",
            setZone: true,
          });
          expect(arabOffsetImplicit.isValid).toBe(true);
          expect(arabOffsetImplicit.offset).toBe(330);

          const arabOffsetExplicit = DateTime.fromFormat("+٠٥:٣٠", "ZZ", {
            numberingSystem: "arab",
            setZone: true,
          });
          expect(arabOffsetExplicit.isValid).toBe(true);
          expect(arabOffsetExplicit.offset).toBe(330);

          const asciiOffsetInAr = DateTime.fromFormat("+05:30", "ZZ", {
            locale: "ar-EG",
            setZone: true,
          });
          expect(asciiOffsetInAr.isValid).toBe(true);
          expect(asciiOffsetInAr.offset).toBe(330);

          // Default en-US rejects Arabic-Indic offset; mixed-script "+0٥:30" is rejected everywhere
          expect(DateTime.fromFormat("+٠٥:٣٠", "ZZ", { setZone: true }).isValid).toBe(false);
          expect(
            DateTime.fromFormat("+0٥:30", "ZZ", { locale: "ar-EG", setZone: true }).isValid
          ).toBe(false);
          expect(
            DateTime.fromFormat("+0٥:30", "ZZ", { numberingSystem: "arab", setZone: true }).isValid
          ).toBe(false);
          expect(DateTime.fromFormat("+0٥:30", "ZZ", { setZone: true }).isValid).toBe(false);
        });
      });

      test("DateTime#diff preserves accurate monotonic fractional remainders near MAX_DATE across leap years, cross-zone, southern DST, month-end clamping, and negative diffs", () => {
        withFrozenNow(nowTs, () => {
          const maxUtc = DateTime.fromMillis(MAX_DATE, { zone: "UTC" });

          // 1. Basic UTC fractional remainders near MAX_DATE
          const diff12h = maxUtc.diff(
            DateTime.fromMillis(MAX_DATE - 12 * HOUR_MS, { zone: "UTC" }),
            "days"
          );
          expect(diff12h.isValid).toBe(true);
          expect(diff12h.days).toBeCloseTo(0.5, 5);

          const diff200d = maxUtc.diff(
            DateTime.fromMillis(MAX_DATE - 200 * DAY_MS, { zone: "UTC" }),
            "years"
          );
          expect(diff200d.isValid).toBe(true);
          expect(diff200d.years).toBeGreaterThan(0.5);
          expect(diff200d.years).toBeLessThan(0.6);

          // 2. Leap-year monotonicity counterexample (275760 is a leap year: 366 days)
          const a = DateTime.utc(275759, 9, 13, 12, 0);
          const c = DateTime.utc(275759, 9, 13, 0, 0);
          const b = DateTime.utc(275760, 9, 13, 0, 0);
          const diffBA = b.diff(a, "years");
          const diffBC = b.diff(c, "years");
          expect(diffBA.isValid).toBe(true);
          expect(diffBC.years).toBe(1);
          expect(diffBA.years).toBeCloseTo(365.5 / 366, 6);
          expect(diffBA.years).toBeLessThan(1);
          expect(diffBA.years).toBeLessThan(diffBC.years);

          // Symmetric negative diff
          const diffAB = a.diff(b, "years");
          const diffCB = c.diff(b, "years");
          expect(diffAB.isValid).toBe(true);
          expect(diffCB.years).toBe(-1);
          expect(diffAB.years).toBeCloseTo(-365.5 / 366, 6);
          expect(diffAB.years).toBeGreaterThan(-1);
          expect(diffAB.years).toBeGreaterThan(diffCB.years);

          // 3. Cross-zone UTC+14 -> UTC exact hour ratio (15/24, NOT 15/38) and whole-day 30d
          const start15hPlus14 = DateTime.fromMillis(MAX_DATE - 15 * HOUR_MS, {
            zone: "UTC+14",
          });
          expect(start15hPlus14.isValid).toBe(true);
          const diff15hCross = maxUtc.diff(start15hPlus14, "days");
          expect(diff15hCross.isValid).toBe(true);
          expect(diff15hCross.days).toBeCloseTo(15 / 24, 6);
          expect(start15hPlus14.diff(maxUtc, "days").days).toBeCloseTo(-15 / 24, 6);

          const start30dPlus14 = DateTime.fromMillis(MAX_DATE - 30 * DAY_MS, {
            zone: "UTC+14",
          });
          const diff30dCrossZone = maxUtc.diff(start30dPlus14, "days");
          expect(diff30dCrossZone.isValid).toBe(true);
          expect(diff30dCrossZone.days).toBeCloseTo(30, 5);

          // 4. Southern Hemisphere September near +275760-09-12..13 (Pacific/Auckland & America/Santiago)
          const auckLater = DateTime.fromMillis(MAX_DATE - 12 * HOUR_MS, {
            zone: "Pacific/Auckland",
          });
          const auckMid = auckLater.minus({ hours: 12 });
          const auckEarlier = auckLater.minus({ hours: 18 });
          expect(auckLater.isValid).toBe(true);
          const auckDaysMid = auckLater.diff(auckMid, "days").days;
          const auckDaysEarlier = auckLater.diff(auckEarlier, "days").days;
          expect(auckDaysMid).toBeGreaterThan(0);
          expect(auckDaysMid).toBeLessThan(auckDaysEarlier);
          expect(auckDaysEarlier).toBeLessThan(1);
          const auckMonthsMid = auckLater.diff(auckMid, "months").months;
          const auckMonthsEarlier = auckLater.diff(auckEarlier, "months").months;
          expect(auckMonthsMid).toBeGreaterThan(0);
          expect(auckMonthsMid).toBeLessThan(auckMonthsEarlier);
          expect(auckMonthsEarlier).toBeLessThan(1);

          // America/Santiago springs forward on +275760-09-07 (-04:00 -> -03:00), 6 days before MAX_DATE
          const santiagoLater = DateTime.fromMillis(MAX_DATE, { zone: "America/Santiago" });
          const santiagoMid = santiagoLater.minus({ hours: 12 });
          const santiagoEarlier = santiagoLater.minus({ hours: 18 });
          const santiagoPreSpring = santiagoLater.minus({ days: 10 });
          expect(santiagoLater.isValid).toBe(true);
          const sclDaysMid = santiagoLater.diff(santiagoMid, "days").days;
          const sclDaysEarlier = santiagoLater.diff(santiagoEarlier, "days").days;
          expect(sclDaysMid).toBeGreaterThan(0);
          expect(sclDaysMid).toBeLessThan(sclDaysEarlier);
          expect(sclDaysEarlier).toBeLessThan(1);
          const sclMonthsMid = santiagoLater.diff(santiagoMid, "months").months;
          const sclMonthsEarlier = santiagoLater.diff(santiagoEarlier, "months").months;
          const sclMonthsPreSpring = santiagoLater.diff(santiagoPreSpring, "months").months;
          expect(sclMonthsMid).toBeGreaterThan(0);
          expect(sclMonthsMid).toBeLessThan(sclMonthsEarlier);
          expect(sclMonthsEarlier).toBeLessThan(sclMonthsPreSpring);
          expect(sclMonthsPreSpring).toBeLessThan(1);

          // 5. Month-end 31st clamping near MAX_DATE: 275760-07-31 -> 275760-09-13 (highWater clamps to Sep 30 => 30d span)
          const jul31Noon = DateTime.utc(275760, 7, 31, 12, 0);
          const diffJul31Noon = maxUtc.diff(jul31Noon, "months");
          expect(diffJul31Noon.isValid).toBe(true);
          expect(diffJul31Noon.months).toBeCloseTo(1 + 12.5 / 30, 6);
          expect(jul31Noon.diff(maxUtc, "months").months).toBeCloseTo(-(1 + 12.5 / 30), 6);

          const jul31Start = DateTime.utc(275760, 7, 31, 0, 0);
          const diffJul31Start = maxUtc.diff(jul31Start, "months");
          expect(diffJul31Start.isValid).toBe(true);
          expect(diffJul31Start.months).toBeCloseTo(1 + 13 / 30, 6);
        });
      });
    });
  }
});
