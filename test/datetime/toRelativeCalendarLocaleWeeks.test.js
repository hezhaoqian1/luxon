/* global test expect describe */

import { DateTime, Settings } from "../../src/luxon";
import Helpers from "../helpers";

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MAX_DATE = 8.64e15;

function rtf(locale, count, unit, style = "long") {
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto", style }).format(count, unit);
}

function withSettings(overrides, fn) {
  const saved = {
    throwOnInvalid: Settings.throwOnInvalid,
    defaultLocale: Settings.defaultLocale,
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    defaultWeekSettings: Settings.defaultWeekSettings,
  };
  try {
    if ("throwOnInvalid" in overrides) {
      Settings.throwOnInvalid = overrides.throwOnInvalid;
    }
    if ("defaultLocale" in overrides) {
      Settings.defaultLocale = overrides.defaultLocale;
    }
    if ("defaultNumberingSystem" in overrides) {
      Settings.defaultNumberingSystem = overrides.defaultNumberingSystem;
    }
    if ("defaultOutputCalendar" in overrides) {
      Settings.defaultOutputCalendar = overrides.defaultOutputCalendar;
    }
    if ("defaultWeekSettings" in overrides) {
      Settings.defaultWeekSettings = overrides.defaultWeekSettings;
    }
    return fn();
  } finally {
    Settings.throwOnInvalid = saved.throwOnInvalid;
    Settings.defaultLocale = saved.defaultLocale;
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.defaultWeekSettings = saved.defaultWeekSettings;
  }
}

describe("DateTime#toRelativeCalendar with useLocaleWeeks", () => {
  test("respects en-US Sunday-start weeks across US spring-forward and fall-back DST Sundays", () => {
    // US spring-forward Sunday 2024-03-10 (America/New_York)
    const sat = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const sun = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const mon = DateTime.fromISO("2024-03-11T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });

    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(sat.toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })).toBe(
      "last week"
    );
    expect(mon.toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })).toBe(
      "this week"
    );
    expect(sun.toRelativeCalendar({ base: mon, unit: "weeks", useLocaleWeeks: true })).toBe(
      "this week"
    );
    expect(
      sun.plus({ days: 7 }).toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })
    ).toBe("in 2 weeks");
    expect(
      sat.minus({ days: 7 }).toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })
    ).toBe("2 weeks ago");
    expect(
      DateTime.invalid("bad").toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })
    ).toBeNull();
    expect(
      sun.toRelativeCalendar({
        base: DateTime.invalid("bad"),
        unit: "weeks",
        useLocaleWeeks: true,
      })
    ).toBeNull();

    // Default ISO Monday-start weeks remain unchanged when useLocaleWeeks is omitted or false
    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks" })).toBe("this week");
    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: false })).toBe(
      "this week"
    );
    expect(mon.toRelativeCalendar({ base: sun, unit: "weeks" })).toBe("next week");

    // US fall-back DST Sunday 2024-11-03 (fold: 01:30-04 vs 01:30-05)
    const fSat = DateTime.fromISO("2024-11-02T23:30:00-04:00[America/New_York]", {
      setZone: true,
      locale: "en-US",
    });
    const fSunEarly = DateTime.fromISO("2024-11-03T01:30:00-04:00[America/New_York]", {
      setZone: true,
      locale: "en-US",
    });
    const fSunLate = DateTime.fromISO("2024-11-03T01:30:00-05:00[America/New_York]", {
      setZone: true,
      locale: "en-US",
    });
    const fMon = DateTime.fromISO("2024-11-04T00:30:00-05:00[America/New_York]", {
      setZone: true,
      locale: "en-US",
    });

    expect(fSunEarly.toRelativeCalendar({ base: fSat, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(fSunLate.toRelativeCalendar({ base: fSat, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(
      fSunLate.toRelativeCalendar({ base: fSunEarly, unit: "weeks", useLocaleWeeks: true })
    ).toBe("this week");
    expect(fMon.toRelativeCalendar({ base: fSunLate, unit: "weeks", useLocaleWeeks: true })).toBe(
      "this week"
    );
  });

  test("respects ar-EG Saturday-start weeks", () => {
    const fri = DateTime.fromISO("2024-03-08T12:00:00", {
      zone: "Africa/Cairo",
      locale: "ar-EG",
    });
    const sat = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "Africa/Cairo",
      locale: "ar-EG",
    });
    const sun = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "Africa/Cairo",
      locale: "ar-EG",
    });
    const nextSat = DateTime.fromISO("2024-03-16T12:00:00", {
      zone: "Africa/Cairo",
      locale: "ar-EG",
    });

    expect(sat.toRelativeCalendar({ base: fri, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("ar-EG", 1, "weeks")
    );
    expect(fri.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("ar-EG", -1, "weeks")
    );
    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("ar-EG", 0, "weeks")
    );
    expect(nextSat.toRelativeCalendar({ base: fri, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("ar-EG", 2, "weeks")
    );
  });

  test("respects opts.locale override and EU/Southern Hemisphere DST Sundays", () => {
    // Europe/Paris spring-forward Sunday 2024-03-31
    const sat = DateTime.fromISO("2024-03-30T12:00:00", { zone: "Europe/Paris", locale: "fr" });
    const sun = DateTime.fromISO("2024-03-31T12:00:00", { zone: "Europe/Paris", locale: "fr" });
    const mon = DateTime.fromISO("2024-04-01T12:00:00", { zone: "Europe/Paris", locale: "fr" });

    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("fr", 0, "weeks")
    );
    expect(mon.toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })).toBe(
      rtf("fr", 1, "weeks")
    );
    // opts.locale='en-US' override on fr receiver switches week start to Sunday
    expect(
      sun.toRelativeCalendar({ base: sat, unit: "weeks", locale: "en-US", useLocaleWeeks: true })
    ).toBe("next week");
    expect(
      mon.toRelativeCalendar({ base: sun, unit: "weeks", locale: "en-US", useLocaleWeeks: true })
    ).toBe("this week");
    // Receiver's own locale remains untouched
    expect(sun.locale).toBe("fr");

    // Australia/Sydney fall-back Sunday 2024-04-07 and spring-forward Sunday 2024-10-06
    const sydFallSat = DateTime.fromISO("2024-04-06T12:00:00", {
      zone: "Australia/Sydney",
      locale: "en-US",
    });
    const sydFallSun = DateTime.fromISO("2024-04-07T12:00:00", {
      zone: "Australia/Sydney",
      locale: "en-US",
    });
    expect(
      sydFallSun.toRelativeCalendar({ base: sydFallSat, unit: "weeks", useLocaleWeeks: true })
    ).toBe("next week");
    expect(
      sydFallSat.toRelativeCalendar({ base: sydFallSun, unit: "weeks", useLocaleWeeks: true })
    ).toBe("last week");

    // America/Santiago midnight spring-forward Sunday 2024-09-08 (00:00 -> 01:00)
    const clSat = DateTime.fromISO("2024-09-07T23:30:00", {
      zone: "America/Santiago",
      locale: "en-US",
    });
    const clSun = DateTime.fromISO("2024-09-08T01:30:00", {
      zone: "America/Santiago",
      locale: "en-US",
    });
    const clMon = DateTime.fromISO("2024-09-09T01:30:00", {
      zone: "America/Santiago",
      locale: "en-US",
    });
    expect(clSun.toRelativeCalendar({ base: clSat, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(clMon.toRelativeCalendar({ base: clSun, unit: "weeks", useLocaleWeeks: true })).toBe(
      "this week"
    );
  });

  test("respects custom weekSettings from instance, options, and Settings.defaultWeekSettings", () => {
    const wedSettings = { firstDay: 3, minimalDays: 1, weekend: [4, 5] };
    const tue = DateTime.utc(2024, 3, 12, 12, { locale: "en-US", weekSettings: wedSettings });
    const wed = DateTime.utc(2024, 3, 13, 12, { locale: "en-US", weekSettings: wedSettings });
    const nextTue = DateTime.utc(2024, 3, 19, 12, { locale: "en-US", weekSettings: wedSettings });
    const nextWed = DateTime.utc(2024, 3, 20, 12, { locale: "en-US", weekSettings: wedSettings });

    expect(wed.toRelativeCalendar({ base: tue, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(nextTue.toRelativeCalendar({ base: wed, unit: "weeks", useLocaleWeeks: true })).toBe(
      "this week"
    );
    expect(nextWed.toRelativeCalendar({ base: nextTue, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );

    const tueFr = DateTime.utc(2024, 3, 12, 12, { locale: "fr" });
    const wedFr = DateTime.utc(2024, 3, 13, 12, { locale: "fr" });
    expect(
      wedFr.toRelativeCalendar({
        base: tueFr,
        unit: "weeks",
        useLocaleWeeks: true,
        weekSettings: wedSettings,
      })
    ).toBe(rtf("fr", 1, "weeks"));

    withSettings({ defaultWeekSettings: wedSettings }, () => {
      const t1 = DateTime.utc(2024, 3, 12, 12, { locale: "en-US" });
      const t2 = DateTime.utc(2024, 3, 13, 12, { locale: "en-US" });
      expect(t2.toRelativeCalendar({ base: t1, unit: "weeks", useLocaleWeeks: true })).toBe(
        "next week"
      );
    });
  });

  test("uses receiver/effective locale for both endpoints across zones and locales", () => {
    const startArUtc = DateTime.fromISO("2024-03-09T12:00:00Z", { locale: "ar-EG" });
    const endUsNy = DateTime.fromISO("2024-03-16T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      endUsNy.toRelativeCalendar({ base: startArUtc, unit: "weeks", useLocaleWeeks: true })
    ).toBe("next week");

    const startDeUtc = DateTime.fromISO("2024-03-09T12:00:00Z", { locale: "de-DE" });
    const endSunNy = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(
      endSunNy.toRelativeCalendar({ base: startDeUtc, unit: "weeks", useLocaleWeeks: true })
    ).toBe("next week");
  });

  test("handles +-MAX_DATE same-zone and cross-zone with useLocaleWeeks under throwOnInvalid", () => {
    // -MAX_DATE = -271821-04-20T00:00:00Z (Tuesday); +5 days = -271821-04-25 (Sunday).
    // +MAX_DATE = +275760-09-13T00:00:00Z (Saturday); -6 days = +275760-09-07 (Sunday).
    for (const throwOnInvalid of [false, true]) {
      withSettings({ throwOnInvalid }, () => {
        const minM5Us = DateTime.fromMillis(-MAX_DATE + 5 * HOUR_MS, {
          zone: "UTC-5",
          locale: "en-US",
        });
        const minM5SunUs = DateTime.fromMillis(-MAX_DATE + 5 * HOUR_MS + 5 * DAY_MS, {
          zone: "UTC-5",
          locale: "en-US",
        });
        expect(
          minM5Us.toRelativeCalendar({ base: minM5Us, unit: "weeks", useLocaleWeeks: true })
        ).toBe("this week");
        expect(
          minM5SunUs.toRelativeCalendar({ base: minM5Us, unit: "weeks", useLocaleWeeks: true })
        ).toBe("next week");
        expect(
          minM5SunUs.toRelativeCalendar({ base: minM5Us, unit: "weeks", useLocaleWeeks: false })
        ).toBe("this week");

        // Cross-zone where startOf("weeks") underflows -MAX_DATE in UTC+5
        const minP5Us = DateTime.fromMillis(-MAX_DATE, { zone: "UTC+5", locale: "en-US" });
        const sunUtcUs = DateTime.fromMillis(-MAX_DATE + 5 * DAY_MS, {
          zone: "UTC",
          locale: "en-US",
        });
        expect(
          sunUtcUs.toRelativeCalendar({ base: minP5Us, unit: "weeks", useLocaleWeeks: true })
        ).toBe("next week");
        expect(
          minP5Us.toRelativeCalendar({ base: sunUtcUs, unit: "weeks", useLocaleWeeks: true })
        ).toBe("last week");

        // Same-zone LMT IANA Europe/Paris at -MAX_DATE
        const minParis = DateTime.fromMillis(-MAX_DATE, { zone: "Europe/Paris", locale: "fr" });
        const sunParis = DateTime.fromMillis(-MAX_DATE + 5 * DAY_MS, {
          zone: "Europe/Paris",
          locale: "fr",
        });
        expect(
          sunParis.toRelativeCalendar({ base: minParis, unit: "weeks", useLocaleWeeks: true })
        ).toBe(rtf("fr", 0, "weeks"));
        expect(
          sunParis.toRelativeCalendar({
            base: minParis,
            unit: "weeks",
            locale: "en-US",
            useLocaleWeeks: true,
          })
        ).toBe("next week");

        // +MAX_DATE Saturday vs Sunday 6 days earlier
        const maxUtcUs = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
        const maxPrevSun = DateTime.fromMillis(MAX_DATE - 6 * DAY_MS, {
          zone: "UTC",
          locale: "en-US",
        });
        expect(
          maxUtcUs.toRelativeCalendar({ base: maxPrevSun, unit: "weeks", useLocaleWeeks: true })
        ).toBe("this week");
        expect(
          maxUtcUs.toRelativeCalendar({ base: maxPrevSun, unit: "weeks", useLocaleWeeks: false })
        ).toBe("next week");
      });
    }
  });

  Helpers.withoutRTF("works with useLocaleWeeks when Intl.RelativeTimeFormat is absent", () => {
    const sat = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const sun = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
      "next week"
    );
    expect(sat.toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })).toBe(
      "last week"
    );
    expect(sun.toRelativeCalendar({ base: sat, unit: "weeks" })).toBe("this week");
  });

  test("post-creation Settings.defaultWeekSettings mutation does not leak into existing instances", () => {
    const sat = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const sun = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const sunPlus14 = DateTime.fromISO("2024-03-24T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const satFr = DateTime.fromISO("2024-03-09T12:00:00", {
      zone: "America/New_York",
      locale: "fr",
    });
    const sunFr = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "fr",
    });

    const isoWeekSettings = { firstDay: 1, minimalDays: 4, weekend: [6, 7] };
    withSettings({ defaultWeekSettings: isoWeekSettings }, () => {
      // Existing en-US instances preserve Sunday-start weeks and stay consistent with hasSame/startOf/localWeekday
      expect(sun.localWeekday).toBe(1);
      expect(sun.hasSame(sat, "weeks", { useLocaleWeeks: true })).toBe(false);
      expect(sun.startOf("week", { useLocaleWeeks: true }).toISODate()).toBe("2024-03-10");
      expect(sun.toRelativeCalendar({ base: sat, unit: "weeks", useLocaleWeeks: true })).toBe(
        "next week"
      );
      expect(sat.toRelativeCalendar({ base: sun, unit: "weeks", useLocaleWeeks: true })).toBe(
        "last week"
      );

      // Partial per-call override (numberingSystem without weekSettings) must not leak Settings.defaultWeekSettings
      expect(
        sun.toRelativeCalendar({
          base: sat,
          unit: "weeks",
          useLocaleWeeks: true,
          numberingSystem: "arab",
        })
      ).toBe("next week");
      expect(
        sunPlus14.toRelativeCalendar({
          base: sat,
          unit: "weeks",
          useLocaleWeeks: true,
          numberingSystem: "arab",
        })
      ).toBe("in ٣ weeks");

      // Explicit opts.locale override on existing instance also must not leak Settings.defaultWeekSettings
      expect(
        sunFr.toRelativeCalendar({
          base: satFr,
          unit: "weeks",
          useLocaleWeeks: true,
          locale: "en-US",
        })
      ).toBe("next week");
      expect(sunFr.locale).toBe("fr");

      // Explicit opts.weekSettings override still takes effect without mutating the receiver
      const wedSettings = { firstDay: 3, minimalDays: 1, weekend: [4, 5] };
      expect(
        sun.toRelativeCalendar({
          base: sat,
          unit: "weeks",
          useLocaleWeeks: true,
          weekSettings: wedSettings,
        })
      ).toBe("this week");
      expect(sun.localWeekday).toBe(1);

      // New instances created after mutating Settings.defaultWeekSettings still inherit the new default
      const newSat = DateTime.fromISO("2024-03-09T12:00:00", {
        zone: "America/New_York",
        locale: "en-US",
      });
      const newSun = DateTime.fromISO("2024-03-10T12:00:00", {
        zone: "America/New_York",
        locale: "en-US",
      });
      expect(newSun.toRelativeCalendar({ base: newSat, unit: "weeks", useLocaleWeeks: true })).toBe(
        "this week"
      );
    });
  });

  test("post-creation Settings.defaultLocale / defaultNumberingSystem / defaultOutputCalendar do not leak into existing instances", () => {
    const baseDefault = DateTime.fromISO("2024-03-08T12:00:00", { zone: "America/New_York" });
    const targetDefault = DateTime.fromISO("2024-03-11T12:00:00", { zone: "America/New_York" });
    const expectedDefaultCal = targetDefault.toRelativeCalendar({ base: baseDefault });
    const expectedDefaultRel = targetDefault.toRelative({ base: baseDefault });

    const baseEn = DateTime.fromISO("2024-03-08T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const targetEn = DateTime.fromISO("2024-03-11T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });

    withSettings(
      {
        defaultLocale: "fr-FR",
        defaultNumberingSystem: "arab",
        defaultOutputCalendar: "hebrew",
        defaultWeekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
      },
      () => {
        // Default-locale existing instances (specifiedLocale === null) must not switch to fr-FR or arab
        expect(targetDefault.toRelativeCalendar({ base: baseDefault })).toBe(expectedDefaultCal);
        expect(targetDefault.toRelative({ base: baseDefault })).toBe(expectedDefaultRel);

        // Partial numberingSystem override on default-locale existing instance must not leak defaultLocale
        const expectedDefaultBengCal = new Intl.RelativeTimeFormat(targetDefault.locale, {
          numeric: "auto",
          numberingSystem: "beng",
        }).format(3, "days");
        const expectedDefaultBengRel = new Intl.RelativeTimeFormat(targetDefault.locale, {
          numeric: "always",
          numberingSystem: "beng",
        }).format(3, "days");
        expect(
          targetDefault.toRelativeCalendar({ base: baseDefault, numberingSystem: "beng" })
        ).toBe(expectedDefaultBengCal);
        expect(targetDefault.toRelative({ base: baseDefault, numberingSystem: "beng" })).toBe(
          expectedDefaultBengRel
        );

        // Explicit-locale existing instances must not pick up defaultNumberingSystem
        expect(targetEn.toRelativeCalendar({ base: baseEn })).toBe("in 3 days");
        expect(targetEn.toRelative({ base: baseEn })).toBe("in 3 days");

        // Explicit opts.locale / opts.numberingSystem overrides still work without leaking other Settings defaults
        expect(targetEn.toRelativeCalendar({ base: baseEn, locale: "fr" })).toBe(
          rtf("fr", 3, "days")
        );
        expect(targetEn.toRelative({ base: baseEn, locale: "fr" })).toBe(
          new Intl.RelativeTimeFormat("fr", { numeric: "always" }).format(3, "days")
        );
        expect(targetEn.toRelativeCalendar({ base: baseEn, numberingSystem: "beng" })).toBe(
          "in ৩ days"
        );
        expect(targetEn.toRelative({ base: baseEn, numberingSystem: "beng" })).toBe("in ৩ days");

        // Receiver remains unmutated, and reconfigure preserves isolation from post-creation Settings defaults
        expect(targetEn.locale).toBe("en-US");
        expect(targetEn.numberingSystem).toBeNull();
        expect(targetEn.outputCalendar).toBeNull();
        const recon = targetEn.reconfigure({ numberingSystem: "beng" });
        expect(recon.locale).toBe("en-US");
        expect(recon.numberingSystem).toBe("beng");
        expect(recon.outputCalendar).toBeNull();
        expect(recon.startOf("week", { useLocaleWeeks: true }).weekday).toBe(7);
      }
    );
  });

  test("cross-zone useLocaleWeeks resists post-creation Settings mutations on normal and -MAX_DATE paths", () => {
    const startDeUtc = DateTime.fromISO("2024-03-09T12:00:00Z", { locale: "de-DE" });
    const endSunNy = DateTime.fromISO("2024-03-10T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });
    const endNextSunNy = DateTime.fromISO("2024-03-17T12:00:00", {
      zone: "America/New_York",
      locale: "en-US",
    });

    const minP5Us = DateTime.fromMillis(-MAX_DATE, { zone: "UTC+5", locale: "en-US" });
    const sunUtcUs = DateTime.fromMillis(-MAX_DATE + 5 * DAY_MS, {
      zone: "UTC",
      locale: "en-US",
    });

    withSettings(
      {
        defaultLocale: "fr-FR",
        defaultNumberingSystem: "arab",
        defaultWeekSettings: { firstDay: 1, minimalDays: 4, weekend: [6, 7] },
      },
      () => {
        expect(
          endSunNy.toRelativeCalendar({ base: startDeUtc, unit: "weeks", useLocaleWeeks: true })
        ).toBe("next week");
        expect(
          endSunNy.toRelativeCalendar({
            base: startDeUtc,
            unit: "weeks",
            useLocaleWeeks: true,
            numberingSystem: "arab",
          })
        ).toBe("next week");
        expect(
          endNextSunNy.toRelativeCalendar({
            base: startDeUtc,
            unit: "weeks",
            useLocaleWeeks: true,
            numberingSystem: "arab",
          })
        ).toBe("in ٢ weeks");

        expect(
          sunUtcUs.toRelativeCalendar({ base: minP5Us, unit: "weeks", useLocaleWeeks: true })
        ).toBe("next week");
        expect(
          minP5Us.toRelativeCalendar({ base: sunUtcUs, unit: "weeks", useLocaleWeeks: true })
        ).toBe("last week");
      }
    );
  });
});
