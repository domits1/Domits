import { getAccessToken } from "../../../../services/getAccessToken";
import { getStoredPoint } from "../utils/hostLocationMap";
import { getHouseNumberError } from "../../../../utils/houseNumber";
import {
  MAX_PROPERTY_IMAGES,
  POLICY_RULE_CONFIG,
  PRICING_MIN_NIGHTLY_RATE_FOR_SAVE,
  PROPERTY_API_BASE,
} from "../constants";
import {
  buildAvailabilityRestrictionValueMap,
  buildPolicyAvailabilityRestrictionsPayload,
  buildFinalPersistedPhotoOrder,
  buildNoPhotoChangesResult,
  buildPricingRestrictionsPayload,
  getApiErrorMessage,
  getLocationPayload,
  getPhotoSaveSuccessMessage,
  getSaveSuccessMessage,
  mapPropertyImagesToState,
  normalizeBooleanLike,
  normalizeCheckInDetails,
  normalizePhotoSaveInput,
  normalizePolicyAvailabilitySettings,
  normalizeCapacityValue,
  normalizePricingForm,
} from "../utils/hostPropertyUtils";

const CONFIRM_BATCH_SIZE = 8;
const VERIFICATION_ATTEMPTS = 3;
const VERIFICATION_RETRY_DELAY_MS = 400;
const POLICY_RESTRICTION_FALLBACKS = Object.freeze({
  MinimumAdvanceReservation: ["MinimumAdvanceNoticeDays", "MinimumAdvanceBookingDays"],
  PreparationTimeDays: ["PreparationDays", "TurnoverDays"],
});
const CHECK_IN_RULE_NAMES = Object.freeze({
  checkIn: Object.freeze({
    from: "CheckInFrom",
    till: "CheckInTill",
  }),
  checkOut: Object.freeze({
    from: "CheckOutFrom",
    till: "CheckOutTill",
  }),
});

const getSelectedCancellationPolicy = (rulesPayload = []) => {
  const activePolicyRule = rulesPayload.find(
    (rule) => rule?.rule?.startsWith("CancellationPolicy:") && Boolean(rule.value)
  );
  return activePolicyRule
    ? activePolicyRule.rule
        .replace("CancellationPolicy:", "")
        .trim()
        .toLowerCase()
        .replaceAll(/\s+/g, "-")
        .replaceAll("_", "-")
    : undefined;
};

const sleep = (delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs));

const getRestrictionValueWithFallbacks = (restrictionValueMap, restrictionName) => {
  if (restrictionValueMap.has(restrictionName)) {
    return restrictionValueMap.get(restrictionName);
  }

  const fallbackKeys = POLICY_RESTRICTION_FALLBACKS[restrictionName] || [];
  const matchedFallbackKey = fallbackKeys.find((fallbackKey) => restrictionValueMap.has(fallbackKey));
  return matchedFallbackKey ? restrictionValueMap.get(matchedFallbackKey) : undefined;
};

const fetchHostPropertyOptions = async (url) => {
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: getAccessToken(),
    },
  });

  if (!response.ok) {
    return [];
  }

  const data = await response.json();
  return Array.isArray(data) ? data : [];
};

export const fetchPropertyAndListings = async (propertyId, managedHostId = null) => {
  const hostPropertiesUrls = [`${PROPERTY_API_BASE}/hostDashboard/all`];
  if (managedHostId) {
    hostPropertiesUrls.push(`${PROPERTY_API_BASE}/hostDashboard/byHostId?hostId=${encodeURIComponent(managedHostId)}`);
  }

  const [response, ...hostPropertiesResults] = await Promise.all([
    fetch(`${PROPERTY_API_BASE}/hostDashboard/single?property=${encodeURIComponent(propertyId)}`, {
      method: "GET",
      headers: {
        Authorization: getAccessToken(),
      },
    }),
    ...hostPropertiesUrls.map(fetchHostPropertyOptions),
  ]);

  if (!response.ok) {
    throw new Error("Failed to fetch property.");
  }

  const data = await response.json();
  const hostPropertiesData = hostPropertiesResults.flat();
  return { data, hostPropertiesData };
};

const fetchPropertySnapshot = async (propertyId) => {
  const response = await fetch(`${PROPERTY_API_BASE}/hostDashboard/single?property=${encodeURIComponent(propertyId)}`, {
    method: "GET",
    headers: {
      Authorization: getAccessToken(),
    },
  });

  if (!response.ok) {
    throw new Error("Could not verify saved data. Please try again.");
  }

  return response.json();
};

// A complete address sends the location and the backend geocodes it again, so the stored point can change on a save.
// null means no point is stored. { failed: true } means the read itself failed, which is not the same thing.
// A failure must not hand back the old point: it would sit next to a changed address and be wrong.
export const fetchStoredLocationPoint = async (propertyId) => {
  try {
    const data = await fetchPropertySnapshot(propertyId);
    return getStoredPoint(data?.location);
  } catch (error) {
    console.error(error);
    return { failed: true };
  }
};

const buildRulesValueMap = (rules) =>
  new Map(
    (Array.isArray(rules) ? rules : [])
      .map((rule) => [String(rule?.rule || ""), rule?.value])
      .filter(([ruleName]) => Boolean(ruleName))
  );

const hasCheckInWindowValues = (checkInDetails) =>
  Boolean(
    checkInDetails?.checkIn?.from ||
    checkInDetails?.checkIn?.till ||
    checkInDetails?.checkOut?.from ||
    checkInDetails?.checkOut?.till
  );

const extractPersistedCheckInDetails = (verificationData) => {
  const normalizedSnapshotCheckIn = normalizeCheckInDetails(verificationData?.checkIn);
  if (hasCheckInWindowValues(verificationData?.checkIn)) {
    return normalizedSnapshotCheckIn;
  }

  const rulesValueMap = buildRulesValueMap(verificationData?.rules);
  return normalizeCheckInDetails({
    checkIn: {
      from: rulesValueMap.get(CHECK_IN_RULE_NAMES.checkIn.from),
      till: rulesValueMap.get(CHECK_IN_RULE_NAMES.checkIn.till),
    },
    checkOut: {
      from: rulesValueMap.get(CHECK_IN_RULE_NAMES.checkOut.from),
      till: rulesValueMap.get(CHECK_IN_RULE_NAMES.checkOut.till),
    },
  });
};

const hasSamePolicyRules = (verificationData, rulesPayload) => {
  const persistedRulesMap = buildRulesValueMap(verificationData?.rules);
  return (rulesPayload || []).every(
    (rule) => normalizeBooleanLike(persistedRulesMap.get(rule.rule)) === Boolean(rule.value)
  );
};

const hasSameCheckInDetails = (verificationData, checkInPayload) => {
  const persistedCheckIn = extractPersistedCheckInDetails(verificationData);
  const expectedCheckIn = normalizeCheckInDetails(checkInPayload);
  return (
    persistedCheckIn.checkIn.from === expectedCheckIn.checkIn.from &&
    persistedCheckIn.checkIn.till === expectedCheckIn.checkIn.till &&
    persistedCheckIn.checkOut.from === expectedCheckIn.checkOut.from &&
    persistedCheckIn.checkOut.till === expectedCheckIn.checkOut.till
  );
};

const hasSameAvailabilityRestrictions = (verificationData, availabilityRestrictionsPayload) => {
  const persistedRestrictionValueMap = buildAvailabilityRestrictionValueMap(verificationData?.availabilityRestrictions);
  return (availabilityRestrictionsPayload || []).every((restriction) => {
    const persistedValue = Number(
      getRestrictionValueWithFallbacks(persistedRestrictionValueMap, restriction.restriction)
    );
    const expectedValue = Number(restriction.value);
    if (!Number.isFinite(expectedValue)) {
      return false;
    }
    return Number.isFinite(persistedValue) && Math.trunc(persistedValue) === Math.trunc(expectedValue);
  });
};

const verifySnapshotWithRetries = async (propertyId, verifier) => {
  let lastVerificationData = null;

  for (let attempt = 0; attempt < VERIFICATION_ATTEMPTS; attempt += 1) {
    lastVerificationData = await fetchPropertySnapshot(propertyId);
    if (verifier(lastVerificationData)) {
      return lastVerificationData;
    }

    if (attempt < VERIFICATION_ATTEMPTS - 1) {
      await sleep(VERIFICATION_RETRY_DELAY_MS);
    }
  }

  return lastVerificationData;
};

const verifyAmenities = async (propertyId, amenitiesPayload) => {
  const verificationData = await fetchPropertySnapshot(propertyId);
  const persistedAmenityIds = new Set(
    (Array.isArray(verificationData?.amenities) ? verificationData.amenities : [])
      .map((amenity) => String(amenity?.amenityId || ""))
      .filter(Boolean)
  );
  const expectedAmenityIds = new Set((amenitiesPayload || []).map(String));
  const hasSameAmenities =
    persistedAmenityIds.size === expectedAmenityIds.size &&
    [...expectedAmenityIds].every((amenityId) => persistedAmenityIds.has(amenityId));

  if (!hasSameAmenities) {
    throw new Error("Amenities could not be updated in the deployed backend yet.");
  }
};

const verifyPolicies = async (propertyId, rulesPayload, checkInPayload, availabilityRestrictionsPayload) => {
  const verificationData = await verifySnapshotWithRetries(
    propertyId,
    (snapshot) =>
      hasSamePolicyRules(snapshot, rulesPayload) &&
      hasSameCheckInDetails(snapshot, checkInPayload) &&
      hasSameAvailabilityRestrictions(snapshot, availabilityRestrictionsPayload)
  );

  const hasSamePolicies = hasSamePolicyRules(verificationData, rulesPayload);

  if (!hasSamePolicies) {
    throw new Error("Policies could not be updated in the deployed backend yet.");
  }

  const hasSameCheckIn = hasSameCheckInDetails(verificationData, checkInPayload);

  if (!hasSameCheckIn) {
    throw new Error("Check-in and check-out settings could not be updated in the deployed backend yet.");
  }

  const hasSameRestrictions = hasSameAvailabilityRestrictions(verificationData, availabilityRestrictionsPayload);

  if (!hasSameRestrictions) {
    throw new Error("Policy availability settings could not be updated in the deployed backend yet.");
  }
};

const verifyPricing = async (propertyId, pricingPayload, availabilityRestrictionsPayload) => {
  const verificationData = await fetchPropertySnapshot(propertyId);
  const persistedRoomRate = Number(verificationData?.pricing?.roomRate ?? verificationData?.pricing?.roomrate);
  const expectedRoomRate = Number(pricingPayload?.roomRate);
  const hasSameRoomRate =
    Number.isFinite(persistedRoomRate) && Number.isFinite(expectedRoomRate)
      ? Math.trunc(persistedRoomRate) === Math.trunc(expectedRoomRate)
      : false;
  if (!hasSameRoomRate) {
    throw new Error("Pricing could not be updated in the deployed backend yet.");
  }

  const persistedRestrictionValueMap = buildAvailabilityRestrictionValueMap(verificationData?.availabilityRestrictions);
  const hasSameRestrictions = (availabilityRestrictionsPayload || []).every((restriction) => {
    const persistedValue = Number(persistedRestrictionValueMap.get(restriction.restriction));
    const expectedValue = Number(restriction.value);
    if (!Number.isFinite(expectedValue)) {
      return false;
    }
    return Number.isFinite(persistedValue) && Math.trunc(persistedValue) === Math.trunc(expectedValue);
  });
  if (!hasSameRestrictions) {
    throw new Error("Pricing restrictions could not be updated in the deployed backend yet.");
  }
};

export const savePropertyChanges = async ({
  selectedTab,
  propertyId,
  form,
  capacity,
  address,
  selectedAmenityIds,
  policyRules,
  checkInDetails,
  policyAvailabilitySettings,
  pricingForm,
  bookingType,
}) => {
  const normalizedTitle = form.title.trim();
  const normalizedSubtitle = form.subtitle.trim();
  const normalizedDescription = form.description.trim();
  const isSavingAmenities = selectedTab === "Amenities";
  const isSavingPricing = selectedTab === "Pricing";
  const isSavingPolicies = selectedTab === "Policies";

  if (!normalizedTitle || !normalizedDescription) {
    throw new Error("Title and description cannot be empty.");
  }

  // A complete address sends the location, so a house number that cannot be stored stops the save from any tab.
  // Without this the location would be left out of the request and the rest would save as if all was well.
  const houseNumberError = getHouseNumberError(address.houseNumber);
  if (houseNumberError) {
    throw new Error(houseNumberError);
  }

  const normalizedPricingForm = normalizePricingForm(pricingForm);
  const normalizedCheckInDetails = normalizeCheckInDetails(checkInDetails);
  const normalizedPolicyAvailabilitySettings = normalizePolicyAvailabilitySettings(policyAvailabilitySettings);
  if (isSavingPricing && normalizedPricingForm.nightlyRate < PRICING_MIN_NIGHTLY_RATE_FOR_SAVE) {
    throw new Error(`Nightly rate must be at least EUR ${PRICING_MIN_NIGHTLY_RATE_FOR_SAVE}.`);
  }
  const pricingPayload = isSavingPricing ? { roomRate: normalizedPricingForm.nightlyRate } : undefined;
  let availabilityRestrictionsPayload;
  if (isSavingPricing) {
    availabilityRestrictionsPayload = buildPricingRestrictionsPayload(normalizedPricingForm);
  } else if (isSavingPolicies) {
    availabilityRestrictionsPayload = buildPolicyAvailabilityRestrictionsPayload(normalizedPolicyAvailabilitySettings);
  }
  const amenitiesPayload = isSavingAmenities ? selectedAmenityIds.map(String) : undefined;
  const rulesPayload = isSavingPolicies
    ? Object.keys(policyRules).map((ruleName) => ({
        rule: ruleName,
        value: Boolean(policyRules[ruleName]),
      }))
    : undefined;
  const checkInPayload = isSavingPolicies ? normalizedCheckInDetails : undefined;
  const cancellationPolicyPayload = isSavingPolicies ? getSelectedCancellationPolicy(rulesPayload) : undefined;

  const response = await fetch(`${PROPERTY_API_BASE}/overview`, {
    method: "PATCH",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      title: normalizedTitle,
      subtitle: normalizedSubtitle,
      description: normalizedDescription,
      bookingType: bookingType === "inquiry" || bookingType === "direct" ? bookingType : undefined,
      capacity: {
        spaceType: capacity.propertyType || "Entire house",
        guests: normalizeCapacityValue(capacity.guests),
        bedrooms: normalizeCapacityValue(capacity.bedrooms),
        beds: normalizeCapacityValue(capacity.beds),
        bathrooms: normalizeCapacityValue(capacity.bathrooms),
      },
      location: getLocationPayload(address),
      amenities: amenitiesPayload,
      rules: rulesPayload,
      cancellationPolicy: cancellationPolicyPayload,
      checkIn: checkInPayload,
      pricing: pricingPayload,
      availabilityRestrictions: availabilityRestrictionsPayload,
    }),
  });

  if (!response.ok) {
    const apiErrorMessage = await getApiErrorMessage(response, "Failed to save property overview.");
    throw new Error(apiErrorMessage);
  }

  if (isSavingAmenities) {
    await verifyAmenities(propertyId, amenitiesPayload);
  }

  if (isSavingPolicies) {
    await verifyPolicies(propertyId, rulesPayload, checkInPayload, availabilityRestrictionsPayload);
  }

  if (isSavingPricing) {
    await verifyPricing(propertyId, pricingPayload, availabilityRestrictionsPayload);
  }

  return {
    normalizedForm: {
      title: normalizedTitle,
      subtitle: normalizedSubtitle,
      description: normalizedDescription,
    },
    normalizedPricingForm,
    normalizedCheckInDetails,
    normalizedPolicyAvailabilitySettings,
    successMessage: getSaveSuccessMessage(selectedTab),
  };
};

const requestPhotoUploadSlots = async ({ propertyId, orderedPendingPhotos }) => {
  const presignResponse = await fetch(`${PROPERTY_API_BASE}/images/presign`, {
    method: "POST",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      files: orderedPendingPhotos.map((photo) => ({
        contentType: photo.contentType,
        size: photo.size,
      })),
    }),
  });

  if (!presignResponse.ok) {
    const message = await getApiErrorMessage(presignResponse, "Failed to prepare photo upload.");
    throw new Error(message);
  }

  const presignData = await presignResponse.json();
  const uploads = Array.isArray(presignData?.uploads) ? presignData.uploads : [];
  if (uploads.length !== orderedPendingPhotos.length) {
    throw new Error("Photo upload preparation returned an unexpected response.");
  }
  return uploads;
};

const uploadPendingPhotosToStorage = async ({ uploads, orderedPendingPhotos }) => {
  await Promise.all(
    uploads.map(async (upload, index) => {
      const uploadResponse = await fetch(upload.url, {
        method: "PUT",
        headers: {
          "Content-Type": upload.contentType,
        },
        body: orderedPendingPhotos[index].file,
      });
      if (!uploadResponse.ok) {
        throw new Error(`Failed to upload photo (${uploadResponse.status}).`);
      }
    })
  );
};

const confirmPendingPhotoUploads = async ({ propertyId, uploads, orderedPendingPhotos, pendingOrderPosition }) => {
  for (let startIndex = 0; startIndex < uploads.length; startIndex += CONFIRM_BATCH_SIZE) {
    const uploadBatch = uploads.slice(startIndex, startIndex + CONFIRM_BATCH_SIZE);
    const confirmResponse = await fetch(`${PROPERTY_API_BASE}/images/confirm`, {
      method: "POST",
      headers: {
        Authorization: getAccessToken(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        propertyId,
        images: uploadBatch.map((upload, batchIndex) => {
          const globalIndex = startIndex + batchIndex;
          return {
            imageId: upload.imageId,
            originalKey: upload.key,
            sortOrder: pendingOrderPosition.get(orderedPendingPhotos[globalIndex].id) ?? globalIndex,
          };
        }),
      }),
    });

    if (!confirmResponse.ok) {
      const message = await getApiErrorMessage(confirmResponse, "Failed to finalize photo upload.");
      throw new Error(message);
    }
  }
};

const uploadPendingPropertyPhotos = async ({ propertyId, orderedPendingPhotos, pendingOrderPosition }) => {
  const uploads = await requestPhotoUploadSlots({ propertyId, orderedPendingPhotos });
  await uploadPendingPhotosToStorage({ uploads, orderedPendingPhotos });
  await confirmPendingPhotoUploads({
    propertyId,
    uploads,
    orderedPendingPhotos,
    pendingOrderPosition,
  });
  return new Map(orderedPendingPhotos.map((photo, index) => [photo.id, String(uploads[index]?.imageId || "")]));
};

const persistPropertyPhotoOrder = async ({ propertyId, finalPersistedOrder }) => {
  if (finalPersistedOrder.length === 0) {
    return;
  }

  const orderResponse = await fetch(`${PROPERTY_API_BASE}/images/order`, {
    method: "PATCH",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      images: finalPersistedOrder.map((imageId, sortOrder) => ({
        imageId,
        sortOrder,
      })),
    }),
  });

  if (!orderResponse.ok) {
    const message = await getApiErrorMessage(orderResponse, "Failed to update photo order.");
    throw new Error(message);
  }
};

export const savePropertyPhotos = async ({
  propertyId,
  existingPhotos,
  pendingPhotos,
  photoOrderIds,
  hasPhotoOrderChanges,
}) => {
  const { persistedPhotos, queuedPhotos, existingById, normalizedOrderIds, orderedPendingPhotos } =
    normalizePhotoSaveInput({
      existingPhotos,
      pendingPhotos,
      photoOrderIds,
    });

  if (persistedPhotos.length + queuedPhotos.length > MAX_PROPERTY_IMAGES) {
    throw new Error(`A listing can have up to ${MAX_PROPERTY_IMAGES} photos.`);
  }

  if (orderedPendingPhotos.length === 0 && !hasPhotoOrderChanges) {
    return buildNoPhotoChangesResult({ existingPhotos, pendingPhotos, photoOrderIds });
  }

  const pendingOrderPosition = new Map(normalizedOrderIds.map((photoId, index) => [photoId, index]));
  const pendingIdToPersistedId =
    orderedPendingPhotos.length > 0
      ? await uploadPendingPropertyPhotos({
          propertyId,
          orderedPendingPhotos,
          pendingOrderPosition,
        })
      : new Map();
  const finalPersistedOrder = buildFinalPersistedPhotoOrder({
    normalizedOrderIds,
    existingById,
    pendingIdToPersistedId,
  });

  await persistPropertyPhotoOrder({ propertyId, finalPersistedOrder });

  const verificationData = await fetchPropertySnapshot(propertyId);
  const refreshedPhotos = mapPropertyImagesToState(verificationData?.images);
  const uploadedPhotoCount = orderedPendingPhotos.length;

  return {
    nextExistingPhotos: refreshedPhotos,
    nextPendingPhotos: [],
    nextPhotoOrderIds: refreshedPhotos.map((photo) => photo.id),
    successMessage: getPhotoSaveSuccessMessage(uploadedPhotoCount),
    didUpload: uploadedPhotoCount > 0,
    didReorder: hasPhotoOrderChanges,
  };
};

export const deletePropertyPhoto = async ({ propertyId, imageId }) => {
  const response = await fetch(`${PROPERTY_API_BASE}/images`, {
    method: "DELETE",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      imageId,
    }),
  });

  if (!response.ok) {
    const apiErrorMessage = await getApiErrorMessage(response, "Failed to delete photo.");
    throw new Error(apiErrorMessage);
  }

  const verificationData = await fetchPropertySnapshot(propertyId);
  const refreshedPhotos = mapPropertyImagesToState(verificationData?.images);
  const stillExists = refreshedPhotos.some((photo) => photo.id === imageId);
  if (stillExists) {
    throw new Error("Photo deletion could not be confirmed on deployed backend yet.");
  }
  return refreshedPhotos;
};

export const deletePropertyListing = async ({ propertyId, reasonIds = [] }) => {
  const response = await fetch(`${PROPERTY_API_BASE}`, {
    method: "DELETE",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      property: propertyId,
      reasons: Array.isArray(reasonIds) ? reasonIds : [],
    }),
  });

  if (!response.ok) {
    const apiErrorMessage = await getApiErrorMessage(response, "Failed to delete property.");
    throw new Error(apiErrorMessage);
  }

  const rawBody = await response.text();
  if (!rawBody) {
    return {
      result: "deleted",
      propertyId,
    };
  }

  try {
    const parsedBody = JSON.parse(rawBody);
    if (parsedBody && typeof parsedBody === "object") {
      return parsedBody;
    }
  } catch {
    // No-op: default to deleted result below.
  }

  return {
    result: "deleted",
    propertyId,
  };
};

export const updatePropertyLifecycleStatus = async ({ propertyId, status }) => {
  const normalizedStatus = String(status || "").toUpperCase();
  const response = await fetch(`${PROPERTY_API_BASE}`, {
    method: "PATCH",
    headers: {
      Authorization: getAccessToken(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      propertyId,
      property: propertyId,
      status: normalizedStatus,
    }),
  });

  if (!response.ok) {
    const apiErrorMessage = await getApiErrorMessage(response, "Failed to update listing status.");
    throw new Error(apiErrorMessage);
  }

  // Older deploys answer 204 without a body, so the requested status is the best answer available.
  const rawBody = await response.text();
  try {
    const reportedStatus = JSON.parse(rawBody)?.status;
    if (typeof reportedStatus === "string" && reportedStatus.trim()) {
      return { status: reportedStatus.trim().toUpperCase() };
    }
  } catch {
    // No-op: fall back to the requested status below.
  }

  return { status: normalizedStatus };
};
