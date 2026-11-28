# PTSPL PWD Accessibility ERP

Engineer Android app + Admin web control panel + API for the Equitas PWD accessibility project.
One branch master, one GPS camera, one measurement engine — data entered once flows into report, dashboard and billing.

```
backend/   Node + Express + PostgreSQL (knex)   → Railway service "api"
web/       Next.js admin control panel          → Railway service "web"
mobile/    React Native (Expo SDK 58) Android   → APK via EAS
scripts/   sync-engine.js — copies the measurement engine into web + mobile
```

## Workflow implemented
Engineer GPS check-in → 18 activity modules (applicability, measurements, auto formulas, compliance flags, PRE/WIP/POST GPS photos) →
Material Utilisation sheet (auto) → BM digital sign + signed sheet upload → Final validation (names the exact activity) → Submit →
Supervisor approve / return / exceptions (auto follow-up visit) → Central Team verify signed scan vs system → **LOCK** →
Finance billing (verified qty × PO rate, unique source key, revisions bill only the delta) → PDF / PPT / Excel.

## Measurement engine
`backend/src/engine/` — safe formula evaluator (no `eval`) + activity engine. The Activity & Formula Master
(web → Masters) edits fields, units, formulas, limits, photos and reasons; every save is a new version and
reports keep the version they were filled with. After changing engine code run `node scripts/sync-engine.js`.

## Run locally
```bash
cd backend && cp .env.example .env   # set DATABASE_URL
npm install && SEED_DEMO=true npm start         # migrations + activity master + admin + demo data
API=http://localhost:4000/api node test/e2e.js  # full workflow test (needs demo data)

cd web && npm install && NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev

cd mobile && npm install && npx expo start      # needs a development build (native modules)
```

## Android APK
```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile preview   # gives an installable .apk link
```
The API URL is in `mobile/app.json → expo.extra.apiUrl` (also editable on the login screen → Server settings).

## Railway
Project `ptspl-pwd`: services `Postgres`, `api` (root `/backend`, Dockerfile, volume `/data` for photos), `web` (root `/web`).
Env (api): `DATABASE_URL`, `JWT_SECRET`, `UPLOAD_DIR=/data/uploads`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `SEED_DEMO`.
Env (web): `NEXT_PUBLIC_API_URL` (build time).

## Roles (enforced on the server)
Admin · Supervisor (own state) · Central Team · Finance · Engineer (assigned branches only).
