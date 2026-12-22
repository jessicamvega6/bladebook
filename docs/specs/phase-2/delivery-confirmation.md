# Spec: Real delivery confirmation (Phase 2)

**Status:** Draft — 2026-11-16
**Sources:** ADR-MASTER §3 (Cancellation line, Re-price line, enumerations), §13 ("Notification state"), §19
("Alarms"); `docs/architecture.md` §9 and §10 Phase 2+; `docs/Open-Pending.md` §7 ("Real delivery
confirmation") and §9 (SNS delivery status logging); `FeatureDecriptions/ClientProfileView` ("When email can't be
delivered"); `docs/glossary.md` (`CANCELLED_LESSON.notificationStatus`)
**Depends on:** Minimum Viable Product (MVP) notification state on `CANCELLED#` and `REPRICED#` lines; MVP verified email sign-up; SES account-level suppression list (MVP)
**Out of scope:** the alarms on bounce and complaint rate (MVP); texts to families (see
`family-sms.md`); the coach's and family's cancellation history pages (Phase 2, separate spec)

## Summary
In MVP, `notificationStatus = SENT` on a cancellation or re-price line means only that Simple Email Service
(SES), or Simple Notification Service (SNS) for a text, accepted the message: not that it was delivered or
read. Phase 2 adds real delivery confirmation from SES event destinations (bounces, complaints, deliveries).
No product rule is decided yet. In MVP, SES's account-level suppression list stops sends to a hard-bounced
address, and the owner's morning dashboard shows how many emails bounced (ADR-MASTER §19). There is no
per-family bounce flag.

## Assumed in every example
- Coach Dana Whitfield.
- The Chen family: contact Grace Chen, email grace.chen@example.com, skater Mia Chen, `ACTIVE` with
  Coach Dana.
- Now is Monday 2027-01-11, 10:00 AM in the coach's time zone.

## 1. What "sent" means

**1.1 SENT means accepted, not delivered**
- **Given** Coach Dana cancels Mia's Wednesday 2027-01-13 4:00 PM lesson
- **When** SES accepts the Chen family's cancellation email
- **Then** the family's `CANCELLED#` line records `notificationStatus = SENT`, `notifiedAt` and
  `channels = [EMAIL]`
- **And** `SENT` says nothing about whether the email reached Grace's inbox
*(source: `docs/glossary.md`, `CANCELLED_LESSON.notificationStatus`; architecture.md §9)*

**1.2 FAILED and SUPPRESSED stay distinct**
- **Given** the notifier tried a text to a number that has texted STOP
- **When** the opt-out check finds the number opted out
- **Then** the line records `SUPPRESSED`, not `FAILED`: "we were not permitted to try", not "we tried and
  could not reach them"
*(source)*

## 2. A bounced family email

**2.1 A dead address is not mailed again**
- **Given** grace.chen@example.com has hard-bounced
- **When** the next reminder to the Chen family is sent
- **Then** SES's account-level suppression list stops the send, protecting the account's bounce rate
*(source: `FeatureDecriptions/ClientProfileView`, "When email can't be delivered", settled 2026-10-12 — "MVP: rely on SES's account-level suppression list")*

## 3. Rules that must always hold
- Every family always gets email; texts only point to it. **
- `notificationStatus` is recorded per line even though the message is one per family per batch, because
  the coach's question is "was this family told about this lesson?" *(glossary)*
- Alerts about SES (bounce rate near 5%, complaint rate near 0.1%) go to the owner's phone by SNS, never
  by email. *(ADR-MASTER §19)*

## Open questions
1. **New values for `notificationStatus`.** Does a delivery event move a line from `SENT` to a new
   value (e.g. delivered), and does a bounce turn `SENT` into `FAILED` with a `failureReason`? Open-Pending §7
   ("Pending decision: Real delivery confirmation").
2. **Which events to subscribe to** (bounce, complaint, delivery, and possibly open or click) and **which
   function** receives them: a new function, with its own role, changes the function count.
3. **Complaints.** What happens when a family marks a BladeBook email as spam: flag, stop sending, tell the
   coach?
4. **Soft versus hard bounces.** Does a temporary bounce (a full mailbox) count, or only a hard bounce?
5. **Which family emails count.** Only messages with a line to stamp (cancellations, re-prices) have a
   `notificationStatus`; how does a bounce on a day-of or payment reminder reach any record?
6. *Removed: there is no bounce flag.*
7. *Removed: there is no bounce flag.*
8. **The coach's own address.** A bounce on the coach's login email (morning email, unpaid reminder) or
   business email: no rule.
9. **Texts.** SNS SMS delivery status logging is a to-do (Open-Pending §9); does a failed text delivery
   change the line's status or the family's `smsOptIn`?
10. **A family with texts on whose email bounces** gets only pointers to an unreadable email.
    Open-Pending §7.
11. **Where the coach sees delivery state**: on the Phase 2 cancellation history (gap G-29), or elsewhere?
