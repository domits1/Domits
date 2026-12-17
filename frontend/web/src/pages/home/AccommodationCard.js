import React, { useState, useEffect } from "react";
import ReactDOM from "react-dom";
import PropTypes from "prop-types";
import { Swiper, SwiperSlide } from "swiper/react";
import "swiper/css";
import { EffectFade, Navigation, Pagination } from "swiper/modules";
import IosShareIcon from "@mui/icons-material/IosShare";
import ShareModal from "../../features/bookingengine/components/ShareModal";
import FavoriteIcon from "@mui/icons-material/Favorite";
import FavoriteBorderOutlinedIcon from "@mui/icons-material/FavoriteBorderOutlined";
import PeopleOutlinedIcon from "@mui/icons-material/PeopleOutlined";
import BedOutlinedIcon from "@mui/icons-material/BedOutlined";
import BathtubOutlinedIcon from "@mui/icons-material/BathtubOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import { getAccessToken } from "../../features/guestdashboard/utils/authUtils";
import WishlistChoice from "../../features/guestdashboard/components/WishlistChoice";
import {
  updateWishlistItem,
  isPropertyInAnyWishlist,
} from "../../features/guestdashboard/services/wishlistService";
import { resolveAccommodationImageUrls } from "../../utils/accommodationImage";
import { getListingPricingBreakdown } from "../../features/bookingengine/listingdetails/utils/pricing";
import Toast from "../../components/toast/Toast";

const EURO_SYMBOL = "\u20AC";
const formatEuroAmount = (value) =>
  `${EURO_SYMBOL}${Number(value || 0).toFixed(2)}`;

const detailValue = (details, name) =>
  Number(details?.find((item) => item.detail === name)?.value) || 0;

const formatLocation = (location) =>
  [location?.city, location?.country]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(", ");

const AccommodationCard = ({
  accommodation = null,
  onClick,
  onUnlike,
  variant = "listing", 
  imageVariant = "thumb",
}) => {
  const [liked, setLiked] = useState(false);
  const [likedWishlistName, setLikedWishlistName] = useState(null);
  const [showPopup, setShowPopup] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [toast, setToast] = useState({ message: "", status: "" });

  useEffect(() => {
    const checkIfLiked = async () => {
      const token = getAccessToken();
      if (!token) return;

      const propertyId = accommodation?.property?.id;
      if (!propertyId) return;

      try {
        const { liked: isLiked, wishlistName } = await isPropertyInAnyWishlist(propertyId);
        setLiked(isLiked);
        setLikedWishlistName(wishlistName);
      } catch {
        setLiked(false);
        setLikedWishlistName(null);
      }
    };

    checkIfLiked();
  }, [accommodation]);

  const handleLike = async (e) => {
    e.stopPropagation();

    const token = getAccessToken();
    if (!token) return;

    const propertyId = accommodation?.property?.id;
    if (!propertyId) return;

    const method = liked ? "DELETE" : "POST";

    try {
      await updateWishlistItem(propertyId, method, likedWishlistName ?? undefined);
      setLiked((prev) => !prev);

      if (method === "POST") {
        setShowPopup(true);
        setToast({ message: "Added to wishlist", status: "success" });
      } else {
        setLikedWishlistName(null);
        setToast({ message: "Removed from wishlist", status: "info" });
        if (onUnlike) onUnlike(propertyId);
      }
    } catch {
      setToast({ message: "Failed to update wishlist. Please try again.", status: "error" });
    }
  };

  const handleShare = (e) => {
    e.stopPropagation();
    setShowShareModal(true);
  };

  const handleCardClick = (e, propertyId) => {
    if (typeof onClick === "function") {
      onClick(e, propertyId);
    }
  };

  if (!accommodation) {
    return <div>No accommodation data available.</div>;
  }

  const propertyId = accommodation?.property?.id;
  const propertyTitle = accommodation?.property?.title || "Accommodation";

  const shareUrl = `${globalThis.location.origin}/listingdetails?ID=${encodeURIComponent(
    propertyId,
  )}`;

  const cardImages = resolveAccommodationImageUrls(
    accommodation.propertyImages,
    imageVariant,
  );

  const locationText = formatLocation(accommodation.propertyLocation);
  const specs = [
    { key: "guests", Icon: PeopleOutlinedIcon, count: detailValue(accommodation.propertyGeneralDetails, "Guests"), one: "guest", other: "guests" },
    { key: "bedrooms", Icon: BedOutlinedIcon, count: detailValue(accommodation.propertyGeneralDetails, "Bedrooms"), one: "bedroom", other: "bedrooms" },
    { key: "bathrooms", Icon: BathtubOutlinedIcon, count: detailValue(accommodation.propertyGeneralDetails, "Bathrooms"), one: "bathroom", other: "bathrooms" },
  ];

  const { nightlyDisplayPrice } = getListingPricingBreakdown(
    accommodation.propertyPricing,
    1,
  );

  return (
    <div className={`accocard-wrapper ${variant}`}>
      <div className={`accocard ${variant}`}>
        <a
          className="accocard-content"
          href={`/listingdetails?ID=${encodeURIComponent(propertyId)}`}
          onClick={(e) => {
            e.preventDefault();
            handleCardClick(e, propertyId);
          }}
          aria-label={`View property ${propertyTitle}`}
        >
          <div className="accocard-media">
            <Swiper
              spaceBetween={30}
              effect="fade"
              navigation
              pagination={{ clickable: true }}
              loop
              modules={[EffectFade, Navigation, Pagination]}
              className="mySwiper"
            >
              {cardImages.map((imgSrc, index) => (
                <SwiperSlide key={imgSrc}>
                  <img
                    src={imgSrc}
                    alt={`${propertyTitle} ${index + 1}`}
                  />
                </SwiperSlide>
              ))}
            </Swiper>

            <div className="accocard-title">
              {accommodation.property?.title || "No title available"}
            </div>
          </div>

          <div className="accocard-price">
            {formatEuroAmount(nightlyDisplayPrice)} per night
          </div>

          {locationText && (
            <div className="accocard-detail accocard-location">
              <PlaceOutlinedIcon className="accocard-location-icon" fontSize="small" aria-hidden="true" />
              <span className="accocard-location-text">{locationText}</span>
            </div>
          )}

          <div className="accocard-specs">
            {specs.map(({ key, Icon, count, one, other }) => {
              const label = `${count} ${count === 1 ? one : other}`;
              return (
                <div key={key} className="accocard-specs-content" role="img" aria-label={label} title={label}>
                  <Icon />
                  {count}
                </div>
              );
            })}
          </div>
        </a>
      </div>

      <button
        type="button"
        className="accocard-share-button"
        onClick={handleShare}
        aria-label="Share property"
      >
        <IosShareIcon />
      </button>

      <button
        type="button"
        className="accocard-like-button"
        onClick={handleLike}
        aria-label={liked ? "Remove from wishlist" : "Add to wishlist"}
      >
        {liked ? (
          <FavoriteIcon sx={{ color: "#ec5050" }} />
        ) : (
          <FavoriteBorderOutlinedIcon />
        )}
      </button>

      {showPopup && (
        <WishlistChoice
          propertyId={propertyId}
          activeList="My next trip"
          show={showPopup}
          onClose={() => setShowPopup(false)}
          onSave={(listName) => setLikedWishlistName(listName)}
        />
      )}

      {showShareModal && (
        <ShareModal
          url={shareUrl}
          title={accommodation.property?.title}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {toast.message &&
        ReactDOM.createPortal(
          <Toast
            message={toast.message}
            status={toast.status || "info"}
            onClose={() => setToast({ message: "", status: "" })}
          />,
          document.body,
        )}
    </div>
  );
};

AccommodationCard.propTypes = {
  accommodation: PropTypes.shape({
    property: PropTypes.shape({
      id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      title: PropTypes.string,
      description: PropTypes.string,
    }),
    propertyLocation: PropTypes.shape({
      city: PropTypes.string,
      country: PropTypes.string,
    }),
    propertyImages: PropTypes.array,
    propertyPricing: PropTypes.shape({
      roomRate: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      cleaning: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    }),
    propertyGeneralDetails: PropTypes.arrayOf(
      PropTypes.shape({
        detail: PropTypes.string,
        value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      }),
    ),
  }),
  onClick: PropTypes.func,
  onUnlike: PropTypes.func,
  imageVariant: PropTypes.oneOf(["thumb", "web"]),
  variant: PropTypes.oneOf(["homepage", "listing"]),
};

export default AccommodationCard;
