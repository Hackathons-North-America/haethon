import { describe, expect, it } from "vitest";

import { countryCodeLabel } from "@/lib/hackathons/country-code";

describe("countryCodeLabel", () => {
  it("prefers the stored code", () => {
    expect(countryCodeLabel("United States", "us")).toBe("US");
    expect(countryCodeLabel(null, "CA")).toBe("CA");
  });

  it("looks the code up from the country's name when none is stored", () => {
    expect(countryCodeLabel("United States", null)).toBe("US");
    expect(countryCodeLabel("Canada")).toBe("CA");
    expect(countryCodeLabel("United Kingdom")).toBe("GB");
    expect(countryCodeLabel("South Korea")).toBe("KR");
    expect(countryCodeLabel("Czechia")).toBe("CZ");
    expect(countryCodeLabel(" usa ")).toBe("US");
  });

  it("keeps a name it can't match, and has nothing for no country", () => {
    expect(countryCodeLabel("Atlantis")).toBe("Atlantis");
    expect(countryCodeLabel(null)).toBeNull();
    expect(countryCodeLabel("  ")).toBeNull();
  });
});
