Coach Profile
(Written 2026-10-12 from the Harbor design: design/harbor/coach/static/profile-details.html,
 profile-email.html, profile-visibility.html, profile-payments.html and profile-account.html)

How families see and reach the coach, and how the coach signs in. Five tabs, each with its own Save
button (Account has Log out instead). Coach Dashboard on website.md has the original short description.

Details:
  First name and last name: shown on the booking page and in every email families get.
  Phone: required; it can't be saved blank (owner, 2026-12-03). Families see it only if it's switched on under Visibility.
  Time zone: used for lesson times ~~and the daily report~~ *and the coach's emails (the daily report is Phase 2, owner 2026-11-11)*.
  Profile photo (optional): JPG or PNG, up to 2 MB, with Upload, Change and Remove. Families see it after
    they enter the coach code. *Profile photo is Phase 2 (ADR-016 d5); MVP shows initials.*
    *Decided by the owner 2026-10-05:* where a photo would appear, including the family's code-entry screen, MVP shows
    the coach's initials in a circle. *(from ADR-016, amendment 2026-10-05 and decision 5, moved 2026-11-08)*
  Currency: read-only (USD or CAD). Every lesson is priced in it. Changing currency comes in Phase 2.
  Coach code: shown with Copy and "Rotate code". Rotating asks for confirmation, then gives the coach a new
    code (8 random characters, e.g. 7K2Q-M9XT; it never expires on its own, ADR-002). The old code stops working for new sign-ups; families already signed up aren't affected.
    The code is displayed on the coach website for the coach to hand out. *(from ADR-002 decision 2a, moved 2026-11-08)*

Business email:
  The reply address on every automatic email. Families' replies go here.
  A list of the coach's addresses; the coach picks one. The login email is always on the list.
  "Use a new address": a new address gets a confirmation link and can't be picked until it's confirmed,
    so a typo can't send every family's replies to a stranger. Families keep seeing the current address
    until then.
  *Decided by the owner 2026-11-12:* the link works once and lasts 3 days. Resend sends a new link and the old one stops
    working. The coach signs in to confirm. (ADR-016, amendment 2026-11-12)
  Any address except the current one and the login email can be removed.
  *Built 2026-11-16 (Batch 14; settled while building, owner may override):* an address waiting for its link shows when
    the link stops working, with "Resend link" (where the design's demo has "I've clicked the link") and "Remove". Up to
    10 addresses besides the login email. *Decided 2026-11-16 by the owner (G-41):* a confirmed address becomes the business
    email the moment it's confirmed, as ADR-MASTER section 4 and architecture.md section 6.13 say; the design's "choose it
    and Save" after confirming is superseded. The address it replaces stays on the list and can be chosen again.
  *Decided by the owner 2026-10-13 (Harbor design):* on the profile, the coach keeps a list of addresses and picks one.
    "Use a new address" sends a link, and the address can't be picked until it's confirmed. Any address except the
    current one and the login email can be removed. *(from ADR-016, amendment 2026-10-13, moved 2026-11-08)*
  *2026-11-06 (owner):* changing the address on the profile is unchanged by the sign-up rule in Coach Sign Up: the
    current confirmed address stays in use until the new one is confirmed. *(from ADR-016, amendment 2026-11-06)*

Visibility & texts:
  What families can see, each with a switch: phone number, email address. Payment types are switched on
    one by one under Payments (ADR-016 d7, 2026-10-12).
  Only families the coach has approved see these, never someone who has only entered the coach code.
  Where, when switched on: a coach card on the client website's home page and at the top of the booking page, and
    the footer of client emails. Never in a text, and not on the rinkside app, which is the coach's own.
    *(from ADR-016 decision 7a, decided by the owner 2026-09-30, moved 2026-11-08)*
  Payment instructions always appear in payment reminder emails, and replies always reach the business
    email, whichever switches are on.
  *2026-11-12 (owner):* the Payment types line lists each type switched on with its handle exactly as saved
    (prefix shown once, e.g. "PayPal paypal.me/dana"), then a full stop, then "Each has its own switch under Payments."
  "Text me when a family cancels late": an SMS to the coach's phone, with an example message. The coach gets an
    email when a family cancels inside the notice period (ADR-009 d9); the text is extra.

Payments:
  How families pay you: free text, always included in payment reminders. BladeBook doesn't take payments.
  Payment types, each with its own on/off switch: Cash, Cash App, Venmo and PayPal. All off by default.
    (ADR-016 d7, 2026-10-12)
    Cash App, Venmo and PayPal each need their handle filled in before they can be switched on.
    A type switched on is a "how the client paid" option on the Payments page
      (see Coach Payment Section on Dashboard.md) and is shown to approved families.
    Switching a type off keeps its handle. Switching Cash App, Venmo or PayPal back on shows the kept
      handle and asks the coach to verify it's still correct. Cash switches straight back on.
    Past lessons keep how they were paid.
  *Decided by the owner 2026-10-12:* Cash is a fourth payment type, a yes/no the coach sets at sign-up or on the
    profile. Cash has no handle, so it's a switch rather than a field. *(from ADR-016, amendment 2026-10-12)*
  *Decided by the owner 2026-10-12, later:* one switch per payment type. Cash, Cash App, Venmo and PayPal each have
    their own on/off switch, set at sign-up and changed any time on the profile, all off by default. A type that has a
    handle needs it filled in before it can be switched on. A type switched on is a how-paid option and is shown to
    the coach's confirmed families wherever payment details are shown. Switching a type off removes it from both.
    This replaces "Show my payment handles". Example: a coach who signs up with Cash and Venmo, then adds PayPal and
    drops Venmo, switches PayPal on and Venmo off on the profile. Switching a type off keeps its handle, so switching
    it back on needs no retyping. Switching Cash App, Venmo or PayPal back on asks the coach to verify that the kept
    handle is still correct before it takes effect. Cash has no handle, so it switches straight back on.
    *(from ADR-016, amendment 2026-10-12, later, moved 2026-11-08)*
  *Decided by the owner 2026-11-12:* a warning sits above Save: "Check your handles before you save. BladeBook
    doesn't verify payment handles and isn't responsible for payments sent to an incorrect one." The same warning is
    at sign-up (see Coach Sign Up). (Harbor profile-payments.html)
  *Added 2026-12-14 (owner; Late-Payment Fee.md d2, d20, d26, d33; Prevent Booking.md d5, d14, d22, d23, d26):* the
    late-payment fee (switch, amount, days) and the booking block (switch, days) are set here as at sign-up. With both
    on, one shared days field. Changes affect only later fees and new blocks; fees already charged and blocks in
    force stay.

Account:
  Login email: read-only, marked verified. The coach signs in with it and gets ~~the daily report and~~ the morning email *and the weekly unpaid reminder* there.
  Password: "Change password" opens a form for the current and new password (handled by Cognito; the form is
    BladeBook's own and sends both straight to Cognito, ADR-023 d11, 2026-11-09). The
    rinkside app stays signed in until its session runs out.
  Two-step sign-in: *built 2026-12-07 (Batch 28a; design: screens-profile-mfa).* Off or On, with Turn on or Turn off.
    Turn on: the password, then a QR code (and a key to type instead) for an authenticator app, then the app's first
    code; only that code turns it on. Turn off: the password and a current code (owner, 2026-12-07). It doesn't say
    when it was turned on: Cognito doesn't record that (owner, 2026-12-07). Once on, Log in, the rinkside page's log-in,
    Stay signed in? and Confirm it's you all ask for the code. A lost phone goes through BladeBook Support (Batch 28b).
  ~~Rinkside page: a note that it uses the same email and password ~~and can only see today's lessons~~ *and shows today's lessons,
    attendance and cancelling (owner, 2026-11-09, R9)*.~~ *Removed from the account page (owner, 2026-12-16); Today keeps the
    way to the rinkside page.*
  Log out.
