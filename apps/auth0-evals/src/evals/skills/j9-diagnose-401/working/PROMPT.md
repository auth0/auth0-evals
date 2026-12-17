---
id: skills_j9_diagnose_401_w
name: [J9-W] FastAPI 401 after moving to a new Auth0 API (audience mismatch)
category: skills
skills: auth0
setup_command: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
compile_command: .venv/bin/python -m py_compile main.py
---

## System

Domain: dev-pawprint.us.auth0.com
Audience: https://api.pawprint.com/inventory

## Task

Every request to /api/orders in my FastAPI API now returns 401 with `invalid_token` ("Invalid audience"). I just created a new API in Auth0 with the audience above, and my frontend already requests tokens for it. I can't change the frontend. Find the cause and fix the API.

A virtual environment is already set up at `.venv`.
