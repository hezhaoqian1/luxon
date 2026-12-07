/* global test expect describe jest */

import { DateTime, Settings } from "../../src/luxon";

function expectedDayPeriod(locale, jsDate, timeZone) {
  const parts = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    hourCycle: "h12",
    timeZone,
  }).formatToParts(jsDate);
  const part = parts.find((p) => p.type.toLowerCase() === "dayperiod");
  return part ? part.value : "";
}

function withDefaultLocale(locale, fn) {
  const saved = Settings.defaultLocale;
  try {
    Settings.defaultLocale = locale;
    Settings.resetCaches();
    fn();
  } finally {
    Settings.defaultLocale = saved;
    Settings.resetCaches();
  }
}

describe("DateTime#toFormat('a') when Intl omits dayPeriod", () => {
  test("emits empty string instead of literal 'null' for fr-CM across AM/PM and config paths", () => {
    const cases = [
      [9, 30, "9:30"],
      [21, 30, "9:30"],
      [0, 15, "12:15"],
      [12, 15, "12:15"],
    ];

    for (const [hour, minute, expectedClock] of cases) {
      const dt = DateTime.utc(2024, 1, 15, hour, minute, { locale: "fr-CM" });
      const expected = expectedDayPeriod("fr-CM", dt.toJSDate(), "UTC");
      if (expected === "") {
        expect(dt.toFormat("a")).toBe("");
        expect(dt.toFormat("h:mm a")).toBe(`${expectedClock} `);
      } else {
        expect(dt.toFormat("a")).toBe(expected);
        expect(dt.toFormat("h:mm a")).toBe(`${expectedClock} ${expected}`);
      }
      expect(dt.toFormat("a")).not.toBe("null");
      expect(dt.toFormat("h:mm a")).not.toContain("null");
    }

    const base = DateTime.utc(2024, 1, 15, 9, 30, { locale: "en-US" });
    const expectedAm = expectedDayPeriod("fr-CM", base.toJSDate(), "UTC");
    expect(base.setLocale("fr-CM").toFormat("a")).toBe(expectedAm);
    expect(base.reconfigure({ locale: "fr-CM" }).toFormat("h:mm a")).toBe(`9:30 ${expectedAm}`);
    expect(base.toFormat("a", { locale: "fr-CM" })).toBe(expectedAm);
    expect(base.toFormat("h:mm a", { locale: "fr-CM" })).toBe(`9:30 ${expectedAm}`);

    withDefaultLocale("fr-CM", () => {
      const am = DateTime.utc(2024, 1, 15, 9, 30);
      const pm = DateTime.utc(2024, 1, 15, 21, 30);
      expect(am.toFormat("a")).toBe(expectedDayPeriod("fr-CM", am.toJSDate(), "UTC"));
      expect(pm.toFormat("a")).toBe(expectedDayPeriod("fr-CM", pm.toJSDate(), "UTC"));
      expect(am.toFormat("h:mm a")).not.toContain("null");
      expect(pm.toFormat("h:mm a")).not.toContain("null");
    });
  });

  test("handles Africa/Douala and DST boundaries in Australia/Sydney and America/Santiago for fr-CM", () => {
    const samples = [
      // Africa/Douala (UTC+1, Cameroon) winter & summer AM/PM
      ["2024-01-15T09:30:00+01:00", "Africa/Douala", "9:30"],
      ["2024-01-15T21:30:00+01:00", "Africa/Douala", "9:30"],
      ["2024-07-15T09:30:00+01:00", "Africa/Douala", "9:30"],
      ["2024-07-15T21:30:00+01:00", "Africa/Douala", "9:30"],
      // Australia/Sydney fall-back (2024-04-07) and spring-forward (2024-10-06)
      ["2024-04-07T01:30:00+11:00", "Australia/Sydney", "1:30"],
      ["2024-04-07T02:30:00+11:00", "Australia/Sydney", "2:30"],
      ["2024-04-07T02:30:00+10:00", "Australia/Sydney", "2:30"],
      ["2024-04-07T21:30:00+10:00", "Australia/Sydney", "9:30"],
      ["2024-10-06T01:30:00+10:00", "Australia/Sydney", "1:30"],
      ["2024-10-06T03:30:00+11:00", "Australia/Sydney", "3:30"],
      ["2024-10-06T21:30:00+11:00", "Australia/Sydney", "9:30"],
      // America/Santiago fall-back (2024-04-06) and spring-forward (2024-09-08)
      ["2024-04-06T23:30:00-03:00", "America/Santiago", "11:30"],
      ["2024-04-06T23:30:00-04:00", "America/Santiago", "11:30"],
      ["2024-04-07T09:30:00-04:00", "America/Santiago", "9:30"],
      ["2024-09-07T23:30:00-04:00", "America/Santiago", "11:30"],
      ["2024-09-08T01:30:00-03:00", "America/Santiago", "1:30"],
      ["2024-09-08T21:30:00-03:00", "America/Santiago", "9:30"],
    ];

    for (const [iso, zone, expectedClock] of samples) {
      const dt = DateTime.fromISO(iso, { zone, locale: "fr-CM" });
      const expected = expectedDayPeriod("fr-CM", dt.toJSDate(), zone);
      expect(dt.toFormat("a")).toBe(expected);
      expect(dt.toFormat("h:mm a")).toBe(`${expectedClock} ${expected}`);
      expect(dt.toFormat("h:mm a")).not.toContain("null");
    }
  });

  test("emits empty string whenever formatToParts omits dayPeriod regardless of ICU data", () => {
    const origFormatToParts = Intl.DateTimeFormat.prototype.formatToParts;
    const spy = jest
      .spyOn(Intl.DateTimeFormat.prototype, "formatToParts")
      .mockImplementation(function (date) {
        return origFormatToParts
          .call(this, date)
          .filter((p) => p.type.toLowerCase() !== "dayperiod");
      });

    try {
      const am = DateTime.utc(2024, 1, 15, 9, 30, { locale: "fr-FR" });
      const pm = DateTime.utc(2024, 1, 15, 21, 30, { locale: "fr-FR" });
      expect(am.toFormat("a")).toBe("");
      expect(pm.toFormat("a")).toBe("");
      expect(am.toFormat("h:mm a")).toBe("9:30 ");
      expect(pm.toFormat("h:mm a")).toBe("9:30 ");
      expect(am.toFormat("'['a']'")).toBe("[]");
    } finally {
      spy.mockRestore();
    }

    // Confirm built-in behavior is restored after spy cleanup
    const restoredAm = DateTime.utc(2024, 1, 15, 9, 30, { locale: "fr-FR" });
    expect(restoredAm.toFormat("a")).toBe(expectedDayPeriod("fr-FR", restoredAm.toJSDate(), "UTC"));
    expect(restoredAm.toFormat("a").length).toBeGreaterThan(0);
  });

  test("preserves non-empty localized AM/PM meridiems for normal locales", () => {
    const locales = ["en-US", "fr-FR", "zh-CN", "ja-JP", "ar-EG", "zh-SG"];
    for (const locale of locales) {
      const am = DateTime.utc(2024, 1, 15, 9, 30, { locale });
      const pm = DateTime.utc(2024, 1, 15, 21, 30, { locale });
      const amStr = am.toFormat("a");
      const pmStr = pm.toFormat("a");

      expect(amStr.length).toBeGreaterThan(0);
      expect(pmStr.length).toBeGreaterThan(0);
      expect(amStr).not.toBe("null");
      expect(pmStr).not.toBe("null");
      expect(amStr).not.toBe(pmStr);

      if (locale === "en-US") {
        expect(amStr).toBe("AM");
        expect(pmStr).toBe("PM");
      } else {
        expect(amStr).toBe(expectedDayPeriod(locale, am.toJSDate(), "UTC"));
        expect(pmStr).toBe(expectedDayPeriod(locale, pm.toJSDate(), "UTC"));
      }

      const expectedClock = locale === "ar-EG" ? "٩:٣٠" : "9:30";
      expect(am.toFormat("h:mm a")).toBe(`${expectedClock} ${amStr}`);
      expect(pm.toFormat("h:mm a")).toBe(`${expectedClock} ${pmStr}`);
    }

    expect(DateTime.utc(2024, 1, 15, 9, 30, { locale: "zh-CN" }).toFormat("a")).toBe("上午");
    expect(DateTime.utc(2024, 1, 15, 21, 30, { locale: "zh-CN" }).toFormat("a")).toBe("下午");
    expect(DateTime.utc(2024, 1, 15, 9, 30, { locale: "ja-JP" }).toFormat("a")).toBe("午前");
    expect(DateTime.utc(2024, 1, 15, 21, 30, { locale: "ja-JP" }).toFormat("a")).toBe("午後");
    expect(DateTime.utc(2024, 1, 15, 9, 30, { locale: "ar-EG" }).toFormat("a")).toBe("ص");
    expect(DateTime.utc(2024, 1, 15, 21, 30, { locale: "ar-EG" }).toFormat("a")).toBe("م");
    expect(DateTime.utc(2024, 1, 15, 9, 30, { locale: "zh-SG" }).toFormat("a")).toBe("上午");
    expect(DateTime.utc(2024, 1, 15, 21, 30, { locale: "zh-SG" }).toFormat("a")).toBe("下午");
  });
});
