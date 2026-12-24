# Batch 38: the late-payment fee

**Started:** 2026-12-23 · branch `feature/batch-38-late-payment-fee` · back to the [implementation plan](../implementation-plan.md)

## Log

- **Ruled by the owner before building, 2026-12-23** (`FeatureDecriptions/Late-Payment Fee.md`, decisions 44–46):
  1. **Only lessons that end after the fee was switched on can get it.** Switching it off and on again starts this over.
  2. **A lesson priced at $0 gets the fee like any other**; the coach can waive it.
  3. **A payment reminder for attendance recorded late** drops the dated warning and shows the amount split out.
