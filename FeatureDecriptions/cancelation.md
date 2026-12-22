*Matches the Harbor design (bookings-cancel.html, recurrence.html, calendar-week.html, cancel-preview.html). The design is the source of truth.*

*The product rules for cancellation and for late-cancellation and no-show charges live here; the decision record
(docs/adr/ADR-MASTER.md §10) keeps only the architecture.*

Why cancellation exists: before cancellation was designed, BladeBook could create bookings and
destroy them only as a side effect of a schedule change. A client who could not make Tuesday had no recourse in the
product. A coach who woke up ill had to edit their schedule pattern — permanently changing their availability — to
cancel one day of lessons. The rules below are business decisions made by the owner, recorded so the reasoning is not
relitigated.

Client cancelation:
Within 'My bookings' section by each lesson item there is a cancel button. on click of the cancel a confirmation pops up asking if they are sure they want to cancel. This will cancel that particular booking and release that time slop back into the available slots
There will be a note that says bookings canceled within the coach's notice period (24 hours in the design) may incur a late cancelation fee. 
*Design:* the confirmation shows the lesson (day, time, length, price). Inside the notice period the note becomes a warning:
  "Inside the N-hour notice period. <coach> may charge a late cancellation fee."
  It says the time goes back on the coach's calendar and the coach will be told if it's a late cancellation, and, for a repeating lesson, that other
  lessons in the series aren't affected. Buttons: "Keep lesson" and "Cancel lesson".
In My Bookings, each lesson carries a cancel button. Clicking it raises a confirmation.
  The wording is the design's: "Inside the N-hour notice period. <coach> may charge a late cancellation fee." N is
  the coach's notice period, which is 24 hours for every coach in MVP. The wording stays "may": charging is the
  coach's choice (see "Late-cancellation and no-show charges" below).
*Shared lessons (bookings-cancel-shared.html, home-share-left.html):* either family can cancel
  their skater's place, with the same rules whichever family booked it. The pop-up shows their share of the price.
  In time: the other skater's lesson is private at the full price straight away, and their family is told by email
    ("now private: keep or cancel", `share-other-cant-make-it`) and a card on Home and My bookings. They keep it, or
    cancel with no charge, by the answer-by time: whichever comes first, the start of the notice period or 7 days
    after the other skater left. No answer keeps the lesson at the full price; past the answer-by time the card is
    gone and later cancels follow the ordinary rules. They can invite another skater to the freed place straight
    away, which ends the question. An invitation still unanswered when its lesson starts shows "This lesson is no
    longer available" at once.
  Late: the one cancelling may be charged their share of the lesson price, at the coach's discretion; the other
    skater keeps their share of the price.
  The time goes back on the coach's calendar only when the last skater in it has gone.
  The staying family's card:
    Remaining dates are the dates this leave freed that the staying family hasn't answered yet and that are still
      waiting: not started, answer-by not passed, not cancelled by the coach. Only dates left in time count.
    One date: the ordinary card. Keep it private at the full price, or cancel with no charge.
    More than one date: one card for the series. It lists each date with its answer-by time and the totals, and has
      "Keep all remaining dates", "Cancel all remaining dates" and a keep-or-cancel choice per date.
      "Cancel all remaining dates" asks for confirmation first: "No charge. This can't be undone."
    Cards are merged per series: dates still waiting from earlier one-off cancels by the same skater join the series
      card, each keeping its own answer-by time.
    Keep all and cancel all check each date again first. A date that has started, or was already answered or
      cancelled, is skipped and listed as no longer available.
    Cancelling all sends the family one email listing the cancelled dates. The coach isn't emailed, because none of
      these cancellations is late.
    The lesson becomes a freed place as soon as the other skater leaves in time, and can take a new skater (see
      'Schedule lesson split').
  Withdrawing is only possible before the other family answers. If the inviting family cancels while the invitation
    is still unanswered, it ends at once. If the invited family has already accepted, the cancel is an ordinary
    leave, in time or late.




Client recurrence management:
Within the 'My bookings' sections there will also be a button to modify reoccuring lessons. 
This will allow the client to change the end date of the reoccuring lessons to a date earlier than currently selected. Or cancel all future lessons. Future lessons do not include that day's lesson if one exists. 
There will also be a button the change the reoccuring frequency, you can change it to less frequenct but never more frequent. 
*Design:* one page per series ("Change", from My bookings) with three choices:
  End it earlier: a new last date, which must be before the current last date and not before today.
  Make it less frequent: only the less frequent options that are a multiple of the current one are listed, so the lessons kept stay evenly spaced (weekly: every 2, 3 or 4 weeks; every 2 weeks: every 4 weeks). Every 3 weeks: "Can’t be spaced out further. To change the rhythm, cancel the series and book again." Already every 4 weeks: nothing to pick. (Every 2 weeks to every 3 would really run every 6.)
  Cancel all future lessons: from tomorrow on; today's lesson is kept.
  Beside the choices, "What this will do" previews every affected date as Kept or Cancelled, with the totals.
  Warnings: if a cancelled lesson is inside the notice period, a late fee may be charged; cancelled times are released
  for other families and switching back won't get them back.
  The button reads "Cancel N lessons" and is disabled until the choice is valid and cancels at least one lesson.
  To add lessons, the family books again.
*Shared series:* while a series is shared, only "Cancel one lesson" and "Cancel
  all future lessons" are offered. "End it earlier" and "Make it less frequent" are hidden. A series is shared while any
  future lesson in it has another skater, joined or invited. Once none does, both choices come back. Filling a freed
  date makes it shared again until that lesson is over.
  Either family cancelling follows the shared-lesson rules above, for each date.
*Rules:* also in My Bookings, a control to modify a recurring arrangement, offering exactly
  three operations:
  Move the end date earlier. Lessons after the new end date are cancelled as one batch. The end date may only move
    earlier.
  Reduce the frequency. The interval in weeks may only increase — weekly to fortnightly, never the reverse. Lessons that
    no longer fall on the new interval are cancelled as one batch. The interval is 1 to 4 weeks.
    **A frequency change anchors** on the first occurrence that is neither today's nor past; that occurrence always
    survives, and the new interval counts from it.
  Cancel all future lessons. Every remaining lesson is cancelled.
  While a series is shared — any future lesson in it has another skater, joined or invited — a family can only
  cancel one lesson or cancel the series. Move the end date earlier and reduce the frequency are hidden, and come
  back once no future lesson is shared.
  "Future" excludes today's lesson, if one exists. A client cancelling their arrangement on a Tuesday keeps that
  Tuesday's lesson; dropping it requires the per-lesson cancel. This makes the boundary explicit rather than leaving
  "future" to mean whatever the implementation's clock says.
  Late lessons carry the same notice as a per-lesson cancel. All three operations can cancel a lesson inside the
  coach's notice period — "future" excludes only today, so ending an arrangement on Monday evening cancels Tuesday's
  lesson too. Such a lesson may be charged exactly as a late per-lesson cancel would be: at the skater's seat price,
  at the coach's discretion. Lessons beyond the notice period never are. So the confirmation names any lesson inside
  the notice period and states that cancelling it "may incur a late cancellation fee".
  Both restrictions are one-way and irreversible. A client who drops to fortnightly and later wants weekly again has no
  path back — the times in between were released and may be held by someone else by then. A client who wants more
  lessons books another recurrence.




Phase 2: the missed-lesson fee, set per block beside the price, where 0 is the off switch. There is no "I charge a
late fee" checkbox on the coach's profile. See "Late-cancellation and no-show charges" below and
docs/specs/phase-2/missed-lesson-fee.md.
An email is sent to the coach when a client shortens or cancels their reocurring bookings, only inside the notice period. 
The design matches: the email template, the coach's profile ("You get an email when a family cancels inside your
notice period") and the family's cancel pop-up, which says the coach will be told only for a late cancellation.

Coach told about a client cancellation:
When a family cancels, the coach is told — the family already knows.
  Only when the cancellation is inside the coach's notice period, by email and, if opted in, by text. The threshold
  is the coach's notice period, the same one the late-cancellation charge uses, so the product has one definition of
  "late."
  The coach also gets a text when a family cancels late, in MVP. A coach at the rink reads texts, not email.
    Only if the coach has opted in, with "Text me when a family cancels late" on the profile (Profile → Visibility &
      texts; not at sign-up, see Coach Sign Up). It is off until the coach turns it on, because carriers do not
      accept pre-ticked consent. The opt-in confirmation goes once to the coach's phone when SMS cancellation alerts
      are first turned on (see SMS Messages.md).
    One text per cancellation, like every other message here — a family ending a recurrence produces one text, not
      twelve.


Coach Week view: shows the coach the schedule for that week listed by timeslots and shows the unbooked slots with Open and the booked slots with the students name. 
*Design:* held slots show "Held". Past lessons are greyed and can't be cancelled. Each day heading opens the day view
(see C_Coach Day View.md). A time-off day says "Time off" with its name; a special schedule day shows its name.
Month / Week / Day switch, previous and next week, and a Today button.

Coach cancelation:
In week view there will be multiple ways to cancel. 
1) cancel everything that day. (ex sick)
2) cancel the rest of the week (ex emergency came up). *Design: "Cancel rest of week" button.*
3) cancel per lesson (ex forgotten appts). *Design: click a booked lesson.*
*Design: day cancel is the "Cancel day" button under each day.*
A single-lesson cancel asks the coach if they want to release the time slot back for rebooking or keep it unbookable. If coach says to keep the slot unbookable, then the slot becomes a held lesson time: closed to families, with no skater in it. The default/temp schedule is not changed. 
*Design:* the choice is made on the confirmation view: "Release for rebooking" or "Hold — keep closed". A held time
  stays closed to families. Only a single lesson asks release or hold.
**A whole day or the rest of the week is time off.**
  - Cancelling a day, or the rest of the week (from now on), makes those dates a time off named "Cancelled" (see
    C_Coach Time Off.md). There is no release-or-hold question and nothing is held: the times leave the booking page.
    The coach can rename or delete it later like any time off; deleting it reopens the times, but the lessons stay
    cancelled.
  - Inside a special schedule, that schedule's times are switched off on those dates and the rest of it stays. A cancel
    never shows an overlap error.
  - Families get the schedule-change email, which reads as a cancel ("Cancelled: Mia's lesson on …", "Book another
    time") when it only cancels. The "cancelled by the coach" email is for a single lesson.
  - The weekly schedule doesn't change, so the next week is untouched. Lessons that have started are kept.
  - "Cancel rest of week" says the dates it covers and how many booked lessons it cancels.
The rinkside page cancels the same three ways — one lesson, a whole day, or the rest of the week — and nothing in
  between. To cancel a Monday lesson and a Friday lesson, the coach cancels each one on its own.
A shared-lesson invitation that hasn't been answered when the coach cancels the lesson is quietly removed: no record,
  no email. If the family answers later, nothing is written and they see "no longer available".
  *Phase 2:* record it and tell the invited family (docs/specs/phase-2/coach-cancel-ends-invitation.md).
A fourth coach cancel, Cancel for a family blocked for an unpaid balance (Payments banner, after a confirmation; see
  Prevent Booking.md): cancelledBy UNPAID_BALANCE, never charged, cancels every lesson not yet started (later today
  included) and ends their recurring series. The family gets "Lessons cancelled for an unpaid balance", not the
  ordinary coach-cancel email.

For cancelation types 1 & 2, only cancel the lessons that have not happened yet. 
A coach cancelling "everything today" at 2pm does not cancel the 9am lesson that already took
  place. Day and week scopes work from now forward, not backwards.
  "This week" is the Sunday–Saturday week the coach is looking at, from now on. It follows the week view, so the
  button can never cancel a different set of days from the ones on screen.
    Mid-week: on a Wednesday afternoon, it cancels Wednesday's lessons that have not started yet, through Saturday. The
      following Sunday is untouched.
    A future week: viewing a later week cancels all of that week.
    Already started, checked in or marked a no-show: kept.
    The button states the range and count before the preview: "Cancel remaining lessons Wed 14 – Sat 17 (6 lessons)."


A confirmation view will show to the coach on all cancelation actions. This will present any bookings that will get canceled. A message will display to the coach that on accept cancelation emails will be sent to clients with canceled bookings. The coach must accept before any bookings are canceled. 
*Design:* the confirmation view shows the count cancelled, held closed (a single lesson only), and families emailed; that each family gets one
email listing their cancelled lessons with a link to book another time; that repeating lessons in other weeks aren't
affected; and that a cancellation can't be undone. Buttons: Back and "Cancel N lessons". Afterwards the week view shows
a message with the counts, the released times back to Open and held times as Held.
Every cancellation larger than a single lesson shows the affected bookings before anything
  is cancelled, states that accepting will send cancellation emails, and requires the coach to accept. It is the same
  preview-then-accept step the schedule editor uses for schedule changes, and should use the same list.
*The cancellation email:* the lesson is cancelled, not "needs rebooking". The message carries a link to
  the open times if the family wants a different time. The system doesn't guess which other time a family can make: no
  specific times are suggested and nothing is moved for them.
  One message per family per schedule change, listing all their cancelled lessons, not one per lesson.
  *Phase 2 (SMS to families is Phase 2):* the text message states how many lessons were cancelled and the date
  range, and points to the email, because a list of lessons doesn't fit in one 160-character text.
*A booking made between the coach's preview and save (Kim's answer, option B):*
  The save goes ahead without asking the coach. A booking made since the preview that the change cancels is cancelled like the rest.
  In MVP its family gets the ordinary cancellation email.
  *Phase 2:* a separate "just booked" email: "Coach updated their schedule just as you booked. Here are other open times."
  To be reconsidered if feedback supports that this is an issue.


Phase 2: Make different types of emails for cancelation (sick, emergency, vacation, etc) and allow the coach to select type of cancelation. 
Revisit if coaches begin cancelling often enough that clients complain, which would make
  cancellation reasons (the Phase 2 email templates) and coach-side reliability measures worth building.


All cancelations will be tracked showing who canceled, and if possible the time slots that were canceled.
*Does a family see their own cancellation history, or only the email at the time?* In **Phase 2** they see it
  (docs/specs/phase-2/cancellation-history.md). MVP stays email only.

Business decision: there is no rescheduling, the option is to rebook-then-cancel
Moving a lesson is not an operation. The path is rebook, then cancel — in that order. The
  order is the point, not incidental. Booking the new slot before releasing the old one means a client who finds their
  preferred alternative already taken still has their original lesson. Cancel-first risks losing both, and the screens
  should not present it that way. Revisit if clients ask to reschedule as one action: this is a business decision, not a
  technical constraint, and rebook-then-cancel already contains both halves.
Mark this as a phase 2 feature: A coach books on a client's behalf.



Cancelations cannot happen on bookings in the past or happening now. 


Late-cancellation and no-show charges:
A family's own late cancellation, or a no-show, may be charged at the skater's seat price (their share in a shared
lesson), at the coach's discretion. It stays unpaid on the coach's Payments page, and the family's, until the coach
marks it paid or waives it (Family Pay Buttons.md, "Late cancellations"; Coach Payment Section on Dashboard.md). The
missed-lesson fee (`missedLessonFeeMinor`) isn't used for it, and the fee itself stays 0 throughout MVP. Setting a
separate fee is Phase 2 (docs/specs/phase-2/missed-lesson-fee.md).

Why one rule covers both: a no-show and a late cancellation are the same question — a no-show is a cancellation with
  zero notice. Answering them apart produces a loophole that a family finds quickly: if cancelling three hours out
  costs money and simply not appearing does not, the rational move is to stop cancelling. The no-show is strictly the
  cheaper option, and it is also the one that costs the coach most — they travelled to the rink and waited. So both
  may be charged under one rule, and the two must not be separated later: any future change to one that is not
  applied to the other re-opens the loophole.
  BladeBook never moves money. The charge is a line the coach settles by hand, like any unpaid lesson.

Who may be charged: only the family's own late cancellation — from any screen — and a no-show.
  A late cancellation is one the family made (cancelledBy = CLIENT) inside the coach's notice period.
  | Cancellation | Charged? |
  |---|---|
  | Per-lesson cancel in My Bookings | If late, at the coach's discretion |
  | Recurrence management — end date earlier, reduce frequency, cancel all future | Only the lessons that are late — in practice at most the next one or two |
  | A staying family's "Cancel, no charge" on a shared lesson the other skater left | Never |
  | Coach cancels a lesson, day or week, from the website or the rinkside app | Never |
  | Cancel for a family blocked for an unpaid balance | Never |
  | Schedule change | Never |
  | No-show | At the coach's discretion — it is the client's booking, and it keeps it |
  Coach and schedule-change cancellations are never charged. The coach made the decision; billing the family would be
  charging them for the coach's cancellation. A family's cancellation made with enough notice is never owed, in any
  phase.
  Which screen the client used does not matter. A late cancellation is owed the same whichever button made it, so a
  client cannot drop tomorrow's lesson free by ending the arrangement instead of using the per-lesson cancel.
  Recurrence management must say so before the client accepts. It is a bulk action, so a charge on it must not arrive
  as a surprise. When any lesson it would cancel is inside the coach's notice period, its confirmation names that
  lesson and states that cancelling it "may incur a late cancellation fee" (see Client recurrence management above).
  Shared lessons: a skater who cancels late or doesn't show may be charged their share of the lesson price. The skater
  who stays isn't charged, keeps their share of the price, and isn't asked anything.

What the family is told: "may incur a late cancellation fee", on the per-lesson cancel and on recurrence
  management's confirmation alike, because charging is the coach's choice. The booking page shows no fee. Whether
  either message becomes a definite "will incur" with an amount is decided with the Phase 2 fee (Open-Pending.md §3).

The notice period (the threshold) is a coach-level policy ("I need a day's notice"), set on the coach profile, not per
  block. It is 24 hours for every coach in MVP; editing it is Phase 2 (docs/specs/phase-2/notice-period-editing.md).
  Each lesson carries the notice period it was booked under. Whether a change to the notice period reaches lessons
  already booked is undecided (docs/Open-Pending.md). A change to a block's missed-lesson fee follows the price-change
  rules (Re-pricing Booked Lessons.md).

The missed-lesson fee (Phase 2):
  The amount is set per block, in the schedule builder, beside the block's price. A 30-minute lesson and a 90-minute
    lesson do not warrant the same fee, and putting it anywhere else would mean a second screen for a number that
    belongs beside the price already there.
  A fee of 0 means no fee. The amount is its own off switch, per block, so a profile checkbox is not needed.
  It is one fee for a lesson missed by a no-show or by a cancellation inside the notice period.
  Because the amount is on the booking, the client would see it when they book, at the point of commitment. A fee
    disclosed before the commitment is a materially different thing from one asserted afterwards, and this is the
    main practical gain from putting the amount on the block.

No-shows and late cancellations on the coach's payment page:
  A recorded no-show stays unpaid until the coach marks it paid or waived. Nothing settles it automatically: it stays
    on the payment dashboard and is picked up by the weekly unpaid-lessons reminder to the coach. An automatic settle
    for a zero fee was considered and deferred; revisit with the Phase 2 fee.
  The dashboard shows a no-show at what that skater owes (their share; the full price unless the lesson is shared),
    labelled as a no-show. The no-show label tells the coach what they are looking at before they decide to mark it
    paid or waive it. The weekly reminder lists it the same way. (See also Coach Payment Section on Dashboard.md.)
  A late cancellation shows there too, unpaid at the skater's seat price, with Mark paid and Waive. A cancellation made
    in time never appears on Payments.
  The coach can waive any unpaid lesson ("mark as waived", Coach Payment Section on Dashboard.md).

Open and revisit:
  Phase 2: what the missed-lesson fee is charged against when it differs from the seat price — whether it replaces
    the seat price or is added to it. The outstanding view and the payment reminder must then state which it is.
    Cosmetic, but it is client-facing money and should be written down before it is built
    (docs/specs/phase-2/missed-lesson-fee.md, open question 1).
  Splitting the no-show and late-cancellation amounts stays possible if a coach ever asks.
  The notice period's unit and bounds. Nothing says whether a coach may set 0, or 168 hours, or only a short list of
    sensible values.
  Revisit if waived charges outnumber collected ones. That would mean coaches aren't willing to enforce the charge,
    and the amount is the thing to revisit rather than the mechanism.
