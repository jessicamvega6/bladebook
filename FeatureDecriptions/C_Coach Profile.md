Coach Profile
(From the Harbor design: design/harbor/coach/static/profile-details.html,
 profile-email.html, profile-visibility.html, profile-payments.html and profile-account.html. The "Emails you
 get" tab isn't drawn in the design.)

How families see and reach the coach, and how the coach signs in. Six tabs, each with its own Save
button (Account has Log out instead). Coach Dashboard on website.md has the original short description.

Details:
  First name and last name: shown on the booking page and in every email families get.
  Phone: required; it can't be saved blank. Families see it only if it's switched on under Visibility.
  Time zone: used for lesson times and the coach's emails (the daily report is Phase 2).
  Profile photo (optional): JPG or PNG, up to 2 MB, with Upload, Change and Remove. Families see it after
    they enter the coach code. *Profile photo is Phase 2.* Where a photo would appear, including the family's
    code-entry screen, MVP shows the coach's initials in a circle.
  Currency: read-only (USD or CAD). Every lesson is priced in it. Changing currency comes in Phase 2.
  Coach code: shown with Copy and "Rotate code". Rotating asks for confirmation, then gives the coach a new
    code (8 random characters, e.g. 7K2Q-M9XT; it never expires on its own). The old code stops working for new sign-ups; families already signed up aren't affected.
    The code is displayed on the coach website for the coach to hand out.

Business email:
  The reply address on every automatic email. Families' replies go here.
  A list of the coach's addresses; the coach picks one. The login email is always on the list.
  "Use a new address": a new address gets a confirmation link and can't be picked until it's confirmed,
    so a typo can't send every family's replies to a stranger. Families keep seeing the current address
    until then.
  The link works once and lasts 3 days. Resend sends a new link and the old one stops working. The coach signs in
    to confirm.
  Any address except the current one and the login email can be removed.
  An address waiting for its link shows when the link stops working, with "Resend link" (where the design's demo has
    "I've clicked the link") and "Remove". Up to 10 addresses besides the login email.
  A confirmed address becomes the business email the moment it's confirmed, as ADR-MASTER §4 and architecture.md
    section 6.13 say; the design's "choose it and Save" after confirming isn't used. The address it replaces stays on
    the list and can be chosen again.
  The sign-up rule in Coach Sign Up doesn't change this: the current confirmed address stays in use until the new one
    is confirmed.

Emails you get:
  Its own tab, after Business email. Three switches, each on or off, all on by default. One Save button.
    Morning email: around 7 AM on days with lessons; the rinkside link first, then the day's lessons.
    Unpaid lessons: weekly, on Monday morning.
    A family cancelled late: when a family cancels inside the notice period.
  Only on or off: the send times and the 7-day unpaid threshold aren't changed here.
  A switch takes effect at the next send. An email already sent isn't affected.
  Under the morning email switch: "The rinkside link is also on your Today page." Turning the email off doesn't
    remove that link.
  Switching "Unpaid lessons" off stops only the email. Late-payment fees and the booking block carry on.
  Switching "A family cancelled late" off stops only the email. The late cancellation still shows on Payments, and
    "Text me when a family cancels late" (Visibility & texts) is a separate switch: with the email off and the text
    on, the text is still sent and ends "See Payments." in place of "See email." (SMS Messages.md).
  Each of the three emails ends with "Don't want this email? Turn it off in your profile.", linking to this tab.
    The coach signs in as usual; the link changes nothing on its own.
  The coach's other emails are always sent and have no switch: Booking paused: keep or cancel, Lessons that passed
    before they could be cancelled, the business-email confirmation link, and the sign-in and Support emails.
  The coach has no switch over the emails families get. A family switches its own day-of reminder and booking
    confirmation on its profile (ClientProfileView, "Emails you get").

Visibility & texts:
  What families can see, each with a switch: phone number, email address. Payment types are switched on
    one by one under Payments.
  Only families the coach has approved see these, never someone who has only entered the coach code.
  Where, when switched on: a coach card on the client website's home page and at the top of the booking page, and
    the footer of client emails. Never in a text, and not on the rinkside app, which is the coach's own.
  Payment instructions always appear in payment reminder emails, and replies always reach the business
    email, whichever switches are on.
  The Payment types line lists each type switched on with its handle exactly as saved
    (prefix shown once, e.g. "PayPal paypal.me/dana"), then a full stop, then "Each has its own switch under Payments."
  "Text me when a family cancels late": an SMS to the coach's phone, with an example message. The coach gets an
    email when a family cancels inside the notice period, unless that email is switched off under Emails you get;
    the text is extra.

Payments:
  How families pay you: free text, always included in payment reminders. BladeBook doesn't take payments.
  Payment types, each with its own on/off switch: Cash, Cash App, Venmo and PayPal. All off by default.
    Cash App, Venmo and PayPal each need their handle filled in before they can be switched on.
    A type switched on is a "how the client paid" option on the Payments page
      (see Coach Payment Section on Dashboard.md) and is shown to approved families.
    Switching a type off keeps its handle. Switching Cash App, Venmo or PayPal back on shows the kept
      handle and asks the coach to verify it's still correct. Cash switches straight back on.
    Past lessons keep how they were paid.
  Cash has no handle, so it's a switch rather than a field. The switches are set at sign-up and changed any time
    here. A type switched on is shown to the coach's confirmed families wherever payment details are shown; switching
    it off removes it from both. Example: a coach who signs up with Cash and Venmo, then adds PayPal and drops Venmo,
    switches PayPal on and Venmo off here.
  A warning sits above Save: "Check your handles before you save. BladeBook
    doesn't verify payment handles and isn't responsible for payments sent to an incorrect one." The same warning is
    at sign-up (see Coach Sign Up). (Harbor profile-payments.html)
  The late-payment fee (switch, amount, days; see Late-Payment Fee.md) and the booking block (switch, days, with the acknowledgement box under the blocking switch,
    Prevent Booking decision 47; see Prevent Booking.md) are set here as at sign-up. With both
    on, one shared days field. Changes affect only later fees and new blocks; fees already charged and blocks in
    force stay.

Account:
  Login email: read-only, marked verified. The coach signs in with it and gets the morning email and the weekly unpaid reminder there
    (each can be switched off under Emails you get).
  Password: "Change password" opens a form for the current and new password (handled by Cognito; the form is
    BladeBook's own and sends both straight to Cognito). The
    rinkside app stays signed in until its session runs out.
  Two-step sign-in (Batch 28a; design: screens-profile-mfa): Off or On, with Turn on or Turn off.
    Turn on: the password, then a QR code (and a key to type instead) for an authenticator app, then the app's first
    code; only that code turns it on. Turn off: the password and a current code. It doesn't say
    when it was turned on: Cognito doesn't record that. Once on, Log in, the rinkside page's log-in,
    Stay signed in? and Confirm it's you all ask for the code. A lost phone goes through BladeBook Support (Batch 28b).
  Log out.
