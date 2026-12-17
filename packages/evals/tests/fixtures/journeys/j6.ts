/**
 * Reference solutions for the J6 React MFA step-up journey evals, kept outside the eval directories so the
 * agent never sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and
 * `remove` paths are deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const MFA_ACR = 'http://schemas.openid.net/pape/policies/2007/06/multi-factor';

export const TRANSFER = `import React, { useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';

const MFA_ACR = '${MFA_ACR}';

export default function Transfer() {
  const { loginWithPopup, getIdTokenClaims } = useAuth0();
  const [message, setMessage] = useState('');

  const transfer = async () => {
    try {
      await loginWithPopup({ authorizationParams: { acr_values: MFA_ACR, max_age: 0 } });
      const claims = await getIdTokenClaims();
      if (!claims?.amr?.includes('mfa')) {
        setMessage('MFA is required before a transfer');
        return;
      }
      setMessage('Transfer sent');
    } catch {
      setMessage('MFA was not completed');
    }
  };

  return (
    <div>
      <button onClick={transfer}>Transfer Funds</button>
      <p>{message}</p>
    </div>
  );
}
`;

const APP = `import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import Transfer from './Transfer';

export default function App() {
  const { loginWithRedirect, logout, isAuthenticated, isLoading, user } = useAuth0();
  if (isLoading) return <div>Loading...</div>;
  if (!isAuthenticated) return <button onClick={() => loginWithRedirect()}>Log In</button>;
  return (
    <div>
      <h1>Welcome, {user?.name}</h1>
      <Transfer />
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log Out</button>
    </div>
  );
}
`;

export const J6_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: { files: { 'src/Transfer.jsx': TRANSFER, 'src/App.jsx': APP }, remove: [] },
  b: { files: { 'src/Transfer.jsx': TRANSFER }, remove: [] },
  a: { files: { 'src/Transfer.jsx': TRANSFER, 'src/App.jsx': APP }, remove: [] },
};

/** A valid alternative: interactive mfa_required handling in the provider, other component names. */
export const J6_ALTERNATIVE: Reference = {
  files: {
    'src/main.jsx': `import React from 'react';
import ReactDOM from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')).render(
  <Auth0Provider
    domain={import.meta.env.VITE_AUTH0_DOMAIN}
    clientId={import.meta.env.VITE_AUTH0_CLIENT_ID}
    interactiveErrorHandler="popup"
    authorizationParams={{ redirect_uri: window.location.origin, audience: 'https://api.barkbook.com' }}
  >
    <App />
  </Auth0Provider>,
);
`,
    'src/Payments.jsx': `import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';

export default function Payments() {
  const { getAccessTokenSilently, getIdTokenClaims } = useAuth0();
  const send = async () => {
    await getAccessTokenSilently({ authorizationParams: { scope: 'transfer:funds' }, cacheMode: 'off' });
    const claims = await getIdTokenClaims();
    if (!claims?.amr?.includes('mfa') && !claims?.acr) throw new Error('no MFA');
  };
  return <button onClick={send}>Transfer Funds</button>;
}
`,
    'src/App.jsx': `import React from 'react';
import Payments from './Payments';
export default function App() { return <Payments />; }
`,
  },
  remove: [],
};
