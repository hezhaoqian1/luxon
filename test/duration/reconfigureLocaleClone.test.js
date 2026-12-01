/* global test expect describe */

import { Duration } from "../../src/luxon";

describe("Duration#reconfigure avoids double-cloning Locale", () => {
  test("reconfigure({ conversionAccuracy }) does not promote implicit BCP-47 numberingSystem into a sticky override", () => {
    const ar = Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "ar-EG-u-ca-islamic" });
    const arLongterm = ar.reconfigure({ conversionAccuracy: "longterm" });
    const en = arLongterm.reconfigure({ locale: "en-US" });
    const directEn = ar.reconfigure({ locale: "en-US" });

    expect(en.locale).toBe("en-US");
    expect(en.numberingSystem).toBeNull();
    expect(en.toHuman()).toBe("5 hours, 30 minutes");
    expect(en.toFormat("hh:mm")).toBe("05:30");
    expect(en.equals(directEn)).toBe(true);

    const h23 = Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "en-US-u-hc-h23" });
    const arFromH23 = h23.reconfigure({ conversionAccuracy: "longterm" }).reconfigure({
      locale: "ar-EG",
    });
    expect(arFromH23.numberingSystem).toBeNull();
    expect(arFromH23.toHuman()).toBe(
      Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "ar-EG" }).toHuman()
    );
  });

  test("reconfigure({ matrix }) and reconfigure({}) preserve implicit numberingSystem semantics", () => {
    const customMatrix = {
      days: { hours: 8, minutes: 480, seconds: 28800, milliseconds: 28800000 },
      hours: { minutes: 60, seconds: 3600, milliseconds: 3600000 },
      minutes: { seconds: 60, milliseconds: 60000 },
      seconds: { milliseconds: 1000 },
    };
    const fa = Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "fa-IR-u-ca-persian" });

    const viaMatrix = fa.reconfigure({ matrix: customMatrix }).reconfigure({ locale: "en-US" });
    expect(viaMatrix.numberingSystem).toBeNull();
    expect(viaMatrix.toHuman()).toBe("5 hours, 30 minutes");
    expect(viaMatrix.as("days")).toBe(5.5 / 8);

    const viaEmpty = fa.reconfigure({}).reconfigure({ locale: "en-US" });
    expect(viaEmpty.numberingSystem).toBeNull();
    expect(viaEmpty.toHuman()).toBe("5 hours, 30 minutes");
  });

  test("chaining reconfigure({ locale }) through a BCP-47 locale does not leak its default digits to subsequent locales", () => {
    const start = Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "fr-FR" });
    const viaPersian = start
      .reconfigure({ locale: "fa-IR-u-ca-persian" })
      .reconfigure({ locale: "en-US" });

    expect(viaPersian.locale).toBe("en-US");
    expect(viaPersian.numberingSystem).toBeNull();
    expect(viaPersian.toHuman()).toBe("5 hours, 30 minutes");
    expect(viaPersian.toFormat("hh:mm")).toBe("05:30");

    const viaH23 = start.reconfigure({ locale: "en-US-u-hc-h23" }).reconfigure({ locale: "ar-EG" });
    expect(viaH23.numberingSystem).toBeNull();
    expect(viaH23.toHuman()).toBe(
      Duration.fromObject({ hours: 5, minutes: 30 }, { locale: "ar-EG" }).toHuman()
    );
  });

  test("explicit numberingSystem and -u-nu- tags remain preserved or overridden as expected", () => {
    const explicit = Duration.fromObject(
      { hours: 5, minutes: 30 },
      { locale: "fr-FR", numberingSystem: "arab" }
    );
    const plainSwitch = explicit
      .reconfigure({ conversionAccuracy: "longterm" })
      .reconfigure({ locale: "en-US" });
    expect(plainSwitch.numberingSystem).toBe("arab");
    expect(plainSwitch.toFormat("hh:mm")).toBe("٠٥:٣٠");

    const nuOverride = explicit.reconfigure({ locale: "en-US-u-nu-latn" });
    expect(nuOverride.numberingSystem).toBe("latn");
    expect(nuOverride.toFormat("hh:mm")).toBe("05:30");
    expect(nuOverride.loc.explicitOutputCalendar).toBe(false);
  });

  test("reconfigure({ conversionAccuracy }) on default-locale Duration does not fabricate specifiedLocale", () => {
    const d = Duration.fromObject({ hours: 5 });
    const d2 = d.reconfigure({ conversionAccuracy: "longterm" });
    expect(d2.loc.specifiedLocale).toBe(d.loc.specifiedLocale);
    expect(d2.loc).toBe(d.loc);
  });
});
