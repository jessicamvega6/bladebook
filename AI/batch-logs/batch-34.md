# Batch 34: the family Payments page

**Started:** 2026-12-23 · branch `feature/batch-34-family-pay` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-23:**
  1. **The Pay dialog shows the coach's payment note**, as designed. `paymentInstructions` joins the family read
     allowlist, for approved families only, which changes the `client-tenant` role.
  2. **A lesson can be reported paid as soon as it starts** (changed by the owner later that day; first ruled: only
     after it ends). One later today is listed as Pending with no checkbox. The
     design (`design/harbor/client/screens-pay.js`) still draws a checkbox on it and says it can be paid for.
  3. **The payment reminder still goes out** when the family reported the lesson paid before attendance was recorded.
  4. **Undo has no time limit**: the family can take a report back until the coach marks the lesson paid or waives it
     (it was a month after the lesson). The design's Pay dialog still says a month.
  5. **If the coach undoes their own Mark paid, the family's report comes back**, with Undo.
- **Built, 2026-12-23:**
  - **The report** (`FamilyPaymentRepository`, `FamilyPaymentService`): one all-or-none transaction for up to 100 of one
    coach's lessons, with its own conditions; three new `api-client` routes under `/api/client/payments`.
  - **Late cancellations** carry GSI1 keys from now on, so the family's page finds them.
  - **The family website's Payments page** (`web/src/family/pages/Payments.tsx`, `payLinks.ts`): the app's window opens
    on the tap, and goes to the payment link only once the report is saved; if saving fails, it closes.
  - **The coach's Payments page** shows Reported paid, and Confirm paid starting on what the family used.
  - **The payment-reminder email** has its Pay button. The link survives log-in.
  - `consumer-invite` skips a seat changed only by a report, as it does for the coach's own payment changes.
- **Checked by:** the full core, API, consumer, website and infra test suites, and the page looked at with sample data at
  desktop and phone widths. Nothing has run on dev, and no payment link has been opened in a real app.
- **Worth knowing:**
  - The reminder email goes at check-in, which can be just before the lesson starts. Opened then, the page says the
    lesson can be paid for once it starts.
  - Late cancellations written before this batch have no GSI1 keys, so they show on the coach's page only.
  - A reported lesson stays listed however old it is, since Undo has no time limit.
  - Cash App's link format (`cash.app/$<cashtag>/<amount>`) comes from the plan and wasn't confirmed in its documentation.
  - The design still draws a checkbox on a lesson later today and says Undo lasts a month.
- **To try on dev:** the gate tests (the allowlist changed: `022-5c`, `022-5e`); the reminder's button signed out and signed
  in; each payment link on a phone with the app installed, checking the amount; Undo; the coach's Confirm paid, then
  their Undo; a late cancellation.
