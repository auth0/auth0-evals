from fastapi import Depends, FastAPI
from fastapi_plugin import Auth0FastAPI

app = FastAPI()

# Configured for the old API; the tenant now issues tokens for a new API identifier.
auth0 = Auth0FastAPI(
    domain="dev-barkbook.us.auth0.com",
    audience="https://legacy.barkbook.dev/api",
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
