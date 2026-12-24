Coach Email Templates (Phase 2)
(From the Harbor design: design/harbor/coach/static/email-templates.html)

Phase 2. Not in the first release. This page is the list and the preview.
The on/off switches are already in the first release, and they live elsewhere: the coach's own emails under
Profile, "Emails you get" (C_Coach Profile.md), and a family's emails on the family's Profile (ClientProfileView).
Reached from the Today dashboard ("Email templates", tagged Phase 2). Sits under Profile in the navigation.
The list of emails BladeBook needs is in "Email templates Needed:".

The coach sees what each automatic email says, and whether it is switched on.

Emails families get:
  Booking confirmation: when a family books. The family's own switch; the coach has none.
  Day-of reminder: the morning of each lesson day, one email per family listing that day's lessons. The family's
    own switch; the coach has none.
  Payment reminder: after a lesson is checked in. Includes the coach's payment instructions, and their
    payment types they have switched on in their profile (one switch per type).
  Lesson cancelled by you: when the coach cancels a lesson, day or week. Always sent.
  Schedule change: when a schedule save cancels or re-prices lessons. Always sent.
  Sign-up declined: when the coach declines a new skater. Always sent.

Emails the coach gets:
  Morning email: around 7 AM on days with lessons. The rinkside link first, then the day's lessons. Sent to your login email.
  Daily report: Phase 2, not in MVP; on this page it carries a Phase 2 tag.
  A family cancelled late: when a family cancels inside your notice period.
  Unpaid lessons: weekly, on Monday morning.

The coach's switches are Morning email, A family cancelled late and Unpaid lessons (and, in Phase 2, Daily report).
Whether the payment reminder gets a switch is not decided. Emails marked "Always sent" have no switch: emails about
cancellations and schedule changes always go out, so families are never left guessing.

Preview: clicking an email shows it as it will arrive: From ("<coach name> via BladeBook"), Reply-To (the
coach's business email on family emails), To, Subject and the body. A switched-off email says it won't be sent.
