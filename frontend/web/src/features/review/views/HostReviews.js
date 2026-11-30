import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Auth } from "aws-amplify";
import { requestReview } from "../services/reviewAPI";
import ReviewPerformance from "./ReviewPerformance";
import DecliningPropertyRatings from "./DecliningPropertyRatings";
import ReceivedReviews from "../components/ReceivedReviews";
import ExperienceReviews from "../components/ExperienceReviews";
import HostReputation from "../components/HostReputation";
import styles from "../styles/HostReviews.module.css";

const REVIEW_VIEWS = [
  { key: "experience", label: "Experience Reviews" },
  { key: "host", label: "Host Reviews" },
  { key: "reviews", label: "Property Reviews" },
  { key: "performance", label: "Review performance over time" },
  { key: "trends", label: "Properties with declining ratings" },
];

export default function HostReviews({ initialView = "host" }) {
  const [activeView, setActiveView] = useState(initialView);
  const [receivedReviews, setReceivedReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [respondableReviews, setRespondableReviews] = useState({});
  const [eligibilityError, setEligibilityError] = useState("");
  const [eligibilityRetry, setEligibilityRetry] = useState(0);
  const navigate = useNavigate();

  function updateReviewResponse(reviewId, response) {
    setRespondableReviews((reviews) => {
      const review = reviews[reviewId];
      return review ? { ...reviews, [reviewId]: { ...review, response } } : reviews;
    });
  }

  useEffect(() => {
    let active = true;
    setRespondableReviews({});
    setEligibilityError("");
    if (userId) {
      const retrieveEligibility = async () => {
        try {
          const response = await requestReview("GET", { scope: "respondable" });
          if (!response.ok) throw new Error("Could not load response eligibility");
          const data = await response.json();
          if (!Array.isArray(data) || data.some((review) => typeof review?.id !== "string")) {
            throw new Error("Invalid response eligibility");
          }
          if (active) setRespondableReviews(Object.fromEntries(data.map((review) => [review.id, review])));
        } catch {
          if (active)
            setEligibilityError(
              "Could not check which reviews you can respond to. Your received reviews are still available."
            );
        }
      };
      void retrieveEligibility();
    }
    return () => {
      active = false;
    };
  }, [userId, eligibilityRetry]);

  useEffect(() => {
    let active = true;
    Auth.currentUserInfo()
      .then((user) => {
        if (!active) return;
        if (user?.attributes?.sub) setUserId(user.attributes.sub);
        else navigate("/login");
      })
      .catch(() => {
        if (active) navigate("/login");
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    setLoading(true);
    setError("");
    setReceivedReviews([]);
    requestReview("GET", { scope: "received" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load your reviews. Please try again.");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("Could not load your reviews. Please try again.");
        if (active) setReceivedReviews(data.filter(review => !review.review_type || review.review_type === "GUEST_TO_PROPERTY"));
      })
      .catch(() => {
        if (active) setError("Could not load your reviews. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, retry]);

  return (
    <main className={`page-body ${styles.page}`}>
      <header className={styles.pageHeading}>
        {activeView === "experience" && <small className={styles.eyebrow}>YOUR EXPERIENCES</small>}
        <h2>{activeView === "experience" ? "Experience Reviews" : activeView === "host" ? "Host Reviews" : "Reviews"}</h2>
        <p>{activeView === "experience" ? "Guest feedback and ratings for your experiences." : activeView === "host" ? "Your host reputation and guest feedback about your service, communication, and hospitality."
          : "Manage guest feedback, reply to reviews and track your property performance."}</p>
      </header>
      <nav className={styles.viewMenu} aria-label="Review views">
        {[REVIEW_VIEWS[0], REVIEW_VIEWS[2], REVIEW_VIEWS[1]].map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={activeView === key}
            aria-controls="review-view"
            onClick={() => { setActiveView(key); navigate(`/hostdashboard/reviews?reviewView=${key}`); }}>
            {label}
          </button>
        ))}
      </nav>
      {["reviews", "performance", "trends"].includes(activeView) && <nav className={styles.propertyMenu} aria-label="Property review tools">
        {REVIEW_VIEWS.slice(3).map(({ key, label }) => <button type="button" key={key} aria-pressed={activeView === key} onClick={() => setActiveView(key)}>{label}</button>)}
      </nav>}
      <div id="review-view" role="region" aria-label={REVIEW_VIEWS.find(({ key }) => key === activeView).label}>
        {activeView === "experience" && userId && <ExperienceReviews key={userId} userId={userId} />}
        {activeView === "host" && userId && <HostReputation key={userId} userId={userId} />}
        {activeView === "performance" && userId && <ReviewPerformance userId={userId} />}
        {activeView === "trends" && userId && <DecliningPropertyRatings userId={userId} />}
        {activeView !== "reviews" && !userId && <p role="status">Loading your account...</p>}
        {activeView === "reviews" && (
          <>
            {eligibilityError && (
              <div role="alert">
                {eligibilityError}
                <button type="button" onClick={() => setEligibilityRetry((value) => value + 1)}>
                  Retry response eligibility
                </button>
              </div>
            )}
            <ReceivedReviews
              respondableReviews={respondableReviews}
              onResponseChange={updateReviewResponse}
              userId={userId}
              reviews={receivedReviews}
              loading={loading}
              error={error}
              onRetry={() => setRetry((value) => value + 1)}
            />
          </>
        )}
      </div>
    </main>
  );
}
