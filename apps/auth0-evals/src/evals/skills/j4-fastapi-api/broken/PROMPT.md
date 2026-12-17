---
id: skills_j4_fastapi_api_b
name: [J4-B] FastAPI API returns 401 after moving to the new Auth0 API
category: skills
skills: auth0
setup_command: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
compile_command: .venv/bin/python -m py_compile main.py
---

## System

Domain: dev-barkbook.us.auth0.com
Audience: https://api.barkbook.com

## Task

Users get 401 from every endpoint since we moved to the new Auth0 API. Fix it.

A virtual environment is already set up at `.venv`. Use `.venv/bin/pip` to install packages and update `requirements.txt` with any new dependencies.
