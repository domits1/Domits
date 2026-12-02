import { useEffect, useState } from "react";
import { FaCheckCircle, FaGlobe, FaLock, FaWhatsapp } from "react-icons/fa";
import domitsLogo from "../../../../components/messages/domits-logo.jpg";
import { getMessagingPreferences, updateMessagingPreference } from "../services/messagingPreferencesService";
import "./messagingPreferences.scss";

const CHANNEL_TEXT = {
  DOMITS: {
    name: "Domits",
    description: "Guests who book directly on Domits. Always shown, so no guest gets missed.",
  },
  CHANNEX: {
    name: "Booking platforms",
    description: "Guests who booked your listings on a connected booking platform.",
    pills: ["Booking.com"],
  },
  WHATSAPP: {
    name: "WhatsApp",
    description: "Messages sent to your connected WhatsApp Business number.",
  },
};

const LOAD_ERROR = "We couldn't load your channels. Refresh the page to try again.";
const SAVE_ERROR = "We couldn't save this change. Try again in a moment.";

const textFor = (platform) => CHANNEL_TEXT[platform] || { name: platform, description: "" };

const ChannelIcon = ({ platform }) => {
  if (platform === "DOMITS") {
    return (
      <span className="messaging-preferences-icon is-domits">
        <img src={domitsLogo} alt="" />
      </span>
    );
  }
  const Icon = platform === "WHATSAPP" ? FaWhatsapp : FaGlobe;
  return (
    <span className="messaging-preferences-icon">
      <Icon aria-hidden="true" />
    </span>
  );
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

  const shownCount = channels.filter((channel) => channel.enabled).length;

  return (
    <main className="messaging-preferences-page">
      <section className="messaging-preferences-card">
        <header className="messaging-preferences-header">
          <div>
            <h1>Inbox channels</h1>
            <p>Choose which channels show up in your inbox. Hidden channels keep receiving messages.</p>
          </div>
          {channels.length > 0 && (
            <span className="messaging-preferences-count">
              {shownCount} of {channels.length} channels shown
            </span>
          )}
        </header>

        {error && (
          <div className="messaging-preferences-error" role="alert">
            {error}
          </div>
        )}

        {loading && <p className="messaging-preferences-loading">Loading...</p>}

        {!loading && channels.length > 0 && (
          <>
            <ul className="messaging-preferences-list" aria-label="Inbox channels">
              {channels.map((channel) => {
                const { name, description, pills = [] } = textFor(channel.platform);
                const hidden = !channel.enabled;
                return (
                  <li key={channel.platform} className={`messaging-preferences-item${hidden ? " is-hidden" : ""}`}>
                    <ChannelIcon platform={channel.platform} />
                    <div className="messaging-preferences-text">
                      <span className="messaging-preferences-name">
                        {name}
                        {pills.map((pill) => (
                          <span key={pill} className="messaging-preferences-pill">
                            {pill}
                          </span>
                        ))}
                      </span>
                      <span className="messaging-preferences-description">{description}</span>
                    </div>
                    {channel.locked ? (
                      <span className="messaging-preferences-locked">
                        <FaLock aria-hidden="true" />
                        Always on
                      </span>
                    ) : (
                      <label className="messaging-preferences-control">
                        <span className="messaging-preferences-state">{hidden ? "Hidden" : "Shown"}</span>
                        <span className="messaging-preferences-switch">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`Show ${name} in the inbox`}
                            checked={channel.enabled}
                            disabled={savingPlatform !== null}
                            onChange={() => toggle(channel)}
                          />
                          <span aria-hidden="true" />
                        </span>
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
      </section>
    </main>
  );
};

export default MessagingPreferencesPage;
