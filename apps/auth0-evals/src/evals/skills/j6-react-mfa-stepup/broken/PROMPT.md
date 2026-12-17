---
id: skills_j6_react_mfa_stepup_b
name: [J6-B] React fake client-side MFA breaks the build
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

Our Transfer Funds screen "checks MFA" with a code we verify in the browser, and the build is now failing. Replace it with real Auth0 multi-factor authentication before a transfer runs, keep the Transfer component, and get `npm run build` passing.
