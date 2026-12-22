Lesson Pricing
(The product rules for prices. How prices are stored is in ADR-MASTER §3 and §12.)

BladeBook never moves money. It tells a family what they owe and lets the coach record that it arrived
(see Coach Payment Section on Dashboard.md).

Price is per lesson:
  One booking, one price. Two lessons cost twice as much whether they are back-to-back or morning and
  afternoon.
  Duration does not multiply the price. A coach sets a lesson length and a lesson price as two independent
  settings; a 30-minute lesson and a 300-minute lesson both cost whatever that coach's price is. If a coach
  wants a longer lesson to cost more, they change both settings together.
  Length and price are both set per block on the schedule form, so a coach can offer 30-minute and 60-minute
  lessons at different prices without changing a setting. See Schedule Creater.md.

Personal prices (Phase 2):
  Personal prices are Phase 2. In MVP every skater pays the
  schedule's price; a personal price isn't set or shown, and the coach's Students list has no price column.
  The shape of a personal price or discount (Kim's list §5) is decided with Phase 2.

Currency:
  Two values, US dollars (USD) and Canadian dollars (CAD), defaulting to USD.
  The coach picks at sign-up. Changing it later is Phase 2.

What is owed (for reference; the rules live in their own feature files and ADR-MASTER §12):
  A cancelled lesson isn't billed, except a family's cancellation inside the notice period: that is owed at the
  skater's seat price (their share in a shared lesson), at the coach's discretion (Batch 36; see cancelation.md and
  Coach Payment Section on Dashboard.md). The wording stays "may incur".
  A no-show is owed under the same rule as a late cancellation.
  A shared lesson's one price is split evenly among its booked skaters, with odd cents going one each to
  the earliest-joined skaters (ADR-MASTER §8, "Price shares").
  A one-off price change for one lesson isn't offered; the coach marks the lesson waived instead.
