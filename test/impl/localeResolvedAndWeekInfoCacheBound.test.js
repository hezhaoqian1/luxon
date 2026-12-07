/* global test expect describe */

import { DateTime, Info, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

function withSpyIntlDateTimeFormat(fn) {
  const OrigDTF = Intl.DateTimeFormat;
  const calls = [];
  const SpyDTF = new Proxy(OrigDTF, {
    construct(target, args) {
      calls.push(args[0]);
      return Reflect.construct(target, args);
    },
    apply(target, thisArg, args) {
      calls.push(args[0]);
      return Reflect.apply(target, thisArg, args);
    },
  });
  Settings.resetCaches();
  Intl.DateTimeFormat = SpyDTF;
  try {
    return fn(calls);
  } finally {
    Intl.DateTimeFormat = OrigDTF;
    Settings.resetCaches();
  }
}

function withSpyIntlLocale(fn) {
  const OrigLocale = Intl.Locale;
  const calls = [];
  const SpyLocale = new Proxy(OrigLocale, {
    construct(target, args) {
      calls.push(args[0]);
      return Reflect.construct(target, args);
    },
  });
  Settings.resetCaches();
  Intl.Locale = SpyLocale;
  try {
    return fn(calls);
  } finally {
    Intl.Locale = OrigLocale;
    Settings.resetCaches();
  }
}

describe("Locale intlResolvedOptionsCache and weekInfoCache bounds", () => {
  test("intlResolvedOptionsCache reuses cached entries across repeated lookups under the cap", () => {
    withSpyIntlDateTimeFormat((calls) => {
      const frTag = "fr-FR-z-k0";
      const enTag = "en-US-z-k0";

      expect(Locale.create(frTag).isEnglish()).toBe(false);
      expect(calls).toEqual([frTag]);

      // Subsequent lookups across different callers reuse the cached resolvedOptions entry
      expect(Locale.create(frTag).isEnglish()).toBe(false);
      expect(Locale.create(frTag).resolvedNumberingSystem()).toBe("latn");
      expect(Locale.create(frTag).fastNumbers).toBe(true);
      expect(DateTime.utc(2024, 6, 15, { locale: frTag }).toFormat("yyyy")).toBe("2024");
      expect(calls).toHaveLength(1);

      expect(Locale.create(enTag).isEnglish()).toBe(true);
      expect(Locale.create(enTag).isEnglish()).toBe(true);
      expect(calls).toEqual([frTag, enTag]);
    });
  });

  test("intlResolvedOptionsCache evicts earlier entries after exceeding MAX_INTL_CACHE_SIZE (500)", () => {
    withSpyIntlDateTimeFormat((calls) => {
      // Fill up to the 500-entry cap without evicting the first tag
      for (let i = 0; i < 500; i++) {
        expect(Locale.create(`fr-FR-z-k${i}`).isEnglish()).toBe(false);
      }
      expect(calls).toHaveLength(500);

      // Re-querying the first tag while at the cap still hits the cache
      expect(Locale.create("fr-FR-z-k0").isEnglish()).toBe(false);
      expect(calls).toHaveLength(500);

      // Exceeding 500 entries (505 unique tags total) clears the cache and evicts fr-FR-z-k0
      for (let i = 500; i < 505; i++) {
        expect(Locale.create(`fr-FR-z-k${i}`).isEnglish()).toBe(false);
      }
      expect(calls).toHaveLength(505);

      // Entries inserted after the clear remain cached
      expect(Locale.create("fr-FR-z-k504").isEnglish()).toBe(false);
      expect(calls).toHaveLength(505);

      // Re-querying fr-FR-z-k0 invokes Intl.DateTimeFormat again, proving eviction occurred
      expect(Locale.create("fr-FR-z-k0").isEnglish()).toBe(false);
      expect(calls).toHaveLength(506);
      expect(calls[505]).toBe("fr-FR-z-k0");

      // Immediately re-querying fr-FR-z-k0 hits the newly cached entry
      expect(DateTime.utc(2024, 6, 15, { locale: "fr-FR-z-k0" }).toFormat("yyyy")).toBe("2024");
      expect(calls).toHaveLength(506);
    });
  });

  test("weekInfoCache reuses cached entries across repeated lookups under the cap", () => {
    withSpyIntlLocale((calls) => {
      const frTag = "fr-FR-z-k0";
      const enTag = "en-US-z-k0";

      const firstSettings = Locale.create(frTag).getWeekSettings();
      expect(firstSettings.firstDay).toBe(1);
      expect(calls).toEqual([frTag]);

      // Repeated queries through Locale, Info, and DateTime reuse the cached week info
      expect(Locale.create(frTag).getWeekSettings()).toBe(firstSettings);
      expect(Info.getStartOfWeek({ locale: frTag })).toBe(1);
      expect(Info.getMinimumDaysInFirstWeek({ locale: frTag })).toBe(firstSettings.minimalDays);
      expect(Info.getWeekendWeekdays({ locale: frTag })).toEqual(firstSettings.weekend);
      expect(DateTime.utc(2024, 6, 15, { locale: frTag }).localWeekNumber).toBe(24);
      expect(calls).toHaveLength(1);

      expect(Info.getStartOfWeek({ locale: enTag })).toBe(7);
      expect(Info.getStartOfWeek({ locale: enTag })).toBe(7);
      expect(calls).toEqual([frTag, enTag]);
    });
  });

  test("weekInfoCache evicts earlier entries after exceeding MAX_INTL_CACHE_SIZE (500)", () => {
    withSpyIntlLocale((calls) => {
      // Fill up to the 500-entry cap without evicting the first tag
      for (let i = 0; i < 500; i++) {
        expect(Info.getStartOfWeek({ locale: `fr-FR-z-k${i}` })).toBe(1);
      }
      expect(calls).toHaveLength(500);

      // Re-querying the first tag while at the cap still hits the cache
      const firstSettings = Locale.create("fr-FR-z-k0").getWeekSettings();
      expect(firstSettings.firstDay).toBe(1);
      expect(calls).toHaveLength(500);

      // Exceeding 500 entries (505 unique tags total) clears the cache and evicts fr-FR-z-k0
      for (let i = 500; i < 505; i++) {
        expect(Info.getStartOfWeek({ locale: `fr-FR-z-k${i}` })).toBe(1);
      }
      expect(calls).toHaveLength(505);

      // Entries inserted after the clear remain cached
      expect(Info.getStartOfWeek({ locale: "fr-FR-z-k504" })).toBe(1);
      expect(calls).toHaveLength(505);

      // Re-querying fr-FR-z-k0 invokes Intl.Locale again and returns a fresh weekSettings object
      const afterEviction = Locale.create("fr-FR-z-k0").getWeekSettings();
      expect(calls).toHaveLength(506);
      expect(calls[505]).toBe("fr-FR-z-k0");
      expect(afterEviction).toEqual(firstSettings);
      expect(afterEviction).not.toBe(firstSettings);

      // Immediately re-querying fr-FR-z-k0 hits the newly cached entry
      expect(Locale.create("fr-FR-z-k0").getWeekSettings()).toBe(afterEviction);
      expect(calls).toHaveLength(506);
    });
  });

  test("Settings.resetCaches() and Locale.resetCache() clear both intlResolvedOptionsCache and weekInfoCache", () => {
    withSpyIntlDateTimeFormat((calls) => {
      const tag = "fr-FR-z-k0";
      expect(Locale.create(tag).isEnglish()).toBe(false);
      expect(Locale.create(tag).isEnglish()).toBe(false);
      expect(calls).toHaveLength(1);

      Settings.resetCaches();
      expect(Locale.create(tag).isEnglish()).toBe(false);
      expect(calls).toHaveLength(2);

      Locale.resetCache();
      expect(Locale.create(tag).isEnglish()).toBe(false);
      expect(calls).toHaveLength(3);
    });

    withSpyIntlLocale((calls) => {
      const tag = "fr-FR-z-k0";
      const ws1 = Locale.create(tag).getWeekSettings();
      expect(Locale.create(tag).getWeekSettings()).toBe(ws1);
      expect(calls).toHaveLength(1);

      Settings.resetCaches();
      const ws2 = Locale.create(tag).getWeekSettings();
      expect(ws2).toEqual(ws1);
      expect(ws2).not.toBe(ws1);
      expect(calls).toHaveLength(2);

      Locale.resetCache();
      const ws3 = Locale.create(tag).getWeekSettings();
      expect(ws3).toEqual(ws1);
      expect(ws3).not.toBe(ws2);
      expect(calls).toHaveLength(3);
    });
  });
});
