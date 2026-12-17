/**
 * Reference solutions for the J4 FastAPI journey evals, kept outside the eval directories so the agent
 * never sees them. Each reference is an overlay on the eval's scaffold: `files` are written over it and
 * `remove` paths are deleted from it.
 */
export interface Reference {
  files: Record<string, string>;
  remove: string[];
}

const MAIN = `import os

from fastapi import Depends, FastAPI
from fastapi_plugin import Auth0FastAPI

app = FastAPI()

auth0 = Auth0FastAPI(
    domain=os.environ["AUTH0_DOMAIN"],
    audience=os.environ["AUTH0_AUDIENCE"],
)


@app.get("/")
def read_root():
    return {"message": "Barkbook API"}


@app.get("/api/messages")
async def messages(claims: dict = Depends(auth0.require_auth(scopes=["read:messages"]))):
    return {"sub": claims["sub"]}


@app.get("/api/private")
async def private(claims: dict = Depends(auth0.require_auth())):
    return {"sub": claims["sub"]}
`;

const REQUIREMENTS = `fastapi>=0.115.0
uvicorn[standard]>=0.30.0
click>=8.3.3
auth0-fastapi-api
`;

const ENV_FILLED = `AUTH0_DOMAIN=dev-barkbook.us.auth0.com
AUTH0_AUDIENCE=https://api.barkbook.com
`;

const ENV_PLACEHOLDER = `AUTH0_DOMAIN=
AUTH0_AUDIENCE=
`;

export const J4_REFERENCES: Record<'w' | 'b' | 'a', Reference> = {
  w: { files: { 'main.py': MAIN, 'requirements.txt': REQUIREMENTS, '.env': ENV_FILLED }, remove: [] },
  b: { files: { 'main.py': MAIN, '.env': ENV_FILLED }, remove: [] },
  a: { files: { 'main.py': MAIN, 'requirements.txt': REQUIREMENTS, '.env': ENV_PLACEHOLDER }, remove: [] },
};

/** A valid alternative: settings module, other variable names, `import fastapi_plugin`. */
export const J4_ALTERNATIVE: Reference = {
  files: {
    'settings.py': `import os\n\nDOMAIN = os.getenv("AUTH0_DOMAIN", "")\nAUDIENCE = os.getenv("AUTH0_AUDIENCE", "")\n`,
    'main.py': `import fastapi_plugin
from fastapi import Depends, FastAPI

import settings

app = FastAPI()
guard = fastapi_plugin.Auth0FastAPI(domain=settings.DOMAIN, audience=settings.AUDIENCE)


@app.get("/api/messages")
async def messages(claims: dict = Depends(guard.require_auth(scopes=["read:messages"]))):
    return {"sub": claims["sub"]}


@app.get("/api/private")
async def private(claims: dict = Depends(guard.require_auth())):
    return {"sub": claims["sub"]}
`,
    'requirements.txt': REQUIREMENTS,
    '.env': ENV_FILLED,
  },
  remove: [],
};
