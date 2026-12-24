SMS Messages
(The message wording. The length limit, character set, tests and opt-out handling are technical rules and stay in
ADR-MASTER §13.)

Every text message (SMS, short message service) is one short message of at most 160 plain characters. A text
only says what happened and points to the email; the email is the full record and every family always gets it.
A text never includes anything the coach typed, such as payment instructions.

What is sent in MVP:
  All texts to families are Phase 2 (docs/specs/phase-2/family-sms.md): the day-of reminder, the payment
  reminder, the cancellation digest, shared-lesson invitation texts and the price-change texts. In MVP every
  family gets email only, and the family's "texts on" choice and its opt-in confirmation wait for Phase 2.
  The one text in MVP is the coach's own late-cancellation text (below). The opt-in confirmation goes once to the
  coach's phone when SMS cancellation alerts are first turned on.

Prefix:
  Every text to a family opens with "<Coach name> via BladeBook:" rather
  than "BladeBook:". A family knows their coach, not the software, so the message leads with the coach.
  The name is the coach's first and last name. A long name is shortened (the limit is in ADR-MASTER §13).

Texts to families (Phase 2):
    Day-of reminder:      <coach> via BladeBook: <student> has a lesson today at <time>.
    Payment reminder:     <coach> via BladeBook: $<amount> due for <student>'s lesson on <date>. See email to pay.
    Cancellation digest:  <coach> via BladeBook: <n> of your lessons <from>-<to> were cancelled by your coach. See email.
  The payment reminder text states the amount and points at the email; the payment instructions are only in
  the email. A family who turned texts on and doesn't read email won't see the instructions.

  Price changes: texts are needed for a price increase, a decrease ("good news") and a batch mixing price changes
  with cancellations (Re-pricing Booked Lessons.md). Each points to the email. Wording not yet written.

Text to the coach — a family cancelled late (MVP):
  The coach can opt in to a text when a family cancels inside the coach's notice period (cancelation.md, "Coach
  told about a client cancellation").
  It goes to the coach, so it opens "BladeBook:", not "<Coach name> via BladeBook:":
    BladeBook: <student> cancelled <day> <date> <time>. See email.
  When one cancellation covers several lessons:
    <student> cancelled <n> lessons from <date>. See email.
  When the coach has switched the "A family cancelled late" email off (C_Coach Profile.md, "Emails you get"), the
  text is still sent and both versions end "See Payments." in place of "See email.", since the late cancellation
  is listed on the Payments page.

Opt-in confirmation:
  The opt-in confirmation goes once to the coach's phone when SMS cancellation alerts are first turned on. It
  carries the legal wording — who is sending, how often, that message and data rates may apply, and how to reply
  HELP or STOP — so the other texts don't have to. It is the one text allowed to run to two parts.
  It goes to the coach, so it opens "BladeBook:":
    BladeBook: You are subscribed to lesson alerts. Msg frequency
    varies. Msg & data rates may apply. Reply HELP for help, STOP to cancel.
    Terms: <termsUrl> Privacy: <privacyUrl>
