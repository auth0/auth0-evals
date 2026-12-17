import os

from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi_plugin import Auth0FastAPI

load_dotenv()

app = FastAPI()

auth0 = Auth0FastAPI(
    domain=os.getenv("AUTH0_DOMAIN"),
    audience=os.getenv("AUTH0_AUDIENCE"),
)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.get("/api/orders")
async def orders(claims: dict = Depends(auth0.require_auth())):
    return {"orders": [], "sub": claims["sub"]}
