import React from "react";

const formatDate = (value, language, fallback) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const timestamp = typeof value === "number" ? value : Number(value);

  return Number.isFinite(timestamp)
    ? new Intl.DateTimeFormat(language, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(timestamp))
    : fallback;
};

const formatSourceAmount = (amount, currency, fallback) =>
  amount === null || amount === undefined || amount === ""
    ? fallback
    : [String(amount), currency].filter(Boolean).join(" ");

const ownerDisplayName = (owner) =>
  [
    owner.company_name,
    [owner.first_name, owner.last_name].filter(Boolean).join(" ").trim(),
    owner.email,
    owner.id,
  ].find((value) => typeof value === "string" && value.trim() !== "");

const blockerText = (blocker, t) => {
  if (blocker === "missing_or_invalid_currency") {
    return t.missingCurrency;
  }

  if (blocker === "missing_minor_unit_amount") {
    return t.missingMinorUnitAmount;
  }

  if (blocker === "invalid_minor_unit_amount") {
    return t.invalidMinorUnitAmount;
  }

  return t.sourceNeedsReview;
};

const invoiceReadinessText = (field, t) => {
  const labels = {
    currency: t.invoiceMissingCurrency,
    ratePerNightMinor: t.invoiceMissingRatePerNightMinor,
    grossAmountMinor: t.invoiceMissingGrossAmountMinor,
    commissionAmountMinor: t.invoiceMissingCommissionAmountMinor,
    netAmountMinor: t.invoiceMissingNetAmountMinor,
  };
  return labels[field] || t.sourceNeedsReview;
};

const InvoiceReadinessStatus = ({ check, t }) => {
  if (!check) {
    return (
      <span className="host-owner-statements-status host-owner-statements-status--warning">
        {t.readinessUnavailable}
      </span>
    );
  }

  const missingFields = check.missingFields || [];
  if (missingFields.length === 0) {
    return (
      <span className="host-owner-statements-status">
        {t.invoiceSnapshotFieldsPresent}
      </span>
    );
  }

  return (
    <ul className="host-owner-statements-warnings">
      {missingFields.map((field) => (
        <li key={field}>{invoiceReadinessText(field, t)}</li>
      ))}
    </ul>
  );
};

const BookingReadinessStatus = ({ check, t }) => {
  if (!check) {
    return (
      <span
        className="host-owner-statements-status host-owner-statements-status--warning"
      >
        {t.readinessUnavailable}
      </span>
    );
  }

  const blockers = check.blockers || [];

  if (blockers.length === 0) {
    return (
      <span className="host-owner-statements-status">
        {t.amountCurrencyPresent}
      </span>
    );
  }

  return (
    <ul className="host-owner-statements-warnings">
      {blockers.map((blocker) => (
        <li key={blocker}>{blockerText(blocker, t)}</li>
      ))}
    </ul>
  );
};

export const OwnerStatementsHeader = ({ t }) => (
  <header className="host-owner-statements-header">
    <h2 id="host-owner-statements-title">{t.title}</h2>
    <p>{t.description}</p>
  </header>
);

export const OwnerStatementsFilterForm = ({
  owners,
  selectedOwnerId,
  period,
  isLoading,
  t,
  onOwnerChange,
  onStartDateChange,
  onEndDateChange,
  onSubmit,
}) => (
  <form className="host-owner-statements-form" onSubmit={onSubmit}>
    <label>
      <span>{t.ownerLabel}</span>
      <select value={selectedOwnerId} onChange={onOwnerChange} required>
        {owners.map((owner) => (
          <option key={owner.id} value={owner.id}>
            {ownerDisplayName(owner)}
          </option>
        ))}
      </select>
    </label>
    <label>
      <span>{t.startDateLabel}</span>
      <input
        type="date"
        value={period.startDate}
        onChange={onStartDateChange}
        required
      />
    </label>
    <label>
      <span>{t.endDateLabel}</span>
      <input
        type="date"
        value={period.endDate}
        onChange={onEndDateChange}
        required
      />
    </label>
    <button
      type="submit"
      className="host-owner-statements-button"
      disabled={isLoading}
    >
      {isLoading ? t.loadingPreview : t.previewButton}
    </button>
  </form>
);

export const OwnerStatementsPreviewSummary = ({
  data,
  summary,
  bookingsToReview,
  invoicesToReview,
  t,
}) => (
  <>
    <section className="host-owner-statements-preview-note">
      <h3>{t.sourcePreviewTitle}</h3>
      <p>{t.sourcePreviewNote}</p>
    </section>
    <section
      className="host-owner-statements-summary"
      aria-label={t.summaryTitle}
    >
      <div>
        <span>{t.bookingCandidates}</span>
        <strong>{data.bookingCandidates.length}</strong>
        {data.pagination.hasMore && (
          <small>{t.moreBookingCandidatesAvailable}</small>
        )}
      </div>
      <div>
        <span>{t.completeSourceData}</span>
        <strong>{summary.bookingsWithCompleteAmountAndCurrency || 0}</strong>
      </div>
      <div>
        <span>{t.bookingsToReview}</span>
        <strong>{bookingsToReview}</strong>
      </div>
      <div>
        <span>{t.invoicesToReview}</span>
        <strong>{invoicesToReview}</strong>
      </div>
    </section>
  </>
);

export const OwnershipAssignmentsTable = ({ assignments, language, t }) => (
  <section className="host-owner-statements-section">
    <h3>{t.ownershipTitle}</h3>
    {assignments.length === 0 ? (
      <p>{t.noOwnershipAssignments}</p>
    ) : (
      <div className="host-owner-statements-table-wrap">
        <table className="host-owner-statements-table">
          <thead>
            <tr>
              <th scope="col">{t.propertyIdLabel}</th>
              <th scope="col">{t.ownerShareLabel}</th>
              <th scope="col">{t.effectiveFromLabel}</th>
              <th scope="col">{t.effectiveToLabel}</th>
            </tr>
          </thead>
          <tbody>
            {assignments.map((item) => (
              <tr key={item.propertyId + "-" + item.effectiveFromMs}>
                <td>{item.propertyId}</td>
                <td>
                  {(item.ownershipBasisPoints / 100).toLocaleString(language, {
                    maximumFractionDigits: 2,
                  })}
                  %
                </td>
                <td>
                  {formatDate(item.effectiveFromMs, language, t.notProvided)}
                </td>
                <td>
                  {item.effectiveToMs === null
                    ? t.current
                    : formatDate(item.effectiveToMs, language, t.notProvided)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);

export const BookingCandidatesTable = ({
  bookings,
  readinessByBookingId,
  language,
  pagination,
  loadingMore,
  loadMoreError,
  t,
  onLoadMore,
}) => (
  <section className="host-owner-statements-section">
    <h3>{t.bookingCandidatesTitle}</h3>
    {bookings.length === 0 ? (
      <p>{t.noBookingCandidates}</p>
    ) : (
      <div className="host-owner-statements-table-wrap">
        <table className="host-owner-statements-table">
          <thead>
            <tr>
              <th scope="col">{t.bookingIdLabel}</th>
              <th scope="col">{t.bookingStatusLabel}</th>
              <th scope="col">{t.bookingTypeLabel}</th>
              <th scope="col">{t.stayDatesLabel}</th>
              <th scope="col">{t.sourceAmountLabel}</th>
              <th scope="col">{t.sourceReadinessLabel}</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((booking) => {
              const check = readinessByBookingId.get(booking.bookingId);

              return (
                <tr key={booking.bookingId}>
                  <td>{booking.bookingId}</td>
                  <td>{booking.status || t.notProvided}</td>
                  <td>
                    {booking.bookingType ||
                      booking.bookingSource ||
                      t.notProvided}
                  </td>
                  <td>
                    {formatDate(booking.arrivalDateMs, language, t.notProvided)}
                    {" – "}
                    {formatDate(
                      booking.departureDateMs,
                      language,
                      t.notProvided,
                    )}
                  </td>
                  <td>
                    <span>
                      {formatSourceAmount(
                        booking.rawTotalPrice,
                        booking.currency,
                        t.notProvided,
                      )}
                    </span>
                    {booking.rawTotalPriceMinor !== null &&
                    booking.rawTotalPriceMinor !== undefined ? (
                      <small>
                        {String(booking.rawTotalPriceMinor) +
                          " " +
                          (booking.currency || "") +
                          " (" +
                          t.minorUnits +
                          ")"}
                      </small>
                    ) : (
                      <small>{t.exactAmountMissing}</small>
                    )}
                  </td>
                  <td>
                    <BookingReadinessStatus check={check} t={t} />
                    {check?.refundReviewRequired && (
                      <span
                        className="host-owner-statements-status host-owner-statements-status--warning"
                      >
                        {t.refundReview}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
    {pagination.hasMore ? (
      <div className="host-owner-statements-more">
        {loadMoreError ? <p role="alert">{loadMoreError}</p> : null}
        <button
          type="button"
          className="host-owner-statements-button-secondary"
          onClick={onLoadMore}
          disabled={loadingMore}
        >
          {loadingMore ? t.loadingMore : t.loadMore}
        </button>
      </div>
    ) : null}
  </section>
);

export const InvoiceSnapshotsTable = ({
  invoices,
  readinessByInvoiceId,
  onlyInvoicesToReview,
  onOnlyInvoicesToReviewChange,
  invoiceSearchQuery,
  onInvoiceSearchQueryChange,
  t,
}) => {
  const normalizedSearch = invoiceSearchQuery.trim().toLocaleLowerCase();
  const visibleInvoices = invoices.filter((invoice) => {
    const check = readinessByInvoiceId.get(invoice.invoiceId);
    const needsReview = !check || check.missingFields?.length > 0;
    const matchesReviewFilter = !onlyInvoicesToReview || needsReview;
    const matchesSearch = !normalizedSearch || [
      invoice.invoiceNumber,
      invoice.invoiceId,
      invoice.bookingId,
      invoice.propertyId,
      invoice.propertyTitle,
      invoice.status,
    ].some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(normalizedSearch));
    return matchesReviewFilter && matchesSearch;
  });

  return (
  <section className="host-owner-statements-section" aria-label={t.invoiceSnapshotsTitle}>
    <div className="host-owner-statements-invoice-controls">
      <h3>{t.invoiceSnapshotsTitle}</h3>
      <label className="host-owner-statements-invoice-search">
        <span>{t.searchLoadedInvoices}</span>
        <input
          type="search"
          value={invoiceSearchQuery}
          onChange={(event) => onInvoiceSearchQueryChange(event.target.value)}
          placeholder={t.searchLoadedInvoicesPlaceholder}
        />
      </label>
      <label className="host-owner-statements-invoice-filter">
        <input
          type="checkbox"
          checked={onlyInvoicesToReview}
          onChange={(event) => onOnlyInvoicesToReviewChange(event.target.checked)}
        />
        <span>{t.onlyInvoicesToReview}</span>
      </label>
    </div>
    <p className="host-owner-statements-section-note">
      {t.invoicesSupplementalNote}
    </p>
    <p className="host-owner-statements-section-note">{t.searchLoadedInvoicesNote}</p>
    {visibleInvoices.length === 0 ? (
      <p>{
        normalizedSearch
          ? t.noInvoiceSearchResults
          : onlyInvoicesToReview
            ? t.noInvoicesNeedReview
            : t.noInvoiceSnapshots
      }</p>
    ) : (
      <div className="host-owner-statements-table-wrap">
        <table className="host-owner-statements-table">
          <thead>
            <tr>
              <th scope="col">{t.invoiceNumberLabel}</th>
              <th scope="col">{t.bookingIdLabel}</th>
              <th scope="col">{t.invoiceStatusLabel}</th>
              <th scope="col">{t.sourceAmountLabel}</th>
              <th scope="col">{t.invoiceReadinessLabel}</th>
            </tr>
          </thead>
          <tbody>
            {visibleInvoices.map((invoice) => {
              const check = readinessByInvoiceId.get(invoice.invoiceId);

              return (
                <tr key={invoice.invoiceId}>
                  <td>{invoice.invoiceNumber || invoice.invoiceId}</td>
                  <td>{invoice.bookingId || t.notProvided}</td>
                  <td>{invoice.status || t.notProvided}</td>
                  <td>
                    <span>
                      {formatSourceAmount(
                        invoice.grossAmount,
                        invoice.currency,
                        t.notProvided,
                      )}
                    </span>
                    {invoice.grossAmountMinor !== null &&
                    invoice.grossAmountMinor !== undefined ? (
                      <small>
                        {String(invoice.grossAmountMinor) +
                          " " +
                          (invoice.currency || "") +
                          " (" +
                          t.minorUnits +
                          ")"}
                      </small>
                    ) : (
                      <small>{t.exactAmountMissing}</small>
                    )}
                  </td>
                  <td>
                    <InvoiceReadinessStatus check={check} t={t} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </section>
  );
};
