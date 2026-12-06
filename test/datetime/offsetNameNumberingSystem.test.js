/* global test expect describe */

import { DateTime, IANAZone, Settings, Zone } from "../../src/luxon";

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

function intlTimeZoneName(dt, style) {
  const part = dt
    .toLocaleParts({ timeZoneName: style })
    .find((p) => p.type.toLowerCase() === "timezonename");
  return part ? part.value : null;
}

describe("offsetNameShort, offsetNameLong, and toFormat('ZZZZ'/'ZZZZZ') respect numberingSystem", () => {
  test("ar-EG with numberingSystem: 'latn' formats Latin digits for short and long offset names", () => {
    const paris = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const expectedParisShort = intlTimeZoneName(paris, "short");
    expect(expectedParisShort).toContain("2");
    expect(expectedParisShort).not.toContain("٢");
    expect(paris.offsetNameShort).toBe(expectedParisShort);
    expect(paris.toFormat("ZZZZ")).toBe(expectedParisShort);

    // Etc/GMT-5 produces numeric offset in BOTH short and long forms
    const gmt5 = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const expectedGmt5Short = intlTimeZoneName(gmt5, "short");
    const expectedGmt5Long = intlTimeZoneName(gmt5, "long");
    expect(expectedGmt5Short).toContain("5");
    expect(expectedGmt5Long).toContain("05:00");
    expect(gmt5.offsetNameShort).toBe(expectedGmt5Short);
    expect(gmt5.offsetNameLong).toBe(expectedGmt5Long);
    expect(gmt5.toFormat("ZZZZ")).toBe(expectedGmt5Short);
    expect(gmt5.toFormat("ZZZZZ")).toBe(expectedGmt5Long);
  });

  test("en-US with non-Latin numberingSystem (arab, beng) formats localized digits", () => {
    for (const [ns, expectedDigit] of [
      ["arab", "٢"],
      ["beng", "২"],
    ]) {
      const paris = DateTime.fromISO("2024-07-15T12:00:00", {
        zone: "Europe/Paris",
        locale: "en-US",
        numberingSystem: ns,
      });
      const expectedShort = intlTimeZoneName(paris, "short");
      expect(expectedShort).toContain(expectedDigit);
      expect(paris.offsetNameShort).toBe(expectedShort);
      expect(paris.toFormat("ZZZZ")).toBe(expectedShort);
    }

    const gmt5Arab = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "en-US",
      numberingSystem: "arab",
    });
    const expectedLong = intlTimeZoneName(gmt5Arab, "long");
    expect(expectedLong).toContain("٠٥:٠٠");
    expect(gmt5Arab.offsetNameLong).toBe(expectedLong);
    expect(gmt5Arab.toFormat("ZZZZZ")).toBe(expectedLong);
  });

  test("explicit numberingSystem overrides embedded -u-nu- extension in locale string", () => {
    const dt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG-u-nu-arab",
      numberingSystem: "latn",
    });
    const expected = intlTimeZoneName(dt, "short");
    expect(expected).toContain("2");
    expect(dt.offsetNameShort).toBe(expected);
    expect(dt.toFormat("ZZZZ")).toBe(expected);

    const withCalAndNu = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "ar-EG-u-ca-islamic-nu-arab",
      numberingSystem: "latn",
    });
    expect(withCalAndNu.offsetNameShort).toBe(intlTimeZoneName(withCalAndNu, "short"));
    expect(withCalAndNu.offsetNameLong).toBe(intlTimeZoneName(withCalAndNu, "long"));
    expect(withCalAndNu.toFormat("ZZZZ")).toBe(intlTimeZoneName(withCalAndNu, "short"));
    expect(withCalAndNu.toFormat("ZZZZZ")).toBe(intlTimeZoneName(withCalAndNu, "long"));
  });

  test("reconfigure, per-call toFormat opts, and Settings.defaultNumberingSystem all take effect", () => {
    const base = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG",
    });
    const baseArab = intlTimeZoneName(base, "short");
    expect(baseArab).toContain("٢");
    expect(base.offsetNameShort).toBe(baseArab);
    expect(base.toFormat("ZZZZ")).toBe(baseArab);

    // Per-call toFormat numberingSystem override
    const reconf = base.reconfigure({ numberingSystem: "latn" });
    const expectedLatn = intlTimeZoneName(reconf, "short");
    expect(expectedLatn).toContain("2");
    expect(reconf.offsetNameShort).toBe(expectedLatn);
    expect(reconf.toFormat("ZZZZ")).toBe(expectedLatn);
    expect(base.toFormat("ZZZZ", { numberingSystem: "latn" })).toBe(expectedLatn);

    // Per-call toFormat locale + numberingSystem override from en-US DateTime
    const enDt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "en-US",
    });
    expect(enDt.toFormat("ZZZZ", { locale: "ar-EG", numberingSystem: "latn" })).toContain("5");
    expect(enDt.toFormat("ZZZZZ", { locale: "ar-EG", numberingSystem: "latn" })).toContain("05:00");

    // Settings.defaultNumberingSystem
    const savedLoc = Settings.defaultLocale;
    const savedNs = Settings.defaultNumberingSystem;
    try {
      Settings.defaultLocale = "ar-EG";
      Settings.defaultNumberingSystem = "latn";
      const fromDefaults = DateTime.fromISO("2024-07-15T12:00:00", { zone: "Europe/Paris" });
      expect(fromDefaults.offsetNameShort).toBe(expectedLatn);
      expect(fromDefaults.toFormat("ZZZZ")).toBe(expectedLatn);
    } finally {
      Settings.defaultLocale = savedLoc;
      Settings.defaultNumberingSystem = savedNs;
    }
  });

  test("SystemZone and custom Zone subclasses honor numberingSystem consistently", () => {
    // Under Jest TZ=America/New_York, ar-EG short offset name for NY is numeric (GMT-4)
    const sysDt = DateTime.local(2024, 7, 15, 12, {
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const expectedSysShort = intlTimeZoneName(sysDt, "short");
    expect(sysDt.offsetNameShort).toBe(expectedSysShort);
    expect(sysDt.toFormat("ZZZZ")).toBe(expectedSysShort);

    // Custom Zone wrapping IANAZone matches IANAZone across getters, toFormat, and toLocaleString
    const wrapped = new WrappedIANAZone("Etc/GMT-5");
    const customDt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: wrapped,
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const ianaDt = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Etc/GMT-5",
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    expect(customDt.offsetNameShort).toBe(ianaDt.offsetNameShort);
    expect(customDt.offsetNameLong).toBe(ianaDt.offsetNameLong);
    expect(customDt.toFormat("ZZZZ")).toBe(ianaDt.toFormat("ZZZZ"));
    expect(customDt.toFormat("ZZZZZ")).toBe(ianaDt.toFormat("ZZZZZ"));
    expect(customDt.toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)).toBe(
      ianaDt.toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)
    );
    expect(customDt.toLocaleString(DateTime.TIME_WITH_LONG_OFFSET)).toBe(
      ianaDt.toLocaleString(DateTime.TIME_WITH_LONG_OFFSET)
    );
  });

  test("outputCalendar values (valid and invalid) do not interfere with offsetName resolution", () => {
    const baseParis = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    const expectedShort = baseParis.offsetNameShort;
    const expectedLong = baseParis.offsetNameLong;

    for (const cal of ["hebrew", "buddhist", "islamic", "chinese", "invalid-cal"]) {
      const dt = DateTime.fromISO("2024-07-15T12:00:00", {
        zone: "Europe/Paris",
        locale: "ar-EG",
        numberingSystem: "latn",
        outputCalendar: cal,
      });
      expect(dt.offsetNameShort).toBe(expectedShort);
      expect(dt.offsetNameLong).toBe(expectedLong);
      expect(dt.toFormat("ZZZZ")).toBe(expectedShort);
      expect(dt.toFormat("ZZZZZ")).toBe(expectedLong);
    }

    // Malformed outputCalendar does not leak into offsetNameLocale()
    const malformedCalEn = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "en-US",
      outputCalendar: "not_valid!!",
    });
    expect(malformedCalEn.offsetNameShort).toBe("GMT+2");
    expect(malformedCalEn.offsetNameLong).toBe("Central European Summer Time");
    expect(malformedCalEn.toFormat("ZZZZ")).toBe("GMT+2");
    expect(malformedCalEn.toFormat("ZZZZZ")).toBe("Central European Summer Time");

    const malformedCalAr = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: "Europe/Paris",
      locale: "ar-EG",
      numberingSystem: "latn",
      outputCalendar: "not_valid!!",
    });
    expect(malformedCalAr.offsetNameShort).toBe(expectedShort);
    expect(malformedCalAr.offsetNameLong).toBe(expectedLong);

    // Without numberingSystem, custom zones receive plain locale without extraneous -u-ca-
    const wrapped = new WrappedIANAZone("Europe/Paris");
    const calOnly = DateTime.fromISO("2024-07-15T12:00:00", {
      zone: wrapped,
      locale: "en-US",
      outputCalendar: "hebrew",
    });
    expect(calOnly.offsetNameShort).toBe("GMT+2");
    expect(wrapped.receivedLocales).toEqual(["en-US"]);
  });

  test("FixedOffsetZone and invalid DateTimes remain unaffected", () => {
    const fixed = DateTime.fromISO("2024-07-15T12:00:00+02:00", {
      setZone: true,
      locale: "ar-EG",
      numberingSystem: "latn",
    });
    expect(fixed.offsetNameShort).toBe("UTC+2");
    expect(fixed.offsetNameLong).toBe("UTC+2");
    expect(fixed.toFormat("ZZZZ")).toBe("UTC+2");
    expect(fixed.toFormat("ZZZZZ")).toBe("UTC+2");

    const inv = DateTime.invalid("because");
    expect(inv.offsetNameShort).toBeNull();
    expect(inv.offsetNameLong).toBeNull();
    expect(inv.toFormat("ZZZZ")).toBe("Invalid DateTime");
  });
});
