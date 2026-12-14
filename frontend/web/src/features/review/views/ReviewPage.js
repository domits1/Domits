import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Auth } from "aws-amplify";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Pages from "../../guestdashboard/Pages";
import { ArrowLeft, MessageSquare, ShieldCheck, Lightbulb, LockKeyhole, House } from "lucide-react";
import styles from "../styles/ReviewPage.module.css";
import { createReview, getEditableReview, updateReview, publishReview, getActiveReviewCategories, getBookingReview } from "../services/reviewAPI";
import { buildPropertySummary } from "../../guestdashboard/services/propertySummaryService";
import { getGuestBookings } from "../../guestdashboard/services/bookingAPI";
import {
  getArrivalDate, getDepartureDate, getPropertyId, normalizeImageUrl,
  canLeaveReview,
  getCanonicalBookingId,
  normalizeGuestBookingsResponse,
} from "../../guestdashboard/utils/guestDashboardUtils";

const RATING_LABELS = {
  1: "Horrible",
  2: "Could be better",
  3: "It was okay",
  4: "Decent",
  5: "Amazing",
};

const INITIAL_FORM = {
  rating: "",
  title: "",
  publicReview: "",
  privateFeedback: "",
  domitsPrivateFeedback: "",
};

// Retain the existing nonblank requirement and 500-character limit.
const REVIEW_MIN_LENGTH = 1;
const REVIEW_MAX_LENGTH = 500;
// eslint-disable-next-line no-control-regex -- Deliberately reject controls while allowing tabs and line breaks.
const INVALID_TEXT_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const normalizeReviewText = value => value.replace(/\r\n?/g, "\n").trim();

const validateWrittenReview = value => {
  const text = normalizeReviewText(value);
  if (text.length < REVIEW_MIN_LENGTH) return "Please describe your stay before submitting your review.";
  if (text.length > REVIEW_MAX_LENGTH) return `Your written review must be ${REVIEW_MAX_LENGTH} characters or fewer.`;
  if (INVALID_TEXT_CONTROLS.test(value)) return "Please remove unsupported control characters from your review.";
  return "";
};

const validateDomitsFeedback = value => {
  if (INVALID_TEXT_CONTROLS.test(value)) {
    return "Please remove unsupported control characters from your Domits feedback.";
  }
  if (normalizeReviewText(value).length > REVIEW_MAX_LENGTH) {
    return `Domits feedback must be ${REVIEW_MAX_LENGTH} characters or fewer.`;
  }
  return "";
};

const validateReviewForm = ({ form, reviewId, categories, categoryRatings }) => {
  if (!/^[1-5]$/.test(form.rating)) {
    return { field: "rating", message: "Please select an overall experience rating from 1 to 5 stars.", selector: 'input[name="stars"]' };
  }
  if (!reviewId && (!form.title.trim() || form.title.trim().length > 120)) {
    return { field: "submit", message: "Please add a review title of up to 120 characters." };
  }
  const message = validateWrittenReview(form.publicReview);
  if (message) return { field: "review", message, selector: "#publicReview" };
  if (reviewId) return null;
  const feedbackError = validateDomitsFeedback(form.domitsPrivateFeedback);
  if (feedbackError) return { field: "domitsFeedback", message: feedbackError, selector: "#domitsPrivateFeedback" };
  const missing = categories.find(category => ![1, 2, 3, 4, 5].includes(categoryRatings[category.key]));
  if (missing) return { field: "category", message: "Please rate every category before submitting your review.", selector: `input[name="category-${missing.key}"]` };
  return null;
};

const ReviewStayCard = ({ stay, propertyTitle, bookingId }) => {
  const stayHostName = stay?.hostName || stay?.hostname;
  const stayTitle = [stay?.title, stay?.Title, stay?.property?.title, stay?.property?.name, propertyTitle].find(Boolean);
  const propertyId = getPropertyId(stay);
  const propertyUrl = propertyId ? `/listingdetails?ID=${encodeURIComponent(propertyId)}` : "";
  const stayPicture = normalizeImageUrl(stay?.propertyImage || stay?.image);
  const stayCity = stay?.city || stay?.location?.city;
  const stayPictureContent = stayPicture ? <img src={stayPicture} alt={stayTitle} /> : <House size={38} aria-hidden="true" />;

  return (<section className={styles.stayCard} aria-label="Your reservation">
        {propertyUrl ? <Link className={styles.stayImage} to={propertyUrl} aria-label={`View ${stayTitle}`}>{stayPictureContent}</Link> : <div className={styles.stayImage}>{stayPictureContent}</div>}
        <div className={styles.stayDetails}><h2>{propertyUrl ? <Link className={styles.propertyTitleLink} to={propertyUrl}>{stayTitle}</Link> : stayTitle}</h2>
          {stayCity && <p>{stayCity}{stay.country ? `, ${stay.country}` : ""}</p>}
          <span className={styles.verified}><ShieldCheck size={14} aria-hidden="true" /> Verified stay</span>
          <p>{[getArrivalDate(stay), getDepartureDate(stay)].filter(Boolean).map(date => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })).join(" – ")} <span> | Reservation #{bookingId}</span></p>
        </div>
        <div className={styles.stayHost}>{stayHostName && <p>Hosted by<br />{stayHostName}</p>}
        </div>
      </section>);
};

const ReviewFormContent = ({
  navigate, reviewId, stay, propertyTitle, bookingId, handleSubmit, isSubmitting, displayedRating, setHoveredRating, renderRatingInput, ratingError, categories, hoveredCategories, setHoveredCategories, categoryRatings, setCategoryRatings, setCategoryError, categoryError, form, updateField, reviewError, domitsFeedbackError, submitError, submitLabel
}) => {
  return (
    <main className={`${styles.main} ${styles.publicationPage}`}>
      <button className={styles.backLink} type="button" onClick={() => navigate("/guestdashboard/reviews")}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to review history
      </button>
      <header className={styles.pageHeader}>
        <div><span className={styles.eyebrow}>YOUR EXPERIENCES</span>
        <h1>{reviewId ? "Edit review" : "Write a review"}</h1>
        <p>Submitted reviews cannot be edited while awaiting approval. Share the details of your stay and help future guests
          feel confident about their next booking.</p></div>

      </header>
      <div className={styles.formLayout}>
      <div className={styles.formColumn}>
      {!reviewId && <ReviewStayCard stay={stay} propertyTitle={propertyTitle} bookingId={bookingId} />}
      <form className={styles.reviewForm} onSubmit={handleSubmit} noValidate>

        <fieldset className={styles.rating} data-rating={displayedRating} disabled={isSubmitting}>
          <legend>Overall experience <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></legend>
          <div onMouseLeave={() => setHoveredRating(0)}>{[1, 2, 3, 4, 5].map(value => renderRatingInput(value))}</div>
          <p id="rating-description" aria-live="polite">
            {displayedRating ? `${displayedRating} out of 5 stars — ${RATING_LABELS[displayedRating]}` : "Select a rating"}
          </p>
          {ratingError && <p id="rating-error" role="alert">{ratingError}</p>}
        </fieldset>
        {!reviewId && categories.length > 0 && <section className={styles.categories} aria-label="Category ratings (required)">
          <h2>Category ratings <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></h2>
          <div className={styles.categoryGrid}>{categories.map(({ key, label }) => <fieldset key={key} className={styles.category} disabled={isSubmitting}>
            <legend>{label}</legend><div onMouseLeave={() => setHoveredCategories(current => ({ ...current, [key]: 0 }))}>{[1, 2, 3, 4, 5].map(value => <label key={value} onMouseEnter={() => !isSubmitting && setHoveredCategories(current => ({ ...current, [key]: value }))}>
              <input type="radio" name={`category-${key}`} aria-label={`${label}: ${value} stars`} required aria-describedby={categoryError ? "category-error" : undefined} checked={categoryRatings[key] === value} onChange={() => { setCategoryRatings(current => ({ ...current, [key]: value })); setCategoryError(""); }} />
              <span data-filled={value <= (hoveredCategories[key] || categoryRatings[key] || 0)} aria-hidden="true">{value <= (hoveredCategories[key] || categoryRatings[key] || 0) ? "★" : "☆"}</span>
            </label>)}</div>
          </fieldset>)}</div>
          {categoryError && <p id="category-error" role="alert">{categoryError}</p>}
        </section>}
        {!reviewId && <section className={styles.content}>
          <label htmlFor="title">Review title <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></label>
          <input id="title" value={form.title} onChange={updateField("title")}
            maxLength={120} placeholder="Give your stay a short headline" disabled={isSubmitting} required />
          <p className={styles.characterCount}>{form.title.length}/120 characters</p>
        </section>}
        <section className={styles.content}>
          <label htmlFor="publicReview">Written review <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></label>
          <p id="publicReview-help" className={styles.srOnly}>
            Describe your stay in your own words, including anything you liked or disliked.
            Use up to {REVIEW_MAX_LENGTH} characters.
          </p>
          <textarea
            id="publicReview"
            className={styles.textarea}
            value={form.publicReview}
            onChange={updateField("publicReview")}
            placeholder="What would you like future guests to know about your stay?"
            required
            minLength={REVIEW_MIN_LENGTH}
            maxLength={REVIEW_MAX_LENGTH}
            rows={2}
            aria-invalid={Boolean(reviewError)}
            aria-describedby={`publicReview-help publicReview-count${reviewError ? " publicReview-error" : ""}`}
            disabled={isSubmitting}
          />
          <p id="publicReview-count" className={styles.characterCount}>{form.publicReview.length}/{REVIEW_MAX_LENGTH} characters</p>
          {reviewError && <p id="publicReview-error" role="alert">{reviewError}</p>}
        </section>

        {!reviewId && <section className={styles.content}>
          <label htmlFor="privateFeedback">Private feedback for your host (optional)</label>
          <textarea
            id="privateFeedback"
            className={styles.textarea}
            value={form.privateFeedback}
            onChange={updateField("privateFeedback")}
            placeholder="Optional feedback for the host..."
            maxLength={500}
            disabled={isSubmitting}
          />
          <p className={styles.characterCount}>{form.privateFeedback.length}/500 characters</p>
        </section>}

        {!reviewId && <section className={styles.content}>
          <label htmlFor="domitsPrivateFeedback">Private Feedback to Domits</label>
          <p id="domitsFeedback-help">
            Optional. Share concerns, suggestions, or experiences about your booking,
            property, or the platform. Only accessible to you and authorized Domits staff.
            This feedback will not be shared with your Host or published.
          </p>
          <textarea
            id="domitsPrivateFeedback"
            className={styles.textarea}
            value={form.domitsPrivateFeedback}
            onChange={updateField("domitsPrivateFeedback")}
            placeholder="What would you like Domits to know?"
            maxLength={REVIEW_MAX_LENGTH}
            rows={3}
            disabled={isSubmitting}
            aria-invalid={Boolean(domitsFeedbackError)}
            aria-describedby={`domitsFeedback-help domitsFeedback-count${domitsFeedbackError ? " domitsFeedback-error" : ""}`}
          />
          <p id="domitsFeedback-count" className={styles.characterCount}>
            {normalizeReviewText(form.domitsPrivateFeedback).length}/{REVIEW_MAX_LENGTH} characters
          </p>
          {domitsFeedbackError && <p id="domitsFeedback-error" role="alert">{domitsFeedbackError}</p>}
        </section>}

        {submitError && <p role="alert">{submitError}</p>}

        <div className={styles.buttonBox}>
          <button type="button" onClick={() => navigate(-1)} disabled={isSubmitting}>
            Cancel
          </button>
          <button
            type="submit"
            className={!form.rating || (!reviewId && !form.title.trim()) || !form.publicReview.trim() ? styles.disabled : ""}
            disabled={isSubmitting}>
            {submitLabel}
          </button>
        </div>
      </form>
      </div>
      <aside className={styles.guidance} aria-label="Review writing tips">
        <span className={styles.tipIcon}><Lightbulb size={22} aria-hidden="true" /></span>
        <h2>Small details.<br />Better stays.</h2>
        <p>Your perspective helps hosts improve and fellow travellers feel at home.</p>
        <div className={styles.tip}><span className={styles.tipIcon}><MessageSquare aria-hidden="true" /></span><div><h3>Keep it personal</h3><p>Share what stood out, from a warm welcome to a favourite corner.</p></div></div>
        <div className={styles.tip}><span className={styles.tipIcon}><ShieldCheck aria-hidden="true" /></span><div><h3>Keep it helpful</h3><p>Describe your experience honestly, including what could be better.</p></div></div>
        <div className={styles.tip}><span className={styles.tipIcon}><LockKeyhole aria-hidden="true" /></span><div><h3>Keep some things private</h3><p>Use Host feedback for notes to your Host, or Private Feedback to Domits for concerns intended for authorized Domits staff.</p></div></div>
        <p className={styles.guidanceFooter}>Every experience has a story.</p>
      </aside>
      </div>
    </main>
  );
};

const PublicationRetryCard = ({ isSubmitting, submitError, onRetry }) => {
  return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <section className={styles.statusCard} aria-busy={isSubmitting}>
          <span className={styles.eyebrow}>YOUR EXPERIENCE</span>
          <h1>{isSubmitting ? "Publishing your review" : "Your review is saved"}</h1>
          <output className={styles.statusMessage}>{isSubmitting ? "Sending your experience for approval."
            : "Submission has not completed yet. Retry to send your saved review for approval."}</output>
          {submitError && <p role="alert">{submitError}</p>}
          <button type="button" disabled={isSubmitting}
            onClick={onRetry}>
            {isSubmitting ? "Publishing..." : "Retry publication"}
          </button>
        </section>
      </main>
    );
};

const ReviewForm = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  // Keep existing emailed/bookmarked reservation links working during the URL transition.
  const bookingId = searchParams.get("bookingId") ?? searchParams.get("reservationId") ?? "";
  const reviewId = searchParams.get("reviewId") || "";
  const targetId = reviewId || bookingId;
  const submissionGeneration = useRef(0);
  const [editingReview, setEditingReview] = useState(null);
  const [stay, setStay] = useState(null);
  const [categories, setCategories] = useState([]);
  const [categoryRatings, setCategoryRatings] = useState({});
  const [hoveredCategories, setHoveredCategories] = useState({});
  const [categoryError, setCategoryError] = useState("");

  const propertyTitle = location.state?.propertyTitle || "your stay";

  const [form, setForm] = useState(INITIAL_FORM);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [pendingPublicationId, setPendingPublicationId] = useState("");
  const [checkedBookingId, setCheckedBookingId] = useState("");
  const [eligibilityError, setEligibilityError] = useState("");
  const [ratingError, setRatingError] = useState("");
  const [hoveredRating, setHoveredRating] = useState(0);
  const displayedRating = hoveredRating || Number(form.rating);
  const [reviewError, setReviewError] = useState("");
  const [domitsFeedbackError, setDomitsFeedbackError] = useState("");

  const restoreSavedReview = useCallback(review => {
    if (review.status === "DRAFT") {
      setPendingPublicationId(review.id);
    } else if (["PENDING_APPROVAL", "APPROVED", "PUBLISHED"].includes(review.status)) {
      setAwaitingApproval(review.status !== "PUBLISHED");
      setIsSubmitted(true);
    } else {
      setEligibilityError("This reservation already has a review. Check your review history for its status.");
    }
  }, []);


  useEffect(() => {
    let active = true;
    submissionGeneration.current += 1;

    setIsCheckingSession(true);
    setEligibilityError("");
    setIsSubmitted(false);
    setIsSubmitting(false);
    setAwaitingApproval(false);
    setPendingPublicationId("");
    setSubmitError("");
    setForm(INITIAL_FORM);
    setEditingReview(null);
    setStay(null);
    setCategoryRatings({});
    setCategories([]);
    setHoveredCategories({});
    setCategoryError("");
    setRatingError("");
    setHoveredRating(0);
    setReviewError("");
    setDomitsFeedbackError("");

    const enrichStay = booking => {
      const propertyId = getPropertyId(booking);
      if (!propertyId) return;
      // Reservation responses may only include the property ID, so resolve the listing title.
      void buildPropertySummary(propertyId).then(summary => {
        if (active) setStay(current => ({
          ...current,
          title: summary.title,
          propertyImage: summary.imageUrl || current?.propertyImage,
          city: summary.city || current?.city,
          country: summary.country || current?.country,
          hostName: summary.hostName || current?.hostName,
          propertyId,
        }));
      }).catch(() => {});
    };

    const loadBookingReview = async guestId => {
      const response = await getGuestBookings(guestId);
      if (!active) return;
      const booking = normalizeGuestBookingsResponse(response).find(
        item => String(getCanonicalBookingId(item)) === bookingId &&
          String(item.guestid ?? item.guestId) === String(guestId)
      );
      setStay(booking || null);
      if (!booking || !canLeaveReview(booking)) {
        setEligibilityError("You can only review your own completed reservations.");
        return;
      }
      const existingReview = await getBookingReview(bookingId);
      if (!active) return;
      if (existingReview) {
        restoreSavedReview(existingReview);
        return;
      }
      const activeCategories = await getActiveReviewCategories();
      if (!active) return;
      setCategories(activeCategories);
      enrichStay(booking);
    };

    const checkEligibility = async () => {
      try {
        const user = await Auth.currentUserInfo().catch(() => null);
        if (!active) return;

        const guestId = user?.attributes?.sub;
        if (!guestId) {
          setEligibilityError("Please log in before leaving a review.");
          navigate("/login", { replace: true, state: { returnTo: `${location.pathname}${location.search}` } });
          return;
        }


        if (reviewId) {
          const review = await getEditableReview(reviewId);
          if (!active) return;
          setEditingReview(review);
          setForm({ ...INITIAL_FORM, rating: String(review.overall_rating), publicReview: review.public_review || "" });
          return;
        }
        if (!bookingId) {

          setEligibilityError("Open a completed reservation first to leave a review.");
          return;
        }

        await loadBookingReview(guestId);
      } catch (error) {
        if (active) {
          setEligibilityError(reviewId ? error.message : "Could not verify this reservation. Please try again later.");
        }
      } finally {
        if (active) {

          setCheckedBookingId(targetId);

          setIsCheckingSession(false);
        }
      }
    };

    void checkEligibility();

    return () => {
      active = false;
      submissionGeneration.current += 1;
    };

  }, [navigate, bookingId, reviewId, targetId, location.pathname, location.search, restoreSavedReview]);


  const updateField = (field) => (event) => {
    const value = event.target.value;
    if (field === "rating") {
      if (!/^[1-5]$/.test(value)) return;
      setRatingError("");
    }
    setForm((current) => ({ ...current, [field]: value }));
    if (field === "publicReview") setReviewError("");
    if (field === "domitsPrivateFeedback") setDomitsFeedbackError("");
  };

  // Server writes may finish after navigation; only the current attempt may update this form.
  const publishSavedReview = async (id, generation = ++submissionGeneration.current) => {
    if (submissionGeneration.current !== generation) return;
    setIsSubmitting(true);
    setSubmitError("");
    try {
      const result = await publishReview(id);
      if (submissionGeneration.current !== generation) return;
      setAwaitingApproval(result.status !== "PUBLISHED");
      setPendingPublicationId("");
      setForm(INITIAL_FORM);
      setIsSubmitted(true);
    } catch (error) {
      if (submissionGeneration.current === generation) {
        setSubmitError(error.message || "Could not publish your saved review. Please try again.");
      }
    } finally {
      if (submissionGeneration.current === generation) setIsSubmitting(false);
    }
  };

  const createAndPublish = async (publicReview, generation) => {
    const draft = await createReview({
      bookingId,
      title: form.title.trim(),
      rating: Number(form.rating),
      publicReview,
      privateFeedback: form.privateFeedback.trim(),
      ...(normalizeReviewText(form.domitsPrivateFeedback) ? { domitsPrivateFeedback: normalizeReviewText(form.domitsPrivateFeedback) } : {}),
      ...(Object.keys(categoryRatings).length ? { categoryRatings } : {}),
    });
    if (submissionGeneration.current !== generation) return;
    if (typeof draft?.id !== "string" || !draft.id.trim()) {
      setEligibilityError("We could not confirm your saved review. Check your review history before submitting again.");
      return;
    }
    setPendingPublicationId(draft.id);
    await publishSavedReview(draft.id, generation);
  };


  const recoverSubmission = async (error, generation) => {
    if (submissionGeneration.current !== generation) return;
    if (!reviewId && error.status === 409) {
      try {
        const existing = await getBookingReview(bookingId);
        if (submissionGeneration.current !== generation) return;
        if (existing) { restoreSavedReview(existing); return; }
      } catch { /* Preserve the original submission error when recovery fails. */ }
    }
    if (submissionGeneration.current === generation) setSubmitError(error.message);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!targetId || checkedBookingId !== targetId || eligibilityError || (reviewId && !editingReview)) {
      setSubmitError("This review is unavailable.");
      return;
    }

    const validation = validateReviewForm({ form, reviewId, categories, categoryRatings });
    if (validation) {
      const setters = { domitsFeedback: setDomitsFeedbackError, rating: setRatingError, review: setReviewError, category: setCategoryError, submit: setSubmitError };
      setters[validation.field](validation.message);
      if (validation.selector) event.currentTarget.querySelector(validation.selector)?.focus();
      return;
    }
    const publicReview = normalizeReviewText(form.publicReview);

    const generation = ++submissionGeneration.current;
    setIsSubmitting(true);
    setSubmitError("");

    try {
      if (reviewId) {
        await updateReview({ reviewId, rating: Number(form.rating), publicReview, updatedAt: editingReview.updated_at });
      } else {
        await createAndPublish(publicReview, generation);
        return;
      }

      if (submissionGeneration.current !== generation) return;
      setForm(INITIAL_FORM);
      setIsSubmitted(true);
    } catch (error) {
      await recoverSubmission(error, generation);
    } finally {
      if (submissionGeneration.current === generation) setIsSubmitting(false);
    }
  };

  const renderRatingInput = (value) => (
    <label key={value} onMouseEnter={() => !isSubmitting && setHoveredRating(value)}>
      <input
        type="radio"
        name="stars"
        value={value}
        checked={form.rating === String(value)}
        onChange={updateField("rating")}
        disabled={isSubmitting}
        required
        aria-label={`${value} ${value === 1 ? "star" : "stars"}: ${RATING_LABELS[value]}`}
        aria-describedby={`rating-description${ratingError ? " rating-error" : ""}`}
      />
      <span className={styles.icon} data-filled={value <= displayedRating} aria-hidden="true">
        {value <= displayedRating ? "★" : "☆"}
      </span>
    </label>
  );


  const idleSubmitLabel = reviewId ? "Save changes" : "Submit review";
  const submitLabel = isSubmitting ? "Saving..." : idleSubmitLabel;

  if (isCheckingSession || checkedBookingId !== targetId) {

    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <h1>Loading review form...</h1>
      </main>
    );
  }


  if (eligibilityError || !targetId) {

    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <h1>Review unavailable</h1>
        <p role="alert">{eligibilityError}</p>
        <button type="button" onClick={() => navigate("/guestdashboard/bookings")}>
          Back to reservations
        </button>
      </main>
    );
  }

  if (pendingPublicationId) {
    return <PublicationRetryCard isSubmitting={isSubmitting} submitError={submitError}
      onRetry={() => publishSavedReview(pendingPublicationId)} />;
  }

  const successTitle = reviewId ? "Review updated" : "Your review is published";
  const successDescription = reviewId ? "Your changes have been saved as a draft for review."
    : "Your experience can now help future guests choose their next stay.";

  if (isSubmitted) {
    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <section className={styles.statusCard}>
          <span className={styles.eyebrow}>THANK YOU FOR SHARING</span>
          <h1>{awaitingApproval ? "Your review is awaiting approval" : successTitle}</h1>
          <output className={styles.statusMessage}>{awaitingApproval ? "Your review has been submitted and will appear after approval." : successDescription}</output>
          <button type="button" onClick={() => navigate("/guestdashboard/reviews")}>
            View my reviews
          </button>
        </section>
      </main>
    );
  }

  return <ReviewFormContent
    navigate={navigate}
    reviewId={reviewId}
    stay={stay}
    propertyTitle={propertyTitle}
    bookingId={bookingId}
    handleSubmit={handleSubmit}
    isSubmitting={isSubmitting}
    displayedRating={displayedRating}
    setHoveredRating={setHoveredRating}
    renderRatingInput={renderRatingInput}
    ratingError={ratingError}
    categories={categories}
    hoveredCategories={hoveredCategories}
    setHoveredCategories={setHoveredCategories}
    categoryRatings={categoryRatings}
    setCategoryRatings={setCategoryRatings}
    setCategoryError={setCategoryError}
    categoryError={categoryError}
    form={form}
    updateField={updateField}
    reviewError={reviewError}
    domitsFeedbackError={domitsFeedbackError}
    submitError={submitError}
    submitLabel={submitLabel}
  />;
};

export default function ReviewPage() {
  return <div className={`main-dashboard-guest ${styles.reviewDashboard}`}>
    <div className="main-dashboard-sidebar"><Pages /></div>
    <div className="main-dashboard-content"><ReviewForm /></div>
  </div>;
}
