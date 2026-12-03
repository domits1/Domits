import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { FaCheckCircle, FaLock, FaWhatsapp } from "react-icons/fa";
import domitsLogo from "../../../../components/messages/domits-logo.jpg";
import bookingLogo from "../../../../images/icon-booking.png";
import airbnbLogo from "../../../../images/icon-airbnb.png";
import vrboLogo from "../../../../images/icon-vrbo.png";
import expediaLogo from "../../../../images/icon-expedia.png";
import channexLogo from "../../../../images/icon-channex.png";
import { getMessagingPreferences, updateMessagingPreference } from "../services/messagingPreferencesService";
import "./messagingPreferences.scss";

const bookedOn = (platform) => `Messages from guests who booked your listings on ${platform}.`;

const followsBooking = (id, name, logo) => ({
  id,
  platform: "CHANNEX",
  name,
  logo,
  viaChannex: true,
  readOnly: true,
  description: `${bookedOn(name)} Follows the Booking.com switch for now.`,
});

const CHANNEL_CARDS = [
  {
    id: "DOMITS",
    platform: "DOMITS",
    name: "Domits",
    logo: domitsLogo,
    description: "Guests who book directly on Domits. Always shown, so no guest gets missed.",
  },
  {
    id: "BOOKING_COM",
    platform: "CHANNEX",
    name: "Booking.com",
    logo: bookingLogo,
    viaChannex: true,
    description: `${bookedOn("Booking.com")} This switch also covers Airbnb, Vrbo and Expedia for now.`,
  },
  followsBooking("AIRBNB", "Airbnb", airbnbLogo),
  followsBooking("VRBO", "Vrbo", vrboLogo),
  followsBooking("EXPEDIA", "Expedia", expediaLogo),
  {
    id: "WHATSAPP",
    platform: "WHATSAPP",
    name: "WhatsApp",
    description: "Messages sent to your connected WhatsApp Business number.",
  },
];

const LOAD_ERROR = "We couldn't load your channels. Refresh the page to try again.";
const SAVE_ERROR = "We couldn't save this change. Try again in a moment.";

const ChannelLogo = ({ logo }) => (
  <span className="messaging-preferences-logo">
    {logo ? <img src={logo} alt="" /> : <FaWhatsapp className="is-whatsapp" aria-hidden="true" />}
  </span>
);

ChannelLogo.propTypes = {
  logo: PropTypes.string,
};

const CardLabel = ({ channel, viaChannex }) => {
  if (channel?.locked) {
    return (
      <span className="messaging-preferences-badge is-success">
        <FaLock aria-hidden="true" />
        Always on
      </span>
    );
  }
  if (!viaChannex) return null;
  return (
    <span className="messaging-preferences-badge is-channex">
      <img src={channexLogo} alt="" />
      <span>Channex</span>
    </span>
  );
};

CardLabel.propTypes = {
  channel: PropTypes.shape({ locked: PropTypes.bool }),
  viaChannex: PropTypes.bool,
};

const MessagingPreferencesPage = () => {
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingPlatform, setSavingPlatform] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getMessagingPreferences()
      .then((result) => active && setChannels(result?.channels || []))
      .catch(() => active && setError(LOAD_ERROR))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const toggle = async ({ platform, enabled }) => {
    setSavingPlatform(platform);
    setError("");
    try {
      const result = await updateMessagingPreference(platform, !enabled);
      setChannels(result?.channels || []);
    } catch {
      setError(SAVE_ERROR);
    } finally {
      setSavingPlatform(null);
    }
  };

  const channelFor = (card) => channels.find((channel) => channel.platform === card.platform);

  return (
    <main className="messaging-preferences-page">
      <header className="messaging-preferences-header">
        <h1>Inbox channels</h1>
        <p>Choose which channels show up in your inbox. Hidden channels keep receiving messages.</p>
      </header>

      {error && (
        <div className="messaging-preferences-error" role="alert">
          {error}
        </div>
      )}

      {loading && <p className="messaging-preferences-loading">Loading...</p>}

      {!loading && channels.length > 0 && (
        <>
          <ul className="messaging-preferences-grid" aria-label="Inbox channels">
            {CHANNEL_CARDS.map((card) => {
              const channel = channelFor(card);
              return (
                <li key={card.id} className="messaging-preferences-card">
                  <div className="messaging-preferences-card-top">
                    <ChannelLogo logo={card.logo} />
                    <CardLabel channel={channel} viaChannex={card.viaChannex} />
                  </div>
                  <h2 className="messaging-preferences-name">{card.name}</h2>
                  <p className="messaging-preferences-description">{card.description}</p>
                  {!channel?.locked && (
                    <label className="messaging-preferences-switch">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-label={`Show ${card.name} in the inbox`}
                        checked={Boolean(channel?.enabled)}
                        disabled={!channel || card.readOnly || savingPlatform !== null}
                        onChange={() => toggle(channel)}
                      />
                      <span aria-hidden="true" />
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="messaging-preferences-footnote">
            <FaCheckCircle aria-hidden="true" />
            Changes save automatically
          </p>
        </>
      )}
    </main>
  );
};

export default MessagingPreferencesPage;
