# Items to Ask Kim About

**Started:** 2026-09-30
**As of:** 2026-12-21
**Purpose:** Questions only a working coach can answer. Each one is holding up a decision in
the design, or checks one the owner has already made. Plain-language questions first; what each
answer decides is underneath, for recording afterwards. Answered questions are removed once the
answer is recorded in an architecture decision record (ADR) or feature note; git holds the history.

Questions marked **(Phase 2)** are not needed for the first release, the minimum viable product
(MVP).

---

## 1. How often do prices change, and how far ahead do families book?

**How it works today, for context:**

- A lesson's price is set on each block of time in the coach's schedule. Changing a price
  means editing the lesson cost in the schedule; it cancels nothing.
- A price change reaches lessons already booked: a drop applies at once, a rise only to
  lessons beyond the coach's notice period. Families are told.
- Families can book up to three months ahead. A single lesson can't be booked further out; a
  repeating booking must start inside the three months and can run up to 12 months.
- If a new price is 50% or more above or below the old one, BladeBook asks the coach to check
  the amount (to catch typos like $60 entered as $6).

**Questions:**

1. How often do you change your prices? Once a season, once a year, whenever?
2. When you change them, is it for everyone at once, or student by student?
3. How far ahead do your families usually book? Would anyone want to book a single lesson more
   than three months out?
4. When you raise or lower your prices, **by how much** do you usually change them? Roughly a
   percentage — 5%, 10%, 25%?

**What the answers decide:** the owner has already decided all three; Kim's answers check them.

- **The three-month booking limit** (question 3). (ADR-031 decision 3)
- **How price changes reach booked lessons** (questions 1–2). (ADR-020)
- **The 50% "check this amount" warning** (question 4): it should sit above a normal price
  change. (ADR-020 decision 4)

---

## 5. Discounts for a family (Phase 2)

**The scenario.** A family falls on hard times and the coach wants to charge them less for a
while.

**How it works today, for context:**

- **A per-student price** (`priceMinorOverride`): one fixed amount that replaces the normal
  price on every lesson that student books — whatever the lesson's length, and unaffected by
  the coach's later price changes.
- A lesson can be **marked waived** — free — which covers a one-off.

**Questions:**

1. When a family is going through a hard time, what do you do about their price today?
2. Would you rather set **their price** ("Mia pays $40"), take **a percentage off** ("20% off"),
   or take **a dollar amount off** ("$10 off the normal price")?
3. If you teach lessons of different lengths — say 30 minutes for $50 and 60 minutes for $80 —
   should a family's discount apply to both, and how?
4. When you raise your prices, should a family with a discount see the increase too?
5. Do you ever make a **single** lesson cheaper — not free, just less, once?
6. Do you ever teach a family for **free** for a stretch of time?

**The owner's leanings, to test rather than assume:**

- Coaches may prefer "$10 off" to a percentage — no maths.
- Free lessons for a stretch are probably rare.

**What the answers decide:**

- **The shape of the per-student discount**: a fixed price, a percentage off, or a dollar
  amount off. A percentage or dollar amount off would follow the coach's price changes; a
  fixed price would not. (ADR-003, ADR-004 decision 4)
- **Whether changing a family's discount re-prices lessons they have already booked**, under
  ADR-020's rules — likely yes, since that is the point of the discount.
- **What "no discount" looks like**: an empty field, so that `0` can mean free if free
  lessons are a real case.

---

## 6. Approving new families before they can book

Answered — see ADR-002 (amendments of 2026-10-08 and 2026-10-09).

---

## 7. A family books a time you are in the middle of removing

Answered — see ADR-006 and ADR-020 (amendments of 2026-10-08).

---

## 8. Sharing a lesson between skaters

**How it works today, for context:** up to two skaters share a lesson and split the price. If
one drops out in time, the other skater's lesson becomes private at the full price and their
family is told; they can cancel with no charge until your notice period starts or 7 days after
the other skater dropped out, whichever comes first.

**Question:**

1. Is 7 days the right time for the staying family to decide, or should it be shorter or
   longer?

**What the answer decides:** how long the staying family has to answer. The owner chose 7 days;
Kim's answer can change it. (ADR-031 decision 8, `Open-Pending.md` §2a)

---

## 9. Skating membership numbers

**How it works today, for context:** every skater gives their own number when they sign up, from
US Figure Skating, USA Hockey or Learn to Skate USA. BladeBook doesn't check that it is current;
the coach downloads the numbers for the rinks.

**Questions:**

1. What does a US Figure Skating member number look like: how many digits, any letters? What
   does a Learn to Skate USA number look like?
2. **(Phase 2)** Do you, or coaches you know, teach any skaters registered in Canada (Skate
   Canada, Hockey Canada)? Her answer only tells us how soon Canada is needed.

**What the answers decide:**

- **The check BladeBook runs when a family types in a US Figure Skating or Learn to Skate USA
  number** (question 1, `Open-Pending.md` §2b).

---

## 10. How many coaches one skater has (Phase 2)

**How it works today, for context:**

- A skater can have any number of coaches; the screens are designed for about 10. A family can
  enter several coach codes when they sign up.
- One skater has **one ID** across every coach, and each coach approves the skater separately.
  A family can be approved by one coach and still waiting on another.
- A family's contact or skater edit is copied out to **every** coach.
- When a family books, BladeBook **warns** about a lesson that overlaps one with another coach
  but still lets them book — back-to-back lessons at the same rink are expected.
- *(Phase 2)* Each coach would see **"Also coached by: Sam Ortiz"** on the skater's record —
  first and last name only. Nothing else crosses between coaches.

**Questions:**

1. How many coaches do your skaters usually work with at once? One, two, more?
2. What is the most you have seen one skater have at the same time?
3. Does it change through the season — more coaches in competition season than in the summer?
4. How often does a skater add or drop a coach?
5. Is seeing the other coaches' **names** useful to you, or would you rather not see them at
   all? Is there anything else about a skater's other coaches you would actually want?

**What the answers decide:**

- **Whether the multi-coach screens' layout holds up** (questions 1–3): the coach switcher,
  lessons and payments grouped by coach, and each skater's list of coaches, designed for about
  10. (ADR-025 decision 7; `Open-Pending.md` §2)
- **Whether "Also coached by" ships at all**, and whether it stays a plain list or needs
  grouping or truncating (question 5). ADR-025 already says it can be dropped or made opt-in if
  a coach objects. (ADR-025 decision 4, "Revisit if")
- **Whether adding and dropping coaches mid-season needs more than a simple remove**
  (question 4), including what the family sees when one coach removes their skater while another
  keeps them. Removing a student is Phase 2. (ADR-025 Open)

---

## 11. Rink fees (Phase 2)

- [ ] **To-do: Go through `Q_Rink-Fees.md` with Kim** (Part A, questions 1–17). It's complex
  enough to need its own session, so it's kept in its own document. Record her answers there.

---

## 12. Skating organizations and their numbers

Follows on from §9.

**The scenario.** When a family signs up, each skater picks the organization that issued their
number, then types the number. The list has three: **US Figure Skating**, **USA Hockey** and
**Learn to Skate USA**. Skate Canada and Hockey Canada come in Phase 2 (ADR-029). A skater whose
organization isn't on the list can't sign up.

**Other organizations that might apply, for her to confirm or rule out** (not researched in
depth):

- **Ice Sports Industry** (formerly the Ice Skating Institute): recreational skating and its
  own competitions, popular at rink-run programs.
- **US Speedskating**.
- **USA Ringette**.
- Adult or recreational hockey leagues with their own registration, if they don't go through
  USA Hockey.

**Questions:**

1. Are there organizations other than US Figure Skating, USA Hockey and Learn to Skate USA
   whose numbers your rinks ask for? Which ones?
2. Do any of your skaters belong to Ice Sports Industry, US Speedskating or USA Ringette instead
   of the three above?
3. Can a skater belong to **more than one** organization (say, US Figure Skating and Ice Sports
   Industry)? If so, does the rink want every number, or just one?
4. Which organization's number does the rink want when a skater has several?
5. For any new organization, what does its number look like: how many characters, digits only
   or letters too?

**What the answers decide:**

- **Which organizations go on the sign-up list** (`skatingOrg`, ADR-029 decisions 2–3). Each new
  one needs a value and a shape check.
- **Whether a skater can have more than one number.** Today it's one number from one
  organization per skater (ADR-029 decision 1). More than one would change the `SKATER#` item,
  the sign-up and profile screens, and the rink download.
- **What the rink download holds** if a skater has several numbers (ADR-029).

---

## 13. Coaches who are also parents

**The scenario.** Some coaches have a child who skates, or take lessons themselves. One account
can be both a coach and a family, with one email and password; the coach and family sides are
separate sign-ins, and a coach can book lessons with themselves, with the usual approval.

**Questions (background only; nothing waits on the answers):**

1. How common is it for a coach to have a child who skates, or to take lessons themselves?
2. Does that child usually take lessons with their own parent, or with another coach?

---

## 14. Special schedules set up by mistake (Phase 2)

**The scenario.** A coach can delete time off or a special schedule. Deleting a special
schedule puts the normal week back on those dates, which can cancel lessons families booked under
it. Every family affected is emailed straight away. If a coach sets up the wrong special
schedule and deletes it, families could get an email for a mistake.

**Questions:**

1. How likely is it that a coach adds the wrong special schedule (wrong dates, wrong times, wrong
   prices) and has to remove or redo it?
2. If that happened, would you rather families were emailed at once, or would you rather check
   and send the emails yourself?

**What the answers decide:**

- Whether Phase 2 stops emailing families automatically after a schedule change, and lets the
  coach review and send instead (`FeatureDecriptions/C_Coach Schedule Hub.md`, "Deleting time off
  or a special schedule").

---

## 15. Switching a repeating lesson to a different rhythm

**The scenario.** A family can make a repeating lesson less frequent, but BladeBook only cancels
lessons to do it; it never books new dates. So a lesson every 2 weeks can become every 4 weeks
(keep every other one), but not every 3 weeks: weeks 3 and 9 were never booked, so it would
really end up every 6 weeks. A family on every 2 weeks is only offered every 4, and a family on
every 3 weeks can't space it out further without cancelling the series and booking again.

**Questions:**

1. Do families ever ask to go from every 2 weeks to every 3, or from every 3 weeks to every 4?
2. If they did, would you be happy for them to cancel the series and book a new one, or should
   BladeBook move their lessons onto the new rhythm for them (which needs those new times to be
   free)?

**What the answers decide:**

- Whether "Make it less frequent" learns to re-space a series onto new dates, or keeps offering
  only the rhythms the booked dates already fit (ADR-009 §4a; `FeatureDecriptions/cancelation.md`).

---

## 16. When the other skater leaves a shared lesson

**The scenario.** Two skaters share a lesson and split the price. One family cancels more than 24
hours ahead. The other skater's lesson becomes a private lesson at the full price straight
away, and their family gets an email and a card on BladeBook: *"Mia can't make it, so Ava's lesson
is now private at $90. Keep it, or cancel it with no charge by Wed 5:00pm. If you don't answer,
Ava keeps the lesson at $90."*

**Questions:**

1. Is it fine for the price to go up to the full private price automatically, with a warning, or
   would families expect to be asked before paying more?
2. When this happens today, do families usually keep the lesson, or cancel it?

**What the answers decide:**

- Whether no answer keeps the lesson at the full price (as now) or cancels it instead
  (ADR-MASTER §8, "Leaving"; `FeatureDecriptions/cancelation.md`).

---

## Already waiting on a coach

These came up earlier and are recorded in `Open-Pending.md` as needing coach input.

### 2. Being told about client cancellations

Answered — see ADR-009.

### 3. Keeping records of cancelled lessons

1. Do you need records of cancelled lessons for taxes or your own bookkeeping?
2. If so, for how long?
3. If so, which records? (for example, that they booked, that they attended lessons, something
   else)

**Decides:** the floor for how long cancellation records are kept before they expire from the
live system and move to the archive. (ADR-006, ADR-009, ADR-017)

### 4. Reminders about unpaid lessons

Answered — see ADR-018.

---

## Answered, not yet recorded elsewhere

- §1: Kim says her weekly schedule (days and times) changes "not often" (2026-10-08). Noted
  only in `Open-Pending.md` §4, not in an ADR or feature note.
