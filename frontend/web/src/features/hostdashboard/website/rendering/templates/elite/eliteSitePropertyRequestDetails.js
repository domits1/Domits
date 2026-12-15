import { BOOKING_GUEST_EMAIL_PATTERN } from "../../booking/bookingRequestContact";
import { readGuestHouseRules, readHouseRuleFlag } from "./eliteGuestHouseRules";
import { formatClockTime } from "../../formatClockTime";

const MAX_GUEST_NAME_LENGTH = 255;
const MAX_GUEST_PHONE_LENGTH = 32;
const MAX_GUEST_MESSAGE_LENGTH = 2000;

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const MIN_PHONE_DIGITS = 6;
const MAX_PHONE_DIGITS = 15;
const PHONE_PATTERN = /^\+?[0-9 ().-]+$/;
const LINE_BREAKS = /\r\n?|[\u2028\u2029]/g;
const INVISIBLE_CHARACTERS = /(?![\n\u200D])[\p{Cc}\p{Cf}]/gu;
const EXTRA_EMPTY_LINES = /\n{3,}/g;

export const REQUEST_DETAIL_MESSAGES = Object.freeze({
  firstName: "Please enter your first name.",
  nameLength: `Your name can be at most ${MAX_GUEST_NAME_LENGTH} characters.`,
  email: "Please enter a valid email address.",
  phone: `Please enter a phone number of ${MIN_PHONE_DIGITS} to ${MAX_PHONE_DIGITS} digits and at most ${MAX_GUEST_PHONE_LENGTH} characters, with only digits, spaces, brackets, dots, dashes and a leading +.`,
  message: `Your message can be at most ${MAX_GUEST_MESSAGE_LENGTH} characters.`,
  houseRules: "Please accept the house rules to send your request.",
});

export const EMPTY_REQUEST_DETAILS = Object.freeze({
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  message: "",
  acceptsHouseRules: false,
});

const cleanMessage = (value) =>
  value
    .replaceAll(LINE_BREAKS, "\n")
    .replaceAll("\t", " ")
    .replaceAll(INVISIBLE_CHARACTERS, "")
    .replaceAll(EXTRA_EMPTY_LINES, "\n\n")
    .trim();

export const listRequestHouseRules = ({ rules, checkInLabel, checkOutLabel }) => {
  const ruleList = Array.isArray(rules) ? rules : [];
  return [
    ...new Set(
      ruleList
        .flatMap((rule) => readGuestHouseRules(rule))
        .map(({ text }) => text)
        .filter(Boolean)
    ),
    ...(checkInLabel ? [`Check-in from ${formatClockTime(checkInLabel)}`] : []),
    ...(checkOutLabel ? [`Check-out by ${formatClockTime(checkOutLabel)}`] : []),
  ];
};

const showsHouseRule = (rule) => readGuestHouseRules(rule).some(({ text }) => Boolean(text));

const toFingerprintEntry = (rule) => {
  const flag = readHouseRuleFlag(rule.value);
  const value = typeof flag === "boolean" ? String(flag) : String(rule.value).trim();
  return `${String(rule.rule).trim()}=${value}`;
};

const fingerprintText = (text) => {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const fingerprintRequestHouseRules = ({ rules, checkInLabel, checkOutLabel }) => {
  const ruleList = Array.isArray(rules) ? rules : [];
  return fingerprintText(
    JSON.stringify([
      ...new Set(ruleList.filter(showsHouseRule).map(toFingerprintEntry)),
      ...(checkInLabel ? [`checkIn=${checkInLabel}`] : []),
      ...(checkOutLabel ? [`checkOut=${checkOutLabel}`] : []),
    ])
  );
};

const isValidPhone = (phone) => {
  const digitCount = phone.replaceAll(/\D/g, "").length;
  return (
    phone.length <= MAX_GUEST_PHONE_LENGTH &&
    PHONE_PATTERN.test(phone) &&
    digitCount >= MIN_PHONE_DIGITS &&
    digitCount <= MAX_PHONE_DIGITS
  );
};

export const validateRequestDetails = (details, { hasHouseRules }) => {
  const firstName = details.firstName.trim();
  const lastName = details.lastName.trim();
  const name = lastName ? `${firstName} ${lastName}` : firstName;
  const email = details.email.trim().toLowerCase();
  const phone = details.phone.trim();
  const message = cleanMessage(details.message);
  const errors = {};

  if (!firstName) {
    errors.firstName = REQUEST_DETAIL_MESSAGES.firstName;
  } else if (name.length > MAX_GUEST_NAME_LENGTH) {
    errors[lastName ? "lastName" : "firstName"] = REQUEST_DETAIL_MESSAGES.nameLength;
  }
  if (email.length > MAX_GUEST_NAME_LENGTH || !BOOKING_GUEST_EMAIL_PATTERN.test(email)) {
    errors.email = REQUEST_DETAIL_MESSAGES.email;
  }
  if (phone && !isValidPhone(phone)) {
    errors.phone = REQUEST_DETAIL_MESSAGES.phone;
  }
  if (message.length > MAX_GUEST_MESSAGE_LENGTH) {
    errors.message = REQUEST_DETAIL_MESSAGES.message;
  }
  if (hasHouseRules && !details.acceptsHouseRules) {
    errors.acceptsHouseRules = REQUEST_DETAIL_MESSAGES.houseRules;
  }

  return { guest: { name, email, ...(phone ? { phone } : {}) }, message, errors };
};
