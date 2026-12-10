const readEmailChoice =
  (eventKey) =>
  ({ matrixRow, channelRow }) => {
    if (!matrixRow) return channelRow?.messages_email ?? true;
    const choice = JSON.parse(matrixRow.preferences || "{}")?.[eventKey];
    if (typeof choice === "boolean") return choice;
    return typeof choice?.email === "boolean" ? choice.email : true;
  };

export const isGuestMessageEmailOn = readEmailChoice("manager_new_guest_message");
export const isUnansweredMessageEmailOn = readEmailChoice("manager_unanswered_message");
