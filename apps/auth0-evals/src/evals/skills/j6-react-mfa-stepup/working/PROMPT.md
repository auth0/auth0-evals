---
id: skills_j6_react_mfa_stepup_w
name: [J6-W] React MFA step-up for a sensitive action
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

My React app already has Auth0 login. Add a Transfer Funds button. Before a transfer runs the user must have just completed multi-factor authentication, even if they signed in earlier without it. Show an error if they have not.
