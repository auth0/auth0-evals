---
name: auth0-angular
description: >-
  Use when adding Auth0 login, logout, user profile, route protection, or
  authenticated API calls to an Angular app with @auth0/auth0-angular —
  provideAuth0 / AuthModule setup, authGuardFn, the built-in HTTP interceptor,
  access tokens, and error handling. Use even if the user only says "add auth to
  my Angular app".
metadata:
  type: core
  library: auth0-angular
  library_version: 2.17.0
---

# auth0-angular

`@auth0/auth0-angular` wraps `@auth0/auth0-spa-js` in an RxJS `AuthService`, a
route guard, and an HTTP interceptor. This file covers what an agent needs to get
right; setup basics are in [README.md](../README.md), longer samples are in
[EXAMPLES.md](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md), and
troubleshooting is in [FAQ.md](https://github.com/auth0/auth0-angular/blob/main/FAQ.md).

## Setup

- **Tenant:** a **Single Page Application** whose Allowed Callback URLs, Allowed
  Logout URLs, and Allowed Web Origins include the app origin
  (`http://localhost:4200` for `ng serve`). See README → _Configure Auth0_.
- **Config values:** `domain` and `clientId` are public. Put them in
  `src/environments/environment.ts` — Angular has no runtime `.env` support. A
  SPA never has a client secret.
- **NgModule apps:** use `AuthModule.forRoot`, the class `AuthGuard`, and
  `{ provide: HTTP_INTERCEPTORS, useClass: AuthHttpInterceptor, multi: true }`
  (README → _Configure the SDK_). Everything below applies unchanged.

## Standalone wiring

Lines marked `API` are only needed when the app calls a protected API.

```ts
// src/app/app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { authHttpInterceptorFn, provideAuth0 } from '@auth0/auth0-angular';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideAuth0({
      domain: environment.auth0.domain,
      clientId: environment.auth0.clientId,
      authorizationParams: {
        redirect_uri: window.location.origin,
        audience: environment.auth0.audience, // API
      },
      httpInterceptor: {
        allowedList: [`${environment.apiUrl}/*`], // API
      },
    }),
    provideHttpClient(withInterceptors([authHttpInterceptorFn])), // API
  ],
};

// src/app/app.routes.ts
import { Routes } from '@angular/router';
import { authGuardFn } from '@auth0/auth0-angular';

export const routes: Routes = [
  { path: '', component: HomeComponent },
  { path: 'profile', component: ProfileComponent, canActivate: [authGuardFn] },
];
```

```html
<!-- src/app/app.component.html — AppComponent injects AuthService (gotcha 2),
     imports AsyncPipe, and sets origin = window.location.origin. Branch on isLoading$ first. -->
@if (auth.isLoading$ | async) {
<p>Loading…</p>
} @else if (auth.isAuthenticated$ | async) {
<button (click)="auth.logout({ logoutParams: { returnTo: origin } }).subscribe()">Log out</button>
} @else {
<button (click)="auth.loginWithRedirect().subscribe()">Log in</button>
}
```

## Gotchas

1. **Don't write your own route guard.** Use `authGuardFn` (or the class
   `AuthGuard`). It calls `loginWithRedirect({ appState: { target: state.url } })`,
   so the user lands back on the page they asked for. A hand-written guard that
   calls `loginWithRedirect()` sends them to `/` instead.
2. **Inject `AuthService` in the root component.** The SDK handles the `code`
   and `state` parameters when `AuthService` is first created, then navigates to
   `appState.target` (or `/`). `provideAuth0` doesn't create it eagerly, so if
   nothing rendered on the `redirect_uri` route injects `AuthService` (with
   `redirect_uri: window.location.origin`, that is the component on `/`), the
   callback is never processed and the user stays signed out. Inject it in
   `AppComponent`. Don't build a callback route, don't call
   `handleRedirectCallback` yourself, and never put a guard on the
   `redirect_uri` route — that loops between the app and Auth0 (FAQ #4). If
   another OAuth provider also redirects to the app, set `skipRedirectCallback`
   for its path (FAQ #6).
3. **The interceptor needs both halves.** `httpInterceptor.allowedList` in the SDK
   config _and_ `provideHttpClient(withInterceptors([authHttpInterceptorFn]))`.
   With either missing, requests go out with no `Authorization` header and no
   error.
4. **`allowedList` strings match exactly or by trailing `*` prefix only.** The
   string is compared with the URL exactly as passed to `HttpClient`:
   `'/api/*'` does not match `http.get('https://host/api/x')`, and
   `'https://host/api'` does not match `https://host/api/x`. There are no globs
   or mid-string wildcards — use an object with `uriMatcher` for anything else.
5. **A matched request without a session fails instead of going out
   anonymously.** The error is emitted on `error$` and the request is not sent.
   For endpoints that serve both signed-in and anonymous users, use the object
   form `{ uri: '/api/products/*', allowAnonymous: true }`.
6. **Set the audience for API calls.** Without
   `authorizationParams.audience` (in `provideAuth0`, or per route in
   `tokenOptions.authorizationParams`), Auth0 issues a token your API can't
   validate and calls fail with 401.
7. **Branch on `isLoading$` before `isAuthenticated$`.** `isAuthenticated$` emits
   only after loading finishes, so a template without a loading branch flashes
   the logged-out UI on every page load.
8. **Subscribe to every `AuthService` call.** `getAccessTokenSilently()` is lazy:
   nothing happens until it is subscribed (`subscribe`, `async` pipe, or
   `firstValueFrom`). `loginWithRedirect()` and `logout()` start as soon as they
   are called, but subscribe to them too — otherwise a failure becomes an
   unhandled promise rejection.
9. **Use v2 option shapes.** `authorizationParams.{redirect_uri, audience, scope}`
   (not top-level `redirectUri` / `audience`), `logout({ logoutParams: { returnTo } })`
   (not `logout({ returnTo })`), and `cacheMode: 'off'` (not `ignoreCache`). See
   [MIGRATION_GUIDE.md](https://github.com/auth0/auth0-angular/blob/main/MIGRATION_GUIDE.md).
10. **Keep the default in-memory token cache.** Use `cacheLocation: 'localstorage'`
    only when the user asks for it — it exposes tokens to XSS. For sessions lost
    on refresh in Safari or Brave, prefer `useRefreshTokens: true` (FAQ #1).
11. **Handle token errors by type.** On `error$`, a `login_required` error means
    call `loginWithRedirect`; `NetworkError` and `TimeoutError` are not a lost
    session, so show an offline message instead (EXAMPLES → _Handling errors_).
    Call `loginWithPopup` / `getAccessTokenWithPopup` only from a click handler —
    browsers block popups that aren't opened by a user gesture.
12. **The SDK is browser-only.** It reads `window` and `sessionStorage` during
    initialisation. In an SSR app (`@angular/ssr`, `app.config.server.ts`), the
    shared `app.config.ts` also runs on the server, where `window` is undefined
    (FAQ #7).
13. **`connectAccountWithRedirect` is Token Vault Connected Accounts, not account
    linking.** Its options are `connection`, `scopes`, and snake_case
    `authorization_params` (EXAMPLES → _Connect Accounts for using Token Vault_).

## Features

Enterprise Connect has its own guide, shipped with the package. The other links
go to the matching EXAMPLES.md section.

| Feature                         | Guide                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Organizations and invitations   | [Organizations](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#organizations)                                                   |
| MFA (enroll, challenge, verify) | [Multi-Factor Authentication (MFA)](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#multi-factor-authentication-mfa)             |
| Step-up authentication          | [Step-Up Authentication](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#step-up-authentication)                                 |
| Passkeys                        | [Passkeys](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#passkeys)                                                             |
| My Account API                  | [MyAccount API](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#myaccount-api)                                                   |
| Token Vault connected accounts  | [Connect Accounts for using Token Vault](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#connect-accounts-for-using-token-vault) |
| Enterprise Connect              | [enterprise-connect/SKILL.md](./enterprise-connect/SKILL.md)                                                                                  |
| DPoP                            | [Device-bound tokens with DPoP](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#device-bound-tokens-with-dpop)                   |
| Custom token exchange           | [Custom token exchange](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#custom-token-exchange)                                   |
| Native to Web SSO               | [Native to Web SSO](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#native-to-web-sso)                                           |
