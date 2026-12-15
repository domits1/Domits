import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { createDocument, getUploadUrl, uploadFile } from "../services/documentService";
import { buildCreatePayload, uploadTypeOf, validateUploadForm } from "../utils/documentUploadRules";
import { createFailure, fileUploadFailure, uploadLinkFailure } from "../utils/documentUploadText";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  DOCUMENT_EXTENSION_ALIASES,
  DOCUMENT_UPLOAD_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_TITLE_LENGTH,
  UPLOAD_TIMEOUT_MS,
} from "../utils/documentConstants";
import { fillTemplate, ownerName } from "../../hostowners/utils/ownerText";
import { propertyChoices, selectableOwners } from "../../hostowners/utils/shareRules";
import "../../hostowners/styles/HostOwners.scss";

const ID_PREFIX = "host-documents-upload";
const TITLE_ID = `${ID_PREFIX}-heading`;
const FILE_HELP_ID = `${ID_PREFIX}-file-help`;
const DESCRIPTION_ROWS = 4;
const BYTES_PER_MEGABYTE = 1024 * 1024;

const FORM_FIELDS = Object.freeze([
  "file",
  "category",
  "title",
  "description",
  "issueDate",
  "expirationDate",
  "propertyId",
  "ownerId",
]);

const ALWAYS_REQUIRED_FIELDS = Object.freeze(["file", "category"]);

const EMPTY_VALUES = Object.freeze({
  file: null,
  category: "",
  title: "",
  description: "",
  issueDate: "",
  expirationDate: "",
  propertyId: "",
  ownerId: "",
});

const PHASES = Object.freeze({ IDLE: "idle", UPLOADING: "uploading", SAVING: "saving" });

const PHASE_LABEL_KEYS = Object.freeze({
  [PHASES.IDLE]: "submit",
  [PHASES.UPLOADING]: "uploading",
  [PHASES.SAVING]: "saving",
});

const extensionsOf = (extensions) => extensions.map((extension) => `.${extension}`);

const ACCEPTED_FILES = [
  ...Object.keys(DOCUMENT_UPLOAD_TYPES),
  ...extensionsOf(Object.values(DOCUMENT_UPLOAD_TYPES)),
  ...extensionsOf(Object.keys(DOCUMENT_EXTENSION_ALIASES)),
].join(",");

const FILE_LIMITS = Object.freeze({
  types: Object.values(DOCUMENT_UPLOAD_TYPES)
    .map((extension) => extension.toUpperCase())
    .join(", "),
  size: MAX_DOCUMENT_BYTES / BYTES_PER_MEGABYTE,
});

const LENGTH_LIMITS = Object.freeze({
  file: MAX_FILE_NAME_LENGTH,
  title: MAX_TITLE_LENGTH,
  description: MAX_DESCRIPTION_LENGTH,
});

const fieldId = (field) => `${ID_PREFIX}-${field}`;
const errorId = (field) => `${fieldId(field)}-error`;

const runStep = async (step, failureOf, t) => {
  try {
    return { value: await step() };
  } catch (error) {
    return { failure: failureOf(error, t) };
  }
};

const rejectOnAbort = (signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

const DocumentUploadModal = ({ owners, propertyOptions, t, onClose, onSaved }) => {
  const texts = t.upload;
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState({});
  const [fileRejection, setFileRejection] = useState(null);
  const [serverError, setServerError] = useState(null);
  const [phase, setPhase] = useState(PHASES.IDLE);
  const [uploadedKey, setUploadedKey] = useState(null);
  const fieldRefs = useRef({});
  const uploadControllerRef = useRef(null);

  const isBusy = phase !== PHASES.IDLE;
  const isSaving = phase === PHASES.SAVING;
  const needsExpirationDate = CATEGORIES_REQUIRING_EXPIRATION_DATE.includes(values.category);

  useEffect(() => {
    fieldRefs.current.file?.focus();
  }, []);

  useEffect(() => {
    if (fileRejection !== null) {
      fieldRefs.current.file?.focus();
    }
  }, [fileRejection]);

  const cancelUpload = useCallback(() => {
    const controller = uploadControllerRef.current;
    uploadControllerRef.current = null;
    controller?.abort();
  }, []);

  useEffect(() => cancelUpload, [cancelUpload]);

  const closeModal = useCallback(() => {
    const isUploadRunning = uploadControllerRef.current !== null;
    if (isBusy && !isUploadRunning) {
      return;
    }
    cancelUpload();
    onClose();
  }, [cancelUpload, isBusy, onClose]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeModal();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [closeModal]);

  const clearError = (name) =>
    setErrors((previous) => Object.fromEntries(Object.entries(previous).filter(([field]) => field !== name)));

  const handleChange = (event) => {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    clearError(name);
  };

  const replaceFile = (file) => {
    setValues((previous) => ({ ...previous, file }));
    setUploadedKey(null);
    setFileRejection(null);
    clearError("file");
  };

  const handleFileClick = (event) => {
    event.target.value = "";
    replaceFile(null);
  };

  const handleFileChange = (event) => {
    const [file = null] = event.target.files ?? [];
    replaceFile(file);
  };

  const upload = async (signal) => {
    const { file } = values;
    const fileType = uploadTypeOf(file);
    const link = await runStep(
      () => Promise.race([getUploadUrl(fileType, file.size), rejectOnAbort(signal)]),
      uploadLinkFailure,
      t
    );
    if (link.failure) {
      return link;
    }
    const sent = await runStep(
      () => uploadFile(link.value.uploadUrl, file, fileType, { signal }),
      fileUploadFailure,
      t
    );
    return sent.failure ? sent : { value: link.value.key };
  };

  const uploadWithinTimeout = async () => {
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
    const uploaded = await upload(controller.signal);
    clearTimeout(timeoutId);
    if (uploadControllerRef.current !== controller) {
      return { isCancelled: true };
    }
    uploadControllerRef.current = null;
    return uploaded;
  };

  const fail = (failure) => {
    setPhase(PHASES.IDLE);
    if (failure.fileText) {
      setFileRejection(failure.fileText);
    } else {
      setServerError(failure.text);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isBusy) {
      return;
    }
    const nextErrors = validateUploadForm(values);
    setErrors(nextErrors);
    setFileRejection(null);
    setServerError(null);
    const firstInvalidField = FORM_FIELDS.find((field) => nextErrors[field]);
    if (firstInvalidField) {
      fieldRefs.current[firstInvalidField]?.focus();
      return;
    }
    let key = uploadedKey;
    if (key === null) {
      setPhase(PHASES.UPLOADING);
      const uploaded = await uploadWithinTimeout();
      if (uploaded.isCancelled) {
        return;
      }
      if (uploaded.failure) {
        fail(uploaded.failure);
        return;
      }
      key = uploaded.value;
      setUploadedKey(key);
    }
    setPhase(PHASES.SAVING);
    const payload = buildCreatePayload(values, { key, file: values.file });
    const saved = await runStep(() => createDocument(payload), createFailure, t);
    if (saved.failure) {
      fail(saved.failure);
      return;
    }
    onSaved(saved.value);
  };

  const isRequired = (field) =>
    ALWAYS_REQUIRED_FIELDS.includes(field) || (field === "expirationDate" && needsExpirationDate);

  const fieldErrorText = (field) => {
    if (errors[field]) {
      return fillTemplate(texts.errors[errors[field]], { ...FILE_LIMITS, max: LENGTH_LIMITS[field] });
    }
    return field === "file" ? fileRejection : null;
  };

  const fieldProps = (field) => {
    const hasError = fieldErrorText(field) !== null;
    const describedBy = [field === "file" ? FILE_HELP_ID : null, hasError ? errorId(field) : null]
      .filter(Boolean)
      .join(" ");
    return {
      id: fieldId(field),
      name: field,
      disabled: isBusy,
      ref: (element) => {
        fieldRefs.current[field] = element;
      },
      "aria-invalid": hasError,
      "aria-required": isRequired(field),
      "aria-describedby": describedBy || undefined,
    };
  };

  const valueProps = (field) => ({ value: values[field], onChange: handleChange });

  const renderSelect = (field, emptyOption, options) => (
    <select {...fieldProps(field)} {...valueProps(field)}>
      <option value="" disabled={emptyOption.disabled}>
        {emptyOption.label}
      </option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );

  const categoryOptions = DOCUMENT_CATEGORIES.map((category) => ({ value: category, label: t.categories[category] }));
  const ownerOptions = selectableOwners(owners).map((owner) => ({ value: owner.id, label: ownerName(owner) }));
  const propertyOptionsWithLabels = propertyChoices(propertyOptions, t.unknownProperty);

  const selectConfigs = {
    category: { emptyOption: { label: texts.chooseCategory, disabled: true }, options: categoryOptions },
    propertyId: { emptyOption: { label: texts.noProperty }, options: propertyOptionsWithLabels },
    ownerId: { emptyOption: { label: texts.noOwner }, options: ownerOptions },
  };

  const renderControl = (field) => {
    if (field === "file") {
      return (
        <>
          <input
            {...fieldProps(field)}
            type="file"
            accept={ACCEPTED_FILES}
            onClick={handleFileClick}
            onChange={handleFileChange}
          />
          <p id={FILE_HELP_ID} className="host-documents-field-help">
            {fillTemplate(texts.fileHelp, FILE_LIMITS)}
          </p>
        </>
      );
    }
    if (Object.hasOwn(selectConfigs, field)) {
      return renderSelect(field, selectConfigs[field].emptyOption, selectConfigs[field].options);
    }
    if (field === "description") {
      return (
        <textarea
          {...fieldProps(field)}
          {...valueProps(field)}
          rows={DESCRIPTION_ROWS}
          placeholder={texts.descriptionPlaceholder}
        />
      );
    }
    if (field === "title") {
      return <input {...fieldProps(field)} {...valueProps(field)} type="text" placeholder={texts.titlePlaceholder} />;
    }
    return <input {...fieldProps(field)} {...valueProps(field)} type="date" />;
  };

  return (
    <div className="host-owners-modal-overlay">
      <dialog
        className="host-owners-modal host-documents-upload-modal"
        open
        aria-modal="true"
        aria-labelledby={TITLE_ID}>
        <div className="host-owners-modal-header">
          <h3 id={TITLE_ID} className="host-owners-modal-title">
            {texts.title}
          </h3>
          <button
            type="button"
            className="host-owners-close-button"
            aria-label={texts.close}
            onClick={closeModal}
            disabled={isSaving}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <form className="host-owners-form" onSubmit={handleSubmit} aria-labelledby={TITLE_ID} noValidate>
          <div className="host-owners-form-body">
            {serverError ? (
              <p className="host-owners-form-error" role="alert">
                {serverError}
              </p>
            ) : null}
            {FORM_FIELDS.map((field) => (
              <div key={field} className="host-owners-field">
                <label htmlFor={fieldId(field)}>
                  {texts.labels[field]}
                  {isRequired(field) ? <span className="host-documents-required"> {texts.required}</span> : null}
                </label>
                {renderControl(field)}
                {fieldErrorText(field) === null ? null : (
                  <p id={errorId(field)} className="host-owners-field-error">
                    {fieldErrorText(field)}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="host-owners-modal-actions">
            <button type="button" className="host-owners-button-secondary" onClick={closeModal} disabled={isSaving}>
              {texts.cancel}
            </button>
            <button type="submit" className="host-owners-button" disabled={isBusy}>
              {texts[PHASE_LABEL_KEYS[phase]]}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};

DocumentUploadModal.propTypes = {
  owners: PropTypes.arrayOf(PropTypes.object).isRequired,
  propertyOptions: PropTypes.arrayOf(PropTypes.object).isRequired,
  t: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
};

export default DocumentUploadModal;
