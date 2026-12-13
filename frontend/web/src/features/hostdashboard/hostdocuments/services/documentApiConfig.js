import { requireApiUrl } from "../../services/lambdaApiRequest";

export const getDocumentApiUrl = () =>
  requireApiUrl(process.env.REACT_APP_DOCUMENTS_API_URL, {
    variableName: "REACT_APP_DOCUMENTS_API_URL",
    apiName: "documents",
  });
