import React, { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import PropTypes from "prop-types";
import { fillTemplate } from "../../hostowners/utils/ownerText";
import { archiveDocument, deleteDocument, unarchiveDocument } from "../services/documentService";
import { DOCUMENT_MANAGE_ACTIONS, DOCUMENT_VIEWS } from "../utils/documentConstants";
import { manageFailure } from "../utils/documentManageText";
import DocumentDeleteDialog from "./DocumentDeleteDialog";

const MANAGE_REQUESTS = Object.freeze({
  [DOCUMENT_MANAGE_ACTIONS.ARCHIVE]: archiveDocument,
  [DOCUMENT_MANAGE_ACTIONS.RESTORE]: unarchiveDocument,
  [DOCUMENT_MANAGE_ACTIONS.DELETE]: deleteDocument,
});

const VIEW_ACTIONS = Object.freeze({
  [DOCUMENT_VIEWS.ACTIVE]: [DOCUMENT_MANAGE_ACTIONS.ARCHIVE, DOCUMENT_MANAGE_ACTIONS.DELETE],
  [DOCUMENT_VIEWS.ARCHIVED]: [DOCUMENT_MANAGE_ACTIONS.RESTORE, DOCUMENT_MANAGE_ACTIONS.DELETE],
});

const BUTTON_CLASS_NAMES = Object.freeze({
  [DOCUMENT_MANAGE_ACTIONS.ARCHIVE]: "host-documents-button-secondary",
  [DOCUMENT_MANAGE_ACTIONS.RESTORE]: "host-documents-button-secondary",
  [DOCUMENT_MANAGE_ACTIONS.DELETE]: "host-documents-button-secondary host-documents-button-secondary--danger",
});

const DocumentManageActions = ({ document, view, t, onRemoved }) => {
  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [dialogError, setDialogError] = useState(null);
  const deleteButtonRef = useRef(null);
  const isBusy = pendingAction !== null;
  const labelValues = { title: document.title ?? "" };

  const runAction = async (action, onFailure) => {
    setPendingAction(action);
    try {
      const changed = await MANAGE_REQUESTS[action](document.id);
      setIsDialogOpen(false);
      onRemoved(changed.id, fillTemplate(t.manage.done[action], labelValues));
    } catch (error) {
      const failure = manageFailure(error, action, t);
      if (failure.isGone) {
        setIsDialogOpen(false);
        onRemoved(document.id, failure.text);
      } else {
        onFailure(failure.text);
      }
    } finally {
      setPendingAction(null);
    }
  };

  const startAction = (action) => {
    setActionError(null);
    if (action === DOCUMENT_MANAGE_ACTIONS.DELETE) {
      setDialogError(null);
      setIsDialogOpen(true);
      return;
    }
    void runAction(action, setActionError);
  };

  const confirmDelete = () => {
    setDialogError(null);
    void runAction(DOCUMENT_MANAGE_ACTIONS.DELETE, setDialogError);
  };

  const cancelDelete = useCallback(() => {
    setIsDialogOpen(false);
    deleteButtonRef.current?.focus();
  }, []);

  return (
    <div className="host-documents-card-actions host-documents-manage-actions">
      <div className="host-documents-card-buttons">
        {VIEW_ACTIONS[view].map((action) => (
          <button
            key={action}
            ref={action === DOCUMENT_MANAGE_ACTIONS.DELETE ? deleteButtonRef : undefined}
            type="button"
            className={BUTTON_CLASS_NAMES[action]}
            aria-label={fillTemplate(t.manage.labels[action], labelValues).trim()}
            onClick={() => startAction(action)}
            disabled={isBusy}>
            {pendingAction === action ? t.manage.busy[action] : t.manage.actions[action]}
          </button>
        ))}
      </div>
      {actionError ? (
        <p className="host-documents-card-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {isDialogOpen
        ? createPortal(
            <DocumentDeleteDialog
              documentId={document.id}
              title={document.title}
              t={t}
              isDeleting={pendingAction === DOCUMENT_MANAGE_ACTIONS.DELETE}
              error={dialogError}
              onCancel={cancelDelete}
              onConfirm={confirmDelete}
            />,
            globalThis.document.body
          )
        : null}
    </div>
  );
};

DocumentManageActions.propTypes = {
  document: PropTypes.shape({
    id: PropTypes.string.isRequired,
    title: PropTypes.string,
  }).isRequired,
  view: PropTypes.oneOf(Object.values(DOCUMENT_VIEWS)).isRequired,
  t: PropTypes.object.isRequired,
  onRemoved: PropTypes.func.isRequired,
};

export default DocumentManageActions;
