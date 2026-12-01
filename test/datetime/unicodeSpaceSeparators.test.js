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

const UNICODE_ZS_SPACES = [
  " ",
  "\u00A0",
  "\u1680",
  "\u2000",
  "\u2001",
  "\u2002",
  "\u2003",
  "\u2004",
  "\u2005",
  "\u2006",
  "\u2007",
  "\u2008",
  "\u2009",
  "\u200A",
  "\u202F",
  "\u205F",
  "\u3000",
];

describe("Unicode Space_Separator (Zs) matching for literal spaces in fromFormat", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("round-trips zh-TW f and F formats (thin space U+2009) via DateTime.expandFormat", () => {
        withFrozenNow(nowTs, () => {
          const dt = DateTime.utc(2024, 4, 16, 0, 35, 42).setLocale("zh-TW");
          for (const macro of ["f", "F"]) {
            const formatted = dt.toFormat(macro);
            const expanded = DateTime.expandFormat(macro, { locale: "zh-TW" });
            const parsed = DateTime.fromFormat(formatted, expanded, {
              locale: "zh-TW",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.year).toBe(2024);
            expect(parsed.month).toBe(4);
            expect(parsed.day).toBe(16);
            expect(parsed.hour).toBe(0);
            expect(parsed.minute).toBe(35);
            if (macro === "F") {
              expect(parsed.second).toBe(42);
            }
          }
        });
      });

      test("matches all Unicode Space_Separator characters symmetrically for literal spaces", () => {
        withFrozenNow(nowTs, () => {
          for (const sp of UNICODE_ZS_SPACES) {
            const parsedTime = DateTime.fromFormat(`5:54${sp}PM`, "h:m a", { locale: "en-US" });
            expect(parsedTime.isValid).toBe(true);
            expect(parsedTime.hour).toBe(17);
            expect(parsedTime.minute).toBe(54);

            const parsedDate = DateTime.fromFormat(`2024-04-16${sp}12:35`, "yyyy-MM-dd HH:mm", {
              zone: "utc",
            });
            expect(parsedDate.isValid).toBe(true);
            expect(parsedDate.year).toBe(2024);
            expect(parsedDate.hour).toBe(12);
          }

          // Reverse direction: NNBSP in format matches ASCII space in input
          const reverse = DateTime.fromFormat("5:54 PM", "h:m\u202Fa", { locale: "en-US" });
          expect(reverse.isValid).toBe(true);
          expect(reverse.hour).toBe(17);
          expect(reverse.minute).toBe(54);

          // Quoted literal spaces behave cleanly across locales without over-matching non-spaces
          for (const locale of ["en-US", "zh-TW", "fr-FR", "ja-JP"]) {
            for (const sp of [" ", "\u00A0", "\u2009", "\u202F"]) {
              const quoted = DateTime.fromFormat(`2024-04-16${sp}12:35`, "yyyy-MM-dd' 'HH:mm", {
                locale,
                zone: "utc",
              });
              expect(quoted.isValid).toBe(true);
              expect(quoted.hour).toBe(12);
              expect(quoted.minute).toBe(35);
            }
            for (const nonSpace of ["_", "-", "\u200B", "\uFEFF"]) {
              expect(
                DateTime.fromFormat(`2024-04-16${nonSpace}12:35`, "yyyy-MM-dd' 'HH:mm", {
                  locale,
                  zone: "utc",
                }).isValid
              ).toBe(false);
            }
          }
        });
      });

      test("strictly rejects non-Zs control/line whitespace and preserves tab/count/macro contracts", () => {
        withFrozenNow(nowTs, () => {
          for (const bad of ["\n", "\r", "\t", "\v", "\f", "\u2028", "\u2029"]) {
            expect(DateTime.fromFormat(`5:54${bad}PM`, "h:m a", { locale: "en-US" }).isValid).toBe(
              false
            );
          }

          // Single space literal does not match multiple spaces
          expect(DateTime.fromFormat("5:54  PM", "h:m a", { locale: "en-US" }).isValid).toBe(false);

          // Explicit tab in format matches tab and rejects space
          expect(
            DateTime.fromFormat("2024-04-16\t12:35", "yyyy-MM-dd\tHH:mm", { zone: "utc" }).isValid
          ).toBe(true);
          expect(
            DateTime.fromFormat("2024-04-16 12:35", "yyyy-MM-dd\tHH:mm", { zone: "utc" }).isValid
          ).toBe(false);

          // Macro "t" still rejects newline and expandFormat/parseFormatForOpts contracts hold
          expect(DateTime.fromFormat("5:54\nPM", "t", { locale: "en-US" }).isValid).toBe(false);
          expect(DateTime.expandFormat("t", { locale: "en-US" })).toBe("h:m a");
          expect(DateTime.parseFormatForOpts(DateTime.DATETIME_FULL, { locale: "en-US" })).toBe(
            "MMMM d, yyyyy at h:m a ZZZ"
          );
        });
      });
    });
  }
});
