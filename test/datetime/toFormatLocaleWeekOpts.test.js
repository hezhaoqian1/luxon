/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";

describe("DateTime#toFormat local week tokens (n, nn, ii, iiii) with locale/weekSettings opts", () => {
  test("respects opts.locale override for n, nn, ii, and iiii", () => {
    // 2024-03-10 (Sunday): de-DE -> 2024-W10, en-US -> 2024-W11
    const deMarch = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "de-DE",
    });
    expect(deMarch.toFormat("iiii-'W'nn")).toBe("2024-W10");
    expect(deMarch.toFormat("iiii-'W'nn", { locale: "en-US" })).toBe("2024-W11");
    expect(deMarch.toFormat("ii-n", { locale: "en-US" })).toBe("24-11");

    // Calling toFormat with an override must not corrupt the instance's own cached local week data
    expect(deMarch.localWeekYear).toBe(2024);
    expect(deMarch.localWeekNumber).toBe(10);

    // 2023-01-01 (Sunday): de-DE -> 2022-W52, en-US -> 2023-W01
    const deJan = DateTime.fromISO("2023-01-01T12:00:00", {
      zone: "America/New_York",
      locale: "de-DE",
    });
    expect(deJan.toFormat("iiii-'W'nn")).toBe("2022-W52");
    expect(deJan.toFormat("iiii-'W'nn", { locale: "en-US" })).toBe("2023-W01");
    expect(deJan.toFormat("ii-n-nn-iiii", { locale: "en-US" })).toBe("23-1-01-2023");

    // Reverse override: en-US DateTime formatted with de-DE
    const usJan = DateTime.fromISO("2023-01-01T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(usJan.toFormat("iiii-'W'nn")).toBe("2023-W01");
    expect(usJan.toFormat("iiii-'W'nn", { locale: "de-DE" })).toBe("2022-W52");
    expect(usJan.toFormat("ii-n-nn-iiii", { locale: "de-DE" })).toBe("22-52-52-2022");
    expect(usJan.localWeekYear).toBe(2023);
    expect(usJan.localWeekNumber).toBe(1);
  });

  test("respects opts.weekSettings override for n, nn, ii, and iiii", () => {
    const deMarch = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "de-DE",
    });
    expect(
      deMarch.toFormat("iiii-'W'nn", {
        weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] },
      })
    ).toBe("2024-W11");

    const deJan = DateTime.fromISO("2023-01-01T12:00:00", {
      zone: "America/New_York",
      locale: "de-DE",
    });
    expect(
      deJan.toFormat("iiii-'W'nn", {
        weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] },
      })
    ).toBe("2023-W01");

    // Saturday-start custom weekSettings: 2024-03-09 (Saturday) is week 10 in both de-DE & en-US,
    // but week 11 when weeks start on Saturday with minimalDays 1.
    const sat = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(sat.toFormat("iiii-'W'nn")).toBe("2024-W10");
    expect(
      sat.toFormat("iiii-'W'nn", {
        weekSettings: { firstDay: 6, minimalDays: 1, weekend: [5, 6] },
      })
    ).toBe("2024-W11");
  });

  test("combines local week override with numberingSystem and leaves ISO week tokens unchanged", () => {
    const dt = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "de-DE",
    });

    expect(dt.toFormat("iiii-'W'nn", { locale: "en-US", numberingSystem: "arab" })).toBe(
      "٢٠٢٤-W١١"
    );
    expect(dt.toFormat("kkkk-'W'WW / iiii-'W'nn", { locale: "en-US" })).toBe("2024-W10 / 2024-W11");
    expect(
      dt.toFormat("kkkk-'W'WW / iiii-'W'nn", {
        weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] },
      })
    ).toBe("2024-W10 / 2024-W11");
  });

  test("does not inherit post-creation Settings.defaultWeekSettings or Settings.defaultLocale mutations", () => {
    const prevLocale = Settings.defaultLocale;
    const prevWeekSettings = Settings.defaultWeekSettings;
    try {
      Settings.defaultLocale = null;
      Settings.defaultWeekSettings = null;

      // 2024-03-09 (Saturday): week 10 in de-DE & en-US, but week 11 under Saturday-start weekSettings
      const satDe = DateTime.fromISO("2024-03-09T12:00:00", {
        zone: "America/New_York",
        locale: "de-DE",
      });
      // 2024-03-10 (Sunday): week 10 in de-DE, week 11 in en-US
      const sunDe = DateTime.fromISO("2024-03-10T12:00:00", {
        zone: "America/New_York",
        locale: "de-DE",
      });
      // Explicit weekSettings on instance stays isolated from later Settings mutations
      const explicitIso = DateTime.fromISO("2024-03-10T12:00:00", {
        zone: "America/New_York",
        locale: "de-DE",
        weekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
      });

      Settings.defaultLocale = "en-US";
      Settings.defaultWeekSettings = { firstDay: 6, minimalDays: 1, weekend: [5, 6] };

      expect(satDe.toFormat("iiii-'W'nn")).toBe("2024-W10");
      expect(satDe.toFormat("iiii-'W'nn", { locale: "en-US" })).toBe("2024-W10");
      expect(satDe.toFormat("iiii-'W'nn", { numberingSystem: "arab" })).toBe("٢٠٢٤-W١٠");
      expect(sunDe.toFormat("iiii-'W'nn")).toBe("2024-W10");
      expect(sunDe.toFormat("iiii-'W'nn", { locale: "en-US" })).toBe("2024-W11");
      expect(sunDe.toFormat("iiii-'W'nn", { numberingSystem: "arab" })).toBe("٢٠٢٤-W١٠");
      expect(explicitIso.toFormat("iiii-'W'nn", { locale: "en-US" })).toBe("2024-W10");
      expect(
        explicitIso.toFormat("iiii-'W'nn", {
          weekSettings: { firstDay: 7, minimalDays: 1, weekend: [6, 7] },
        })
      ).toBe("2024-W11");
    } finally {
      Settings.defaultLocale = prevLocale;
      Settings.defaultWeekSettings = prevWeekSettings;
    }
  });
});
