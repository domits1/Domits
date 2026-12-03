import countryList from "react-select-country-list";

const countries = countryList();
const countryCodesByLabel = new Map(
  countries.getLabels().map((label) => [label.toLowerCase(), countries.getValue(label)])
);

export const toCountryCode = (country) => {
  if (typeof country !== "string" || !country.trim()) return null;

  const value = country.trim();
  if (/^[a-z]{2}$/i.test(value)) {
    const countryCode = value.toUpperCase();
    return countries.getLabel(countryCode) ? countryCode : null;
  }

  return countryCodesByLabel.get(value.toLowerCase()) ?? null;
};
