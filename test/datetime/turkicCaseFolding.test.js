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

describe("Turkish and Azeri locale-aware case-insensitive matching in oneOf", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("parses all 12 months and 7 weekdays in uppercase and lowercase across tr-TR, tr, az-AZ, az-Latn-AZ, and az", () => {
        withFrozenNow(nowTs, () => {
          for (const locale of ["tr-TR", "tr", "az-AZ", "az-Latn-AZ", "az"]) {
            for (const mTok of ["MMMM", "MMM", "LLLL", "LLL"]) {
              for (let m = 1; m <= 12; m++) {
                const dt = DateTime.utc(2024, m, 15).setLocale(locale);
                const base = dt.toFormat(`dd ${mTok} yyyy`);
                for (const variant of [
                  base.toLocaleUpperCase(locale),
                  base.toLocaleLowerCase(locale),
                ]) {
                  const parsed = DateTime.fromFormat(variant, `dd ${mTok} yyyy`, {
                    locale,
                    zone: "utc",
                  });
                  expect(parsed.isValid).toBe(true);
                  expect(parsed.year).toBe(2024);
                  expect(parsed.month).toBe(m);
                  expect(parsed.day).toBe(15);
                }
              }
            }

            for (const wTok of ["EEEE", "EEE", "cccc", "ccc"]) {
              for (let w = 1; w <= 7; w++) {
                const dt = DateTime.utc(2024, 1, w).setLocale(locale);
                const base = dt.toFormat(`${wTok} yyyy-MM-dd`);
                for (const variant of [
                  base.toLocaleUpperCase(locale),
                  base.toLocaleLowerCase(locale),
                ]) {
                  const parsed = DateTime.fromFormat(variant, `${wTok} yyyy-MM-dd`, {
                    locale,
                    zone: "utc",
                  });
                  expect(parsed.isValid).toBe(true);
                  expect(parsed.weekday).toBe(w);
                }
              }
            }
          }
        });
      });

      test("parses uppercase Turkish/Azeri months, weekdays, eras, mixed case, ASCII fallback, and buildFormatParser", () => {
        withFrozenNow(nowTs, () => {
          const cases = [
            ["15 NİSAN 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 4, day: 15 }],
            ["15 EKİM 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 10, day: 15 }],
            ["15 MAYIS 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 5, day: 15 }],
            ["15 HAZİRAN 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 6, day: 15 }],
            ["15 KASIM 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 11, day: 15 }],
            ["15 ARALIK 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 12, day: 15 }],
            [
              "PAZARTESİ 2024-04-15",
              "EEEE yyyy-MM-dd",
              "tr-TR",
              { year: 2024, month: 4, day: 15, weekday: 1 },
            ],
            [
              "SALI 2024-04-16",
              "EEEE yyyy-MM-dd",
              "tr-TR",
              { year: 2024, month: 4, day: 16, weekday: 2 },
            ],
            [
              "CUMARTESİ 2024-04-20",
              "EEEE yyyy-MM-dd",
              "tr-TR",
              { year: 2024, month: 4, day: 20, weekday: 6 },
            ],
            ["15 Nİsan 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 4, day: 15 }],
            ["15 NISAN 2024", "dd MMMM yyyy", "tr-TR", { year: 2024, month: 4, day: 15 }],
            [
              "PAZARTESI 2024-04-15",
              "EEEE yyyy-MM-dd",
              "tr-TR",
              { year: 2024, month: 4, day: 15, weekday: 1 },
            ],
            ["0044 MİLATTAN ÖNCE", "yyyy GG", "tr-TR", { year: -44 }],
            ["2024 MİLATTAN SONRA", "yyyy GG", "tr-TR", { year: 2024 }],
            ["15 İYUN 2024", "dd MMMM yyyy", "az-AZ", { year: 2024, month: 6, day: 15 }],
            ["15 İYUL 2024", "dd MMMM yyyy", "az-AZ", { year: 2024, month: 7, day: 15 }],
            ["0044 ERAMIZDAN ƏVVƏL", "yyyy GG", "az-AZ", { year: -44 }],
          ];

          for (const [input, fmt, locale, expected] of cases) {
            const parsed = DateTime.fromFormat(input, fmt, { locale, zone: "utc" });
            expect(parsed.isValid).toBe(true);
            for (const [k, v] of Object.entries(expected)) {
              expect(parsed[k]).toBe(v);
            }
          }

          const parser = DateTime.buildFormatParser("dd MMMM yyyy", { locale: "tr-TR" });
          const parsedViaParser = DateTime.fromFormatParser("15 NİSAN 2024", parser, {
            locale: "tr-TR",
            zone: "utc",
          });
          expect(parsedViaParser.isValid).toBe(true);
          expect(parsedViaParser.month).toBe(4);
        });
      });

      test("strictly rejects wrong dotted/dotless i misspellings and preserves IANA zone case", () => {
        withFrozenNow(nowTs, () => {
          for (const [badInput, fmt] of [
            ["15 mayis 2024", "dd MMMM yyyy"],
            ["15 Mayİs 2024", "dd MMMM yyyy"],
            ["15 Nısan 2024", "dd MMMM yyyy"],
            ["sali 2024-04-16", "EEEE yyyy-MM-dd"],
          ]) {
            const parsed = DateTime.fromFormat(badInput, fmt, { locale: "tr-TR", zone: "utc" });
            expect(parsed.isValid).toBe(false);
            expect(parsed.invalidReason).toBe("unparsable");
            expect(
              DateTime.fromFormatExplain(badInput, fmt, { locale: "tr-TR" }).rawMatches
            ).toBeNull();
          }

          const withZone = DateTime.fromFormat("15 NİSAN 2024 Europe/Istanbul", "dd MMMM yyyy z", {
            locale: "tr-TR",
            setZone: true,
          });
          expect(withZone.isValid).toBe(true);
          expect(withZone.month).toBe(4);
          expect(withZone.zoneName).toBe("Europe/Istanbul");

          // Non-Turkic locales keep standard case-insensitive parsing with zero drift
          for (const locale of ["en-US", "de-DE", "fr-FR", "fi-FI"]) {
            for (const m of [1, 4, 7, 12]) {
              const base = DateTime.utc(2024, m, 15).setLocale(locale).toFormat("dd MMMM yyyy");
              for (const variant of [base.toUpperCase(), base.toLowerCase()]) {
                const parsed = DateTime.fromFormat(variant, "dd MMMM yyyy", {
                  locale,
                  zone: "utc",
                });
                expect(parsed.isValid).toBe(true);
                expect(parsed.month).toBe(m);
              }
            }
          }
        });
      });
    });
  }
});
