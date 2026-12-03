export const DISCONNECT_ERROR_MESSAGE = "We couldn't turn this off. Try again.";

const NO_MESSAGE = "";
const STATUS_NOT_FOUND = 404;
const STATUS_CONFLICT = 409;
const STATUS_SERVER_ERROR = 500;

export function classifyDisconnectError(error) {
  const status = error?.status;

  if (status === STATUS_NOT_FOUND || status === STATUS_CONFLICT) {
    return { refresh: true, message: NO_MESSAGE };
  }
  if (status >= STATUS_SERVER_ERROR) {
    return { refresh: true, message: DISCONNECT_ERROR_MESSAGE };
  }
  return { refresh: false, message: DISCONNECT_ERROR_MESSAGE };
}
