import React, { useContext, useEffect, useRef, useState } from "react";
import { Sparkles, Info, Heart, RotateCw, X, Check, Send, MessageCircle, LoaderCircle } from "lucide-react";
import { LanguageContext } from "../../../context/LanguageContext";
import { hostResponseAI } from "../translations/hostResponseAI";
import { saveHostResponse, saveHostResponseDraft, deleteHostResponse, generateHostResponseSuggestion } from "../services/reviewAPI";
import ResponseTranslation from "./ResponseTranslation";
import styles from "../styles/HostResponse.module.css";

const ALLOWED_CONTROL_CODES = new Set([9, 10, 13]);
const LAST_C0_CONTROL_CODE = 31;
const DELETE_CONTROL_CODE = 127;
const isUnsupportedControlCode = (code) =>
  (code <= LAST_C0_CONTROL_CODE && !ALLOWED_CONTROL_CODES.has(code)) || code === DELETE_CONTROL_CODE;
const hasUnsupportedControlCharacter = (text) =>
  Array.from(text).some((character) => isUnsupportedControlCode(character.charCodeAt(0)));

export default function HostResponseForm(props) {
  return <ResponseEditor key={props.review.id} {...props} />;
}
function ResponseEditor({ review, onResponseChange }) {
  const { language } = useContext(LanguageContext);
  const t = hostResponseAI[language] || hostResponseAI.en;
  const request = useRef(null);
  const editor = useRef(null);
  const [tone, setTone] = useState("professional");
  const [suggestion, setSuggestion] = useState("");
  const [generating, setGenerating] = useState(false);
  const [aiError, setAIError] = useState("");
  const [replace, setReplace] = useState(false);
  const keep = useRef(null);
  useEffect(() => { if (replace) keep.current?.focus(); }, [replace]);
  const cancelAI = () => { if (request.current) { clearTimeout(request.current.timer); request.current.controller.abort(); request.current = null; } };
  useEffect(() => {
    const reset = () => { cancelAI(); setGenerating(false); setSuggestion(""); setAIError(""); setReplace(false); };
    window.addEventListener("authChanged", reset);
    return () => { window.removeEventListener("authChanged", reset); cancelAI(); };
  }, []);
  const clearAI = () => { cancelAI(); setGenerating(false); setSuggestion(""); setAIError(""); setReplace(false); };
  const generate = async () => {
    if (request.current || busy || confirmDelete) return;
    const job = { controller: new AbortController() };
    request.current = job; setGenerating(true); setAIError(""); setReplace(false);
    job.timer = setTimeout(() => { if (request.current === job) { cancelAI(); setGenerating(false); setAIError("timeout"); } }, 15000);
    try {
      const text = await generateHostResponseSuggestion(review.id, tone, job.controller.signal);
      if (request.current === job && !job.controller.signal.aborted) setSuggestion(text);
    } catch (cause) {
      if (request.current === job && !job.controller.signal.aborted) setAIError(
        ({ 400: "unsuitable", 401: "denied", 403: "denied", 404: "denied", 429: "limited", 503: "unavailable", 504: "timeout" })[cause?.status] || "failed");
    } finally { clearTimeout(job.timer); if (request.current === job) { request.current = null; setGenerating(false); } }
  };
  const accept = () => { setMessage(suggestion); clearAI(); editor.current?.focus(); };
  const initialResponse =
    review.response?.status === "deleted" || review.response?.deletedAt != null ? null : review.response;
  const [response, setResponse] = useState(initialResponse);
  const [message, setMessage] = useState(initialResponse?.message || "");
  const [editing, setEditing] = useState(!initialResponse || initialResponse.status === "draft");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const published = Boolean(response && response.status !== "draft");
  const normalizedMessage = message.replace(/\r\n?/g, "\n").trim();
  const validMessage =
    normalizedMessage.length > 0 && normalizedMessage.length <= 500 && !hasUnsupportedControlCharacter(message);
  const changed = normalizedMessage !== (response?.message || "").replace(/\r\n?/g, "\n").trim();
  const canPublish = !busy && !confirmDelete && editing && validMessage && (!published || changed);
  const canDelete = Boolean(response) && !busy;
  const submit = async (event, draft = false) => {
    event.preventDefault();
    if (!canPublish) return;
    const text = normalizedMessage;
    clearAI();
    setBusy(true);
    setError("");
    try {
      const saved = await (draft ? saveHostResponseDraft : saveHostResponse)(review.id, text);
      setResponse(saved);
      setMessage(saved.message);
      setEditing(draft);
      onResponseChange?.(saved);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "Could not save your response. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!canDelete || !confirmDelete) return;
    setBusy(true);
    setError("");
    try {
      await deleteHostResponse(review.id);
      setResponse(null);
      clearAI();
      onResponseChange?.(null);
      setMessage("");
      setEditing(true);
      setConfirmDelete(false);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message ? cause.message : "Could not delete your response. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };
  const publishedDate = response?.publishedAt ? new Date(Number(response.publishedAt)) : null;
  return (
    <section className={styles.response} aria-label="Your response">
      <header className={styles.heading}>
        <MessageCircle size={21} color="#009b13" aria-hidden="true" /><h3>{t.heading}</h3>
        {response && <span className={styles.badge}>{published ? "Published" : "Draft"}</span>}
        {publishedDate && Number.isFinite(publishedDate.getTime()) && (
          <small>Published {publishedDate.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</small>
        )}
      </header>
      <form className={styles.surface} onSubmit={submit} noValidate aria-busy={busy}>
        {editing && <div className={styles.ai}>
          <div className={styles.aiControls}>
            <h4><Sparkles size={16} color="#e4ac00" aria-hidden="true" />{t.title}<Info size={14} aria-label={t.info} role="img"><title>{t.info}</title></Info></h4>
            <div className={styles.toneRow}>
              <label htmlFor={`tone-${review.id}`}>{t.tone}</label>
              <span className={styles.toneSelect}><Heart size={16} aria-hidden="true" /><select id={`tone-${review.id}`} value={tone} disabled={generating || busy || confirmDelete} onChange={event => setTone(event.target.value)}>
                {["professional", "friendly", "appreciative", "apologetic"].map((value, index) => <option key={value} value={value}>{t.tones[index]}</option>)}
              </select></span>
              <button type="button" className={styles.primary} onClick={generate} disabled={generating || busy || confirmDelete}>
                {generating ? <LoaderCircle className={styles.spinner} size={16} aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}{generating ? t.generating : t.generate}
              </button>
            </div>
          </div>
          {generating && <span role="status" className={styles.aiStatus}>{t.generating}</span>}
          {aiError && <div className={styles.error} role="alert">{t[aiError]} <button type="button" onClick={generate} disabled={generating || busy}>{t.retry}</button></div>}
          {suggestion && <div className={styles.preview}>
            <div className={styles.suggestion}><strong><Sparkles size={14} aria-hidden="true" />{t.suggestion}</strong><p role="status" aria-label={t.suggestion}>{suggestion}</p></div>
            <div className={styles.aiActions}>
              <button type="button" onClick={generate} disabled={generating || busy || confirmDelete}><RotateCw size={14} aria-hidden="true" />{t.regenerate}</button>
              <button type="button" onClick={() => { clearAI(); editor.current?.focus(); }} disabled={busy}><X size={14} aria-hidden="true" />{t.discard}</button>
              <button type="button" className={styles.primary} disabled={generating || busy || confirmDelete} onClick={() => message.trim() ? setReplace(true) : accept()}><Check size={14} aria-hidden="true" />{t.use}</button>
            </div>
            {replace && <div role="group" aria-labelledby={`replace-${review.id}`} className={styles.confirm} onKeyDown={event => { if (event.key === "Escape") { setReplace(false); editor.current?.focus(); } }}>
              <strong id={`replace-${review.id}`}>{t.replace}</strong><p>{t.replaceText}</p>
              <div className={styles.aiActions}><button type="button" ref={keep} onClick={() => { setReplace(false); editor.current?.focus(); }}>{t.keep}</button><button type="button" className={styles.primary} onClick={accept}>{t.confirm}</button></div>
            </div>}
          </div>}
        </div>}
        {editing && <ResponseTranslation reviewId={review.id} text={message} valid={validMessage} disabled={busy || generating || confirmDelete} onAccept={text => { clearAI(); setMessage(text); editor.current?.focus(); }} />}
        {editing ? (
          <>
            <label className={styles.label} htmlFor={`response-${review.id}`}>
              Your response
            </label>
            <textarea
              ref={editor}
              id={`response-${review.id}`}
              value={message}
              maxLength={500}
              rows={3}
              placeholder={t.placeholder}
              required
              disabled={busy}
              aria-invalid={Boolean(error)}
              aria-describedby={`response-help-${review.id}`}
              onChange={(event) => {
                setMessage(event.target.value);
                setError("");
              }}
            />
            <p className={styles.count} id={`response-help-${review.id}`}>
              {message.length}/500 characters. Your response will be public.
            </p>
          </>
        ) : (
          <aside aria-label="Host response" className={styles.message}>
            {response?.message}
          </aside>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {confirmDelete ? (
          <div className={styles.confirm}>
            <p>Delete this response? It will no longer appear on the review.</p>
            <div className={styles.actions}>
              <button type="button" className={styles.danger} disabled={!canDelete} onClick={remove}>
                {busy ? "Deleting..." : "Confirm delete"}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>
                Keep response
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            {response && <><button
              type="button"
              className={styles.danger}
              disabled={!canDelete}
              onClick={() => setConfirmDelete(true)}>
              Delete Response
            </button>
            <button
              type="button"
              disabled={busy || !response || editing}
              onClick={() => {
                setEditing(true);
                setError("");
              }}>
              Edit
            </button></>}
            {response && editing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMessage(response.message);
                  setEditing(false);
                  clearAI();
                  setError("");
                }}>
                Cancel
              </button>
            )}
            {!published && editing && <>
              {response?.status === "draft" && !changed && <span className={styles.saved} role="status"><Check size={16} aria-hidden="true" />{t.saved}</span>}
              <button type="button" disabled={!canPublish || !changed} onClick={event => submit(event, true)}>{t.draft}</button>
            </>}
            <button type="submit" className={styles.publish} disabled={!canPublish}>
              <Send size={16} aria-hidden="true" />{t.publish}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
