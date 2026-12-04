const GUEST_MESSAGE_EVENT = "manager_new_guest_message";

export const isGuestMessageEmailOn = ({ matrixRow, channelRow }) => {
  if (!matrixRow) return channelRow?.messages_email ?? true;
  const choice = JSON.parse(matrixRow.preferences || "{}")?.[GUEST_MESSAGE_EVENT];
  if (typeof choice === "boolean") return choice;
  return typeof choice?.email === "boolean" ? choice.email : true;
};
