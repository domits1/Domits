import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { FaCheckCircle, FaLock, FaWhatsapp } from "react-icons/fa";
import domitsLogo from "../../../../components/messages/domits-logo.jpg";
import bookingLogo from "../../../../images/icon-booking.png";
import airbnbLogo from "../../../../images/icon-airbnb.png";
import vrboLogo from "../../../../images/icon-vrbo.png";
import expediaLogo from "../../../../images/icon-expedia.png";
import { getMessagingPreferences, updateMessagingPreference } from "../services/messagingPreferencesService";
import "./messagingPreferences.scss";

const NOT_CONNECTED_NOTE = "Not connected yet. Once it is, its guest messages can show up here.";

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
    description: "Messages from guests who booked your listings on Booking.com.",
  },
  { id: "AIRBNB", name: "Airbnb", logo: airbnbLogo, description: NOT_CONNECTED_NOTE },
  { id: "VRBO", name: "Vrbo", logo: vrboLogo, description: NOT_CONNECTED_NOTE },
  { id: "EXPEDIA", name: "Expedia", logo: expediaLogo, description: NOT_CONNECTED_NOTE },
  {
    id: "WHATSAPP",
    platform: "WHATSAPP",
    name: "WhatsApp",
    description: "Messages sent to your connected WhatsApp Business number.",
  },
];

const LOAD_ERROR = "We couldn't load your channels. Refresh the page to try again.";
const SAVE_ERROR = "We couldn't save this change. Try again in a moment.";

const describeCard = (channel, saving) => {
  if (!channel) return { label: "Not connected", tone: "neutral" };
  if (channel.locked) return { label: "Always on", tone: "success" };
  if (saving) return { label: "Saving...", tone: "pending" };
  return channel.enabled ? { label: "Shown", tone: "success" } : { label: "Hidden", tone: "neutral" };
};

const ChannelLogo = ({ card }) => (
  <span className="messaging-preferences-logo">
    {card.logo ? <img src={card.logo} alt="" /> : <FaWhatsapp className="is-whatsapp" aria-hidden="true" />}
  </span>
);

ChannelLogo.propTypes = {
  card: PropTypes.shape({ logo: PropTypes.string }).isRequired,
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
  const connected = CHANNEL_CARDS.map(channelFor).filter(Boolean);
  const shownCount = connected.filter((channel) => channel.enabled).length;

  return (
    <main className="messaging-preferences-page">
      <header className="messaging-preferences-header">
        <div>
          <h1>Inbox channels</h1>
          <p>Choose which channels show up in your inbox. Hidden channels keep receiving messages.</p>
        </div>
        {connected.length > 0 && (
          <span className="messaging-preferences-count">
            {shownCount} of {connected.length} connected channels shown
          </span>
        )}
      </header>

      {error && (
        <div className="messaging-preferences-error" role="alert">
          {error}
        </div>
      )}

      {loading && <p className="messaging-preferences-loading">Loading...</p>}

      {!loading && connected.length > 0 && (
        <>
          <ul className="messaging-preferences-grid" aria-label="Inbox channels">
            {CHANNEL_CARDS.map((card) => {
              const channel = channelFor(card);
              const badge = describeCard(channel, savingPlatform === card.platform);
              return (
                <li key={card.id} className="messaging-preferences-card">
                  <div className="messaging-preferences-card-top">
                    <ChannelLogo card={card} />
                    <span className={`messaging-preferences-badge is-${badge.tone}`}>
                      {channel?.locked && <FaLock aria-hidden="true" />}
                      {badge.label}
                    </span>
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
                        disabled={!channel || savingPlatform !== null}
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
