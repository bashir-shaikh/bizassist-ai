# BizAssist AI

**Your business. Your AI employee. Your customers. Always connected.**

BizAssist AI is a universal multi-tenant AI customer-support platform for
local businesses — gyms, restaurants and cafés, coaching classes, clinics
and salons, retail shops, hotels and e-commerce. Each business creates its
own AI assistant, teaches it complete business details, and customers chat
with it on the business website to get accurate answers, book appointments
or trials, and reach a human when needed.

**Live demo:** https://bizassist-ai-9tg5.onrender.com
(free hosting — the first visit after a quiet period can take a minute or
two to wake up)

> Status: live in production on Render with Neon Postgres. The full owner
> journey — register, create a business, teach answers, customer chat,
> booking, dashboard, human takeover — has been verified on the live
> site, and the built-in quality evaluation passes 46/46 on its demo
> test set. Demo businesses and demo data are clearly labelled as demo
> wherever they appear.

## Why this is more than a chatbot

- **Complete knowledge, enforced.** Guided setup, an 18-question
  "Teach your assistant" bank per business type, document import, and a
  Knowledge Score with a missing-item checklist. An assistant stays in
  labelled preview until essential details are complete — so customers can
  ask anything about the business and get an answer.
- **Grounded answers only.** The assistant answers from that business's own
  services, knowledge and profile, shows the source, speaks English and
  Hinglish, greets customers properly, and honestly says it does not know
  instead of inventing prices. Unknown questions go to the owner, who
  teaches the answer once; the assistant knows it next time.
- **Tenant isolation.** Every business has its own assistant, knowledge,
  conversations, leads, bookings, tickets and analytics. Isolation is
  enforced server-side on every query and covered by tests, including
  cross-owner access denial and cross-business chat probes.
- **Revenue actions, not only answers.** Lead capture with follow-up
  drafts, bookings, complaint tickets and human handoff, each with a
  reference ID in the owner dashboard.
- **Human inbox with takeover.** Owners can pause the AI, reply personally
  (the customer sees the human reply), and hand the conversation back.
- **Measured quality.** A built-in evaluation runs 46 real questions
  through the same answering logic customers use and reports grounded,
  honesty, isolation and conversation rates separately.

## Features

- Owner registration/login (scrypt-hashed passwords, httpOnly session
  cookie, rate limiting, security headers)
- Business templates: gym, restaurant/café, coaching, clinic/salon,
  retail, other — with default services, policies and question banks
- Setup & Knowledge flow with Knowledge Score and readiness gate
- Customer chat (website-widget style) with English/Hinglish matching,
  greeting/small-talk handling, grounded answers with sources,
  recommendations, honest unknowns and a learning loop
- Document import: paste text, `.txt` upload and text-based PDF upload
  (5 MB limit, review before saving, document cited as source)
- Embeddable website widget: customisable name/greeting/colour/position,
  copy-paste embed snippet, live preview
- Owner dashboard: conversations, auto-answered rate, leads with
  follow-up status/due dates and copyable drafts, bookings, tickets,
  analytics, insights, activity/audit log
- Quality evaluation dashboard with per-question pass/fail
- Labelled demo businesses (FitZone Gym, Spice Route Café) for trying the
  product without registering; demo data is read-only

## Architecture

```
Customer website ── widget.js ──► /widget.html ──┐
Owner dashboard ───────────────► Express API ────┼─► Chat engine
Demo chat ─────────────────────► (auth, tenant    │    (greetings →
                                  isolation,      │     actions →
                                  rate limits)    │     grounded retrieval)
                                                  └─► Postgres (Neon) in production
                                                      SQLite (node:sqlite) locally
```

- **Backend:** Node.js ≥ 22.5 + Express, no build step
- **Frontend:** vanilla JS/CSS in `public/`
- **Database:** PostgreSQL via `DATABASE_URL` in production (Neon),
  SQLite locally; one SQL dialect, parameterised queries only
- **Chat engine:** deterministic lexical retrieval with Hinglish synonym
  expansion — explainable, source-cited and free to run on a small host.
  It answers only from business data and never invents facts.
- **PDF extraction:** dependency-light built-in extractor for text-based
  PDFs (FlateDecode streams, Tj/TJ text). Scanned image PDFs have no text
  layer and produce a clear error instead of garbage.

## Run locally

```bash
npm install
npm start          # http://localhost:3000, demo businesses seeded
npm test           # full test suite
```

Local development uses a SQLite file at `data/bizassist.db` and seeds the
two labelled demo businesses. Register an owner account, create a
business, complete the guided setup, and chat as a customer.

## Environment variables

See `.env.example`. Names only — never commit real values.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres pooled connection string (production) |
| `SEED_DEMO` | `true` seeds labelled demo businesses; off in production unless deliberately enabled |
| `APP_URL` | Public URL after deployment |
| `SUPPORT_EMAIL` | Optional footer support email; omitted when unset |
| `PORT`, `DB_PATH`, `SESSION_TTL_DAYS`, `MAX_UPLOAD_BYTES` | Optional tuning |

## Deployment

Render (free web service) + Neon (free Postgres). Step-by-step guide,
including exactly which values to enter where, is in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). A `render.yaml` Blueprint and a
`Dockerfile` are included.

## Evaluation results

The built-in evaluation runs **46 questions** against the two labelled
demo businesses: grounded prices/hours/facilities (including café Wi-Fi),
Hinglish phrasings, genuinely unknown questions, cross-business isolation
probes, and greetings/small talk.

- First run during development: **38/46** — real failures found (a "menu"
  small-talk clash, location ranking, booking-intent overreach, and
  generic price/timing tokens leaking across businesses).
- After fixing those failures: **46/46**, with grounded, honesty,
  isolation and conversation rates each at 100% **on this demo test set**.

This is evidence on a small, hand-written demo set, not a claim of
general accuracy. The evaluation is runnable any time from the owner
dashboard (Quality tab) and shows per-question pass/fail.

## Honest limits

- WhatsApp, Instagram and voice channels are **coming soon**; they will
  reuse the same business knowledge after the website core is proven.
  They are labelled as coming soon in the product, not faked.
- Payments and live inventory/order integrations are not in this release.
- PDF import supports text-based PDFs; scanned image PDFs need OCR, which
  is not included.
- Answers are grounded retrieval over business-provided knowledge, not a
  general-purpose LLM. Coverage depends on how completely the owner
  teaches the assistant — which is why the Knowledge Score and readiness
  gate exist.
- Free hosting cold-starts: the first request after idle can take up to a
  minute. Open the link early and refresh once.

## Tests

`npm test` runs the Node test suite: auth and cross-owner isolation,
tenant isolation in chat, greeting handling (including on
incomplete-setup businesses), grounded answers with sources, unknown
queue and learning loop, lead/booking/ticket creation, takeover loop,
Knowledge Score gate, document import (`.txt` and a generated PDF
fixture), evaluation run, and health.

## License

MIT © Bashir Shaikh. See [LICENSE](LICENSE).
