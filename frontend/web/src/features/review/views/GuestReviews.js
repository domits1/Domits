import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  MessageSquare,
  Clock,
  Check,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Pencil,
  Trash2,
  CalendarDays,
  Star,
  Lightbulb,
} from "lucide-react";
import styles from "../styles/GuestReviews.module.css";
import { Auth } from "aws-amplify";

import { requestReview } from "../services/reviewAPI";

function ReviewCard({ review, isWritten, deletingId, onDelete, navigate }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const image = review.image_url || review.property_image_url || review.image;
  const rating = Number(review.overall_rating ?? review.rating);
  const hasRating = Number.isFinite(rating) && rating >= 1 && rating <= 5;
  return (
    <article key={review.id} className={styles.card}>
      <div className={styles.cardBody}>
        <div className={styles.thumbnail}>
          {image && !imageFailed ? <img src={image} alt="" onError={() => setImageFailed(true)} /> : <ImageIcon size={40} aria-hidden="true" />}
        </div>
        <div className={styles.cardDetails}>
          <div className={styles.cardTop}>
            <span className={styles.badge}>{isWritten ? "Written by you" : "From your host"}</span>
          </div>
          <h3>{review.title || review.property_title || "Stay review"}</h3>
          {hasRating && (
            <span className={styles.rating} aria-label={`${rating} out of 5 stars`}>
              <span className={styles.stars} aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <Star key={index} size={23} fill={index < Math.round(rating) ? "currentColor" : "none"} />)}</span>
              <strong>{rating}</strong>
            </span>
          )}
          <p className={styles.content}>{review.content || review.public_review || "No written feedback provided."}</p>
        </div>
        {isWritten && <button type="button" className={styles.more} aria-label="Review actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal size={25} /></button>}
      </div>
      <footer className={styles.cardFooter}>
        <span className={styles.date}>
          <CalendarDays size={21} aria-hidden="true" />{" "}
          {review.date ? new Date(review.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Date unavailable"}
        </span>
        {isWritten && menuOpen && (
          <div className={styles.actions}>
            {review.can_edit && Date.now() < review.edit_expires_at && (
              <button type="button" onClick={() => navigate(`/review?reviewId=${encodeURIComponent(review.id)}`)}>
                <Pencil size={14} aria-hidden="true" /> Edit review
              </button>
            )}
            <button
              type="button"
              className={styles.delete}
              disabled={deletingId === review.id}
              onClick={() => onDelete(review)}
              aria-label="Delete review">
              <Trash2 size={14} aria-hidden="true" /> {deletingId === review.id ? "Deleting…" : "Delete"}
            </button>
          </div>
        )}
      </footer>
    </article>
  );
}

function ReviewList({ loading, visibleReviews, isWritten, deletingId, asyncDeleteReview, navigate }) {
  if (loading)
    return (
      <output className={styles.loading}>
        <span className={styles.loader} aria-hidden="true" /> Loading your reviews...
      </output>
    );
  if (!visibleReviews.length)
    return (
      <div className={styles.empty}>
        <span className={styles.emptyIcon}>
          <MessageSquare size={28} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <h3>{isWritten ? "Your story starts with a stay" : "A fresh start for feedback"}</h3>
        <p>
          {isWritten
            ? "You haven't written any reviews yet. After your next stay, share the details that made it memorable."
            : "You haven't received any reviews yet. Feedback from your hosts will appear here."}
        </p>
      </div>
    );
  return (
    <div className={styles.cards}>
      {visibleReviews.map((review) => (
        <ReviewCard
          key={review.id}
          review={review}
          isWritten={isWritten}
          deletingId={deletingId}
          onDelete={asyncDeleteReview}
          navigate={navigate}
        />
      ))}
    </div>
  );
}

function GuestReviews() {
  const [activeTab, setActiveTab] = useState("written");
  const [page, setPage] = useState(1);
  const [deletingId, setDeletingId] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [receivedReviews, setReceivedReviews] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoading2, setIsLoading2] = useState(true);
  const [userId, setUserId] = useState(null);
  const [writtenError, setWrittenError] = useState("");
  const [receivedError, setReceivedError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [writtenAttempt, setWrittenAttempt] = useState(0);
  const [receivedAttempt, setReceivedAttempt] = useState(0);
  const navigate = useNavigate();

  // Get user once & redirect if not logged in
  useEffect(() => {
    (async () => {
      try {
        const userInfo = await Auth.currentUserInfo();
        const sub = userInfo?.attributes?.sub;
        if (sub) setUserId(sub);
        else navigate("/login");
      } catch (err) {
        console.error("Auth/currentUserInfo error:", err);
        navigate("/login");
      }
    })();
  }, [navigate]);

  useEffect(() => {
    if (!userId) return;

    const retrieveReviews = async () => {
      setIsLoading(true);
      setWrittenError("");
      try {
        const res = await requestReview("GET", { scope: "written" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error("Invalid reviews response");
        setReviews(data);
      } catch (e) {
        setWrittenError("Could not load your reviews. Please try again.");
        setReviews([]);
      } finally {
        setIsLoading(false);
      }
    };

    retrieveReviews();
  }, [userId, writtenAttempt]);

  useEffect(() => {
    if (!userId) return;

    const retrieveReceivedReviews = async () => {
      setIsLoading2(true);
      setReceivedError("");
      try {
        const res = await requestReview("GET", { scope: "received" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error("Invalid reviews response");
        setReceivedReviews(data);
      } catch (e) {
        setReceivedError("Could not load received reviews. Please try again.");
        setReceivedReviews([]);
      } finally {
        setIsLoading2(false);
      }
    };

    retrieveReceivedReviews();
  }, [userId, receivedAttempt]);

  const asyncDeleteReview = async (review) => {
    if (!window.confirm("Are you sure you want to delete this review?")) return;

    const reviewId = review.id;

    setDeletingId(reviewId);
    setDeleteError("");
    try {
      const res = await requestReview("DELETE", { reviewId });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
    } catch (e) {
      setDeleteError("Could not delete your review. Please try again.");
    } finally {
      setDeletingId(null);
    }
  };

  const isWritten = activeTab === "written";
  const allReviews = isWritten ? reviews : receivedReviews;
  const pageCount = Math.max(1, Math.ceil(allReviews.length / 5));
  const currentPage = Math.min(page, pageCount);
  const visibleReviews = allReviews.slice((currentPage - 1) * 5, currentPage * 5);
  const loading = isWritten ? isLoading : isLoading2;
  const loadError = isWritten ? writtenError : receivedError;
  const reviewError = loadError || (isWritten ? deleteError : "");
  const selectTab = (tab) => { setActiveTab(tab); setPage(1); };
  const handleTabKeyDown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    let tab = isWritten ? "received" : "written";
    if (event.key === "Home") tab = "written";
    if (event.key === "End") tab = "received";
    selectTab(tab);
    document.getElementById(`review-tab-${tab}`).focus();
  };

  return (
    <main className={`page-body ${styles.page}`}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>YOUR EXPERIENCES</span>
          <h1>Review history</h1>
          <p>A little reflection on the places you have been.</p>
        </div>
        <span className={styles.headerIcon}>
          <MessageSquare size={25} aria-hidden="true" />
        </span>
      </header>

      <div className={styles.summary}>
        {[
          { label: "Reviews written", value: reviews.length, busy: isLoading, Icon: MessageSquare },
          { label: "Reviews received", value: receivedReviews.length, busy: isLoading2, Icon: Clock },
        ].map(({ label, value, busy, Icon }) => (
          <div className={styles.stat} key={label}>
            <span className={styles.statIcon}>
              <Icon size={29} aria-hidden="true" />
            </span>
            <div>
              <strong>{busy ? "..." : value}</strong>
              <span>{label}</span>
            </div>
          </div>
        ))}
      </div>

      <div className={styles.layout}>
        <section className={styles.history} aria-label="Review history">
          <div className={styles.tabs} role="tablist" aria-label="Review type">
            <button
              type="button"
              role="tab"
              id="review-tab-written"
              aria-controls="review-panel"
              aria-selected={isWritten}
              tabIndex={isWritten ? 0 : -1}
              onKeyDown={handleTabKeyDown}
              className={isWritten ? styles.active : ""}
              onClick={() => selectTab("written")}>
              My reviews <span>{isLoading ? "..." : reviews.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              id="review-tab-received"
              aria-controls="review-panel"
              aria-selected={!isWritten}
              tabIndex={isWritten ? -1 : 0}
              onKeyDown={handleTabKeyDown}
              className={!isWritten ? styles.active : ""}
              onClick={() => selectTab("received")}>
              Received reviews <span>{isLoading2 ? "..." : receivedReviews.length}</span>
            </button>
          </div>

          <div className={styles.sectionHeading}>
            <h2>{isWritten ? "Your shared experiences" : "What hosts shared"}</h2>
            <p>
              {isWritten
                ? "Your thoughts help others find their next great experience."
                : "Feedback from the people who welcomed you."}
            </p>
          </div>

          <div id="review-panel" role="tabpanel" aria-labelledby={`review-tab-${activeTab}`} tabIndex={0} aria-busy={loading}>
            {reviewError && <div className={styles.error} role="alert">
              {reviewError}
              {loadError && <button type="button" onClick={() => isWritten ? setWrittenAttempt((attempt) => attempt + 1) : setReceivedAttempt((attempt) => attempt + 1)}>Try again</button>}
            </div>}
            {!loadError && <ReviewList
              loading={loading}
              visibleReviews={visibleReviews}
              isWritten={isWritten}
              deletingId={deletingId}
              asyncDeleteReview={asyncDeleteReview}
              navigate={navigate}
            />}
          </div>
          {!loading && allReviews.length > 0 && <div className={styles.pagination}>
            <span>Showing {(currentPage - 1) * 5 + 1}–{Math.min(currentPage * 5, allReviews.length)} of {allReviews.length} experience review{allReviews.length === 1 ? "" : "s"}</span>
            <nav aria-label="Review pages">
              <button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={22} /></button>
              {Array.from({ length: pageCount }, (_, index) => <button type="button" key={index} aria-current={currentPage === index + 1 ? "page" : undefined} onClick={() => setPage(index + 1)}>{index + 1}</button>)}
              <button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={22} /></button>
            </nav>
          </div>}
        </section>

        <aside className={styles.aside}>
          <span className={styles.tipIcon}>
            <Lightbulb size={32} aria-hidden="true" />
          </span>
          <h2>
            Small details.
            <br />
            Better experiences.
          </h2>
          <p>A thoughtful review makes a difference for hosts and for fellow travelers.</p>
          <div className={styles.tip}><Check size={25} aria-hidden="true" />
            <strong>Keep it personal</strong>
            <p>Share what stood out, from a warm welcome to a favorite activity.</p>
          </div>
          <div className={styles.tip}><Check size={25} aria-hidden="true" />
            <strong>Keep it helpful</strong>
            <p>Honest, specific feedback helps others know what to expect.</p>
          </div>
          <div className={styles.tip}><Check size={25} aria-hidden="true" /><strong>Be respectful</strong><p>Share your experience kindly and constructively.</p></div>
        </aside>
      </div>
    </main>
  );
}

export default GuestReviews;
