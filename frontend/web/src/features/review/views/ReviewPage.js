import React, { useEffect, useMemo, useRef, useState } from "react";
import { Auth } from "aws-amplify";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Pages from "../../guestdashboard/Pages";
import { ArrowLeft, MessageSquare, ShieldCheck, Lightbulb, LockKeyhole, House, CalendarDays, UserRound, MapPin, Users, Ticket, Info, Check, Star as StarIcon } from "lucide-react";
import styles from "../styles/ReviewPage.module.css";
import { createReview, getEditableReview, updateReview, publishReview } from "../services/reviewAPI";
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

const CATEGORIES = ["Cleanliness", "Communication", "Location", "Check-in", "Comfort", "Amenities", "Value", "Accuracy"];
const HOST_CATEGORIES = ["Communication", "Responsiveness", "Hospitality"];
const EXPERIENCE_TYPE = "GUEST_TO_EXPERIENCE";
const EXPERIENCE_CATEGORIES = ["Experience Quality", "Service", "Communication", "Value"];
const RESERVATION_TYPE = "GUEST_TO_RESERVATION";
const RESERVATION_CATEGORIES = ["Booking Experience", "Reservation Communication", "Booking Accuracy"];
const RESERVATION_ICONS = [CalendarDays, MessageSquare, Check];
const REVIEW_TYPES = [
  ["GUEST_TO_PROPERTY", "Property Review", "Rate the accommodation, amenities and overall stay.", House],
  ["GUEST_TO_HOST", "Host Review", "Rate your host’s communication, responsiveness and hospitality.", UserRound],
  [RESERVATION_TYPE, "Reservation Review", "Rate the overall booking and reservation experience.", CalendarDays],
  [EXPERIENCE_TYPE, "Experience Review", "Rate the quality, service and value of your completed stay.", Ticket],
];
const categoryKey = label => label === "Check-in" ? "checkIn" : label.toLowerCase().replaceAll(" ", "_");
const formatStayDate = date => date?.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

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

const ReviewForm = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  // Keep existing emailed/bookmarked reservation links working during the URL transition.
  const bookingId = searchParams.get("bookingId") ?? searchParams.get("reservationId") ?? "";
  const reviewId = searchParams.get("reviewId") || "";
  const targetId = reviewId || bookingId;
  const [editingReview, setEditingReview] = useState(null);
  const [stay, setStay] = useState(null);
  const [categoryRatings, setCategoryRatings] = useState({});
  const [hoveredCategories, setHoveredCategories] = useState({});
  const [categoryError, setCategoryError] = useState("");
  const [reviewType, setReviewType] = useState("GUEST_TO_PROPERTY");
  const [reviewedTypes, setReviewedTypes] = useState([]);
  const [eligibleStays, setEligibleStays] = useState([]);
  const experienceRequested = searchParams.get("review_type") === EXPERIENCE_TYPE;
  const submissionInFlight = useRef(false);
  const isHostReview = reviewType === "GUEST_TO_HOST";
  const isReservationReview = reviewType === RESERVATION_TYPE;
  const reservationForm = isReservationReview && !reviewId;
  const isExperienceReview = reviewType === EXPERIENCE_TYPE;
  const experienceForm = isExperienceReview && !reviewId;
  const compactForm = reservationForm || experienceForm;
  const categories = isExperienceReview ? EXPERIENCE_CATEGORIES : isReservationReview ? RESERVATION_CATEGORIES : isHostReview ? HOST_CATEGORIES : CATEGORIES;

  const selectReviewType = type => {
    setReviewType(type);
    setForm(INITIAL_FORM);
    setCategoryRatings({});
    setHoveredCategories({});
    setCategoryError(""); setRatingError(""); setReviewError("");
    setDomitsFeedbackError(""); setSubmitError(""); setHoveredRating(0);
    setIsSubmitted(false);
  };

  const propertyTitle = location.state?.propertyTitle || "your stay";

  const [form, setForm] = useState(INITIAL_FORM);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [awaitingApproval, setAwaitingApproval] = useState(false);
  const [pendingPublicationId, setPendingPublicationId] = useState("");
  const [checkedBookingId, setCheckedBookingId] = useState("");
  const [sessionVersion, setSessionVersion] = useState(0);
  const [eligibilityError, setEligibilityError] = useState("");
  const [ratingError, setRatingError] = useState("");
  const [hoveredRating, setHoveredRating] = useState(0);
  const displayedRating = hoveredRating || Number(form.rating);
  const ratingLabel = value => compactForm && value === 4 ? "Great" : RATING_LABELS[value];
  const [reviewError, setReviewError] = useState("");
  const [domitsFeedbackError, setDomitsFeedbackError] = useState("");

  useEffect(() => {
    const invalidate = () => {
      setCheckedBookingId("");
      setSessionVersion(version => version + 1);
    };
    window.addEventListener("authChanged", invalidate);
    return () => window.removeEventListener("authChanged", invalidate);
  }, []);

  useEffect(() => {
    let active = true;

    setIsCheckingSession(true);
    setEligibilityError("");
    setIsSubmitted(false);
    setPendingPublicationId("");
    setSubmitError("");
    setForm(INITIAL_FORM);
    setEditingReview(null);
    setStay(null);
    setCategoryRatings({});
    setHoveredCategories({});
    setCategoryError("");
    setReviewType(experienceRequested ? EXPERIENCE_TYPE : "GUEST_TO_PROPERTY");
    setReviewedTypes([]);
    setEligibleStays([]);
    setRatingError("");
    setHoveredRating(0);
    setReviewError("");
    setDomitsFeedbackError("");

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
          setReviewType(review.review_type || (REVIEW_TYPES.some(([type]) => type === location.state?.reviewType) ? location.state.reviewType : "GUEST_TO_PROPERTY"));
          setForm({ ...INITIAL_FORM, rating: String(review.overall_rating), publicReview: review.public_review || "" });
          return;
        }
        if (!bookingId && !experienceRequested) {

          setEligibilityError("Open a completed reservation first to leave a review.");
          return;
        }

        const response = await getGuestBookings(guestId);
        if (!active) return;

        if (!bookingId) {
          setEligibleStays(normalizeGuestBookingsResponse(response).filter(item =>
            String(item.guestid ?? item.guestId) === String(guestId) &&
            String(item.hostid ?? item.hostId) !== String(guestId) && getCanonicalBookingId(item) && canLeaveReview(item)));
          return;
        }

        const booking = normalizeGuestBookingsResponse(response).find(
          (item) =>
            String(getCanonicalBookingId(item)) === bookingId &&
            String(item.guestid ?? item.guestId) === String(guestId)
        );

        setStay(booking || null);
        if (!booking || !canLeaveReview(booking) || String(booking.hostid ?? booking.hostId) === String(guestId)) {
          setEligibilityError("You can only review your own completed reservations.");
          return;
        }
        const propertyId = getPropertyId(booking);
        if (propertyId) {
          // Reservation responses may only include the property ID, so resolve the listing title.
          void buildPropertySummary(propertyId).then(summary => {
            if (active) setStay(current => ({
              ...current,
              title: summary.title || current?.title,
              propertyImage: summary.imageUrl || current?.propertyImage,
              city: summary.city || current?.city,
              country: summary.country || current?.country,
              hostName: summary.hostName || current?.hostName,
              propertyId,
            }));
          }).catch(() => {});
        }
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
    };

  }, [navigate, bookingId, reviewId, targetId, location.pathname, location.search, location.state?.reviewType, sessionVersion, experienceRequested]);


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

  const publishSavedReview = async (id) => {
    setIsSubmitting(true);
    setSubmitError("");
    try {
      const result = await publishReview(id);
      setAwaitingApproval(result.status === "PENDING_APPROVAL");
      setPendingPublicationId("");
      setForm(INITIAL_FORM);
      setIsSubmitted(true);
      setReviewedTypes(current => [...new Set([...current, reviewType])]);
    } catch (error) {
      setSubmitError(error.message || "Could not publish your saved review. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submissionInFlight.current || isSubmitting || reviewedTypes.includes(reviewType)) return;


    if (!targetId || checkedBookingId !== targetId || eligibilityError || (reviewId && !editingReview)) {
      setSubmitError("This review is unavailable.");

      return;
    }

    if (!/^[1-5]$/.test(form.rating)) {
      setRatingError("Please select an overall experience rating from 1 to 5 stars.");
      event.currentTarget.querySelector('input[name="stars"]')?.focus();
      return;
    }

    if (!reviewId && !reservationForm && (!form.title.trim() || form.title.trim().length > 120)) {
      setSubmitError("Please add a review title of up to 120 characters.");
      return;
    }

    const publicReview = form.publicReview.replace(/\r\n?/g, "\n").trim();
    let validationMessage = "";
    if (publicReview.length < REVIEW_MIN_LENGTH) {
      validationMessage = isReservationReview ? "Please describe your reservation experience." : "Please describe your stay before submitting your review.";
    } else if (publicReview.length > REVIEW_MAX_LENGTH) {
      validationMessage = `Your written review must be ${REVIEW_MAX_LENGTH} characters or fewer.`;
    } else if (INVALID_TEXT_CONTROLS.test(form.publicReview)) {
      validationMessage = "Please remove unsupported control characters from your review.";
    }
    if (validationMessage) {
      setReviewError(validationMessage);
      event.currentTarget.querySelector("#publicReview")?.focus();
      return;
    }

    const domitsPrivateFeedback = form.domitsPrivateFeedback.replace(/\r\n?/g, "\n").trim();
    if (!reviewId) {
      const feedbackError = INVALID_TEXT_CONTROLS.test(form.domitsPrivateFeedback)
        ? "Please remove unsupported control characters from your Domits feedback."
        : domitsPrivateFeedback.length > REVIEW_MAX_LENGTH
          ? `Domits feedback must be ${REVIEW_MAX_LENGTH} characters or fewer.` : "";
      if (feedbackError) {
        setDomitsFeedbackError(feedbackError);
        event.currentTarget.querySelector("#domitsPrivateFeedback")?.focus();
        return;
      }
    }

    const missingCategory = !reviewId && categories.find(label => ![1, 2, 3, 4, 5].includes(categoryRatings[categoryKey(label)]));
    if (missingCategory) {
      setCategoryError("Please rate every category before submitting your review.");
      event.currentTarget.querySelector(`input[name="category-${categoryKey(missingCategory)}"]`)?.focus();
      return;
    }

    setIsSubmitting(true);
    submissionInFlight.current = true;
    setSubmitError("");

    try {

      if (reviewId) {
        await updateReview({ reviewId, rating: Number(form.rating), publicReview, updatedAt: editingReview.updated_at });
      } else {
        const draft = await createReview({
          bookingId,
          ...(reviewType !== "GUEST_TO_PROPERTY" ? { reviewType } : {}),
          title: reservationForm ? "Reservation Review" : form.title.trim(),
          rating: Number(form.rating),
          publicReview,
          privateFeedback: form.privateFeedback.trim(),
          ...(domitsPrivateFeedback ? { domitsPrivateFeedback } : {}),
          ...(Object.keys(categoryRatings).length ? { categoryRatings } : {}),
        });
        if (typeof draft?.id !== "string" || !draft.id.trim()) {
          setEligibilityError("We could not confirm your saved review. Check your review history before submitting again.");
          return;
        }
        setPendingPublicationId(draft.id);
        await publishSavedReview(draft.id);
        return;
      }

      setForm(INITIAL_FORM);
      setIsSubmitted(true);
    } catch (error) {
      setSubmitError(error.message || "Could not save your review. Please try again.");
      if (error.status === 409) setReviewedTypes(current => [...new Set([...current, reviewType])]);
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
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
        aria-label={`${value} ${value === 1 ? "star" : "stars"}: ${ratingLabel(value)}`}
        aria-describedby={`rating-description${ratingError ? " rating-error" : ""}`}
      />
      <span className={styles.icon} data-filled={value <= displayedRating} aria-hidden="true">
        {value <= displayedRating ? "★" : "☆"}
      </span>
    </label>
  );


  const stayHostName = stay?.hostName || stay?.hostname;
  const stayTitle = stay?.title || stay?.Title || stay?.property?.title || stay?.property?.name || propertyTitle;
  const propertyId = getPropertyId(stay);
  const propertyUrl = propertyId ? `/listingdetails?ID=${encodeURIComponent(propertyId)}` : "";
  const stayPicture = normalizeImageUrl(stay?.propertyImage || stay?.image);
  const stayPictureContent = stayPicture ? <img src={stayPicture} alt={stayTitle} /> : <House size={38} aria-hidden="true" />;

  const arrival = getArrivalDate(stay);
  const departure = getDepartureDate(stay);
  const nights = arrival && departure ? Math.round((departure - arrival) / 86400000) : 0;
  const guestCount = Number(stay?.guests);
  const idleSubmitLabel = reviewId ? "Save changes" : isReservationReview ? "Submit Reservation Review"
    : isExperienceReview ? "Submit Experience Review" : isHostReview ? "Submit Host Review" : "Submit review";
  const submitLabel = isSubmitting ? "Saving..." : idleSubmitLabel;

  const renderReviewTypes = () => (
    <fieldset className={styles.reviewTypes} disabled={isSubmitting}>
        <legend>What would you like to review?</legend>
        {REVIEW_TYPES.map(([type, label, description, Icon]) =>
          <label key={type} data-selected={reviewType === type}>
            <input type="radio" name="review-type" value={type} checked={reviewType === type}
              disabled={reviewedTypes.includes(type)} onChange={() => selectReviewType(type)} aria-label={label} />
            <Icon className={styles.reviewTypeIcon} size={20} aria-hidden="true" />
            <span><strong>{label}</strong><small>{description}</small>
              {reviewedTypes.includes(type) && <small>Already reviewed</small>}</span>
          </label>)}
      </fieldset>
  );

  if (isCheckingSession || checkedBookingId !== targetId) {

    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <h1>Loading review form...</h1>
      </main>
    );
  }


  if (!targetId && experienceRequested && !eligibilityError) {
    return <main className={`${styles.main} ${styles.publicationPage}`}>
      <button type="button" onClick={() => navigate("/guestdashboard/reviews")}>Back to My Reviews</button>
      <h1>Select an experience to review</h1>
      <p>Choose one of your completed stays.</p>
      {!eligibleStays.length && <p role="status">No eligible completed experiences are available.</p>}
      <ul className={styles.experienceChoices}>{eligibleStays.map(booking => <li key={getCanonicalBookingId(booking)}>
        <button type="button" onClick={() => navigate(`/review?bookingId=${encodeURIComponent(getCanonicalBookingId(booking))}&review_type=${EXPERIENCE_TYPE}`)}>
          {booking.title || booking.property?.title || "Completed stay"} — Booking #{getCanonicalBookingId(booking)}
          {getDepartureDate(booking) && ` · Completed ${formatStayDate(getDepartureDate(booking))}`}
        </button>
      </li>)}</ul>
    </main>;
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
    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <section className={styles.statusCard} aria-busy={isSubmitting}>
          <span className={styles.eyebrow}>YOUR EXPERIENCE</span>
          <h1>{isSubmitting ? "Publishing your review" : "Your review is saved"}</h1>
          <p role="status">{isSubmitting ? (isReservationReview ? "Submitting feedback for review." : "Sharing your experience with future guests.")
            : "Publication has not completed yet. Retry to publish your saved review."}</p>
          {submitError && <p role="alert">{submitError}</p>}
          <button type="button" disabled={isSubmitting}
            onClick={() => publishSavedReview(pendingPublicationId)}>
            {isSubmitting ? "Publishing..." : "Retry publication"}
          </button>
        </section>
      </main>
    );
  }

  if (isSubmitted) {
    return (
      <main className={`${styles.main} ${styles.publicationPage}`}>
        <section className={styles.statusCard}>
          <span className={styles.eyebrow}>THANK YOU FOR SHARING</span>
          <h1>{reviewId ? "Review updated" : isExperienceReview ? (awaitingApproval ? "Your experience review is awaiting approval" : "Your experience review is published") : isReservationReview ? (awaitingApproval ? "Your reservation review is awaiting approval" : "Your reservation review is published") : isHostReview ? (awaitingApproval ? "Your host review is awaiting approval" : "Your host review is published") : awaitingApproval ? "Your review is awaiting approval" : "Your review is published"}</h1>
          <p role="status">{reviewId ? "Your changes have been saved as a draft for review."
            : isReservationReview ? (awaitingApproval ? "Your feedback has been submitted for approval." : "Your feedback is available to authorized staff.")
            : awaitingApproval ? "Your review has been submitted and will appear after approval."
            : "Your experience can now help future guests choose their next stay."}</p>
          <button type="button" onClick={() => navigate(isHostReview ? "/guestdashboard/bookings" : "/guestdashboard/reviews")}>
            {isHostReview ? "Back to reservations" : "View my reviews"}
          </button>
          {!reviewId && !reviewedTypes.includes(RESERVATION_TYPE) &&
            <button type="button" onClick={() => selectReviewType(RESERVATION_TYPE)}>Review your reservation</button>}
          {!reviewId && !reviewedTypes.includes(isHostReview ? "GUEST_TO_PROPERTY" : "GUEST_TO_HOST") &&
            <button type="button" onClick={() => selectReviewType(isHostReview ? "GUEST_TO_PROPERTY" : "GUEST_TO_HOST")}>
              {isHostReview ? "Review the property" : "Review your host"}
            </button>}
        </section>
      </main>
    );
  }

  return (
    <main className={`${styles.main} ${styles.publicationPage} ${compactForm ? styles.reservationPage : ""} ${experienceForm ? styles.experiencePage : ""}`}>
      <button className={styles.backLink} type="button" onClick={() => navigate("/guestdashboard/reviews")}>
        <ArrowLeft size={16} aria-hidden="true" /> {compactForm ? "Back to My Reviews" : "Back to review history"}
      </button>
      <header className={styles.pageHeader}>
        <div>{!compactForm && <span className={styles.eyebrow}>YOUR EXPERIENCES</span>}
        <h1>{reviewId ? "Edit review" : experienceForm ? "Write an Experience Review" : reservationForm ? "Write a Review" : "Write a review"}</h1>
        <p>{experienceForm ? "Share your feedback and help other guests choose great experiences." : reservationForm ? "Share your booking experience and help other guests make great choices."
          : "Share the details of your stay and help future guests feel confident about their next booking."}</p>
        {compactForm && <p className={styles.bookingMeta}><CalendarDays size={16} aria-hidden="true" />
          {experienceForm ? "Experience Booking" : "Booking"} #{bookingId}{departure && <span>Completed on {formatStayDate(departure)}</span>}</p>}</div>

        {experienceForm && <details className={styles.experienceTypeMenu}><summary>Experience Review</summary>{renderReviewTypes()}</details>}
      </header>
      <div className={styles.formLayout}>
      <div className={styles.formColumn}>
      {!reviewId && !compactForm && <section className={styles.stayCard} aria-label="Your reservation">
        {propertyUrl ? <Link className={styles.stayImage} to={propertyUrl} aria-label={`View ${stayTitle}`}>{stayPictureContent}</Link> : <div className={styles.stayImage}>{stayPictureContent}</div>}
        <div className={styles.stayDetails}><h2>{propertyUrl ? <Link className={styles.propertyTitleLink} to={propertyUrl}>{stayTitle}</Link> : stayTitle}</h2>
          {(stay?.city || stay?.location?.city) && <p>{stay.city || stay.location.city}{stay.country ? `, ${stay.country}` : ""}</p>}
          <span className={styles.verified}><ShieldCheck size={14} aria-hidden="true" /> Verified stay</span>
          <p>{[getArrivalDate(stay), getDepartureDate(stay)].filter(Boolean).map(date => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })).join(" – ")} <span> | Reservation #{bookingId}</span></p>
        </div>
        <div className={styles.stayHost}>{stayHostName && <p>Hosted by<br />{stayHostName}</p>}
        </div>
      </section>}
      {!reviewId && !experienceForm && renderReviewTypes()}
      <form className={styles.reviewForm} onSubmit={handleSubmit} noValidate>
        {experienceForm && <header className={styles.reservationFormHeader}>
          <h2>Review your experience</h2><p>Rate your overall experience and specific aspects of the stay and service.</p>
        </header>}
        {isHostReview && <h2>Review your host</h2>}
        {isReservationReview && <header className={styles.reservationFormHeader}>
          <h2>Review your reservation</h2>
          <p>Share feedback about your booking experience, from the reservation process to your stay.</p>
        </header>}

        <fieldset className={styles.rating} data-rating={displayedRating} disabled={isSubmitting}>
          <legend>{compactForm ? "Overall rating" : "Overall experience"} <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></legend>
          <div onMouseLeave={() => setHoveredRating(0)}>{[1, 2, 3, 4, 5].map(renderRatingInput)}</div>
          <p id="rating-description" aria-live="polite">
            {displayedRating ? compactForm ? `${displayedRating.toFixed(1)} — ${ratingLabel(displayedRating)}` : `${displayedRating} out of 5 stars — ${RATING_LABELS[displayedRating]}` : "Select a rating"}
          </p>
          {ratingError && <p id="rating-error" role="alert">{ratingError}</p>}
        </fieldset>
        {!reviewId && <section className={styles.categories} aria-label="Category ratings (required)">
          <h2>{isExperienceReview ? "Experience ratings" : isReservationReview ? "Reservation experience ratings" : isHostReview ? "Host service ratings" : "Category ratings"} <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></h2>
          <div className={`${styles.categoryGrid} ${isHostReview || compactForm ? styles.hostCategories : ""}`}>{categories.map((label, index) => <fieldset key={label} className={styles.category} disabled={isSubmitting}>
            <legend className={compactForm ? styles.srOnly : undefined}>{label}</legend>
            <div onMouseLeave={() => setHoveredCategories(current => ({ ...current, [categoryKey(label)]: 0 }))}>
              {compactForm && <strong className={styles.reservationCategoryName} aria-hidden="true">
                {React.createElement(experienceForm ? [StarIcon, ShieldCheck, MessageSquare, Ticket][index] : RESERVATION_ICONS[index], { size: 17 })}{label}
              </strong>}
              {[1, 2, 3, 4, 5].map(value => <label key={value} onMouseEnter={() => !isSubmitting && setHoveredCategories(current => ({ ...current, [categoryKey(label)]: value }))}>
              <input type="radio" name={`category-${categoryKey(label)}`} aria-label={`${label}: ${value} stars`} required aria-describedby={categoryError ? "category-error" : undefined} checked={categoryRatings[categoryKey(label)] === value} onChange={() => { setCategoryRatings(current => ({ ...current, [categoryKey(label)]: value })); setCategoryError(""); }} />
              <span data-filled={value <= (hoveredCategories[categoryKey(label)] || categoryRatings[categoryKey(label)] || 0)} aria-hidden="true">{value <= (hoveredCategories[categoryKey(label)] || categoryRatings[categoryKey(label)] || 0) ? "★" : "☆"}</span>
            </label>)}</div>
          </fieldset>)}</div>
          {categoryError && <p id="category-error" role="alert">{categoryError}</p>}
        </section>}
        {!reviewId && !reservationForm && <section className={styles.content}>
          <label htmlFor="title">Review title <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></label>
          <input id="title" value={form.title} onChange={updateField("title")}
            maxLength={120} placeholder={isHostReview ? "Give your host's service a short headline" : "Give your stay a short headline"} disabled={isSubmitting} required />
          <p className={styles.characterCount}>{form.title.length}/120 characters</p>
        </section>}
        <section className={styles.content}>
          <label htmlFor="publicReview">{compactForm ? "Your review" : "Written review"} <span className={styles.requiredMark} aria-hidden="true">*</span><span className={styles.srOnly}>(required)</span></label>
          <p id="publicReview-help" className={styles.srOnly}>
            {isReservationReview ? "Describe your booking experience in your own words." : "Describe your stay in your own words, including anything you liked or disliked."}
            Use up to {REVIEW_MAX_LENGTH} characters.
          </p>
          <textarea
            id="publicReview"
            className={styles.textarea}
            value={form.publicReview}
            onChange={updateField("publicReview")}
            placeholder={isReservationReview ? "How was your booking experience?" : isHostReview ? "How was your host's communication, responsiveness and hospitality?" : "What would you like future guests to know about your stay?"}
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

        {!reviewId && !compactForm && <section className={styles.content}>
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

        {!reviewId && !compactForm && <section className={styles.content}>
          <label htmlFor="domitsPrivateFeedback">Private Feedback to Domits</label>
          <p id="domitsFeedback-help">
            Optional. Share concerns, suggestions, or experiences about your booking,
            property, or the platform. Visible only to you and authorized Domits staff.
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
            {form.domitsPrivateFeedback.length}/{REVIEW_MAX_LENGTH} characters
          </p>
          {domitsFeedbackError && <p id="domitsFeedback-error" role="alert">{domitsFeedbackError}</p>}
        </section>}

        {submitError && <p role="alert">{submitError}</p>}
        {reviewedTypes.includes(reviewType) && <p role="status">You have already reviewed this {isExperienceReview ? "experience" : isReservationReview ? "reservation" : isHostReview ? "host" : "property"} for this booking. You can select another review type.</p>}

        <div className={styles.buttonBox}>
          <button type="button" onClick={() => compactForm ? navigate("/guestdashboard/reviews") : navigate(-1)} disabled={isSubmitting}>
            Cancel
          </button>
          <button
            type="submit"
            className={!form.rating || (!reviewId && !reservationForm && !form.title.trim()) || !form.publicReview.trim() ? styles.disabled : ""}
            disabled={isSubmitting || reviewedTypes.includes(reviewType)}>
            {submitLabel}
          </button>
        </div>
      </form>
      </div>
      {compactForm ? <aside className={styles.reservationAside}>
        <section aria-labelledby="reservation-summary">
          <h2 id="reservation-summary">{experienceForm ? "Your experience" : "Your reservation"}</h2>
          <div className={styles.reservationProperty}>
            {propertyUrl ? <Link className={styles.stayImage} to={propertyUrl} aria-label={`View ${stayTitle}`}>{stayPictureContent}</Link>
              : <div className={styles.stayImage}>{stayPictureContent}</div>}
            <div><strong>{stayTitle}</strong>
              {stay?.city && <p><MapPin size={14} aria-hidden="true" />{[stay.city, stay.country].filter(Boolean).join(", ")}</p>}
            </div>
          </div>
          <ul>
            {arrival && departure && <li><CalendarDays size={17} aria-hidden="true" />
              {formatStayDate(arrival)} – {formatStayDate(departure)}{nights > 0 && ` (${nights} ${nights === 1 ? "night" : "nights"})`}</li>}
            {guestCount > 0 && <li><Users size={17} aria-hidden="true" />{guestCount} {guestCount === 1 ? "guest" : "guests"}</li>}
            <li><Ticket size={17} aria-hidden="true" />{experienceForm ? "Experience Booking" : "Booking"} #{bookingId}</li>
          </ul>
        </section>
        <section aria-labelledby="reservation-guidance">
          <h2 id="reservation-guidance"><Info size={20} aria-hidden="true" /> Review guidance</h2>
          <ul>
            <li><Check size={17} aria-hidden="true" />{experienceForm ? "Rate experience quality, service, communication and value." : "Rate your overall booking and reservation experience."}</li>
            <li><Check size={17} aria-hidden="true" />{experienceForm ? "Write an honest and helpful review about your experience." : "Consider the booking process, communication, and accuracy."}</li>
            <li><Check size={17} aria-hidden="true" />{experienceForm ? "Your review will be visible to other guests after moderation." : "Be honest and respectful."}</li>
          </ul>
        </section>
      </aside> : <aside className={styles.guidance} aria-label="Review writing tips">
        <span className={styles.tipIcon}><Lightbulb size={22} aria-hidden="true" /></span>
        <h2>Small details.<br />Better stays.</h2>
        <p>Your perspective helps hosts improve and fellow travellers feel at home.</p>
        <div className={styles.tip}><span className={styles.tipIcon}><MessageSquare aria-hidden="true" /></span><div><h3>Keep it personal</h3><p>Share what stood out, from a warm welcome to a favourite corner.</p></div></div>
        <div className={styles.tip}><span className={styles.tipIcon}><ShieldCheck aria-hidden="true" /></span><div><h3>Keep it helpful</h3><p>Describe your experience honestly, including what could be better.</p></div></div>
        <div className={styles.tip}><span className={styles.tipIcon}><LockKeyhole aria-hidden="true" /></span><div><h3>Keep some things private</h3><p>Use Host feedback for notes to your Host, or Private Feedback to Domits for concerns intended for authorized Domits staff.</p></div></div>
        <p className={styles.guidanceFooter}>Every experience has a story.</p>
      </aside>}
      </div>
    </main>
  );
};

export default function ReviewPage() {
  return <div className={`main-dashboard-guest ${styles.reviewDashboard}`}>
    <div className="main-dashboard-sidebar"><Pages /></div>
    <div className="main-dashboard-content"><ReviewForm /></div>
  </div>;
}
