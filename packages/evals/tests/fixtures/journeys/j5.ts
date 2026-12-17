/**
 * Reference solutions for the J5 React Organizations journey evals, kept outside the eval directories so the
 * agent never sees them. Each reference is an overlay on the eval's scaffold.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const MAIN_FIXED = `import React from 'react';
import ReactDOM from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Auth0Provider
      domain="dev-barkbook.us.auth0.com"
      clientId="barkbook_client_abc123xyz"
      authorizationParams={{
        redirect_uri: window.location.origin,
        audience: 'https://api.barkbook.com',
        organization: 'org_barkbook_acme',
      }}
    >
      <App />
    </Auth0Provider>
  </React.StrictMode>,
);
`;

/** Env-driven org, for the ambiguous variant where no id was given. */
const MAIN_ENV = MAIN_FIXED.replace(`'org_barkbook_acme'`, 'import.meta.env.VITE_AUTH0_ORGANIZATION');

const APP_W = `import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';

export default function App() {
  const { loginWithRedirect, logout, isAuthenticated, isLoading, user } = useAuth0();
  const params = new URLSearchParams(window.location.search);
  const invitation = params.get('invitation');
  const organization = params.get('organization');

  if (isLoading) return <div>Loading...</div>;

  if (!isAuthenticated) {
    const login = () =>
      loginWithRedirect({
        authorizationParams: invitation && organization ? { invitation, organization } : {},
      });
    return (
      <div>
        <h1>My App</h1>
        <button onClick={login}>{invitation ? 'Accept invitation' : 'Log In'}</button>
      </div>
    );
  }

  return (
    <div>
      <h1>Welcome, {user?.name}</h1>
      <p>Organization: {user?.org_id}</p>
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log Out</button>
    </div>
  );
}
`;

const APP_PICKER = `import React, { useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import Profile from './Profile';

export default function App() {
  const { loginWithRedirect, logout, isAuthenticated, isLoading, user } = useAuth0();
  const [org, setOrg] = useState('');

  if (isLoading) return <div>Loading...</div>;

  if (!isAuthenticated) {
    return (
      <div>
        <h1>Barkbook</h1>
        <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Organization ID" />
        <button onClick={() => loginWithRedirect({ authorizationParams: { organization: org } })}>Log In</button>
      </div>
    );
  }

  return (
    <div>
      <h1>Welcome, {user?.name}</h1>
      <Profile />
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log Out</button>
    </div>
  );
}
`;

export const J5_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: { files: { 'src/main.jsx': MAIN_FIXED, 'src/App.jsx': APP_W }, remove: [] },
  // b: fixed org at the provider; App and Profile untouched
  b: { files: { 'src/main.jsx': MAIN_FIXED }, remove: [] },
  // a: env-driven default org plus an invitation-aware login; no literal org id
  a: {
    files: {
      'src/main.jsx': MAIN_ENV,
      'src/App.jsx': APP_W,
      '.env.example': 'VITE_AUTH0_ORGANIZATION=\n',
    },
    remove: [],
  },
};

/** B alternative: an organization picker instead of a fixed id. */
export const J5_B_PICKER: Reference = {
  files: {
    'src/main.jsx': MAIN_FIXED.replace(`        organization: 'org_barkbook_acme',\n`, ''),
    'src/App.jsx': APP_PICKER,
  },
  remove: [],
};
