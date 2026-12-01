/* global test expect describe */
import { Duration } from "../../src/luxon";

describe("Duration#toFormat({ signMode: 'all' }) zero-valued units", () => {
  test("emits minus signs on zero-valued units of negative durations", () => {
    expect(Duration.fromObject({ seconds: -30 }).toFormat("hh:mm:ss", { signMode: "all" })).toBe(
      "-00:-00:-30"
    );
    expect(
      Duration.fromObject({ hours: -1, minutes: 0, seconds: -30 }).toFormat("hh:mm:ss", {
        signMode: "all",
      })
    ).toBe("-01:-00:-30");
    expect(
      Duration.fromObject({ hours: -2, minutes: 0, seconds: 0 }).toFormat("hh:mm:ss", {
        signMode: "all",
      })
    ).toBe("-02:-00:-00");
    expect(
      Duration.fromObject({ milliseconds: -5 }).toFormat("d:hh:mm:ss.SSS", { signMode: "all" })
    ).toBe("-0:-00:-00:-00.-005");
    expect(
      Duration.fromObject({ hours: -1, minutes: 30 }).toFormat("hh:mm", { signMode: "all" })
    ).toBe("-00:-30");
    expect(Duration.fromObject({ seconds: -59.6 }).toFormat("mm:ss", { signMode: "all" })).toBe(
      "-01:-00"
    );
    expect(
      Duration.fromObject({ seconds: -3599.6 }).toFormat("hh:mm:ss", { signMode: "all" })
    ).toBe("-01:-00:-00");
    expect(
      Duration.fromObject({ milliseconds: -59999.1 }).toFormat("mm:ss.SSS", { signMode: "all" })
    ).toBe("-01:-00.-000");
    expect(
      Duration.fromObject({ seconds: -59.9999 }).toFormat("mm:ss", {
        signMode: "all",
        floor: false,
      })
    ).toBe("-01:-00");
  });

  test("handles reversed tokens, literals, floor: false, and non-Latin locales on negative durations", () => {
    expect(Duration.fromObject({ seconds: -30 }).toFormat("ss:mm:hh", { signMode: "all" })).toBe(
      "-30:-00:-00"
    );
    expect(
      Duration.fromObject({ seconds: -30 }).toFormat("'h='hh 's='ss", { signMode: "all" })
    ).toBe("h=-00 s=-30");
    expect(
      Duration.fromObject({ seconds: -30.5 }).toFormat("hh:mm:ss", {
        signMode: "all",
        floor: false,
      })
    ).toBe("-00:-00:-30.5");
    expect(
      Duration.fromObject({ seconds: -0.0001 }).toFormat("hh:mm:ss", {
        signMode: "all",
        floor: false,
      })
    ).toBe("-00:-00:-00");
    expect(
      Duration.fromObject({ seconds: -30 }, { locale: "bn" }).toFormat("hh:mm:ss", {
        signMode: "all",
      })
    ).toBe("-০০:-০০:-৩০");
  });

  test("keeps plus signs on zero durations and positive durations with zero units", () => {
    expect(Duration.fromMillis(0).toFormat("hh:mm:ss", { signMode: "all" })).toBe("+00:+00:+00");
    expect(
      Duration.fromObject({ hours: -1, minutes: 60 }).toFormat("hh:mm:ss", { signMode: "all" })
    ).toBe("+00:+00:+00");
    expect(Duration.fromObject({ seconds: 30 }).toFormat("hh:mm:ss", { signMode: "all" })).toBe(
      "+00:+00:+30"
    );
    expect(
      Duration.fromObject({ hours: 1, minutes: 0, seconds: 30 }).toFormat("hh:mm:ss", {
        signMode: "all",
      })
    ).toBe("+01:+00:+30");
  });

  test("does not alter default signMode or signMode: 'negativeLargestOnly'", () => {
    expect(Duration.fromObject({ seconds: -30 }).toFormat("hh:mm:ss")).toBe("00:00:-30");
    expect(Duration.fromObject({ hours: -1, minutes: 0, seconds: -30 }).toFormat("hh:mm:ss")).toBe(
      "-01:00:-30"
    );
    expect(
      Duration.fromObject({ seconds: -30 }).toFormat("hh:mm:ss", {
        signMode: "negativeLargestOnly",
      })
    ).toBe("-00:00:30");
  });
});
