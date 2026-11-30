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
    defaultWeekSettings: Settings.defaultWeekSettings,
  };
  try {
    if ("throwOnInvalid" in overrides) {
      Settings.throwOnInvalid = overrides.throwOnInvalid;
    }
    if ("defaultWeekSettings" in overrides) {
      Settings.defaultWeekSettings = overrides.defaultWeekSettings;
    }
    return fn();
  } finally {
    Settings.throwOnInvalid = saved.throwOnInvalid;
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
});
