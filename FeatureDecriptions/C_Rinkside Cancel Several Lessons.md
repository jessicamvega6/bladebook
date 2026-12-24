Rinkside Cancel Several Lessons

(From the Harbor design: design/harbor/rinkside/static/week.html, week-lesson.html and week-day.html.)

The Week tab of the rinkside app. Lets the coach cancel lessons from their phone, from today to the end of this
week. Only three ways, as on the website: **one lesson, a whole day, or the rest of the week.**
Nothing in between: to cancel a lesson on Monday and another on Friday, the coach cancels each one on its own.
Cancelling a single lesson from Today is described in Coach App.

The page lists each day from today to the end of the week, with the lessons that can still be cancelled:
  Each lesson shows its time, the skater's name, the lesson length and a "Cancel" button.
    Cancel opens the same confirmation as cancelling from Today: it names the lesson and the family who will be
    emailed, and asks "Release for rebooking" or "Hold it closed".
  A day with two or more lessons has "Cancel whole day". Its confirmation lists every lesson left that day and says
    the day becomes time off called "Cancelled": its lessons are cancelled and families can't book it. It asks nothing
    per lesson (see cancelation.md).
    Buttons: "Cancel N lessons" and "Keep them".
  Cancelling the whole week (everything left from now to Saturday) doesn't ask: the rest of the week becomes time off
    called "Cancelled", as with "Cancel rest of week" on the website.
    A "Cancel the rest of the week" card sits at the top of the tab, stating how many lessons and open times it
    covers, and its confirmation lists each one (design week-all-confirm). The card and confirmation say "Time off";
    the design still says "Hold" and hasn't been redrawn for that yet.
  Lessons that have started aren't listed. A day says how many have already started, or "No lessons".

Afterwards a message says how many were cancelled, how many held (a single lesson only), and how many families will
be emailed.

No signal: the Week tab shows no lessons. It says "The week needs a connection. Cancelling needs signal
too. Today's lessons are on the Today tab." with a "Go to Today" button.
Why: the phone saves only today's lessons (one device, one day of names), and cancelling needs
signal anyway, so there is nothing to show or do for the rest of the week.

Details (Batch 23):
  There is no picking across days. One lesson is cancelled as one lesson and a whole day as one day, so a family
    whose lessons are cancelled one by one gets an email for each.
  A lesson already marked Present or No-show isn't listed either; it counts with the ones that have started.
  If a lesson started or was cancelled meanwhile, it's left alone and the message afterwards says so:
    "1 lesson had already started or gone, so it was left alone." (the website's wording).
  The message afterwards leaves out "N families will be emailed" when no family is.
  Times are written "1:00 PM" everywhere, so a lesson's time here reads "3:00 PM" or "10:30 AM" (on Today as well),
    not "3pm" or "3:00".
