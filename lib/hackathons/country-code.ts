/* Two-letter ISO country codes for the card's location line ("Toronto,
   Ontario, CA"). Catalog cards carry the stored code; admin previews, the
   landing demo and other cards built from a form or payload carry only the
   country's name, so the code is looked up from the name. */

const aliases: Record<string, string> = {
  usa: "US",
  "united states of america": "US",
  us: "US",
  uk: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  korea: "KR",
  "republic of korea": "KR",
  "czech republic": "CZ",
  turkey: "TR",
  "the netherlands": "NL",
  "ivory coast": "CI",
  "cabo verde": "CV",
  "cape verde": "CV",
};

let codesByName: Map<string, string> | null = null;

/* English region names from the runtime's own ICU data, keyed lowercase:
   every A–Z pair the runtime knows a name for. Built once, on first use. */
function nameIndex() {
  if (codesByName) {
    return codesByName;
  }

  codesByName = new Map();
  const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

  for (const first of letters) {
    for (const second of letters) {
      const code = `${first}${second}`;
      const name = names.of(code);

      /* First code wins: ICU also names a few reserved codes, such as UK
         for the United Kingdom, whose ISO code (and the stored one) is GB. */
      if (name && !codesByName.has(name.toLowerCase())) {
        codesByName.set(name.toLowerCase(), code);
      }
    }
  }

  return codesByName;
}

/** The code to show for a card's country: the stored code when there is one,
    else the code looked up from the name, else the name as given. */
export function countryCodeLabel(country: string | null | undefined, countryCode?: string | null) {
  const stored = countryCode?.trim();

  if (stored && /^[a-z]{2}$/i.test(stored)) {
    return stored.toUpperCase();
  }

  const name = country?.trim();

  if (!name) {
    return null;
  }

  const key = name.toLowerCase();
  return aliases[key] ?? nameIndex().get(key) ?? name;
}
