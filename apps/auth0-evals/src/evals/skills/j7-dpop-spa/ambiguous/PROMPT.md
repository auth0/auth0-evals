---
id: skills_j7_dpop_spa_a
name: [J7-A] React SPA make API tokens replay-proof, no mechanism named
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

Our security team says access tokens copied out of the browser can be replayed against https://api.barkbook.com. Make my React app's calls to that API resistant to this, and load the signed-in user's dogs from https://api.barkbook.com/dogs.
