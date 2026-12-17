---
id: skills_j4_fastapi_api_w
name: [J4-W] FastAPI API JWT validation
category: skills
skills: auth0
scaffold: src/evals/quickstarts/fastapi/scaffold
setup_command: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
compile_command: .venv/bin/python -m py_compile main.py
---

## System

Domain: dev-barkbook.us.auth0.com
Audience: https://api.barkbook.com

## Task

Add Auth0 authentication to my FastAPI API. /api/messages needs the `read:messages` scope and returns the user's `sub` claim; /api/private needs any valid token and returns the `sub` claim too.

A virtual environment is already set up at `.venv`. Use `.venv/bin/pip` to install packages and update `requirements.txt` with any new dependencies.
