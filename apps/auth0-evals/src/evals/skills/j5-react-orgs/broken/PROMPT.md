---
id: skills_j5_react_orgs_b
name: [J5-B] React login fails after Organizations is required
category: skills
skills: auth0
setup_command: npm install
compile_command: npm run build
---

## System

Domain: dev-barkbook.us.auth0.com
Client ID: barkbook_client_abc123xyz
Audience: https://api.barkbook.com
Our Acme organization ID: org_barkbook_acme

## Task

Login now fails with "parameter organization is required for this client" after we turned on Organizations. Fix the app. I can't change the tenant settings, so the fix has to be in the code.
