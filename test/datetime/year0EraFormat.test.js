/* global test expect describe */

import { DateTime } from "../../src/luxon";

describe("Year 0000 (1 BC) era formatting in English fast-path", () => {
  test("formats year 0 as BC / Before Christ / B in en-US matching Intl and other locales", () => {
    const dt0 = DateTime.utc(0, 6, 15, { locale: "en-US" });
    expect(dt0.toFormat("G")).toBe("BC");
    expect(dt0.toFormat("GG")).toBe("Before Christ");
    expect(dt0.toFormat("GGGGG")).toBe("B");
    expect(dt0.toLocaleString({ year: "numeric", era: "short" })).toBe("1 BC");

    // Adjacent years preserve expected BC/AD boundary
    const dtNeg1 = DateTime.utc(-1, 6, 15, { locale: "en-US" });
    expect(dtNeg1.toFormat("G")).toBe("BC");
    expect(dtNeg1.toFormat("GG")).toBe("Before Christ");

    const dt1 = DateTime.utc(1, 6, 15, { locale: "en-US" });
    expect(dt1.toFormat("G")).toBe("AD");
    expect(dt1.toFormat("GG")).toBe("Anno Domini");
    expect(dt1.toFormat("GGGGG")).toBe("A");
  });
});
