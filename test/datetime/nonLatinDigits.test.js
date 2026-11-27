/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import { parseDigits, normalizeDigits } from "../../src/impl/digits";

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

const NUMBERING_SYSTEMS = [
  { ns: "arab", digits: "٠١٢٣٤٥٦٧٨٩" },
  { ns: "arabext", digits: "۰۱۲۳۴۵۶۷۸۹" },
  { ns: "deva", digits: "०१२३४५६७८९" },
  { ns: "fullwide", digits: "０１２３４５６７８９" },
  { ns: "hanidec", digits: "〇一二三四五六七八九" },
];

function toScript(asciiDigits, table) {
  return asciiDigits.replace(/[0-9]/g, (ch) => table[Number(ch)]);
}

describe("Non-Latin digit parsing for fractional seconds (u/uu/uuu) and offsets (Z/ZZ/ZZZ)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips u, uu, and uuu with leading zeros preserved across non-Latin numbering systems", () => {
        withFrozenNow(nowTs, () => {
          for (const { ns, digits } of NUMBERING_SYSTEMS) {
            // u (3-digit fractional seconds): 5ms (".005"), 23ms (".023"), 500ms (".500"), 0ms (".000")
            for (const ms of [0, 5, 23, 500, 987]) {
              const orig = DateTime.utc(2024, 5, 14, 12, 34, 56, ms).reconfigure({
                locale: "en-US",
                numberingSystem: ns,
              });
              const formatted = orig.toFormat("yyyy-MM-dd HH:mm:ss.u");
              const parsed = DateTime.fromFormat(formatted, "yyyy-MM-dd HH:mm:ss.u", {
                locale: "en-US",
                numberingSystem: ns,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(true);
              expect(parsed.millisecond).toBe(ms);
              expect(parsed.toMillis()).toBe(orig.toMillis());
            }

            // Explicit leading-zero check: ".023" must parse as 23ms (NOT 0ms or 230ms)
            const explicitU = toScript("2024-05-14 12:34:56.023", digits);
            const parsedU = DateTime.fromFormat(explicitU, "yyyy-MM-dd HH:mm:ss.u", {
              locale: "en-US",
              numberingSystem: ns,
              zone: "utc",
            });
            expect(parsedU.isValid).toBe(true);
            expect(parsedU.millisecond).toBe(23);

            // uu (2-digit fractional seconds): 50ms (".05") must NOT become 0ms or 500ms
            for (const ms of [0, 50, 120, 900]) {
              const orig = DateTime.utc(2024, 5, 14, 12, 34, 56, ms).reconfigure({
                locale: "en-US",
                numberingSystem: ns,
              });
              const formatted = orig.toFormat("yyyy-MM-dd HH:mm:ss.uu");
              const parsed = DateTime.fromFormat(formatted, "yyyy-MM-dd HH:mm:ss.uu", {
                locale: "en-US",
                numberingSystem: ns,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(true);
              expect(parsed.millisecond).toBe(ms);
            }

            const explicitUU = toScript("2024-05-14 12:34:56.05", digits);
            const parsedUU = DateTime.fromFormat(explicitUU, "yyyy-MM-dd HH:mm:ss.uu", {
              locale: "en-US",
              numberingSystem: ns,
              zone: "utc",
            });
            expect(parsedUU.isValid).toBe(true);
            expect(parsedUU.millisecond).toBe(50);

            // uuu (1-digit tenths of a second)
            for (const ms of [0, 500, 900]) {
              const orig = DateTime.utc(2024, 5, 14, 12, 34, 56, ms).reconfigure({
                locale: "en-US",
                numberingSystem: ns,
              });
              const formatted = orig.toFormat("yyyy-MM-dd HH:mm:ss.uuu");
              const parsed = DateTime.fromFormat(formatted, "yyyy-MM-dd HH:mm:ss.uuu", {
                locale: "en-US",
                numberingSystem: ns,
                zone: "utc",
              });
              expect(parsed.isValid).toBe(true);
              expect(parsed.millisecond).toBe(ms);
            }
          }
        });
      });

      test("parses Z, ZZ, and ZZZ numeric offsets with non-Latin digits, preserving sign and avoiding -0", () => {
        withFrozenNow(nowTs, () => {
          for (const { ns, digits } of NUMBERING_SYSTEMS) {
            const opts = { locale: "en-US", numberingSystem: ns, setZone: true };

            // ZZ: +05:30, -00:30, -00:00
            const zzPos = DateTime.fromFormat(
              toScript("2024-05-14 12:00 +05:30", digits),
              "yyyy-MM-dd HH:mm ZZ",
              opts
            );
            expect(zzPos.isValid).toBe(true);
            expect(zzPos.offset).toBe(330);
            expect(zzPos.toMillis()).toBe(Date.UTC(2024, 4, 14, 6, 30, 0));

            const zzNegHalf = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -00:30", digits),
              "yyyy-MM-dd HH:mm ZZ",
              opts
            );
            expect(zzNegHalf.isValid).toBe(true);
            expect(zzNegHalf.offset).toBe(-30);
            expect(zzNegHalf.toMillis()).toBe(Date.UTC(2024, 4, 14, 12, 30, 0));

            const zzMinusZero = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -00:00", digits),
              "yyyy-MM-dd HH:mm ZZ",
              opts
            );
            expect(zzMinusZero.isValid).toBe(true);
            expect(zzMinusZero.offset).toBe(0);
            expect(Object.is(zzMinusZero.offset, 0)).toBe(true);

            // Z: -04 (omitted minutes), -00
            const zHourOnly = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -04", digits),
              "yyyy-MM-dd HH:mm Z",
              opts
            );
            expect(zHourOnly.isValid).toBe(true);
            expect(zHourOnly.offset).toBe(-240);

            const zMinusZero = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -00", digits),
              "yyyy-MM-dd HH:mm Z",
              opts
            );
            expect(zMinusZero.isValid).toBe(true);
            expect(zMinusZero.offset).toBe(0);
            expect(Object.is(zMinusZero.offset, 0)).toBe(true);

            // ZZZ: +0530, -0030, -0000
            const zzzPos = DateTime.fromFormat(
              toScript("2024-05-14 12:00 +0530", digits),
              "yyyy-MM-dd HH:mm ZZZ",
              opts
            );
            expect(zzzPos.isValid).toBe(true);
            expect(zzzPos.offset).toBe(330);

            const zzzNegHalf = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -0030", digits),
              "yyyy-MM-dd HH:mm ZZZ",
              opts
            );
            expect(zzzNegHalf.isValid).toBe(true);
            expect(zzzNegHalf.offset).toBe(-30);

            const zzzMinusZero = DateTime.fromFormat(
              toScript("2024-05-14 12:00 -0000", digits),
              "yyyy-MM-dd HH:mm ZZZ",
              opts
            );
            expect(zzzMinusZero.isValid).toBe(true);
            expect(zzzMinusZero.offset).toBe(0);
            expect(Object.is(zzzMinusZero.offset, 0)).toBe(true);
          }
        });
      });

      test("parseDigits and normalizeDigits strictly reject invalid characters while preserving leading zeros", () => {
        withFrozenNow(nowTs, () => {
          // Leading zero preservation in normalizeDigits
          expect(normalizeDigits("023")).toBe("023");
          expect(normalizeDigits("٠٢٣")).toBe("023");
          expect(normalizeDigits("٠٥")).toBe("05");
          expect(normalizeDigits("０５")).toBe("05");
          expect(normalizeDigits("〇二三")).toBe("023");

          // Invalid inputs strictly rejected
          for (const bad of ["||||", "一|二", "٠x٢", "abc"]) {
            expect(parseDigits(bad)).toBeNaN();
            expect(normalizeDigits(bad)).toBeNull();
          }
          expect(parseDigits("")).toBeNaN();
          expect(normalizeDigits("")).toBeNull();

          // Unsupported numberingSystem must not match literal "undefined" in offset regex
          const unsupportedNs = DateTime.fromFormat("+undefined", "Z", {
            numberingSystem: "roman",
          });
          expect(unsupportedNs.isValid).toBe(false);

          // Public fromFormat rejects pipe characters under hanidec
          const badHanidec = DateTime.fromFormat("||||-〇一-〇一", "yyyy-MM-dd", {
            locale: "en-US",
            numberingSystem: "hanidec",
            zone: "utc",
          });
          expect(badHanidec.isValid).toBe(false);

          const mixedHanidec = DateTime.fromFormat(
            "二〇二四-〇五-一四 一二:三四:五六.一|二",
            "yyyy-MM-dd HH:mm:ss.u",
            {
              locale: "en-US",
              numberingSystem: "hanidec",
              zone: "utc",
            }
          );
          expect(mixedHanidec.isValid).toBe(false);
        });
      });
    });
  }
});
