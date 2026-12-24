/**
 * Booking paused for an unpaid balance, on the coach's Payments page (design: coach/screens-payments-paused.js;
 * FeatureDecriptions/Prevent Booking.md, decisions 9, 40 to 42 and 48): one banner per family still to answer about, keep or
 * cancel their upcoming lessons, and *Cancel*'s confirmation. It names the skaters, never the parent.
 */
import { useId } from 'react';
import { Banner, Button, Dialog, Icon } from '../../shared/components/harbor';
import { plural } from '../../shared/logic/booking';
import { joinNames } from '../../shared/logic/names';
import type { PausedFamilyDto, PaymentRowDto } from '../api';

/** "Mia R. (2 lessons)", for each skater with any. */
const counts = (family: PausedFamilyDto) =>
  family.skaters.filter((skater) => skater.lessons > 0).map((skater) => `${skater.name} (${plural(skater.lessons, 'lesson')})`);

export const keptMessage = (family: PausedFamilyDto) => `Lessons kept: ${counts(family).join(', ')}.`;
export const cancelledMessage = (family: PausedFamilyDto) => `Lessons cancelled: ${counts(family).join(', ')}. We’ve emailed the family.`;

/** After a *Cancel* answer, what lifting the pause or its Undo doesn't bring back; null when there's nothing to say. */
export function pauseNote(pause: PaymentRowDto['bookingPause']): string | null {
  if (!pause?.lessonsCancelled) return null;
  const names = joinNames(pause.skaters, 'and');
  return pause.paused
    ? `Booking for ${names} is paused again. Undo doesn’t bring back the lessons you cancelled. Any recurring lessons will need to be booked again.`
    : `${names} can book again. The lessons you cancelled can’t be brought back. Any recurring lessons will need to be booked again.`;
}

export function PausedFamilies({ families, busy, onKeep, onCancel }: {
  families: PausedFamilyDto[]; busy: boolean; onKeep: (family: PausedFamilyDto) => void; onCancel: (family: PausedFamilyDto) => void;
}) {
  if (!families.length) return null;
  return (
    <div className="bp-banners">
      {families.map((family) => (
        <Banner key={family.studentId} tone="warning"
          title={`${joinNames(family.skaters.map((skater) => skater.name), 'and')}: booking paused for an unpaid balance.`}>
          Keep or cancel their upcoming lessons? {counts(family).join(', ')}
          <div className="bp-btns">
            <Button variant="secondary" disabled={busy} onClick={() => onKeep(family)}>Keep lessons</Button>
            <Button variant="secondary" disabled={busy} onClick={() => onCancel(family)}>Cancel lessons</Button>
          </div>
        </Banner>
      ))}
    </div>
  );
}

export function CancelLessonsDialog({ family, busy, onClose, onCancel }: {
  family: PausedFamilyDto; busy: boolean; onClose: () => void; onCancel: () => void;
}) {
  const id = useId();
  const shared = family.sharedLessons;
  return (
    <Dialog onClose={onClose} labelledBy={id}>
      <div className="dialog__icon dialog__icon--danger"><Icon name="alert" size={22} /></div>
      <h2 className="h2" id={id}>Cancel lessons for {joinNames(counts(family), 'and')}?</h2>
      <p>This cancels all their upcoming lessons with you, including any later today. Any recurring lessons will end and need to be booked again. They won’t be charged, and they’ll get an email saying why.</p>
      {shared > 0 && <p>{shared} of these lessons {shared === 1 ? 'is' : 'are'} shared with another skater. Cancelling changes {shared === 1 ? 'that lesson' : 'those lessons'} for the other family, and we’ll tell them about any change in its price.</p>}
      <p><b>This can’t be undone.</b></p>
      <div className="dialog__actions"><Button variant="secondary" disabled={busy} onClick={onClose}>Go back</Button>
        <Button variant="danger" disabled={busy} onClick={onCancel}>Cancel lessons</Button></div>
    </Dialog>
  );
}
