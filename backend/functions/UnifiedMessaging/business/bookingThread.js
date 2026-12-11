import { isDomitsBookingThreadUniqueError } from "../data/threadRepository.js";

export const findOrCreateBookingThread = async (threads, threadData) => {
  const existing = await threads.findThreadByBookingId(threadData.bookingId);
  if (existing) return existing;

  try {
    return await threads.createThread(threadData);
  } catch (error) {
    if (!isDomitsBookingThreadUniqueError(error)) throw error;

    const racedThread = await threads.findThreadByBookingId(threadData.bookingId);
    if (!racedThread) throw error;

    return racedThread;
  }
};
