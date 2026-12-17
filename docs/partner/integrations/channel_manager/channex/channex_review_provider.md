# Channex review provider

The Review System defines a property-scoped ReviewProvider contract. ChannexReviewProvider implements getReviews(params) and getReview(reviewId). Construct it server-side with the authenticated Domits host ID and a Domits listing ID. The adapter checks listing ownership and the live account-to-listing mapping on each operation.

```text
Verified Domits host and listing
  -> listing ownership and live integration mapping
  -> Channex credential store and shared provider client
  -> property-checked external review read model
```

Collections order by received time and accept page (default 1), limit (default 10, maximum 100), and direction (default desc). The result carries reviews, page, limit and total. Detail requests accept the Channex review resource ID. Both reads require every result to identify the mapped Channex property. The read model retains Channex relationship IDs, the OTA reservation code, original OTA label, category names, scores, timestamps, tags, and supported metadata. These external identifiers can be used by a future importer to resolve local reservations.

Enable **Messages & Reviews** on every Channex property that will supply reviews. The adapter uses the existing CHANNEX_BASE_URL, ChannexCredentialStore and integration account credentialsRef. Deployments must already allow the consuming backend to read the integration secret. The shared client sends the existing user-api-key header over HTTPS. This change requires no new environment variables.

HTTP 401, 403, 404 and 422, invalid configuration, malformed responses and scope mismatches are permanent for the request. HTTP 429 and 5xx, network failures and timeouts are transient. Each HTTP attempt has a five-second timeout covering response body consumption. Transient reads get at most one retry with a short jittered delay. A Retry-After over one second is returned to the caller for later scheduling. Errors carry a stable code and retry classification and omit upstream bodies, keys and guest information.

A future caller can compose this adapter behind existing server authorization. Persistence, synchronization, reply submission and host-to-guest review submission remain follow-up work. Channex property filtering and request syntax are documented in the [Channex changelog](https://docs.channex.io/changelog), [API reference](https://docs.channex.io/api-v.1-documentation/api-reference) and [Reviews API](https://docs.channex.io/api-v.1-documentation/reviews-collection).
