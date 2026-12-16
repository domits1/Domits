import React, { useId, useState } from "react";
import PropTypes from "prop-types";

const outcomeText = (outcome, texts) => {
  if (outcome.errorCode) return texts.errors[outcome.errorCode] || texts.errors.general;
  return outcome.fullSyncQueued ? texts.linkedQueued : texts.linkedLater;
};

function LinkForm({ freeProperties, texts, isBusy, isLinking, onLink, describedBy }) {
  const [propertyId, setPropertyId] = useState("");
  const selectId = useId();
  const chosen = freeProperties.some((property) => property.id === propertyId) ? propertyId : "";

  const submit = (event) => {
    event.preventDefault();
    if (chosen) onLink(chosen);
  };

  return (
    <form className="siteminder-link-form" onSubmit={submit}>
      <label htmlFor={selectId}>{texts.propertyLabel}</label>
      <select
        id={selectId}
        value={chosen}
        disabled={isBusy}
        aria-describedby={describedBy}
        onChange={(event) => setPropertyId(event.target.value)}>
        <option value="">{texts.chooseProperty}</option>
        {freeProperties.map((property) => (
          <option key={property.id} value={property.id}>
            {property.title}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className="host-integrations-primary-btn"
        aria-describedby={describedBy}
        disabled={isBusy || !chosen}>
        {isLinking ? texts.linking : texts.link}
      </button>
    </form>
  );
}

LinkForm.propTypes = {
  freeProperties: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string, title: PropTypes.string })).isRequired,
  texts: PropTypes.object.isRequired,
  isBusy: PropTypes.bool.isRequired,
  isLinking: PropTypes.bool.isRequired,
  onLink: PropTypes.func.isRequired,
  describedBy: PropTypes.string.isRequired,
};

export default function SiteMinderRoomRow({ room, propertyTitles, freeProperties, texts, outcome, isBusy, isLinking, onLink }) {
  const linkedIds = room.domitsPropertyIds || [];
  const canLink = room.inSiteMinder && linkedIds.length === 0;
  const linkedTitles = linkedIds.map((id) => propertyTitles.get(id) || id).join(", ");
  const nameId = useId();

  return (
    <li className="siteminder-room">
      <div className="siteminder-room-name" id={nameId}>
        <strong>{room.roomTypeName || room.roomTypeCode}</strong> <span>{room.roomTypeCode}</span>
      </div>

      {linkedIds.length > 0 && <p>{texts.linkedTo.replace("{properties}", () => linkedTitles)}</p>}
      {!room.inSiteMinder && <p className="host-integrations-error">{texts.roomGone}</p>}
      {linkedIds.length > 1 && <p className="host-integrations-error">{texts.roomShared}</p>}

      {canLink && freeProperties.length === 0 && <p>{texts.noFreeProperty}</p>}
      {canLink && freeProperties.length > 0 && (
        <LinkForm
          freeProperties={freeProperties}
          texts={texts}
          isBusy={isBusy}
          isLinking={isLinking}
          onLink={onLink}
          describedBy={nameId}
        />
      )}

      {outcome && (
        <p
          className={outcome.errorCode ? "host-integrations-error" : "siteminder-success"}
          role={outcome.errorCode ? "alert" : "status"}>
          {outcomeText(outcome, texts)}
        </p>
      )}
    </li>
  );
}

SiteMinderRoomRow.propTypes = {
  room: PropTypes.shape({
    roomTypeCode: PropTypes.string.isRequired,
    roomTypeName: PropTypes.string,
    domitsPropertyIds: PropTypes.arrayOf(PropTypes.string),
    inSiteMinder: PropTypes.bool,
  }).isRequired,
  propertyTitles: PropTypes.instanceOf(Map).isRequired,
  freeProperties: PropTypes.array.isRequired,
  texts: PropTypes.object.isRequired,
  outcome: PropTypes.shape({ errorCode: PropTypes.string, fullSyncQueued: PropTypes.bool }),
  isBusy: PropTypes.bool.isRequired,
  isLinking: PropTypes.bool.isRequired,
  onLink: PropTypes.func.isRequired,
};
