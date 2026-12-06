/* global test expect describe */

import { DateTime, Duration, Interval, Settings } from "../../src/luxon";
import Locale from "../../src/impl/locale";

function withSettings(overrides, fn) {
  const saved = {
    defaultNumberingSystem: Settings.defaultNumberingSystem,
    defaultOutputCalendar: Settings.defaultOutputCalendar,
    throwOnInvalid: Settings.throwOnInvalid,
  };
  try {
    if ("defaultNumberingSystem" in overrides) {
      Settings.defaultNumberingSystem = overrides.defaultNumberingSystem;
    }
    if ("defaultOutputCalendar" in overrides) {
      Settings.defaultOutputCalendar = overrides.defaultOutputCalendar;
    }
    if ("throwOnInvalid" in overrides) {
      Settings.throwOnInvalid = overrides.throwOnInvalid;
    }
    fn();
  } finally {
    Settings.defaultNumberingSystem = saved.defaultNumberingSystem;
    Settings.defaultOutputCalendar = saved.defaultOutputCalendar;
    Settings.throwOnInvalid = saved.throwOnInvalid;
  }
}

describe("Locale#equals compares explicitNumberingSystem and explicitOutputCalendar", () => {
  test("distinguishes th-TH-u-nu-latn implicit buddhist calendar from explicit outputCalendar", () => {
    const implicit = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    const explicit = DateTime.utc(2024, 5, 15, {
      locale: "th-TH-u-nu-latn",
      outputCalendar: "buddhist",
    });

    expect(implicit.locale).toBe(explicit.locale);
    expect(implicit.numberingSystem).toBe("latn");
    expect(explicit.numberingSystem).toBe("latn");
    expect(implicit.outputCalendar).toBe("buddhist");
    expect(explicit.outputCalendar).toBe("buddhist");
    expect(implicit.loc.explicitOutputCalendar).toBe(false);
    expect(explicit.loc.explicitOutputCalendar).toBe(true);

    // Formatting differs by 543 years (Gregorian 2024 vs Buddhist 2567)
    expect(implicit.toFormat("yyyy-MMMM-dd")).toBe("2024-พฤษภาคม-15");
    expect(explicit.toFormat("yyyy-MMMM-dd")).toBe("2567-พฤษภาคม-15");

    expect(implicit.equals(explicit)).toBe(false);
    expect(explicit.equals(implicit)).toBe(false);
    expect(implicit.loc.equals(explicit.loc)).toBe(false);
    expect(explicit.loc.equals(implicit.loc)).toBe(false);
  });

  test("distinguishes fa-IR-u-nu-arab implicit persian calendar from reconfigure({ outputCalendar })", () => {
    const implicit = DateTime.utc(2024, 1, 15, { locale: "fa-IR-u-nu-arab" });
    const explicit = implicit.reconfigure({ outputCalendar: "persian" });

    expect(implicit.outputCalendar).toBe("persian");
    expect(explicit.outputCalendar).toBe("persian");
    expect(implicit.loc.explicitOutputCalendar).toBe(false);
    expect(explicit.loc.explicitOutputCalendar).toBe(true);

    expect(implicit.monthLong).toBe("ژانویه");
    expect(explicit.monthLong).toBe("دی");
    expect(implicit.toFormat("yyyy-MMMM-dd")).not.toBe(explicit.toFormat("yyyy-MMMM-dd"));

    expect(implicit.equals(explicit)).toBe(false);
    expect(explicit.equals(implicit)).toBe(false);
  });

  test("distinguishes ar-EG-u-ca-gregory implicit arab numberingSystem from reconfigure({ numberingSystem })", () => {
    const implicit = DateTime.utc(2024, 5, 15, { locale: "ar-EG-u-ca-gregory" });
    const explicit = implicit.reconfigure({ numberingSystem: "arab" });

    expect(implicit.numberingSystem).toBe("arab");
    expect(explicit.numberingSystem).toBe("arab");
    expect(implicit.loc.explicitNumberingSystem).toBe(false);
    expect(explicit.loc.explicitNumberingSystem).toBe(true);

    expect(implicit.setLocale("en-US").toFormat("yyyy")).toBe("2024");
    expect(explicit.setLocale("en-US").toFormat("yyyy")).toBe("٢٠٢٤");

    expect(implicit.equals(explicit)).toBe(false);
    expect(explicit.equals(implicit)).toBe(false);
  });

  test("distinguishes all four explicit flag combinations on en-US-u-hc-h23", () => {
    const neither = DateTime.utc(2024, 5, 15, { locale: "en-US-u-hc-h23" });
    const nsOnly = neither.reconfigure({ numberingSystem: "latn" });
    const calOnly = neither.reconfigure({ outputCalendar: "gregory" });
    const both = neither.reconfigure({ numberingSystem: "latn", outputCalendar: "gregory" });

    expect(neither.setLocale("ar-EG").toFormat("yyyy")).toBe("٢٠٢٤");
    expect(nsOnly.setLocale("ar-EG").toFormat("yyyy")).toBe("2024");
    expect(neither.reconfigure({ locale: "th-TH" }).outputCalendar).toBeNull();
    expect(calOnly.reconfigure({ locale: "th-TH" }).outputCalendar).toBe("gregory");

    const variants = [neither, nsOnly, calOnly, both];
    for (let i = 0; i < variants.length; i++) {
      for (let j = 0; j < variants.length; j++) {
        expect(variants[i].equals(variants[j])).toBe(i === j);
      }
    }
  });

  test("propagates to Interval#equals and Duration#equals, and invalid instances return false regardless of throwOnInvalid", () => {
    const sImp = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    const eImp = DateTime.utc(2024, 5, 16, { locale: "th-TH-u-nu-latn" });
    const sExp = sImp.reconfigure({ outputCalendar: "buddhist" });
    const eExp = eImp.reconfigure({ outputCalendar: "buddhist" });

    const ivImp = Interval.fromDateTimes(sImp, eImp);
    const ivImpCopy = Interval.fromDateTimes(
      DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" }),
      DateTime.utc(2024, 5, 16, { locale: "th-TH-u-nu-latn" })
    );
    const ivExp = Interval.fromDateTimes(sExp, eExp);
    const ivMixedStart = Interval.fromDateTimes(sExp, eImp);
    const ivMixedEnd = Interval.fromDateTimes(sImp, eExp);

    expect(ivImp.equals(ivImpCopy)).toBe(true);
    expect(ivImp.equals(ivExp)).toBe(false);
    expect(ivExp.equals(ivImp)).toBe(false);
    expect(ivImp.equals(ivMixedStart)).toBe(false);
    expect(ivImp.equals(ivMixedEnd)).toBe(false);

    const durImpNs = Duration.fromObject(
      { hours: 2, minutes: 30 },
      { locale: "ar-EG-u-ca-gregory" }
    );
    const durExpNs = durImpNs.reconfigure({ numberingSystem: "arab" });
    expect(durImpNs.reconfigure({ locale: "en-US" }).toFormat("hh:mm")).toBe("02:30");
    expect(durExpNs.reconfigure({ locale: "en-US" }).toFormat("hh:mm")).toBe("٠٢:٣٠");
    expect(durImpNs.equals(durExpNs)).toBe(false);
    expect(durExpNs.equals(durImpNs)).toBe(false);

    const durImpCal = Duration.fromObject({ days: 3 }, { locale: "th-TH-u-nu-latn" });
    const durExpCal = Duration.fromObject(
      { days: 3 },
      { locale: "th-TH-u-nu-latn", outputCalendar: "buddhist" }
    );
    expect(durImpCal.loc.outputCalendar).toBe("buddhist");
    expect(durExpCal.loc.outputCalendar).toBe("buddhist");
    expect(durImpCal.loc.explicitOutputCalendar).toBe(false);
    expect(durExpCal.loc.explicitOutputCalendar).toBe(true);
    expect(durImpCal.equals(durExpCal)).toBe(false);
    expect(durExpCal.equals(durImpCal)).toBe(false);

    const invalidDt = DateTime.invalid("test");
    const invalidIv = Interval.invalid("test");
    const invalidDur = Duration.invalid("test");

    for (const throwOnInvalid of [false, true]) {
      withSettings({ throwOnInvalid }, () => {
        expect(sImp.equals(invalidDt)).toBe(false);
        expect(invalidDt.equals(sImp)).toBe(false);
        expect(invalidDt.equals(invalidDt)).toBe(false);

        expect(ivImp.equals(invalidIv)).toBe(false);
        expect(invalidIv.equals(ivImp)).toBe(false);
        expect(invalidIv.equals(invalidIv)).toBe(false);

        expect(durImpNs.equals(invalidDur)).toBe(false);
        expect(invalidDur.equals(durImpNs)).toBe(false);
        expect(invalidDur.equals(invalidDur)).toBe(false);
      });
    }
  });

  test("preserves equivalence relation and positive equality across opts, BCP-47 tags, Settings defaults, and direct Locale construction", () => {
    // Both implicit: reflexive, symmetric, transitive
    const impA = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    const impB = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    const impC = impA.reconfigure({});
    expect(impA.equals(impA)).toBe(true);
    expect(impA.equals(impB)).toBe(true);
    expect(impB.equals(impA)).toBe(true);
    expect(impB.equals(impC)).toBe(true);
    expect(impA.equals(impC)).toBe(true);

    // Both explicit via opts vs reconfigure vs Settings.defaultOutputCalendar
    const expOpt = DateTime.utc(2024, 5, 15, {
      locale: "th-TH-u-nu-latn",
      outputCalendar: "buddhist",
    });
    const expReconf = impA.reconfigure({ outputCalendar: "buddhist" });
    let expSetting;
    withSettings({ defaultOutputCalendar: "buddhist" }, () => {
      expSetting = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-nu-latn" });
    });
    expect(expOpt.equals(expOpt)).toBe(true);
    expect(expOpt.equals(expReconf)).toBe(true);
    expect(expReconf.equals(expOpt)).toBe(true);
    expect(expReconf.equals(expSetting)).toBe(true);
    expect(expOpt.equals(expSetting)).toBe(true);
    expect(expSetting.equals(expOpt)).toBe(true);
    expect(expSetting.equals(impA)).toBe(false);

    // Both explicit via opts vs Settings.defaultNumberingSystem
    const arImp = DateTime.utc(2024, 5, 15, { locale: "ar-EG-u-ca-gregory" });
    const arExpOpt = DateTime.utc(2024, 5, 15, {
      locale: "ar-EG-u-ca-gregory",
      numberingSystem: "arab",
    });
    let arExpSetting;
    withSettings({ defaultNumberingSystem: "arab" }, () => {
      arExpSetting = DateTime.utc(2024, 5, 15, { locale: "ar-EG-u-ca-gregory" });
    });
    expect(arExpOpt.equals(arExpSetting)).toBe(true);
    expect(arExpSetting.equals(arExpOpt)).toBe(true);
    expect(arExpSetting.equals(arImp)).toBe(false);

    // Both explicit via BCP-47 -u-ca-/-u-nu- tag vs explicit opts on the same locale string
    const tagBoth = DateTime.utc(2024, 5, 15, { locale: "th-TH-u-ca-buddhist-nu-latn" });
    const tagAndOpts = DateTime.utc(2024, 5, 15, {
      locale: "th-TH-u-ca-buddhist-nu-latn",
      outputCalendar: "buddhist",
      numberingSystem: "latn",
    });
    expect(tagBoth.equals(tagAndOpts)).toBe(true);
    expect(tagAndOpts.equals(tagBoth)).toBe(true);

    // Direct Locale construction with omitted or non-boolean 6th/7th arguments
    const locDirectOmitted = new Locale("th-TH-u-nu-latn", null, null, null, "th-TH-u-nu-latn");
    const locCreated = Locale.create("th-TH-u-nu-latn");
    expect(locDirectOmitted.equals(locCreated)).toBe(true);
    expect(locCreated.equals(locDirectOmitted)).toBe(true);

    const locBool = new Locale("en-US", "arab", "gregory", null, "en-US", true, false);
    const locNonBool = new Locale("en-US", "arab", "gregory", null, "en-US", 1, 0);
    expect(locBool.equals(locNonBool)).toBe(true);
    expect(locNonBool.equals(locBool)).toBe(true);
    expect(
      locBool.equals(new Locale("en-US", "arab", "gregory", null, "en-US", false, false))
    ).toBe(false);
  });
});
