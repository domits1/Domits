import { useContext } from "react";
import { LanguageContext } from "../../../../context/LanguageContext";
import { resolveDistributionTexts } from "../utils/distributionTexts";

// The Distribution texts in the language chosen in the navigation (#4312).
export function useDistributionTexts() {
  const { language } = useContext(LanguageContext);
  return resolveDistributionTexts(language);
}
