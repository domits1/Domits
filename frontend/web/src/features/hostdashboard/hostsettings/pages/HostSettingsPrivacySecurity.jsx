import React from "react";
import useSettingsTrans from "../hooks/useSettingsTrans";
import SettingsSubPage from "../components/SettingsSubPage";
import useUserProfile from "../../../../hooks/useUserProfile";
import usePasswordChange from "../../../../hooks/usePasswordChange";
import useAuthenticatorSetup from "../hooks/useAuthenticatorSetup";
import useAuthenticatorDisable from "../hooks/useAuthenticatorDisable";
import AuthenticationStatusSection from "../../../../components/settings/AuthenticationStatusSection";
import AuthenticatorAppSection from "../components/AuthenticatorAppSection";
import PasswordChangeSection from "../../../../components/settings/PasswordChangeSection";
import "../../../../styles/sass/pages/dashboard/settingsDashboard.css";
import "../styles/hostSettings.css";

const SHOW_AUTH_SMS = false;
const SHOW_PIN_SECTION = false;

const HostSettingsPrivacySecurity = () => {
    const { t, hub } = useSettingsTrans("privacySecurity");
    const { t: personalDataT } = useSettingsTrans("personalData");
    const { authStatus, authStatusLoading, authStatusError, mfaStatusError, refreshMfaStatus } = useUserProfile();
    const passwordChange = usePasswordChange();
    const authenticatorSetup = useAuthenticatorSetup({ onStatusChange: refreshMfaStatus });
    const authenticatorDisable = useAuthenticatorDisable({ onStatusChange: refreshMfaStatus });

    return (
        <SettingsSubPage hubLabel={hub.breadcrumb} breadcrumb={t.breadcrumb} title={t.title} subtitle={t.subtitle}>
            <section className="personal-data-section">
                <h2 className="personal-data-section-title">{t.authenticationSection}</h2>
                <div className="personal-data-card personal-data-pref-card">
                    <AuthenticationStatusSection
                        authStatus={authStatus}
                        authStatusLoading={authStatusLoading}
                        authStatusError={authStatusError}
                        mfaStatusError={mfaStatusError}
                        showAuthSms={SHOW_AUTH_SMS}
                        labels={t.auth}
                    />

                    <AuthenticatorAppSection
                        authStatus={authStatus}
                        authStatusLoading={authStatusLoading}
                        authStatusError={authStatusError}
                        mfaStatusError={mfaStatusError}
                        labels={t.auth}
                        t={t.authenticator}
                        {...authenticatorSetup}
                        disable={authenticatorDisable}
                    />

                    <PasswordChangeSection t={personalDataT} {...passwordChange} />
                </div>
            </section>

            {SHOW_PIN_SECTION && (
                <section className="personal-data-section">
                    <h2 className="personal-data-section-title">{t.pinSection}</h2>
                    <div className="personal-data-card personal-data-pref-card">
                        <div className="pd-auth-row">
                            <p className="pd-auth-subtext">{t.pin.comingSoon}</p>
                        </div>
                    </div>
                </section>
            )}
        </SettingsSubPage>
    );
};

export default HostSettingsPrivacySecurity;
