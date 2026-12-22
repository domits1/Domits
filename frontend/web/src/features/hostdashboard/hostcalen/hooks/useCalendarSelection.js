import { useEffect, useMemo, useRef, useState } from "react";
import { getAccessToken } from "../../../../services/getAccessToken";
import { PROPERTY_API_BASE } from "../../hostproperty/constants";
import { getWeekdayDateKeys } from "../utils/date";

import {
  getKeyRangeInclusive,
  keyToDateNumber,
  keyToUtcDate,
  utcDateToKey,
} from "./hostCalendarHelpers";

const dateNumberToKey = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return "";
  }
  const normalized = String(Math.trunc(parsed));
  if (normalized.length !== 8) {
    return "";
  }
  return `${normalized.slice(0, 4)}-${normalized.slice(4, 6)}-${normalized.slice(6, 8)}`;
};

const MIXED_RESTRICTION_VALUE = "mixed";
const INHERIT_RESTRICTION_VALUE = "inherit";
const TRUE_RESTRICTION_VALUE = "true";
const FALSE_RESTRICTION_VALUE = "false";
const EMPTY_PRICE_OVERRIDES = {};
const EVERY_WEEKDAY = [0, 1, 2, 3, 4, 5, 6];
export const CALENDAR_SAVE_FAILED_MESSAGE =
  "Your calendar change could not be saved. The calendar shows the saved values again.";

const CALENDAR_RESTRICTION_FIELDS = [
  "stopSell",
  "closedToArrival",
  "closedToDeparture",
  "minStay",
  "maxStay",
];

const createEmptyRestrictionOverride = () => ({
  stopSell: null,
  closedToArrival: null,
  closedToDeparture: null,
  minStay: null,
  maxStay: null,
});

const createSelectionRestrictionsForm = () => ({
  stopSell: INHERIT_RESTRICTION_VALUE,
  closedToArrival: INHERIT_RESTRICTION_VALUE,
  closedToDeparture: INHERIT_RESTRICTION_VALUE,
  minStay: "",
  maxStay: "",
});

const normalizeNullableBoolean = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (value === 1) {
      return true;
    }
    if (value === 0) {
      return false;
    }
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === TRUE_RESTRICTION_VALUE || normalized === "1") {
      return true;
    }
    if (normalized === FALSE_RESTRICTION_VALUE || normalized === "0") {
      return false;
    }
  }
  return null;
};

const normalizeNullableStay = (value) => {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.trunc(parsed);
};

const readOverrideField = (source, camelField, snakeField) => {
  if (!source || typeof source !== "object") {
    return undefined;
  }
  return source[camelField] === undefined ? source[snakeField] : source[camelField];
};

const normalizeRestrictionOverride = (source = {}) => ({
  stopSell: normalizeNullableBoolean(readOverrideField(source, "stopSell", "stop_sell")),
  closedToArrival: normalizeNullableBoolean(
    readOverrideField(source, "closedToArrival", "closed_to_arrival")
  ),
  closedToDeparture: normalizeNullableBoolean(
    readOverrideField(source, "closedToDeparture", "closed_to_departure")
  ),
  minStay: normalizeNullableStay(readOverrideField(source, "minStay", "min_stay")),
  maxStay: normalizeNullableStay(readOverrideField(source, "maxStay", "max_stay")),
});

const hasRestrictionOverrideValue = (restriction) =>
  CALENDAR_RESTRICTION_FIELDS.some((field) => restriction?.[field] !== null && restriction?.[field] !== undefined);

const hasDirtyFields = (dirtyFields) => (dirtyFields ? Object.values(dirtyFields).some(Boolean) : false);

const getSelectedDateKeySignature = (dateKeys) => (Array.isArray(dateKeys) ? dateKeys.join("|") : "");

const mergeServerMapPreservingKeys = (serverMap, previousMap, keysToPreserve) => {
  const next = serverMap ? { ...serverMap } : {};
  const previous = previousMap && typeof previousMap === "object" ? previousMap : null;
  (Array.isArray(keysToPreserve) ? keysToPreserve : []).forEach((key) => {
    if (previous && Object.hasOwn(previous, key)) {
      next[key] = previous[key];
    } else if (Object.hasOwn(next, key)) {
      delete next[key];
    }
  });
  return next;
};

const getRestrictionForKey = (restrictionsByKey, key) => {
  if (!restrictionsByKey || typeof restrictionsByKey !== "object") {
    return createEmptyRestrictionOverride();
  }
  return normalizeRestrictionOverride(restrictionsByKey[key]);
};

const buildOverridePayload = (dateKeys, availabilityByKey, priceByKey, restrictionsByKey, priceLabsIgnoredByKey = {}) =>
  (Array.isArray(dateKeys) ? dateKeys : [])
    .map((key) => {
      const date = keyToDateNumber(key);
      if (!date) {
        return null;
      }
      const nightlyPriceRaw = Number(priceByKey?.[key]);
      const nightlyPrice =
        Number.isFinite(nightlyPriceRaw) && nightlyPriceRaw > 0 ? Math.trunc(nightlyPriceRaw) : null;
      const priceLabsIgnored = Object.hasOwn(priceLabsIgnoredByKey, key) ? priceLabsIgnoredByKey[key] : null;
      return {
        date,
        isAvailable: Object.hasOwn(availabilityByKey, key) ? Boolean(availabilityByKey[key]) : null,
        nightlyPrice,
        priceLabsIgnored,
        ...getRestrictionForKey(restrictionsByKey, key),
      };
    })
    .filter(Boolean);

const parseOverrideResponse = (overrides) => {
  const availabilityByKey = {};
  const priceByKey = {};
  const priceLabsByKey = {};
  const appliedByKey = {};
  const ignoredByKey = {};
  const restrictionsByKey = {};
  (Array.isArray(overrides) ? overrides : []).forEach((override) => {
    const key = dateNumberToKey(
      override?.date ?? readOverrideField(override, "calendarDate", "calendar_date")
    );
    if (!key) {
      return;
    }
    const isAvailable = readOverrideField(override, "isAvailable", "is_available");
    if (isAvailable !== null && isAvailable !== undefined) {
      availabilityByKey[key] = Boolean(isAvailable);
    }
    const nightlyPrice = Number(readOverrideField(override, "nightlyPrice", "nightly_price"));
    if (Number.isFinite(nightlyPrice) && nightlyPrice > 0) {
      priceByKey[key] = Math.trunc(nightlyPrice);
    }
    // PriceLabs price suggestion (set by webhook, requires host approval)
    const priceLabsPrice = Number(readOverrideField(override, "priceLabsPrice", "pricelabs_price"));
    const isIgnored = Boolean(readOverrideField(override, "priceLabsIgnored", "pricelabs_ignored"));
    const isApplied =
      Number.isFinite(priceLabsPrice) && priceLabsPrice > 0 &&
      Number.isFinite(nightlyPrice) && nightlyPrice > 0 &&
      Math.trunc(nightlyPrice) === Math.trunc(priceLabsPrice) &&
      !isIgnored;

    if (isApplied) {
      appliedByKey[key] = Math.trunc(priceLabsPrice);
    }
    if (isIgnored) {
      // Store the suggested price (when known) so an undo can restore the suggestion instantly.
      ignoredByKey[key] =
        Number.isFinite(priceLabsPrice) && priceLabsPrice > 0 ? Math.trunc(priceLabsPrice) : true;
    }
    // Only show as active suggestion if: pl price exists, not applied, not ignored
    if (Number.isFinite(priceLabsPrice) && priceLabsPrice > 0 && !isApplied && !isIgnored) {
      priceLabsByKey[key] = Math.trunc(priceLabsPrice);
    }
    const restriction = normalizeRestrictionOverride(override);
    if (hasRestrictionOverrideValue(restriction)) {
      restrictionsByKey[key] = restriction;
    }
  });
  return { availabilityByKey, priceByKey, priceLabsByKey, appliedByKey, ignoredByKey, restrictionsByKey };
};

const valuesAreEqual = (left, right) => left === right;

const resolveCommonRestrictionValue = (dateKeys, restrictionsByKey, field) => {
  const keys = Array.isArray(dateKeys) ? dateKeys : [];
  if (!keys.length) {
    return null;
  }

  const firstValue = getRestrictionForKey(restrictionsByKey, keys[0])?.[field] ?? null;
  const hasMixedValues = keys.some((key) => {
    const value = getRestrictionForKey(restrictionsByKey, key)?.[field] ?? null;
    return !valuesAreEqual(value, firstValue);
  });

  return hasMixedValues ? MIXED_RESTRICTION_VALUE : firstValue;
};

const toBooleanFormValue = (value) => {
  if (value === MIXED_RESTRICTION_VALUE) {
    return MIXED_RESTRICTION_VALUE;
  }
  if (value === true) {
    return TRUE_RESTRICTION_VALUE;
  }
  if (value === false) {
    return FALSE_RESTRICTION_VALUE;
  }
  return INHERIT_RESTRICTION_VALUE;
};

const buildSelectionRestrictionSnapshot = (dateKeys, restrictionsByKey) => {
  const stopSell = resolveCommonRestrictionValue(dateKeys, restrictionsByKey, "stopSell");
  const closedToArrival = resolveCommonRestrictionValue(dateKeys, restrictionsByKey, "closedToArrival");
  const closedToDeparture = resolveCommonRestrictionValue(dateKeys, restrictionsByKey, "closedToDeparture");
  const minStay = resolveCommonRestrictionValue(dateKeys, restrictionsByKey, "minStay");
  const maxStay = resolveCommonRestrictionValue(dateKeys, restrictionsByKey, "maxStay");

  return {
    form: {
      stopSell: toBooleanFormValue(stopSell),
      closedToArrival: toBooleanFormValue(closedToArrival),
      closedToDeparture: toBooleanFormValue(closedToDeparture),
      minStay: minStay === MIXED_RESTRICTION_VALUE || minStay === null ? "" : String(minStay),
      maxStay: maxStay === MIXED_RESTRICTION_VALUE || maxStay === null ? "" : String(maxStay),
    },
    mixedFields: {
      stopSell: stopSell === MIXED_RESTRICTION_VALUE,
      closedToArrival: closedToArrival === MIXED_RESTRICTION_VALUE,
      closedToDeparture: closedToDeparture === MIXED_RESTRICTION_VALUE,
      minStay: minStay === MIXED_RESTRICTION_VALUE,
      maxStay: maxStay === MIXED_RESTRICTION_VALUE,
    },
  };
};

const isValidOptionalStayInput = (value) => {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return true;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0;
};

const formBooleanToRestrictionValue = (value) => {
  if (value === TRUE_RESTRICTION_VALUE) {
    return true;
  }
  if (value === FALSE_RESTRICTION_VALUE) {
    return false;
  }
  return null;
};

const formStayToRestrictionValue = (value) => {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  return Math.trunc(Number(value));
};

export const useCalendarSelection = ({
  cursor,
  monthGrid,
  selectWholeGrid = false,
  selectedPropertyId,
  pricingSnapshot,
  availabilityRanges,
  externalBlockedDates,
  bookedDateKeysByPropertyId,
}) => {
  const [availabilityOverrides, setAvailabilityOverrides] = useState({});
  const [priceOverridesByPropertyId, setPriceOverridesByPropertyId] = useState({});
  const [priceLabsOverridesByPropertyId, setPriceLabsOverridesByPropertyId] = useState({});
  const [priceLabsAppliedByPropertyId, setPriceLabsAppliedByPropertyId] = useState({});
  const [priceLabsIgnoredByPropertyId, setPriceLabsIgnoredByPropertyId] = useState({});
  const [restrictionOverrides, setRestrictionOverrides] = useState({});
  const [reloadKey, setReloadKey] = useState(0);
  const [calendarSaveError, setCalendarSaveError] = useState("");
  const [selectionPriceInput, setSelectionPriceInput] = useState("");
  const [selectionPriceDirty, setSelectionPriceDirty] = useState(false);
  const [selectionRestrictionsForm, setSelectionRestrictionsForm] = useState(
    createSelectionRestrictionsForm
  );
  const [selectionRestrictionDirtyFields, setSelectionRestrictionDirtyFields] = useState({});
  const [pendingSelectionStartKey, setPendingSelectionStartKey] = useState(null);
  const [selectedDateKeys, setSelectedDateKeys] = useState([]);
  const latestSelectedDateKeysRef = useRef([]);
  const localOverrideVersionRef = useRef(0);
  const restrictionDraftSelectionKeyRef = useRef("");

  const markLocalOverrideTouched = () => {
    localOverrideVersionRef.current += 1;
  };

  // The calendar shows a change before the server confirms it, so a failed save has to
  // reload the stored values; otherwise the host sees dates the server never saved.
  const handleSaveFailure = (error) => {
    console.error(error?.message || error);
    setCalendarSaveError(CALENDAR_SAVE_FAILED_MESSAGE);
    setReloadKey((key) => key + 1);
  };

  useEffect(() => {
    latestSelectedDateKeysRef.current = Array.isArray(selectedDateKeys) ? selectedDateKeys : [];
  }, [selectedDateKeys]);

  const persistOverrides = async (
    propertyId,
    dateKeys,
    availabilityByKey,
    priceByKey,
    restrictionsByKey,
    priceLabsIgnoredByKey = {}
  ) => {
    const token = getAccessToken();
    if (!token || !propertyId) {
      return false;
    }

    const overrides = buildOverridePayload(dateKeys, availabilityByKey, priceByKey, restrictionsByKey, priceLabsIgnoredByKey);
    if (!overrides.length) {
      return false;
    }

    setCalendarSaveError("");
    const response = await fetch(`${PROPERTY_API_BASE}/calendar/overrides`, {
      method: "PATCH",
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        propertyId,
        overrides,
      }),
    });

    if (!response.ok) {
      throw new Error(`Could not save date overrides (${response.status}).`);
    }

    const body = await response.json();
    const {
      availabilityByKey: confirmedAvailability,
      priceByKey: confirmedPrice,
      priceLabsByKey: confirmedPriceLabs,
      appliedByKey: confirmedApplied,
      ignoredByKey: confirmedIgnored,
      restrictionsByKey: confirmedRestrictions,
    } = parseOverrideResponse(body?.overrides);

    setAvailabilityOverrides((previous) => {
      const next = { ...previous };
      dateKeys.forEach((key) => {
        if (Object.hasOwn(next, key)) {
          delete next[key];
        }
      });
      Object.entries(confirmedAvailability).forEach(([key, value]) => {
        next[key] = value;
      });
      return next;
    });

    setPriceOverridesByPropertyId((previous) => {
      const next = { ...previous };
      const existing = next[propertyId];
      const propertyPrices = existing && typeof existing === "object" ? { ...existing } : {};
      dateKeys.forEach((key) => {
        if (Object.hasOwn(propertyPrices, key)) {
          delete propertyPrices[key];
        }
      });
      Object.entries(confirmedPrice).forEach(([key, value]) => {
        propertyPrices[key] = value;
      });
      next[propertyId] = propertyPrices;
      return next;
    });

    setPriceLabsOverridesByPropertyId((previous) => {
      const next = { ...previous };
      const existing = next[propertyId];
      const propertyLabsPrices = existing && typeof existing === "object" ? { ...existing } : {};
      dateKeys.forEach((key) => {
        if (Object.hasOwn(propertyLabsPrices, key)) {
          delete propertyLabsPrices[key];
        }
      });
      Object.entries(confirmedPriceLabs).forEach(([key, value]) => {
        propertyLabsPrices[key] = value;
      });
      next[propertyId] = propertyLabsPrices;
      return next;
    });

    setPriceLabsAppliedByPropertyId((previous) => {
      const next = { ...previous };
      const existing = next[propertyId];
      const propertyApplied = existing && typeof existing === "object" ? { ...existing } : {};
      dateKeys.forEach((key) => {
        if (Object.hasOwn(propertyApplied, key)) {
          delete propertyApplied[key];
        }
      });
      Object.entries(confirmedApplied).forEach(([key, value]) => {
        propertyApplied[key] = value;
      });
      next[propertyId] = propertyApplied;
      return next;
    });

    setPriceLabsIgnoredByPropertyId((previous) => {
      const next = { ...previous };
      const existing = next[propertyId];
      const propertyIgnored = existing && typeof existing === "object" ? { ...existing } : {};
      dateKeys.forEach((key) => {
        if (Object.hasOwn(propertyIgnored, key)) {
          delete propertyIgnored[key];
        }
      });
      Object.entries(confirmedIgnored).forEach(([key, value]) => {
        propertyIgnored[key] = value;
      });
      next[propertyId] = propertyIgnored;
      return next;
    });

    setRestrictionOverrides((previous) => {
      const next = { ...previous };
      dateKeys.forEach((key) => {
        if (Object.hasOwn(next, key)) {
          delete next[key];
        }
      });
      Object.entries(confirmedRestrictions).forEach(([key, value]) => {
        next[key] = value;
      });
      return next;
    });

    return true;
  };

  const currentMonthKeys = useMemo(() => {
    const keys = (Array.isArray(monthGrid) ? monthGrid : [])
      .flat()
      .filter((date) => {
        if (selectWholeGrid) {
          return true;
        }
        const year = date.getUTCFullYear();
        const month = date.getUTCMonth();
        return year === cursor.getUTCFullYear() && month === cursor.getUTCMonth();
      })
      .map((date) => utcDateToKey(date));
    return new Set(keys);
  }, [monthGrid, cursor, selectWholeGrid]);

  useEffect(() => {
    if (selectedDateKeys.some((key) => !currentMonthKeys.has(key))) {
      setSelectedDateKeys([]);
      setPendingSelectionStartKey(null);
    }
  }, [currentMonthKeys, selectedDateKeys]);

  const bookedDateKeys = useMemo(
    () => new Set(bookedDateKeysByPropertyId?.[selectedPropertyId] || []),
    [bookedDateKeysByPropertyId, selectedPropertyId]
  );

  const selectedPropertyPriceOverrides = useMemo(
    () => priceOverridesByPropertyId?.[selectedPropertyId] || EMPTY_PRICE_OVERRIDES,
    [priceOverridesByPropertyId, selectedPropertyId]
  );

  const selectedPropertyPriceLabsOverrides = useMemo(
    () => priceLabsOverridesByPropertyId?.[selectedPropertyId] || EMPTY_PRICE_OVERRIDES,
    [priceLabsOverridesByPropertyId, selectedPropertyId]
  );

  const selectedPropertyPriceLabsApplied = useMemo(
    () => priceLabsAppliedByPropertyId?.[selectedPropertyId] || EMPTY_PRICE_OVERRIDES,
    [priceLabsAppliedByPropertyId, selectedPropertyId]
  );

  const selectedPropertyPriceLabsIgnored = useMemo(
    () => priceLabsIgnoredByPropertyId?.[selectedPropertyId] || EMPTY_PRICE_OVERRIDES,
    [priceLabsIgnoredByPropertyId, selectedPropertyId]
  );

  const getBasePriceForDateKey = (key) => {
    const date = keyToUtcDate(key);
    if (!date) {
      return pricingSnapshot.nightlyRate;
    }
    const isWeekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    return isWeekend ? pricingSnapshot.weekendRate : pricingSnapshot.nightlyRate;
  };

  const getDayPrice = (key) => {
    const override = Number(selectedPropertyPriceOverrides[key]);
    if (Number.isFinite(override) && override > 0) {
      return Math.trunc(override);
    }
    return getBasePriceForDateKey(key);
  };

  const isDateAvailable = (key) => {
    if (externalBlockedDates.has(key) || bookedDateKeys.has(key)) {
      return false;
    }

    if (Object.hasOwn(availabilityOverrides, key)) {
      return Boolean(availabilityOverrides[key]);
    }

    const dateNumber = keyToDateNumber(key);
    if (!dateNumber) {
      return false;
    }

    if (!availabilityRanges.length) {
      return true;
    }

    return availabilityRanges.some((range) => dateNumber >= range.start && dateNumber <= range.end);
  };

  const selectedAvailabilityStats = useMemo(() => {
    const keys = Array.isArray(selectedDateKeys) ? selectedDateKeys : [];
    if (!keys.length) {
      return { total: 0, available: 0, allAvailable: false };
    }

    const availableCount = keys.reduce((count, key) => count + (isDateAvailable(key) ? 1 : 0), 0);

    return {
      total: keys.length,
      available: availableCount,
      allAvailable: availableCount === keys.length,
    };
  }, [selectedDateKeys, availabilityRanges, availabilityOverrides, externalBlockedDates, bookedDateKeys]);

  const parsedSelectionPriceInput = Number(selectionPriceInput);
  const canSaveSelectionPrice =
    selectionPriceDirty &&
    selectedDateKeys.length > 0 &&
    Number.isFinite(parsedSelectionPriceInput) &&
    parsedSelectionPriceInput >= 2;
  const selectionRestrictionsDirty = hasDirtyFields(selectionRestrictionDirtyFields);
  const selectedDateKeySignature = useMemo(
    () => getSelectedDateKeySignature(selectedDateKeys),
    [selectedDateKeys]
  );

  useEffect(() => {
    if (!selectedDateKeys.length) {
      setSelectionPriceInput("");
      setSelectionPriceDirty(false);
      setSelectionRestrictionsForm(createSelectionRestrictionsForm());
      setSelectionRestrictionDirtyFields({});
      return;
    }

    const firstPrice = getDayPrice(selectedDateKeys[0]);
    const hasSamePrice = selectedDateKeys.every((key) => getDayPrice(key) === firstPrice);
    setSelectionPriceInput(hasSamePrice ? String(firstPrice) : "");
    setSelectionPriceDirty(false);
  }, [selectedDateKeys, selectedPropertyPriceOverrides, pricingSnapshot.nightlyRate, pricingSnapshot.weekendRate]);

  const selectedRestrictionSnapshot = useMemo(
    () => buildSelectionRestrictionSnapshot(selectedDateKeys, restrictionOverrides),
    [selectedDateKeys, restrictionOverrides]
  );

  useEffect(() => {
    if (!selectedDateKeySignature) {
      restrictionDraftSelectionKeyRef.current = "";
      setSelectionRestrictionsForm(createSelectionRestrictionsForm());
      setSelectionRestrictionDirtyFields({});
      return;
    }

    const selectedDatesChanged = restrictionDraftSelectionKeyRef.current !== selectedDateKeySignature;
    if (!selectedDatesChanged && selectionRestrictionsDirty) {
      return;
    }

    restrictionDraftSelectionKeyRef.current = selectedDateKeySignature;
    setSelectionRestrictionsForm(selectedRestrictionSnapshot.form);
    setSelectionRestrictionDirtyFields({});
  }, [selectedDateKeySignature, selectedRestrictionSnapshot, selectionRestrictionsDirty]);

  useEffect(() => {
    let mounted = true;

    const loadOverrides = async () => {
      if (!selectedPropertyId) {
        return;
      }
      const token = getAccessToken();
      if (!token) {
        return;
      }
      const requestStartedAtLocalVersion = localOverrideVersionRef.current;

      try {
        const response = await fetch(
          `${PROPERTY_API_BASE}/calendar/overrides?propertyId=${encodeURIComponent(selectedPropertyId)}`,
          {
            method: "GET",
            headers: {
              Authorization: token,
            },
          }
        );
        if (!response.ok) {
          throw new Error(`Could not load date overrides (${response.status}).`);
        }
        const body = await response.json();
        if (!mounted) {
          return;
        }
        const { availabilityByKey, priceByKey, priceLabsByKey, appliedByKey, ignoredByKey, restrictionsByKey } = parseOverrideResponse(body?.overrides);
        const localOverridesChangedDuringRequest =
          localOverrideVersionRef.current !== requestStartedAtLocalVersion;
        const selectedKeysToPreserve = localOverridesChangedDuringRequest
          ? latestSelectedDateKeysRef.current
          : [];

        setAvailabilityOverrides((previous) =>
          localOverridesChangedDuringRequest
            ? mergeServerMapPreservingKeys(availabilityByKey, previous, selectedKeysToPreserve)
            : availabilityByKey
        );
        setRestrictionOverrides((previous) =>
          localOverridesChangedDuringRequest
            ? mergeServerMapPreservingKeys(restrictionsByKey, previous, selectedKeysToPreserve)
            : restrictionsByKey
        );
        setPriceOverridesByPropertyId((previous) => ({
          ...previous,
          [selectedPropertyId]: localOverridesChangedDuringRequest
            ? mergeServerMapPreservingKeys(
                priceByKey,
                previous?.[selectedPropertyId],
                selectedKeysToPreserve
              )
            : priceByKey,
        }));
        setPriceLabsOverridesByPropertyId((previous) => ({
          ...previous,
          [selectedPropertyId]: priceLabsByKey,
        }));
        setPriceLabsAppliedByPropertyId((previous) => ({
          ...previous,
          [selectedPropertyId]: appliedByKey,
        }));
        setPriceLabsIgnoredByPropertyId((previous) => ({
          ...previous,
          [selectedPropertyId]: ignoredByKey,
        }));
      } catch (error) {
        console.error(error?.message || error);
      }
    };

    loadOverrides();

    return () => {
      mounted = false;
    };
  }, [selectedPropertyId, reloadKey]);

  useEffect(() => {
    setAvailabilityOverrides({});
    setRestrictionOverrides({});
    setPriceLabsOverridesByPropertyId({});
    setPriceLabsAppliedByPropertyId({});
    setPriceLabsIgnoredByPropertyId({});
    setSelectionPriceInput("");
    setSelectionPriceDirty(false);
    setSelectionRestrictionsForm(createSelectionRestrictionsForm());
    setSelectionRestrictionDirtyFields({});
    setPendingSelectionStartKey(null);
    setSelectedDateKeys([]);
    setCalendarSaveError("");
    restrictionDraftSelectionKeyRef.current = "";
  }, [selectedPropertyId]);

  const resetSelectionState = () => {
    setAvailabilityOverrides({});
    setRestrictionOverrides({});
    setSelectionPriceInput("");
    setSelectionPriceDirty(false);
    setSelectionRestrictionsForm(createSelectionRestrictionsForm());
    setSelectionRestrictionDirtyFields({});
    setPendingSelectionStartKey(null);
    setSelectedDateKeys([]);
    restrictionDraftSelectionKeyRef.current = "";
  };

  const handleDateSelect = (dateContext) => {
    const key = String(dateContext?.key || "");
    if (!key) {
      return;
    }
    if (!currentMonthKeys.has(key)) {
      return;
    }

    if (pendingSelectionStartKey) {
      if (pendingSelectionStartKey === key) {
        setSelectedDateKeys([key]);
      } else {
        const nextKeys = getKeyRangeInclusive(pendingSelectionStartKey, key).filter((currentKey) =>
          currentMonthKeys.has(currentKey)
        );
        setSelectedDateKeys(nextKeys);
      }
      setPendingSelectionStartKey(null);
      return;
    }

    if (selectedDateKeys.length > 0) {
      setSelectedDateKeys([]);
      setPendingSelectionStartKey(key);
      return;
    }

    setPendingSelectionStartKey(key);
  };

  const settleSave = (saving, hasChange) =>
    saving.then(
      (saved) => {
        if (!saved && hasChange) {
          handleSaveFailure(new Error("Nothing was saved, there is no session or property."));
          return false;
        }
        return saved;
      },
      (error) => {
        handleSaveFailure(error);
        return false;
      }
    );

  const setAvailabilityForKeys = (keys, nextAvailability) => {
    const nextAvailabilityOverrides = { ...availabilityOverrides };
    keys.forEach((key) => {
      if (!externalBlockedDates.has(key) && !bookedDateKeys.has(key)) {
        nextAvailabilityOverrides[key] = Boolean(nextAvailability);
      }
    });

    markLocalOverrideTouched();
    setAvailabilityOverrides(nextAvailabilityOverrides);

    const hasChange = keys.some((key) => !externalBlockedDates.has(key) && !bookedDateKeys.has(key));

    return settleSave(
      persistOverrides(
        selectedPropertyId,
        keys,
        nextAvailabilityOverrides,
        selectedPropertyPriceOverrides,
        restrictionOverrides
      ),
      hasChange
    );
  };

  const handleToggleAvailability = (nextAvailability) => {
    const keys = Array.isArray(selectedDateKeys) ? selectedDateKeys : [];
    if (!keys.length) {
      return;
    }
    void setAvailabilityForKeys(keys, nextAvailability);
  };

  const handleBlockWeekdays = async ({ weekdays, fromKey, untilKey }) => {
    const keys = getWeekdayDateKeys({ weekdays, fromKey, untilKey }).filter(
      (key) => !externalBlockedDates.has(key) && !bookedDateKeys.has(key)
    );
    if (!keys.length) {
      return 0;
    }
    const saved = await setAvailabilityForKeys(keys, false);
    return saved ? keys.length : null;
  };

  const handleSetSeasonPrice = async ({ fromKey, untilKey, price }) => {
    const value = Math.trunc(Number(price));
    if (!Number.isFinite(value) || value < 2) {
      return 0;
    }
    const keys = getWeekdayDateKeys({ weekdays: EVERY_WEEKDAY, fromKey, untilKey }).filter(
      (key) => !externalBlockedDates.has(key) && !bookedDateKeys.has(key)
    );
    if (!keys.length) {
      return 0;
    }

    const nextPropertyPriceOverrides = { ...selectedPropertyPriceOverrides };
    keys.forEach((key) => {
      nextPropertyPriceOverrides[key] = value;
    });
    setPriceOverridesByPropertyId((previous) => ({
      ...previous,
      [selectedPropertyId]: nextPropertyPriceOverrides,
    }));
    markLocalOverrideTouched();

    const saved = await settleSave(
      persistOverrides(selectedPropertyId, keys, availabilityOverrides, nextPropertyPriceOverrides, restrictionOverrides),
      true
    );
    return saved ? keys.length : null;
  };

  const handleSetSeasonStay = async ({ fromKey, untilKey, minStay, maxStay }) => {
    const nextMinStay = formStayToRestrictionValue(minStay);
    const nextMaxStay = formStayToRestrictionValue(maxStay);
    const isValidStay = (value) => value === null || (Number.isFinite(value) && value >= 1);
    if (!isValidStay(nextMinStay) || !isValidStay(nextMaxStay) || (nextMinStay === null && nextMaxStay === null)) {
      return 0;
    }
    if (nextMinStay !== null && nextMaxStay !== null && nextMaxStay < nextMinStay) {
      return 0;
    }
    const keys = getWeekdayDateKeys({ weekdays: EVERY_WEEKDAY, fromKey, untilKey });
    if (!keys.length) {
      return 0;
    }

    const nextRestrictionOverrides = { ...restrictionOverrides };
    keys.forEach((key) => {
      const nextRestriction = getRestrictionForKey(nextRestrictionOverrides, key);
      if (nextMinStay !== null) {
        nextRestriction.minStay = nextMinStay;
      }
      if (nextMaxStay !== null) {
        nextRestriction.maxStay = nextMaxStay;
      }
      nextRestrictionOverrides[key] = nextRestriction;
    });
    markLocalOverrideTouched();
    setRestrictionOverrides(nextRestrictionOverrides);

    const saved = await settleSave(
      persistOverrides(selectedPropertyId, keys, availabilityOverrides, selectedPropertyPriceOverrides, nextRestrictionOverrides),
      true
    );
    return saved ? keys.length : null;
  };

  const handleSelectionPriceChange = (nextValue) => {
    setSelectionPriceInput(nextValue);
    setSelectionPriceDirty(true);
  };

  const handleSaveSelectionPrice = () => {
    if (!canSaveSelectionPrice || !selectedPropertyId) {
      return;
    }

    const value = Math.trunc(parsedSelectionPriceInput);
    const nextPropertyPriceOverrides = { ...selectedPropertyPriceOverrides };
    selectedDateKeys.forEach((key) => {
      if (!externalBlockedDates.has(key) && !bookedDateKeys.has(key)) {
        nextPropertyPriceOverrides[key] = value;
      }
    });

    setPriceOverridesByPropertyId((previous) => ({
      ...previous,
      [selectedPropertyId]: nextPropertyPriceOverrides,
    }));
    markLocalOverrideTouched();
    setSelectionPriceDirty(false);

    void persistOverrides(
      selectedPropertyId,
      selectedDateKeys,
      availabilityOverrides,
      nextPropertyPriceOverrides,
      restrictionOverrides
    ).catch(handleSaveFailure);
  };

  const removePriceLabsKeysAfterIgnore = (ignoredKeys) => {
    setPriceLabsOverridesByPropertyId((previous) => {
      const existing = previous?.[selectedPropertyId];
      if (!existing) return previous;
      const next = { ...existing };
      for (const key of ignoredKeys) {
        delete next[key];
      }
      return { ...previous, [selectedPropertyId]: next };
    });
    setPriceLabsIgnoredByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of ignoredKeys) {
        const price = Number(selectedPropertyPriceLabsOverrides?.[key]);
        next[key] = Number.isFinite(price) && price > 0 ? Math.trunc(price) : true;
      }
      return { ...previous, [selectedPropertyId]: next };
    });
  };

  const handleIgnorePriceLabsSuggestion = (dateKeys) => {
    if (!selectedPropertyId || !dateKeys?.length) {
      return;
    }
    // Optimistically update local state immediately so the user sees feedback right away
    removePriceLabsKeysAfterIgnore(dateKeys);
    markLocalOverrideTouched();
    // Persist to DB in the background
    const priceLabsIgnoredByKey = Object.fromEntries(dateKeys.map((k) => [k, true]));
    void persistOverrides(
      selectedPropertyId,
      dateKeys,
      availabilityOverrides,
      selectedPropertyPriceOverrides,
      restrictionOverrides,
      priceLabsIgnoredByKey
    ).catch(handleSaveFailure);
  };

  const handleApplyPriceLabsSuggestion = (dateKeys) => {
    if (!selectedPropertyId || !dateKeys?.length) {
      return;
    }

    // For each selected date, copy the pricelabs_price into nightly_price.
    const nextPropertyPriceOverrides = { ...selectedPropertyPriceOverrides };
    const keysToApply = [];

    dateKeys.forEach((key) => {
      if (externalBlockedDates.has(key) || bookedDateKeys.has(key)) {
        return;
      }
      const labsPrice = Number(selectedPropertyPriceLabsOverrides[key]);
      if (Number.isFinite(labsPrice) && labsPrice > 0) {
        nextPropertyPriceOverrides[key] = Math.trunc(labsPrice);
        keysToApply.push(key);
      }
    });

    if (!keysToApply.length) {
      return;
    }

    setPriceOverridesByPropertyId((previous) => ({
      ...previous,
      [selectedPropertyId]: nextPropertyPriceOverrides,
    }));
    // Optimistically remove suggestions and mark as applied
    setPriceLabsOverridesByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of keysToApply) { delete next[key]; }
      return { ...previous, [selectedPropertyId]: next };
    });
    setPriceLabsAppliedByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of keysToApply) { next[key] = nextPropertyPriceOverrides[key]; }
      return { ...previous, [selectedPropertyId]: next };
    });
    markLocalOverrideTouched();

    const priceLabsIgnoredByKey = Object.fromEntries(keysToApply.map((k) => [k, false]));
    void persistOverrides(
      selectedPropertyId,
      keysToApply,
      availabilityOverrides,
      nextPropertyPriceOverrides,
      restrictionOverrides,
      priceLabsIgnoredByKey
    ).catch(handleSaveFailure);
  };

  const handleUndoPriceLabsSuggestion = (dateKeys) => {
    if (!selectedPropertyId || !dateKeys?.length) {
      return;
    }
    const appliedMap = selectedPropertyPriceLabsApplied;
    const ignoredMap = selectedPropertyPriceLabsIgnored;
    const keysToUndo = dateKeys.filter((key) => appliedMap?.[key] || ignoredMap?.[key]);
    if (!keysToUndo.length) {
      return;
    }

    // For applied dates: remove the copied nightly price so the host's base price applies again.
    const nextPropertyPriceOverrides = { ...selectedPropertyPriceOverrides };
    for (const key of keysToUndo) {
      if (appliedMap?.[key]) {
        delete nextPropertyPriceOverrides[key];
      }
    }

    // Optimistically restore the suggestion and clear applied/ignored state.
    setPriceOverridesByPropertyId((previous) => ({
      ...previous,
      [selectedPropertyId]: nextPropertyPriceOverrides,
    }));
    setPriceLabsOverridesByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of keysToUndo) {
        const restored = Number(appliedMap?.[key] ?? ignoredMap?.[key]);
        if (Number.isFinite(restored) && restored > 0) {
          next[key] = Math.trunc(restored);
        }
      }
      return { ...previous, [selectedPropertyId]: next };
    });
    setPriceLabsAppliedByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of keysToUndo) {
        delete next[key];
      }
      return { ...previous, [selectedPropertyId]: next };
    });
    setPriceLabsIgnoredByPropertyId((previous) => {
      const next = { ...previous?.[selectedPropertyId] };
      for (const key of keysToUndo) {
        delete next[key];
      }
      return { ...previous, [selectedPropertyId]: next };
    });
    markLocalOverrideTouched();

    // Persist: pricelabs_ignored = false; for applied dates the nightly price is cleared,
    // so the row keeps its pricelabs_price and the suggestion becomes active again after reload.
    const priceLabsIgnoredByKey = Object.fromEntries(keysToUndo.map((key) => [key, false]));
    void persistOverrides(
      selectedPropertyId,
      keysToUndo,
      availabilityOverrides,
      nextPropertyPriceOverrides,
      restrictionOverrides,
      priceLabsIgnoredByKey
    ).catch(handleSaveFailure);
  };

  const handleSelectionRestrictionChange = (field, nextValue) => {
    if (!CALENDAR_RESTRICTION_FIELDS.includes(field)) {
      return;
    }
    setSelectionRestrictionsForm((previous) => ({
      ...previous,
      [field]: nextValue,
    }));
    setSelectionRestrictionDirtyFields((previous) => ({
      ...previous,
      [field]: true,
    }));
    markLocalOverrideTouched();
  };

  const canSaveSelectionRestrictions =
    selectionRestrictionsDirty &&
    selectedDateKeys.length > 0 &&
    isValidOptionalStayInput(selectionRestrictionsForm.minStay) &&
    isValidOptionalStayInput(selectionRestrictionsForm.maxStay);

  const handleSaveSelectionRestrictions = () => {
    if (!canSaveSelectionRestrictions || !selectedPropertyId) {
      return;
    }

    const nextRestrictionOverrides = { ...restrictionOverrides };
    selectedDateKeys.forEach((key) => {
      const nextRestriction = getRestrictionForKey(nextRestrictionOverrides, key);

      if (selectionRestrictionDirtyFields.stopSell) {
        nextRestriction.stopSell = formBooleanToRestrictionValue(selectionRestrictionsForm.stopSell);
      }
      if (selectionRestrictionDirtyFields.closedToArrival) {
        nextRestriction.closedToArrival = formBooleanToRestrictionValue(
          selectionRestrictionsForm.closedToArrival
        );
      }
      if (selectionRestrictionDirtyFields.closedToDeparture) {
        nextRestriction.closedToDeparture = formBooleanToRestrictionValue(
          selectionRestrictionsForm.closedToDeparture
        );
      }
      if (selectionRestrictionDirtyFields.minStay) {
        nextRestriction.minStay = formStayToRestrictionValue(selectionRestrictionsForm.minStay);
      }
      if (selectionRestrictionDirtyFields.maxStay) {
        nextRestriction.maxStay = formStayToRestrictionValue(selectionRestrictionsForm.maxStay);
      }

      if (hasRestrictionOverrideValue(nextRestriction)) {
        nextRestrictionOverrides[key] = nextRestriction;
      } else if (Object.hasOwn(nextRestrictionOverrides, key)) {
        delete nextRestrictionOverrides[key];
      }
    });

    markLocalOverrideTouched();
    setRestrictionOverrides(nextRestrictionOverrides);
    setSelectionRestrictionDirtyFields({});

    void persistOverrides(
      selectedPropertyId,
      selectedDateKeys,
      availabilityOverrides,
      selectedPropertyPriceOverrides,
      nextRestrictionOverrides
    ).catch(handleSaveFailure);
  };

  return {
    availabilityOverrides,
    restrictionOverrides,
    selectedPropertyPriceOverrides,
    selectedPropertyPriceLabsOverrides,
    selectedPropertyPriceLabsApplied,
    selectedPropertyPriceLabsIgnored,
    selectedDateKeys,
    pendingSelectionStartKey,
    bookedDateKeys,
    selectedAvailabilityStats,
    selectionPriceInput,
    selectionPriceDirty,
    canSaveSelectionPrice,
    selectionRestrictionsForm,
    selectionRestrictionMixedFields: selectedRestrictionSnapshot.mixedFields,
    selectionRestrictionsDirty,
    canSaveSelectionRestrictions,
    handleDateSelect,
    handleToggleAvailability,
    handleBlockWeekdays,
    handleSetSeasonPrice,
    handleSetSeasonStay,
    handleSelectionPriceChange,
    handleSaveSelectionPrice,
    handleApplyPriceLabsSuggestion,
    handleIgnorePriceLabsSuggestion,
    handleUndoPriceLabsSuggestion,
    handleSelectionRestrictionChange,
    handleSaveSelectionRestrictions,
    resetSelectionState,
    calendarSaveError,
    reloadOverrides: () => setReloadKey((k) => k + 1),
  };
};
