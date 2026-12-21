import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { PLATFORMS } from "../utils/distributionStates";
import {
  describeCheck,
  describeConnectedAgo,
  describeProblem,
  describeSyncPill,
  formatSyncTime,
  platformNameOf,
} from "../utils/syncStatusCard";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { fillIn } from "../utils/distributionTexts";

// The Sync status card (#4294, channex_sync_status_card_design.md): is everything sent, are bookings coming in,
// and is there anything the host must fix, for the listing in the picker. Read-only. The texts come from the
// language file (#4312) and are handed down from the card to its parts.

function SyncFigures({ syncStatus, now, texts }) {
  const t = texts.sync;
  const lastSent = syncStatus.lastSentAt ? formatSyncTime(syncStatus.lastSentAt, now, texts) : t.nothingSent;
  const waiting = syncStatus.waitingCount > 0 ? String(syncStatus.waitingCount) : t.none;
  return (
    <dl className="chdist-sync__figures">
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">{t.lastSent}</dt>
        <dd className="chdist-sync__figure-value">{lastSent}</dd>
      </div>
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">{t.waiting}</dt>
        <dd className="chdist-sync__figure-value">{waiting}</dd>
      </div>
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">{t.upcoming}</dt>
        <dd className="chdist-sync__figure-value">{syncStatus.upcomingBookingCount}</dd>
      </div>
    </dl>
  );
}

// Every platform a host can connect gets a row, so the host also sees which one is not connected.
// A platform that is not available yet (Google Vacation Rentals) has no bookings, so it gets no row.
const CONNECTABLE_PLATFORMS = PLATFORMS.filter((platform) => platform.available !== false);

function BookingsTable({ platforms, now, texts }) {
  const t = texts.sync;
  const byOtaCode = new Map(platforms.map((platform) => [platform.otaCode, platform]));
  return (
    <table className="chdist-sync__table">
      <caption className="chdist-sync__caption">{t.tableCaption}</caption>
      <thead>
        <tr>
          <th scope="col">{t.platformColumn}</th>
          <th scope="col">{t.upcomingColumn}</th>
          <th scope="col">{t.lastReceivedColumn}</th>
        </tr>
      </thead>
      <tbody>
        {CONNECTABLE_PLATFORMS.map(({ otaCode, name }) => {
          const connected = byOtaCode.get(otaCode);
          return (
            <tr key={otaCode} className={connected ? undefined : "chdist-sync__row--off"}>
              <td>{name}</td>
              <td>{connected ? connected.upcomingBookingCount : "–"}</td>
              <td>{connected ? formatSyncTime(connected.lastReceivedAt, now, texts) : t.notConnected}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const problemKeyOf = (problem) => `${problem.at}-${problem.dateFrom}-${problem.kind}-${problem.changeTypes.join(",")}`;

function Problems({ problems, problemCount, texts }) {
  const t = texts.sync;
  if (problemCount === 0) return null;
  const hidden = problemCount - problems.length;
  return (
    <section className="chdist-sync__section">
      <h4 className="chdist-sync__subtitle">{fillIn(t.needsAttention, { count: problemCount })}</h4>
      <ul className="chdist-sync__problems">
        {problems.map((problem) => {
          const { text, link } = describeProblem(problem, texts);
          return (
            <li key={problemKeyOf(problem)} className="chdist-sync__problem">
              <span className="chdist-sync__problem-icon" aria-hidden="true">
                !
              </span>
              <span>
                {text}
                {link && (
                  <>
                    <br />
                    <Link className="chdist-sync__link" to={link.to}>
                      {link.label}
                    </Link>
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <p className="chdist-sync__note">{fillIn(t.more, { count: hidden })}</p>
      )}
    </section>
  );
}

function PostConnect({ entries, now, texts }) {
  if (entries.length === 0) return null;
  return (
    <section className="chdist-sync__section">
      {entries.map((entry) => {
        const platformName = platformNameOf(entry.otaCode);
        const title = describeConnectedAgo(platformName, entry.connectedAt, now, texts);
        const titleId = `chdist-sync-connected-${entry.otaCode}`;
        const checks = [
          describeCheck("prices", entry.pricesSent, texts),
          describeCheck("availability", entry.availabilitySent, texts),
          describeCheck("bookings", entry.bookingsImported, texts, platformName),
        ];
        return (
          <div key={entry.otaCode} className="chdist-sync__connected">
            <p id={titleId} className="chdist-sync__subtitle">
              {title}
            </p>
            <ul className="chdist-sync__checks" aria-labelledby={titleId}>
              {checks.map((check) => (
                // The icon is drawn by the stylesheet; the words carry the meaning.
                <li key={check.label} className={`chdist-sync__check chdist-sync__check--${check.tone}`}>
                  {check.label}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="chdist-sync__note">{texts.sync.postConnectNote}</p>
    </section>
  );
}

function SyncStatusCard({ listing, now = Date.now() }) {
  const texts = useDistributionTexts();
  const { syncStatus, syncStatusUnavailable } = listing;
  // A listing that is not turned on, or a backend that does not send it yet, has no card.
  if (!syncStatus && !syncStatusUnavailable) return null;

  const pill = syncStatus ? describeSyncPill(syncStatus.state, texts) : null;
  return (
    <div className="chdist-card chdist-sync">
      <div className="chdist-card__row">
        <h3 className="chdist-card__name">{texts.sync.title}</h3>
        {/* A polite live region, so the new pill is read out after Refresh. */}
        <output>{pill && <span className={`chdist-badge chdist-badge--${pill.tone}`}>{pill.label}</span>}</output>
      </div>
      <p className="chdist-card__description">{fillIn(texts.sync.description, { listing: listing.title })}</p>
      {syncStatusUnavailable && (
        <p className="chdist-sync__unavailable" role="alert">
          {texts.sync.unavailable}
        </p>
      )}
      {syncStatus && (
        <>
          <SyncFigures syncStatus={syncStatus} now={now} texts={texts} />
          <BookingsTable platforms={syncStatus.platforms} now={now} texts={texts} />
          <Problems problems={syncStatus.problems} problemCount={syncStatus.problemCount} texts={texts} />
          <PostConnect entries={syncStatus.postConnect} now={now} texts={texts} />
        </>
      )}
    </div>
  );
}

const SYNC_STATUS_SHAPE = PropTypes.shape({
  state: PropTypes.string.isRequired,
  lastSentAt: PropTypes.number,
  waitingCount: PropTypes.number.isRequired,
  upcomingBookingCount: PropTypes.number.isRequired,
  platforms: PropTypes.arrayOf(
    PropTypes.shape({
      otaCode: PropTypes.string.isRequired,
      upcomingBookingCount: PropTypes.number.isRequired,
      lastReceivedAt: PropTypes.number,
    })
  ).isRequired,
  problems: PropTypes.arrayOf(PropTypes.object).isRequired,
  problemCount: PropTypes.number.isRequired,
  postConnect: PropTypes.arrayOf(PropTypes.object).isRequired,
});

const TEXTS_SHAPE = PropTypes.shape({ sync: PropTypes.object.isRequired, locale: PropTypes.string.isRequired });

SyncFigures.propTypes = {
  syncStatus: SYNC_STATUS_SHAPE.isRequired,
  now: PropTypes.number.isRequired,
  texts: TEXTS_SHAPE.isRequired,
};
BookingsTable.propTypes = {
  platforms: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.number.isRequired,
  texts: TEXTS_SHAPE.isRequired,
};
Problems.propTypes = {
  problems: PropTypes.arrayOf(PropTypes.object).isRequired,
  problemCount: PropTypes.number.isRequired,
  texts: TEXTS_SHAPE.isRequired,
};
PostConnect.propTypes = {
  entries: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.number.isRequired,
  texts: TEXTS_SHAPE.isRequired,
};

SyncStatusCard.propTypes = {
  listing: PropTypes.shape({
    title: PropTypes.string,
    syncStatus: SYNC_STATUS_SHAPE,
    syncStatusUnavailable: PropTypes.bool,
  }).isRequired,
  now: PropTypes.number,
};

export default SyncStatusCard;
