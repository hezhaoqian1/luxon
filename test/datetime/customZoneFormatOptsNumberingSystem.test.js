/* global test expect describe */

import { DateTime, IANAZone, Interval, Zone } from "../../src/luxon";

class WrappedIANAZone extends Zone {
  constructor(name) {
    super();
    this.inner = IANAZone.create(name);
    this.receivedLocales = [];
  }

  get type() {
    return "wrapped-iana";
  }

  get name() {
    return this.inner.name;
  }

  get isUniversal() {
    return false;
  }

  get isValid() {
    return this.inner.isValid;
  }

  offsetName(ts, opts) {
    this.receivedLocales.push(opts && opts.locale);
    return this.inner.offsetName(ts, opts);
  }

  formatOffset(ts, format) {
    return this.inner.formatOffset(ts, format);
  }

  offset(ts) {
    return this.inner.offset(ts);
  }

  equals(other) {
    return other instanceof WrappedIANAZone && other.name === this.name;
  }
}

function makePair(iso, zoneName, opts) {
  const wrapped = new WrappedIANAZone(zoneName);
  const custom = DateTime.fromISO(iso, { zone: wrapped, ...opts });
  const iana = DateTime.fromISO(iso, { zone: zoneName, ...opts });
  return { wrapped, custom, iana };
}

describe("custom Zone honors formatOpts.numberingSystem in toLocaleString, toLocaleParts, and Interval#toLocaleString", () => {
  test("en-US with numberingSystem: 'arab' honors formatOpts.numberingSystem override without mixed digits", () => {
    const { wrapped, custom, iana } = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });

    const latnOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" };
    const latnResult = custom.toLocaleString(latnOpts);
    expect(latnResult).toBe(iana.toLocaleString(latnOpts));
    expect(latnResult).toContain("12");
    expect(latnResult).toContain("+2");
    expect(latnResult).not.toContain("٢");
    expect(wrapped.receivedLocales).toEqual(["en-US-u-nu-latn"]);

    wrapped.receivedLocales.length = 0;
    const bengOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "beng" };
    const bengResult = custom.toLocaleString(bengOpts);
    expect(bengResult).toBe(iana.toLocaleString(bengOpts));
    expect(bengResult).toContain("১২");
    expect(bengResult).toContain("+২");
    expect(bengResult).not.toContain("٢");
    expect(wrapped.receivedLocales).toEqual(["en-US-u-nu-beng"]);

    // Omitting numberingSystem or passing undefined preserves Locale numberingSystem (#164)
    wrapped.receivedLocales.length = 0;
    const defaultOpts = { hour: "numeric", timeZoneName: "short" };
    expect(custom.toLocaleString(defaultOpts)).toBe(iana.toLocaleString(defaultOpts));
    expect(custom.toLocaleString({ ...defaultOpts, numberingSystem: undefined })).toBe(
      iana.toLocaleString({ ...defaultOpts, numberingSystem: undefined })
    );
    expect(wrapped.receivedLocales).toEqual(["en-US-u-nu-arab", "en-US-u-nu-arab"]);

    // 1st-arg formatOpts.numberingSystem takes precedence over 2nd-arg opts.numberingSystem
    expect(custom.toLocaleString(latnOpts, { numberingSystem: "beng" })).toBe(
      iana.toLocaleString(latnOpts, { numberingSystem: "beng" })
    );

    // Long offset and timeStyle forms on Etc/GMT-5 match IANAZone
    const gmt5 = makePair("2024-07-15T12:00:00", "Etc/GMT-5", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    for (const fmtOpts of [
      { hour: "numeric", timeZoneName: "long", numberingSystem: "latn" },
      { timeStyle: "long", numberingSystem: "latn" },
      { timeStyle: "full", numberingSystem: "latn" },
    ]) {
      expect(gmt5.custom.toLocaleString(fmtOpts)).toBe(gmt5.iana.toLocaleString(fmtOpts));
    }
  });

  test("ar-EG with custom Zone honors formatOpts.numberingSystem ('latn', 'beng', 'arab')", () => {
    const { wrapped, custom, iana } = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG",
    });

    const latnOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" };
    const latnResult = custom.toLocaleString(latnOpts);
    expect(latnResult).toBe(iana.toLocaleString(latnOpts));
    expect(latnResult).toContain("12");
    expect(latnResult).toContain("+2");
    expect(latnResult).not.toContain("٢");
    expect(wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn"]);

    const bengOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "beng" };
    expect(custom.toLocaleString(bengOpts)).toBe(iana.toLocaleString(bengOpts));

    // Without formatOpts.numberingSystem, custom Zone still receives plain locale
    wrapped.receivedLocales.length = 0;
    expect(custom.toLocaleString({ hour: "numeric", timeZoneName: "short" })).toBe(
      iana.toLocaleString({ hour: "numeric", timeZoneName: "short" })
    );
    expect(wrapped.receivedLocales).toEqual(["ar-EG"]);

    // Reverse direction: ar-EG with Locale numberingSystem 'latn' overridden by 'arab'
    const arLatn = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const arabOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "arab" };
    const arabResult = arLatn.custom.toLocaleString(arabOpts);
    expect(arabResult).toBe(arLatn.iana.toLocaleString(arabOpts));
    expect(arabResult).toContain("٢");
    expect(arabResult).not.toContain("2");
  });

  test("Interval#toLocaleString honors formatOpts.numberingSystem across same-offset and DST transitions", () => {
    const bengOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "beng" };
    const bengMinOpts = {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
      numberingSystem: "beng",
    };

    // Same offset (non-split formatRangeToParts path)
    const sameStart = makePair("2024-07-15T10:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    const sameEnd = makePair("2024-07-15T14:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    const sameCustom = Interval.fromDateTimes(
      sameStart.custom,
      sameEnd.custom.setZone(sameStart.wrapped)
    );
    const sameIana = Interval.fromDateTimes(sameStart.iana, sameEnd.iana);
    const sameFormatted = sameCustom.toLocaleString(bengOpts);
    expect(sameFormatted).toBe(sameIana.toLocaleString(bengOpts));
    expect(sameFormatted).toContain("২");
    expect(sameFormatted).not.toMatch(/[٠-٩]/);

    // Spring-forward DST transition (GMT+1 -> GMT+2, split path)
    const springStart = makePair("2024-03-31T00:30:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    const springEndCustom = DateTime.fromISO("2024-03-31T04:30:00", {
      zone: springStart.wrapped,
      locale: "en-US",
      numberingSystem: "arab",
    });
    const springEndIana = DateTime.fromISO("2024-03-31T04:30:00", {
      zone: "Europe/Paris",
      locale: "en-US",
      numberingSystem: "arab",
    });
    const springFormatted = Interval.fromDateTimes(
      springStart.custom,
      springEndCustom
    ).toLocaleString(bengOpts);
    expect(springFormatted).toBe(
      Interval.fromDateTimes(springStart.iana, springEndIana).toLocaleString(bengOpts)
    );
    expect(springFormatted).toContain("১");
    expect(springFormatted).toContain("২");
    expect(springFormatted).not.toMatch(/[٠-٩]/);

    // Fall-back DST fold where shifted end precedes shifted start (RangeError -> formatSplit path)
    const foldWrapped = new WrappedIANAZone("Europe/Paris");
    const foldStartCustom = DateTime.fromISO("2024-10-27T00:30:00Z", {
      zone: foldWrapped,
      locale: "en-US",
      numberingSystem: "arab",
    });
    const foldEndCustom = DateTime.fromISO("2024-10-27T01:15:00Z", {
      zone: foldWrapped,
      locale: "en-US",
      numberingSystem: "arab",
    });
    const foldStartIana = DateTime.fromISO("2024-10-27T00:30:00Z", {
      zone: "Europe/Paris",
      locale: "en-US",
      numberingSystem: "arab",
    });
    const foldEndIana = DateTime.fromISO("2024-10-27T01:15:00Z", {
      zone: "Europe/Paris",
      locale: "en-US",
      numberingSystem: "arab",
    });
    const foldFormatted = Interval.fromDateTimes(foldStartCustom, foldEndCustom).toLocaleString(
      bengMinOpts
    );
    expect(foldFormatted).toBe(
      Interval.fromDateTimes(foldStartIana, foldEndIana).toLocaleString(bengMinOpts)
    );
    expect(foldFormatted).toContain("২");
    expect(foldFormatted).toContain("১");
    expect(foldFormatted).not.toMatch(/[٠-٩]/);

    // ar-EG across spring-forward DST with numberingSystem: 'latn'
    const arWrapped = new WrappedIANAZone("Europe/Paris");
    const arSpringCustom = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-31T00:30:00", { zone: arWrapped, locale: "ar-EG" }),
      DateTime.fromISO("2024-03-31T04:30:00", { zone: arWrapped, locale: "ar-EG" })
    );
    const arSpringIana = Interval.fromDateTimes(
      DateTime.fromISO("2024-03-31T00:30:00", { zone: "Europe/Paris", locale: "ar-EG" }),
      DateTime.fromISO("2024-03-31T04:30:00", { zone: "Europe/Paris", locale: "ar-EG" })
    );
    const latnOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" };
    const arSpringFormatted = arSpringCustom.toLocaleString(latnOpts);
    expect(arSpringFormatted).toBe(arSpringIana.toLocaleString(latnOpts));
    expect(arSpringFormatted).not.toMatch(/[٠-٩]/);
  });

  test("unrecognized ('zzzz', null) and uppercase ('LATN') numberingSystem tags match ECMA-402 fallback precedence", () => {
    const zzzzOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "zzzz" };
    const upperOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "LATN" };

    // ar-EG-u-nu-latn + unrecognized "zzzz" falls back to "latn"
    const arEmbeddedLatn = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG-u-nu-latn",
    });
    const resEmbedded = arEmbeddedLatn.custom.toLocaleString(zzzzOpts);
    expect(resEmbedded).toBe(arEmbeddedLatn.iana.toLocaleString(zzzzOpts));
    expect(resEmbedded).toContain("12");
    expect(resEmbedded).toContain("+2");
    expect(resEmbedded).not.toContain("٢");

    // null coerces to valid unrecognized 4-letter "null" and also falls back to "latn"
    const nullOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: null };
    expect(arEmbeddedLatn.custom.toLocaleString(nullOpts)).toBe(
      arEmbeddedLatn.iana.toLocaleString(nullOpts)
    );

    // en-US with Locale numberingSystem 'arab' + unrecognized "zzzz" falls back to "arab"
    const enArab = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    const resEnArab = enArab.custom.toLocaleString(zzzzOpts);
    expect(resEnArab).toBe(enArab.iana.toLocaleString(zzzzOpts));
    expect(resEnArab).toContain("١٢");
    expect(resEnArab).toContain("+٢");

    // ar-EG without explicit numberingSystem + "zzzz" falls back to "arab"
    const arPlain = makePair("2024-07-15T12:00:00", "Europe/Paris", { locale: "ar-EG" });
    expect(arPlain.custom.toLocaleString(zzzzOpts)).toBe(arPlain.iana.toLocaleString(zzzzOpts));

    // 2nd-arg opts.numberingSystem: 'latn' is retained when 1st-arg formatOpts.numberingSystem is 'zzzz'
    expect(arPlain.custom.toLocaleString(zzzzOpts, { numberingSystem: "latn" })).toBe(
      arPlain.iana.toLocaleString(zzzzOpts, { numberingSystem: "latn" })
    );

    // Uppercase "LATN" in constructor options matches Intl.DateTimeFormat's resolved numberingSystem
    expect(arPlain.custom.toLocaleString(upperOpts)).toBe(arPlain.iana.toLocaleString(upperOpts));
    expect(enArab.custom.toLocaleString(upperOpts)).toBe(enArab.iana.toLocaleString(upperOpts));

    // Structurally invalid BCP 47 numberingSystem tags throw RangeError like IANAZone
    for (const bad of ["", "not_valid!!"]) {
      const badOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: bad };
      expect(() => arPlain.iana.toLocaleString(badOpts)).toThrow(RangeError);
      expect(() => arPlain.custom.toLocaleString(badOpts)).toThrow(RangeError);
    }
  });

  test("outputCalendar never leaks into offsetName locale or duplicates -u- extensions", () => {
    const latnOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" };
    const arabOpts = { hour: "numeric", timeZoneName: "short", numberingSystem: "arab" };

    // Valid outputCalendar + Locale numberingSystem + formatOpts override
    const withCalAndNs = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
      outputCalendar: "hebrew",
    });
    expect(withCalAndNs.custom.toLocaleString(latnOpts)).toBe(
      withCalAndNs.iana.toLocaleString(latnOpts)
    );
    expect(withCalAndNs.wrapped.receivedLocales).toEqual(["en-US-u-nu-latn"]);

    // Valid outputCalendar without Locale numberingSystem
    const calOnly = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "en-US",
      outputCalendar: "hebrew",
    });
    expect(calOnly.custom.toLocaleString(arabOpts)).toBe(calOnly.iana.toLocaleString(arabOpts));
    expect(calOnly.wrapped.receivedLocales).toEqual(["en-US-u-nu-arab"]);

    calOnly.wrapped.receivedLocales.length = 0;
    expect(calOnly.custom.toLocaleString({ hour: "numeric", timeZoneName: "short" })).toBe(
      calOnly.iana.toLocaleString({ hour: "numeric", timeZoneName: "short" })
    );
    expect(calOnly.wrapped.receivedLocales).toEqual(["en-US"]);

    // Unrecognized valid BCP 47 outputCalendar
    const unrecognizedCal = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG",
      outputCalendar: "notacal",
    });
    expect(unrecognizedCal.custom.toLocaleString(latnOpts)).toBe(
      unrecognizedCal.iana.toLocaleString(latnOpts)
    );
    expect(unrecognizedCal.wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn"]);

    // Malformed outputCalendar throws RangeError in toLocaleString just like IANAZone,
    // while offsetNameShort continues to strip outputCalendar without throwing
    const malformedCal = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG",
      outputCalendar: "not_valid!!",
    });
    expect(() => malformedCal.iana.toLocaleString(latnOpts)).toThrow(RangeError);
    expect(() => malformedCal.custom.toLocaleString(latnOpts)).toThrow(RangeError);
    expect(malformedCal.custom.offsetNameShort).toBe(malformedCal.iana.offsetNameShort);
    expect(malformedCal.wrapped.receivedLocales).toEqual(["ar-EG"]);

    // Malformed embedded -u-ca- is stripped by parseLocaleString and still gets single -u-nu-
    const embeddedMalformed = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG-u-ca-not_valid!!",
    });
    expect(embeddedMalformed.custom.toLocaleString(latnOpts)).toBe(
      embeddedMalformed.iana.toLocaleString(latnOpts)
    );
    expect(embeddedMalformed.wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn"]);

    // Embedded valid -u-ca-...-nu-... replaces nu without duplicating -u-
    const embeddedValid = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG-u-ca-hebrew-nu-arab",
    });
    expect(embeddedValid.custom.toLocaleString(latnOpts)).toBe(
      embeddedValid.iana.toLocaleString(latnOpts)
    );
    expect(embeddedValid.wrapped.receivedLocales).toEqual(["ar-EG-u-ca-hebrew-nu-latn"]);

    // Per-call 2nd-arg outputCalendar and 1st-arg calendar do not leak into offsetName locale
    const arPlain = makePair("2024-07-15T12:00:00", "Europe/Paris", { locale: "ar-EG" });
    expect(arPlain.custom.toLocaleString(latnOpts, { outputCalendar: "hebrew" })).toBe(
      arPlain.iana.toLocaleString(latnOpts, { outputCalendar: "hebrew" })
    );
    expect(arPlain.custom.toLocaleString({ ...latnOpts, calendar: "hebrew" })).toBe(
      arPlain.iana.toLocaleString({ ...latnOpts, calendar: "hebrew" })
    );
    expect(arPlain.wrapped.receivedLocales).toEqual(["ar-EG-u-nu-latn", "ar-EG-u-nu-latn"]);
  });

  test("toLocaleParts and dtFormatter#formatToParts match IANAZone", () => {
    const enArab = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "en-US",
      numberingSystem: "arab",
    });
    const arPlain = makePair("2024-07-15T12:00:00", "Europe/Paris", { locale: "ar-EG" });
    const arLatn = makePair("2024-07-15T12:00:00", "Europe/Paris", {
      locale: "ar-EG",
      numberingSystem: "latn",
    });

    const cases = [
      [enArab, { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" }],
      [enArab, { hour: "numeric", timeZoneName: "short", numberingSystem: "beng" }],
      [arPlain, { hour: "numeric", timeZoneName: "short", numberingSystem: "latn" }],
      [arPlain, { hour: "numeric", timeZoneName: "short", numberingSystem: "beng" }],
      [arPlain, { hour: "numeric", timeZoneName: "short", numberingSystem: "LATN" }],
      [arLatn, { hour: "numeric", timeZoneName: "short", numberingSystem: "zzzz" }],
    ];

    for (const [pair, opts] of cases) {
      expect(pair.custom.toLocaleParts(opts)).toEqual(pair.iana.toLocaleParts(opts));
      // Direct dtFormatter#formatToParts exercises uncloned Locale with intlOpts.numberingSystem
      expect(pair.custom.loc.dtFormatter(pair.custom, opts).formatToParts()).toEqual(
        pair.iana.loc.dtFormatter(pair.iana, opts).formatToParts()
      );
    }
  });
});
