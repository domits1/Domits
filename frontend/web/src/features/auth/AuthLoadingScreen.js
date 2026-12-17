import React from "react";
import logo from "../../images/logo.svg";
import "./AuthLoadingScreen.css";

const AuthLoadingScreen = () => (
  <main className="auth-loading-screen" aria-busy="true">
    <div className="auth-loading-screen__decoration" aria-hidden="true" />
    <section
      className="auth-loading-screen__card"
      role="status"
      aria-live="polite"
      aria-label="Loading your Domits experience"
    >
      <img className="auth-loading-screen__logo" src={logo} alt="Domits" />
      <span className="auth-loading-screen__progress" aria-hidden="true">
        <span className="auth-loading-screen__progress-bar" />
      </span>
      <p className="auth-loading-screen__title">Loading...</p>
      <p className="auth-loading-screen__message">Getting everything ready for you.</p>
    </section>
  </main>
);

export default AuthLoadingScreen;
