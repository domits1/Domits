import { fetchPublicWebsiteSitePropertySnapshot } from "../../services/websitePublicSiteService";

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
};

export const answerSitePropertySnapshotsInOrder = () => {
  const answers = new Map();
  fetchPublicWebsiteSitePropertySnapshot.mockImplementation(({ slug }) => {
    const answer = deferred();
    answers.set(slug, answer);
    return answer.promise;
  });
  return answers;
};
