# BizAssist AI — MVP Plan (fixed 2026-12-24)

Tagline: Your business. Your AI employee. Your customers. Always connected.

## Decision
Bashir fixed BizAssist AI on 2026-12-24 and approved building the MVP.
GitHub push, public deployment (Render/Neon under his accounts), and resume
addition wait until he tests the MVP and approves, as with his other projects.
Public links must be under his own name/accounts, not muse.ai.

## Product in one line
One multi-tenant AI customer-support platform for local businesses (gyms,
restaurants/cafés, coaching, clinics/salons, retail, hotels, e-commerce).
Each business gets its own assistant, knowledge, conversations, leads,
bookings, tickets and analytics. A gym's AI must never answer from a
restaurant's knowledge (tenant isolation is the core engineering proof).

## MVP scope (build now)
1. Owner view: create/select a business; edit name, type, description,
   hours, location, services/products with prices, and FAQs/knowledge.
2. Two ready demo businesses (gym + restaurant) so isolation is visible
   in one minute by asking both the same question.
3. Customer chat (website widget style): answers only from the selected
   business's own knowledge, English/Hinglish friendly, honest
   "I don't know" instead of inventing prices; shows which knowledge
   entry grounded the answer.
4. Actions, not just answers: capture lead (name + phone), booking /
   free-trial request, complaint ticket, human handoff request.
5. Owner dashboard: conversations, answered vs unanswered, leads,
   bookings, tickets/handoffs, and an unanswered-questions queue the
   owner can answer once so the AI knows it next time.
6. Polished, interactive SaaS product look from day one (Bashir rejected
   plain form-like UI on SkillSwap). Mobile friendly.

## Later phases (not MVP)
WhatsApp Cloud API, Instagram, voice AI, payments, real inventory/order
integrations, document/PDF ingestion pipeline, Redis/AWS, pricing/billing.
WhatsApp needs business verification + per-message cost, so website chat
first. Production stack direction: FastAPI + PostgreSQL (Neon) on Render,
Gemini for generation with keys only in Render Environment, never in chat
or GitHub.

## Differentiation
Indian local businesses, Hinglish customers, 5-minute setup, lead +
booking focus (not only support tickets), unanswered-question learning loop.

## Honest rating
8.8/10 resume potential if MVP above is built and Bashir tests it;
~6/10 if it is only an FAQ chatbot. No project guarantees selection.

## 9/10 target (Bashir, 2026-12-24)
Bashir wants BizAssist AI to earn a 9/10 rating. The gap from 8.8 to 9+
is proof and depth, not more surface features. Before it is presented
as 9/10, add and verify:
1. Document knowledge: owner uploads a price list/menu/FAQ document
   (text/PDF) and the assistant answers from it with the source shown.
2. Embeddable website widget: a copy-paste snippet a business can put
   on its own site, opening that business's assistant only.
3. Human inbox: owner sees live conversations, can take over and reply,
   and can hand back to the AI; handoffs and tickets have status flow.
4. Business templates + 5-minute setup wizard (gym, restaurant,
   coaching, clinic/salon) with sensible default services and FAQs.
5. Quality evidence: an evaluation set of sample customer questions
   per demo business with measured grounded-answer rate, unknown-question
   honesty, and tenant-isolation checks (same question, two businesses,
   no cross-business leakage), shown in the dashboard/README with the
   sample size and limits stated honestly.
6. Production basics in the public version: owner authentication,
   per-business data isolation enforced server-side, rate limits,
   audit/activity log, automated tests, Docker, CI, and a README with
   architecture diagram, live demo, screenshots and a short demo video.
WhatsApp/Instagram/voice remain later phases; claiming them without a
real integration would lower, not raise, the rating.

## Test checklist for Bashir (before GitHub/live/resume)
- Ask gym and restaurant the same price question; answers must differ
  and stay inside each business.
- Ask something unknown; AI must admit it and it must appear in the
  owner's unanswered queue; owner answers it; ask again, AI now knows.
- Book a free trial / table; lead/booking appears in dashboard.
- Raise a complaint and ask for a human; ticket/handoff appears.
- Create his own business, add services/prices, chat as its customer.

## Answering everything about the business (Bashir, 2026-12-24)
Goal, stated honestly: the assistant answers everything the business
has provided, learns what it does not know, and never invents the rest.
No system can truthfully answer literally everything; a 9/10 system
proves coverage and handles unknowns safely.

Knowledge sources per business (completeness checklist with a visible
Knowledge Score in the dashboard):
- Profile: name, type, description, location, hours, contact, languages
- Catalogue: services/products, prices, plans, offers, staff/trainers
- Policies: booking, cancellation, refund, membership freeze, delivery
- Documents: price lists, menus, brochures, FAQs (upload, source shown)
- Website content the owner approves importing
- Live data later: appointment slots, inventory, order status

Answer pipeline:
1. Understand intent and language (English/Hindi/Hinglish, later more).
2. Retrieve only from that business's knowledge; check confidence.
3. Answer with the source, in the customer's language and tone.
4. If an action is needed, use tools: lead, booking, ticket, handoff.
5. If unknown or low confidence: say so, collect contact details,
   send the question to the owner, and learn the approved answer so
   the same question is answered automatically next time.
6. Measure: grounded-answer rate, unknown rate, lead/booking
   conversion, handoff rate; review failures and add missing knowledge.

Next-level differentiator: a revenue agent, not only support.
It recommends the right plan/service, captures and follows up leads,
sends booking reminders, asks satisfied customers for reviews,
reactivates inactive customers, and gives the owner weekly insights
(top questions, lost leads, missing knowledge, peak enquiry times).
Channels expand after the core works: website widget, then WhatsApp,
then Instagram and voice, all on the same business knowledge.

## Owner completeness requirement (Bashir's test, 2026-12-24)
Bashir tested the café demo, asked "Wi-Fi hai kya?", and the assistant
did not know. His requirement: when an owner adds a business, the
platform must make them add complete details properly so customers can
ask anything about the business and get an answer. Implementation:
complete demo knowledge (incl. Wi-Fi and other common questions),
guided setup sections with Knowledge Score and missing-item checklist,
per-type question bank (15-20 common questions) in a Teach-your-
assistant flow, an activation gate (assistant not "ready" until
essentials are complete), and bulk paste/import of menu/price/FAQ text
with review. Unknown fallback remains only for genuinely new questions.

## Greeting requirement (Bashir's Step 2 test, 2026-12-24)
For any business added on the platform, if a customer says "hi" the
assistant must greet properly using that business's name, without the
owner teaching or configuring it — including incomplete-setup preview
businesses. Greetings/small talk are handled before knowledge
retrieval, never queued as unanswered, and greeting + question
messages greet and answer. Covered in the Quality evaluation set.
