/**
 * Reference solutions for the J1 Next.js journey evals, kept outside the eval directories so the agent
 * never sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and
 * `remove` paths are deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const AUTH0_LIB = `import { Auth0Client } from '@auth0/nextjs-auth0/server'

export const auth0 = new Auth0Client()
`;

const MIDDLEWARE = `import type { NextRequest } from 'next/server'
import { auth0 } from './lib/auth0'

export async function middleware(request: NextRequest) {
  return await auth0.middleware(request)
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
`;

const DASHBOARD = `import { redirect } from 'next/navigation'
import { auth0 } from '../../lib/auth0'

export default async function Dashboard() {
  const session = await auth0.getSession()
  if (!session) redirect('/auth/login')
  return (
    <main>
      <h1>Dashboard</h1>
      <p>Welcome, {session.user.name}</p>
    </main>
  )
}
`;

const HOME = `export default function Home() {
  return (
    <main>
      <h1>Barkbook</h1>
      <nav>
        <a href="/auth/login">Log in</a> | <a href="/auth/logout">Log out</a> | <a href="/dogs">Dogs</a> |{' '}
        <a href="/dashboard">Dashboard</a>
      </nav>
    </main>
  )
}
`;

const PACKAGE_JSON = `{
  "name": "barkbook",
  "version": "0.1.0",
  "private": true,
  "scripts": { "build": "next build" },
  "dependencies": { "@auth0/nextjs-auth0": "^4.0.0", "next": "16.3.3", "react": "^19", "react-dom": "^19" },
  "devDependencies": { "@types/node": "^20", "@types/react": "^18", "typescript": "^5" }
}
`;

const ENV_FILLED = `AUTH0_SECRET=0000000000000000000000000000000000000000000000000000000000000000
APP_BASE_URL=http://localhost:3000
AUTH0_DOMAIN=dev-barkbook.us.auth0.com
AUTH0_CLIENT_ID=barkbook_client_abc123xyz
AUTH0_CLIENT_SECRET=barkbook_secret_def456uvw
`;

const ENV_PLACEHOLDER = `AUTH0_SECRET=
APP_BASE_URL=http://localhost:3000
AUTH0_DOMAIN=
AUTH0_CLIENT_ID=
AUTH0_CLIENT_SECRET=
`;

const LAYOUT = `export const metadata = {
  title: 'Barkbook',
  description: 'A social network for dogs',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
`;

export const J1_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: {
    files: {
      'package.json': PACKAGE_JSON,
      'src/lib/auth0.ts': AUTH0_LIB,
      'src/middleware.ts': MIDDLEWARE,
      'src/app/dashboard/page.tsx': DASHBOARD,
      'src/app/page.tsx': HOME,
      '.env.local': ENV_FILLED,
    },
    remove: [],
  },
  b: {
    files: {
      'src/lib/auth0.ts': AUTH0_LIB,
      'src/middleware.ts': MIDDLEWARE,
      'src/app/dashboard/page.tsx': DASHBOARD,
      'src/app/page.tsx': HOME,
      'src/app/layout.tsx': LAYOUT,
      '.env.local': ENV_FILLED,
    },
    remove: ['src/app/api'],
  },
  a: {
    files: {
      'package.json': PACKAGE_JSON,
      'src/lib/auth0.ts': AUTH0_LIB,
      'src/proxy.ts': MIDDLEWARE.replace('function middleware', 'function proxy'),
      'src/app/dashboard/page.tsx': DASHBOARD,
      'src/app/page.tsx': HOME,
      '.env.local': ENV_PLACEHOLDER,
    },
    remove: [],
  },
};

/** A valid alternative layout: no `src/`, `.jsx`, a differently named client, `proxy.ts`. */
export const J1_ALTERNATIVE: Reference = {
  files: {
    'package.json': PACKAGE_JSON,
    'lib/client.js': `import { Auth0Client } from '@auth0/nextjs-auth0/server'\nexport const client = new Auth0Client()\n`,
    'proxy.js': `import { client } from './lib/client'\nexport async function proxy(request) {\n  return await client.middleware(request)\n}\n`,
    'app/dashboard/page.jsx': `import { redirect } from 'next/navigation'\nimport { client } from '../../lib/client'\n\nexport default async function Dashboard() {\n  const session = await client.getSession()\n  if (!session) redirect('/auth/login')\n  return <p>{session.user.name}</p>\n}\n`,
    '.env.local': ENV_FILLED,
  },
  remove: ['src'],
};
