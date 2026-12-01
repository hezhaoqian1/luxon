/* global test expect describe jest */
import { Info, Settings } from "../../src/luxon";

function withSavedSettings(fn) {
  const prevLocale = Settings.defaultLocale;
  const prevCal = Settings.defaultOutputCalendar;
  const prevNum = Settings.defaultNumberingSystem;
  try {
    fn();
  } finally {
    Settings.defaultLocale = prevLocale;
    Settings.defaultOutputCalendar = prevCal;
    Settings.defaultNumberingSystem = prevNum;
    Settings.resetCaches();
  }
}

describe("Info.months / Info.monthsFormat BCP-47 -u-ca- preservation and non-Gregorian calendars", () => {
  test("preserves BCP-47 -u-ca- calendar tag when outputCalendar is omitted", () => {
    const faPersian = Info.months("long", { locale: "fa-IR-u-ca-persian" });
    expect(faPersian).toHaveLength(12);
    expect(faPersian[0]).toBe("فروردین");
    expect(faPersian[11]).toBe("اسفند");

    const faPersianFmt = Info.monthsFormat("long", { locale: "fa-IR-u-ca-persian" });
    expect(faPersianFmt).toEqual(faPersian);

    expect(Info.months("long", { locale: "en-US-u-ca-persian" })).toEqual([
      "Farvardin",
      "Ordibehesht",
      "Khordad",
      "Tir",
      "Mordad",
      "Shahrivar",
      "Mehr",
      "Aban",
      "Azar",
      "Dey",
      "Bahman",
      "Esfand",
    ]);

    expect(Info.months("long", { locale: "en-US-u-ca-hebrew" })[0]).toBe("Tishri");
    expect(Info.months("long", { locale: "en-US-u-ca-ethiopic" })).toHaveLength(13);
    expect(Info.months("long", { locale: "en-US-u-ca-ethiopic" })[12]).toBe("Pagumen");

    // Preserves both -u-nu- and -u-ca- extensions together
    expect(Info.months("numeric", { locale: "en-US-u-nu-arab-ca-persian" })).toEqual([
      "١",
      "٢",
      "٣",
      "٤",
      "٥",
      "٦",
      "٧",
      "٨",
      "٩",
      "١٠",
      "١١",
      "١٢",
    ]);

    // Settings.defaultLocale carrying -u-ca- is also respected when locale & outputCalendar are omitted
    withSavedSettings(() => {
      Settings.defaultLocale = "fa-IR-u-ca-persian";
      expect(Info.months("long")[0]).toBe("فروردین");
      expect(Info.monthsFormat("long")[11]).toBe("اسفند");
    });
  });

  test("handles explicit outputCalendar overrides, null deferral to Settings.defaultOutputCalendar, and private-use -x- tags", () => {
    // Explicit outputCalendar: "gregory" still overrides -u-ca-persian
    const faGreg = Info.months("long", {
      locale: "fa-IR-u-ca-persian",
      outputCalendar: "gregory",
    });
    expect(faGreg[0]).toBe("ژانویه");
    expect(faGreg[11]).toBe("دسامبر");

    // Private-use -x- subtag is not a BCP-47 -u-ca- tag -> defaults to gregory
    const faPriv = Info.months("long", { locale: "fa-IR-x-u-ca-persian" });
    expect(faPriv[0]).toBe("ژانویه");

    // Omitted outputCalendar without -u-ca- still defaults to gregory even if Settings.defaultOutputCalendar is set,
    // while explicit outputCalendar: null defers to Settings.defaultOutputCalendar
    withSavedSettings(() => {
      Settings.defaultOutputCalendar = "persian";
      expect(Info.months("long", { locale: "en-US" })[0]).toBe("January");
      expect(Info.months("long", { locale: "en-US", outputCalendar: null })[0]).toBe("Farvardin");
      expect(Info.monthsFormat("long", { locale: "en-US", outputCalendar: null })[11]).toBe(
        "Esfand"
      );
    });
  });

  test("Settings.defaultOutputCalendar precedence with BCP-47 -u-ca- on call-site locale and Settings.defaultLocale", () => {
    withSavedSettings(() => {
      Settings.defaultLocale = "fa-IR-u-ca-persian";
      Settings.defaultOutputCalendar = null;
      expect(Info.months("long")[0]).toBe("فروردین");
      expect(Info.monthsFormat("long")[11]).toBe("اسفند");

      Settings.defaultOutputCalendar = "gregory";
      expect(Info.months("long")[0]).toBe("ژانویه");
      expect(Info.monthsFormat("long")[11]).toBe("دسامبر");

      Settings.defaultOutputCalendar = "hebrew";
      expect(Info.months("long", { locale: "fa-IR-u-ca-persian" })[0]).toBe("فروردین");
      expect(Info.monthsFormat("long", { locale: "fa-IR-u-ca-persian" })[11]).toBe("اسفند");
      expect(Info.months("long", { locale: "en-US-u-ca-persian" })[0]).toBe("Farvardin");
      expect(Info.monthsFormat("long", { locale: "en-US-u-ca-persian" })[11]).toBe("Esfand");
      expect(Info.months("long", { locale: "en-US-u-ca-gregory" })[0]).toBe("January");
      expect(Info.monthsFormat("long", { locale: "en-US-u-ca-gregory" })[11]).toBe("December");
      expect(Info.months("long", { locale: "en-US-U-CA-ISLAMIC-CIVIL-NU-LATN" })[0]).toBe(
        "Muharram"
      );

      Settings.defaultLocale = "en-US-u-ca-gregory";
      expect(Info.months("long")[0]).toBe("January");
      expect(Info.monthsFormat("long")[11]).toBe("December");
      expect(Info.months("long", { outputCalendar: null })[0]).toBe("Tishri");

      Settings.defaultLocale = "fa-IR-u-ca-persian";
      expect(Info.months("long")[0]).toBe("ژانویه");
      expect(Info.monthsFormat("long")[11]).toBe("دسامبر");
      expect(Info.months("long", { outputCalendar: null })).toEqual(
        Info.months("long", { locale: "fa-IR", outputCalendar: "hebrew" })
      );
      expect(Info.monthsFormat("long", { outputCalendar: null })).toEqual(
        Info.monthsFormat("long", { locale: "fa-IR", outputCalendar: "hebrew" })
      );
    });
  });

  test("resolves unrecognized BCP-47 calendar tags, aliases, and invalid calendar strings", () => {
    const persianDigits = ["۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹", "۱۰", "۱۱", "۱۲"];
    const latinDigits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

    // Unrecognized BCP-47 calendar tag falls back to locale's resolved calendar without rotation
    expect(Info.months("numeric", { locale: "fa-IR", outputCalendar: "jalali" })).toEqual(
      persianDigits
    );
    expect(Info.monthsFormat("numeric", { locale: "fa-IR", outputCalendar: "jalali" })).toEqual(
      persianDigits
    );
    const faJalali = Info.months("long", { locale: "fa-IR", outputCalendar: "jalali" });
    expect(faJalali[0]).toBe("فروردین");
    expect(faJalali[11]).toBe("اسفند");

    expect(Info.months("numeric", { locale: "en-US", outputCalendar: "jalali" })).toEqual(
      latinDigits
    );
    expect(Info.months("long", { locale: "en-US", outputCalendar: "jalali" })[0]).toBe("January");

    // Unrecognized calendar tags and aliases must not probe or pollute cache with raw/uncanonical keys
    Settings.resetCaches();
    const dtfSpy = jest.spyOn(Intl, "DateTimeFormat");
    try {
      expect(Info.months("numeric", { locale: "en-US", outputCalendar: "jalali" })).toEqual(
        latinDigits
      );
      expect(Info.months("long", { locale: "en-US", outputCalendar: "islamicc" })).toEqual(
        Info.months("long", { locale: "en-US", outputCalendar: "islamic-civil" })
      );
      expect(
        Info.months("long", { locale: "en-US", outputCalendar: "ethiopic-amete-alem" })
      ).toEqual(Info.months("long", { locale: "en-US", outputCalendar: "ethioaa" }));

      const probedTags = dtfSpy.mock.calls.map((args) => args[0]);
      expect(probedTags).not.toContain("en-US-u-ca-jalali-nu-latn");
      expect(probedTags).not.toContain("en-US-u-ca-islamicc-nu-latn");
      expect(probedTags).not.toContain("en-US-u-ca-ethiopic-amete-alem-nu-latn");
      expect(probedTags).toContain("en-US-u-ca-islamic-civil-nu-latn");
      expect(probedTags).toContain("en-US-u-ca-ethioaa-nu-latn");
    } finally {
      dtfSpy.mockRestore();
      Settings.resetCaches();
    }

    // Syntactically invalid calendar string preserves upstream RangeError contract
    expect(() => Info.months("long", { locale: "en-US", outputCalendar: "gregorian" })).toThrow(
      RangeError
    );
  });

  test("handles non-string truthy outputCalendar values without TypeError in mapMonths", () => {
    const persianDigits = ["۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹", "۱۰", "۱۱", "۱۲"];
    const latinDigits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];

    expect(Info.months("numeric", { locale: "en-US", outputCalendar: 123 })).toEqual(latinDigits);
    expect(Info.months("numeric", { locale: "fa-IR", outputCalendar: 123 })).toEqual(persianDigits);
    expect(() => Info.months("long", { locale: "en-US", outputCalendar: {} })).toThrow(RangeError);
  });

  test("does not rotate months for implicit non-Gregorian locales (fa-IR, ps-AF) when outputCalendar is null", () => {
    withSavedSettings(() => {
      Settings.defaultOutputCalendar = null;
      const persianDigits = ["۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹", "۱۰", "۱۱", "۱۲"];
      expect(Info.months("numeric", { locale: "fa-IR", outputCalendar: null })).toEqual(
        persianDigits
      );
      expect(Info.monthsFormat("numeric", { locale: "fa-IR", outputCalendar: null })).toEqual(
        persianDigits
      );
      expect(Info.months("numeric", { locale: "ps-AF", outputCalendar: null })).toEqual(
        persianDigits
      );

      const faNullLong = Info.months("long", { locale: "fa-IR", outputCalendar: null });
      expect(faNullLong).toHaveLength(12);
      expect(["فروردین", "ژانویه"]).toContain(faNullLong[0]);
      expect(["اسفند", "دسامبر"]).toContain(faNullLong[11]);

      const psNullLong = Info.months("long", { locale: "ps-AF", outputCalendar: null });
      expect(psNullLong).toHaveLength(12);
      expect(["وری", "جنوري"]).toContain(psNullLong[0]);
      expect(["کب", "دسمبر"]).toContain(psNullLong[11]);
    });
  });

  test("returns ordered, complete, leap-free month lists for all non-Gregorian calendars", () => {
    expect(Info.months("long", { locale: "en-US", outputCalendar: "persian" })).toEqual([
      "Farvardin",
      "Ordibehesht",
      "Khordad",
      "Tir",
      "Mordad",
      "Shahrivar",
      "Mehr",
      "Aban",
      "Azar",
      "Dey",
      "Bahman",
      "Esfand",
    ]);

    expect(Info.months("long", { locale: "en-US", outputCalendar: "indian" })).toEqual([
      "Chaitra",
      "Vaisakha",
      "Jyaistha",
      "Asadha",
      "Sravana",
      "Bhadra",
      "Asvina",
      "Kartika",
      "Agrahayana",
      "Pausa",
      "Magha",
      "Phalguna",
    ]);

    expect(Info.months("long", { locale: "en-US", outputCalendar: "hebrew" })).toEqual([
      "Tishri",
      "Heshvan",
      "Kislev",
      "Tevet",
      "Shevat",
      "Adar",
      "Nisan",
      "Iyar",
      "Sivan",
      "Tamuz",
      "Av",
      "Elul",
    ]);

    const ethiopicExpected = [
      "Meskerem",
      "Tekemt",
      "Hedar",
      "Tahsas",
      "Ter",
      "Yekatit",
      "Megabit",
      "Miazia",
      "Genbot",
      "Sene",
      "Hamle",
      "Nehasse",
      "Pagumen",
    ];
    expect(Info.months("long", { locale: "en-US", outputCalendar: "ethiopic" })).toEqual(
      ethiopicExpected
    );
    expect(Info.months("long", { locale: "en-US", outputCalendar: "ethioaa" })).toEqual(
      ethiopicExpected
    );

    expect(Info.months("long", { locale: "en-US", outputCalendar: "coptic" })).toEqual([
      "Tout",
      "Baba",
      "Hator",
      "Kiahk",
      "Toba",
      "Amshir",
      "Baramhat",
      "Baramouda",
      "Bashans",
      "Paona",
      "Epep",
      "Mesra",
      "Nasie",
    ]);

    const chineseZh = [
      "正月",
      "二月",
      "三月",
      "四月",
      "五月",
      "六月",
      "七月",
      "八月",
      "九月",
      "十月",
      "十一月",
      "腊月",
    ];
    expect(Info.months("long", { locale: "zh-CN", outputCalendar: "chinese" })).toEqual(chineseZh);
    expect(Info.months("long", { locale: "zh-CN", outputCalendar: "dangi" })).toEqual(chineseZh);

    // Case-insensitive calendar names and Settings.resetCaches()
    expect(Info.months("long", { locale: "en-US", outputCalendar: "PERSIAN" })[0]).toBe(
      "Farvardin"
    );
    Settings.resetCaches();
    expect(Info.months("long", { locale: "en-US", outputCalendar: "coptic" })[12]).toBe("Nasie");
  });

  test("returns monotonic numeric months 1..N across every Intl.supportedValuesOf('calendar')", () => {
    const thirteenMonthCalendars = new Set(["coptic", "ethiopic", "ethioaa"]);
    const calendars = Intl.supportedValuesOf("calendar");

    for (const cal of calendars) {
      const expectedLen = thirteenMonthCalendars.has(cal) ? 13 : 12;
      const expectedNums = Array.from({ length: expectedLen }, (_, i) => String(i + 1));

      expect(Info.months("numeric", { locale: "en-US", outputCalendar: cal })).toEqual(
        expectedNums
      );

      const longNames = Info.months("long", { locale: "en-US", outputCalendar: cal });
      const fmtNames = Info.monthsFormat("long", { locale: "en-US", outputCalendar: cal });
      const fmtNumeric = Info.monthsFormat("numeric", { locale: "en-US", outputCalendar: cal });
      expect(longNames).toHaveLength(expectedLen);
      expect(fmtNames).toEqual(longNames);
      expect(fmtNumeric).toHaveLength(expectedLen);
      expect(new Set(longNames).size).toBe(expectedLen);
      expect(new Set(fmtNumeric).size).toBe(expectedLen);
    }
  });
});
