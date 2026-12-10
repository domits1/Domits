import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import PulseBarsLoader from "../../../../components/loaders/PulseBarsLoader";
import { LanguageContext } from "../../../../context/LanguageContext";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { listOwners } from "../../hostowners/services/ownerService";
import { canRetryLoad, loadErrorText } from "../../hostowners/utils/ownerText";
import { utcDateFormatter } from "../../hostowners/components/SetSharesModal";
import { listDocuments } from "../services/documentService";
import DocumentCard from "../components/DocumentCard";
import DocumentFilters, { DOCUMENT_TAB_PANEL_ID, documentTabId } from "../components/DocumentFilters";
import { resolveDocumentContent } from "../utils/documentContent";
import { buildNameLookups, countDocumentsByTab, filterDocuments } from "../utils/documentFilters";
import { ALL_DOCUMENTS_TAB } from "../utils/documentConstants";
import "../styles/HostDocuments.scss";

const TITLE_ID = "host-documents-title";

const INITIAL_FILTERS = Object.freeze({
  search: "",
  category: "",
  ownerId: "",
  propertyId: "",
  tab: ALL_DOCUMENTS_TAB,
});

const settledList = (result) => (result.status === "fulfilled" && Array.isArray(result.value) ? result.value : null);

const HostDocuments = () => {
  const { language } = useContext(LanguageContext);
  const { activeLanguage, t } = resolveDocumentContent(language);

  const [loadState, setLoadState] = useState({ status: "loading" });
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const formatDate = useMemo(() => utcDateFormatter(activeLanguage), [activeLanguage]);

  const loadDocuments = useCallback(async () => {
    setLoadState({ status: "loading" });
    const [documentsResult, ownersResult, propertiesResult] = await Promise.allSettled([
      listDocuments(),
      listOwners(),
      fetchHostPropertySelectOptions(),
    ]);
    if (documentsResult.status === "rejected") {
      setLoadState({ status: "error", error: documentsResult.reason });
      return;
    }
    const owners = settledList(ownersResult);
    const propertyOptions = settledList(propertiesResult);
    setLoadState({
      status: "ready",
      documents: documentsResult.value,
      owners: owners ?? [],
      propertyOptions: propertyOptions ?? [],
      hasMissingNames: owners === null || propertyOptions === null,
    });
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const lookups = useMemo(
    () =>
      loadState.status === "ready"
        ? buildNameLookups({ owners: loadState.owners, propertyOptions: loadState.propertyOptions })
        : buildNameLookups(),
    [loadState]
  );

  const changeFilter = useCallback((field, value) => setFilters((previous) => ({ ...previous, [field]: value })), []);
  const clearFilters = useCallback(() => setFilters(INITIAL_FILTERS), []);

  const renderDocuments = (documents) => {
    const now = Date.now();
    const visibleDocuments = filterDocuments(documents, filters, lookups, now);

    return (
      <>
        <DocumentFilters
          filters={filters}
          counts={countDocumentsByTab(documents, filters, lookups, now)}
          owners={loadState.owners}
          propertyOptions={loadState.propertyOptions}
          t={t}
          onChange={changeFilter}
        />
        <div id={DOCUMENT_TAB_PANEL_ID} role="tabpanel" aria-labelledby={documentTabId(filters.tab)}>
          {visibleDocuments.length === 0 ? (
            <div className="host-documents-message">
              <p>{t.noResults}</p>
              <button type="button" className="host-documents-button" onClick={clearFilters}>
                {t.clearFilters}
              </button>
            </div>
          ) : (
            <ul className="host-documents-grid" aria-labelledby={TITLE_ID}>
              {visibleDocuments.map((document) => (
                <li key={document.id}>
                  <DocumentCard document={document} lookups={lookups} t={t} formatDate={formatDate} now={now} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  };

  const renderContent = () => {
    if (loadState.status === "loading") {
      return <PulseBarsLoader message={t.loading} />;
    }

    if (loadState.status === "error") {
      return (
        <div className="host-documents-message" role="alert">
          <p>{loadErrorText(loadState.error, t)}</p>
          {canRetryLoad(loadState.error) ? (
            <button type="button" className="host-documents-button" onClick={loadDocuments}>
              {t.retry}
            </button>
          ) : null}
        </div>
      );
    }

    return (
      <>
        {loadState.hasMissingNames ? (
          <p className="host-documents-warning" role="status">
            {t.lookupWarning}
          </p>
        ) : null}
        {loadState.documents.length === 0 ? (
          <div className="host-documents-message">
            <p>{t.empty}</p>
          </div>
        ) : (
          renderDocuments(loadState.documents)
        )}
      </>
    );
  };

  return (
    <div className="page-body host-documents">
      <h2 id={TITLE_ID} className="host-documents-title">
        {t.title}
      </h2>
      {renderContent()}
    </div>
  );
};

export default HostDocuments;
