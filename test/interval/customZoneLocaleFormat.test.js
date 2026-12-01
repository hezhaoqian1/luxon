/* global test expect describe */

import { DateTime, Interval, Zone } from "../../src/luxon";

class CustomTransitionZone extends Zone {
  get type() {
    return "custom";
  }

  get name() {
    return "Custom/Shift";
  }

  get isUniversal() {
    return false;
  }

  offset(ts) {
    return ts < Date.UTC(2024, 5, 1, 0, 0, 0) ? 120 : 180;
  }

  offsetName(ts, { format } = {}) {
    const isAfter = ts >= Date.UTC(2024, 5, 1, 0, 0, 0);
    if (format === "long") {
      return isAfter ? "Custom Summer Time" : "Custom Standard Time";
    }
    return isAfter ? "CDT" : "CST";
  }

  formatOffset(ts) {
    return this.offset(ts) === 120 ? "+02:00" : "+03:00";
  }

  equals(otherZone) {
    return otherZone.type === "custom" && otherZone.name === this.name;
  }

  get isValid() {
    return true;
  }
}

class CustomFallBackZone extends Zone {
  get type() {
    return "custom-dst";
  }

  get name() {
    return "Custom/FallBack";
  }

  get isUniversal() {
    return false;
  }

  offset(ts) {
    return ts < Date.UTC(2024, 10, 3, 6, 0, 0) ? -240 : -300;
  }

  offsetName(ts, { format } = {}) {
    const isDst = ts < Date.UTC(2024, 10, 3, 6, 0, 0);
    if (format === "long") {
      return isDst ? "Custom Daylight Time" : "Custom Standard Time";
    }
    return isDst ? "CDT" : "CST";
  }

  formatOffset(ts) {
    return this.offset(ts) === -240 ? "-04:00" : "-05:00";
  }

  equals(otherZone) {
    return otherZone.type === "custom-dst" && otherZone.name === this.name;
  }

  get isValid() {
    return true;
  }
}

describe("Interval#toLocaleString with custom Zone subclasses", () => {
  test("shifts range wall times and substitutes start/end offsetName for custom zones", () => {
    const zone = new CustomTransitionZone();
    // 2024-05-31T22:00Z -> 2024-06-01T00:00+02:00 (CST)
    // 2024-06-01T01:00Z -> 2024-06-01T04:00+03:00 (CDT)
    const start = DateTime.fromMillis(Date.UTC(2024, 4, 31, 22, 0), { zone, locale: "en-US" });
    const end = DateTime.fromMillis(Date.UTC(2024, 5, 1, 1, 0), { zone, locale: "en-US" });
    const iv = Interval.fromDateTimes(start, end);

    const formatted = iv.toLocaleString(DateTime.TIME_24_WITH_SHORT_OFFSET);
    expect(formatted).toContain("00:00");
    expect(formatted).toContain("04:00");
    expect(formatted).toContain("CST");
    expect(formatted).toContain("CDT");
    expect(formatted).not.toContain("22:00");
    expect(formatted).not.toContain("UTC");

    // Multi-day interval crossing the custom zone transition renders distinct start/end zone names
    const start2 = DateTime.fromMillis(Date.UTC(2024, 4, 30, 10, 0), { zone, locale: "en-US" }); // May 30 12:00 CST
    const end2 = DateTime.fromMillis(Date.UTC(2024, 5, 2, 10, 0), { zone, locale: "en-US" }); // Jun 2 13:00 CDT
    const iv2 = Interval.fromDateTimes(start2, end2);
    const full = iv2.toLocaleString({
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZoneName: "short",
    });
    expect(full).toContain("12:00");
    expect(full).toContain("13:00");
    expect(full).toContain("CST");
    expect(full).toContain("CDT");
    expect(full).not.toContain("UTC");
  });

  test("handles custom zone DST fall-back folds, backwards wall clocks, locale separators, and empty/same-offset intervals", () => {
    const zone = new CustomFallBackZone();

    // 1. Same-wall-clock 1-hour fall-back fold: 01:30 CDT -> 01:30 CST
    const foldStart = DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), {
      zone,
      locale: "en-US",
    });
    const foldEnd = DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), {
      zone,
      locale: "en-US",
    });
    const foldIv = Interval.fromDateTimes(foldStart, foldEnd);

    expect(foldIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT – November 3, 2024 at 1:30 AM CST"
    );
    expect(foldIv.toLocaleString(DateTime.DATETIME_SHORT)).toMatchIgnoringWeirdSpaces(
      "11/3/2024, 1:30 AM – 11/3/2024, 1:30 AM"
    );
    expect(foldIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:30 AM – 1:30 AM"
    );
    expect(foldIv.toLocaleString({ timeStyle: "full" })).toMatchIgnoringWeirdSpaces(
      "1:30:00 AM Custom Daylight Time – 1:30:00 AM Custom Standard Time"
    );
    expect(foldIv.toLocaleString({ timeZoneName: "short" })).toMatchIgnoringWeirdSpaces(
      "11/3/2024, CDT – 11/3/2024, CST"
    );
    // Date-only stays collapsed on the same calendar day
    expect(foldIv.toLocaleString(DateTime.DATE_SHORT)).toBe("11/3/2024");

    // 2. Backwards wall-clock across fall-back: 01:45 CDT -> 01:15 CST (30 minutes)
    const backWallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: "en-US" })
    );
    expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
    );
    expect(backWallIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:45 – 1:15 AM"
    );

    // 3. Forward wall-clock across fall-back: 00:30 CDT -> 02:30 CST (3 hours)
    const spanFallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 4, 30, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 7, 30, 0), { zone, locale: "en-US" })
    );
    expect(spanFallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 12:30 AM CDT – November 3, 2024 at 2:30 AM CST"
    );

    // 4. Locale-native range separators on custom zone fold
    const jaStr = Interval.fromDateTimes(
      foldStart.reconfigure({ locale: "ja-JP" }),
      foldEnd.reconfigure({ locale: "ja-JP" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(jaStr).toContain("～");
    expect(jaStr).toContain("CDT");
    expect(jaStr).toContain("CST");

    const koStr = Interval.fromDateTimes(
      foldStart.reconfigure({ locale: "ko-KR" }),
      foldEnd.reconfigure({ locale: "ko-KR" })
    ).toLocaleString(DateTime.DATETIME_FULL);
    expect(koStr).toContain(" ~ ");
    expect(koStr).toContain("CDT");
    expect(koStr).toContain("CST");

    // 5. Empty custom zone interval stays collapsed to a single instant
    const emptyIv = Interval.fromDateTimes(foldStart, foldStart);
    expect(emptyIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT"
    );

    // 6. Mixed-zone interval (start in custom zone, end in UTC) evaluates in start's custom zone
    const mixedIv = Interval.fromDateTimes(
      foldStart,
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "UTC", locale: "en-US" })
    );
    expect(mixedIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM CDT – November 3, 2024 at 1:30 AM CST"
    );

    // 7. Explicit timeZone option overrides custom zone cleanly via IANA path
    expect(
      foldIv.toLocaleString({ ...DateTime.DATETIME_FULL, timeZone: "America/New_York" })
    ).toMatchIgnoringWeirdSpaces(
      "November 3, 2024 at 1:30 AM EDT – November 3, 2024 at 1:30 AM EST"
    );

    // 8. Same-offset non-transition custom zone interval stays compact
    const compactIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 18, 0, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 20, 0, 0), { zone, locale: "en-US" })
    );
    expect(compactIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
      "November 3, 2024, 1:00 – 3:00 PM CST"
    );
    expect(compactIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
      "1:00 – 3:00 PM"
    );
  });

  test("preserves upstream UTC+4:30 fixed-offset behavior", () => {
    const start = DateTime.fromISO("1982-05-25T09:00Z", { setZone: true }).setZone("UTC+4:30");
    const end = DateTime.fromISO("1983-10-14T13:30Z", { setZone: true });
    expect(Interval.fromDateTimes(start, end).toLocaleString(DateTime.DATETIME_FULL)).toMatch(
      /May 25, 1982.*9:00.*AM UTC.*October 14, 1983.*1:30.*PM UTC/
    );
  });

  test("guards +-MAX_DATE shifted overflow and NaN end offsets without throwing RangeError", () => {
    const MAX_DATE = 8640000000000000;
    const posZone = new CustomTransitionZone();
    const s = DateTime.fromMillis(Date.UTC(2024, 0, 1), { zone: posZone, locale: "en-US" });
    const eMax = DateTime.fromMillis(MAX_DATE, { zone: "UTC", locale: "en-US" });
    const ivMax = Interval.fromDateTimes(s, eMax);
    expect(ivMax.isValid).toBe(true);
    expect(() => ivMax.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();

    class NegAtEndZone extends CustomFallBackZone {
      offset(ts) {
        return ts > -MAX_DATE + 3600 * 1000 ? -240 : 0;
      }
    }
    const negAtEnd = new NegAtEndZone();
    const sMin = DateTime.fromMillis(-MAX_DATE + 3600 * 1000, {
      zone: negAtEnd,
      locale: "en-US",
    });
    const eMin = DateTime.fromMillis(-MAX_DATE + 3600 * 1000 * 2, {
      zone: "UTC",
      locale: "en-US",
    });
    const ivMin = Interval.fromDateTimes(sMin, eMin);
    expect(ivMin.isValid).toBe(true);
    expect(() => ivMin.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();

    class NanEndOffsetZone extends CustomFallBackZone {
      offset(ts) {
        return ts > Date.UTC(2024, 10, 3, 6, 0, 0) ? NaN : -240;
      }
    }
    const nanZone = new NanEndOffsetZone();
    const ivNan = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 30, 0), { zone: nanZone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 30, 0), { zone: "UTC", locale: "en-US" })
    );
    expect(() => ivNan.toLocaleString(DateTime.DATETIME_FULL)).not.toThrow();
  });

  test("falls back cleanly to split formatting on pre-PR-#701 runtimes throwing RangeError for backwards shifted ranges", () => {
    const zone = new CustomFallBackZone();
    const backWallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: "en-US" })
    );

    const origFormatRangeToParts = Intl.DateTimeFormat.prototype.formatRangeToParts;
    const origFormatRange = Intl.DateTimeFormat.prototype.formatRange;
    try {
      Intl.DateTimeFormat.prototype.formatRangeToParts = function patchedRangeToParts(a, b) {
        if (+a > +b) {
          throw new RangeError("startDate must be <= endDate");
        }
        return origFormatRangeToParts.call(this, a, b);
      };
      expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
        "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
      );
      expect(backWallIv.toLocaleString(DateTime.TIME_SIMPLE)).toMatchIgnoringWeirdSpaces(
        "1:45 AM – 1:15 AM"
      );

      // Degraded runtime lacking formatRangeToParts whose formatRange throws RangeError on a > b
      Intl.DateTimeFormat.prototype.formatRangeToParts = undefined;
      Intl.DateTimeFormat.prototype.formatRange = function patchedRange(a, b) {
        if (+a > +b) {
          throw new RangeError("startDate must be <= endDate");
        }
        return origFormatRange.call(this, a, b);
      };
      expect(backWallIv.toLocaleString(DateTime.DATETIME_FULL)).toMatchIgnoringWeirdSpaces(
        "November 3, 2024 at 1:45 AM CDT – November 3, 2024 at 1:15 AM CST"
      );
    } finally {
      Intl.DateTimeFormat.prototype.formatRangeToParts = origFormatRangeToParts;
      Intl.DateTimeFormat.prototype.formatRange = origFormatRange;
    }
  });

  test("preserves custom zone shortOffset and longOffset names across DST folds when formatRangeToParts omits timeZoneName", () => {
    class CustomOffsetNameZone extends CustomFallBackZone {
      offsetName(ts, { format } = {}) {
        const isDst = ts < Date.UTC(2024, 10, 3, 6, 0, 0);
        if (format === "shortOffset") return isDst ? "GMT-4" : "GMT-5";
        if (format === "longOffset") return isDst ? "GMT-04:00" : "GMT-05:00";
        return super.offsetName(ts, { format });
      }
    }

    const zone = new CustomOffsetNameZone();
    const backWallIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: "en-US" })
    );

    expect(
      backWallIv.toLocaleString({
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("01:45 AM GMT-4 – 01:15 AM GMT-5");

    expect(
      backWallIv.toLocaleString({
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "longOffset",
      })
    ).toMatchIgnoringWeirdSpaces("01:45 AM GMT-04:00 – 01:15 AM GMT-05:00");

    // Multi-day custom zone interval promotes date fields while preserving distinct shortOffset names
    const multiDayIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 2, 16, 0, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 4, 17, 0, 0), { zone, locale: "en-US" })
    );
    expect(
      multiDayIv.toLocaleString({
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("11/2/2024, 12:00 PM GMT-4 – 11/4/2024, 12:00 PM GMT-5");

    // Partial date formats across years/months promote only omitted higher date units
    const crossYearIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 2, 16, 0, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2025, 10, 2, 17, 0, 0), { zone, locale: "en-US" })
    );
    expect(
      crossYearIv.toLocaleString({
        month: "short",
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Nov 2, 2024, GMT-4 – Nov 2, 2025, GMT-5");

    expect(
      crossYearIv.toLocaleString({
        year: "2-digit",
        month: "short",
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Nov 2, 24, GMT-4 – Nov 2, 25, GMT-5");

    expect(
      crossYearIv.toLocaleString({
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZoneName: "longOffset",
      })
    ).toMatchIgnoringWeirdSpaces("Sat, Nov 2, 2024, GMT-04:00 – Sun, Nov 2, 2025, GMT-05:00");

    const crossMonthIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 9, 20, 16, 0, 0), { zone, locale: "en-US" }),
      DateTime.fromMillis(Date.UTC(2024, 10, 20, 17, 0, 0), { zone, locale: "en-US" })
    );
    expect(
      crossMonthIv.toLocaleString({
        day: "numeric",
        timeZoneName: "shortOffset",
      })
    ).toMatchIgnoringWeirdSpaces("10/20, GMT-4 – 11/20, GMT-5");

    const jaCrossYearIv = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 2, 16, 0, 0), { zone, locale: "ja-JP" }),
      DateTime.fromMillis(Date.UTC(2025, 10, 2, 17, 0, 0), { zone, locale: "ja-JP" })
    );
    const jaMonthOut = jaCrossYearIv.toLocaleString({
      month: "short",
      timeZoneName: "shortOffset",
    });
    expect(jaMonthOut).toContain("2024");
    expect(jaMonthOut).toContain("2025");
    expect(jaMonthOut).toContain("11月");
    expect(jaMonthOut).toContain("GMT-4");
    expect(jaMonthOut).toContain("GMT-5");

    // Chinese & Dangi lunar calendars emit relatedYear/yearName instead of year
    for (const loc of ["zh-CN-u-ca-chinese", "en-US-u-ca-chinese", "ko-KR-u-ca-dangi"]) {
      const s = DateTime.fromMillis(Date.UTC(2024, 10, 2, 16, 0, 0), { zone, locale: loc });
      const e = DateTime.fromMillis(Date.UTC(2025, 10, 2, 17, 0, 0), { zone, locale: loc });
      const iv = Interval.fromDateTimes(s, e);
      for (const opts of [
        { month: "short", day: "numeric", timeZoneName: "shortOffset" },
        { hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" },
      ]) {
        const out = iv.toLocaleString(opts);
        const promoted = opts.month
          ? { ...opts, year: "numeric" }
          : { ...opts, year: "numeric", month: "numeric", day: "numeric" };
        const sYearPart = s
          .toLocaleParts(promoted)
          .find((p) => p.type === "year" || p.type === "relatedYear" || p.type === "yearName");
        const eYearPart = e
          .toLocaleParts(promoted)
          .find((p) => p.type === "year" || p.type === "relatedYear" || p.type === "yearName");
        expect(sYearPart).toBeDefined();
        expect(eYearPart).toBeDefined();
        expect(sYearPart.value).not.toBe(eYearPart.value);
        expect(out).toContain(sYearPart.value);
        expect(out).toContain(eYearPart.value);
        expect(out).toContain("GMT-4");
        expect(out).toContain("GMT-5");
      }
    }

    // Chinese & Dangi calendars with no explicit date/time fields preserve default month & day
    const defaultDateOpts = [
      { timeZoneName: "short" },
      { timeZoneName: "long" },
      { timeZoneName: "shortOffset" },
      { timeZoneName: "longOffset" },
      { era: "short", timeZoneName: "shortOffset" },
    ];

    const enChineseFold = Interval.fromDateTimes(
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), {
        zone,
        locale: "en-US-u-ca-chinese",
      }),
      DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), {
        zone,
        locale: "en-US-u-ca-chinese",
      })
    );
    expect(enChineseFold.toLocaleString({ timeZoneName: "short" })).toMatchIgnoringWeirdSpaces(
      "10/3/2024, CDT – 10/3/2024, CST"
    );
    expect(
      enChineseFold.toLocaleString({ timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("10/3/2024, GMT-4 – 10/3/2024, GMT-5");
    expect(
      enChineseFold.toLocaleString({ era: "short", timeZoneName: "shortOffset" })
    ).toMatchIgnoringWeirdSpaces("Mo10 3, 2024, GMT-4 – Mo10 3, 2024, GMT-5");

    for (const loc of [
      "en-US-u-ca-chinese",
      "zh-CN-u-ca-chinese",
      "ko-KR-u-ca-dangi",
      "en-US-u-ca-dangi",
    ]) {
      const pairs = [
        // Same-day custom zone fall-back fold
        [
          DateTime.fromMillis(Date.UTC(2024, 10, 3, 5, 45, 0), { zone, locale: loc }),
          DateTime.fromMillis(Date.UTC(2024, 10, 3, 6, 15, 0), { zone, locale: loc }),
        ],
        // Cross-year custom zone interval
        [
          DateTime.fromMillis(Date.UTC(2024, 10, 2, 16, 0, 0), { zone, locale: loc }),
          DateTime.fromMillis(Date.UTC(2025, 10, 2, 17, 0, 0), { zone, locale: loc }),
        ],
      ];

      for (const [s, e] of pairs) {
        const iv = Interval.fromDateTimes(s, e);
        for (const opts of defaultDateOpts) {
          const out = iv.toLocaleString(opts);
          const sFormatted = s.toLocaleString(opts);
          const eFormatted = e.toLocaleString(opts);
          const sParts = s.toLocaleParts(opts);
          const eParts = e.toLocaleParts(opts);
          const sMonth = sParts.find((p) => p.type === "month");
          const sDay = sParts.find((p) => p.type === "day");
          const eMonth = eParts.find((p) => p.type === "month");
          const eDay = eParts.find((p) => p.type === "day");
          const sTz = sParts.find((p) => p.type === "timeZoneName");
          const eTz = eParts.find((p) => p.type === "timeZoneName");

          expect(sMonth).toBeDefined();
          expect(sDay).toBeDefined();
          expect(eMonth).toBeDefined();
          expect(eDay).toBeDefined();
          expect(sTz).toBeDefined();
          expect(eTz).toBeDefined();
          expect(sTz.value).not.toBe(eTz.value);
          expect(out).toContain(sFormatted);
          expect(out).toContain(eFormatted);
          expect(out).toContain(sMonth.value);
          expect(out).toContain(sDay.value);
          expect(out).toContain(eMonth.value);
          expect(out).toContain(eDay.value);
          expect(out).toContain(sTz.value);
          expect(out).toContain(eTz.value);
        }
      }
    }

    // dayPeriod + shortOffset/longOffset across cross-month & cross-year DST transitions
    for (const loc of ["en-US", "pt-BR"]) {
      const dayPeriodPairs = [
        // Cross-month custom zone DST fall-back (October -> November)
        [
          DateTime.fromMillis(Date.UTC(2024, 9, 20, 16, 0, 0), { zone, locale: loc }),
          DateTime.fromMillis(Date.UTC(2024, 10, 20, 17, 0, 0), { zone, locale: loc }),
          false,
        ],
        // Cross-year custom zone DST fall-back (October 2024 -> November 2025)
        [
          DateTime.fromMillis(Date.UTC(2024, 9, 20, 16, 0, 0), { zone, locale: loc }),
          DateTime.fromMillis(Date.UTC(2025, 10, 20, 17, 0, 0), { zone, locale: loc }),
          true,
        ],
      ];

      for (const [s, e, isCrossYear] of dayPeriodPairs) {
        const iv = Interval.fromDateTimes(s, e);
        for (const dayPeriod of ["short", "long", "narrow"]) {
          for (const timeZoneName of ["shortOffset", "longOffset"]) {
            const opts = { dayPeriod, timeZoneName };
            const promoted = { ...opts, year: "numeric", month: "numeric", day: "numeric" };
            const out = iv.toLocaleString(opts);
            const sParts = s.toLocaleParts(promoted);
            const eParts = e.toLocaleParts(promoted);
            const sMonth = sParts.find((p) => p.type === "month").value;
            const eMonth = eParts.find((p) => p.type === "month").value;
            const sTz = sParts.find((p) => p.type === "timeZoneName").value;
            const eTz = eParts.find((p) => p.type === "timeZoneName").value;

            expect(sMonth).toBe("10");
            expect(eMonth).toBe("11");
            expect(sTz).not.toBe(eTz);
            expect(out).toContain(s.toLocaleString(promoted));
            expect(out).toContain(e.toLocaleString(promoted));
            expect(out).toContain(sTz);
            expect(out).toContain(eTz);

            if (loc === "en-US") {
              expect(out).toContain("10/20/2024");
              expect(out).toContain(isCrossYear ? "11/20/2025" : "11/20/2024");
              expect(out).toContain(timeZoneName === "shortOffset" ? "GMT-4" : "GMT-04:00");
              expect(out).toContain(timeZoneName === "shortOffset" ? "GMT-5" : "GMT-05:00");
            } else {
              expect(out).toContain("20/10/2024");
              expect(out).toContain(isCrossYear ? "20/11/2025" : "20/11/2024");
            }
          }
        }
      }
    }
  });
});
