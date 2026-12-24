Prevent Booking
(Each decision below is in its final form; replaced ones are removed, so some numbers are skipped.)

What the owner asked for:
  A way to prevent booking.

Related, already decided (read before changing anything here):
  Only accepted skaters can book (ADR-MASTER §5); a skater who stops being bookable while the family has the page open
    is handled in Bookings:.
  Removing a skater from the coach (docs/specs/phase-2/removing-a-skater.md).
  Rink registration number expiry: nothing happens when a number lapses in MVP (Client Sign Up, "Registration
    number").

Decisions:
  1. Booking is stopped automatically when a family's unpaid lessons pass a limit. Not a hand-set block, not a
     coach-wide pause.
  2. When a family is blocked, the coach chooses whether their already-booked lessons (including recurring
     series) are kept or cancelled.
  3. The limit: any line owed to the coach still unpaid the coach's blocking days after the lesson ends blocks
     booking (decisions 15, 22).
  4. The whole family is blocked, with that coach only. Their booking with other coaches is unaffected.
  5. The coach has an on/off switch for it, on by default, asked at sign-up whether or not the late-payment fee
     is on, and changeable on the profile (decision 22). Turning it on needs the coach's acknowledgement
     (decision 47).
  6. Only the coach's marking, paid or waived, lifts the block (decision 30). A family's "reported as paid"
     (Family Pay Buttons.md) does not.
  7. What counts toward the balance: owed lessons (attended, unpaid), no-shows and charged late cancellations,
     and late-payment fees (Late-Payment Fee.md). Pending lessons (past, no attendance recorded) don't count.
  8. MVP, not Phase 2. (Pulls work into the Minimum Viable Product: it needs a plan entry, and an ADR-MASTER entry for its code and
     data-model parts only.)
  9. When a family becomes blocked, the coach is asked to keep or cancel their upcoming lessons in two places: an
     email naming the family and their upcoming lessons, and a banner on the Payments page, which stays until the
     coach answers.
  10. A blocked family trying to book sees a short message that booking is paused and a button to the Payments
      page showing what's owed (wording: decision 21).
  11. If the coach never answers the keep-or-cancel question, the family's upcoming lessons are kept. Nothing is
      cancelled without the coach saying so; the banner stays until they answer.
  14. Turning the block switch off doesn't lift blocks already in force: those families stay blocked until their
      overdue balance is $0 (decision 30). Only new blocks stop.
  15. The time counts from the lesson's end, as for the fee (Late-Payment Fee.md, decision 19).
  17. If the coach keeps a blocked family's lessons, their recurring series stay booked as normal.
      Only new bookings are stopped.
  18. The family's message doesn't show the amount owed: it says booking with the coach is paused until the
      balance is paid, with a button to Payments (wording: decision 21).
  19. No email to the family when the block starts. The payment-reminder email warns in advance that, if the
      lesson is still unpaid by a given date, a late-payment fee is added and booking with the coach pauses.
  20. Once the coach can book for a family (Phase 2, coach-books-for-family.md), they can book for a blocked
      family, after a warning that names what the family owes and asks them to confirm.
  21. Wording, the blocked family's message: "Booking with Dana is paused until your balance is paid." with a
      Go to Payments button. (The coach's name filled in.)
  22. Blocking and the late-payment fee are separate settings. Blocking has its own switch, on by default, asked at sign-up and changeable on the profile. It has its
      own number of days, preset to 1 day, which the coach can change. If both blocking and the late-payment fee
      are on, they must use the same number of days, so their times never differ.
  23. With both on, sign-up and the profile show one shared days field for both. Turning either off leaves only the
      other's days field, keeping the number (decision 26).
  24. Wording when blocking is on and the late-payment fee is off:
      booking page: decision 28.
      reminder email: "If this is still unpaid on Tue, Dec 15, booking with Dana will pause until it's paid."
      (When both are on, Late-Payment Fee.md decisions 21 and 22 apply; when only the fee is on, its decision 24.)
  25. An unpaid late-payment fee counts toward the blocking balance as part of its lesson's amount (decision 7;
      Late-Payment Fee.md, decision 27).
  26. A switched-off setting has no days (and a switched-off late-payment fee no amount). Turning one off while
      both are on leaves only the other's days field, keeping the number. Switching back on:
      the block, with the fee on: the shared field shows the fee's days.
      the block, with the fee off: its days start at the preset 1 day (decision 22).
      the fee: its amount starts blank; its days follow the block's if the block is on, otherwise start blank.
  27. A block starts at the same 2am Central Time run as the late-payment fee (Late-Payment Fee.md, decisions 32
      and 41), not to the minute. Attendance recorded late on a lesson already past its days blocks at once, as it
      adds the fee at once (Late-Payment Fee.md, decision 35).
  28. Booking-page wording when blocking is on and the late-payment fee is off:
      "Unpaid balances will pause booking with Dana." Every family sees it, so it mustn't read as if they were
      already blocked; that is decision 21's message.
  29. When the coach chooses Cancel for a blocked family, the family is sent a cancellation email for the
      cancelled lessons:
      - Its own email, not the ordinary "cancellation from coach" one: it names the reason, an unpaid balance
        (wording: decision 42).
      - One email per family, listing every cancelled lesson's date and time.
      - Its button goes to the family website's Payments page, not to booking, since the family can't book
        while blocked.
      - The coach is sent nothing; they made the choice on screen.
  Answers to the spec's open questions (docs/specs/mvp/prevent-booking.md):
  30. The block lifts when the family's overdue balance with the coach is $0: every overdue line decision 7 counts
      is paid or waived (decision 37). A waived line isn't owed, so waiving counts toward it. Only the coach's
      marking lifts it, never the family's report (decision 6).
  32. If the block lifts before the coach answers the keep-or-cancel question, the Payments banner goes away.
  33. A family blocked again later is a new block: the coach is asked keep-or-cancel again, every time.
  34. Shared lessons: when a family books a shared lesson inviting a skater whose family is blocked with that
      coach, the booking is refused, and the inviting family sees a general message that gives nothing away:
      "Problem with booking for Mia R. Please have them reach out to Coach Dana." (the skater's display name and
      the coach's first name filled in).
  35. No dated warning email for no-shows and late cancellations in the MVP is fine: the booking page warns.
  36. The block is enforced when a booking is written, not only on the page: a marker on the family's student
      records with the coach, checked inside every booking transaction.
      Details: docs/adr/ADR-MASTER.md §12. The share-check
      answers a blocked invited skater with decision 34's message as soon as the code is entered.
  37. Only overdue lines count toward the $0 that lifts a block. A line not yet past the
      coach's days, such as last night's lesson, doesn't keep a family blocked; it can block them again later
      only if it becomes overdue.
  38. The coach's booking-paused email goes to their businessEmail if it's set, otherwise to their login email.
  39. Undo on the payment that brought the overdue balance to $0 brings the block back at once, not at the next
      run, as Undo sets everything back to how it was (Late-Payment Fee.md, decision 39).
  40. What Cancel does:
      - The lessons are recorded with a new cancelledBy, UNPAID_BALANCE: not the coach's ordinary cancellation.
        They are never charged.
      - It ends the family's recurring series with the coach, by cancelling every future lesson in them.
      - It cancels every lesson not yet started, a lesson later the same day included (unlike a family
        cancelling their own series, which leaves today's lesson; see cancelation.md).
      - The coach is asked to confirm first, and told it can't be undone.
  41. A block brought back by Undo (decision 39) keeps the coach's earlier keep-or-cancel answer: the coach isn't
      asked again. Decision 33 still holds for a new block. If the earlier answer was Cancel,
      the coach is told the cancelled lessons can't be brought back and to reach out to the family about
      rebooking. They're told this twice: when their payment or waive lifts the block, and again
      when Undo brings it back (wording in decision 42).
  42. Wording, the coach's side and the family's cancellation email (the family's and skaters' names, dates and counts filled in). Recurring lessons are spoken of generally, never
      by skater or "weekly series".
      Booking-paused email (decision 9), to the coach:
        Subject: "Rossi family: booking paused for an unpaid balance"
        "The Rossi family has a balance more than 1 day overdue, so they can't book new lessons with you until
        it's paid.
        They still have these lessons booked:
        - Thu, Dec 17, 5:00 PM — Mia R. (weekly until Dec 24)
        Do you want to keep these lessons or cancel them? If you don't choose, they stay booked."
        Only when a lesson is shared, before the question:
        "1 of these lessons is shared with another skater. Cancelling changes that lesson for the other family,
        and we'll tell them about any change in its price."
        Button: "Choose on Payments". No amount shown.
      Payments banner (decision 9):
        "Rossi family: booking paused for an unpaid balance. Keep or cancel their 2 upcoming lessons?"
        Buttons: "Keep lessons" and "Cancel lessons".
      Cancel's confirmation (decision 40):
        "Cancel the Rossi family's lessons?
        This cancels all their upcoming lessons with you, including any later today. Any recurring lessons will
        end and need to be booked again. They won't be charged, and they'll get an email saying why.
        This can't be undone."
        Only when a lesson is shared, added before "This can't be undone.":
        "1 of these lessons is shared with another skater. Cancelling changes that lesson for the other family,
        and we'll tell them about any change in its price."
        Buttons: "Cancel lessons" and "Go back".
      After a Cancel answer, when the coach's payment or waive lifts the block (decision 41):
        "The Rossi family can book again. The lessons you cancelled can't be brought back. Any recurring lessons
        will need to be booked again."
      After a Cancel answer, when Undo brings the block back (decision 41):
        "The Rossi family's booking is paused again. Undo doesn't bring back the lessons you cancelled. Any
        recurring lessons will need to be booked again."
      Lessons cancelled for an unpaid balance (decision 29), to the family:
        Subject: "Your lessons with Dana have been cancelled" (the reason stays out of the subject, so an inbox
        preview doesn't show it)
        "Dana has cancelled your upcoming lessons because of an unpaid balance:
        - Thu, Dec 17, 5:00 PM — Mia R.
        - Thu, Dec 24, 5:00 PM — Mia R.
        Any recurring lessons have ended and will need to be booked again. You won't be charged for these
        cancellations.
        Once your balance is paid, you can book with Dana again."
        Button: "Go to Payments". No amount shown (as decision 18).
  43. Undo brings a block back only when it's Undo on the payment or waive that lifted it (decision 39). Undo on
      any other line leaves it to the next 2am run, which treats it as a new block and asks keep-or-cancel
      again (decision 33).
  44. If the 2am run lifts a block on its own (catching up on a payment the coach marked moments before), no
      "lessons can't be brought back" note is shown, and no Undo brings that block back.
  45. Cancel and shared lessons: the blocked skater leaves the lesson under the ordinary leave rules (ADR-MASTER §8,
      "Leaving"). Outside the notice period, the other skater's lesson becomes private at the full price and their
      family gets the "now private: keep or cancel" email. Inside the notice period, the other skater keeps their
      share, and the blocked skater's share isn't charged to anyone: the coach absorbs it.
      The coach is told before choosing: the booking-paused email and Cancel's confirmation say when any of the
      lessons is shared (decision 42), and the coach has already acknowledged the cost when turning blocking on
      (decision 47).
  46. When attendance recorded late blocks a family at once (decision 27), the Payments banner shows at once and
      the coach's booking-paused email goes at the next 2am run.
  47. Blocking can't be turned on until the coach acknowledges what cancelling a shared lesson costs them
      (decision 45). Wherever the switch is on (sign-up, where it starts on, and the profile), a box under it
      must be ticked before the coach can continue or save; turning blocking off instead is always allowed. The
      box starts unticked and is asked again every time blocking is turned back on. Wording:
        "I understand that if I cancel a blocked family's shared lesson inside the notice period, neither family
        pays that skater's share of it."
      Until it's ticked: "Tick the box to turn on booking pauses, or turn them off."
      The server refuses to turn blocking on without it and records when it was given (ADR-MASTER §4).
  48. A blocked family with no upcoming lessons with the coach: the coach is shown and sent nothing, no banner and no
      email, since there is nothing to keep or cancel. The family is still blocked.
  49. Once a blocked family has reported their overdue lessons paid (Family Pay Buttons.md), their message reads
      "Waiting for Dana to confirm your payment." in place of decision 21's, still with Go to Payments. The block
      itself stays until the coach confirms (decision 6). While any overdue lesson isn't reported, decision 21's
      message stays.
  50. The coach's booking-paused email has one line per weekly series, not one per date: its next date, and the date
      it runs until. Lessons that don't repeat have a line each. The family's cancellation email still lists every
      cancelled lesson (decision 29).
  51. A blocked family can't accept an invitation to a shared lesson with that coach, even one sent before the block:
      accepting takes on a new lesson. They see decision 21's message with its Go to Payments button, and can still
      decline.
  52. A skater the coach approves while their family is blocked with that coach is blocked from the approval, with the
      coach's earlier keep-or-cancel answer, so there's no gap until the next run and the coach isn't asked again.

Who or what is stopped from booking:
  Every skater in the family, with the coach they owe (decision 4).

What turns it on:
  A line owed to that coach still unpaid the coach's blocking days after the lesson ends (decisions 3, 22).

What it stops, and what it leaves alone (new bookings, existing bookings, recurring series):
  New bookings with that coach are stopped. Upcoming lessons and series are kept or cancelled as the coach chooses
  (decision 2).

What the family sees:
  "Booking with Dana is paused until your balance is paid." with a Go to Payments button (decisions 10, 21), or
  "Waiting for Dana to confirm your payment." once they've reported it paid (decision 49). A
  shared booking inviting a blocked skater gets a general message (decision 34).

What the coach sees, and how it's lifted:
  An email and a Payments banner asking keep or cancel (decisions 9, 42); Cancel is decision 40. Lifted when the
  coach's marking, paid or waived, brings the overdue balance to $0 (decisions 6, 30, 37); Undo brings it back
  with the earlier answer (decisions 39, 41).

Phase:
  MVP (decision 8).

Open:
  (none)
