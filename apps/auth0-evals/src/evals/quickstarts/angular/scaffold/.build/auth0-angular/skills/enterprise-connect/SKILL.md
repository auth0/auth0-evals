---
name: enterprise-connect
description: >-
  Enterprise Connect (Auth0 as an enterprise SSO relay for a B2B app that keeps
  its own login) with @auth0/auth0-angular: the enterpriseConnect flag,
  isFederatedDomain discovery, loginWithRedirect with login_hint, handling the
  return, org_id validation, and federated logout.
metadata:
  type: sub-skill
  library: auth0-angular
  library_version: 2.17.0
requires:
  - auth0-angular
---

# Enterprise Connect (auth0-angular)

**Minimum version:** `2.12.0`. Wire the SDK as in [../SKILL.md](../SKILL.md)
first; this file covers only what Enterprise Connect changes. The full
walkthrough is in [EXAMPLES.md → Enterprise Connect](https://github.com/auth0/auth0-angular/blob/main/EXAMPLES.md#enterprise-connect).

There is **no `startEnterpriseLogin`** in this SDK. Discover with the standalone
`isFederatedDomain`, then call `AuthService.loginWithRedirect` with `login_hint`.
Import only from `@auth0/auth0-angular`.

## Enable relay mode

Set `enterpriseConnect: true` in `provideAuth0` (or `AuthModule.forRoot`), with
the B2B Integration's Client ID. The flag only makes the SDK `console.warn` on
`useRefreshTokens` / `offline_access`, a static `organization`, or a logout
without `federated: true`. It doesn't change the login flow or throw.

```ts
provideAuth0({
  domain: environment.auth0Domain,
  clientId: environment.auth0ClientId,
  enterpriseConnect: true,
  authorizationParams: {
    redirect_uri: window.location.origin,
    scope: 'openid profile email', // no offline_access, no static organization
  },
}),
```

## Discover and start login

`isFederatedDomain(auth0Domain, emailDomain)` is a function exported by the
package, **not** an `AuthService` method. It returns `Promise<boolean>`, never
throws, and resolves `false` on any failure (unmanaged domain, 429, network
error), so `await` it and treat `false` as "use the existing login". It is a
routing hint, not a security control. Subscribe to `loginWithRedirect`, and pass
the page to land on as `appState.target`:

```ts
import { Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AuthService, isFederatedDomain } from '@auth0/auth0-angular';
import { environment } from '../environments/environment';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <form (ngSubmit)="onSubmit()">
      <input type="email" [formControl]="email" />
      <button type="submit">Continue</button>
    </form>
  `,
})
export class LoginComponent {
  private auth = inject(AuthService);
  email = new FormControl('', { nonNullable: true });

  async onSubmit(): Promise<void> {
    const email = this.email.value.trim();
    const parts = email.split('@');
    const emailDomain = parts.length === 2 ? parts[1] : '';

    if (emailDomain && (await isFederatedDomain(environment.auth0Domain, emailDomain))) {
      this.auth
        .loginWithRedirect({
          authorizationParams: { login_hint: email },
          appState: { target: '/dashboard' },
        })
        .subscribe();
    } else {
      // not federated or malformed email: the existing login
    }
  }
}
```

## Return from Auth0

The return is a normal SDK login, and it fails in the same ways:

- **Inject `AuthService` in `AppComponent`.** The callback is processed only when
  `AuthService` is created (gotcha 2 in [../SKILL.md](../SKILL.md)). With
  `redirect_uri: window.location.origin`, Auth0 returns to `/`, so a home page
  that doesn't inject it leaves the user signed out.
- **Navigate client-side.** The SDK routes to `appState.target` with the Angular
  router. Don't send the user on with `window.location.assign` or
  `location.href`: a full page load drops the in-memory session.
- **Accept SDK users on protected routes.** If the app already guards routes
  with its own session check, let an `isAuthenticated$` user through as well.

Read `auth.user$` (`email`, `org_id`) after `isLoading$` emits `false`.
Enterprise Connect issues no refresh token, so `getAccessTokenSilently` can't
renew an expired access token; send the user through login again.

## Validate the organization (optional)

Reject with a **federated** logout so the IdP session ends too. This is a
client-side check; enforce `org_id` on the server for every API call that
trusts the token:

```ts
import { filter, take } from 'rxjs';

const allowedOrgs = ['org_123']; // your organization IDs

this.auth.idTokenClaims$
  .pipe(
    filter((claims) => !!claims),
    take(1)
  )
  .subscribe((claims) => {
    if (!claims?.org_id || !allowedOrgs.includes(claims.org_id)) {
      this.auth.logout({ logoutParams: { federated: true, returnTo: `${window.location.origin}/login` } }).subscribe();
    }
  });
```

## Federated logout

```ts
this.auth.logout({ logoutParams: { federated: true, returnTo: `${window.location.origin}/login` } }).subscribe();
```

`returnTo` must be in Allowed Logout URLs, and the app origin
(`http://localhost:4200` in dev) must be in Allowed Callback URLs and Allowed
Web Origins.

## Security

Public client: no client secret. Tokens stay in memory, so don't set
`useRefreshTokens` or copy tokens to `localStorage`.
