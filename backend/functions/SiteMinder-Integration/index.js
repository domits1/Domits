import { createSiteMinderServices } from "./business/createSiteMinderServices.js";
import { SiteMinderSecretRepository } from "./data/siteMinderSecretRepository.js";
import { readSiteMinderConfig } from "./util/siteMinderConfig.js";

export const RESERVATIONS_TASK = "read-reservations";
export const AVAILABILITY_TASK = "push-availability";

// Each task has its own switch. problemOf gives the reason to fail the run, so the CloudWatch alarm sees it.
const TASKS = new Map([
  [
    RESERVATIONS_TASK,
    {
      switchName: "SITEMINDER_RESERVATIONS_ENABLED",
      run: ({ reservationSync }) => reservationSync.run(),
      problemOf: ({ retryLater }) => (retryLater > 0 ? `SiteMinder reservations left ${retryLater} to retry` : null),
    },
  ],
  [
    AVAILABILITY_TASK,
    {
      switchName: "SITEMINDER_AVAILABILITY_ENABLED",
      run: ({ availabilityWorker }) => availabilityWorker.run(),
      problemOf: ({ needsAttention }) =>
        needsAttention > 0 ? `SiteMinder availability needs attention for ${needsAttention} villa(s)` : null,
    },
  ],
]);

const isSwitchedOn = (env, switchName) => String(env[switchName] ?? "").trim() === "true";

const createSecretRepository = (env) => new SiteMinderSecretRepository({ secretName: readSiteMinderConfig(env).secretName });

export const createHandler = ({
  createServices = createSiteMinderServices,
  secretRepositoryFactory = createSecretRepository,
  env = process.env,
} = {}) => {
  let secretRepository = null;

  return async (event) => {
    const task = TASKS.get(event?.task);
    if (!task) {
      return { statusCode: 400, body: JSON.stringify({ message: `Unknown task, expected ${[...TASKS.keys()].join(" or ")}` }) };
    }

    if (!isSwitchedOn(env, task.switchName)) {
      return { statusCode: 200, body: JSON.stringify({ skipped: true, reason: `${task.switchName} is not true` }) };
    }

    secretRepository ??= secretRepositoryFactory(env);
    const summary = await task.run(await createServices({ env, secretRepository }));
    const problem = task.problemOf(summary);
    if (problem) {
      throw new Error(`${problem}: ${JSON.stringify(summary)}`);
    }

    return { statusCode: 200, body: JSON.stringify(summary) };
  };
};

export const handler = createHandler();
