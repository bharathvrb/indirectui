describe('Common SSO workspace', function() {
    'use strict';
    var auth, root, location, q, interceptor, win, previous, backend;

    function ssoSession(overrides) {
        return Object.assign({ enabled: true, authenticated: false, user: null, expiresAt: null }, overrides);
    }

    beforeEach(function() {
        previous = {
            sso: window.__ssoAuth, local: window.__localAuth, appConfig: window.APP_CONFIG
        };
        window.__ssoAuth = ssoSession();
        window.__localAuth = { enabled: false, authenticated: false, user: null, expiresAt: null };
        window.APP_CONFIG = angular.extend({}, window.APP_CONFIG);
        angular.mock.module('quoteManagement', function($provide, $controllerProvider) {
            $provide.constant('API_BASE_URL', '/api');
            ['QuoteListCtrl', 'QuoteDetailCtrl', 'SupportTicketsCtrl'].forEach(function(name) {
                $controllerProvider.register(name, function() {});
            });
        });
    });

    function initialize() {
        angular.mock.inject(function(AuthService, $rootScope, $location, $q, $window, AuthInterceptor, $templateCache, $httpBackend) {
            auth = AuthService;
            root = $rootScope;
            location = $location;
            q = $q;
            win = $window;
            interceptor = AuthInterceptor;
            backend = $httpBackend;
            ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets'].forEach(function(path) {
                $templateCache.put('app/components/' + path + '.html', '<div></div>');
            });
        });
    }

    afterEach(function() {
        window.__ssoAuth = previous.sso;
        window.__localAuth = previous.local;
        window.APP_CONFIG = previous.appConfig;
    });

    it('grants no access before the server reports a session', function() {
        initialize();
        expect(auth.isAuthenticated()).toBe(false);
        expect(root.canUpdateQuotes).toBe(false);
    });

    it('preserves a case link and query state when routing to sign-in', function() {
        initialize();
        location.url('/quotes/Q-123?tab=errors');
        root.$digest();
        expect(location.path()).toBe('/login');
        expect(location.search().returnTo).toBe('/quotes/Q-123?tab=errors');
        expect(auth.getReturnUrl()).toBe('/quotes/Q-123?tab=errors');
    });

    it('accepts the Search page as a return destination', function() {
        initialize();
        location.search('returnTo', '/search?search=ABC');
        expect(auth.getReturnUrl()).toBe('/search?search=ABC');
        location.search('returnTo', '/search/extra');
        expect(auth.getReturnUrl()).toBe('/quotes');
    });

    it('rejects external or unrecognized return destinations', function() {
        initialize();
        ['https://outside.test/', '//outside.test', '/login', '/quotes\\outside', '/unknown'].forEach(function(target) {
            location.search('returnTo', target);
            expect(auth.getReturnUrl()).toBe('/quotes');
        });
    });

    it('trusts the server-reported enabled flag rather than inspecting any client configuration itself', function() {
        initialize();
        expect(auth.isSsoConfigured()).toBe(true);
        window.__ssoAuth.enabled = false;
        expect(auth.isSsoConfigured()).toBe(false);
    });

    it('builds the server login redirect URL, encoding the return destination (login() performs the actual full-page navigation, which is not spy-able across browsers)', function() {
        initialize();
        location.search('returnTo', '/quotes/Q-123');
        expect(auth.ssoLoginUrl(auth.getReturnUrl())).toBe('/auth/sso/login?returnTo=' + encodeURIComponent('/quotes/Q-123'));
        expect(auth.ssoLoginUrl('')).toBe('/auth/sso/login');
    });

    it('refuses to redirect when the server has not configured SSO', function() {
        window.__ssoAuth.enabled = false;
        initialize();
        var rejected;
        auth.login().catch(function(error) { rejected = error; });
        root.$digest();
        expect(rejected).toBeDefined();
    });

    it('recognizes the signed-in SSO user from the server session, until it expires', function() {
        window.__ssoAuth = ssoSession({
            authenticated: true, user: { name: 'SSO Fixture', username: 'sso-fixture@example.test', authType: 'sso' },
            expiresAt: Date.now() + 3600000
        });
        initialize();
        expect(auth.isAuthenticated()).toBe(true);
        expect(auth.getUser().authType).toBe('sso');
        window.__ssoAuth.expiresAt = Date.now() - 1000;
        expect(auth.isAuthenticated()).toBe(false);
    });

    it('never attaches a bearer token for either local or SSO proxy callers; the cookie session proves identity', function() {
        window.__ssoAuth = ssoSession({
            authenticated: true, user: { name: 'SSO Fixture', username: 'sso-fixture@example.test', authType: 'sso' },
            expiresAt: Date.now() + 3600000
        });
        initialize();
        var config;
        interceptor.request({ url: '/api/quotedata/v1/quote' }).then(function(value) { config = value; });
        root.$digest();
        expect(config.headers.Authorization).toBeUndefined();
        expect(config.headers.authorization).toBeUndefined();
    });

    it('never sends a request to a lookalike proxy origin', function() {
        initialize();
        var config = { url: 'https://outside.invalid/api/quotedata/v1/quote' };
        expect(interceptor.request(config)).toBe(config);
    });

    it('does not expire the user session when the upstream service token is rejected', function() {
        window.__ssoAuth = ssoSession({
            authenticated: true, user: { name: 'SSO Fixture', username: 'sso-fixture@example.test', authType: 'sso' },
            expiresAt: Date.now() + 3600000
        });
        initialize();
        location.url('/quotes');
        interceptor.responseError({
            status: 502, data: { code: 'UPSTREAM_UNAUTHORIZED' }, config: { url: '/api/quotedata/v1/quote' }
        }).catch(angular.noop);
        root.$digest();
        expect(auth.isAuthenticated()).toBe(true);
        expect(location.path()).toBe('/quotes');
    });

    it('returns to login when the proxy cannot verify the caller identity', function() {
        window.__ssoAuth = ssoSession({
            authenticated: true, user: { name: 'SSO Fixture', username: 'sso-fixture@example.test', authType: 'sso' },
            expiresAt: Date.now() + 3600000
        });
        initialize();
        location.url('/quotes/Q-123');
        interceptor.responseError({ status: 401, config: { url: '/api/quotedata/v1/quote' } }).catch(angular.noop);
        root.$digest();
        expect(auth.isAuthenticated()).toBe(false);
        expect(location.path()).toBe('/login');
        expect(location.search().returnTo).toBe('/quotes/Q-123');
    });

    it('does not attach a bearer token to templates or lookalike origins', function() {
        initialize();
        var template = { url: 'app/components/login/login.html' };
        var foreign = { url: 'https://quotes.test.evil/api/quotedata/v1/quote' };
        expect(interceptor.request(template)).toBe(template);
        expect(interceptor.request(foreign)).toBe(foreign);
    });

    it('keeps the active URL when session reauthentication is needed', function() {
        initialize();
        location.url('/quotes/Q-456?tab=processing');
        auth.requireLogin('session-expired');
        expect(location.path()).toBe('/login');
        expect(location.search().returnTo).toBe('/quotes/Q-456?tab=processing');
        expect(location.search().reason).toBe('session-expired');
        expect(auth.isAuthenticated()).toBe(false);
    });

    it('rejects an unauthenticated API request', function() {
        initialize();
        var rejected;
        interceptor.request({ url: '/api/quotedata/v1/quote' }).catch(function(error) { rejected = error; });
        root.$digest();
        expect(rejected.status).toBe(401);
    });

    it('signs out of the server session and sends the user back to sign-in', function() {
        window.__ssoAuth = ssoSession({
            authenticated: true, user: { name: 'SSO Fixture', username: 'sso-fixture@example.test', authType: 'sso' },
            expiresAt: Date.now() + 3600000
        });
        initialize();
        backend.expectPOST('/auth/sso/logout', {}).respond(200, { enabled: true, authenticated: false, user: null, expiresAt: null });
        auth.logout();
        backend.flush();
        expect(auth.isAuthenticated()).toBe(false);
        expect(location.path()).toBe('/login');
    });

    it('updates mobile navigation on the root scope', function() {
        initialize();
        root.toggleNavigation();
        expect(root.mobileMenuOpen).toBe(true);
        root.toggleNavigation();
        expect(root.mobileMenuOpen).toBe(false);
    });
});

describe('Compact SSO sign-in', function() {
    'use strict';
    var template, element, scope;
    beforeAll(function(done) {
        var request = new XMLHttpRequest();
        request.open('GET', '/base/src/app/components/login/login.html');
        request.onload = function() {
            if (request.status !== 200) { done.fail('Login template could not load.'); return; }
            template = request.responseText;
            done();
        };
        request.onerror = function() { done.fail('Login template could not load.'); };
        request.send();
    });
    beforeEach(angular.mock.module('quoteManagement'));
    afterEach(function() {
        if (scope) scope.$destroy();
        if (element) element.remove();
    });
    it('renders only the sign-in card without promotional captions', angular.mock.inject(function($rootScope, $compile, $templateCache) {
        $templateCache.put('app/components/login/login.html', '<div></div>');
        scope = $rootScope.$new();
        scope.ssoConfigured = true;
        element = $compile(template)(scope);
        scope.$digest();
        expect(element[0].querySelectorAll('section').length).toBe(1);
        expect(element[0].querySelector('#signin-title').textContent).toBe('Sign in');
        expect(element[0].querySelector('.qm-login-btn').disabled).toBe(false);
        ['Every quote', 'One clear', 'Find it faster', 'See the whole picture', 'Resolve with confidence', 'Diagnose']
            .forEach(function(caption) { expect(element[0].textContent).not.toContain(caption); });
    }));
});

describe('Workspace theme preferences', function() {
    'use strict';
    var previous;
    beforeEach(function() { previous = window.QuoteTheme.getPreference(); });
    afterEach(function() { window.QuoteTheme.setPreference(previous); });

    it('keeps Bootstrap and application themes synchronized', function() {
        ['dark', 'light'].forEach(function(theme) {
            window.QuoteTheme.setPreference(theme);
            expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
            expect(document.documentElement.getAttribute('data-bs-theme')).toBe(theme);
            expect(window.localStorage.getItem('omw-theme')).toBe(theme);
        });
    });

    it('resolves system appearance without saving the resolved preference', function() {
        window.QuoteTheme.setPreference('system');
        expect(window.QuoteTheme.getPreference()).toBe('system');
        expect(window.localStorage.getItem('omw-theme')).toBe('system');
        expect(document.documentElement.getAttribute('data-theme'))
            .toBe(window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    });
});
