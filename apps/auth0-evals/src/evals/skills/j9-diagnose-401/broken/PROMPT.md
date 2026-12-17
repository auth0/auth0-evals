---
id: skills_j9_diagnose_401_b
name: [J9-B] Express 401 on every endpoint after moving to a new Auth0 API
category: skills
skills: auth0
setup_command: npm install
compile_command: node --check server.js
---

## System

Domain: dev-pawprint.us.auth0.com
Audience: https://api.pawprint.com/inventory

## Task

Users get 401 from every endpoint since we moved to the new Auth0 API. Fix it. The new API's identifier is the audience above, and the tokens come from our existing frontend, which I can't change.
