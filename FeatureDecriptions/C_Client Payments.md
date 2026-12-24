Client Payments
(From the Harbor design: design/harbor/client/static/payments.html)

This page is replaced by the family Payments page in Family Pay Buttons.md (Batch 34, MVP). The late-payment fee
and the booking block send families there (see Prevent Booking.md).

BladeBook doesn't take payments. The family pays the coach directly and the coach marks the lesson paid
(see Coach Payment Section on Dashboard.md). This page only shows what the coach hasn't marked paid yet.

*To-do: group everything on this page by coach.* A family with several coaches
pays each one directly, possibly in different currencies, so each coach gets their own section (not marked paid,
how to pay, notice period) and there is no total across coaches. The current design still adds them together.
Coaches may use different currencies (USD and CAD).

Figures across the top:
  Not marked paid: the total, and how many lessons.
  Skaters: how many approved skaters the family has, by first name.
  Notice period: the coach's notice period in hours, with "Late cancels may be charged".

Not marked paid table:
  Every past lesson the coach hasn't marked paid: skater, day and time, attendance, amount.
  When there are none: "All paid. Nothing is waiting to be marked paid."

Unpaid history:
  The family Payments page in Family Pay Buttons.md lists the family's unpaid lessons.

How to pay the coach:
  The coach's payment instructions from their profile.
  The payment types the coach has switched on: Cash, and their Cash App, Venmo and PayPal handles
  (one switch per type).
