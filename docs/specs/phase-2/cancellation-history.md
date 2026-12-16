# Spec: Family cancellation history (Phase 2)

**Status:** Draft — 2026-11-16. **Rescoped 2026-12-16:** the coach's view moved to Minimum Viable Product (MVP)
in Batch 36; this spec now covers only the family's view.
**Sources:** ADR-MASTER §3 (Change batch, Cancellation line), §16, §18, §20, §24; ADR-006 decision 5 and
Open; ADR-021; ADR-022; `FeatureDecriptions/cancelation.md` ("All cancelations will be tracked …");
`docs/architecture.md` §5 data model (Cancellation batch, Cancelled lesson; access patterns 14 and 15)
and §6.6; `README.md` gap G-29; `docs/glossary.md` (`CHANGE_BATCH.cancelledBy`)
**Depends on:** Minimum Viable Product (MVP) cancellation (family per-lesson cancel, coach cancel of a lesson, day or week,
schedule-change cancellations, the hourly deadline sweep), which already writes every
`CHANGEBATCH#` header and `CANCELLED#` line this spec reads
**Out of scope:** the coach's Cancelled tab on Lessons (MVP, Batch 36); late-cancellation
charges (MVP, Batch 36) and the missed-lesson fee (the Phase 2 missed-lesson fee spec); distinct cancellation email templates by reason; the
cancellation emails themselves (MVP); deleting a skater's data on request (erasure)

## Summary
Every cancellation is already recorded in MVP, and since Batch 36 the coach sees them on the
Cancelled tab of Lessons. A family still sees a cancellation only in the email at the time (gap
G-29, the family's half). In Phase 2 each family gets a view of its own cancellation history. It
reads the same records as the coach's tab: one `CHANGEBATCH#` header per cancelling action
and one `CANCELLED#` line per cancelled seat, which say who cancelled and which lesson times went.

## Assumed in every example
- Coach Dana Lee teaches in the America/New_York time zone; her notice period
  (`requiredNoticeHours`) is 24 hours; her currency is US Dollar (USD).
- The Rossi family (contact Laura Rossi, `clientRelationship = GUARDIAN`) has one skater, Mia Rossi
  (display name *"Mia R."*), `ACTIVE` with Coach Dana.
- The Chen family has one skater, Leo Chen (*"Leo C."*), `ACTIVE` with Coach Dana.
- Coach Sam Ortiz is a second coach; Mia is also `ACTIVE` with him.
- Now is Monday 2027-01-11, 10:00 AM in the coach's time zone.
- Mia had a private 30-minute lesson with Coach Dana on Tuesday 2027-01-12 at 4:00 PM, price $40.00.
  On Monday 2027-01-11 at 9:00 AM Laura cancelled it from My bookings, 31 hours before it started.
  That wrote one `CHANGEBATCH#` header with `cancelledBy = CLIENT` and one `CANCELLED#` line with
  `lessonDate = 2027-01-12`, `startTime = 16:00`, `durationMinutes = 30`, `priceMinor = 4000`,
  `studentId` (Mia's), `studentName = "Mia R."`, `clientId` (the Rossi family's),
  `cancelledAt = 2027-01-11T14:00Z`, `noticeHours = 31`, `executionStatus = EXECUTED`,
  `notificationStatus = SENT`.

## 1. The coach's view of cancellations — moved to MVP

*Removed 2026-12-16.* The coach's view is MVP since Batch 36 (owner, 2026-12-06; ADR-015 amended):
the **Cancelled** tab on the coach's Lessons page lists every cancellation in its date range,
whatever cancelled it, late ones marked *Cancelled late*, 50 to a page. Its nine scenarios
(1.1–1.9) were dropped from this spec; see `FeatureDecriptions/Family Pay Buttons.md`, "Late
cancellations", and ADR-015.

## 2. The family's cancellation history

**2.1 A family sees its own cancellation**
- **Given** the Rossi family's cancellation above
- **When** Laura opens the family's cancellation history
- **Then** it lists Mia R.'s lesson with Coach Dana on Tuesday 12 January at 4:00 PM, 30 minutes
- **And** it shows that the family cancelled it, on Monday 11 January at 9:00 AM
*(source: `FeatureDecriptions/cancelation.md`, "Does a family see their own cancellation history …
Settled 2026-10-12 by the owner: yes, in Phase 2"; ADR-MASTER §24)*

**2.2 A cancellation by the coach shows in the family's history**
- **Given** Coach Dana cancelled Mia's lesson on Thursday 2027-01-14 at 4:00 PM, writing a batch
  with `cancelledBy = COACH`
- **When** Laura opens the family's cancellation history
- **Then** it lists that lesson as cancelled by Coach Dana
*(source: `FeatureDecriptions/cancelation.md`, "All cancelations will be tracked showing who canceled")*

**2.3 Another family's cancellation is never shown**
- **Given** the Chen family cancelled Leo C.'s lesson on Wednesday 2027-01-13 at 5:00 PM, writing a
  `CANCELLED#` line whose `clientId` is the Chen family's
- **When** Laura opens the family's cancellation history
- **Then** Leo C.'s cancelled lesson is not listed
*(source: ADR-022, a family is held to its own records at the database; ADR-MASTER §16, the
`client-tenant` reads of a coach's partition are allowlisted and fail closed)*

**2.4 The family's read is logged**
- **Given** the Rossi family's cancellation above
- **When** Laura opens the family's cancellation history
- **Then** the access log records the read, with the record identifiers, the names of the
  personal-data fields returned, and `clientRelationship = GUARDIAN`
- **And** it records none of the values
*(source: ADR-MASTER §18, "Family reads are logged with `clientRelationship`")*

## 3. Rules that must always hold

- **The view reads the records MVP already writes.** One `CHANGEBATCH#` header per cancelling
  action and one `CANCELLED#` line per cancelled seat, whoever cancelled; a single-lesson cancel is
  a batch of one. *(ADR-006 decision 5; `docs/architecture.md` §6.6)*
- **A coach reads only her own partition, and a family only what its allowlist and its own records
  give it.** *(ADR-021; ADR-022; ADR-MASTER §16)*
- **Every read that returns a name is logged, never the values.** *(ADR-012; ADR-MASTER §18)*
- **Cancellation lines don't live forever.** Each non-chargeable `CANCELLED#` line gets `expiresAt`
  when written, from the cancellation window, and the header is kept no earlier than its latest
  line. *(ADR-MASTER §20)*

## Open questions

1. **How does a family read its cancellation lines?** `CANCELLED#` lines are in the coach's
   partition and aren't on GSI1, and the `client-tenant` allowlist covers schedule items, public
   profile fields, availability fields, the family's own seat and `studentStatus` only. Reading
   lines needs an allowlist addition and gate-test rows, or another read path.
   (ADR-MASTER §16; §25, "The family read allowlist")
2. **Where the view lives and what it says:** My bookings, Payments or its own page; labels and
   wording. Nothing is drawn yet; the coach's Cancelled tab (Batch 36) is the nearest model.
   (G-29; ADR-006 Consequences)
3. **Which lines are shown:** `SKIPPED` lines (`BOOKING_GONE`, `NO_LONGER_NEEDED`, `LESSON_PASSED`),
   lines still `PLANNED`, `REPRICED#` lines in the same batch, and ended invitations (`SEATEND#`).
4. **What each entry shows beyond who and when:** the price, `noticeHours`, whether it was late,
   and whether a late one was charged (MVP since Batch 36; the family's Payments page already
   shows it as *Cancelled late*). (ADR-MASTER §25,
   "What the Phase 2 fee is charged against")
5. **How long cancellation records are kept**, and whether the history says older ones are archived
   and can be requested, as other history screens do. Deferred pending whether coaches need them
   for tax. (ADR-006 Open, "Retention of cancellation records"; ADR-009 Open; `docs/architecture.md`
   "Retention of cancellation records"; ADR-MASTER §20 legal review)
6. ~~**Can a coach clear her cancellation history?**~~ *Belongs to the coach's Cancelled tab (MVP,
   Batch 36) now, not this spec.* (ADR-006 Open)
7. **Range and paging** for the family's view: a date range and 50 to a page, as on the coach's
   Cancelled tab, or newest first?
8. **A family with several coaches:** is the family's history grouped by coach, and is a coach the
   family is still waiting for left out (as `linkStatus` would require)? (ADR-025 d3)
9. **Shared lessons:** does the staying family see that the other family cancelled (a line with the
   other family's `clientId`), beyond the pending-leave question MVP already shows?
