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

const SourceAmount = ({ amount, minorAmount, currency, t }) => (
  <>
    <span>{formatSourceAmount(amount, currency, t.notProvided)}</span>
    {minorAmount !== null && minorAmount !== undefined ? (
      <small>
        {String(minorAmount) +
          " " +
          (currency || "") +
          " (" +
          t.minorUnits +
          ")"}
      </small>
    ) : (
      <small>{t.exactAmountMissing}</small>
    )}
  </>
);

const PropertyContext = ({ propertyTitle, propertyId, t }) => (
  <>
    <span>{propertyTitle || propertyId || t.notProvided}</span>
    {propertyTitle && propertyId ? (
      <small>{t.propertyIdValue.replace("{id}", propertyId)}</small>
    ) : null}
  </>
);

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
  onExportSourceData,
  isExportingSourceCsv,
  isLoadingMore,
  exportSourceCsvError,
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
    <div className="host-owner-statements-more">
      {exportSourceCsvError ? <p role="alert">{exportSourceCsvError}</p> : null}
      <button
        type="button"
        className="host-owner-statements-button-secondary"
        onClick={onExportSourceData}
        disabled={isExportingSourceCsv||isLoadingMore}
      >
        {isExportingSourceCsv?t.exportingSourceData:t.exportSourceData}
      </button>
      <p className="host-owner-statements-section-note">{t.exportSourceDataNote}</p>
    </div>
  </>
);

const SourceDataTable = ({
  title,
  columns,
  rows,
  rowKey,
  renderCells,
  emptyMessage,
  description,
  controls,
  footer,
  headingClassName = "host-owner-statements-source-table-heading",
}) => (
  <section className="host-owner-statements-section" aria-label={title}>
    <div className={headingClassName}>
      <h3>{title}</h3>
      {controls}
    </div>
    {description ? (
      <p className="host-owner-statements-section-note">{description}</p>
    ) : null}
    {rows.length === 0 ? (
      <p>{emptyMessage}</p>
    ) : (
      <div className="host-owner-statements-table-wrap">
        <table className="host-owner-statements-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowKey(row, rowIndex)}>
                {renderCells(row).map((cell, cellIndex) => (
                  <td key={columns[cellIndex].key}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {footer}
  </section>
);

const sourceLimitationText = (code, t) => {
  const labels = {
    accounting_period_attribution_unapproved: t.limitationPeriodAttribution,
    stripe_settlement_data_unavailable: t.limitationStripeSettlement,
    property_expense_ledger_unavailable: t.limitationPropertyExpenses,
    invoice_commission_not_authoritative: t.limitationInvoiceCommission,
    historical_invoice_snapshots_incomplete: t.limitationHistoricalInvoices,
    historical_booking_minor_units_missing: t.limitationHistoricalBookings,
    historical_refund_amounts_need_reconciliation: t.limitationHistoricalRefunds,
    tax_fee_ownership_rounding_policy_unapproved: t.limitationFinancialPolicies,
  };
  return labels[code] || t.unknownSourceLimitation;
};

export const SourceLimitations = ({ codes, t }) => {
  if (!Array.isArray(codes) || codes.length === 0) return null;

  return (
    <section className="host-owner-statements-section" aria-label={t.knownLimitationsTitle}>
      <h3>{t.knownLimitationsTitle}</h3>
      <ul className="host-owner-statements-warnings">
        {codes.map((code) => (
          <li key={code}>{sourceLimitationText(code, t)}</li>
        ))}
      </ul>
    </section>
  );
};

export const OwnershipAssignmentsTable = ({ assignments, language, t }) => (
  <SourceDataTable
    title={t.ownershipTitle}
    columns={[
      { key: "property", label: t.propertyLabel },
      { key: "share", label: t.ownerShareLabel },
      { key: "from", label: t.effectiveFromLabel },
      { key: "to", label: t.effectiveToLabel },
    ]}
    rows={assignments}
    rowKey={(item) => item.propertyId + "-" + item.effectiveFromMs}
    emptyMessage={t.noOwnershipAssignments}
    renderCells={(item) => [
      <PropertyContext propertyTitle={item.propertyTitle} propertyId={item.propertyId} t={t}/>,
      <>
        {(item.ownershipBasisPoints / 100).toLocaleString(language, {
          maximumFractionDigits: 2,
        })}
        %
      </>,
      formatDate(item.effectiveFromMs, language, t.notProvided),
      item.effectiveToMs === null
        ? t.current
        : formatDate(item.effectiveToMs, language, t.notProvided),
    ]}
  />
);

export const bookingNeedsReview=(booking,readinessByBookingId)=>{
  const check=readinessByBookingId.get(booking.bookingId);
  return !check||check.blockers?.length>0||check.refundReviewRequired;
};

const bookingEmptyMessage=({normalizedSearch,onlyBookingsToReview,pagination,t})=>{
  if(normalizedSearch)return t.noBookingSearchResults;
  if(!onlyBookingsToReview)return t.noBookingCandidates;
  if(pagination.hasMore)return t.noLoadedBookingsNeedReview;
  return t.noBookingsNeedReview;
};

export const BookingCandidatesTable = ({
  bookings,
  readinessByBookingId,
  onlyBookingsToReview,
  onOnlyBookingsToReviewChange,
  bookingSearchQuery,
  onBookingSearchQueryChange,
  language,
  pagination,
  loadingMore,
  isExportingSourceCsv,
  loadMoreError,
  t,
  onLoadMore,
}) => {
  const normalizedSearch = bookingSearchQuery.trim().toLocaleLowerCase();
  const visibleBookings = bookings.filter((booking) => {
    const matchesReviewFilter = !onlyBookingsToReview || bookingNeedsReview(booking,readinessByBookingId);
    const matchesSearch = !normalizedSearch || [
      booking.bookingId,
      booking.propertyId,
      booking.propertyTitle,
      booking.status,
      booking.bookingType,
      booking.bookingSource,
    ].some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(normalizedSearch));
    return matchesReviewFilter && matchesSearch;
  });

  return (
    <SourceDataTable
      title={t.bookingCandidatesTitle}
      headingClassName="host-owner-statements-table-controls"
      controls={
        <div className="host-owner-statements-booking-controls">
          <label className="host-owner-statements-search">
            <span>{t.searchLoadedBookings}</span>
            <input
              type="search"
              value={bookingSearchQuery}
              onChange={(event) => onBookingSearchQueryChange(event.target.value)}
              placeholder={t.searchLoadedBookingsPlaceholder}
            />
          </label>
          <label className="host-owner-statements-review-filter">
            <input
              type="checkbox"
              checked={onlyBookingsToReview}
              onChange={(event) => onOnlyBookingsToReviewChange(event.target.checked)}
            />
            <span>{t.onlyBookingsToReview}</span>
          </label>
        </div>
      }
      description={t.searchLoadedBookingsNote}
      columns={[
        { key: "booking", label: t.bookingIdLabel },
        { key: "property", label: t.propertyLabel },
        { key: "status", label: t.bookingStatusLabel },
        { key: "type", label: t.bookingTypeLabel },
        { key: "dates", label: t.stayDatesLabel },
        { key: "amount", label: t.sourceAmountLabel },
        { key: "readiness", label: t.sourceReadinessLabel },
      ]}
      rows={visibleBookings}
      rowKey={(booking) => booking.bookingId}
      emptyMessage={bookingEmptyMessage({normalizedSearch,onlyBookingsToReview,pagination,t})}
      renderCells={(booking) => {
        const check = readinessByBookingId.get(booking.bookingId);

        return [
          booking.bookingId,
          <PropertyContext propertyTitle={booking.propertyTitle} propertyId={booking.propertyId} t={t}/>,
          booking.status || t.notProvided,
          booking.bookingType || booking.bookingSource || t.notProvided,
          <>
            {formatDate(booking.arrivalDateMs, language, t.notProvided)}
            {" – "}
            {formatDate(booking.departureDateMs, language, t.notProvided)}
          </>,
          <SourceAmount
            amount={booking.rawTotalPrice}
            minorAmount={booking.rawTotalPriceMinor}
            currency={booking.currency}
            t={t}
          />,
          <>
            <BookingReadinessStatus check={check} t={t} />
            {check?.refundReviewRequired ? (
              <span className="host-owner-statements-status host-owner-statements-status--warning">
                {t.refundReview}
              </span>
            ) : null}
          </>,
        ];
      }}
      footer={
        pagination.hasMore ? (
          <div className="host-owner-statements-more">
            {loadMoreError ? <p role="alert">{loadMoreError}</p> : null}
            <button
              type="button"
              className="host-owner-statements-button-secondary"
              onClick={onLoadMore}
              disabled={loadingMore||isExportingSourceCsv}
            >
              {loadingMore ? t.loadingMore : t.loadMore}
            </button>
          </div>
        ) : null
      }
    />
  );
};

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
    <SourceDataTable
      title={t.invoiceSnapshotsTitle}
      headingClassName="host-owner-statements-table-controls"
      controls={
        <>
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
        </>
      }
      description={`${t.invoicesSupplementalNote} ${t.searchLoadedInvoicesNote}`}
      columns={[
        { key: "invoice", label: t.invoiceNumberLabel },
        { key: "booking", label: t.bookingIdLabel },
        { key: "property", label: t.propertyLabel },
        { key: "status", label: t.invoiceStatusLabel },
        { key: "amount", label: t.sourceAmountLabel },
        { key: "readiness", label: t.invoiceReadinessLabel },
      ]}
      rows={visibleInvoices}
      rowKey={(invoice) => invoice.invoiceId}
      emptyMessage={
        normalizedSearch
          ? t.noInvoiceSearchResults
          : onlyInvoicesToReview
            ? t.noInvoicesNeedReview
            : t.noInvoiceSnapshots
      }
      renderCells={(invoice) => {
        const check = readinessByInvoiceId.get(invoice.invoiceId);

        return [
          invoice.invoiceNumber || invoice.invoiceId,
          invoice.bookingId || t.notProvided,
          <PropertyContext propertyTitle={invoice.propertyTitle} propertyId={invoice.propertyId} t={t}/>,
          invoice.status || t.notProvided,
          <SourceAmount
            amount={invoice.grossAmount}
            minorAmount={invoice.grossAmountMinor}
            currency={invoice.currency}
            t={t}
          />,
          <InvoiceReadinessStatus check={check} t={t} />,
        ];
      }}
    />
  );
};
