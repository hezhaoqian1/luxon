/* global test expect describe */

import { IANAZone } from "../../src/luxon";

describe("IANAZone#offsetName and IANAZone#formatOffset safety for invalid zones and omitted opts", () => {
  const ts = Date.UTC(2024, 5, 15, 12, 0, 0);

  test("invalid IANAZone returns null from offsetName and empty string from formatOffset", () => {
    const bad = IANAZone.create("Fantasia/Castle");
    expect(bad.isValid).toBe(false);
    expect(bad.offsetName(ts, { format: "short", locale: "en-US" })).toBeNull();
    expect(bad.offsetName(ts)).toBeNull();
    expect(bad.formatOffset(ts, "short")).toBe("");
    expect(bad.formatOffset(ts, "narrow")).toBe("");
    expect(bad.formatOffset(ts, "techie")).toBe("");

    // Upstream singleton caching for invalid names remains intact
    expect(IANAZone.create("blorp")).toBe(IANAZone.create("blorp"));
  });

  test("valid IANAZone#offsetName accepts omitted options object without throwing TypeError", () => {
    const ny = IANAZone.create("America/New_York");
    expect(() => ny.offsetName(ts)).not.toThrow();
    expect(ny.offsetName(ts, { format: "short", locale: "en-US" })).toBe("EDT");
  });
});
