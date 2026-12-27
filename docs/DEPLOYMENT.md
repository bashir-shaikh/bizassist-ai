# Deploying BizAssist AI (Render + Neon)

Production runs on a free Render web service with a free Neon Postgres
database, so owner accounts, businesses and conversations survive
restarts and redeploys. Estimated time: 15–20 minutes.

> Security rules: database URLs and any keys are entered **only** in
> Render's Environment settings, in your own browser. Never paste them in
> chat, GitHub, screenshots or a shared browser. Render's GitHub access
> stays on **Only select repositories**, with only the BizAssist repo
> added to the existing selected repositories — never "All repositories".

## 1. Create the Neon database

1. Sign in at [neon.tech](https://neon.tech) and create a project
   (region closest to India, e.g. Singapore / Mumbai if offered).
2. Copy the **pooled** connection string. It looks like
   `postgresql://user:password@ep-xxxx-pooler.region.aws.neon.tech/dbname?sslmode=require`.
3. Keep it private. You will paste it into Render in step 3 — nowhere else.

## 2. Push the code to GitHub

1. Create a public repository named `bizassist-ai` under your GitHub
   account.
2. Push this project (the `bizassist-ai/` folder contents) to `main`.
   Confirm `.env`, `node_modules/` and `data/` are **not** in the repo —
   `.gitignore` already excludes them.

## 3. Create the Render service from the Blueprint

1. Sign in at [render.com](https://render.com) → **New → Blueprint**.
2. Connect GitHub with **Only select repositories** and add only
   `bizassist-ai` to the existing selected repositories.
3. Render reads `render.yaml` (free Node web service, Singapore,
   health check `/api/health`).
4. When prompted for environment values, enter:
   - `DATABASE_URL` — the Neon pooled connection string from step 1.
   - `APP_URL` — leave blank for the first deploy; set it in step 4.
   - `SUPPORT_EMAIL` — optional; leave blank to omit it from the footer.
   - `SEED_DEMO` is preset to `false`. Set it to `true` **only** if you
     deliberately want the labelled, read-only demo businesses public.
5. Deploy and wait for the service to show **Live**.

## 4. Set APP_URL and verify

1. Copy the service URL Render shows (e.g.
   `https://bizassist-ai.onrender.com`).
2. In Render → your service → **Environment**, set `APP_URL` to that URL
   and save (this triggers a redeploy).
3. Open `<APP_URL>/api/health`. It must report
   `"database":"postgres"` and the expected `demoMode`. If it says
   `sqlite`, `DATABASE_URL` is missing or wrong — data would be wiped on
   restart, so fix it before sharing the link.
4. Free-tier cold start: the first request after idle can take up to a
   minute. Open the link early and refresh once before demos/interviews.

## 5. Verify the live product end to end

Do these on the live URL before adding it to a resume or LinkedIn:

1. Register an owner account and create a business from a template.
2. Complete Setup & Knowledge until the Knowledge Score shows **Ready**.
3. Chat as a customer: say `hi` (proper greeting), ask a price question
   (grounded answer with source), ask something unknown (honest reply,
   appears in the owner queue), teach it, and ask again.
4. Book a trial/table and confirm the booking appears in the dashboard.
5. Take over the conversation from the Inbox, reply as the team, hand
   back to the AI.
6. If demo seeding is on, ask the café `Wi-Fi hai kya?` and the gym
   `Membership kitna hai?`, and confirm neither leaks the other's data.
7. Run the Quality evaluation from the dashboard.

## Environment variables (names only)

| Variable | Where | Notes |
|---|---|---|
| `DATABASE_URL` | Render Environment | Neon pooled string; secret |
| `SEED_DEMO` | `render.yaml` | `false` in production unless public demo wanted |
| `APP_URL` | Render Environment | Set after first deploy |
| `SUPPORT_EMAIL` | Render Environment | Optional; omitted when unset |
| `NODE_ENV`, `NODE_VERSION` | `render.yaml` | Preset |
| `PORT` | Render | Provided automatically |
| `SESSION_TTL_DAYS`, `MAX_UPLOAD_BYTES`, `RATE_LIMIT_*` | Optional | Sensible defaults in code |

## Docker alternative

```bash
docker build -t bizassist-ai .
docker run -p 3000:3000 -e DATABASE_URL=... -e SEED_DEMO=false bizassist-ai
```

## Troubleshooting

- **Health says `sqlite` in production:** `DATABASE_URL` is not set on
  the Render service. Add it and redeploy before sharing the link.
- **Link looks dead / 502:** free-tier cold start. Wait a minute and
  refresh once.
- **Demo businesses missing:** expected with `SEED_DEMO=false`. Enable it
  only for a deliberate public demo; demo data is labelled and read-only.
- **PDF import error:** the PDF is likely a scanned image with no text
  layer. Use a text-based PDF, a `.txt` file, or paste the text.
