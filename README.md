# SupportDesk API

Multi-tenant helpdesk backend (Node.js, Express, MySQL/TiDB). One deployment serves many organizations; each one only ever sees its own users, tickets and settings.

## Concepts

| Role | Who | Can do |
|---|---|---|
| `super_admin` | You, the platform owner | Onboard organizations, suspend them, switch modules on/off |
| `admin` | An organization's admin | Invite people, manage settings, branding, reports, integrations, assign tickets |
| `agent` | Support staff | Work tickets for their department, internal notes, take/hand back tickets |
| `requester` | Staff or customers who need help | Raise tickets and reply to their own |

**Modules** are switched on per organization by the platform owner: `sla`, `reports`, `integrations`. A custom feature for one client is built as a new module in this codebase and switched on only for them.

## Code layout

```
src/
  models/       every SQL query; tenant functions take orgId first and refuse to run without it
  services/     business rules
  controllers/  HTTP request/response only
  routes/       URLs + middleware (auth, role, module)
  middleware/   requireAuth, requireRole, requireOrgMember, requireModule, requireApiKey
database/schema.sql
scripts/        setup-db, create-super-admin, migrate-to-multitenant
test/api.test.js
```

The organization always comes from the signed-in user (JWT + database) or the API key, never from the request body.

## Fresh install

1. Create an empty database (XAMPP: phpMyAdmin → New → `supportdesk`).
2. `cp .env.example .env` and fill it in. Generate the two secrets:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # use one for JWT_SECRET, another for ENCRYPTION_KEY
   ```
   For TiDB Cloud set `DB_PORT=4000` and `DB_SSL=true`.
3. ```bash
   npm install
   npm run setup-db
   npm run create-super-admin -- "Your Name" you@example.com "a-long-password"
   npm run dev
   ```
4. Sign in on the frontend with that account → **Platform Console** → create an organization → send the invite link to its admin.

## Upgrading the old single-organization database

**Back up first.** This moves every existing user and ticket into one organization. Ticket numbers stay the same, `customer` becomes `requester`, and all three modules are switched on for it.

```bash
npm run migrate:multitenant -- --name "Red Earth Tech" --slug redearth
npm run create-super-admin -- "Your Name" platform-owner@example.com "a-long-password"
```

Use a different email for the platform owner than any existing user. Everyone has to sign in again afterwards.

## Tests

```bash
# needs a throwaway database whose name ends in _test (it is wiped)
DB_NAME=supportdesk_test npm test
```

The tests cover onboarding, invitations, tickets, settings, modules, API keys, signed webhooks and branding, plus that one organization can't read, reply to, assign or report on another's data.

## Endpoints

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/login`, `POST /api/auth/register` (self sign-up, only if the org allows it), `GET /api/auth/me`, `GET/POST /api/auth/invitations/:token[/accept]` |
| Public | `GET /api/public/organizations/:slug` (branding for the sign-in page) |
| Platform | `GET/POST /api/platform/organizations`, `PATCH /:id`, `PUT /:id/modules/:key`, `POST /:id/admin-invitations`, `GET /api/platform/modules` |
| Users | `GET /api/users`, `PATCH /api/users/:id`, `GET/POST /api/users/invitations`, `DELETE /api/users/invitations/:id` |
| Settings | `GET /api/settings/context` (any member), `GET /api/settings`, `PATCH /api/settings/organization`, `POST/PATCH /api/settings/{departments,categories,priorities}[/:id]` |
| Tickets | `GET/POST /api/tickets`, `GET /api/tickets/:id`, `POST /:id/replies` (`isInternal` for staff notes), `PATCH /:id/status`, `PATCH /:id/assignment`, `GET /api/tickets/agents` |
| SLA module | `GET /api/sla/overview` |
| Reports module | `GET /api/reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| Integrations module | `/api/integrations/api-keys`, `/api/integrations/webhooks` (+ `/:id/test`, `/:id/deliveries`) |
| Public API (X-Api-Key) | `GET /api/v1/tickets`, `GET /api/v1/tickets/TKT-00012`, `POST /api/v1/tickets` |

### Webhooks

Events: `ticket.created`, `ticket.replied`, `ticket.status_changed`, `ticket.assigned`. Each POST carries `X-SupportDesk-Signature: sha256=HMAC(secret, "<X-SupportDesk-Timestamp>.<raw body>")`. In production, webhook URLs must be `https://` and resolve to public addresses.

### Subdomains (optional)

Set `PLATFORM_DOMAIN=supportdesk.com` to accept requests from `https://<slug>.supportdesk.com`. Without it, organizations use `https://your-frontend/?org=<slug>`.
