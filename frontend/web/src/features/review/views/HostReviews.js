import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Auth } from "aws-amplify";
import { requestReview } from "../services/reviewAPI";
import ReviewPerformance from "./ReviewPerformance";
import DecliningPropertyRatings from "./DecliningPropertyRatings";
import ReceivedReviews from "../components/ReceivedReviews";
import styles from "../styles/HostReviews.module.css";

const REVIEW_VIEWS = [
  { key: "reviews", label: "Review" },
  { key: "performance", label: "Review performance over time" },
  { key: "trends", label: "Properties with declining ratings" },
];

export default function HostReviews() {
  const [activeView, setActiveView] = useState("reviews");
  const [receivedReviews, setReceivedReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState(null);
  const [identityVersion, setIdentityVersion] = useState(0);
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
  }, [userId, eligibilityRetry, identityVersion]);

  useEffect(() => {
    let active = true;
    let version = 0;
    const loadIdentity = () => {
      const current = ++version;
      setUserId(null); setRespondableReviews({}); setReceivedReviews([]); setLoading(true);
      Auth.currentUserInfo()
      .then((user) => {
        if (!active || current !== version) return;
        if (user?.attributes?.sub) { setUserId(user.attributes.sub); setIdentityVersion(current); }
        else navigate("/login");
      })
      .catch(() => {
        if (active && current === version) navigate("/login");
      });
    };
    loadIdentity(); window.addEventListener("authChanged", loadIdentity);
    return () => {
      active = false;
      window.removeEventListener("authChanged", loadIdentity);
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
        if (active) setReceivedReviews(data);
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
  }, [userId, retry, identityVersion]);

  return (
    <main className={`page-body ${styles.page}`}>
      <header className={styles.pageHeading}>
        <h2>Reviews</h2>
        <p>Manage guest feedback, reply to reviews and track your performance.</p>
      </header>
      <nav className={styles.viewMenu} aria-label="Review views">
        {REVIEW_VIEWS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={activeView === key}
            aria-controls="review-view"
            onClick={() => setActiveView(key)}>
            {label}
          </button>
        ))}
      </nav>
      <div id="review-view" role="region" aria-label={REVIEW_VIEWS.find(({ key }) => key === activeView).label}>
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
