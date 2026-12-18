import { ENGLISH_TEXTS } from "./distributionTexts";

export const TIMEOUT_MESSAGE = ENGLISH_TEXTS.errors.timeout;

const TIMEOUT_CODE = "CLIENT_TIMEOUT";

export const isTimeoutError = (error) => error?.code === TIMEOUT_CODE;

export function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`No answer after ${ms} ms.`), { code: TIMEOUT_CODE })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
