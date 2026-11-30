import React, { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Compass, Info, MessageSquare, Sparkles, Heart, BadgeEuro } from "lucide-react";
import { EXPERIENCE_TOPICS, getProviderExperienceReviews } from "../services/experienceReviews";
import { ReviewCard } from "./ReceivedReviews";
import RatingStars from "./RatingStars";
import styles from "../styles/ExperienceReviews.module.css";

const icons = [Sparkles, Heart, MessageSquare, BadgeEuro];
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
function Score({ value, large = false }) {
  return <div className={large ? styles.overall : styles.score}>
    <strong>{value === null ? "—" : value.toFixed(1)}</strong>
    {value !== null && <RatingStars value={value} className={styles.stars} />}
  </div>;
}

export default function ExperienceReviews({ userId }) {
  const [state, setState] = useState({ userId: null, loading: true, reviews: [] });
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setState({ userId, loading: true, reviews: [] }); setSelected(""); setPage(0);
    getProviderExperienceReviews(userId, controller.signal).then(reviews => {
      if (active) setState({ userId, loading: false, reviews });
    }).catch(() => {
      if (active) setState({ userId, loading: false, reviews: [], error: true });
    });
    return () => { active = false; controller.abort(); };
  }, [userId, retry]);
  if (state.userId !== userId || state.loading) return <p role="status">Loading experience reviews...</p>;
  if (state.error) return <div role="alert">Could not load your experience reviews. Please try again.
    <button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button></div>;
  const subjects = [...new Set(state.reviews.map(review => review.booking_id))];
  const reviews = state.reviews.filter(review => !selected || review.booking_id === selected);
  const count = reviews.length, pages = Math.ceil(count / 3);
  const visible = reviews.slice(page * 3, page * 3 + 3);
  return <section className={styles.experiences} aria-label="Experience ratings and feedback">
    <select aria-label="Filter by experience" value={selected} onChange={event => { setSelected(event.target.value); setPage(0); }}>
      <option value="">All experiences ({subjects.length})</option>
      {subjects.map(id => <option key={id} value={id}>Stay experience · {id}</option>)}
    </select>
    <div className={styles.summary}>
      <div className={styles.metric}><h3>Experience Rating <Info size={14} aria-hidden="true" /></h3>
        <Score large value={average(reviews.map(review => review.overall_rating))} /><small>({count} {count === 1 ? "review" : "reviews"})</small></div>
      {EXPERIENCE_TOPICS.map(([key, label], index) => {
        const Icon = icons[index];
        return <div key={key} className={styles.metric}><span className={styles.icon}><Icon size={25} aria-hidden="true" /></span>
          <div><h3>{label}</h3><Score value={average(reviews.map(review => review.category_ratings[key]).filter(Number.isFinite))} /></div></div>;
      })}
    </div>
    <h3 className={styles.heading}>Recent Guest Feedback</h3>
    {!count ? <p role="status">You haven’t received any published experience reviews yet.</p> : <>
      <div className={styles.tableHeader} aria-hidden="true"><span>Experience</span><span>Review</span><span>Category Ratings</span><span>Date</span><span>Action</span></div>
      {visible.map(review => <ReviewCard key={review.id} className={styles.row}>
        <div className={styles.subject}><span className={styles.thumbnail}><Compass size={28} aria-hidden="true" /></span>
          <strong>Stay experience <small>{review.booking_id}</small></strong></div>
        <div className={styles.feedback}><div className={styles.rating}><RatingStars value={review.overall_rating} size={14} className={styles.stars} />
          <strong>{review.overall_rating.toFixed(1)}</strong>{review.verified && <span className={styles.verified}><Check size={12} aria-hidden="true" />Verified participant</span>}</div>
          <h4>{review.title}</h4><p>{review.public_review}</p></div>
        <div className={styles.categories}>{EXPERIENCE_TOPICS.map(([key, label], index) => {
          const Icon = icons[index];
          return <div key={key}><span><Icon size={15} aria-hidden="true" />{label}</span><strong>{review.category_ratings[key]?.toFixed(1) ?? "—"}</strong></div>;
        })}</div>
        <time dateTime={new Date(review.created_at).toISOString()}>{new Date(review.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</time>
        <span className={styles.unavailable}>Reply unavailable</span>
      </ReviewCard>)}
      <footer className={styles.pagination}><span>Showing {page * 3 + 1}–{Math.min(page * 3 + 3, count)} of {count} experience reviews</span>
        <nav aria-label="Experience review pages"><button type="button" aria-label="Previous page" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
          {Array.from({ length: Math.min(5, pages) }, (_, index) => Math.max(0, Math.min(page - 2, pages - 5)) + index).map(index =>
            <button type="button" key={index} aria-label={`Page ${index + 1}`} aria-current={page === index ? "page" : undefined} onClick={() => setPage(index)}>{index + 1}</button>)}
          <button type="button" aria-label="Next page" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button></nav></footer>
    </>}
  </section>;
}
