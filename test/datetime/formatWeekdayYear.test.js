/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";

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

const CHECK_LOCALES = [
  "en-US",
  "en-GB",
  "fr-FR",
  "de-DE",
  "es-ES",
  "pt-BR",
  "ru-RU",
  "uk-UA",
  "el-GR",
  "tr-TR",
  "ar-EG",
  "ar-SA",
  "fa-IR",
  "he-IL",
  "hi-IN",
  "bn-BD",
  "th-TH",
  "zh-CN",
  "zh-TW",
  "ja-JP",
  "ko-KR",
  "vi-VN",
  "id-ID",
  "pl-PL",
  "sv-SE",
  "fi-FI",
  "nl-NL",
  "it-IT",
  "hu-HU",
  "en-AU",
  "de",
  "cy",
  "fi",
  "cs-CZ",
  "sk-SK",
  "hr-HR",
  "lt-LT",
  "lv-LV",
  "et-EE",
  "da-DK",
];

describe("Formatter format weekday parity with Locale#weekdays (year: numeric)", () => {
  for (const [season, nowTs] of Object.entries(NOW_SAMPLES)) {
    describe(`with frozen ${season} Settings.now()`, () => {
      test("fi-FI emits essive format weekdays for EEEE, nominative for cccc, and round-trips EEEE with fromFormat", () => {
        withFrozenNow(nowTs, () => {
          const expectedEssive = [
            "maanantaina",
            "tiistaina",
            "keskiviikkona",
            "torstaina",
            "perjantaina",
            "lauantaina",
            "sunnuntaina",
          ];
          const expectedNominative = [
            "maanantai",
            "tiistai",
            "keskiviikko",
            "torstai",
            "perjantai",
            "lauantai",
            "sunnuntai",
          ];

          for (let d = 1; d <= 7; d++) {
            const dt = DateTime.utc(2024, 1, d, 12, 35, 42).setLocale("fi-FI");
            expect(dt.toFormat("EEEE")).toBe(expectedEssive[d - 1]);
            expect(dt.toFormat("cccc")).toBe(expectedNominative[d - 1]);

            const formatted = dt.toFormat("EEEE, dd MMMM yyyy HH:mm:ss");
            const parsed = DateTime.fromFormat(formatted, "EEEE, dd MMMM yyyy HH:mm:ss", {
              locale: "fi-FI",
              zone: "utc",
            });
            expect(parsed.isValid).toBe(true);
            expect(parsed.weekday).toBe(d);
            expect(parsed.toMillis()).toBe(dt.toMillis());
          }
        });
      });

      test("toFormat weekday tokens match Info.weekdaysFormat and Info.weekdays across 40 locales", () => {
        withFrozenNow(nowTs, () => {
          for (const locale of CHECK_LOCALES) {
            for (const [len, fmtTok, stdTok] of [
              ["long", "EEEE", "cccc"],
              ["short", "EEE", "ccc"],
              ["narrow", "EEEEE", "ccccc"],
            ]) {
              const fmtList = Info.weekdaysFormat(len, { locale });
              const stdList = Info.weekdays(len, { locale });
              for (let w = 1; w <= 7; w++) {
                const dt = DateTime.utc(2024, 1, w, 12, 0).setLocale(locale);
                expect(dt.toFormat(fmtTok)).toBe(fmtList[w - 1]);
                expect(dt.toFormat(stdTok)).toBe(stdList[w - 1]);
              }
            }
          }
        });
      });
    });
  }
});
