import React, { useContext, useEffect, useRef, useState } from "react";
import { Languages, Globe, Check, RotateCw, LoaderCircle, Trash2 } from "lucide-react";
import { LanguageContext } from "../../../context/LanguageContext";
import { languageOptions } from "../../../components/settings/constants";
import { hostResponseAI } from "../translations/hostResponseAI";
import { responseTranslation } from "../translations/responseTranslation";
import { translateHostResponse } from "../services/reviewAPI";
import styles from "../styles/HostResponse.module.css";

// Backend RESPONSE_LANGUAGES; reuse the settings language labels without changing UI locale.
const languages = languageOptions.filter(({ value }) => ["en", "es"].includes(value));
export default function ResponseTranslation({ reviewId, text, valid, disabled, onAccept }) {
  const { language } = useContext(LanguageContext);
  const t = responseTranslation[language] || responseTranslation.en;
  const common = hostResponseAI[language] || hostResponseAI.en;
  const [target, setTarget] = useState("es");
  const [preview, setPreview] = useState(null);
  const [original, setOriginal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(null);
  const cancel = () => { if (request.current) { clearTimeout(request.current.timer); request.current.controller.abort(); request.current = null; } };
  const reset = () => { cancel(); setLoading(false); setPreview(null); setError(false); };
  useEffect(() => {
    const authReset = () => { reset(); setOriginal(null); };
    window.addEventListener("authChanged", authReset);
    return () => { window.removeEventListener("authChanged", authReset); cancel(); };
  }, []);
  useEffect(() => { reset(); }, [text, reviewId]);
  const translate = async () => {
    if (!valid || disabled || request.current) return;
    const job = { controller: new AbortController() };
    request.current = job; setLoading(true); setError(false); setPreview(null);
    job.timer = setTimeout(() => { if (request.current === job) { cancel(); setLoading(false); setError(true); } }, 15000);
    try {
      const result = await translateHostResponse(reviewId, text, target, job.controller.signal);
      if (request.current === job && !job.controller.signal.aborted) setPreview(result);
    } catch { if (request.current === job && !job.controller.signal.aborted) setError(true); }
    finally { clearTimeout(job.timer); if (request.current === job) { request.current = null; setLoading(false); } }
  };
  const usable = preview?.translatedText.trim() && preview.translatedText.trim().length <= 500 &&
    !Array.from(preview.translatedText).some(c => (c.charCodeAt(0) < 32 && ![9, 10, 13].includes(c.charCodeAt(0))) || c.charCodeAt(0) === 127);
  return <section className={`${styles.ai} ${styles.translation}`} aria-label={t.title} aria-busy={loading}>
    {preview && <span className={styles.source}>{t.source}: {languages.find(l => l.value === preview.sourceLanguage)?.label}</span>}
    <h4><Languages size={30} color="#009b13" aria-hidden="true" />{t.title}</h4>
    <p>{t.description}</p>
    <div className={styles.toneRow}>
      <label htmlFor={`target-${reviewId}`}>{t.target}</label>
      <span className={styles.toneSelect}><Globe size={18} aria-hidden="true" /><select id={`target-${reviewId}`} value={target} disabled={disabled || loading} onChange={event => { reset(); setTarget(event.target.value); }}>
        {languages.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
      </select></span>
      <button type="button" className={styles.translateButton} disabled={!valid || disabled || loading} onClick={translate}>{loading && <LoaderCircle size={16} className={styles.spinner} aria-hidden="true" />}{loading ? t.loading : t.title}</button>
    </div>
    {loading && <span role="status">{t.loading}</span>}
    {error && <div role="alert" className={styles.error}>{t.failed} <button type="button" disabled={!valid || disabled || loading} onClick={translate}>{common.retry}</button></div>}
    {preview && <>
      <div className={styles.translationPreview}>
        <strong><Check size={14} aria-hidden="true" /> {t.source}: {languages.find(l => l.value === preview.sourceLanguage)?.label}</strong>
        <textarea aria-label={t.preview} value={preview.translatedText} maxLength={500} disabled={disabled} onChange={event => setPreview({ ...preview, translatedText: event.target.value })} />
      </div>
      <div className={styles.aiActions}>
        <button type="button" disabled={disabled || loading} onClick={translate}><RotateCw size={16} aria-hidden="true" />{common.regenerate}</button>
        <button type="button" disabled={disabled} onClick={reset}><Trash2 size={16} aria-hidden="true" />{common.discard}</button>
        <button type="button" className={styles.primary} disabled={!usable || disabled || loading} onClick={() => { if (original === null) setOriginal(text); onAccept(preview.translatedText); reset(); }}><Check size={16} aria-hidden="true" />{t.use}</button>
      </div>
    </>}
    {original !== null && <button type="button" disabled={disabled} onClick={() => { onAccept(original); setOriginal(null); reset(); }}>{t.restore}</button>}
  </section>;
}
