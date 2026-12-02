# OMW access epic: backend API specification

For whoever builds the QuoteData / OMW backend side of stories BXTFOMW-26409 to 26564.

How this was produced: a scan of every HTTP call, config switch, guard and error mapping in this repo (branch `claude/omw-access-ui`), checked against the epic text. Each statement is tagged:

- **UI contract**: exactly what the shipped UI sends or requires. Taken from the code and its specs. Change the backend to match, or tell us and the UI changes.
- **Epic**: stated in the stories or diagrams.
- **Proposed**: my recommendation. The epic and the UI leave it open.

Nothing here has been run against a real backend. The UI side was tested against fakes.

---

## 1. What is needed

| # | API or change | Build it in | Called by | URL | UI already wired? |
| --- | --- | --- | --- | --- | --- |
| 1 | **Permissions** `GET /me/permissions` | OMW backend | OMW UI | `/api/quotemgmt/v1/me/permissions` (configurable) | Yes, behind `access.enabled` |
| 2 | **Initialize** `POST /initialize` (GUID → one-quote session) | OMW backend | OMW UI, inside the Dynamics iframe | `/api/quotemgmt/v1/initialize` (configurable) | Yes, behind `embed.enabled` |
| 3 | **Handoff** `POST <HANDOFF_PATH>` | OMW backend | **Dynamics' backend**, never the UI | not fixed by the epic | No (not a UI call) |
| 4 | **Direct sign-in**: login redirect, callback, session, logout | OMW backend / BFF | Browser navigation | Proposed in 3.4 | Partly. `sso-auth.js` already does a server-side code flow, but without OMW roles |
| 5 | **Session and permission enforcement** on the existing quote APIs | QuoteData | OMW UI | `/api/quotedata/v1/quote…` | UI unchanged, backend adds checks |
| 6 | **Quote retry** `POST /quote/{id}/retry` | QuoteData | OMW UI | `/api/quotedata/v1/quote/{id}/retry` | Yes, behind `features.retryEnabled`. The contract is **assumed** |
| 7 | **Contract download** `GET <contractDownloadUrl>` | QuoteData / document service | OMW UI | `APP_CONFIG.contractDownloadUrl` | Yes, off while the URL is blank |
| 8 | **Frame headers** on the page that Dynamics frames | UI host (`server.js`) | Browsers | every page | No. `X-Frame-Options: DENY` is still sent |
| 9 | **Redis / Valkey** data (handoff records, sessions) | OMW backend | Handoff, Initialize, every quote call | — | — |
| 10 | **Audit log** | all of the above | — | — | — |

Existing endpoints that need **no work** (listed in Appendix B): `GET/POST /auth/local/*` on the Node server, `GET /health`.

---

## 2. Read this first: gaps found by the scan

These decide how the backend must be built. Each is a fact from the code, not a guess.

**G1. The new URLs return 404 today.** The Node server in this repo only forwards `/api/quotedata/v1/quote…`. I ran `GET /api/quotemgmt/v1/me/permissions` and `POST /api/quotemgmt/v1/initialize` against it: both answer `404 {"code":"NOT_FOUND"}`. The UI turns any non-401/403 answer from permissions into the "Service unavailable" screen, so turning `access.enabled` on before the route exists locks everyone out. Pick one way to reach the new APIs:

- **Option A: route by path on the UI's own host (Proposed).** Map `/api/quotemgmt/**` (and `/api/quotedata/**` if QuoteData owns sessions) to the backend app, so the browser talks to it directly. On Cloud Foundry that is a path route on the UI hostname. The Node server then only serves the static files.
- **Option B: the Node server relays.** Add allow-listed routes in `quote-data-proxy.js` for `/me/permissions` and `/initialize`. The relay must forward the `Cookie` request header and the `Authorization` header (the handshake token, instead of the service token for Initialize), and pass `Set-Cookie` back. Today it drops all of them.

Either way the **cookie must be set on the UI's own host**, because the browser stores it for the origin that answered.

**G2. A Dynamics case session cannot load a quote through the Node server today.** In a case session the UI sends no `Authorization` header (there is no ID token, only the session cookie). The Node proxy answers any `/api/quotedata/…` request that has neither the local-login cookie nor a bearer ID token with `401 SIGN_IN_REQUIRED` (confirmed with `curl`). So with Option B the proxy must also accept the OMW session cookie, forward it to QuoteData with the service token, and let QuoteData decide. With Option A this does not arise.

**G3. The Node server's SSO session carries no OMW roles the backend can see.** SSO sign-in is now a server-side authorization-code flow (`sso-auth.js`, routes `/auth/sso/login`, `/auth/sso/session`, `/auth/sso/logout`) with a client secret, ending in an `HttpOnly` cookie (`qm_sso_session`). That cookie names a session held in the Node server's memory, and the flow asks only for `openid profile email User.Read`. The epic (story 26559) reads roles from an **access token for `api://<OMW_APP_ID>/<OMW_API_SCOPE>`**, held in a session the OMW backend can see. So `/me/permissions` cannot learn who is asking or what roles they hold from this cookie.

What happens if `access.enabled` is switched on too early: the UI calls permissions only after its own sign-in check passes (SSO or local login), the backend sees no session of its own and answers `401`, and the UI sends the person back to the sign-in page. Signing in again changes nothing, so they loop. The **local login** (`qm_local_session`) has the same problem. Keep `access.enabled` off in environments that use the local login, or have the Node server answer `/me/permissions` itself for those users.

Two ways to close the gap (Proposed). Either extend `sso-auth.js` to also request the OMW API scope, keep the access token and roles in the session, and answer `/me/permissions` from the Node server; or move the sign-in into the OMW backend as in section 3.4. The first is a small change on top of what already exists. I can make it once you choose.

**G4. The epic contradicts itself on Handoff.** Story 26419 says "No database read, no quote-existence check, no case-number check", and `records[0].id` must be a UUID (format only). Diagram 2 adds `externalCaseId` and `caseNumber`, a database read, a case-number comparison (check 8) and a possible 404. Decide which one is built. This spec follows the story.

**G5. Quote IDs in this app are not plain UUIDs.** The quote IDs seen in this app look like `<digits>-<uuid>` (for example `708649176-a6abe1ed-71c2-46f0-9fc2-53e4bfbffe61`); the UI accepts `[A-Za-z0-9_-]{1,200}`. A handoff check of "valid UUID format" would reject real quotes. Validate against the real quote-ID format instead.

**G6. Contract download has no quote in the request.** The UI calls `GET <contractDownloadUrl>?documentType=SOA|MSA&dmaasId=<id>`. A case session is bound to one quote, but this request names none, so the server cannot check scope unless it maps `dmaasId` to its quote. Either add a `quoteRequestId` parameter (a one-line UI change) or look the quote up from `dmaasId` and apply the same scope rule. Without it, one case session can download any contract by guessing an ID.

**G7. The case cookie needs CSRF protection and a third-party-cookie plan.** Story 26420 sets `SameSite=None`, which means any site can make the browser send it. The state-changing calls (`PATCH /quote/{id}`, `POST …/retry`) must also check `Origin` against the UI's origin (the Node server already does this for `POST/PATCH/PUT`). Because the cookie is third-party inside the Dynamics frame, use `Partitioned` (CHIPS) and test every supported browser. Safari blocks third-party cookies outright, so a case launch may not work there at all. The epic already asks for per-browser testing.

---

## 3. New APIs

### 3.1 Conventions that apply to every endpoint

**Request headers the UI sends (UI contract)**

| Header | Value |
| --- | --- |
| `trackingId` | `qm-ui-<epoch ms>-<6 base36 chars>`, for example `qm-ui-1764500000000-k3j9a1`. **Not a UUID.** Accept `^[A-Za-z0-9_-]{1,128}$` and echo it. If it is missing or does not match, generate a UUID. Dynamics sends a UUID on Handoff. |
| `Accept` | `application/json, text/plain, */*` |
| `Content-Type` | `application/json;charset=utf-8` on POST/PATCH |
| `Cookie` | the session cookie, sent automatically on same-origin calls |

**Response (Epic, UI contract)**

- `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
- Echo the tracking ID in a `trackingId` response header. The UI reads it from `body.trackingId`, then the `trackingId` or `x-tracking-id` header, then falls back to the one it sent.
- Every error has this body, and nothing else (no stack, no upstream text, no PII). The message stays generic:

```json
{ "code": "ROLE_MISSING", "message": "Access denied", "trackingId": "9c0b5a6e-6c1f-4a5e-8f4d-2d6d2d1b7a10" }
```

**How the UI reacts to each status and code (UI contract)**

| Status | Code | Where | UI result |
| --- | --- | --- | --- |
| 401 | `SESSION_INVALID`, `TOKEN_*` | direct session | Redirect to sign-in, then back to the page (`returnTo`) |
| 401 | any, or `GUID_INVALID` / `GUID_USED` / `GUID_EXPIRED` | case session | "Session expired. Reopen the case from Dynamics." |
| 403 | `ROLE_MISSING` | permissions, quote pages | "You do not have an OMW role. Request access in myComcastAccess." |
| 403 | `QUOTE_SCOPE_DENIED` | quote pages | "You do not have access to this quote. Contact your Sales Support lead if you believe this is an error." The assigned quote ID is never shown. |
| 403 | `ACTION_NOT_ALLOWED` | Mark completed, Retry | "You are not allowed to perform this action." |
| 403 | any other | any | "Access denied" |
| 404 | any | quote page | "Quote not found" |
| 409 | any | Mark completed, Retry | "changed while you were working / no longer failed", then the quote reloads |
| 410 | any | quote page | "Quote archived" |
| 503 | none, or `SERVICE_UNAVAILABLE` | any | "The service is temporarily unavailable. Try again shortly." |
| anything else | — | permissions | "Service unavailable" screen with a "Check again" button |

Every error screen shows the tracking ID (Epic: "Every error shows the trackingId").

### 3.2 `GET /me/permissions`

- **URL:** `/api/quotemgmt/v1/me/permissions`. Change it with `APP_CONFIG.access.permissionsUrl`. Called with the session cookie only.
- **When the UI calls it:** once on the first guarded page after sign-in, again on "Check again", and again right after Initialize succeeds (so the new cookie must work immediately). There is no polling. Not called at all while `access.enabled` is false.
- **Request:** no body, no query.

**200 (UI contract)**

```json
{
  "userId": "jdoe@comcast.com",
  "sessionType": "DIRECT",
  "quoteRequestId": null,
  "permissions": ["LIST_ALL_QUOTES", "VIEW_ANY_QUOTE", "VIEW_ASSIGNED_QUOTE", "DOWNLOAD", "EDIT", "COMPLETE"]
}
```

```json
{
  "userId": "jdoe@comcast.com",
  "sessionType": "CASE",
  "quoteRequestId": "708649176-a6abe1ed-71c2-46f0-9fc2-53e4bfbffe61",
  "permissions": ["VIEW_ASSIGNED_QUOTE", "DOWNLOAD"]
}
```

| Field | Rule |
| --- | --- |
| `sessionType` | Required. Exactly `DIRECT` or `CASE`. |
| `quoteRequestId` | `null` for DIRECT. **Required for CASE**, matching `^[A-Za-z0-9_-]{1,200}$`. |
| `permissions` | Required array of strings. The UI trims and upper-cases each one and ignores any it does not know. An empty array is valid and means "may do nothing". |
| `userId` | Epic field. The UI does not read it. |

If `sessionType`, `permissions`, or (for CASE) `quoteRequestId` is missing or malformed, the UI treats the whole answer as unavailable.

**Permission names the UI recognises** (matched ignoring case; change `CAPABILITIES` in `src/app/services/access.service.js` to use others):

| Name | Aliases | Controls |
| --- | --- | --- |
| `LIST_ALL_QUOTES` | — | Home, Sales Support Tickets, their menu items |
| `VIEW_ANY_QUOTE` | — | Search; open any quote |
| `VIEW_ASSIGNED_QUOTE` | — | Search; open an assigned quote (in a case, only the bound one) |
| `DOWNLOAD` | `DOWNLOAD_QUOTE` | Contract download, customer CSV |
| `EDIT` | `EDIT_QUOTE` | Retry (with `COMPLETE`) |
| `COMPLETE` | `COMPLETE_QUOTE` | Mark completed, Retry |

**Rules (Epic)**

- A CASE session **never** returns `LIST_ALL_QUOTES` or `VIEW_ANY_QUOTE`, whatever the role.
- Roles combine (union). Read never grants write.
- `userAllowedAction` from Handoff may only lower access. Proposed: `read` removes `EDIT` and `COMPLETE` and keeps `DOWNLOAD` (the Order Support Read role is "log in, check details and download").
- Other optional fields (`roles`, `user: { name, email }`, `expiresAt`) are ignored by the UI and are safe to add.

**Errors**

| Status | Code | When |
| --- | --- | --- |
| 401 | `SESSION_INVALID` | no cookie, unknown or expired session |
| 403 | `ROLE_MISSING` | signed in, but no OMW role |
| 503 | `SERVICE_UNAVAILABLE` | dependency down |

### 3.3 `POST /initialize`

Exchanges the one-time GUID for a session bound to one quote. Called by the UI inside the Dynamics iframe after it receives the `HANDSHAKE` message (story 26562).

- **URL:** `/api/quotemgmt/v1/initialize` (example; `APP_CONFIG.embed.initializeUrl`). The UI only sends the token to this **same origin**; it refuses any other.
- **Timeout in the UI:** 20 seconds. Called once per launch, with credentials (`withCredentials`) so the cookie is kept.

**Request (UI contract)**

```http
POST /api/quotemgmt/v1/initialize
Authorization: Bearer <handshakeToken>
trackingId: qm-ui-1764500000000-k3j9a1
Content-Type: application/json;charset=utf-8

{ "guid": "<guid>" }
```

`guid` and the token are accepted by the UI only if they match `^[A-Za-z0-9._~+/=-]{8,4096}$`. **So the backend must mint them from URL-safe characters** (base64url or hex). The body holds only `guid`, and the UI never puts either value in a URL.

**Steps (Epic, in order)**

1. No `Authorization` header: `401 TOKEN_MISSING`. Body not `{ "guid": "<string>" }`: `400 INVALID_REQUEST`.
2. Token does not match the GUID's stored hash: `401 TOKEN_INVALID`. Compare in constant time.
3. Atomic `GETDEL handoff:<guid>`. The result decides:
   - never existed → `401 GUID_INVALID`
   - already consumed → `401 GUID_USED`
   - past its 60 s life → `401 GUID_EXPIRED`
   - (see 3.5 for how to tell these apart)
4. Create the server-side session (TTL `<SESSION_TTL>`), type `CASE`, bound to the stored `quoteRequestId`. The client can never change this binding.
5. Set the cookie and return 200.

**200**

```http
HTTP/1.1 200 OK
Set-Cookie: omw_session=<opaque>; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=900; Partitioned
Cache-Control: no-store
trackingId: qm-ui-1764500000000-k3j9a1

{ "quoteRequestId": "708649176-a6abe1ed-71c2-46f0-9fc2-53e4bfbffe61", "access": "READ", "expiresInSeconds": 900 }
```

The UI reads **only `quoteRequestId`** (it must match `^[A-Za-z0-9_-]{1,200}$`, otherwise the UI shows "The quote could not be opened. Reopen the case from Dynamics."). The cookie is opaque; roles stay on the server. `Partitioned` is Proposed (see G7).

**Errors**

| Status | Codes |
| --- | --- |
| 400 | `INVALID_REQUEST` |
| 401 | `TOKEN_MISSING`, `TOKEN_INVALID`, `TOKEN_EXPIRED`, `GUID_INVALID`, `GUID_USED`, `GUID_EXPIRED` |
| 403 | `ROLE_MISSING` |
| 503 | `SERVICE_UNAVAILABLE` |

In this call the UI treats **every 401** as "Session expired. Reopen the case from Dynamics." A failure stores nothing and returns no quote data. Log the GUID as its last 4 characters only.

### 3.4 Direct sign-in (story 26559): proposed endpoints

The browser does not call these with XHR; it navigates to them. The epic fixes the behaviour but not the paths, and today `sso-auth.js` (or the local login) provides the session instead (G3). All names below are **Proposed**.

| Endpoint | Behaviour (Epic) |
| --- | --- |
| `GET /auth/login?returnTo=<path>` | No session: create `state` and a PKCE verifier (kept server-side), `302` to Entra `/oauth2/v2.0/authorize` with `client_id=<OMW_APP_ID_ENV>`, `response_type=code`, `redirect_uri`, `scope=openid profile email offline_access api://<OMW_APP_ID_ENV>/<OMW_API_SCOPE>`, `state`, `code_challenge`, `code_challenge_method=S256`. Accept only these `returnTo` paths: `/quotes`, `/quotes/<id>`, `/search`, `/support-tickets` (the UI uses the same allow-list). |
| `GET <OMW_CALLBACK_PATH>?code=&state=` | Check `state`. Call the token endpoint with the client secret, code, redirect URI and verifier. Validate the ID and access tokens (story 26556). Read roles from the **access token**, name and email from the **ID token**. Create a `DIRECT` session. The refresh token stays server-side. Cookie: `HttpOnly; Secure; SameSite=Lax`. `302` back to `returnTo`. State mismatch: reject. |
| `GET /auth/session` | Bootstrap for the SPA. **Return the same shape as the existing `/auth/local/session`** so the UI start-up code works unchanged: `{ "enabled": true, "authenticated": true, "user": { "username": "<email>", "name": "<display name>" }, "expiresAt": <epoch ms> }`, or `authenticated: false`. |
| `POST /auth/logout` | Delete the session, clear the cookie, return the Entra logout URL (`post_logout_redirect_uri` registered). The **idle timeout** ends only the OMW session and must not call Entra logout. |

Also needed here (Epic): refresh the access token before it expires (about 1 hour) so role changes apply; a user with no role gets `ROLE_MISSING` from permissions, and the UI shows "You do not have access. Request an OMW role in myComcastAccess."

### 3.5 `POST <HANDOFF_PATH>` (Dynamics backend → OMW; the UI never calls it)

The result reaches the UI through the iframe `postMessage`, not through an HTTP call from the browser. It is part of the end-to-end flow, so it must exist before a case launch works.

**Request (Epic)**

```http
POST <HANDOFF_PATH>
Authorization: Bearer <Entra access token from GetSSOAuthTokenFromIDP>
trackingId: <UUID>
Content-Type: application/json

{
  "sourceSystem": "cbsales_crm",
  "user": { "name": "<assigned user name>", "email": "<assigned user email>" },
  "records": [ { "id": "<QUOTE_REQUEST_ID>", "type": "quote", "userAllowedAction": "read" } ]
}
```

**Checks, in this order (Epic 26419 and 26556)**

| # | Check | Failure |
| --- | --- | --- |
| 1 | `sourceSystem` is `cbsales_crm` | `400 SOURCE_SYSTEM_NOT_ALLOWED` |
| 2 | `Authorization` present | `401 TOKEN_MISSING` |
| 3 | Signature (JWKS, refresh on unknown `kid`), `iss`, `tid`, `aud` | `401 TOKEN_INVALID` |
| 4 | `scp` contains `<OMW_API_SCOPE>` | `403 SCOPE_MISSING` |
| 5 | `iat`, `nbf`, `exp` with up to 5 minutes skew | `401 TOKEN_EXPIRED` |
| 6 | `azp` is on the per-environment allow-list | `403 APP_NOT_ALLOWED` |
| 7 | Token `<EMAIL_CLAIM>` equals `user.email`, ignoring case | `403 USER_MISMATCH` |
| 8 | `roles` contains an OMW role | `403 ROLE_MISSING` |
| 9 | `records` has exactly one item, `type` is `quote`, `id` is a valid quote ID (G5) | `400 INVALID_REQUEST` |

Roles and identity come only from the token. `userAllowedAction` may lower access, never raise it. No database read, no quote-existence check (G4).

**200**

```json
{ "baseURL": "<OMW_UI_BASE_URL_ENV>", "handshakeToken": "<token>", "guid": "<guid>", "expiresInSeconds": 60 }
```

- `guid`: at least 128 random bits. A UUIDv4 has only 122, so use 32 random bytes, base64url.
- `handshakeToken`: the epic says "Websec token". If that is not used, Proposed: 32 random bytes, base64url. Store only its SHA-256 beside the GUID.
- Both must satisfy the UI pattern in 3.3.
- The handshake token and GUID must be **rejected by every quote endpoint**.

Failure stores no GUID and returns no quote data.

### 3.6 Redis / Valkey data model (Epic, with Proposed details)

| Key | Value | TTL |
| --- | --- | --- |
| `handoff:<guid>` | `{ userId, roles, quoteRequestId, sourceSystem, azp, sessionType: "CASE", access, issuedAt, tokenHash }` | 60 s |
| `handoff-seen:<guid>` (Proposed) | `{ state: "issued" \| "used", issuedAt }` | 10 min |
| `session:<sessionId>` | `{ sessionType, userId, roles, quoteRequestId, access, createdAt, expiresAt }` (DIRECT also holds the refresh token, encrypted) | `<SESSION_TTL>` (the epic's diagram uses 900 s for a case) |

Initialize must be atomic (`GETDEL`, Redis 6.2+, or one Lua script). `GETDEL` alone cannot tell "never existed", "already used" and "expired" apart, which is why `handoff-seen` is Proposed:

1. `GETDEL handoff:<guid>` returns a value → check the token hash, mark `handoff-seen` as `used`, continue.
2. Returns nil, `handoff-seen` is `used` → `GUID_USED`.
3. Returns nil, `handoff-seen` exists as `issued` → `GUID_EXPIRED`.
4. Returns nil, no `handoff-seen` → `GUID_INVALID`.

Session IDs are random, opaque and at least 128 bits. Never log a session ID, token, full GUID or secret (story 26560).

---

## 4. Enforcement on the existing quote APIs (story 26561)

The UI already calls these through `/api/quotedata/v1` and does not change. The epic's illustrative names (`GET /quotemgmt/v1/quotes…`) are **not** used by the UI. Keep the QuoteData paths and add the checks below (Proposed). If you do build the epic's paths, change `QUOTEDATA_BASE` in `src/app/services/services.js` and map the responses.

**Checks on every call, in this order (Epic)**

1. Valid session: else `401 SESSION_INVALID`.
2. CASE session: the quote in the request must equal the session's `quoteRequestId`, else `403 QUOTE_SCOPE_DENIED`, **whether or not the quote exists** (do not reveal existence). A list call returns 403 for CASE. DIRECT: the role must allow viewing that quote.
3. Permission for the action: else `403 ACTION_NOT_ALLOWED`.
4. The quote's state allows the action (rules from the product owner): else `409`.
5. Audit (section 6).

**What each UI call needs**

| UI call | Requires | CASE session | Notes |
| --- | --- | --- | --- |
| `GET /quote?page=&size=&sort=&state=&designStatus=&category=&channelType=&createdFrom=&createdTo=&search=` (Home list) | `LIST_ALL_QUOTES` | always 403 | `QUOTE_SCOPE_DENIED` |
| `GET /quote?ticketNumber=` (Sales Support Tickets) | `LIST_ALL_QUOTES` | always 403 | a list page |
| `GET /quote?quoteRequestId=<id>` (quote page) | `VIEW_ANY_QUOTE`, or `VIEW_ASSIGNED_QUOTE` for an assigned quote | `<id>` must equal the bound quote | check before reading the database |
| `GET /quote?externalId=` or `?proposalId=` (Search) | `VIEW_ANY_QUOTE` or `VIEW_ASSIGNED_QUOTE` | deny (the UI never does this in a case) | same 403, never 404, so nothing leaks |
| `PATCH /quote/{id}` (Mark completed) | `COMPLETE` | `{id}` must equal the bound quote | body in Appendix A; `409` if the quote is not failed |
| `POST /quote/{id}/retry` (Retry) | `COMPLETE` or `EDIT` | same | `409` if not failed or already retrying |
| `GET <contractDownloadUrl>?documentType=&dmaasId=` | `DOWNLOAD` | scope check needed (G6) | response is a file |

"Assigned" (`VIEW_ASSIGNED_QUOTE` in a DIRECT session) needs a source of truth. The epic offers role-based, or a quote-level `QUOTE_ACCESS` table. Proposed table if you choose the second: `QUOTE_ACCESS(quote_request_id, user_id, access_level, created_at, created_by)`, with `access_level` of `READ` or `WRITE`.

Handshake tokens and GUIDs are rejected by all quote endpoints.

---

## 5. Page and security headers (story 26562)

Served by the UI host (`server.js`), not the API:

- Send `Content-Security-Policy: frame-ancestors <DYNAMICS_ORIGIN_ENV>` (exact origins, no wildcards) instead of `frame-ancestors 'none'`.
- **Remove `X-Frame-Options: DENY`.** Today `server.js` hard-codes it and `DEFAULT_CSP` says `frame-ancestors 'none'`. The `QM_CSP` setting can replace the CSP, but the `X-Frame-Options` header needs a code change.
- The UI registers its `postMessage` listener first and sends `READY` only to the exact Dynamics origin (never `*`).
- Dynamics sets the iframe `src` to the base URL only: no quote ID and no GUID in the URL.
- The UI assumes it is served at the **root** of its host. `src/config.js` rewrites `/quotes…` to `/#!/quotes…` only for root paths, so the epic's example `/omw-ui/quotes` would need a UI change.

---

## 6. Audit log (story 26560)

One record per event. Fields: timestamp, `trackingId`, `event` (`HANDOFF`, `INITIALIZE`, `DIRECT_LOGIN`, `QUOTE_ACTION`), `result`, `reason`, `azp`, `userId`, `roles`, `sessionType`, `quoteRequestId`, `sourceSystem`, `action`.

`reason` values: `TOKEN_MISSING`, `TOKEN_INVALID`, `TOKEN_EXPIRED`, `SCOPE_MISSING`, `APP_NOT_ALLOWED`, `SOURCE_SYSTEM_NOT_ALLOWED`, `USER_MISMATCH`, `ROLE_MISSING`, `INVALID_REQUEST`, `GUID_INVALID`, `GUID_USED`, `GUID_EXPIRED`, `QUOTE_SCOPE_DENIED`, `ACTION_NOT_ALLOWED`.

Never log tokens, a full GUID, a session ID, secrets, or PII beyond `userId`. A failure to write the audit record is logged and does not block the response.

---

## 7. Role to permission table (story 26558)

Server configuration, approved by the product owner. Roles combine.

| Role | LIST_ALL_QUOTES | VIEW_ANY_QUOTE | VIEW_ASSIGNED_QUOTE | DOWNLOAD | EDIT | COMPLETE |
| --- | --- | --- | --- | --- | --- | --- |
| OMW.Admin | Yes | Yes | Yes | Yes | Yes | Yes |
| OMW.Support | Yes | Yes | Yes | Yes | No | No (to confirm) |
| Sales.Read | Yes | Yes | Yes | No | No | No |
| OrderSupport.Write | No | No | Yes | Yes | Yes | Yes |
| OrderSupport.Read | No | No | Yes | Yes | No | No |

In a CASE session remove `LIST_ALL_QUOTES` and `VIEW_ANY_QUOTE`, then lower by the session's `access` (section 3.2).

---

## 8. Backend settings (Proposed names)

| Setting | Meaning |
| --- | --- |
| `OMW_APP_ID` | Entra app ID. Expected `aud` is `api://<OMW_APP_ID>` |
| `ENTRA_TENANT_ID` | The directory (tenant) ID, kept out of Git (the epic lists it). Issuer `https://login.microsoftonline.com/<tenant>/v2.0`, JWKS `…/discovery/v2.0/keys` |
| `OMW_API_SCOPE` | Required `scp` value for Handoff and Dynamics calls |
| `ALLOWED_AZP` | Per-environment list: the Dynamics app ID(s) |
| `EMAIL_CLAIM` | Which token claim holds the email (to confirm with IAM) |
| `ALLOWED_SOURCE_SYSTEMS` | `cbsales_crm` |
| `OMW_UI_BASE_URL` | Returned as `baseURL` by Handoff |
| `DYNAMICS_ORIGINS` | Exact origins, also used for `frame-ancestors` |
| `HANDOFF_TTL_SECONDS` | `60` |
| `SESSION_TTL_SECONDS` | Case session life (900 in the epic diagram) |
| `REDIS_URL` | Redis or Valkey 6.2+ |
| `ROLE_PERMISSION_TABLE` | The table in section 7 |
| Client secret | Platform secret store only; never in Git or `.env` |

---

## 9. Switching the UI on

Set these in `src/config.js` (copied to `dist/config.js` at build). Every part is off by default, so the app behaves as before until its flag is true.

```js
window.APP_CONFIG = {
  access: {
    enabled: true,
    permissionsUrl: '/api/quotemgmt/v1/me/permissions',
    requestRoleUrl: 'https://<myComcastAccess request link>'   // https only; blank shows the text without a link
  },
  embed: {
    enabled: true,
    dynamicsOrigins: ['https://<dynamics host>'],              // exact origin, no path, no wildcard
    sourceSystem: '<OMW_SOURCE_SYSTEM>',                       // sent to Dynamics in READY
    initializeUrl: '/api/quotemgmt/v1/initialize',             // must be on the UI's own origin
    handshakeTimeoutMs: 10000
  },
  signIn: { newWindowUrl: 'https://<OMW host>/auth/login' },   // blank: this site's own sign-in page
  features: { retryEnabled: true }                             // only after the retry endpoint is confirmed (also needs QUOTEDATA_RETRY_ENABLED=true on the server)
};
```

**Suggested order**

1. Frame headers (section 5), so a frame is allowed at all.
2. Redis, Handoff and Initialize, with the audit log.
3. `/me/permissions` and enforcement on the quote APIs (so the permission strings the UI hides are really refused).
4. Reach the new URLs from the UI's origin (G1) and accept the case cookie on the quote calls (G2).
5. Direct sign-in (3.4); then the UI sign-in button moves to it.
6. Turn `access.enabled`, then `embed.enabled` on, one environment at a time.

---

## 10. Contract tests to run

| Request | Expect | UI shows |
| --- | --- | --- |
| `GET /me/permissions`, valid DIRECT cookie, role OMW.Admin | 200, six permissions | Home with every button |
| same, role OrderSupport.Read | 200, `VIEW_ASSIGNED_QUOTE`, `DOWNLOAD` | Search only; no Mark completed or Retry |
| same, signed in with no OMW role | 403 `ROLE_MISSING` | "You do not have an OMW role…" |
| same, no or expired cookie | 401 `SESSION_INVALID` | Sign-in page (direct) |
| `POST /initialize` with a fresh GUID and token | 200, `Set-Cookie`, `quoteRequestId` | The quote page |
| the same request again | 401 `GUID_USED` | "Session expired. Reopen the case from Dynamics." |
| a GUID after 61 s | 401 `GUID_EXPIRED` | same |
| a made-up GUID | 401 `GUID_INVALID` | same |
| right GUID, wrong token | 401 `TOKEN_INVALID`, GUID not consumed | same |
| case cookie, `GET /quote?quoteRequestId=<other id>` | 403 `QUOTE_SCOPE_DENIED` (also for a quote that does not exist) | "You do not have access to this quote…" |
| case cookie, `GET /quote?page=0&size=25` | 403 | same |
| case cookie, `PATCH /quote/<bound id>` with a READ session | 403 `ACTION_NOT_ALLOWED` | "You are not allowed to perform this action." |
| handshake token as `Authorization` on any quote call | 401 | — |
| Handoff with each failing check (section 3.5) | the code in the table, no GUID stored | — |
| every response above | `trackingId` in the body and the header | tracking ID on the error screen |

---

## Appendix A. Existing QuoteData contract the UI relies on (unchanged)

**`GET /quote`** (list). Query keys the UI sends: `page`, `size` (25), `sort=createdAt,desc`, `state`, `designStatus`, `category`, `channelType`, `createdFrom`, `createdTo`, `search`, `ticketNumber`. Dates: `createdFrom=<date>T00:00:00`, `createdTo=<date>T23:59:59.999`. Response:

```json
{ "content": [ { "quoteRequestId": "…", "externalId": "…", "category": "…", "state": "FAILED",
                 "designStatus": "…", "customerName": "…", "channelType": "…",
                 "createdAt": "…", "updatedAt": "…", "supportTicketNumber": "…", "dynamicsOpportunityId": "…" } ],
  "totalElements": 134, "totalPages": 6, "page": 0, "size": 25 }
```

The UI also accepts `number` or `currentPage` for the page, `quotes` instead of `content`, and a bare array (page 0 only). It rejects inconsistent paging metadata. Field aliases it reads are in `mapQuote()` in `src/app/services/quote-view.service.js`.

**`GET /quote?quoteRequestId=|externalId=|proposalId=`** (exactly one). Response is **one quote object**, not an array. Its `quoteRequestId` (and `externalId` when that was the lookup) must equal what was asked, otherwise the UI rejects it. The detail page reads the nested data (customer, sites, items, promotions, `stepExecutions`, errors, events, `quotePayload`, DMAAS contract IDs); `README.md` ("Display rule: only what the backend sends") and `hydrateQuote` in `quote-detail.controller.js` list what it reads. A 404 means "Quote not found".

**`PATCH /quote/{id}`** (Mark completed). The Node server checks this exact body before forwarding:

```json
{ "quoteRequestId": "<id>", "state": "SUCCESS",
  "stepExecutions": [ { "id": 101, "stepName": "CREATE_PROPOSAL", "stepStatus": "COMPLETED" } ],
  "comment": "Fixed the proposal manually in Amdocs" }
```

`quoteRequestId` equals `{id}`; `state` is exactly `SUCCESS`; up to 500 steps, each with exactly `id` (the step's primary key), `stepName` and `stepStatus: "COMPLETED"`; `comment` is optional, 1 to 1000 characters (**the field name `comment` is assumed**). Any 2xx is success; the UI ignores the body and reloads the quote.

**`POST /quote/{id}/retry`** (Retry). No body, `Content-Length: 0`. **The path and behaviour are assumed**; confirm them. Any 2xx is success. Suggested errors: `404`, `409` (not failed, or already retrying).

**Contract download**: `GET <contractDownloadUrl>?documentType=SOA|MSA&dmaasId=<id>`, returns the file with its `Content-Type`; the UI saves it as `<soa|msa>-<dmaasId>`. See G6.

## Appendix B. Existing Node-server endpoints (no work needed)

| Endpoint | Purpose |
| --- | --- |
| `GET /auth/sso/login`, `GET /` with `?code=&state=` (callback), `GET /auth/sso/session`, `POST /auth/sso/logout` | Server-side SSO (`sso-auth.js`): starts the Entra code flow with the client secret, then keeps a session behind the `qm_sso_session` cookie. Same session shape as the local login |
| `GET /auth/local/session` | `{ enabled, authenticated, user: { username }, expiresAt }`; the UI reads it at start-up |
| `POST /auth/local/login` | `{ username, password }` → session cookie `qm_local_session` (`HttpOnly; SameSite=Strict`), 5 failures per 5 minutes per client address, then `429` |
| `POST /auth/local/logout` | Clears the session |
| `GET /health`, `GET /healthz` | `{"status":"ok"}` |
| `GET\|PATCH\|POST /api/quotedata/v1/quote…` | The QuoteData relay (allow-listed routes only) |

## Appendix C. Questions only the owners can answer

1. **Handoff scope** (G4): story or diagram? Is the case number checked?
2. **Quote ID format** (G5) for the Handoff check.
3. **Values of `userAllowedAction`** other than `read`, and what each allows.
4. **OMW.Support can complete?** Marked "to confirm". Does Sales.Read need to exist?
5. **What "assigned" means** for `VIEW_ASSIGNED_QUOTE`: by role, or the `QUOTE_ACCESS` table?
6. **Which permission guards Retry**: the UI currently allows `COMPLETE` or `EDIT`.
7. **Email claim** in the access token (IAM team). If it is absent, check 7 of Handoff changes.
8. **Browsers and third-party cookies** (G7). Does "Continue sign-in in a new window" share a session with the frame, or only a Handoff does?
9. **Where the UI is served**: the root of the host, or under `/omw-ui/`.
10. **Idle timeout** for DIRECT sessions. The UI has no idle timer; it reacts to the 401 the server sends.
