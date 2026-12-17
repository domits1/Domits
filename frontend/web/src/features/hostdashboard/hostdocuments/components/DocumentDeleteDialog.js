import React, { useEffect, useRef } from "react";
import PropTypes from "prop-types";
import { fillTemplate } from "../../hostowners/utils/ownerText";

const DocumentDeleteDialog = ({ documentId, title, t, isDeleting, error, onCancel, onConfirm }) => {
  const cancelButtonRef = useRef(null);
  const titleId = `host-documents-delete-title-${documentId}`;
  const messageId = `host-documents-delete-message-${documentId}`;
  const texts = t.manage.dialog;

  useEffect(() => {
    cancelButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !isDeleting) {
        onCancel();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDeleting, onCancel]);

  return (
    <div className="host-owners-modal-overlay">
      <dialog
        className="host-owners-modal host-documents-delete-modal"
        open
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}>
        <div className="host-owners-modal-header">
          <h3 id={titleId} className="host-owners-modal-title">
            {texts.title}
          </h3>
          <button
            type="button"
            className="host-owners-close-button"
            aria-label={texts.close}
            onClick={onCancel}
            disabled={isDeleting}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="host-owners-form-body">
          <p id={messageId}>{fillTemplate(texts.message, { title: title ?? "" })}</p>
          {error ? (
            <p className="host-owners-form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="host-owners-modal-actions">
          <button
            ref={cancelButtonRef}
            type="button"
            className="host-owners-button-secondary"
            onClick={onCancel}
            disabled={isDeleting}>
            {texts.cancel}
          </button>
          <button type="button" className="host-documents-button-danger" onClick={onConfirm} disabled={isDeleting}>
            {isDeleting ? texts.deleting : texts.confirm}
          </button>
        </div>
      </dialog>
    </div>
  );
};

DocumentDeleteDialog.propTypes = {
  documentId: PropTypes.string.isRequired,
  title: PropTypes.string,
  t: PropTypes.object.isRequired,
  isDeleting: PropTypes.bool.isRequired,
  error: PropTypes.string,
  onCancel: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};

export default DocumentDeleteDialog;
