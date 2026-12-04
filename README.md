# OMW Quote Management UI

A web workspace for **Orion Middleware (OMW) indirect quote requests**. Sales Support and OMW Support teams use it to see where every quote stands, find the exact step that failed and why, and resolve a manually fixed quote, all in one place and without asking an engineer to query a database.

> **In one sentence:** search or browse quotes, open one, see its processing journey and any error beside the step that caused it, review the customer, sites, products and contracts, and mark a manually resolved quote as completed.

---

## Contents

1. [What it does](#what-it-does)
2. [How it fits together](#how-it-fits-together)
3. [Features, backend calls and flows](#features-backend-calls-and-flows)
4. [How a quote's status is shown](#how-a-quotes-status-is-shown)
5. [Security and safety](#security-and-safety)
6. [Quality](#quality)
7. [Run it](#run-it) · [Configuration](#configuration) · [Repository layout](#repository-layout)

---

## What it does

| You want to… | The UI gives you… |
| --- | --- |
| See what is happening across quotes | **Home**: the newest quotes, a **status ring** (Received, In progress, Failed, Completed, Other) that doubles as a filter, and a **Quotes to load** dial |
| Find one quote | **Search** by quote request ID, external ID or proposal ID; **Sales Support Tickets** lists every quote linked to a ticket |
| Understand a failure | The journey card names the step it stopped at and **View all N steps** shows every step as a tile; the **Errors** tab lists the failed step open with its errors (code, message, HTTP status, retry attempt) |
| Review the quote | Tabs for **Customer** (with contacts and address, CSV export), **Sites**, **Products**, **Promotions**, **Payload** and **Contracts** |
| Fix a stuck quote | **Mark completed**: confirm, add a comment, and the quote's state becomes Manual complete (counted as Success); no step is touched. **Retry** is built and waits for the backend API |
| Work safely | Sign in with company SSO or a username and password; no credential for the backend ever reaches the browser |
| Work comfortably | Light, dark or system theme; works on phones; keyboard and screen-reader friendly; a built-in **Watch tour** video |

Everything shown comes from the backend (QuoteData) exactly as sent, under its own field name. The UI does not invent values: there is no sample data and no guessed status.

---

## How it fits together

```mermaid
flowchart LR
    U([Sales Support / OMW Support user]) -->|HTTPS| B[Browser<br/>AngularJS single-page app]
    B -->|"/api/quotedata/v1/... + session cookie"| S[Node server :8081<br/>sign-in, proxy, static files]
    S -->|"client_credentials"| T[(Token endpoint)]
    S -->|"service bearer token"| Q[(QuoteData /quotedata/v1)]
    S -->|"authorization code flow"| E[(Microsoft Entra ID<br/>SSO)]
    Q --- D[(OMW quote data:<br/>steps, errors)]
```

* **Browser:** the screens you see. It only ever talks to its own server.
* **Node server:** signs users in, keeps the QuoteData service credential, forwards only the three QuoteData calls the UI needs (read quotes, mark completed, retry), and adds a tracking ID to every request so any problem can be found in the logs.
* **QuoteData:** the system of record. The UI reads quotes from it and writes only two things: *Mark completed* and (when enabled) *Retry*.

---

## Features, backend calls and flows

Browser calls go to the Node server at `/api/quotedata/v1/...`; the server checks the session, adds a `trackingId` header and forwards the call to QuoteData at `{QUOTEDATA_BASE_URL}/...` with its own bearer token. **QuoteData is the only backend; the UI reads quotes with `GET` and changes data in two places only (Mark completed and Retry).**

| # | Feature | Backend call (QuoteData, via the server) |
| --- | --- | --- |
| 1 | [Sign in](#1-sign-in) | `GET /auth/sso/login` or `POST /auth/local/login` (the server's own routes; no QuoteData call) |
| 2 | [Home: newest quotes, status ring, filters](#2-home-newest-quotes-status-ring-and-filters) | `GET /quote?page=0&size=N&sort=createdAt,desc[&category=…]` |
| 3 | [Search by identifier](#3-search-by-identifier) | `GET /quote?quoteRequestId=…` or `?externalId=…` or `?proposalId=…` |
| 4 | [Sales Support Tickets](#4-sales-support-tickets) | `GET /quote?ticketNumber=…&sort=createdAt,desc` |
| 5 | [Open a quote](#5-open-a-quote-quote-detail) | `GET /quote?quoteRequestId=…` |
| 6 | [Processing journey and errors](#6-processing-journey-and-errors) | none extra: built from `stepExecutions` and `errorDetails` of call 5 |
| 7 | [Customer, Sites, Products, Promotions, Payload](#7-customer-sites-products-promotions-and-payload) | none extra: the same answer as call 5 |
| 8 | [Contracts](#8-contracts) | optional `GET <contractDownloadUrl>?documentType=…&dmaasId=…` |
| 9 | [Mark completed](#9-mark-completed) | `PATCH /quote/{quoteRequestId}` |
| 10 | [Retry](#10-retry-switched-off-until-the-backend-api-exists) | `POST /quote/{quoteRequestId}/retry` (assumed contract) |
| 11 | [Service token handling](#11-service-token-handling-behind-every-call) | token endpoint `client_credentials` |

### 1. Sign in

Two ways in, both ending in an HttpOnly, SameSite=Strict session cookie. A link to a quote opened without a session goes to sign-in and returns to the same quote afterwards. No token is ever sent from the browser to QuoteData.

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant Server as Node server
    participant Entra as Microsoft Entra ID
    User->>Browser: Open a quote link
    Browser->>Server: GET /quotes/{id}
    Server-->>Browser: No session, go to sign-in (link remembered)
    alt Company SSO
        Browser->>Server: GET /auth/sso/login
        Server-->>Browser: Redirect to Entra ID
        User->>Entra: Sign in
        Entra-->>Server: Authorization code
        Server->>Entra: Exchange code (client secret stays on the server)
        Server-->>Browser: Session cookie
    else Username and password
        Browser->>Server: POST /auth/local/login
        Server-->>Browser: Session cookie (1 hour)
    end
    Browser->>Server: Back to the remembered link
```

*Errors:* five failed password attempts per client address in five minutes are blocked for a while; an expired session shows "Your session has expired. Sign in again."

### 2. Home: newest quotes, status ring and filters

Home makes **one** request for the chosen number of quotes (default 25, set with the **Quotes to load** dial, at most the configured maximum). The status ring, the filters and the 25-per-page paging then work on those quotes in the browser, so they are instant and cost no further calls.

```mermaid
flowchart TD
    A[Open Home] --> B["GET /quote?page=0&size=N&sort=createdAt,desc<br/>(+ category when a default is configured)"]
    B --> C[N quotes held in the browser]
    C --> D["Status ring: counts by group<br/>Received, In progress, Failed, Completed, Other"]
    C --> E["Filters: State, Category, Channel, created dates"]
    C --> F["Table: 25 per page"]
    D -->|click a slice or row| G[Only that status is listed]
    G -->|"Escape, click empty space, ring centre"| C
    H[Refresh, or a new Quotes to load count] --> B
    F -->|click a quote| I[Quote detail]
```

*Backend answer used:* a page of quotes (`quoteRequestId`, `externalId`, `category`, `state`, `customerName`, `channelType`, `createdAt`, `updatedAt`, support ticket number). *Errors:* 401 asks to sign in again; an unreachable server or a malformed answer shows a message with a Retry and the tracking ID.

### 3. Search by identifier

Search asks what to look up by, then for the value. Each type makes exactly one call, so "not found" always means that identifier does not exist; there is no guessing and no fallback. The result table has one row; click it to open the quote.

```mermaid
flowchart TD
    A[Search page] --> B{Look up by}
    B -->|Quote request ID| C["GET /quote?quoteRequestId=…"]
    B -->|External ID| D["GET /quote?externalId=…"]
    B -->|Proposal ID| E["GET /quote?proposalId=…"]
    B -->|Support ticket| T[Sales Support Tickets page]
    C --> R{Answer}
    D --> R
    E --> R
    R -->|200| L[Result row] --> Q[Quote detail]
    R -->|404| N["Quote not found for this identifier"]
    R -->|"401, 403, network"| M["Specific message + tracking ID"]
    X[Clear] --> A
```

### 4. Sales Support Tickets

Lists every quote linked to a ticket number, newest first, with the same status counts and table as Home.

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant API as Node server
    participant QD as QuoteData
    User->>UI: Enter ticket number, Search
    UI->>API: GET /api/quotedata/v1/quote?ticketNumber=…&sort=createdAt,desc
    API->>QD: GET /quote?ticketNumber=… (service token)
    QD-->>API: Quotes linked to the ticket
    API-->>UI: Same JSON
    UI-->>User: Counts by status and a table of quotes
    User->>UI: Click a quote
    UI-->>User: Quote detail (feature 5)
```

### 5. Open a quote (quote detail)

One call returns everything about the quote. Every tab, the journey and the errors are built from that single answer, so moving between tabs makes no further requests. **Reload** repeats the call.

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant API as Node server
    participant QD as QuoteData
    User->>UI: Click a quote or open its link
    UI->>API: GET /api/quotedata/v1/quote?quoteRequestId=…
    API->>API: Check session, add trackingId
    API->>QD: GET /quote?quoteRequestId=… (service token)
    QD-->>API: Customer, contacts, sites, items, stepExecutions, errorDetails, payload
    API-->>UI: Same JSON (provider error bodies never pass through)
    UI-->>User: Header, journey ring and seven tabs
```

*Errors:* 403 shows **Access denied**, 404 **Quote not found**, 410 **Quote archived**, anything else "Unable to load quote details" with the tracking ID.

### 6. Processing journey and errors

No extra call: the journey is built from `stepExecutions` and each error is attached to its step by `errorDetails[].stepExecutionId = stepExecutions[].id`.

```mermaid
flowchart TD
    A["stepExecutions[]"] --> J["Journey card:<br/>ring = finished ÷ applicable steps<br/>counts: success, failed, active, pending, skipped, not required"]
    B["errorDetails[]"] --> M{"Has stepExecutionId<br/>of a known step?"}
    A --> M
    M -->|Yes| S["Shown inside that step's row"]
    M -->|No| O["Row 'Other errors'<br/>(nothing is hidden)"]
    J -->|"quote failed"| F["Status line:<br/>Stopped at the failed step"]
    P["Errors tab: steps with errors,<br/>failed step open"]
    J -->|click a count or View all| P2["Steps pop-up: every step as a tile,<br/>filterable by status"]
    S --> P
    O --> P
    P2 -->|"click a tile with errors"| P
```

The **View all N steps** pop-up shows every step as a coloured tile under a progress strip; Escape, the close button or a click outside closes it, and a tile that has errors (or failed) opens that step in the Errors tab. Steps in the pop-up run in flow order. **Not required** steps are shown but left out of the percentage. A failed step with no error rows says "QuoteData sent no error details for this step."

### 7. Customer, Sites, Products, Promotions and Payload

All read the answer already loaded in feature 5; there is no extra backend call.

| Tab | Shows | Source fields |
| --- | --- | --- |
| Customer | Profile, key facts, address, contacts; **Export CSV** (built in the browser) | `customerName`, `tradingName`, `customerType`, `industry`, `cust*` address fields, `contacts` |
| Sites | One card per site with its details and product items | `sites` |
| Products | Each product item with its options; **View related errors** opens the Errors tab for that item | `items` |
| Promotions | Promotions applied to the quote, with the product items they relate to | the `promotion` data of each item in `items` |
| Payload | The original quote payload, formatted | `quotePayload` |

### 8. Contracts

Shows the SOA and MSA identifiers with copy buttons. When `contractDownloadUrl` is configured, a download button appears.

```mermaid
flowchart LR
    A["dmaasIdSoa, dmaasIdMsa<br/>from the loaded quote"] --> B[Contracts tab: IDs with copy buttons]
    B --> C{contractDownloadUrl configured?}
    C -->|No| D[Copy only]
    C -->|Yes| E["GET contractDownloadUrl?documentType=…&dmaasId=…"]
    E --> F[File downloads in the browser]
```

### 9. Mark completed

For a failed quote that was fixed by hand. **Only the quote's state changes; no step is sent or touched.** Nothing is sent until the user confirms. The server validates the body strictly before forwarding it.

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant API as Node server
    participant QD as QuoteData
    User->>UI: Mark completed
    UI-->>User: Dialog: quote ID, ticket, optional comment
    User->>UI: Confirm
    UI->>API: PATCH /api/quotedata/v1/quote/{id}
    Note over UI,API: { quoteRequestId, state: MANUAL_COMPLETE,<br/>comment (only if typed) }
    API->>API: Check id matches, state is MANUAL_COMPLETE, no other keys, same origin
    API->>QD: PATCH /quote/{id} (service token, never replayed)
    QD-->>API: 200 or 202
    API-->>UI: OK
    UI->>API: GET quote again
    UI-->>User: Quote as saved by QuoteData, shown as Manual complete (Success)
```

*Errors:* 403 "not allowed", 404 "not found, reload", 409 "changed while you worked, reload" (the page reloads itself); every message shows the tracking ID.

### 10. Retry (switched off until the backend API exists)

One Retry button for the whole failed quote. It is visible but disabled ("Coming soon") until both the server (`QUOTEDATA_RETRY_ENABLED=true`) and the browser (`features.retryEnabled`) switch it on.

```mermaid
flowchart LR
    A[Quote failed] --> B{Retry enabled on server and browser?}
    B -->|No| C["Button disabled: Coming soon"]
    B -->|Yes| D[Dialog lists the failed steps]
    D -->|Confirm| E["POST /quote/{id}/retry (no body)"]
    E -->|2xx| F["Quote reloads, button shows Retry requested"]
    E -->|"403, 404, 409, 501"| G[Specific message + tracking ID]
```

The endpoint is an **assumed contract**; confirm it with the QuoteData owner before switching it on.

### 11. Service token handling (behind every call)

```mermaid
sequenceDiagram
    participant Server as Node server
    participant Tok as Token endpoint
    participant QD as QuoteData
    Server->>Tok: client_credentials (first call)
    Tok-->>Server: access token
    Note over Server: Cached until 10 seconds before expiry.<br/>Concurrent requests share one token request.
    Server->>QD: GET with bearer token
    QD-->>Server: 401
    Server->>Tok: Fetch a new token
    Server->>QD: Retry the GET once
    Note over Server: PATCH and POST are never replayed.
```

Server error codes the UI turns into messages: `401 SIGN_IN_REQUIRED`, `503 SERVICE_AUTH_NOT_CONFIGURED`, `502 SERVICE_TOKEN_FAILED`, `502 UPSTREAM_UNAUTHORIZED`, `403 UPSTREAM_FORBIDDEN`, `404 QUOTE_NOT_FOUND`, `409 QUOTE_CONFLICT`, `501 RETRY_NOT_AVAILABLE`, `502 UPSTREAM_FAILED`.

---

## How a quote's status is shown

Quote states from the backend are grouped for the Home ring: a state containing SUCCESS, or MANUAL_COMPLETE, counts as **Completed**, Failure counts as **Failed**, and **Other** is every state that is not Received, In progress, Failed or Completed, so the groups always add up to the total.

Each processing step is one of these, using the backend's own status:

```mermaid
flowchart LR
    P[Pending] --> I[In progress]
    I --> S[Success / Completed]
    I --> F[Failed]
    P -.-> N[Not required]
    F -->|"Mark completed"| S
```

* The journey ring shows `finished steps ÷ applicable steps`; **Not required** steps are shown but ignored in the percentage.
* The Errors tab lists only steps that reported errors, or that failed, in flow order; steps with nothing to report are in the steps pop-up.
* Status is never shown by colour alone: every state also has a word and an icon.

---

## Security and safety

* **No backend secret in the browser.** The server holds the QuoteData service credential and the SSO client secret; the browser only has an HttpOnly, SameSite=Strict session cookie.
* **A narrow proxy.** Only the three QuoteData routes above are forwarded. The Mark completed body is checked field by field before it is sent, and requests that change data must come from the app's own origin.
* **Safe errors.** Backend error bodies and secrets are never sent to the browser. Each message shows a **tracking ID** that matches one line in the server log.
* **Hardened responses.** Strict Content-Security-Policy, no inline scripts, `X-Frame-Options: DENY`, no-referrer, HSTS behind HTTPS. Sign-in attempts are rate limited.
* **Show only what is sent.** No guessed data, no relabelled statuses.

---

## Quality

* **355 UI tests** (Karma/Jasmine in a real browser) and **71 server tests** cover search, Home filtering, the journey, Mark completed, sign-in, the proxy and error handling.
* **Accessibility:** WCAG AA contrast in both themes, visible focus rings, full keyboard use, status never by colour alone, reduced-motion respected.
* **Responsive:** phones to wide desktops; the menu collapses to icons or slides in.
* **Built-in tour:** a recorded walkthrough, re-recordable with `tools/record-tour.cjs`.

---

## Run it

Requirements: Node.js 22 or newer, and a machine on the Comcast network (QuoteData is an internal host).

```bash
cd quote-management-app/frontend
npm ci
# edit server.properties: fill in the <...> values (client secret, local password)
git update-index --skip-worktree server.properties   # keep your secret out of commits
npm start
```

Open **http://127.0.0.1:8081/** and sign in with SSO, or with the username and password from `server.properties`. To let other people use it from their machines, set `QM_HOST` and `QM_PUBLIC_ORIGIN` in `server.properties` (see the frontend README).

`npm start` builds the app into `dist/`, loads `server.properties` and starts the server on `127.0.0.1:8081`. It prints which settings it loaded.

## Configuration

| File | Holds |
| --- | --- |
| `frontend/server.properties` | Server settings: QuoteData service account, token/QuoteData URLs, SSO verification IDs, username/password sign-in, listening address. Committed with placeholders; never commit the real secret. |
| `frontend/src/config.js` | Public browser settings: list mode, default category and page size, retry switch, optional support/contract URLs. Rebuild (`npm start` does it) after changes. |

See [frontend/README.md](quote-management-app/frontend/README.md) for every setting, the proxy contract, troubleshooting and tests.

## Repository layout

```
quote-management-app/frontend/
  server.js              Node server: static files, sign-in, QuoteData proxy, properties loader
  quote-data-proxy.js    Authenticated proxy to QuoteData (token caching, error mapping)
  local-auth.js          Username/password sign-in and same-origin request checks
  sso-identity.js        Verifies Entra ID (SSO) ID tokens
  src/                   AngularJS app (screens, services, styles)
  tests/                 Karma UI specs and Node server tests
openspec/                Design proposals and specs for this app
```
