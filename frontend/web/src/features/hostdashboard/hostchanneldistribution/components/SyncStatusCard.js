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

// The Sync status card (#4294, channex_sync_status_card_design.md): is everything sent, are bookings coming in,
// and is there anything the host must fix, for the listing in the picker. Read-only.
const UNAVAILABLE_MESSAGE = "We couldn't load the sync status. Use Refresh to try again.";
const NOTHING_SENT = "No changes in the last 30 days";
const POST_CONNECT_NOTE = "Shown for the first 7 days after a platform is connected.";

function SyncFigures({ syncStatus, now }) {
  const lastSent = syncStatus.lastSentAt ? formatSyncTime(syncStatus.lastSentAt, now) : NOTHING_SENT;
  const waiting = syncStatus.waitingCount > 0 ? String(syncStatus.waitingCount) : "None";
  return (
    <dl className="chdist-sync__figures">
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">Last sent to your platforms</dt>
        <dd className="chdist-sync__figure-value">{lastSent}</dd>
      </div>
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">Changes waiting</dt>
        <dd className="chdist-sync__figure-value">{waiting}</dd>
      </div>
      <div className="chdist-sync__figure">
        <dt className="chdist-sync__figure-label">Upcoming bookings</dt>
        <dd className="chdist-sync__figure-value">{syncStatus.upcomingBookingCount}</dd>
      </div>
    </dl>
  );
}

// Every platform a host can connect gets a row, so the host also sees which one is not connected.
// A platform that is not available yet (Google Vacation Rentals) has no bookings, so it gets no row.
const CONNECTABLE_PLATFORMS = PLATFORMS.filter((platform) => platform.available !== false);

function BookingsTable({ platforms, now }) {
  const byOtaCode = new Map(platforms.map((platform) => [platform.otaCode, platform]));
  return (
    <table className="chdist-sync__table">
      <caption className="chdist-sync__caption">Bookings per platform</caption>
      <thead>
        <tr>
          <th scope="col">Platform</th>
          <th scope="col">Upcoming</th>
          <th scope="col">Last received</th>
        </tr>
      </thead>
      <tbody>
        {CONNECTABLE_PLATFORMS.map(({ otaCode, name }) => {
          const connected = byOtaCode.get(otaCode);
          return (
            <tr key={otaCode} className={connected ? undefined : "chdist-sync__row--off"}>
              <td>{name}</td>
              <td>{connected ? connected.upcomingBookingCount : "–"}</td>
              <td>{connected ? formatSyncTime(connected.lastReceivedAt, now) : "Not connected"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const problemKeyOf = (problem) => `${problem.at}-${problem.dateFrom}-${problem.kind}-${problem.changeTypes.join(",")}`;

function Problems({ problems, problemCount }) {
  if (problemCount === 0) return null;
  const hidden = problemCount - problems.length;
  return (
    <section className="chdist-sync__section">
      <h4 className="chdist-sync__subtitle">Needs attention ({problemCount})</h4>
      <ul className="chdist-sync__problems">
        {problems.map((problem) => {
          const { text, link } = describeProblem(problem);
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
        <p className="chdist-sync__note">And {hidden} more. Fix these first; the list updates after Refresh.</p>
      )}
    </section>
  );
}

function PostConnect({ entries, now }) {
  if (entries.length === 0) return null;
  return (
    <section className="chdist-sync__section">
      {entries.map((entry) => {
        const title = describeConnectedAgo(platformNameOf(entry.otaCode), entry.connectedAt, now);
        const titleId = `chdist-sync-connected-${entry.otaCode}`;
        const checks = [
          describeCheck("prices", entry.pricesSent),
          describeCheck("availability", entry.availabilitySent),
          describeCheck("bookings", entry.bookingsImported),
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
      <p className="chdist-sync__note">{POST_CONNECT_NOTE}</p>
    </section>
  );
}

function SyncStatusCard({ listing, now = Date.now() }) {
  const { syncStatus, syncStatusUnavailable } = listing;
  // A listing that is not turned on, or a backend that does not send it yet, has no card.
  if (!syncStatus && !syncStatusUnavailable) return null;

  const pill = syncStatus ? describeSyncPill(syncStatus.state) : null;
  return (
    <div className="chdist-card chdist-sync">
      <div className="chdist-card__row">
        <h3 className="chdist-card__name">Sync status</h3>
        {/* A polite live region, so the new pill is read out after Refresh. */}
        <output>{pill && <span className={`chdist-badge chdist-badge--${pill.tone}`}>{pill.label}</span>}</output>
      </div>
      <p className="chdist-card__description">
        How your prices, availability and bookings are flowing for {listing.title}.
      </p>
      {syncStatusUnavailable && (
        <p className="chdist-sync__unavailable" role="alert">
          {UNAVAILABLE_MESSAGE}
        </p>
      )}
      {syncStatus && (
        <>
          <SyncFigures syncStatus={syncStatus} now={now} />
          <BookingsTable platforms={syncStatus.platforms} now={now} />
          <Problems problems={syncStatus.problems} problemCount={syncStatus.problemCount} />
          <PostConnect entries={syncStatus.postConnect} now={now} />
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

SyncFigures.propTypes = { syncStatus: SYNC_STATUS_SHAPE.isRequired, now: PropTypes.number.isRequired };
BookingsTable.propTypes = {
  platforms: PropTypes.arrayOf(PropTypes.object).isRequired,
  now: PropTypes.number.isRequired,
};
Problems.propTypes = {
  problems: PropTypes.arrayOf(PropTypes.object).isRequired,
  problemCount: PropTypes.number.isRequired,
};
PostConnect.propTypes = { entries: PropTypes.arrayOf(PropTypes.object).isRequired, now: PropTypes.number.isRequired };

SyncStatusCard.propTypes = {
  listing: PropTypes.shape({
    title: PropTypes.string,
    syncStatus: SYNC_STATUS_SHAPE,
    syncStatusUnavailable: PropTypes.bool,
  }).isRequired,
  now: PropTypes.number,
};

export default SyncStatusCard;
