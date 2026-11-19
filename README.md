# Marketplace Backend — Step 1: Auth & Users

This is the first increment of the build sequence we agreed on:

**auth → categories → products/search → seller onboarding → cart/checkout/orders → bookings → seller dashboard → reviews/messaging → admin dashboard → trust & safety hardening**

## What's implemented here

- **User model** (Prisma/PostgreSQL) with `role` (BUYER / SELLER / BUYER_SELLER / ADMIN / SUPPORT_ADMIN) and `status` (ACTIVE / SUSPENDED / PENDING_VERIFICATION / DEACTIVATED)
- **Register / Login** with argon2 password hashing (stronger default than bcrypt, no extra native deps)
- **JWT access + refresh tokens**, refresh tokens stored hashed and rotated on use (old one is revoked so it can't be replayed)
- **RBAC scaffolding**: `Role` enum, `@Roles()` decorator, `RolesGuard`, `JwtAuthGuard`, `@CurrentUser()` param decorator — ready for every future module to lock down routes by role
- **Rate limiting**: app-wide default (60 req/min) plus a tighter limit specifically on `/auth/login` (5/min) since login is the usual brute-force target
- **Global input validation** (`class-validator`, whitelist mode — unknown fields are stripped, not silently accepted)
- **Audit log table** wired into the schema now, even though nothing writes to it yet — every later module (orders, refunds, admin actions) will log into it rather than each one inventing its own logging

## What's deliberately NOT here yet

- Email verification flow (table field exists — `emailVerified` — but no email-sending integration yet; that's an external integration decision, see below)
- Password reset flow
- Seller onboarding fields (comes with the Seller Onboarding step)
- Any product/service/category/order tables

## Setup

```bash
npm install
cp .env.example .env   # fill in a real DATABASE_URL and JWT secrets
npx prisma migrate dev --name init
npm run start:dev
```

## Endpoints

| Method | Path            | Body                                      | Notes                          |
|--------|-----------------|--------------------------------------------|---------------------------------|
| POST   | /auth/register  | email, password, firstName, lastName, role? | role defaults to BUYER          |
| POST   | /auth/login      | email, password                            | rate-limited 5/min              |
| POST   | /auth/refresh    | userId, refreshToken                       | rotates the refresh token        |

## Open decision for you

**Email verification/password reset need a transactional email provider** (e.g. Resend, SendGrid, AWS SES). This is an external integration point — pick one now or defer it? Either way, the `emailVerified` field is already on the schema so nothing has to be reworked later.

## Step 2: Categories (added)

- **Self-referencing tree** (`parentId` on `Category`) — unlimited nesting, not hard-coded to "category → subcategory"
- `GET /categories` — public, returns only active categories as a nested tree (buyer nav/filters)
- `GET /categories/admin` — admin-only, includes inactive categories
- `POST /categories`, `PATCH /categories/:id` — create/edit, admin-only
- `PATCH /categories/reorder` — bulk `sortOrder` update for a drag-and-drop admin UI
- `PATCH /categories/:id/activate` / `:id/deactivate` — soft toggle (deactivating hides it from buyers immediately without deleting it or orphaning listings)
- `DELETE /categories/:id` — hard delete, blocked if the category still has subcategories (once Products/Services exist, this will also block on active listings)
- Cycle protection: re-parenting a category under its own descendant is rejected; `depth` is recomputed down the subtree when a category moves

Run `npx prisma migrate dev --name add-categories` after pulling this in.

## Step 3: Products & Search (added)

- **Store** — minimal stub for now (`ownerId`, `businessName`, `slug`, `status: PENDING/ACTIVE/SUSPENDED`). Auto-created the first time a seller creates a product, so Products isn't blocked waiting on Seller Onboarding. **Seller Onboarding (next step) will build the real flow on top of this same table** — nothing here gets thrown away.
- **Product** — supports `PHYSICAL`/`DIGITAL` types, `DRAFT → PUBLISHED → ARCHIVED` lifecycle (+`SUSPENDED` for trust & safety), price + discount price, SKU, brand, condition, location, a JSON `deliveryOptions` field (kept schema-less since delivery providers are meant to be pluggable), images, and variants (color/size/etc., each with its own optional price override and stock)
- **Enforcement point for onboarding**: a listing can't move to `PUBLISHED` until the seller's store is `ACTIVE` — right now nothing sets a store to `ACTIVE`, so this is where the verification step of Seller Onboarding plugs in
- `GET /products` — public search: text query, category (includes subcategories automatically), type, price range, sort (newest/price/popularity), pagination
- `GET /products/:slug` — public detail page, increments a view counter
- `GET /products/mine` — seller's own listings, any status (for their dashboard)
- `POST /products`, `PATCH /products/:id`, `PATCH /products/:id/status`, `DELETE /products/:id` — seller-owned, ownership-checked; delete is a soft-archive so any future order history referencing the product stays intact

Run `npx prisma migrate dev --name add-products` after pulling this in.

## Step 4: Seller Onboarding (added)

- **Store** now carries a real business profile: description, contact email/phone, country, logo, `offersServices` flag, plus a verification workflow (`NOT_SUBMITTED → PENDING_REVIEW → APPROVED/REJECTED`) with reviewer notes and timestamps
- **`PayoutAccount`** is intentionally provider-agnostic and stores only an opaque `externalAccountId` token from whichever payment provider's own onboarding issued it (e.g. a Stripe Connect account id) — never a raw bank account number. Matches the `PaymentProvider` abstraction goal from the architecture brief.
- `POST /sellers/onboarding` — submit (or resubmit after rejection) the business profile for review
- `GET /sellers/me` — the caller's own store + onboarding/payout status
- `PATCH /sellers/me` — edit the business profile
- `POST /sellers/me/payout-account` — register/replace the payout account token
- `GET /sellers/onboarding/pending`, `POST /sellers/onboarding/:storeId/approve`, `POST /sellers/onboarding/:storeId/reject` — admin review queue
- **Approval flips `store.status` to `ACTIVE`** — the exact gate `Products.updateStatus` already checks before allowing `PUBLISHED` — and **promotes the owner's role** `BUYER → BUYER_SELLER` automatically, so no second account is ever needed. Both actions plus rejections write to `AuditLog`.

Run `npx prisma migrate dev --name add-seller-onboarding` after pulling this in.

## Step 5: Cart & Checkout (added)

- **Cart / CartItem** — one active cart per user; adding an existing product+variant combo increments quantity rather than duplicating the row. Stock and listing status are checked at add-time (and re-checked at checkout, since either can change in between).
- **PaymentProvider abstraction** (`src/payments/payment-provider.interface.ts`) — `createPaymentIntent`, `refund`, `verifyWebhookSignature`. Nothing outside `src/payments/` is allowed to import a provider SDK directly. `StripeConnectProvider` is the current implementation, with the actual Stripe SDK calls left as clearly-marked `TODO`s so checkout can be built and tested without a live Stripe account. **Swapping providers later means writing one new class and changing one line in `PaymentsModule` — no changes anywhere else.**

  > **Superseded** — see "Post-MVP addition: real payments via Paystack" further down. The interface described here was a guess at Stripe's shape; the real integration ended up needing a different one (Paystack, not Stripe, and redirect-based, not client-secret-based). Left as-written here for history; don't implement against this section.
- **The multi-seller split**: `POST /orders/checkout` takes the buyer's whole cart, groups items by store, and creates one `Order` (what the buyer sees/pays once) with one `SellerOrder` per store (what each seller manages independently — confirm/ship/deliver/cancel). Each `SellerOrder` carries its own `subtotal`, `commissionAmount` (currently a flat 10% — `PLATFORM_COMMISSION_RATE` in `src/common/constants/commission.ts`), and `payoutAmount`. A single payment intent is requested for the order total, with per-seller `splits` passed through so a Connect-style provider can route funds directly.
- Stock is decremented at checkout (not at add-to-cart) to avoid locking inventory behind an abandoned cart, and is **restored automatically if the webhook reports payment failure**.
- `POST /payments/webhook` — the provider calls this on payment success/failure; signature-verified before anything is trusted (verification itself is stubbed until real Stripe keys are wired in — see the `TODO`s)
- `GET /orders/mine`, `GET /orders/:id` — buyer views. `GET /orders/seller/mine`, `PATCH /orders/seller/:sellerOrderId/status` — seller's fulfilment queue and status transitions (`PENDING → CONFIRMED → SHIPPED → DELIVERED`, or `CANCELLED`)

**Known gap, worth knowing about:** two cart items for the same product with no variant chosen won't collide on the DB's compound-unique constraint (Postgres treats `NULL != NULL`), so in rare double-submit races a product could theoretically appear twice in one cart. Low-risk for MVP; the fix later is a sentinel value instead of `NULL` or an app-level check before insert.

Run `npx prisma migrate dev --name add-cart-checkout` after pulling this in.

## Step 6: Services & Bookings (added)

- **Service** — deliberately separate from Product rather than shoehorned into it: pricing model (`FIXED`/`HOURLY`/`PER_SESSION`), duration, location type (`ONLINE`/`IN_PERSON`/`BOTH`), requirements, cancellation policy — none of which make sense on a physical product. Same `DRAFT → PUBLISHED → ARCHIVED`/`SUSPENDED` lifecycle and the same store-must-be-`ACTIVE`-to-publish gate as Products.
- **`ServiceAvailability`** — simple recurring weekly windows (day of week + start/end time). If a service has none configured, booking isn't restricted by time-of-day (documented gap below) until the seller sets some.
- **`Booking`** — its own flow, not forced through Cart/Order: `POST /bookings` takes a `serviceId` + `scheduledStart`, derives `scheduledEnd` from the service's duration, checks the slot falls inside an availability window, checks it doesn't overlap an existing `PENDING`/`CONFIRMED` booking for that service, then prices it (`HOURLY` scales by duration) and requests a single-seller payment intent — no multi-seller split machinery needed, since a booking only ever involves one store.
- `BookingPayment` mirrors `Payment` but stays a separate table since a booking is always single-seller; the shared webhook (`POST /payments/webhook`) now checks Bookings first, then falls through to Orders.
- `PATCH /bookings/:id/status` — sellers can confirm/complete/cancel; buyers can only cancel
- `GET /services`, `GET /services/:slug` public; `GET /services/mine`, create/update/status/availability endpoints seller-owned (same ownership pattern as Products)

**Known gaps, worth knowing about (both low-risk for MVP, real fixes need a bit more design):**
1. Overlap checking is per-service, not per-seller — a seller offering two different services could still get double-booked across them at the same time. Fixing this properly needs a seller-wide calendar view, which is a reasonable candidate for the Seller Dashboard step.
2. No specific-date blackout dates yet (holidays, one-off unavailability) — only the recurring weekly pattern. Straightforward to add as a follow-up `ServiceBlackout` table if you want it before launch.

Run `npx prisma migrate dev --name add-services-bookings` after pulling this in.

## Step 7: Seller Dashboard (added)

- `GET /sellers/dashboard/summary` — catalog counts (products/services, total vs published), order/booking counts with the 5 most recent of each, and an earnings rollup split into `available` (fully completed: `DELIVERED` orders, `COMPLETED` bookings) vs `pending` (paid but not yet fulfilled)
- `GET /sellers/dashboard/calendar?from&to` — every booking across **all** of the seller's services in one view

**The cross-service overlap gap from Step 6 is fixed here** — booking overlap now checks the seller's whole store (`storeId`), not just the one service being booked. Worth knowing about the trade-off this introduces: it now assumes **one seller = one resource/provider at a time**. That's correct for e.g. a single freelance consultant, but wrong for a seller who can legitimately serve multiple customers in parallel (a salon with 3 chairs, a class with 10 seats) — those sellers would now be wrongly blocked from double-booking themselves. If that's a real case for this marketplace, the real fix is a `capacity` field per service/slot rather than a strict one-at-a-time lock — flag if you want that added now vs. later.

**Also worth flagging:** the earnings rollup sums `payoutAmount` across all a seller's orders/bookings regardless of currency — fine while everything is NGN, but will silently mix currencies if/when multi-currency support (mentioned in the original architecture) lands. That needs an FX-aware rollup at that point, not before.

Run `npx prisma migrate dev` isn't needed for this step — no schema changes, just new read endpoints and one query fix.

## Step 8: Reviews & Messaging (added)

**Reviews**
- One `Review` model covers products, services, *and* sellers via `targetType` + exactly one of `productId`/`serviceId`/`storeId` (validated in the service layer — Postgres can't express "exactly one of these three" declaratively)
- `isVerifiedPurchase` is computed automatically at creation: a product review checks for a `DELIVERED` order containing that product; a service review checks for a `COMPLETED` booking; a seller review checks for either
- One review per author per target, enforced at the DB level (`@@unique([authorId, productId])` etc. — nulls don't collide, so this doesn't cross-restrict between target types)
- `GET /reviews?productId=/serviceId=/storeId=` — public, returns the list plus an average rating
- Moderation soft-removes (`status: REMOVED` + reason) rather than deleting, so a review that mattered to a dispute isn't gone

**Messaging**
- `Conversation` — buyer + store, optionally anchored to an `orderId`/`bookingId` for context; starting a message to the same store about the same order reuses the existing thread instead of creating a new one each time
- `POST /messaging/conversations` (start/continue + first message), `GET /messaging/conversations` (buyer's threads), `GET /messaging/conversations/seller` (seller's threads), `GET /messaging/conversations/:id` (opens a thread and marks the other party's messages read), `POST .../messages`, `PATCH .../block` and `.../unblock`
- Either side can block a thread; a block stops new messages both ways until unblocked — full abuse **reporting** (as opposed to blocking) is intentionally deferred to the Trust & Safety step next, where it belongs alongside listing/user reports and disputes rather than being a one-off here

Run `npx prisma migrate dev --name add-reviews-messaging` after pulling this in.

## Step 9: Admin Dashboard (added)

- `GET /admin/analytics/summary?sinceDays=30` — users (total + new in period), active sellers + pending seller applications, published listings, total orders/bookings, **gross transaction value**, **platform revenue** (commission actually earned), **seller payouts** (net of commission), and placeholders for reported-listings/refunds pending the Trust & Safety step
- `GET /admin/users`, `/admin/products`, `/admin/services`, `/admin/orders`, `/admin/bookings`, `/admin/reviews` — unrestricted-by-status cross-cutting views (the public endpoints for these only ever show `PUBLISHED`/active records; admins need to see everything)
- `PATCH /admin/users/:id/suspend` / `/reactivate` — suspension also revokes all the user's active refresh tokens immediately (so a suspended account can't keep using a token it already had), and is the one action here restricted to full `ADMIN` rather than `SUPPORT_ADMIN` too — locking accounts unilaterally isn't a support-tier action
- Suspending/reactivating writes to `AuditLog`

**Also fixed while here — worth flagging directly:** `POST /auth/register` previously accepted an optional `role` field with no restriction, meaning anyone could self-register as `ADMIN`. That's now restricted to `BUYER`/`SELLER` only. The only way to create an `ADMIN` account is the new `npm run seed:admin` script (reads `ADMIN_EMAIL`/`ADMIN_PASSWORD` from the environment, refuses to run if that email already exists) — deliberately not an API route at all, since account creation with platform-admin privilege shouldn't have an HTTP endpoint to attack in the first place.

Run `npx prisma migrate dev` isn't needed (no schema changes this step — `AdminService` reads existing tables). Do run `npm run seed:admin` once to get your first admin login.

## Step 10: Trust & Safety hardening (added) — closes MVP scope

- **`Report`** — file a report against a product, service, review, or user (`targetType` + exactly one matching id, validated the same way Review's targets are). Admin queue at `GET /admin/reports`, resolve with `PATCH /admin/reports/:id/resolve` (`RESOLVED`/`DISMISSED` + notes, audit-logged). Note: reporting a *message* isn't included — blocking (from Step 8) covers the immediate need; a message-specific report type is a straightforward follow-up if you want it.
- **`Dispute`** — buyer-raised, tied to exactly one order or booking, with its own reason taxonomy (item not received, not as described, service not rendered, unauthorized charge). `POST /disputes`, `GET /disputes/mine`, admin resolves via `PATCH /admin/disputes/:id/resolve` with `RESOLVED_BUYER` / `RESOLVED_SELLER` / `CLOSED`.
- **Refunds are real now**, not just a status enum: `OrdersService.refundOrder()` / `BookingsService.refundBooking()` call `PaymentProvider.refund()` (the Stripe stub from Step 5) and update `Payment`/`Order` status accordingly. Resolving a dispute as `RESOLVED_BUYER` triggers this automatically; admins can also refund directly with no dispute on file via `POST /admin/orders/:id/refund` / `POST /admin/bookings/:id/refund` — both `ADMIN`-only, same reasoning as suspension: financial actions aren't a support-tier action.
- **Fraud-detection hook**: `FraudCheckService` — same abstraction pattern as `PaymentProvider`, a real no-op today (`evaluate()` always returns `{flagged: false}`), wired into both checkout and booking creation so a flagged transaction gets audit-logged for review. Real rules (velocity checks, new-account+high-value, a third-party service like Stripe Radar) plug in by editing only this one class.
- Admin analytics now shows real `openReports`/`openDisputes`/`refundedOrders`/`refundedBookings` counts instead of the earlier placeholders.

**One deliberate scope line, worth being explicit about:** refunding doesn't reverse `SellerOrder.commissionAmount`/`payoutAmount` — those stay as originally recorded. A real payout-accounting reconciliation (clawing back a commission already "earned" against a since-refunded order) is a seller-ledger concern with its own edge cases (partial refunds, payouts already sent) that deserves its own design pass rather than a guess bolted onto this step.

Run `npx prisma migrate dev --name add-trust-safety` after pulling this in.

## Post-MVP addition: public store profile endpoint

Added while building the frontend's seller profile page — there was no way to look up a store's public profile at all, and both a seller profile page and messaging (which needs a real `storeId`, not just a slug) depend on one.

- `GET /stores/:slug` — public, narrow field set on purpose: `id`, `businessName`, `slug`, `description`, `logoUrl`, `country`, `status`, `createdAt`. Never returns `contactEmail`/`contactPhone` (messaging exists specifically so a buyer never needs a seller's raw contact details) or anything from `PayoutAccount`. Returns 404 for a store that isn't `ACTIVE` — an unapproved or suspended seller has no public page.
- `GET /products` and `GET /services` now also accept a `storeId` filter — needed so a seller's profile page can show "more from this seller" rather than only being able to link to the store as a dead end.

No migration needed — these are read-only additions over the existing tables.

## Post-MVP addition: real payments via Paystack

Replaces the Stripe stub from Step 5 and the "TODO" comments in `StripeConnectProvider` with a working integration. **Why Paystack and not Stripe:** Stripe does not onboard Nigeria-registered businesses as a Connect platform; Paystack does, and settles in NGN. If this software is ever deployed for a business incorporated somewhere Stripe does support, swapping back is exactly the one-class, one-line change the `PaymentProvider` abstraction was built for — nothing in `OrdersService`, `BookingsService`, or any controller names Paystack directly.

**The interface changed shape**, because Paystack's model is different from the Stripe-shaped one guessed at in Step 5. Stripe's Payment Intents API hands back a `client_secret` for an embedded card form; Paystack's Transactions API hands back a hosted `authorization_url` you redirect the buyer to, and the outcome comes back via webhook (or by asking Paystack directly when the buyer returns). So `createPaymentIntent`/`clientSecret` are gone; `PaymentProvider` now has:
- `initializePayment` → `{ reference, authorizationUrl }`
- `verifyPayment(reference)` → asks Paystack directly what happened to a reference — this is what lets things work in local dev with no public webhook URL
- `parseWebhookEvent(rawBody, headers)` → verifies the HMAC-SHA512 signature over the *exact raw bytes* and returns a typed event, or throws on a bad signature, or returns `null` for an event type nothing acts on
- `refund` — unchanged in spirit, now takes Paystack's `reference` instead of a Stripe payment-intent id

**Endpoints:**
- `POST /payments/webhook` — Paystack's authoritative signal. Requires the raw request body (`main.ts` now creates the app with `rawBody: true` for exactly this), not throttled (providers legitimately retry in bursts), always answers `200` for events it doesn't act on so Paystack stops retrying them.
- `GET /payments/verify?reference=...` (authenticated) — the frontend calls this when the buyer's browser returns from Paystack's checkout page, so the order/booking updates immediately rather than waiting on a webhook that may be delayed or (in local dev) unreachable at all.

**Correctness properties worth knowing about, since they're easy to get wrong with any payment integration:**
- **Amount/currency checked, not assumed.** A webhook or verify call reporting success is only accepted if the amount and currency match what the `Payment`/`BookingPayment` row actually expected — an underpayment or wrong-currency report is logged to `AuditLog` as `payment.amount_mismatch` and otherwise ignored, never silently marks the order paid.
- **Idempotent.** Paystack retries webhooks, and a webhook can race the buyer's own return-triggered verify call. Anything other than a `PENDING` payment is left alone — a completed order can't be dragged back to `PAID`, and stock already restored on failure is never restored twice.
- **A provider outage doesn't strand anything.** If `initializePayment` throws — Paystack is down, or `PAYSTACK_SECRET_KEY` isn't configured — the order (or booking) that was just created is cancelled, its stock is put back, and for an order the buyer's cart is restored, all in one transaction. The buyer sees one clear error and can just try again; nothing is left half-created.
- **A declined card doesn't cancel anything.** `verifyAndApply`'s `failed`/`abandoned` outcomes are reported to the caller but never trigger cancellation — the buyer might still be sitting on Paystack's page about to retry with a different card. Only an explicit failure *webhook* (a definitive "this attempt is over") triggers `cancelAndRestock`.
- **Never trusts an unsigned payload.** `parseWebhookEvent` throws before anything else runs if the `x-paystack-signature` header is missing or doesn't match an HMAC computed over the literal request bytes.

**Explicitly out of scope, and worth deciding on deliberately rather than discovering later:** this collects payments into the platform's own Paystack balance. It does **not** pay sellers out — `SellerOrder.payoutAmount`/`Booking.payoutAmount` are still just figures recorded in the database, same as every step before this one. Actually moving money to a seller (Paystack subaccounts + scheduled transfers, most likely) is a separate, sizeable piece of work with its own compliance surface (KYC on each seller's bank details, reconciliation, failed-transfer handling) that deserves its own design pass — not something to bolt on as a follow-up line item.

**Config:** set `PAYSTACK_SECRET_KEY` (a test key, `sk_test_...`, until you're ready to go live — Paystack requires a business to complete an activation/KYC review before test mode can be turned off) and `PAYMENT_CALLBACK_URL` (where Paystack sends the buyer back — a page in the frontend) in `.env`. `CORS_ORIGIN` is now also set explicitly, since the frontend runs on a different port (see the frontend README) and the previous default of allowing any origin isn't something to carry into a build that actually takes payments.

No schema migration needed — `Payment`/`BookingPayment` already had a `provider` enum value for `PAYSTACK` and a generic `externalPaymentId` field from Step 5; only the code that fills them in changed.

**One incidental fix while verifying this compiles:** `tsconfig.json` now sets `strictPropertyInitialization: false`. Every DTO in this project (going back to Step 1) declares its fields without initializers, relying on `class-validator`/`class-transformer` to populate them at runtime — normal NestJS practice, but `strict: true` doesn't know that and was flagging every single one. This was already latent; running the type-checker for the first time this step is what surfaced it.

## MVP scope complete

That's every item from the original build sequence (auth → categories → products/search → seller onboarding → cart/checkout/orders → bookings → seller dashboard → reviews/messaging → admin dashboard → trust & safety). The backend is a working, incrementally-tested NestJS API — not a demo. Real next moves from here, whenever you're ready, are things like: wiring the actual Stripe SDK behind the `PaymentProvider` interface, picking a transactional email provider (flagged back in Step 1), starting the Next.js web frontend or React Native app against this API, and deciding on the seller-capacity and multi-currency questions flagged along the way.

## Category taxonomy (products + services)

Categories have a `type` (`PRODUCT` | `SERVICE`); subcategories always inherit their parent's type.
`GET /categories?type=SERVICE` (and `/categories/admin?type=...`) return one branch; without `type` both are returned.

1. Apply the schema change (additive; existing categories become `PRODUCT`):
   - project has `prisma/migrations` history: `npx prisma migrate dev --name add_category_type` (answer **No** to any "reset database" prompt)
   - database created with `prisma db push`, no migrations folder: `psql "$DATABASE_URL" -f prisma/manual/add_category_type.sql`
   - production: `npx prisma migrate deploy`
2. `npx prisma generate`
3. Preview: `npm run seed:categories -- --dry-run`
4. Seed: `npm run seed:categories` (insert-only, safe to re-run; expects 35 parents + 277 subcategories on an empty table)
