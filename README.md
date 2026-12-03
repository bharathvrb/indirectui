# OMW Quote Management UI

A web workspace for **Orion Middleware (OMW) indirect quote requests**. Sales Support and OMW Support teams use it to see where every quote stands, find the exact step that failed and why, and resolve a manually fixed quote, all in one place and without asking an engineer to query a database.

> **In one sentence:** search or browse quotes, open one, see its processing journey and any error beside the step that caused it, review the customer, sites, products and contracts, and mark a manually resolved quote as completed.

![Home: the newest quotes and a status ring](docs/images/01-home.png)

---

## Contents

1. [What it does](#what-it-does)
2. [How it fits together](#how-it-fits-together)
3. [A tour of the screens](#a-tour-of-the-screens)
4. [Features and the backend calls behind them](#features-and-the-backend-calls-behind-them)
5. [Flows](#flows)
6. [How a quote's status is shown](#how-a-quotes-status-is-shown)
7. [Security and safety](#security-and-safety)
8. [Quality](#quality)
9. [Run it](#run-it) · [Configuration](#configuration) · [Repository layout](#repository-layout)

---

## What it does

| You want to… | The UI gives you… |
| --- | --- |
| See what is happening across quotes | **Home**: the newest quotes, a **status ring** (Received, In progress, Failed, Completed, Other) that doubles as a filter, and a **Quotes to load** dial |
| Find one quote | **Search** by quote request ID, external ID or proposal ID; **Sales Support Tickets** lists every quote linked to a ticket |
| Understand a failure | One **Processing** tab: every step in order, the failed step open, and its errors (code, message, HTTP status, retry attempt) right inside it |
| Review the quote | Tabs for **Customer** (with contacts and address, CSV export), **Sites**, **Products**, **Promotions**, **Events**, **Payload** and **Contracts** |
| Fix a stuck quote | **Mark completed**: review every step and what it becomes, add a comment, confirm. **Retry** is built and waits for the backend API |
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
    Q --- D[(OMW quote data:<br/>steps, errors, events)]
```

* **Browser:** the screens you see. It only ever talks to its own server.
* **Node server:** signs users in, keeps the QuoteData service credential, forwards only the three QuoteData calls the UI needs (read quotes, mark completed, retry), and adds a tracking ID to every request so any problem can be found in the logs.
* **QuoteData:** the system of record. The UI reads quotes from it and writes only two things: *Mark completed* and (when enabled) *Retry*.

---

## A tour of the screens

### Home: the newest quotes and a status ring

Home opens with the latest quotes (25 by default). The ring counts them by status; **click a slice or a row to see only those quotes**. Click the centre, press **Escape**, click empty space or **Refresh** to see them all again. The picks happen in the browser, so they are instant.

![Home with the Failed status picked](docs/images/03-home-failed.png)

**Quotes to load** opens a rotary dial: turn it (or use the arrow keys) to choose how many quotes to fetch, up to the configured maximum.

![The Quotes to load dial](docs/images/02-home-dial.png)

**Filters** stay minimised until needed: State, Category, Channel and a created-date range.

![Filters open](docs/images/04-home-filters.png)

### Search: open one quote by an identifier

Choose what to look up by (quote request ID, external ID or proposal ID), type the value and press **Search**; **Clear** empties the box. One identifier makes exactly one backend call, so "not found" always means that identifier does not exist.

![Search](docs/images/05-search.png)

### Quote detail: header, processing journey and failure

The header shows the quote's state, IDs, who created it and when. The **processing journey** card shows progress as a ring and one count per step status (click a count to see only those steps). When the quote failed, the failed step appears once in a red panel; **View details** opens it.

![Quote header and journey](docs/images/06-detail-header-journey.png)

### One Processing tab: steps and errors together

Each step is a row. The failed step opens by default with the errors the backend linked to it. Errors that belong to no step are listed under **Other errors**, so nothing is hidden.

![Processing tab with the failed step open](docs/images/07-processing-failed-step.png)

### Customer, Sites, Products and more

| | |
| --- | --- |
| ![Customer](docs/images/08-customer.png) **Customer:** profile, key facts, address and contacts. **Export CSV** downloads the customer details. | ![Sites](docs/images/09-sites.png) **Sites:** one card per site with its address, details and product items. |
| ![Products](docs/images/10-products.png) **Products:** each product item with its options; **View related errors** jumps to the step errors for that item. | ![Events](docs/images/11-events.png) **Events:** the timeline of events sent to ONP and the responses. |
| ![Payload](docs/images/12-payload.png) **Payload:** the original quote payload, formatted. **Promotions** and **Contracts** (SOA and MSA IDs, copy buttons, optional download) complete the set. | ![Mark completed](docs/images/13-mark-completed.png) **Mark completed:** lists every step and what it becomes; nothing is sent until you confirm. |

### Sales Support Tickets

Enter a ticket number to list every quote linked to it, with the same status counts and table as the rest of the app.

![Sales Support Tickets](docs/images/14-support-tickets.png)

### Dark theme and the tour

The theme (light, dark or system) is chosen from the top bar. **Watch tour** in the left menu plays a two-and-a-half-minute walkthrough of all of the above.

![Home in the dark theme](docs/images/15-home-dark.png)

---

## Features and the backend calls behind them

Browser calls go to the server at `/api/quotedata/v1/...`; the server forwards them to QuoteData at `{QUOTEDATA_BASE_URL}/...` with its own bearer token. Nothing else is forwarded.

| Feature | Screen | Backend call (via the server) |
| --- | --- | --- |
| Newest quotes, status ring, filters, size dial | Home | `GET /quote?page=0&size=<count>&sort=createdAt,desc[&category=…]` (one call; the ring, filters and 25-per-page paging then work in the browser) |
| Look up by quote request ID / external ID / proposal ID | Search | `GET /quote?quoteRequestId=…` or `?externalId=…` or `?proposalId=…` (exactly one) |
| Quotes linked to a support ticket | Sales Support Tickets | `GET /quote?ticketNumber=…&sort=createdAt,desc` |
| Open a quote (header, journey, every tab) | Quote detail | `GET /quote?quoteRequestId=…` returns customer, contacts, sites, items, `stepExecutions`, `errorDetails`, events and payload in one answer |
| Processing journey, step filter, errors beside their step | Quote detail | No extra call: built from `stepExecutions` and `errorDetails` (errors match steps by `stepExecutionId`) |
| Customer CSV export | Customer tab | No call: built in the browser from the loaded quote |
| Mark completed | Quote detail | `PATCH /quote/{quoteRequestId}` with `state: SUCCESS` and each step set to `COMPLETED`, plus an optional comment |
| Retry (switched off until the backend API exists) | Quote detail | `POST /quote/{quoteRequestId}/retry` (assumed contract; only when enabled on server and browser) |
| Contract download (optional) | Contracts tab | `GET <contractDownloadUrl>?documentType=…&dmaasId=…` when configured |
| Sign in | Login | SSO: `GET /auth/sso/login` (server-side Entra ID flow). Username and password: `POST /auth/local/login`. Both give an HttpOnly session cookie |

---

## Flows

### Sign in

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant Server as Node server
    participant Entra as Microsoft Entra ID
    User->>Browser: Open a quote link
    Browser->>Server: GET /quotes/{id}
    Server-->>Browser: No session: go to sign-in (remember the link)
    alt Company SSO
        Browser->>Server: GET /auth/sso/login
        Server-->>Browser: Redirect to Entra ID
        User->>Entra: Sign in
        Entra-->>Server: Authorization code
        Server->>Entra: Exchange code (client secret stays on the server)
        Server-->>Browser: HttpOnly session cookie
    else Username and password
        Browser->>Server: POST /auth/local/login
        Server-->>Browser: HttpOnly session cookie (1 hour)
    end
    Browser->>Server: Back to the remembered quote link
```

### Home: one request, then everything is instant

```mermaid
flowchart TD
    A[Open Home] --> B["One request: GET /quote?page=0&size=N&sort=createdAt,desc"]
    B --> C[N quotes held in the browser]
    C --> D[Status ring counts them by group]
    C --> E[Filters narrow them locally]
    C --> F[Table shows 25 per page locally]
    D -->|"click a slice or row"| E
    E -->|"Escape, click empty space, centre of the ring"| C
    G[Refresh or a new Quotes to load count] --> B
```

### Open a quote and find the failure

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant API as Node server
    participant QD as QuoteData
    User->>UI: Click a quote (or search for it)
    UI->>API: GET /api/quotedata/v1/quote?quoteRequestId=…
    API->>API: Check session, add trackingId
    API->>QD: GET /quote?quoteRequestId=… (service bearer token)
    QD-->>API: Quote with steps, errors, events
    API-->>UI: Same JSON (provider details never leak)
    UI->>UI: Build journey from stepExecutions<br/>Attach errors to steps by stepExecutionId
    UI-->>User: Header, journey ring, failed step panel
    User->>UI: View details
    UI-->>User: Processing tab: failed step open with its errors
```

### Mark completed

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser
    participant API as Node server
    participant QD as QuoteData
    User->>UI: Mark completed
    UI-->>User: Dialog: every step and what it becomes + optional comment
    User->>UI: Confirm
    UI->>API: PATCH /api/quotedata/v1/quote/{id}<br/>{ state: SUCCESS, stepExecutions: [{id, stepName, stepStatus: COMPLETED}], comment? }
    API->>API: Validate the body strictly (id matches, SUCCESS only, steps COMPLETED only)
    API->>QD: PATCH /quote/{id}
    QD-->>API: 200 / 202
    API-->>UI: OK
    UI->>API: GET quote again
    UI-->>User: Quote shown as saved by QuoteData
```

Steps that are **Not required** stay as they are. A step without a usable `id` blocks the button and the dialog explains why.

### Retry (ready, waiting for the backend)

```mermaid
flowchart LR
    A[Quote failed] --> B{Retry enabled on server and browser?}
    B -->|No| C["Retry button visible but disabled: Coming soon"]
    B -->|Yes| D[Dialog lists the failed steps]
    D -->|Confirm| E["POST /quote/{id}/retry"]
    E --> F[Quote reloads, button shows Retry requested]
```

### Service token handling

```mermaid
sequenceDiagram
    participant Server as Node server
    participant Tok as Token endpoint
    participant QD as QuoteData
    Server->>Tok: client_credentials (first call)
    Tok-->>Server: access token
    Note over Server: Cached until 10 seconds before expiry.<br/>Concurrent requests share one token request.
    Server->>QD: GET with bearer token
    QD-->>Server: 401?
    Server->>Tok: Refresh token, retry the GET once
    Note over Server: PATCH and POST are never replayed.
```

---

## How a quote's status is shown

Quote states from the backend are grouped for the Home ring: a state containing SUCCESS counts as **Completed**, Failure counts as **Failed**, and **Other** is every state that is not Received, In progress, Failed or Completed, so the groups always add up to the total.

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
* The failed step is always shown first in the Processing tab, then pending steps, then finished ones.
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

* **359 UI tests** (Karma/Jasmine in a real browser) and **71 server tests** cover search, Home filtering, the journey, Mark completed, sign-in, the proxy and error handling.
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
