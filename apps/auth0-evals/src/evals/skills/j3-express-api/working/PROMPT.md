---
id: skills_j3_express_api_w
name: [J3-W] Express API JWT validation with read and write scopes
category: skills
skills: auth0
scaffold: src/evals/quickstarts/express-api/scaffold
setup_command: npm install
compile_command: node --check server.js
---

## System

Domain: dev-barkbook.us.auth0.com
Audience: https://api.barkbook.com

## Task

Protect my Express API with Auth0. GET /api/messages needs read:messages, POST /api/messages needs write:messages. No token should get a 401.
