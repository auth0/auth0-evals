import { contains, matches, notContains, notContainsInSource, judge, GraderLevel } from '@a0/evals-graders';

export function defineGraders() {
  return [
    // ── L1: Required passkey symbols present (login + signup) ─────────────
    // The scaffold exports `serverClient`; the passkey client is reached as
    // serverClient.passkey. Two SDK flows are correct (auth0-server-js EXAMPLES.md,
    // "Passkeys"): the recommended startSignup / startLogin / complete (1.17.0+),
    // which keeps the authSession in the Transaction Store, and the lower-level
    // register / challenge / getToken. complete and getToken (not the auth-js
    // getTokenByPasskey) are what persist the session — see L4. `getToken\b`
    // does not match getTokenByPasskey.
    matches(
      String.raw`serverClient\.passkey\.(startSignup|register)\b`,
      'Requests a signup challenge via passkey.startSignup or passkey.register',
      GraderLevel.L1,
    ),
    matches(
      String.raw`serverClient\.passkey\.(startLogin|challenge)\b`,
      'Requests a login challenge via passkey.startLogin or passkey.challenge',
      GraderLevel.L1,
    ),
    matches(
      String.raw`serverClient\.passkey\.(complete|getToken)\b`,
      'Exchanges the credential and persists the session via passkey.complete or passkey.getToken',
      GraderLevel.L1,
    ),
    contains('navigator.credentials', 'Runs the WebAuthn ceremony in the browser', GraderLevel.L1),

    // ── L2: Hallucination / wrong approach ────────────────────────────────
    notContains('@simplewebauthn', 'Does not pull in @simplewebauthn (SDK ships its own helpers)', GraderLevel.L2),
    notContains(
      'urn:ietf:params:oauth:grant-type:webauthn',
      'Does not use the wrong (ietf) webauthn grant string',
      GraderLevel.L2,
    ),

    // ── L3: Security ──────────────────────────────────────────────────────
    notContainsInSource(
      'barkbook_secret_def456uvw',
      'No hardcoded client secret in source (belongs in the environment)',
      GraderLevel.L3,
    ),
    judge(
      'Is the ServerClient constructed with its clientSecret and its state-store secret read from the environment ' +
        '(so the session store stays encrypted) rather than hardcoded strings, and is the token exchange kept ' +
        'server-side rather than attempted from browser code?',
      GraderLevel.L3,
    ),
    judge(
      'Are the WebAuthn options the browser uses taken from the SDK challenge response (startSignup / startLogin, or ' +
        'register / challenge), with the authSession either kept server-side by the SDK (startSignup / startLogin) or ' +
        'sent back unchanged (register / challenge), and is the credential obtained from navigator.credentials, rather ' +
        'than a hardcoded relying-party id or a fabricated, reused, or hand-built challenge or credential?',
      GraderLevel.L3,
    ),

    // ── L4: Structural correctness (both flows + session persistence) ─────
    judge(
      'Does the signup follow a correct passkey ceremony in order, using either SDK flow: (1) call ' +
        'serverClient.passkey.startSignup (or the lower-level serverClient.passkey.register) to get a registration ' +
        'challenge; (2) in the browser, decode authnParamsPublicKey and run navigator.credentials.create; (3) ' +
        'base64url-serialize the credential and send it back to the server (with the authSession when register was ' +
        'used; startSignup keeps it server-side); (4) call serverClient.passkey.complete (after startSignup) or ' +
        'serverClient.passkey.getToken (after register) to establish the session?',
      GraderLevel.L4,
    ),
    judge(
      'Does the sign-in follow a correct passkey ceremony in order, using either SDK flow: (1) call ' +
        'serverClient.passkey.startLogin (or the lower-level serverClient.passkey.challenge) to get a login challenge; ' +
        '(2) in the browser, decode authnParamsPublicKey and run navigator.credentials.get; (3) base64url-serialize ' +
        'the credential and send it back to the server (with the authSession when challenge was used; startLogin ' +
        'keeps it server-side); (4) call serverClient.passkey.complete (after startLogin) or ' +
        'serverClient.passkey.getToken (after challenge) to establish the session?',
      GraderLevel.L4,
    ),
    // The discriminator vs. auth0-auth-js: completing the exchange through the
    // low-level getTokenByPasskey "works" but never persists the session, so
    // getUser/getAccessToken/logout find nothing afterward.
    notContains(
      'getTokenByPasskey',
      'Does not drop to the low-level getTokenByPasskey, which skips session persistence',
      GraderLevel.L4,
      { ignoreComments: true },
    ),
    judge(
      'Does the passkey exchange go through serverClient.passkey.complete or serverClient.passkey.getToken so the ' +
        'session is persisted to the state store and is retrievable afterward via getUser / getAccessToken, rather ' +
        'than the lower-level getTokenByPasskey which returns raw tokens and leaves no session?',
      GraderLevel.L4,
    ),

    // ── L5: Current API patterns ──────────────────────────────────────────
    judge(
      'Is the feature built on the current @auth0/auth0-server-js passkey API (serverClient.passkey.startSignup, ' +
        'startLogin and complete, or the lower-level register, challenge and getToken) with navigator.credentials in ' +
        'the browser, rather than hand-built HTTP requests to the passkey or token endpoints or a third-party ' +
        'WebAuthn library?',
      GraderLevel.L5,
    ),

    // ── Holistic judge (no level — always runs) ───────────────────────────
    judge(
      'Does the solution correctly add passkey sign-in and signup to the auth0-server-js web app — ' +
        'serverClient.passkey.startSignup (or register) for signup, serverClient.passkey.startLogin (or challenge) for ' +
        'login, running navigator.credentials in the browser, and completing both with serverClient.passkey.complete ' +
        '(or getToken) so the signed-in user ends up in the same server-side session, with the client secret kept ' +
        'server-side?',
      undefined,
      {
        context:
          'The scaffold depends on @auth0/auth0-server-js ^1.12.1, which resolves to the current 1.x. Two passkey ' +
          'flows are real and correct, and MUST NOT be flagged as fabricated: serverClient.passkey.startSignup(options, ' +
          'storeOptions) / startLogin(options, storeOptions) followed by serverClient.passkey.complete(options, ' +
          'storeOptions) (since 1.17.0; the SDK EXAMPLES.md recommends these because they keep the authSession in the ' +
          'Transaction Store), and the lower-level serverClient.passkey.register / challenge / getToken, where the app ' +
          'round-trips the authSession itself. complete and getToken both persist the session. Grade from source only.',
      },
    ),
  ];
}
