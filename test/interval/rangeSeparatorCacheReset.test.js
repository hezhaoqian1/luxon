/* global test expect describe */

import { DateTime, Interval, Settings } from "../../src/luxon";

function makeFallBackFold(locale) {
  return Interval.fromDateTimes(
    DateTime.fromISO("2024-11-03T05:30:00Z", { zone: "America/New_York", locale }),
    DateTime.fromISO("2024-11-03T06:30:00Z", { zone: "America/New_York", locale })
  );
}

describe("rangeSeparatorCache error handling and Settings.resetCaches()", () => {
  test("does not cache fallback separator when Intl.DateTimeFormat#formatRange throws", () => {
    const jaFold = makeFallBackFold("ja-JP");
    const origFormatRange = Intl.DateTimeFormat.prototype.formatRange;

    try {
      Intl.DateTimeFormat.prototype.formatRange = function () {
        throw new Error("simulated formatRange failure");
      };

      const fallbackStr = jaFold.toLocaleString(DateTime.DATETIME_FULL);
      expect(fallbackStr).toContain(" \u2013 ");
      expect(fallbackStr).toContain("GMT-4");
      expect(fallbackStr).toContain("GMT-5");

      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;

      // Without Settings.resetCaches(): error fallback must NOT have poisoned the cache
      const recoveredWithoutReset = jaFold.toLocaleString(DateTime.DATETIME_FULL);
      expect(recoveredWithoutReset).toContain("～");
      expect(recoveredWithoutReset).not.toContain(" \u2013 ");

      // With Settings.resetCaches(): still resolves the native locale separator
      Settings.resetCaches();
      const recoveredWithReset = jaFold.toLocaleString(DateTime.DATETIME_FULL);
      expect(recoveredWithReset).toContain("～");
      expect(recoveredWithReset).not.toContain(" \u2013 ");
    } finally {
      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;
      Settings.resetCaches();
    }
  });

  test("Settings.resetCaches() clears cached range separators for ja-JP and ko-KR", () => {
    const jaFold = makeFallBackFold("ja-JP");
    const koFold = makeFallBackFold("ko-KR");
    const origFormatRange = Intl.DateTimeFormat.prototype.formatRange;

    Settings.resetCaches();

    try {
      Intl.DateTimeFormat.prototype.formatRange = function (start, end) {
        return `${this.format(start)} <=> ${this.format(end)}`;
      };

      // Populate rangeSeparatorCache with custom mocked separator
      expect(jaFold.toLocaleString(DateTime.DATETIME_FULL)).toContain(" <=> ");
      expect(koFold.toLocaleString(DateTime.DATETIME_FULL)).toContain(" <=> ");

      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;

      // Before resetCaches(), cached separator is still served
      expect(jaFold.toLocaleString(DateTime.DATETIME_FULL)).toContain(" <=> ");
      expect(koFold.toLocaleString(DateTime.DATETIME_FULL)).toContain(" <=> ");

      // After resetCaches(), rangeSeparatorCache is cleared and native separators are picked up
      Settings.resetCaches();

      const jaNative = jaFold.toLocaleString(DateTime.DATETIME_FULL);
      expect(jaNative).toContain("～");
      expect(jaNative).not.toContain(" <=> ");

      const koNative = koFold.toLocaleString(DateTime.DATETIME_FULL);
      expect(koNative).toContain(" ~ ");
      expect(koNative).not.toContain(" <=> ");
    } finally {
      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;
      Settings.resetCaches();
    }
  });
});
