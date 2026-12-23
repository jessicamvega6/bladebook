# Batch 34: the family Payments page

**Started:** 2026-12-23 · branch `feature/batch-34-family-pay` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-23:**
  1. **The Pay dialog shows the coach's payment note**, as designed. `paymentInstructions` joins the family read
     allowlist, for approved families only, which changes the `client-tenant` role.
  2. **A lesson can be reported paid only after it ends.** One later today is listed as Pending with no checkbox. The
     design (`design/harbor/client/screens-pay.js`) still draws a checkbox on it and says it can be paid for.
  3. **The payment reminder still goes out** when the family reported the lesson paid before attendance was recorded.
  4. **Undo has no time limit**: the family can take a report back until the coach marks the lesson paid or waives it
     (it was a month after the lesson). The design's Pay dialog still says a month.
  5. **If the coach undoes their own Mark paid, the family's report comes back**, with Undo.
