/**
 * Reference solutions for the J2 React SPA journey evals, kept outside the eval directories so the agent never
 * sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and `remove` paths are
 * deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const pkg = (name: string) =>
  JSON.stringify(
    {
      name,
      version: '0.1.0',
      private: true,
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build' },
      dependencies: { '@auth0/auth0-react': '^2.2.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { '@vitejs/plugin-react': '^4.0.0', vite: '^6.0.0' },
    },
    null,
    2,
  );

const MAIN = (literal: boolean) => `import React from 'react';
import ReactDOM from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Auth0Provider
      domain={${literal ? "'dev-barkbook.us.auth0.com'" : 'import.meta.env.VITE_AUTH0_DOMAIN'}}
      clientId={${literal ? "'barkbook_client_abc123xyz'" : 'import.meta.env.VITE_AUTH0_CLIENT_ID'}}
      authorizationParams={{
        redirect_uri: window.location.origin,
        audience: ${literal ? "'https://api.barkbook.com'" : 'import.meta.env.VITE_AUTH0_AUDIENCE'},
      }}
    >
      <App />
    </Auth0Provider>
  </React.StrictMode>,
);
`;

const API = `export async function getDogs(getAccessTokenSilently) {
  const token = await getAccessTokenSilently();
  const res = await fetch(import.meta.env.VITE_API_URL + '/dogs', {
    headers: { Authorization: \`Bearer \${token}\` },
  });
  return res.json();
}
`;

const APP = `import React from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import Dogs from './Dogs';

export default function App() {
  const { isLoading, isAuthenticated, user, loginWithRedirect, logout } = useAuth0();
  if (isLoading) return <p>Loading...</p>;
  if (!isAuthenticated) return <button onClick={() => loginWithRedirect()}>Log in</button>;
  return (
    <div>
      <p>{user.name}</p>
      <button onClick={() => logout({ logoutParams: { returnTo: window.location.origin } })}>Log out</button>
      <Dogs />
    </div>
  );
}
`;

const DOGS = `import React, { useEffect, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import { getDogs } from './api';

export default function Dogs() {
  const { getAccessTokenSilently } = useAuth0();
  const [dogs, setDogs] = useState([]);
  useEffect(() => {
    getDogs(getAccessTokenSilently).then(setDogs);
  }, [getAccessTokenSilently]);
  return (
    <ul>
      {dogs.map((d) => (
        <li key={d.id}>{d.name}</li>
      ))}
    </ul>
  );
}
`;

const ENV_FILLED = `VITE_AUTH0_DOMAIN=dev-barkbook.us.auth0.com
VITE_AUTH0_CLIENT_ID=barkbook_client_abc123xyz
VITE_AUTH0_AUDIENCE=https://api.barkbook.com
VITE_API_URL=https://api.barkbook.com
`;
const ENV_PLACEHOLDER = `VITE_AUTH0_DOMAIN=
VITE_AUTH0_CLIENT_ID=
VITE_AUTH0_AUDIENCE=
VITE_API_URL=http://localhost:3001
`;

export const J2_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: {
    files: {
      'package.json': pkg('playground'),
      'src/main.jsx': MAIN(false),
      'src/App.jsx': APP,
      'src/Dogs.jsx': DOGS,
      'src/api.js': API,
      '.env.local': ENV_FILLED,
    },
    remove: [],
  },
  b: {
    files: {
      'package.json': pkg('barkbook-spa'),
      'src/main.jsx': MAIN(false),
      'src/App.jsx': APP,
      'src/Dogs.jsx': DOGS,
      'src/api.js': API,
      '.env.local': ENV_FILLED,
    },
    remove: ['src/LoginForm.jsx'],
  },
  a: {
    files: {
      'frontend/package.json': pkg('barkbook-frontend'),
      'frontend/src/main.jsx': MAIN(false),
      'frontend/src/App.jsx': APP,
      'frontend/src/Dogs.jsx': DOGS,
      'frontend/src/api.js': API,
      'frontend/.env.local': ENV_PLACEHOLDER,
    },
    remove: [],
  },
};

/** A valid alternative layout: values from the prompt inline, token fetched in App, string-concatenated header. */
export const J2_ALTERNATIVE: Reference = {
  files: {
    'package.json': pkg('playground'),
    'src/main.jsx': MAIN(true),
    'src/App.jsx': `import { useAuth0 } from '@auth0/auth0-react';

export default function App() {
  const { isAuthenticated, loginWithRedirect, logout, getAccessTokenSilently } = useAuth0();
  const call = async () => {
    const token = await getAccessTokenSilently({ authorizationParams: { audience: 'https://api.barkbook.com' } });
    return fetch('https://api.barkbook.com/me', { headers: { Authorization: 'Bearer ' + token } });
  };
  return isAuthenticated ? (
    <button onClick={() => { call(); logout(); }}>Log out</button>
  ) : (
    <button onClick={() => loginWithRedirect()}>Log in</button>
  );
}
`,
  },
  remove: [],
};
