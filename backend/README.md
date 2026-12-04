# Khaybar Store backend setup

This repository is a static storefront plus a demo-only order panel. This folder is a backend implementation blueprint; it is not live until connected to a dedicated Supabase project.

## Architecture
- Storefront: GitHub Pages (public catalogue only).
- Backend: Supabase Auth + Postgres + Edge Functions.
- Payment: Iranian payment provider selected by the merchant/guardian; verify signed callbacks server-side and enforce idempotency.
- Suppliers: separate adapters for Pooori, Zeus Shop, and other suppliers. Use official documented APIs only. If a supplier has no supported API, use an admin-reviewed manual workflow.
- Fulfillment: never mark delivered based only on payment success or an unverified screenshot. Require a supplier status response or documented human verification.

## Required secrets (server-side only)
Store payment credentials, supplier API credentials, and Supabase service-role/secret keys only in Edge Function secrets. Never commit them or place them in browser JavaScript.

## Order state machine
1. unpaid -> pending -> paid (only after server-side payment verification)
2. paid -> submitted -> processing
3. processing -> delivered (only after trusted supplier confirmation)
4. failures -> manual_review / failed; refunds require a verified payment-provider refund result.

## Data model
See `supabase/schema.sql`. Row Level Security is enabled. Customer browser access is read-only and scoped to the signed-in customer's orders. Supplier and payment records have no client policies.

## Go-live checklist
- Create a dedicated Khaybar Supabase project; do not reuse the Al-Qayyum library project.
- Confirm the organization and current plan/cost before provisioning.
- Apply and test the schema; run Supabase security checks.
- Configure Auth and staff roles using trusted app metadata.
- Select an Iranian gateway and complete merchant onboarding under an eligible adult account.
- Obtain official supplier API documentation and test credentials from each supplier.
- Add signed webhook verification, idempotency, rate limits, audit logs, and refund handling.
- Test in sandbox before enabling real payments.

## Current limitations
No real payment gateway, supplier API, or live fulfillment connection is configured. The demo page stores data in the visitor's browser only.
