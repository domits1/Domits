import { useEffect, useState } from "react";
import { getMessagingPreferences, updateMessagingPreference } from "../services/messagingPreferencesService";
import "./messagingPreferences.scss";

const CHANNEL_TEXT = {
  DOMITS: {
    name: "Domits",
    description: "Messages from guests who book on Domits. These always show, so no guest gets missed.",
  },
  CHANNEX: {
    name: "Airbnb, Booking.com and Expedia",
    description: "Messages from guests on these platforms, received through Channex.",
  },
  WHATSAPP: {
    name: "WhatsApp",
    description: "Messages sent to your connected WhatsApp Business number.",
  },
};

const LOAD_ERROR = "We couldn't load your channels. Refresh the page to try again.";
const SAVE_ERROR = "We couldn't save this change. Try again in a moment.";

const textFor = (platform) => CHANNEL_TEXT[platform] || { name: platform, description: "" };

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

  return (
    <main className="messaging-preferences-page">
      <header className="messaging-preferences-header">
        <h1>Inbox channels</h1>
        <p>
          Choose which channels show up in your inbox. A hidden channel still receives messages, so switching it
          back on shows them again.
        </p>
      </header>

      {error && (
        <div className="messaging-preferences-error" role="alert">
          {error}
        </div>
      )}

      {loading && <p className="messaging-preferences-loading">Loading...</p>}

      {!loading && channels.length > 0 && (
        <ul className="messaging-preferences-list" aria-label="Inbox channels">
          {channels.map((channel) => {
            const { name, description } = textFor(channel.platform);
            return (
              <li key={channel.platform} className="messaging-preferences-item">
                <div className="messaging-preferences-text">
                  <span className="messaging-preferences-name">{name}</span>
                  <span className="messaging-preferences-description">{description}</span>
                </div>
                <div className="messaging-preferences-control">
                  {channel.locked && <small>Always on</small>}
                  <label className="messaging-preferences-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`Show ${name} in the inbox`}
                      checked={channel.enabled}
                      disabled={channel.locked || savingPlatform !== null}
                      onChange={() => toggle(channel)}
                    />
                    <span aria-hidden="true" />
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
};

export default MessagingPreferencesPage;
