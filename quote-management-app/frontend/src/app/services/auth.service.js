'use strict';

angular.module('quoteManagement')
    .factory('AuthService', ['$q', '$window', '$location', '$http', function($q, $window, $location, $http) {
        var ssoSession = $window.__ssoAuth || { enabled: false, authenticated: false };
        var localSession = $window.__localAuth || { enabled: false, authenticated: false };
        var mode = localSession.authenticated ? 'local' : 'sso';
        var expired = false;
        // A person who arrived from a Dynamics case has no sign-in of their own: the server session is bound to one quote.
        var caseSession = null;

        function localActive() {
            return localSession.authenticated && localSession.user && localSession.expiresAt > Date.now();
        }

        function ssoActive() {
            return ssoSession.authenticated && ssoSession.user && ssoSession.expiresAt > Date.now();
        }

        function getUser() {
            if (expired) return null;
            if (mode === 'case') return caseSession ? caseSession.user : null;
            if (mode === 'local') return localActive() ? localSession.user : null;
            return ssoActive() ? ssoSession.user : null;
        }

        // The server already validated AZURE_CLIENT_ID/AZURE_TENANT_ID/AZURE_CLIENT_SECRET before it
        // set this flag (see sso-auth.js's ssoConfiguration()), so there is nothing left to check here.
        function configured() {
            return ssoSession.enabled === true;
        }

        function validReturnUrl(url) {
            if (typeof url !== 'string' || /[\\#]/.test(url)) return false;
            return /^(\/quotes(?:\/[^/?]+)?|\/search|\/support-tickets)(?:\?.*)?$/.test(url);
        }

        function requireLogin(reason) {
            expired = true;
            if (mode === 'case') {
                // Nothing to sign in to: the case has to be reopened from Dynamics.
                $location.url('/no-access?reason=session').replace();
                return;
            }
            var destination = $location.path() === '/login' ? $location.search().returnTo : $location.url();
            var query = {};
            if (validReturnUrl(destination)) query.returnTo = destination;
            if (reason) query.reason = reason;
            $location.path('/login').search(query).replace();
        }

        function ssoLoginUrl(returnTo) {
            return '/auth/sso/login' + (returnTo ? '?returnTo=' + encodeURIComponent(returnTo) : '');
        }

        // Where "Continue sign-in in a new window" goes. It is the configured address, or this site's own sign-in page;
        // nothing from the page (and never a GUID) is added to it.
        function newWindowSignInUrl() {
            var configured = $window.APP_CONFIG && $window.APP_CONFIG.signIn && $window.APP_CONFIG.signIn.newWindowUrl;
            var fallback = $window.location.origin + '/#!/login';
            if (typeof configured !== 'string' || !configured.trim()) return fallback;
            try {
                var url = new URL(configured.trim(), $window.location.origin);
                return url.protocol === 'https:' || url.origin === $window.location.origin ? url.href : fallback;
            } catch (error) {
                return fallback;
            }
        }

        return {
            getUser: getUser,
            isCaseSession: function() { return mode === 'case' && !expired && !!caseSession; },
            setCaseSession: function(info) {
                caseSession = { quoteRequestId: info && info.quoteRequestId, user: { name: 'Dynamics case', username: '', authType: 'case' } };
                mode = 'case';
                expired = false;
            },
            newWindowSignInUrl: newWindowSignInUrl,
            isAuthenticated: function() { return !!getUser(); },
            isSsoConfigured: configured,
            getInitializationError: function() { return $window.__authError; },
            isLocalLoginSupported: function() {
                // Username/password sign-in is offered everywhere; the server decides whether it is configured.
                return true;
            },
            isLocalLoginEnabled: function() { return localSession.enabled === true; },
            getLocalInitializationError: function() { return $window.__localAuthError; },
            getReturnUrl: function() {
                var target = $location.search().returnTo;
                return validReturnUrl(target) ? target : '/quotes';
            },
            requireLogin: requireLogin,
            loginLocal: function(username, password) {
                if (!localSession.enabled) {
                    return $q.reject({ data: { message: 'Local sign-in is not enabled on this server.' } });
                }
                return $http.post('/auth/local/login', { username: username, password: password }).then(function(response) {
                    var session = response.data;
                    if (!session || !session.authenticated || !session.user ||
                        typeof session.user.username !== 'string' || !Number.isFinite(session.expiresAt) ||
                        session.expiresAt <= Date.now()) {
                        return $q.reject({ data: { message: 'The server did not create a valid local session.' } });
                    }
                    localSession = session;
                    mode = 'local';
                    expired = false;
                    return session.user;
                });
            },
            // Exposed primarily so tests can verify the redirect target without needing to stub the
            // browser's (largely un-spy-able) window.location.assign; production code builds the same
            // URL inside login() below.
            ssoLoginUrl: ssoLoginUrl,
            // A full-page redirect to the server, which builds the Azure AD authorize URL and starts
            // the confidential-client authorization-code flow (see GET /auth/sso/login in sso-auth.js).
            // Kept as a Promise for API compatibility with LoginCtrl's signIn().catch().
            login: function() {
                if (!configured()) {
                    return $q.reject(new Error('Single sign-on is unavailable. Check the application configuration and reload.'));
                }
                $window.location.assign(ssoLoginUrl(this.getReturnUrl()));
                return $q.when();
            },
            // The server verified the caller's identity itself while exchanging the authorization code
            // for tokens (see sso-auth.js's callback handler); it is never verified again per API call.
            // Both local and SSO callers now rely purely on the HTTP-only session cookie, so this always
            // resolves to null and the proxy never receives (or needs) a bearer token from the browser.
            acquireProxyIdentity: function() {
                if (!getUser()) {
                    return $q.reject({ status: 401, authRequired: true, message: 'Please sign in to continue.' });
                }
                return $q.when(null);
            },
            logout: function() {
                if (mode === 'case') {
                    requireLogin();
                    return $q.when();
                }
                if (mode === 'local') {
                    return $http.post('/auth/local/logout', {}).then(function() {
                        localSession = { enabled: localSession.enabled, authenticated: false, user: null, expiresAt: null };
                        requireLogin();
                    });
                }
                return $http.post('/auth/sso/logout', {}).then(function() {
                    ssoSession = { enabled: ssoSession.enabled, authenticated: false, user: null, expiresAt: null };
                    requireLogin();
                });
            }
        };
    }]);
