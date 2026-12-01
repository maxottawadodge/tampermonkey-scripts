# maxim-app

Cloudflare Worker + D1 app for `app.maximauto.ca`. Currently: email/password accounts (no email confirmation, no 2FA).

- `src/index.js` – Worker: `/api/signup`, `/api/login`, `/api/logout`, `/api/me`
- `public/` – static front end (login / sign-up form)
- `migrations/` – D1 schema (`users`, `sessions`, `login_attempts`)

Passwords use PBKDF2-SHA256 with a per-user salt. Sessions are random tokens stored hashed in D1 and sent as an HttpOnly, SameSite=Lax cookie (30 days). Logins are limited to 10 failures per email per 15 minutes.

## One-time setup

```sh
cd maxim-app
npm install
npx wrangler login
npx wrangler d1 create maxim-app        # copy the database_id into wrangler.jsonc
npm run db:migrate:remote
```

The `maximauto.ca` zone must be on your Cloudflare account; `npm run deploy` then creates the `app.maximauto.ca` custom domain automatically.

## Develop

```sh
npm run db:migrate:local
npm run dev        # http://localhost:8787
npm test
```

## Deploy

```sh
npm run deploy
```
