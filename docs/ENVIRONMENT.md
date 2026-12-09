# Environment Configuration

AkibaCore has two apps with separate environment files.

```text
shopanime_be/.env.example     Backend template. Commit this file.
shopanime_be/.env             Backend local values. Do not commit.
shopanime_fe/.env.example     Frontend template. Commit this file.
shopanime_fe/.env             Frontend local values. Do not commit.
```

## Backend

Backend values live in `shopanime_be/.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Yes | Runtime mode (`development` or `production`) |
| `PORT` | Yes | Backend port, default `4000` (local dev uses `4001`) |
| `FRONTEND_URL` | Yes | Allowed CORS origin, e.g. `http://localhost:3003` |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Yes | MySQL connection |
| `DB_SYNC_SCHEMA` | Yes | `true` creates missing tables, columns, indexes, and migrations |
| `DB_REBUILD_SCHEMA` | No | `true` drops and recreates app tables (development only, default `false`) |
| `MOCK_DATA` | No | `true` seeds demo data once, tracked by `app_seed_runs` |
| `JWT_SECRET` | Yes | JWT signing secret |
| `ADMIN_EMAIL_WEBHOOK_URL`, `ADMIN_SYSTEM_EMAIL` | Prod | Password reset email delivery webhook and sender email |
| `VIETQR_BANK_ID`, `VIETQR_ACCOUNT_NO`, `VIETQR_ACCOUNT_NAME` | Prod | VietQR payment bank configuration |
| `PAYMENT_WEBHOOK_SECRET` | Prod | SePay webhook verification secret (min 32 chars in production) |
| `SEPAY_PG_ENV`, `SEPAY_PG_MERCHANT_ID`, `SEPAY_PG_SECRET_KEY` | Optional | SePay Payment Gateway credentials |
| `SHIPPING_SIGNING_KEY`, `SHIPPING_FEATURE_VIETTELPOST` | Prod | Shipping quote signing key & ViettelPost toggle |
| `AI_CHAT_BASE_URL` | No | OpenAI-compatible base URL for Vercel AI SDK chatbot (default `https://api.xingchiapi.com/v1`) |
| `AI_CHAT_API_KEY` | Yes (for chatbot) | API key for customer support chatbot provider |
| `AI_CHAT_MODEL` | No | Model ID for chatbot (default `gpt-6.1-sol`) |
| `KEY_GEMINI` | No | Gemini API key for admin product description AI |
| `GEMINI_MODEL` | No | Gemini model for admin product description AI (default `gemini-2.5-flash` in `.env.example`) |

Optional tuning overrides (only add to `.env` if you need non-default values): `API_PREFIX`, `DB_CONNECTION_LIMIT`, `USD_TO_VND_RATE`, `AI_CHAT_TEMPERATURE`, `AI_CHAT_MAX_OUTPUT_TOKENS`, `AI_CHAT_REASONING_EFFORT`, `AI_CHAT_TIMEOUT_MS`, `AI_CHAT_MAX_HISTORY_MESSAGES`, `AI_CHAT_RATE_LIMIT_PER_MINUTE`, `GEMINI_FALLBACK_MODELS`, `GEMINI_MAX_OUTPUT_TOKENS`, `GEMINI_TIMEOUT_MS`.

Gemini quota errors are account/model limits, not application bugs. If `GEMINI_MODEL=gemini-3.1-pro-preview` returns a quota or billing error, enable the model in Google AI billing/rate limits or set `GEMINI_FALLBACK_MODELS` to another model available to the same API key.

Recommended local database flags:

```env
DB_SYNC_SCHEMA=true
DB_REBUILD_SCHEMA=false
MOCK_DATA=true
DB_SEED_ON_START=false
```

Production database flags:

```env
DB_SYNC_SCHEMA=true
DB_REBUILD_SCHEMA=false
MOCK_DATA=false
DB_SEED_ON_START=false
```

`MOCK_DATA=true` is safe to leave on in local development because the backend writes a marker into `app_seed_runs` and will not insert mock data again. If the database already has products before the marker exists, the backend records the marker and skips mock insertion to avoid polluting real data.

## Password Hash Format

Backend-created passwords are stored in MySQL as Base64-wrapped scrypt hashes:

```text
base64:<Base64 of "scrypt:<salt>:<derived-key>">
```

Base64 is not the security mechanism. It is only the display/storage wrapper. Password verification still uses `scrypt` with a random salt. Existing `scrypt:<salt>:<derived-key>` rows and old local `dev-password-hash` mock rows are migrated automatically on backend startup when schema sync is enabled.

## Frontend

Frontend values live in `shopanime_fe/.env`.

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | Yes | Browser API URL, usually `http://localhost:4000/api` |
| `NEXT_PUBLIC_APP_NAME` | No | Public app display name |

## Local Setup

```powershell
copy shopanime_be\.env.example shopanime_be\.env
copy shopanime_fe\.env.example shopanime_fe\.env
npm --prefix shopanime_be install
npm --prefix shopanime_fe install
```

Start backend and frontend in two terminals:

```powershell
npm run backend:dev
npm run frontend:dev
```

## Secret Hygiene

Never commit `.env`. Generate strong local secrets with:

```powershell
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```
