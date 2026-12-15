import React, { useState } from "react";
import PropTypes from "prop-types";
import { fillTemplate } from "../../hostowners/utils/ownerText";
import { getViewUrl } from "../services/documentService";
import { DOCUMENT_DISPOSITIONS } from "../utils/documentConstants";
import { fileErrorText } from "../utils/documentFileText";

const OPEN_ACTION = "open";
const DOWNLOAD_ACTION = "download";

const DocumentFileActions = ({ documentId, title, t }) => {
  const [pendingAction, setPendingAction] = useState(null);
  const [fileError, setFileError] = useState(null);
  const isBusy = pendingAction !== null;
  const labelValues = { title: title ?? "" };

  const runAction = async (kind, disposition, onUrl, onFailure) => {
    setPendingAction(kind);
    try {
      onUrl(await getViewUrl(documentId, disposition));
    } catch (error) {
      onFailure?.();
      setFileError(fileErrorText(error, t));
    } finally {
      setPendingAction(null);
    }
  };

  const openFile = () => {
    setFileError(null);
    const tab = window.open("", "_blank");
    if (!tab) {
      setFileError(t.popupBlocked);
      return;
    }
    tab.opener = null;
    void runAction(
      OPEN_ACTION,
      DOCUMENT_DISPOSITIONS.INLINE,
      (url) => tab.location.replace(url),
      () => tab.close()
    );
  };

  const downloadFile = () => {
    setFileError(null);
    void runAction(DOWNLOAD_ACTION, DOCUMENT_DISPOSITIONS.ATTACHMENT, (url) => window.location.assign(url));
  };

  return (
    <div className="host-documents-card-actions">
      <div className="host-documents-card-buttons">
        <button
          type="button"
          className="host-documents-button-secondary"
          aria-label={fillTemplate(t.openLabel, labelValues).trim()}
          onClick={openFile}
          disabled={isBusy}>
          {pendingAction === OPEN_ACTION ? t.opening : t.open}
        </button>
        <button
          type="button"
          className="host-documents-button-secondary"
          aria-label={fillTemplate(t.downloadLabel, labelValues).trim()}
          onClick={downloadFile}
          disabled={isBusy}>
          {pendingAction === DOWNLOAD_ACTION ? t.downloading : t.download}
        </button>
      </div>
      {fileError ? (
        <p className="host-documents-card-error" role="alert">
          {fileError}
        </p>
      ) : null}
    </div>
  );
};

DocumentFileActions.propTypes = {
  documentId: PropTypes.string.isRequired,
  title: PropTypes.string,
  t: PropTypes.object.isRequired,
};

export default DocumentFileActions;
