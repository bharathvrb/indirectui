// Public deployment settings only. Never put client secrets or access tokens here.
window.APP_CONFIG = Object.assign({
    // Same-origin server proxy; it holds the QuoteData service credentials (see server.properties).
    apiBaseUrl: '/api',
    // Home shows the default list of quotes (25 rows, newest first). false turns the list off and Home points to Search.
    defaultListEnabled: true,
    // Sent as category=... on the first load of that default list, and shown as the Category filter (the person can change it).
    // Leave blank to load every category.
    defaultCategory: 'Enterprise Multi-Site',
    // true: the Search page finds one quote by ID only. false: it also offers "Other fields" (free-text search).
    quoteDataLookupOnly: true,
    contractDownloadUrl: '',
    supportUrl: '',
    // Quote retry: true enables the quote-level Retry button. The server also needs QUOTEDATA_RETRY_ENABLED=true.
    features: { retryEnabled: false }
}, window.APP_CONFIG || {});

window.AUTH_CONFIG = Object.assign({
    // Masked in Git on purpose. Put the real app (client) ID and tenant ID in dist/config.js on the server, or in a
    // local copy of this file that you do not commit. While they are ****, SSO shows as not configured.
    clientId: '****',
    tenantId: '****',
    loginScopes: ['openid', 'profile', 'email', 'User.Read'],
    loginPrompt: 'select_account',
    redirectUri: window.location.origin + '/'
}, window.AUTH_CONFIG || {});

// Case links can use clean paths; the existing AngularJS router uses hash URLs.
if (/^\/(?:quotes(?:\/[^/]+)?|search|support-tickets|login)\/?$/.test(window.location.pathname)) {
    window.history.replaceState(null, '', '/#!' + window.location.pathname.replace(/\/$/, '') + window.location.search);
}
