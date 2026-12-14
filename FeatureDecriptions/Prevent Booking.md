Prevent Booking
(Started 2026-12-14 by the owner. Being worked out by interview; nothing below is decided until it says so.)

What the owner asked for, 2026-12-14:
  A way to prevent booking.

Related, already decided (read before changing anything here):
  Only accepted skaters can book (ADR-033); a skater who stops being bookable while the family has the page open
    is handled in Bookings:.
  Removing a skater from the coach (docs/specs/phase-2/removing-a-skater.md).
  Rink registration number expiry: settled 2026-10-16 (Kim), docs/Open-Pending.md.

Decided by the owner, 2026-12-14:
  1. Booking is stopped automatically when a family's unpaid lessons pass a limit. Not a hand-set block, not a
     coach-wide pause.
  2. When a family is blocked, the coach chooses whether their already-booked lessons (including recurring
     series) are kept or cancelled.
  3. The limit: any outstanding balance owed to the coach that is more than 24 hours old blocks booking.
     (Changed by decision 12, then by decision 22: the time is the coach's own blocking days.)
  4. The whole family is blocked, with that coach only. Their booking with other coaches is unaffected.
  5. The coach has an on/off switch for it, on by default, at sign-up and on the profile beside the late-payment
     fee. (Refined by decision 16, which decision 22 replaced: the switch is shown and asked at sign-up whether
     or not the fee is on.)
  6. Only the coach confirming payment lifts the block. A family's "reported as paid" (Family Pay Buttons.md)
     does not.
  7. What counts toward the balance: owed lessons (attended, unpaid), no-shows and charged late cancellations,
     and late-payment fees (Late-Payment Fee.md). Pending lessons (past, no attendance recorded) don't count.
  8. MVP, not Phase 2. (Pulls work into the Minimum Viable Product: it needs a plan entry, and an ADR for its code and data-model
     parts only.)
  9. When a family becomes blocked, the coach is asked to keep or cancel their upcoming lessons in two places: an
     email naming the family and their upcoming lessons, and a banner on the Payments page, which stays until the
     coach answers.
  10. A blocked family trying to book sees a short message that booking is closed and a button to the Payments page
      showing what's owed.
  11. If the coach never answers the keep-or-cancel question, the family's upcoming lessons are kept. Nothing is
      cancelled without the coach saying so; the banner stays until they answer.
  12. The time isn't a fixed 24 hours: it's the same number of days the coach sets for the late-payment fee
      (Late-Payment Fee.md, decision 18). One setting drives both. (Replaced by decision 22.)
  13. The block can only be on while the late-payment fee is on, since it has no days of its own. (Replaced by
      decision 22.)
  14. Turning the block switch off doesn't lift blocks already in force: those families stay blocked until the
      coach confirms payment. Only new blocks stop.
  15. The time counts from the lesson's end, as for the fee (Late-Payment Fee.md, decision 19).
  16. The two switches together: the block switch appears only once the late-payment fee is on, and starts on
      (decision 5). Turning the fee off turns the block off too; blocks already in force stay (decision 14).
      (Replaced by decision 22.)
  17. If the coach keeps a blocked family's lessons, their recurring series carry on adding lessons as normal.
      Only new bookings are stopped.
  18. The family's message doesn't show the amount owed: it says booking with the coach is paused until the
      balance is paid, with the Pay button (wording not fixed).
  19. No email to the family when the block starts. The payment-reminder email warns in advance that, if the
      lesson is still unpaid by a given date, a late-payment fee is added and booking with the coach pauses.
  20. Once the coach can book for a family (Phase 2, coach-books-for-family.md), they can book for a blocked
      family, after a warning that names what the family owes and asks them to confirm.
  21. Wording, the blocked family's message: "Booking with Dana is paused until your balance is paid." with a
      Go to Payments button. (The coach's name filled in.)
  22. Blocking and the late-payment fee are separate settings (owner, 2026-12-14, replacing decisions 12, 13 and
      16). Blocking has its own switch, on by default, asked at sign-up and changeable on the profile. It has its
      own number of days, preset to 1 day, which the coach can change. If both blocking and the late-payment fee
      are on, they must use the same number of days, so their times never differ.
  23. With both on, sign-up and the profile show one shared days field for both. Turning either off splits it back
      into two, each keeping the shared value. (Changed by decision 26: a switched-off setting has no days.)
  24. Wording when blocking is on and the late-payment fee is off:
      booking page: "Booking with Dana pauses for lessons unpaid 1 day after they end." (Changed by decision 28.)
      reminder email: "If this is still unpaid on Tue, Dec 15, booking with Dana will pause until it's paid."
      (When both are on, Late-Payment Fee.md decisions 21 and 22 apply; when only the fee is on, its decision 24.)
  25. Decision 7 stands after the split: an unpaid late-payment fee counts toward the blocking balance like any
      other unpaid line. (Since Late-Payment Fee.md decision 27 the fee is part of its lesson's amount, so it
      counts with its lesson rather than as a line of its own.)
  27. A block starts at the same 2am Central Time run as the late-payment fee (Late-Payment Fee.md, decisions 32
      and 41), not to the minute. Attendance recorded late on a lesson already past its days blocks at once, as it
      adds the fee at once (Late-Payment Fee.md, decision 35).
  28. Booking-page wording when blocking is on and the late-payment fee is off, replacing decision 24's:
      "Unpaid balances will pause booking with Dana." (owner, 2026-12-14; first "Booking with Dana is paused until
      your balance is paid", changed the same day because every family sees it, and that line read as if they
      were already blocked; it is decision 21's blocked message).
  29. When the coach chooses Cancel for a blocked family, the family is sent a cancellation email for the
      cancelled lessons (owner, 2026-12-14). Decided the same day:
      - Its own email, not the ordinary "cancellation from coach" one: it names the reason, an unpaid balance
        (wording not fixed).
      - One email per family, listing every cancelled lesson's date and time.
      - Its button goes to the family website's Payments page, not to booking, since the family can't book
        while blocked.
      - The coach is sent nothing; they made the choice on screen.
  Answers to the spec's open questions (owner, 2026-12-14; docs/specs/mvp/prevent-booking.md):
  30. The block lifts when the family's balance with the coach is $0: everything decision 7 counts is paid or
      waived. (Narrowed by decision 37: only overdue lines count.) A waived line isn't owed, so waiving counts toward it. (Read with decision 6: only the coach's
      marking lifts it, never the family's report.)
  31. What Cancel does (coach cancellation or not, how far ahead, recurring series) is being decided in a
      separate session. On hold until then. (Settled by decision 40.)
  32. If the block lifts before the coach answers the keep-or-cancel question, the Payments banner goes away.
  33. A family blocked again later is a new block: the coach is asked keep-or-cancel again, every time.
  34. Shared lessons: when a family books a shared lesson inviting a skater whose family is blocked with that
      coach, the booking is refused, and the inviting family sees a general message that gives nothing away:
      "Problem with booking for Mia R. Please have them reach out to Coach Dana." (the skater's display name and
      the coach's first name filled in).
  35. No dated warning email for no-shows and late cancellations in the MVP is fine: the booking page warns.
  36. The block is enforced when a booking is written, not only on the page: a marker on the family's student
      records with the coach, checked inside every booking transaction, as Claude suggested (owner, 2026-12-14).
      Details: docs/adr/ADR-035-late-payment-fee-and-booking-block.md, decisions 4 and 5. The share-check
      answers a blocked invited skater with decision 34's message as soon as the code is entered.
  37. Only overdue lines count toward the $0 that lifts a block (owner, 2026-12-14). A line not yet past the
      coach's days, such as last night's lesson, doesn't keep a family blocked; it can block them again later
      only if it becomes overdue.
  38. The coach's keep-or-cancel email goes to their businessEmail if it's set, otherwise to their login email
      (owner, 2026-12-14).
  39. Undo on the payment that brought the overdue balance to $0 brings the block back at once, not at the next
      run (owner, 2026-12-14), as Undo sets everything back to how it was (Late-Payment Fee.md, decision 39).
  40. What Cancel does (owner, 2026-12-14, settling decision 31):
      - The lessons are recorded with a new cancelledBy, UNPAID_BALANCE: not the coach's ordinary cancellation.
        They are never charged.
      - It ends the family's recurring series with the coach, not only their booked lessons.
      - It cancels every lesson not yet started, a lesson later the same day included (unlike a family
        cancelling their own series, which leaves today's lesson, ADR-009 d4).
      - The coach is asked to confirm first, and told it can't be undone.
  41. A block brought back by Undo (decision 39) keeps the coach's earlier keep-or-cancel answer: the coach isn't
      asked again (owner, 2026-12-14). Decision 33 still holds for a new block. If the earlier answer was Cancel,
      the coach is told the cancelled lessons can't be brought back and to reach out to the family about
      rebooking. They're told this twice: when their payment or waive lifts the block, and again
      when Undo brings it back (wording in decision 42).
  42. Wording, the coach's side and the family's cancellation email (owner, 2026-12-14, as Claude suggested; the
      family's and skaters' names, dates and counts filled in). Recurring lessons are spoken of generally, never
      by skater or "weekly series".
      Keep-or-cancel email (decision 9), to the coach:
        Subject: "Rossi family: booking paused for an unpaid balance"
        "The Rossi family has a balance more than 1 day overdue, so they can't book new lessons with you until
        it's paid.
        They still have these lessons booked:
        - Thu, Dec 17, 5:00 PM — Mia R. (weekly)
        - Thu, Dec 24, 5:00 PM — Mia R. (weekly)
        Do you want to keep these lessons or cancel them? If you don't choose, they stay booked."
        Button: "Choose on Payments". No amount shown.
      Payments banner (decision 9):
        "Rossi family: booking paused for an unpaid balance. Keep or cancel their 2 upcoming lessons?"
        Buttons: "Keep lessons" and "Cancel lessons".
      Cancel's confirmation (decision 40):
        "Cancel the Rossi family's lessons?
        This cancels all their upcoming lessons with you, including any later today. Any recurring lessons will
        end and need to be booked again. They won't be charged, and they'll get an email saying why.
        This can't be undone."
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
  26. A switched-off setting has no days (and a switched-off late-payment fee no amount). Turning one off while
      both are on leaves only the other's days field, keeping the number. Switching back on:
      the block, with the fee on: the shared field shows the fee's days.
      the block, with the fee off: its days start at the preset 1 day (decision 22).
      the fee: its amount starts blank; its days follow the block's if the block is on, otherwise start blank.

Who or what is stopped from booking:
  Every skater in the family, with the coach they owe (decision 4).

What turns it on:
  An outstanding balance to that coach older than the coach's blocking days (decisions 3, 22).

What it stops, and what it leaves alone (new bookings, existing bookings, recurring series):
  New bookings with that coach are stopped. Upcoming lessons and series are kept or cancelled as the coach chooses
  (decision 2).

What the family sees:
  A booking-closed message and a button to Payments (decision 10).

What the coach sees, and how it's lifted:
  An email and a Payments banner asking keep or cancel (decision 9). Lifted only when the coach confirms payment
  (decision 6).

Phase:
  MVP (decision 8).

Open:
  (none)
