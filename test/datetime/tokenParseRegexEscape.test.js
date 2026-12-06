/* global test expect describe */

import { DateTime, Info } from "../../src/luxon";

describe("DateTime.fromFormat() escapes regex metacharacters in locale lists", () => {
  test("parses yav short eras containing '+' without throwing SyntaxError", () => {
    const eras = Info.eras("short", { locale: "yav" });
    expect(eras).toHaveLength(2);
    expect(eras[1]).toContain("+");

    const adFormatted = DateTime.utc(2024, 6, 15).setLocale("yav").toFormat("yyyy G");
    expect(adFormatted).toBe(`2024 ${eras[1]}`);

    const ad = DateTime.fromFormat(adFormatted, "yyyy G", { locale: "yav", zone: "utc" });
    expect(ad.isValid).toBe(true);
    expect(ad.year).toBe(2024);

    const adNoDots = DateTime.fromFormat(`2024 ${eras[1].replace(/\./g, "")}`, "yyyy G", {
      locale: "yav",
      zone: "utc",
    });
    expect(adNoDots.isValid).toBe(true);
    expect(adNoDots.year).toBe(2024);

    const bc = DateTime.fromFormat(`0044 ${eras[0]}`, "yyyy G", { locale: "yav", zone: "utc" });
    expect(bc.isValid).toBe(true);
    expect(bc.year).toBe(-44);

    const bcNoDots = DateTime.fromFormat(`0044 ${eras[0].replace(/\./g, "")}`, "yyyy G", {
      locale: "yav",
      zone: "utc",
    });
    expect(bcNoDots.isValid).toBe(true);
    expect(bcNoDots.year).toBe(-44);

    const parser = DateTime.buildFormatParser("yyyy G", { locale: "yav" });
    const viaParser = DateTime.fromFormatParser(adFormatted, parser, {
      locale: "yav",
      zone: "utc",
    });
    expect(viaParser.isValid).toBe(true);
    expect(viaParser.year).toBe(2024);

    // Literal '+' must be required rather than acting as a quantifier
    const missingPlus = DateTime.fromFormat(`2024 ${eras[1].replace(/\+/g, "")}`, "yyyy G", {
      locale: "yav",
      zone: "utc",
    });
    expect(missingPlus.isValid).toBe(false);
  });

  test("parses tzm long eras containing parentheses without shifting capture groups", () => {
    const eras = Info.eras("long", { locale: "tzm" });
    expect(eras).toHaveLength(2);
    expect(eras[1]).toMatch(/\(.*\)/);

    const adFormatted = DateTime.utc(2024, 6, 15).setLocale("tzm").toFormat("yyyy GG");
    expect(adFormatted).toBe(`2024 ${eras[1]}`);

    const adOnly = DateTime.fromFormat(adFormatted, "yyyy GG", { locale: "tzm", zone: "utc" });
    expect(adOnly.isValid).toBe(true);
    expect(adOnly.year).toBe(2024);

    // Trailing day token proves parentheses inside the era did not create an extra capture group
    const adWithDay = DateTime.fromFormat(`2024 ${eras[1]} 15`, "yyyy GG dd", {
      locale: "tzm",
      zone: "utc",
    });
    expect(adWithDay.isValid).toBe(true);
    expect(adWithDay.year).toBe(2024);
    expect(adWithDay.day).toBe(15);

    const bcWithDay = DateTime.fromFormat(`0044 ${eras[0]} 15`, "yyyy GG dd", {
      locale: "tzm",
      zone: "utc",
    });
    expect(bcWithDay.isValid).toBe(true);
    expect(bcWithDay.year).toBe(-44);
    expect(bcWithDay.day).toBe(15);

    const explained = DateTime.fromFormatExplain(`2024 ${eras[1]} 15`, "yyyy GG dd", {
      locale: "tzm",
    });
    expect(explained.matches).toEqual({ y: 2024, G: 1, d: 15 });
    expect(explained.rawMatches).toHaveLength(explained.tokens.length + 1);

    // Unparenthesized input must not match literal parentheses in the era label
    const missingParens = DateTime.fromFormat(`2024 ${eras[1].replace(/[()]/g, "")}`, "yyyy GG", {
      locale: "tzm",
      zone: "utc",
    });
    expect(missingParens.isValid).toBe(false);
  });

  test("preserves optional dots, Unicode whitespace, and Turkic case folding", () => {
    const frWithDots = DateTime.fromFormat("0044 av. J.-C.", "yyyy G", {
      locale: "fr",
      zone: "utc",
    });
    const frWithoutDots = DateTime.fromFormat("0044 av J-C", "yyyy G", {
      locale: "fr",
      zone: "utc",
    });
    const frUnicodeSpace = DateTime.fromFormat("0044 av.\u00A0J.-C.", "yyyy G", {
      locale: "fr",
      zone: "utc",
    });
    expect(frWithDots.year).toBe(-44);
    expect(frWithoutDots.year).toBe(-44);
    expect(frUnicodeSpace.year).toBe(-44);

    const tzmAd = Info.eras("long", { locale: "tzm" })[1];
    const tzmUnicodeSpace = DateTime.fromFormat(
      `2024 ${tzmAd.replace(/ /g, "\u202F")} 15`,
      "yyyy GG dd",
      { locale: "tzm", zone: "utc" }
    );
    expect(tzmUnicodeSpace.isValid).toBe(true);
    expect(tzmUnicodeSpace.year).toBe(2024);
    expect(tzmUnicodeSpace.day).toBe(15);

    const trMonth = DateTime.fromFormat("15 NİSAN 2024", "dd MMMM yyyy", {
      locale: "tr-TR",
      zone: "utc",
    });
    expect(trMonth.isValid).toBe(true);
    expect(trMonth.toISODate()).toBe("2024-04-15");

    const trEra = DateTime.fromFormat("0044 MİLATTAN ÖNCE", "yyyy GG", {
      locale: "tr-TR",
      zone: "utc",
    });
    expect(trEra.isValid).toBe(true);
    expect(trEra.year).toBe(-44);

    const azMonth = DateTime.fromFormat("15 İYUN 2024", "dd MMMM yyyy", {
      locale: "az-AZ",
      zone: "utc",
    });
    expect(azMonth.isValid).toBe(true);
    expect(azMonth.toISODate()).toBe("2024-06-15");
  });
});
