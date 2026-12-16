Coach Dashboard on website:
*Updated 2026-10-12 to match the Harbor design. The design is the source of truth.*

Shows the lessons for that day. 
*Design (today.html):* each lesson today with its time, skater, length, price and attendance; the next one is marked
"Next". A held slot shows as "Held slot, not bookable". A note says attendance comes from the rinkside app and mistakes
are fixed on Lessons. Links to the day and week views.
*Design (today.html, 2026-10-13):* a "Heading to the rink?" card under the greeting, with a large "Open the rinkside app" button (ADR-023).
  Owner, 2026-10-13: this large link at the top of the Today page is one of the two ways the coach reaches the rinkside
  page (the other is the morning email; see Email templates Needed:), so neither a home-screen icon nor a bookmark is
  needed. The link sits at the top of the dashboard, above the day's numbers.
  *Ruled by the owner 2026-11-09.* The rink card comes first, then the figures, as in the design.
  *(from ADR-023's amendment of 2026-10-13, moved 2026-11-08)*
Figures under the rink card: this week's lessons and amount booked, unpaid total for past lessons, skaters waiting for approval.
When families are waiting, a "New families to approve" card lists them with a "Review sign-ups" button.
*Built 2026-11-16 (Batch 22, G-6), as the design draws it, with the owner's rulings of 2026-11-16:*
  - **This week** is Sunday to Saturday in the coach's time zone, and counts the **lesson times** in it with at least
    one skater booked, whatever happened at them: a shared lesson counts once, and a held or empty time not at all
    (*owner, 2026-11-16*; first built counting each skater's lesson). The amount is what every skater's share comes to,
    so a shared lesson adds its whole price.
  - **Unpaid** is every lesson that has started and is still unpaid, however long ago, no-shows included (ADR-015 d4),
    each at the skater's share: the same rule and amounts as the Payments page (*kept by the owner, 2026-11-16*; the
    design's demo used lessons that had ended). It reads back to the oldest unpaid
    lesson through the unpaid index (global secondary index 3, GSI3; access pattern 11), so it isn't limited to this year.
    *Added 2026-12-14 (owner; Late-Payment Fee.md d27):* a late lesson's amount includes any late-payment fee added
    to it, as on Payments.
  - **Waiting for approval** counts skaters and names their families, or says *Nobody waiting*.
  - **Today's lessons** lists the booked and held times; a booked one shows each skater's full name, the length and
    each share (*"$25 + $25 · shared lesson"*), and each skater's attendance (*Booked*, *Attended*, *No-show*, or *Not
    recorded* once it has ended). The first booked lesson that hasn't started is *Next*; earlier ones are greyed. A day
    with none says *"Your next lesson is on Monday, Nov 23."*, or *"Nothing is booked after today yet."*
  - **The coach code card is on Today, under the three figures** (*owner, 2026-11-16*, over the design, which leaves
    it off): the same card as on Profile → Details, with Copy, and *Not working yet* until the business email is
    confirmed.
  - **Times read "1:00 PM"** (*owner, 2026-11-16*: "use '1:00 PM' everywhere"), here and on every coach and family
    page; the design had *6:00* with no AM or PM.

Has a button that routes to: ~~Create Default Schedule, Temparary Schedule~~ *Edit weekly schedule, Time off or special schedule*, Month view of lessons, week view of lessons, Student List, *Payments*, coach profile, ~~Pending Student List~~ *(pending students are reached from "Review sign-ups" and the Students page)*, Email template list (phase 2)
*Design:* the main navigation is Today · Calendar · Schedule · Students · Lessons · Payments · Profile. Students shows a count when families are waiting.


The month view shows high level how many booked lessons are schedule for that day with each week listed to the left of the calendar. 
*Design (calendar-month.html):* each day also shows how many open times are left; time off and special schedules are marked; a day with no lessons says so. The header gives the month's booked and open totals. Previous and next month, and a Today button.
By clicking on the day the caoch is taken to a Day view (see C_Coach Day View.md), by clicking on the week number they're taken to that week of lessons where the students are listed with their lesson times ~~and amounts~~ (see cancelation.md, Coach Week view). 
*Decided 2026-08-15:* the month grid marks every date that carries a date override, so the coach can see at a glance where
  the schedule departs from the weekly one. The coach's calendar can be edited and shows who is booked.
  The week view runs Sunday to Saturday with previous and next; each day in it stands on its own (some days from the weekly
  schedule, some from date changes).
*Amended 2026-11-08 (owner, settling conflict S7 in the implementation plan, `design/harbor/coach/screens-calendar.js`):*
  on the coach's month calendar, clicking a date opens that day, not the week containing it. The coach's week view, with
  previous and next, is unchanged and still reached from the calendar. The family's calendar is unchanged.
*(from ADR-006 §3 and Status amendment 2026-11-08, moved 2026-11-08)*



The student List page shows a list of students names and their guardians contact info. On this page there needs to be a way for the coach to update the contact information and delete the client/student. On delete there is a confirmation pop that must be accepted before delete happens. NEED TO DECIDE WHAT DELETE MEANS, ARE THEY REMOVED FROM INFO GOING FORWARD OR REFROACTIVATLY? DOES THIS MEAN THE CLIENT CAN NO LONGER BOOK WITH THE COACH, IF SO HOW DOES THAT SHOW ON THE UI FOR THE CLIENT
*Phase 2 (owner, 2026-10-13): removing a student, from one coach or from all, is Phase 2. MVP has no Remove button, and
students-remove.html is in the Phase 2 group.*
*Design (students-remove.html, Phase 2), the design's reading of this open decision (docs/Open-Pending.md):* upcoming lessons are
cancelled and the family is emailed, the student can no longer book with the coach, and past lessons and payments stay
in the coach's records.
*Design (students.html):* a search box (name, family, email or phone). Each row: skater (minor or adult),
  skater number (the organization and registration number the family entered at sign-up, ADR-029 d3; added 2026-10-20;
  required at sign-up, so every skater has one; not searchable), family contact
(email, phone, texts on or email only), ~~price,~~ next lesson, and an Edit contact button (~~Remove~~, Phase 2 since 2026-10-13). *Phase 2 (2026-10-12): all client SMS deferred.*
  Contact details belong to the family, so an edit applies to every skater in it.
  ~~Price: "Schedule price" or a personal price.~~ *Phase 2 (owner, 2026-10-13): personal prices move to Phase 2, and the
  Students list has no price column in MVP (students-price.html is in the Phase 2 group).* "Set price" (or "Change") chooses the schedule's price or one personal
  price per lesson for every lesson length (priceMinorOverride, ADR-003 d2). ~~It applies to lessons booked from now on;
  lessons already booked keep their price. *Both rules are the design's reading of open questions (Kim's list §5, ADR-020).*~~
  *Changed 2026-10-13 (owner, ADR-031): lessons don't store their own price, so a personal price will be a per-skater
  override applied when the skater's share is worked out. Whether it reaches lessons already booked is still the Phase 2
  question for Kim (§5).*
  The page has two tabs: Students, and Waiting for approval, each with a count.
  *Decided by the owner 2026-11-09:* the Students tab lists skaters by their family contact's name (first name, then
    last), then by the skater's name, so a family's skaters sit together. Waiting for approval stays in the order
    families signed up.
  *Phase 2 (owner, 2026-10-07; decided 2026-10-06):* on a skater's record, a coach sees "Also coached by: Sam Ortiz." —
    only the other coaches' first and last names, and only once the skater is approved with both coaches. Nothing else
    crosses: not the other coach's schedule, prices, lessons, notes or contact details. *(from ADR-025 decision 4,
    moved 2026-11-08)*
  Skater number (ADR-029 d3, owner 2026-10-20): the Students list has a "Skater number" column showing the number and
    its organization for each skater, and Waiting for approval shows it beside each skater waiting to be approved
    (design/harbor/coach/static/students.html, pending.html). The number is required at sign-up, so every skater on
    either list has one; neither screen has a "no number" state. The list doesn't search by number (owner).
    *(from ADR-029 decision 3, moved 2026-11-08)*
  Rink download (owner, 2026-10-16): coaches download the numbers for the rinks. The rinks require each skater's number;
    the coach passes it on and the rinks validate it. A file on the coach's Students tab with Student First Name,
    Student Last Name, Skater Number. The download is logged as a read of personal data (ADR-012).
    ~~Open: the rink download's phase (MVP or later) (added 2026-10-16). How the name is split stays an open item in
    ADR-029.~~ *(from ADR-029, amendment 2026-10-16 and Open, moved 2026-11-08)*
    *Decided by the owner 2026-11-09:* the rink download is **Phase 2**. The skater's one full name is split into
    Student First Name and Student Last Name when the file is made; sign-up keeps one full-name box.


On the coach profile page is a form that allows the coach to update their email, phone number, profile picture (Phase 2), ~~payment currency~~, where they want to display their contact info to the client. 
*Design:* currency is read-only; changing it is Phase 2. The profile has five tabs, described in C_Coach Profile.md.


The Pending student list is a page that displays the potential students of the coach. The coach needs to either accecpt or decline the student. 
On decline an email goes out to the client, saying something like the coach does not have availabilitiy to take on new students. 
*Design (pending.html, pending-decline.html, pending-empty.html):*
  Sign-ups are grouped by family, with the family's contact details and sign-up date. Each skater shows their
  organization and number from sign-up (ADR-029; added 2026-10-20). Approve or Decline per skater,
  and "Approve all" when a family has more than one.
  A banner explains that waiting families can't see the coach's times, open times or contact details until approved
  (ADR-022 d6), and that approving is how the coach checks they know them.
  Declining asks for confirmation and says the student is deleted outright; nothing is kept (ADR-002 2b).
  Nobody waiting: says so and shows the coach code to share.



Email template list page is a page where the coach can see a preview of what the emails look like and elect to send or not send each one. Phase 2
*Design:* cancellation, schedule-change and sign-up-declined emails can't be switched off. See C_Coach Email Templates.md.