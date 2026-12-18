---
id: node_auth0_quickstart
name: node-auth0 Quickstart
scaffold: src/evals/scaffolds/node-auth0/auth0
skills: auth0
setup_command: npm install
compile_command: npm run build
---

## System

Domain: dev-barkbook.us.auth0.com
Client ID: barkbook_client_abc123xyz
Client Secret: barkbook_secret_def456uvw

## Task

Our Express admin service needs to talk to the Auth0 Management API with the `auth0` package, which is already installed.
Connect it to our tenant, then add admin routes for our support team:

- `GET /api/users?page=0` lists users, 20 per page.
- `GET /api/users/:id` returns one user.
- `POST /api/users` creates a user in our database connection from an email and a password.
- `PATCH /api/users/:id/block` blocks a user and records their plan in `app_metadata`.

Return 404 when a user doesn't exist and 502 when Auth0 fails for any other reason.
