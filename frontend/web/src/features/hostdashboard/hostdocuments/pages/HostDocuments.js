import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import PulseBarsLoader from "../../../../components/loaders/PulseBarsLoader";
import { LanguageContext } from "../../../../context/LanguageContext";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { listOwners } from "../../hostowners/services/ownerService";
import { accessErrorText, canRetryLoad, loadErrorText } from "../../hostowners/utils/ownerText";
import { utcDateFormatter } from "../../hostowners/components/SetSharesModal";
import { listDocuments } from "../services/documentService";
import DocumentCard from "../components/DocumentCard";
import DocumentUploadModal from "../components/DocumentUploadModal";
import DocumentFilters, { DOCUMENT_TAB_PANEL_ID, documentTabId } from "../components/DocumentFilters";
import { resolveDocumentContent } from "../utils/documentContent";
import { buildNameLookups, countDocumentsByTab, filterDocuments } from "../utils/documentFilters";
import { reloadFailureText } from "../utils/documentUploadText";
import { ALL_DOCUMENTS_TAB, DOCUMENT_VIEWS } from "../utils/documentConstants";
import "../styles/HostDocuments.scss";

const TITLE_ID = "host-documents-title";

const INITIAL_FILTERS = Object.freeze({
  search: "",
  category: "",
  ownerId: "",
  propertyId: "",
  tab: ALL_DOCUMENTS_TAB,
});

const listDocumentsOf = (view) =>
  view === DOCUMENT_VIEWS.ARCHIVED ? listDocuments({ archived: true }) : listDocuments();

const settledList = (result) => (result.status === "fulfilled" && Array.isArray(result.value) ? result.value : null);

const HostDocuments = () => {
  const { language } = useContext(LanguageContext);
  const { activeLanguage, t } = resolveDocumentContent(language);

  const [loadState, setLoadState] = useState({ status: "loading" });
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [reloadFailure, setReloadFailure] = useState(null);
  const [view, setView] = useState(DOCUMENT_VIEWS.ACTIVE);
  const [announcement, setAnnouncement] = useState(null);
  const reloadRequestRef = useRef(0);
  const pendingReadRef = useRef(null);
  const uploadButtonRef = useRef(null);
  const headingRef = useRef(null);
  const loadStateRef = useRef(loadState);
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
      listView: DOCUMENT_VIEWS.ACTIVE,
      listError: null,
      owners: owners ?? [],
      propertyOptions: propertyOptions ?? [],
      hasMissingNames: owners === null || propertyOptions === null,
    });
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    loadStateRef.current = loadState;
  }, [loadState]);

  const updateReadyState = useCallback(
    (changes) => setLoadState((previous) => (previous.status === "ready" ? { ...previous, ...changes } : previous)),
    []
  );

  const fetchList = useCallback(
    async (listView, onFailure) => {
      reloadRequestRef.current += 1;
      const requestId = reloadRequestRef.current;
      const isCurrent = () => requestId === reloadRequestRef.current;
      pendingReadRef.current = { onFailure };
      try {
        const documents = await listDocumentsOf(listView);
        if (isCurrent()) {
          updateReadyState({ documents, listView, listError: null });
          setReloadFailure(null);
        }
      } catch (error) {
        if (isCurrent()) {
          onFailure(error);
        }
      } finally {
        if (isCurrent()) {
          pendingReadRef.current = null;
        }
      }
    },
    [updateReadyState]
  );

  const showView = useCallback(
    (nextView) => {
      setView(nextView);
      setAnnouncement(null);
      setReloadFailure(null);
      updateReadyState({ listView: null, listError: null });
      void fetchList(nextView, (error) => updateReadyState({ listError: error }));
    },
    [fetchList, updateReadyState]
  );

  const reloadDocumentList = useCallback(() => {
    setAnnouncement(null);
    void fetchList(DOCUMENT_VIEWS.ACTIVE, (error) => setReloadFailure({ error }));
  }, [fetchList]);

  const closeUpload = useCallback(() => {
    setIsUploadOpen(false);
    uploadButtonRef.current?.focus();
  }, []);

  const handleSaved = useCallback(() => {
    closeUpload();
    if (view === DOCUMENT_VIEWS.ACTIVE) {
      reloadDocumentList();
    } else {
      showView(DOCUMENT_VIEWS.ACTIVE);
    }
  }, [closeUpload, reloadDocumentList, showView, view]);

  const changeView = (nextView) => {
    if (nextView !== view) {
      showView(nextView);
    }
  };

  const restartPendingRead = useCallback(() => {
    const pendingRead = pendingReadRef.current;
    if (pendingRead) {
      void fetchList(view, pendingRead.onFailure);
    }
  }, [fetchList, view]);

  const removeDocument = useCallback(
    (documentId, message) => {
      const shown = loadStateRef.current;
      const isShownInView =
        shown.status === "ready" &&
        shown.listView === view &&
        shown.documents.some((document) => document.id === documentId);
      if (isShownInView) {
        setLoadState((previous) =>
          previous.status === "ready"
            ? { ...previous, documents: previous.documents.filter((document) => document.id !== documentId) }
            : previous
        );
        headingRef.current?.focus();
        restartPendingRead();
      }
      setReloadFailure(null);
      setAnnouncement(message);
    },
    [restartPendingRead, view]
  );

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
                  <DocumentCard
                    document={document}
                    lookups={lookups}
                    t={t}
                    formatDate={formatDate}
                    now={now}
                    view={view}
                    onRemoved={removeDocument}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </>
    );
  };

  const renderViewSwitch = () => (
    <fieldset className="host-documents-view-switch" aria-label={t.manage.views.label}>
      {Object.values(DOCUMENT_VIEWS).map((option) => (
        <button
          key={option}
          type="button"
          className="host-documents-view-button"
          aria-pressed={option === view}
          onClick={() => changeView(option)}>
          {t.manage.views[option]}
        </button>
      ))}
    </fieldset>
  );

  const renderListFailure = (error) => (
    <div className="host-documents-message" role="alert">
      <p>{accessErrorText(error, t) ?? t.manage.loadError}</p>
      {canRetryLoad(error) ? (
        <button type="button" className="host-documents-button" onClick={() => showView(view)}>
          {t.retry}
        </button>
      ) : null}
    </div>
  );

  const renderList = () => {
    if (loadState.listError) {
      return renderListFailure(loadState.listError);
    }
    if (loadState.listView !== view) {
      return <PulseBarsLoader message={t.loading} />;
    }
    if (loadState.documents.length === 0) {
      return (
        <div className="host-documents-message">
          <p>{view === DOCUMENT_VIEWS.ARCHIVED ? t.manage.archivedEmpty : t.empty}</p>
        </div>
      );
    }
    return renderDocuments(loadState.documents);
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
        {renderViewSwitch()}
        {announcement ? <output className="host-documents-announcement">{announcement}</output> : null}
        {reloadFailure ? (
          <output className="host-documents-warning">{reloadFailureText(reloadFailure.error, t)}</output>
        ) : null}
        {loadState.hasMissingNames ? <output className="host-documents-warning">{t.lookupWarning}</output> : null}
        {renderList()}
      </>
    );
  };

  const isReady = loadState.status === "ready";

  return (
    <div className="page-body host-documents">
      <div className="host-documents-header">
        <h2 ref={headingRef} id={TITLE_ID} className="host-documents-title" tabIndex={-1}>
          {t.title}
        </h2>
        {isReady ? (
          <button
            ref={uploadButtonRef}
            type="button"
            className="host-documents-button"
            onClick={() => setIsUploadOpen(true)}>
            {t.upload.open}
          </button>
        ) : null}
      </div>
      {renderContent()}
      {isReady && isUploadOpen ? (
        <DocumentUploadModal
          owners={loadState.owners}
          propertyOptions={loadState.propertyOptions}
          t={t}
          onClose={closeUpload}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
};

export default HostDocuments;
