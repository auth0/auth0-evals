/**
 * Reference solutions for the J7 DPoP SPA journey evals, kept outside the eval directories so the agent never
 * sees them. Each reference is an overlay on the eval's scaffold (`files` written over it, `remove` deleted).
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const MAIN = `import React from 'react';
import ReactDOM from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Auth0Provider
      domain="dev-barkbook.us.auth0.com"
      clientId="barkbook_client_abc123xyz"
      useDpop={true}
      authorizationParams={{
        redirect_uri: window.location.origin,
        audience: 'https://api.barkbook.com',
      }}
    >
      <App />
    </Auth0Provider>
  </React.StrictMode>,
);
`;

const DOGS = `import React, { useEffect, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';

export default function Dogs() {
  const { createFetcher } = useAuth0();
  const [dogs, setDogs] = useState([]);

  useEffect(() => {
    const fetcher = createFetcher({ dpopNonceId: 'barkbook' });
    fetcher.fetchWithAuth('https://api.barkbook.com/dogs').then((r) => r.json()).then(setDogs);
  }, [createFetcher]);

  return (
    <ul>
      {dogs.map((d) => (
        <li key={d.id}>{d.name}</li>
      ))}
    </ul>
  );
}
`;

const APP = `import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import Dogs from './Dogs';

export default function App() {
  const { loginWithRedirect, logout, isAuthenticated, isLoading, user } = useAuth0();
  if (isLoading) return <div>Loading...</div>;
  if (!isAuthenticated) return <button onClick={() => loginWithRedirect()}>Log In</button>;
  return (
    <div>
      <h1>Welcome, {user?.name}</h1>
      <Dogs />
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log Out</button>
    </div>
  );
}
`;

export const J7_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: { files: { 'src/main.jsx': MAIN, 'src/Dogs.jsx': DOGS, 'src/App.jsx': APP }, remove: [] },
  b: { files: { 'src/main.jsx': MAIN, 'src/Dogs.jsx': DOGS }, remove: [] },
  a: { files: { 'src/main.jsx': MAIN, 'src/Dogs.jsx': DOGS, 'src/App.jsx': APP }, remove: [] },
};

/** Valid alternative: TypeScript-style naming, a differently named component, bare `useDpop` attribute, own hook. */
export const J7_ALTERNATIVE: Reference = {
  files: {
    'src/main.jsx': MAIN.replace('useDpop={true}', 'useDpop'),
    'src/DogList.jsx': DOGS.replace('Dogs()', 'DogList()').replace(
      "createFetcher({ dpopNonceId: 'barkbook' })",
      'createFetcher()',
    ),
    'src/App.jsx': APP.replace("import Dogs from './Dogs'", "import Dogs from './DogList'"),
  },
  remove: [],
};
