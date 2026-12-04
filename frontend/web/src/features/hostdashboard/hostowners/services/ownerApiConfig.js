import { requireApiUrl } from "../../services/lambdaApiRequest";

export const getOwnerApiUrl = () =>
  requireApiUrl(process.env.REACT_APP_PROPERTY_OWNERS_API_URL, {
    variableName: "REACT_APP_PROPERTY_OWNERS_API_URL",
    apiName: "property-owners",
  });
