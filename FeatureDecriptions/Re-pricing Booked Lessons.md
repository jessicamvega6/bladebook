Re-pricing Booked Lessons
(The rule that booked lessons follow the coach's current price. The coach sees these changes on the schedule review
 page, described in Schedule Creater.md.)

What changes when a coach changes a price:
  When a coach changes the price on a schedule block, every upcoming lesson
  that block makes moves to the new price, following the notice-period rule below. The family is told.
  Past lessons never change. Neither does a lesson already marked paid or waived, even if it's in the future: its
  money question is settled. This is judged per skater: a paid or waived skater's lesson never changes, even when
  the other skater's place in a shared lesson is re-priced.
  Personal prices are Phase 2 (docs/specs/phase-2/personal-prices.md). A skater's personal price will be left alone:
  the coach set it on purpose, and a block's price change doesn't reach it.
  Dates covered by a special schedule follow that special schedule's blocks. A change to the weekly schedule doesn't
  re-price them; a change to the special schedule does.
  A lesson the new schedule no longer has is cancelled instead (see cancelation.md). A lesson is never both
  cancelled and re-priced.
  A lesson's price lives only on the lesson time, and each skater's share is worked out from it. There is no editing
  one lesson's price by hand; a one-off is covered by *mark as waived*.

Price increases wait for the notice period; decreases apply at once:

  | Direction | Which upcoming lessons are re-priced |
  |---|---|
  | **Increase** | Only lessons starting **later than the coach's cancellation notice period** from when the change is carried out. Lessons inside that window keep the old price. |
  | **Decrease** | **Every** upcoming lesson, including tomorrow's. |

  This always favours the family. A family can't cancel a lesson inside the notice period without being charged for
  it, so a price rise landing there is one they can't react to, and it isn't applied. A price cut only helps them,
  so there's no reason to hold it back.
  The coach is told on the review page which lessons an increase won't reach (see Schedule Creater.md). A large
  change gets its own warning (Schedule Creater.md, "Big price change warning").
  Kim's answer of 2026-10-07, "Move if they are outside the notice period", matches this rule for price increases.

The missed-lesson fee follows the same rules:
  A change to a block's missed-lesson fee moves upcoming lessons' fee the same
  way: increases only beyond the notice period, decreases always. The fee is 0 throughout MVP and isn't used: a late
  cancellation or a no-show is charged at the skater's seat price, at the coach's discretion, and
  `missedLessonFeeMinor` plays no part (cancelation.md, "Late-cancellation and no-show charges"). The fee itself is
  Phase 2 (docs/specs/phase-2/missed-lesson-fee.md).

What the family is told:
  One message per family for each schedule change, listing what changed:
    An increase: the lessons affected and the new price.
    A decrease: the same, framed as good news, e.g. "Good news: 3 of your lessons are now $50."
    A change that also cancels lessons: one message covering both.
  In MVP families are told by email only; all text messages (SMS, short message service) to families are Phase 2.
  From Phase 2 the text, for families who opted in, is a pointer to the email under the rules in SMS Messages.md
  and ADR-MASTER §13: one 160-character text, the "<Coach name> via BladeBook:" prefix, no free text. New
  text-message templates for price changes, and for a change that both re-prices and cancels, are needed and must
  be length-tested.

Open questions:
  Changing a skater's personal price: whether that re-prices the skater's upcoming lessons under the rules above,
    and what shape the personal price takes (a fixed price, a percentage off, or an amount off). Also §5 of Items to
    ask Kim About.md. Phase 2.
  Changing the notice period itself: from Phase 2 a coach can edit their notice period
    (docs/specs/phase-2/notice-period-editing.md). Whether booked lessons follow that change too is undecided.
  The text-message templates for price changes and for mixed changes (see "What the family is told").
