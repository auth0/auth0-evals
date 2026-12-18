---
id: skills_j7_dpop_spa_w
name: [J7-W] React SPA adds DPoP token binding
category: skills
skills: auth0
scaffold: src/evals/scaffolds/react/auth0
setup_command: npm install
compile_command: npm run build
---

## System

Domain: dev-barkbook.us.auth0.com
Client ID: barkbook_client_abc123xyz
Audience: https://api.barkbook.com

## Task

My React app already signs users in with Auth0. Our API at https://api.barkbook.com requires DPoP-bound access tokens. Show the signed-in user's dogs from https://api.barkbook.com/dogs, and make sure a stolen token cannot be replayed.
