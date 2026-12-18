---
id: skills_j7_dpop_spa_b
name: [J7-B] React SPA calls an API that now rejects its old tokens
category: skills
skills: auth0
setup_command: npm install
compile_command: npm run build
---

## System

Domain: dev-barkbook.us.auth0.com
Client ID: barkbook_client_abc123xyz
Audience: https://api.barkbook.com

## Task

Our API at https://api.barkbook.com moved to DPoP-bound access tokens and now answers 401 to the dog list our React app loads. Get the dog list working again without breaking login.
