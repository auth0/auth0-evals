import * as i0 from '@angular/core';
import { VERSION, InjectionToken, Optional, Inject, Injectable, NgModule, makeEnvironmentProviders, inject } from '@angular/core';
import * as i4 from '@auth0/auth0-spa-js';
import { Auth0Client, ResponseType } from '@auth0/auth0-spa-js';
export { AuthenticationError, ConnectError, GenericError, InMemoryCache, InvalidConfigurationError, LocalStorageCache, MfaChallengeError, MfaEnrollmentError, MfaEnrollmentFactorsError, MfaError, MfaListAuthenticatorsError, MfaRequiredError, MfaVerifyError, MissingRefreshTokenError, MissingScopesError, MyAccountApiError, NetworkError, PasskeyChallengeError, PasskeyError, PasskeyGetTokenError, PasskeyRegisterError, PasskeyVerificationRequiredError, PopupCancelledError, PopupOpenError, PopupTimeoutError, RefreshTokenMode, ResponseType, TimeoutError, UseDpopNonceError, User, isFederatedDomain } from '@auth0/auth0-spa-js';
import { BehaviorSubject, Subject, ReplaySubject, merge, defer, of, from, throwError, iif } from 'rxjs';
import { scan, filter, distinctUntilChanged, switchMap, mergeMap, shareReplay, concatMap, tap, catchError, takeUntil, withLatestFrom, map, take, first, mapTo, pluck } from 'rxjs/operators';
import { Router } from '@angular/router';
import * as i1 from '@angular/common';

var useragent = { name: '@auth0/auth0-angular', version: '2.4.0' };

class Auth0ClientFactory {
    static createClient(configFactory) {
        const config = configFactory.get();
        if (!config) {
            throw new Error('Configuration must be specified either through AuthModule.forRoot or through AuthClientConfig.set');
        }
        return new Auth0Client({
            ...config,
            auth0Client: {
                name: useragent.name,
                version: useragent.version,
                env: {
                    'angular/core': VERSION.full,
                },
            },
        });
    }
}
const Auth0ClientService = new InjectionToken('auth0.client');

/**
 * A custom type guard to help identify route definitions that are actually HttpInterceptorRouteConfig types.
 *
 * @param def The route definition type
 */
function isHttpInterceptorRouteConfig(def) {
    return typeof def !== 'string';
}
/**
 * Injection token for accessing configuration.
 *
 * @usageNotes
 *
 * Use the `Inject` decorator to access the configuration from a service or component:
 *
 * ```
 * class MyService(@Inject(AuthConfigService) config: AuthConfig) {}
 * ```
 */
const AuthConfigService = new InjectionToken('auth0-angular.config');
/**
 * Gets and sets configuration for the internal Auth0 client. This can be
 * used to provide configuration outside of using AuthModule.forRoot, i.e. from
 * a factory provided by APP_INITIALIZER.
 *
 * @usage
 *
 * ```js
 * // app.module.ts
 * // ---------------------------
 * import { AuthModule, AuthClientConfig } from '@auth0/auth0-angular';
 *
 * // Provide an initializer function that returns a Promise
 * function configInitializer(
 *   http: HttpClient,
 *   config: AuthClientConfig
 * ) {
 *   return () =>
 *     http
 *       .get('/config')
 *       .toPromise()
 *       .then((loadedConfig: any) => config.set(loadedConfig));   // Set the config that was loaded asynchronously here
 * }
 *
 * // Provide APP_INITIALIZER with this function. Note that there is no config passed to AuthModule.forRoot
 * imports: [
 *   // other imports..
 *
 *   HttpClientModule,
 *   AuthModule.forRoot(),   //<- don't pass any config here
 * ],
 * providers: [
 *   {
 *     provide: APP_INITIALIZER,
 *     useFactory: configInitializer,    // <- pass your initializer function here
 *     deps: [HttpClient, AuthClientConfig],
 *     multi: true,
 *   },
 * ],
 * ```
 *
 */
class AuthClientConfig {
    constructor(config) {
        if (config) {
            this.set(config);
        }
    }
    /**
     * Sets configuration to be read by other consumers of the service (see usage notes)
     *
     * @param config The configuration to set
     */
    set(config) {
        this.config = config;
    }
    /**
     * Gets the config that has been set by other consumers of the service
     */
    get() {
        return this.config;
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthClientConfig, deps: [{ token: AuthConfigService, optional: true }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthClientConfig, providedIn: 'root' }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthClientConfig, decorators: [{
            type: Injectable,
            args: [{ providedIn: 'root' }]
        }], ctorParameters: () => [{ type: undefined, decorators: [{
                    type: Optional
                }, {
                    type: Inject,
                    args: [AuthConfigService]
                }] }] });

class AbstractNavigator {
    constructor(location, injector) {
        this.location = location;
        try {
            this.router = injector.get(Router);
        }
        catch { }
    }
    /**
     * Navigates to the specified url. The router will be used if one is available, otherwise it falls back
     * to `window.history.replaceState`.
     *
     * @param url The url to navigate to
     */
    navigateByUrl(url) {
        if (this.router) {
            this.router.navigateByUrl(url);
            return;
        }
        this.location.replaceState(url);
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AbstractNavigator, deps: [{ token: i1.Location }, { token: i0.Injector }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AbstractNavigator, providedIn: 'root' }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AbstractNavigator, decorators: [{
            type: Injectable,
            args: [{
                    providedIn: 'root',
                }]
        }], ctorParameters: () => [{ type: i1.Location }, { type: i0.Injector }] });

/**
 * Tracks the Authentication State for the SDK
 */
class AuthState {
    constructor(auth0Client) {
        this.auth0Client = auth0Client;
        this.isLoadingSubject$ = new BehaviorSubject(true);
        this.refresh$ = new Subject();
        this.accessToken$ = new ReplaySubject(1);
        this.errorSubject$ = new ReplaySubject(1);
        /**
         * Emits boolean values indicating the loading state of the SDK.
         */
        this.isLoading$ = this.isLoadingSubject$.asObservable();
        /**
         * Trigger used to pull User information from the Auth0Client.
         * Triggers when the access token has changed.
         */
        this.accessTokenTrigger$ = this.accessToken$.pipe(scan((acc, current) => ({
            previous: acc.current,
            current,
        }), { current: null, previous: null }), filter(({ previous, current }) => previous !== current));
        /**
         * Trigger used to pull User information from the Auth0Client.
         * Triggers when an event occurs that needs to retrigger the User Profile information.
         * Events: Login, Access Token change and Logout
         */
        this.isAuthenticatedTrigger$ = this.isLoading$.pipe(filter((loading) => !loading), distinctUntilChanged(), switchMap(() => 
        // To track the value of isAuthenticated over time, we need to merge:
        //  - the current value
        //  - the value whenever the access token changes. (this should always be true of there is an access token
        //    but it is safer to pass this through this.auth0Client.isAuthenticated() nevertheless)
        //  - the value whenever refreshState$ emits
        merge(defer(() => this.auth0Client.isAuthenticated()), this.accessTokenTrigger$.pipe(mergeMap(() => this.auth0Client.isAuthenticated())), this.refresh$.pipe(mergeMap(() => this.auth0Client.isAuthenticated())))));
        /**
         * Emits boolean values indicating the authentication state of the user. If `true`, it means a user has authenticated.
         * This depends on the value of `isLoading$`, so there is no need to manually check the loading state of the SDK.
         */
        this.isAuthenticated$ = this.isAuthenticatedTrigger$.pipe(distinctUntilChanged(), shareReplay(1));
        /**
         * Emits details about the authenticated user, or null if not authenticated.
         */
        this.user$ = this.isAuthenticatedTrigger$.pipe(concatMap((authenticated) => authenticated ? this.auth0Client.getUser() : of(null)), distinctUntilChanged());
        /**
         * Emits ID token claims when authenticated, or null if not authenticated.
         */
        this.idTokenClaims$ = this.isAuthenticatedTrigger$.pipe(concatMap((authenticated) => authenticated ? this.auth0Client.getIdTokenClaims() : of(null)));
        /**
         * Emits errors that occur during login, or when checking for an active session on startup.
         */
        this.error$ = this.errorSubject$.asObservable();
    }
    /**
     * Update the isLoading state using the provided value
     *
     * @param isLoading The new value for isLoading
     */
    setIsLoading(isLoading) {
        this.isLoadingSubject$.next(isLoading);
    }
    /**
     * Refresh the state to ensure the `isAuthenticated`, `user$` and `idTokenClaims$`
     * reflect the most up-to-date values from  Auth0Client.
     */
    refresh() {
        this.refresh$.next();
    }
    /**
     * Update the access token, doing so will also refresh the state.
     *
     * @param accessToken The new Access Token
     */
    setAccessToken(accessToken) {
        this.accessToken$.next(accessToken);
    }
    /**
     * Emits the error in the `error$` observable.
     *
     * @param error The new error
     */
    setError(error) {
        this.errorSubject$.next(error);
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthState, deps: [{ token: Auth0ClientService }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthState, providedIn: 'root' }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthState, decorators: [{
            type: Injectable,
            args: [{ providedIn: 'root' }]
        }], ctorParameters: () => [{ type: i4.Auth0Client, decorators: [{
                    type: Inject,
                    args: [Auth0ClientService]
                }] }] });

class AuthService {
    constructor(auth0Client, configFactory, navigator, authState) {
        this.auth0Client = auth0Client;
        this.configFactory = configFactory;
        this.navigator = navigator;
        this.authState = authState;
        this.appStateSubject$ = new ReplaySubject(1);
        // https://stackoverflow.com/a/41177163
        this.ngUnsubscribe$ = new Subject();
        /**
         * Emits boolean values indicating the loading state of the SDK.
         */
        this.isLoading$ = this.authState.isLoading$;
        /**
         * Emits boolean values indicating the authentication state of the user. If `true`, it means a user has authenticated.
         * This depends on the value of `isLoading$`, so there is no need to manually check the loading state of the SDK.
         */
        this.isAuthenticated$ = this.authState.isAuthenticated$;
        /**
         * Emits details about the authenticated user, or null if not authenticated.
         */
        this.user$ = this.authState.user$;
        /**
         * Emits ID token claims when authenticated, or null if not authenticated.
         */
        this.idTokenClaims$ = this.authState.idTokenClaims$;
        /**
         * Emits errors that occur during login, or when checking for an active session on startup.
         */
        this.error$ = this.authState.error$;
        /**
         * Emits the value (if any) that was passed to the `loginWithRedirect` method call
         * but only **after** `handleRedirectCallback` is first called
         */
        this.appState$ = this.appStateSubject$.asObservable();
        /**
         * Provides MFA (Multi-Factor Authentication) operations as Observables.
         *
         * These methods are available after `getAccessTokenSilently` throws an `MfaRequiredError`.
         * Use the `mfa_token` from the error to call these methods.
         */
        this.mfa = {
            getAuthenticators: (mfaToken) => from(this.auth0Client.mfa.getAuthenticators(mfaToken)),
            enroll: (params) => from(this.auth0Client.mfa.enroll(params)),
            challenge: (params) => from(this.auth0Client.mfa.challenge(params)),
            getEnrollmentFactors: (mfaToken) => from(this.auth0Client.mfa.getEnrollmentFactors(mfaToken)),
            verify: (params) => from(this.auth0Client.mfa.verify(params)),
        };
        /**
         * Provides Passkey (WebAuthn) authentication as Observables.
         *
         * `signup`, `continueSignup` and `login` handle the full WebAuthn
         * challenge-response flow internally. `getSignupChallenge`,
         * `getLoginChallenge` and `getTokenWithPasskey` are granular APIs that let
         * the app run the WebAuthn ceremony itself.
         *
         * Methods that return tokens update the authentication state on success to
         * ensure consistency with the standard authentication flows. The challenge
         * methods do not change the authentication state.
         */
        this.passkey = {
            signup: (options) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.signup(options)), tap((tokenResponse) => {
                if (tokenResponse.access_token) {
                    this.authState.setAccessToken(tokenResponse.access_token);
                }
            }), catchError((error) => {
                this.authState.setError(error);
                this.authState.refresh();
                return throwError(error);
            })),
            continueSignup: (verification) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.continueSignup(verification)), tap((tokenResponse) => {
                if (tokenResponse.access_token) {
                    this.authState.setAccessToken(tokenResponse.access_token);
                }
            }), catchError((error) => {
                this.authState.setError(error);
                this.authState.refresh();
                return throwError(error);
            })),
            login: (options) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.login(options)), tap((tokenResponse) => {
                if (tokenResponse.access_token) {
                    this.authState.setAccessToken(tokenResponse.access_token);
                }
            }), catchError((error) => {
                this.authState.setError(error);
                this.authState.refresh();
                return throwError(error);
            })),
            getSignupChallenge: (options) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.getSignupChallenge(options)), catchError((error) => {
                this.authState.setError(error);
                return throwError(error);
            })),
            getLoginChallenge: (options) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.getLoginChallenge(options)), catchError((error) => {
                this.authState.setError(error);
                return throwError(error);
            })),
            getTokenWithPasskey: (options) => of(this.auth0Client).pipe(concatMap((client) => client.passkey.getTokenWithPasskey(options)), tap((tokenResponse) => {
                if (tokenResponse.access_token) {
                    this.authState.setAccessToken(tokenResponse.access_token);
                }
            }), catchError((error) => {
                this.authState.setError(error);
                this.authState.refresh();
                return throwError(error);
            })),
        };
        /**
         * Provides MyAccount API operations as Observables.
         *
         * Allows the authenticated user to list, enroll, update, and delete their
         * authentication methods, and to read and update their profile. Requires an
         * access token with the appropriate
         * `read/create/update/delete:me:authentication_methods` scopes, and
         * `read:me:profile` / `update:me:profile` for the profile methods.
         */
        this.myAccount = {
            getFactors: () => from(this.auth0Client.myAccount.getFactors()),
            getAuthenticationMethods: (type) => from(this.auth0Client.myAccount.getAuthenticationMethods(type)),
            getAuthenticationMethod: (id) => from(this.auth0Client.myAccount.getAuthenticationMethod(id)),
            deleteAuthenticationMethod: (id) => from(this.auth0Client.myAccount.deleteAuthenticationMethod(id)),
            updateAuthenticationMethod: (id, data) => from(this.auth0Client.myAccount.updateAuthenticationMethod(id, data)),
            enrollmentChallenge: (options) => from(this.auth0Client.myAccount.enrollmentChallenge(options)),
            enrollmentVerify: (options) => from(this.auth0Client.myAccount.enrollmentVerify(options)),
            getUserProfile: (options) => from(this.auth0Client.myAccount.getUserProfile(options)),
            updateUserProfile: (data) => from(this.auth0Client.myAccount.updateUserProfile(data)),
        };
        const checkSessionOrCallback$ = (isCallback) => iif(() => isCallback, this.handleRedirectCallback(), defer(() => this.auth0Client.checkSession()));
        this.shouldHandleCallback()
            .pipe(switchMap((isCallback) => checkSessionOrCallback$(isCallback).pipe(catchError((error) => {
            const config = this.configFactory.get();
            this.navigator.navigateByUrl(config.errorPath || '/');
            this.authState.setError(error);
            return of(undefined);
        }))), tap(() => {
            this.authState.setIsLoading(false);
        }), takeUntil(this.ngUnsubscribe$))
            .subscribe();
    }
    /**
     * Called when the service is destroyed
     */
    ngOnDestroy() {
        // https://stackoverflow.com/a/41177163
        this.ngUnsubscribe$.next();
        this.ngUnsubscribe$.complete();
    }
    /**
     * ```js
     * loginWithRedirect(options);
     * ```
     *
     * Performs a redirect to `/authorize` using the parameters
     * provided as arguments. Random and secure `state` and `nonce`
     * parameters will be auto-generated.
     *
     * @param options The login options
     */
    loginWithRedirect(options) {
        return from(this.auth0Client.loginWithRedirect(options));
    }
    /**
     * ```js
     * connectAccountWithRedirect({
     *   connection: 'google-oauth2',
     *   scopes: ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/drive.readonly'],
     *   authorization_params: {
     *     // additional authorization params to forward to the authorization server
     *   }
     * });
     * ```
     *
     * Redirects to the `/connect` URL using the parameters
     * provided as arguments. This then redirects to the connection's login page
     * where the user can authenticate and authorize the account to be connected.
     *
     * If connecting the account is successful, `handleRedirectCallback` will be called
     * with the details of the connected account.
     *
     * @param options The connect account options
     */
    connectAccountWithRedirect(options) {
        return from(this.auth0Client.connectAccountWithRedirect(options));
    }
    /**
     * ```js
     * await loginWithPopup(options);
     * ```
     *
     * Opens a popup with the `/authorize` URL using the parameters
     * provided as arguments. Random and secure `state` and `nonce`
     * parameters will be auto-generated. If the response is successful,
     * results will be valid according to their expiration times.
     *
     * IMPORTANT: This method has to be called from an event handler
     * that was started by the user like a button click, for example,
     * otherwise the popup will be blocked in most browsers.
     *
     * @param options The login options
     * @param config Configuration for the popup window
     */
    loginWithPopup(options, config) {
        return from(this.auth0Client.loginWithPopup(options, config).then(() => {
            this.authState.refresh();
        }));
    }
    /**
     * ```js
     * logout();
     * ```
     *
     * Clears the application session and performs a redirect to `/v2/logout`, using
     * the parameters provided as arguments, to clear the Auth0 session.
     * If the `federated` option is specified it also clears the Identity Provider session.
     * If the `openUrl` option is set to false, it only clears the application session.
     * It is invalid to set both the `federated` to true and `openUrl` to `false`,
     * and an error will be thrown if you do.
     * [Read more about how Logout works at Auth0](https://auth0.com/docs/logout).
     *
     * @param options The logout options
     */
    logout(options) {
        return from(this.auth0Client.logout(options).then(() => {
            if (options?.openUrl === false || options?.openUrl) {
                this.authState.refresh();
            }
        }));
    }
    /**
     * ```js
     * revokeRefreshToken(options).subscribe(() => ...)
     * ```
     *
     * Revokes the refresh token using the `/oauth/revoke` endpoint, so it can no
     * longer be used to obtain new access tokens. With the default (offline)
     * refresh tokens, the cached access token is kept and remains valid until it
     * expires.
     *
     * If `useRefreshTokens` is not enabled, this is a no-op.
     *
     * When using Multi-Resource Refresh Tokens (MRRT), a single refresh token may
     * cover multiple audiences, so revoking it affects all of them.
     *
     * When `refreshTokenMode` is `RefreshTokenMode.Online`, revoking the Online Refresh
     * Token also terminates the Auth0 session and clears the local cache, so
     * `isAuthenticated$` emits `false` and `user$` emits `null`.
     *
     * To terminate the user's session with a redirect, use `logout` instead.
     *
     * @param options Identifies which refresh token to revoke. Defaults to the audience configured in `authorizationParams`.
     */
    revokeRefreshToken(options) {
        return of(this.auth0Client).pipe(concatMap((client) => client.revokeRefreshToken(options)), tap(() => {
            this.authState.refresh();
        }), catchError((error) => {
            this.authState.setError(error);
            this.authState.refresh();
            return throwError(error);
        }));
    }
    /**
     * ```js
     * getAccessTokenSilently(options).subscribe(token => ...)
     * ```
     *
     * If there's a valid token stored, return it. Otherwise, opens an
     * iframe with the `/authorize` URL using the parameters provided
     * as arguments. Random and secure `state` and `nonce` parameters
     * will be auto-generated. If the response is successful, results
     * will be valid according to their expiration times.
     *
     * If refresh tokens are used, the token endpoint is called directly with the
     * 'refresh_token' grant. If no refresh token is available to make this call,
     * the SDK falls back to using an iframe to the '/authorize' URL.
     *
     * This method may use a web worker to perform the token call if the in-memory
     * cache is used.
     *
     * If an `audience` value is given to this function, the SDK always falls
     * back to using an iframe to make the token exchange.
     *
     * Note that in all cases, falling back to an iframe requires access to
     * the `auth0` cookie, and thus will not work in browsers that block third-party
     * cookies by default (Safari, Brave, etc).
     *
     * @param options The options for configuring the token fetch.
     */
    getAccessTokenSilently(options = {}) {
        return of(this.auth0Client).pipe(concatMap((client) => options.detailedResponse === true
            ? client.getTokenSilently({ ...options, detailedResponse: true })
            : client.getTokenSilently(options)), tap((token) => {
            if (token) {
                this.authState.setAccessToken(typeof token === 'string' ? token : token.access_token);
            }
            else {
                // spa-js returns undefined when cacheMode is 'cache-only' with no
                // cached entry, or when an IPSIE session_expiry ceiling is reached.
                this.authState.refresh();
            }
        }), catchError((error) => {
            this.authState.setError(error);
            this.authState.refresh();
            return throwError(error);
        }));
    }
    /**
     * ```js
     * getTokenWithPopup(options).subscribe(token => ...)
     * ```
     *
     * Get an access token interactively.
     *
     * Opens a popup with the `/authorize` URL using the parameters
     * provided as arguments. Random and secure `state` and `nonce`
     * parameters will be auto-generated. If the response is successful,
     * results will be valid according to their expiration times.
     */
    getAccessTokenWithPopup(options) {
        return of(this.auth0Client).pipe(concatMap((client) => client.getTokenWithPopup(options)), tap((token) => {
            if (token) {
                this.authState.setAccessToken(token);
            }
        }), catchError((error) => {
            this.authState.setError(error);
            this.authState.refresh();
            return throwError(error);
        }));
    }
    /**
     * ```js
     * loginWithCustomTokenExchange(options).subscribe(tokenResponse => ...)
     * ```
     *
     * Exchanges an external subject token for Auth0 tokens and establishes an authenticated session.
     *
     * This method implements the token exchange grant as specified in RFC 8693.
     * It performs a token exchange by sending a request to the `/oauth/token` endpoint
     * with the external token and returns Auth0 tokens (access token, ID token, etc.).
     *
     * The request includes the following parameters:
     * - `grant_type`: Hard-coded to "urn:ietf:params:oauth:grant-type:token-exchange"
     * - `subject_token`: The external token to be exchanged
     * - `subject_token_type`: A namespaced URI identifying the token type (must be under your organization's control)
     * - `audience`: The target audience (falls back to the SDK's default audience if not provided)
     * - `scope`: Space-separated list of scopes (merged with the SDK's default scopes)
     *
     * After a successful token exchange, this method updates the authentication state
     * to ensure consistency with the standard authentication flows.
     *
     * @param options The options required to perform the token exchange
     * @returns An Observable that emits the token endpoint response containing Auth0 tokens
     */
    loginWithCustomTokenExchange(options) {
        return of(this.auth0Client).pipe(concatMap((client) => client.loginWithCustomTokenExchange(options)), tap((tokenResponse) => {
            if (tokenResponse.access_token) {
                this.authState.setAccessToken(tokenResponse.access_token);
            }
        }), catchError((error) => {
            this.authState.setError(error);
            this.authState.refresh();
            return throwError(error);
        }));
    }
    /**
     * ```js
     * handleRedirectCallback(url).subscribe(result => ...)
     * ```
     *
     * After the browser redirects back to the callback page,
     * call `handleRedirectCallback` to handle success and error
     * responses from Auth0. If the response is successful, results
     * will be valid according to their expiration times.
     *
     * Calling this method also refreshes the authentication and user states.
     *
     * @param url The URL to that should be used to retrieve the `state` and `code` values. Defaults to `window.location.href` if not given.
     */
    handleRedirectCallback(url) {
        return defer(() => this.auth0Client.handleRedirectCallback(url)).pipe(withLatestFrom(this.authState.isLoading$), tap(([result, isLoading]) => {
            if (!isLoading) {
                this.authState.refresh();
            }
            const { appState, response_type, ...rest } = result;
            const target = appState?.target ?? '/';
            if (response_type === ResponseType.ConnectCode) {
                this.appStateSubject$.next({
                    ...(appState ?? {}),
                    response_type,
                    connectedAccount: rest,
                });
            }
            else if (appState) {
                this.appStateSubject$.next(appState);
            }
            this.navigator.navigateByUrl(target);
        }), map(([result]) => result));
    }
    /**
     * ```js
     * getDpopNonce(id).subscribe(nonce => ...)
     * ```
     *
     * Gets the DPoP nonce for the specified domain or the default domain.
     * The nonce is used in DPoP proof generation for token binding.
     *
     * @param id Optional identifier for the domain. If not provided, uses the default domain.
     * @returns An Observable that emits the DPoP nonce string or undefined if not available.
     */
    getDpopNonce(id) {
        return from(this.auth0Client.getDpopNonce(id));
    }
    /**
     * ```js
     * setDpopNonce(nonce, id).subscribe(() => ...)
     * ```
     *
     * Sets the DPoP nonce for the specified domain or the default domain.
     * This is typically used after receiving a new nonce from the authorization server.
     *
     * @param nonce The DPoP nonce value to set.
     * @param id Optional identifier for the domain. If not provided, uses the default domain.
     * @returns An Observable that completes when the nonce is set.
     */
    setDpopNonce(nonce, id) {
        return from(this.auth0Client.setDpopNonce(nonce, id));
    }
    /**
     * ```js
     * generateDpopProof(params).subscribe(proof => ...)
     * ```
     *
     * Generates a DPoP (Demonstrating Proof-of-Possession) proof JWT.
     * This proof is used to bind access tokens to a specific client, providing
     * an additional layer of security for token usage.
     *
     * @param params Configuration for generating the DPoP proof
     * @param params.url The URL of the resource server endpoint
     * @param params.method The HTTP method (e.g., 'GET', 'POST')
     * @param params.nonce Optional DPoP nonce from the authorization server
     * @param params.accessToken The access token to bind to the proof
     * @returns An Observable that emits the generated DPoP proof as a JWT string.
     */
    generateDpopProof(params) {
        return from(this.auth0Client.generateDpopProof(params));
    }
    /**
     * ```js
     * const fetcher = createFetcher(config);
     * ```
     *
     * Creates a custom fetcher instance that can be used to make authenticated
     * HTTP requests. The fetcher automatically handles token refresh and can
     * be configured with custom request/response handling.
     *
     * @param config Optional configuration for the fetcher
     * @returns A Fetcher instance configured with the Auth0 client.
     */
    createFetcher(config) {
        return this.auth0Client.createFetcher(config);
    }
    shouldHandleCallback() {
        return of(location.search).pipe(map((search) => {
            const searchParams = new URLSearchParams(search);
            return ((searchParams.has('code') ||
                searchParams.has('connect_code') ||
                searchParams.has('error')) &&
                searchParams.has('state') &&
                !this.configFactory.get().skipRedirectCallback);
        }));
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthService, deps: [{ token: Auth0ClientService }, { token: AuthClientConfig }, { token: AbstractNavigator }, { token: AuthState }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthService, providedIn: 'root' }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthService, decorators: [{
            type: Injectable,
            args: [{
                    providedIn: 'root',
                }]
        }], ctorParameters: () => [{ type: i4.Auth0Client, decorators: [{
                    type: Inject,
                    args: [Auth0ClientService]
                }] }, { type: AuthClientConfig }, { type: AbstractNavigator }, { type: AuthState }] });

class AuthGuard {
    constructor(auth) {
        this.auth = auth;
    }
    canLoad(route, segments) {
        return this.auth.isAuthenticated$.pipe(take(1));
    }
    canActivate(next, state) {
        return this.redirectIfUnauthenticated(state);
    }
    canActivateChild(childRoute, state) {
        return this.redirectIfUnauthenticated(state);
    }
    redirectIfUnauthenticated(state) {
        return this.auth.isAuthenticated$.pipe(switchMap((loggedIn) => {
            if (!loggedIn) {
                return this.auth
                    .loginWithRedirect({
                    appState: { target: state.url },
                })
                    .pipe(map(() => false));
            }
            return of(true);
        }));
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthGuard, deps: [{ token: AuthService }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthGuard, providedIn: 'root' }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthGuard, decorators: [{
            type: Injectable,
            args: [{
                    providedIn: 'root',
                }]
        }], ctorParameters: () => [{ type: AuthService }] });

class AuthModule {
    /**
     * Initialize the authentication module system. Configuration can either be specified here,
     * or by calling AuthClientConfig.set (perhaps from an APP_INITIALIZER factory function).
     *
     * @param config The optional configuration for the SDK.
     */
    static forRoot(config) {
        return {
            ngModule: AuthModule,
            providers: [
                AuthService,
                AuthGuard,
                {
                    provide: AuthConfigService,
                    useValue: config,
                },
                {
                    provide: Auth0ClientService,
                    useFactory: Auth0ClientFactory.createClient,
                    deps: [AuthClientConfig],
                },
            ],
        };
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthModule, deps: [], target: i0.ɵɵFactoryTarget.NgModule }); }
    static { this.ɵmod = i0.ɵɵngDeclareNgModule({ minVersion: "14.0.0", version: "20.3.36", ngImport: i0, type: AuthModule }); }
    static { this.ɵinj = i0.ɵɵngDeclareInjector({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthModule }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthModule, decorators: [{
            type: NgModule
        }] });

const waitUntil = (signal$) => (source$) => source$.pipe(mergeMap((value) => signal$.pipe(first(), mapTo(value))));
class AuthHttpInterceptor {
    constructor(configFactory, auth0Client, authState, authService) {
        this.configFactory = configFactory;
        this.auth0Client = auth0Client;
        this.authState = authState;
        this.authService = authService;
    }
    intercept(req, next) {
        const config = this.configFactory.get();
        if (!config.httpInterceptor?.allowedList) {
            return next.handle(req);
        }
        const isLoaded$ = this.authService.isLoading$.pipe(filter((isLoading) => !isLoading));
        return this.findMatchingRoute(req, config.httpInterceptor).pipe(concatMap((route) => iif(
        // Check if a route was matched
        () => route !== null, 
        // If we have a matching route, call getTokenSilently and attach the token to the
        // outgoing request
        of(route).pipe(waitUntil(isLoaded$), pluck('tokenOptions'), concatMap((options) => this.getAccessTokenSilently(options).pipe(catchError((err) => {
            if (this.allowAnonymous(route, err)) {
                return of('');
            }
            this.authState.setError(err);
            return throwError(err);
        }))), switchMap((token) => {
            // Clone the request and attach the bearer token
            const clone = token
                ? req.clone({
                    headers: req.headers.set('Authorization', `Bearer ${token}`),
                })
                : req;
            return next.handle(clone);
        })), 
        // If the URI being called was not found in our httpInterceptor config, simply
        // pass the request through without attaching a token
        next.handle(req))));
    }
    /**
     * Duplicate of AuthService.getAccessTokenSilently, but with a slightly different error handling.
     * Only used internally in the interceptor.
     *
     * @param options The options for configuring the token fetch.
     */
    getAccessTokenSilently(options) {
        return of(this.auth0Client).pipe(concatMap((client) => client.getTokenSilently(options)), map((tokenOrResponse) => {
            // spa-js returns undefined when cacheMode is 'cache-only' with no
            // cached entry, or when an IPSIE session_expiry ceiling is reached.
            if (!tokenOrResponse) {
                throw { error: 'missing_token' };
            }
            // Extract access_token from detailed response when detailedResponse: true
            if (typeof tokenOrResponse === 'string')
                return tokenOrResponse;
            return tokenOrResponse.access_token;
        }), tap((token) => this.authState.setAccessToken(token)), catchError((error) => {
            this.authState.refresh();
            return throwError(error);
        }));
    }
    /**
     * Strips the query and fragment from the given uri
     *
     * @param uri The uri to remove the query and fragment from
     */
    stripQueryFrom(uri) {
        if (uri.indexOf('?') > -1) {
            uri = uri.substr(0, uri.indexOf('?'));
        }
        if (uri.indexOf('#') > -1) {
            uri = uri.substr(0, uri.indexOf('#'));
        }
        return uri;
    }
    /**
     * Determines whether the specified route can have an access token attached to it, based on matching the HTTP request against
     * the interceptor route configuration.
     *
     * @param route The route to test
     * @param request The HTTP request
     */
    canAttachToken(route, request) {
        const testPrimitive = (value) => {
            if (!value) {
                return false;
            }
            const requestPath = this.stripQueryFrom(request.url);
            if (value === requestPath) {
                return true;
            }
            // If the URL ends with an asterisk, match using startsWith.
            return (value.indexOf('*') === value.length - 1 &&
                request.url.startsWith(value.substr(0, value.length - 1)));
        };
        if (isHttpInterceptorRouteConfig(route)) {
            if (route.httpMethod && route.httpMethod !== request.method) {
                return false;
            }
            /* istanbul ignore if */
            if (!route.uri && !route.uriMatcher) {
                console.warn('Either a uri or uriMatcher is required when configuring the HTTP interceptor.');
            }
            return route.uriMatcher
                ? route.uriMatcher(request.url)
                : testPrimitive(route.uri);
        }
        return testPrimitive(route);
    }
    /**
     * Tries to match a route from the SDK configuration to the HTTP request.
     * If a match is found, the route configuration is returned.
     *
     * @param request The Http request
     * @param config HttpInterceptorConfig
     */
    findMatchingRoute(request, config) {
        return from(config.allowedList).pipe(first((route) => this.canAttachToken(route, request), null));
    }
    allowAnonymous(route, err) {
        return (!!route &&
            isHttpInterceptorRouteConfig(route) &&
            !!route.allowAnonymous &&
            [
                'login_required',
                'consent_required',
                'missing_refresh_token',
                'interaction_required',
                'missing_token',
            ].includes(err.error));
    }
    static { this.ɵfac = i0.ɵɵngDeclareFactory({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthHttpInterceptor, deps: [{ token: AuthClientConfig }, { token: Auth0ClientService }, { token: AuthState }, { token: AuthService }], target: i0.ɵɵFactoryTarget.Injectable }); }
    static { this.ɵprov = i0.ɵɵngDeclareInjectable({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthHttpInterceptor }); }
}
i0.ɵɵngDeclareClassMetadata({ minVersion: "12.0.0", version: "20.3.36", ngImport: i0, type: AuthHttpInterceptor, decorators: [{
            type: Injectable
        }], ctorParameters: () => [{ type: AuthClientConfig }, { type: i4.Auth0Client, decorators: [{
                    type: Inject,
                    args: [Auth0ClientService]
                }] }, { type: AuthState }, { type: AuthService }] });

/**
 * Initialize the authentication system. Configuration can either be specified here,
 * or by calling AuthClientConfig.set (perhaps from an APP_INITIALIZER factory function).
 *
 * Note: Should only be used as of Angular 15. This function returns `EnvironmentProviders`
 * which ensures it can only be used at the application/environment level and cannot be
 * added to a component's providers array (this will result in a compile-time error).
 *
 * @param config The optional configuration for the SDK.
 *
 * @example
 * bootstrapApplication(AppComponent, {
 *   providers: [
 *     provideAuth0(),
 *   ],
 * });
 */
function provideAuth0(config) {
    return makeEnvironmentProviders([
        AuthService,
        AuthHttpInterceptor,
        AuthGuard,
        {
            provide: AuthConfigService,
            useValue: config,
        },
        {
            provide: Auth0ClientService,
            useFactory: Auth0ClientFactory.createClient,
            deps: [AuthClientConfig],
        },
    ]);
}

/**
 * Functional AuthGuard to ensure routes can only be accessed when authenticated.
 *
 * Note: Should only be used as of Angular 15
 *
 * @param route Contains the information about a route associated with a component loaded in an outlet at a particular moment in time.
 * @param state Represents the state of the router at a moment in time.
 * @returns An Observable, indicating if the route can be accessed or not
 */
const authGuardFn = (route, state) => inject(AuthGuard).canActivate(route, state);
/**
 * Functional AuthHttpInterceptor to include the access token in matching requests.
 *
 * Note: Should only be used as of Angular 15
 *
 * @param req An outgoing HTTP request with an optional typed body.
 * @param handle Represents the next interceptor in an interceptor chain, or the real backend if there are no
 * further interceptors.
 * @returns An Observable representing the intercepted HttpRequest
 */
const authHttpInterceptorFn = (req, handle) => inject(AuthHttpInterceptor).intercept(req, { handle });

/*
 * Public API Surface of auth0-angular
 */

/**
 * Generated bundle index. Do not edit.
 */

export { AbstractNavigator, Auth0ClientFactory, Auth0ClientService, AuthClientConfig, AuthConfigService, AuthGuard, AuthHttpInterceptor, AuthModule, AuthService, AuthState, authGuardFn, authHttpInterceptorFn, isHttpInterceptorRouteConfig, provideAuth0 };
//# sourceMappingURL=auth0-auth0-angular.mjs.map
