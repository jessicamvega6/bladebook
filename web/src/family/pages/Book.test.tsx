import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fakes } from '../../test/fakeAuth';
import { App } from '../App';
import type { BookResult, BookingPage, Family, MyLesson } from '../api';
import { APPROVED, BEN_PAGE, DANA_PAGE, LESSONS, TWO_COACHES, WAITING, json } from '../testData';

type Sent = { coachId: string; studentId: string; idempotencyKey: string; picks: Array<{ date: string; startTime: string }>; repeat?: boolean; everyWeeks?: number; until?: string };

const booked = (body: Sent, outcomes: Record<string, BookResult['picks'][number]['outcome']> = {}): BookResult => ({
  coachFirstName: body.coachId === 'ben' ? 'Ben' : 'Dana', studentName: 'Ava Park',
  picks: body.picks.map((pick) => {
    const outcome = outcomes[`${pick.date} ${pick.startTime}`] ?? 'BOOKED';
    return { ...pick, outcome, message: outcome === 'UNAVAILABLE' ? 'That time was taken or no longer exists.' : null,
      durationMinutes: 30, priceMinor: 5000, currency: 'USD' };
  }),
});

/** A fake api-client. {@code book} answers each booking request; the default books everything. */
function server(family: Family, pages: Record<string, BookingPage>, book: (request: Sent) => Promise<Response> = (request) => json(200, booked(request))) {
  const sent: Sent[] = [];
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/client/me') return json(200, family);
    if (url === '/api/client/lessons') return json(200, LESSONS);
    if (url.startsWith('/api/client/booking?')) {
      const coach = new URLSearchParams(url.split('?')[1]).get('coachId')!;
      return pages[coach] ? json(200, pages[coach]) : json(404, { error: 'NOT_FOUND', message: 'That skater couldn’t be found. Reload the page.' });
    }
    if (url === '/api/client/bookings') {
      const body = JSON.parse(init!.body as string) as Sent;
      sent.push(body);
      return book(body);
    }
    if (url === '/api/client/share-check') return json(200, { displayName: 'Mia C.', onCoachRoster: true });
    return json(404, { error: 'NOT_FOUND', message: 'x' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}

function open(hash: string) {
  fakes.family.signedInAs('sarah@example.com');
  window.location.hash = hash;
  render(<App />);
}

beforeEach(() => { sessionStorage.clear(); window.location.hash = ''; });
afterEach(() => vi.unstubAllGlobals());

describe('1 · pick a day', () => {
  test('the three months of the window, each day’s open times, and Ava’s own lesson ticked', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book');

    expect(await screen.findByText('Pick a day to see Coach Dana’s open times for Ava.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Book a lesson' })).toBeInTheDocument();
    // Only Ava is bookable: Jack still waits for Coach Dana.
    expect(screen.getByText('Booking for').parentElement).toHaveTextContent('Ava Park');
    const months = screen.getByRole('heading', { name: 'Months' }).closest('section')!;
    expect(within(months).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'November4 open times', 'December1 open time', 'January0 open times']);
    // The 16th: 6:00 and 7:30 open; 6:30 taken; 7:00 is Ava's.
    const sixteenth = screen.getByRole('button', { name: 'Monday, November 16, 2 open times, Ava has a lesson' });
    // Only a tick in the square, no name (owner, 2026-11-11).
    expect(sixteenth).not.toHaveTextContent('Ava');
    expect(sixteenth.querySelector('.bk-calmine svg')).not.toBeNull();
    // No week links beside the month (owner, 2026-11-11).
    expect(screen.queryByText('Jump to')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Week \d/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Coach Dana’s rules' }).closest('section'))
      .toHaveTextContent('Coach Dana asks for 24 hours’ notice. Cancelling later than that may be charged.');
    expect(screen.getByText('Times are in Coach Dana’s time zone, Central — Chicago.')).toBeInTheDocument();
    expect(screen.queryByText(/three months ahead/)).not.toBeInTheDocument();

    await userEvent.click(sixteenth);
    expect(window.location.hash).toBe('#/book/day/2026-11-16');
  });

  test('the month arrows stop at the window’s edges', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book');
    const prev = await screen.findByRole('button', { name: 'Previous month' });
    expect(prev).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('January 2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });

  test('a coach with no times yet says so, not that they’re full', async () => {
    server(APPROVED, { dana: { ...DANA_PAGE, hasSchedule: false, times: [], familyLessons: [] } });
    open('#/book');
    expect(await screen.findByRole('heading', { name: 'No lesson times yet' })).toBeInTheDocument();
    expect(screen.getByText('Dana hasn’t posted any times. Check back soon.')).toBeInTheDocument();
  });

  test('a waiting family never sees the booking pages', async () => {
    server(WAITING, {});
    open('#/book');
    expect(await screen.findByText('Booking opens once Coach Dana approves')).toBeInTheDocument();
  });

  test('a skater who can’t be booked any more is told why', async () => {
    server(APPROVED, {});
    vi.stubGlobal('fetch', vi.fn((url: string) => url === '/api/client/me' ? json(200, APPROVED)
      : json(409, { error: 'CONFLICT', message: 'Ava’s lessons are no longer available to book. Contact Coach Dana.' })));
    open('#/book');
    expect(await screen.findByText('Ava’s lessons are no longer available to book. Contact Coach Dana.')).toBeInTheDocument();
  });
});

describe('2 · pick your times', () => {
  test('the day’s times by block: open with the price, taken, the family’s own, and not on the ice between', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book/day/2026-11-16');

    expect(await screen.findByRole('heading', { name: 'Monday, November 16' })).toBeInTheDocument();
    expect(screen.getByText('2 of 4 times still open · picks are kept as you move between days')).toBeInTheDocument();
    expect(screen.getByText(/Times are in Coach Dana’s time zone, Central — Chicago\./)).toBeInTheDocument();
    expect(screen.getByText('Morning ice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^6:00 AM/ })).toHaveTextContent('$50');
    const taken = screen.getByText('6:30 AM').closest('.slot')!;
    expect(taken.tagName).toBe('DIV');
    expect(taken).toHaveTextContent('Taken');
    expect(screen.getByText('7:00 AM').closest('.slot')).toHaveTextContent('Ava’s lesson');
  });

  test('an unnamed block is labelled from its number, and a longer lesson says so', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book/day/2026-11-18');
    expect(await screen.findByText('Block 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^4:00 PM/ })).toHaveTextContent('60 min');
  });

  test('the day strip stays inside the booking window (B5)', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book/day/2026-11-10');
    await screen.findByRole('heading', { name: 'Tuesday, November 10' });
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Monday, November 9: outside the booking window' })).toBeDisabled();
    expect(screen.getByText('No lessons with Dana on Tuesdays')).toBeInTheDocument();
  });

  test('a day of the coach’s time off says they’re away, and special hours are named (G-24)', async () => {
    const specials = [{ kind: 'TIME_OFF' as const, name: 'Fall break', startDate: '2026-11-10', endDate: '2026-11-11' },
      { kind: 'SPECIAL' as const, name: 'Holiday camp', startDate: '2026-11-16', endDate: '2026-11-16' }];
    server(APPROVED, { dana: { ...DANA_PAGE, specials } });
    open('#/book/day/2026-11-10');
    expect(await screen.findByText('Dana is away (Fall break)')).toBeInTheDocument();
    open('#/book/day/2026-11-16');
    expect(await screen.findByText('Special hours from Nov 16 to Nov 16.')).toBeInTheDocument();
  });


  test('tapping a time picks it and tapping again removes it; picks stay as the family moves between days', async () => {
    server(APPROVED, { dana: DANA_PAGE });
    open('#/book/day/2026-11-16');
    const six = await screen.findByRole('button', { name: /^6:00 AM/ });
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

    await userEvent.click(six);
    expect(six).toHaveAttribute('aria-pressed', 'true');
    const picks = screen.getByRole('heading', { name: 'Your picks' }).closest('section')!;
    expect(picks).toHaveTextContent('Mon 16 · 6:00 AM');
    expect(picks).toHaveTextContent('1 lesson · 30 min');

    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Monday, November 23: 1 open' }));
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    expect(picks).toHaveTextContent('2 lessons · 1 hr');
    expect(picks).toHaveTextContent('$100');

    await userEvent.click(within(picks).getByRole('button', { name: 'Remove Mon 16 6:00 AM' }));
    expect(picks).toHaveTextContent('1 lesson · 30 min');
  });
});

describe('3 · confirm and 4 · result', () => {
  test('booking sends one request with a key and shows what was booked and what wasn’t', async () => {
    const { sent } = server(APPROVED, { dana: DANA_PAGE },
      (request) => json(200, booked(request, { '2026-11-16 07:30': 'UNAVAILABLE' })));
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: /^7:30 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    expect(dialog).toHaveTextContent('With Coach Dana Whitfield.');
    expect(dialog).toHaveTextContent('Monday · 6:00 AM');
    expect(dialog).toHaveTextContent('$100');
    expect(dialog).toHaveTextContent('You pay Dana directly. BladeBook only sends reminders.');
    // Repeat is offered, off until ticked (Batch 9).
    expect(within(dialog).getByRole('checkbox', { name: /Repeat these lessons/ })).not.toBeChecked();
    expect(within(dialog).getByLabelText('Until')).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book 2 lessons' }));

    expect(await screen.findByRole('heading', { name: '1 lesson booked for Ava' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/book/result');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ coachId: 'dana', studentId: 'ava',
      picks: [{ date: '2026-11-16', startTime: '06:00' }, { date: '2026-11-16', startTime: '07:30' }] });
    expect(sent[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    const another = screen.getByRole('heading', { name: '1 date needs another time' }).closest('section')!;
    expect(another).toHaveTextContent('Mon, Nov 16 · 7:30 AM');
    expect(another).toHaveTextContent('That time was taken or no longer exists.');

    await userEvent.click(within(another).getByRole('button', { name: 'Pick another time' }));
    expect(window.location.hash).toBe('#/book/day/2026-11-16');
  });

  test('a time that can be shared offers the share box; Book waits for the code to check out, then sends it (Batch 11)', async () => {
    const page = { ...DANA_PAGE, times: DANA_PAGE.times.map((time) => (time.startTime === '06:00' && time.date === '2026-11-16' ? { ...time, shareable: true } : time)) };
    const { sent } = server(APPROVED, { dana: page },
      (request) => json(200, { ...booked(request), shared: { displayName: 'Mia C.', sibling: false, lessons: 1 } }));
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: /^7:30 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    expect(dialog).toHaveTextContent('Share this lesson');
    expect(dialog).toHaveTextContent('Only Mon 6:00 AM can be shared.');
    await userEvent.type(within(dialog).getByLabelText('Skater’s share code'), 'MIA-4K7');
    expect(within(dialog).getByRole('button', { name: 'Book 2 lessons' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Skater’s share code'), 'QX');

    expect(await within(dialog).findByText('Code found')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book 2 lessons' }));

    expect(await screen.findByText('Invitation sent to Mia C.’s family')).toBeInTheDocument();
    expect(sent[0]).toMatchObject({ shareCode: 'MIA-4K7QX' });
  });

  test('repeating a pick books it every N weeks to the end date and the result shows the series', async () => {
    const { sent } = server(APPROVED, { dana: DANA_PAGE }, (request) => {
      const dates = ['2026-11-16', '2026-11-30', '2026-12-14'];
      return json(200, { coachFirstName: 'Dana', studentName: 'Ava Park',
        picks: dates.map((lessonDate) => ({
          date: lessonDate, startTime: '06:00', outcome: lessonDate === '2026-11-30' ? 'UNAVAILABLE' : 'BOOKED',
          message: lessonDate === '2026-11-30' ? 'That time was taken or no longer exists.' : null, durationMinutes: 30, priceMinor: 5000, currency: 'USD', recurrenceId: 'r1' })),
        series: [{ recurrenceId: 'r1', weekday: 'MONDAY', startTime: '06:00', intervalWeeks: request.everyWeeks, first: '2026-11-16', until: request.until }] });
    });
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Repeat these lessons/ }));
    await userEvent.selectOptions(within(dialog).getByLabelText('Repeats'), '2');
    fireEvent.change(within(dialog).getByLabelText('Until'), { target: { value: '2026-12-14' } });
    expect(dialog).toHaveTextContent('3 lessons until Dec 14');
    expect(dialog).toHaveTextContent('First week$50');
    expect(dialog).toHaveTextContent('All lessons$150');
    expect(dialog).not.toHaveTextContent('This goes past the next three months');
    fireEvent.change(within(dialog).getByLabelText('Until'), { target: { value: '2027-02-01' } });
    expect(dialog).toHaveTextContent('This goes past the next three months');
    expect(dialog).toHaveTextContent('Changes to Coach Dana’s schedule may affect some or all of these lessons.');
    fireEvent.change(within(dialog).getByLabelText('Until'), { target: { value: '2027-11-17' } });
    expect(dialog).toHaveTextContent('A repeating booking can run up to 12 months.');
    expect(within(dialog).getByRole('button', { name: /^Book/ })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Until'), { target: { value: '2026-12-14' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book 3 lessons' }));

    expect(sent[0]).toMatchObject({ repeat: true, everyWeeks: 2, until: '2026-12-14', picks: [{ date: '2026-11-16', startTime: '06:00' }] });
    expect(await screen.findByText('Mondays · 6:00 AM')).toBeInTheDocument();
    expect(screen.getByText('30 min · $50 · every 2 weeks, Nov 16 – Dec 14')).toBeInTheDocument();
    expect(screen.getByText('2 booked')).toBeInTheDocument();
    expect(screen.getByText('1 unavailable')).toBeInTheDocument();
  });

  test('a time already the skater’s is recognised and never booked twice', async () => {
    server(APPROVED, { dana: DANA_PAGE }, (request) => json(200, booked(request, { '2026-11-16 06:00': 'ALREADY_BOOKED' })));
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Book 1 lesson' }));

    expect(await screen.findByRole('heading', { name: 'Ava’s lessons, as they stand now' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Already booked for Ava' })).toBeInTheDocument();
  });

  test('a booking that fails is retried with the same key, so nothing is booked twice', async () => {
    let calls = 0;
    const { sent } = server(APPROVED, { dana: DANA_PAGE },
      (request) => (++calls <= 2 ? json(500, { error: 'SERVER', message: 'Something went wrong on our side. Try again.' }) : json(200, booked(request))));
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.click(screen.getByRole('button', { name: 'Book 1 lesson' }));

    // The website already retried once by itself; both attempts failed.
    expect(await screen.findByRole('heading', { name: 'We couldn’t confirm Ava’s booking' })).toBeInTheDocument();
    expect(screen.getByText('Not confirmed')).toBeInTheDocument();
    expect(screen.getByText('We couldn’t confirm your booking with Coach Dana')).toBeInTheDocument();
    expect(screen.getByText('Some lessons may have been booked. Try again to finish; nothing is booked twice.')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was booked/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: '1 lesson booked for Ava' })).toBeInTheDocument();
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((request) => request.idempotencyKey)).size).toBe(1);
  });
});

describe('more than one coach', () => {
  test('switching coach keeps the picks; booking sends one request per coach and reports each', async () => {
    const { sent } = server(TWO_COACHES, { dana: DANA_PAGE, ben: BEN_PAGE });
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));

    await userEvent.selectOptions(screen.getByLabelText('Coach'), 'ben');
    await userEvent.click(await screen.findByRole('button', { name: 'Tuesday, November 17: 1 open' }));
    await userEvent.click(await screen.findByRole('button', { name: /^5:00 PM/ }));
    expect(screen.getByText('Your picks with Coach Dana (1) are kept')).toBeInTheDocument();
    const picks = screen.getByRole('heading', { name: 'Your picks' }).closest('section')!;
    expect(picks).toHaveTextContent('Paid to each coach separately');

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    expect(dialog).toHaveTextContent('With 2 coaches.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Book 2 lessons' }));

    expect(await screen.findByRole('heading', { name: '2 lessons booked for Ava' })).toBeInTheDocument();
    expect(sent.map((request) => request.coachId)).toEqual(['dana', 'ben']);
    expect(sent[0]!.idempotencyKey).not.toBe(sent[1]!.idempotencyKey);
    expect(screen.getByText('Coach Dana')).toBeInTheDocument();
    expect(screen.getByText('Coach Ben')).toBeInTheDocument();
  });

  test('a time overlapping Ava’s lesson with another coach is marked, every clashing date is listed, and it still books (G-22)', async () => {
    const benLesson = (date: string) => ({ coachId: 'ben', coachFirstName: 'Ben', studentId: 'ava', studentName: 'Ava Park', date,
      startTime: '05:45', durationMinutes: 30, startsAtUtc: `${date}T11:45:00Z`, coachTz: 'America/Chicago' });
    // Ava with Ben at 5:45 on two Mondays, and with Dana at 7:00 (the same coach: never a clash).
    const page: BookingPage = { ...DANA_PAGE, skaterLessons: [benLesson('2026-11-16'), benLesson('2026-11-23'),
      { ...benLesson('2026-11-16'), coachId: 'dana', coachFirstName: 'Dana', startTime: '07:00' }] };
    const { sent } = server(TWO_COACHES, { dana: page, ben: BEN_PAGE });
    open('#/book/day/2026-11-16');

    const six = await screen.findByRole('button', { name: /^6:00 AM/ });
    expect(six).toHaveTextContent('Overlaps Ben 5:45 AM');
    expect(screen.getByRole('button', { name: /^7:30 AM/ })).not.toHaveTextContent('Overlaps');
    await userEvent.click(six);
    const picks = screen.getByRole('heading', { name: 'Your picks' }).closest('section')!;
    expect(picks).toHaveTextContent('overlaps');

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    expect(dialog).toHaveTextContent('1 clash with Ava’s other lessons');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Repeat these lessons/ }));
    fireEvent.change(within(dialog).getByLabelText('Until'), { target: { value: '2026-11-30' } });
    expect(dialog).toHaveTextContent('2 clashes with Ava’s other lessons');
    expect(dialog).toHaveTextContent('Mon, Nov 16');
    expect(dialog).toHaveTextContent('Mon, Nov 23');
    expect(dialog).not.toHaveTextContent('Mon, Nov 30');
    expect(dialog).toHaveTextContent('6:00 AM with Coach Dana overlaps the lesson at 5:45 AM with Coach Ben');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Book anyway · 3 lessons' }));
    expect(await screen.findByRole('heading', { name: /booked for Ava/ })).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ coachId: 'dana', repeat: true, until: '2026-11-30' });
  });

  test('a pick with one coach that overlaps a pick with another is listed as your pick', async () => {
    const ben: BookingPage = { ...BEN_PAGE, times: [{ ...BEN_PAGE.times[0]!, date: '2026-11-16', startTime: '05:45', endTime: '06:15' }] };
    server(TWO_COACHES, { dana: { ...DANA_PAGE, skaterLessons: [] }, ben: { ...ben, skaterLessons: [] } });
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.selectOptions(screen.getByLabelText('Coach'), 'ben');
    const early = await screen.findByRole('button', { name: /^5:45 AM/ });
    expect(early).toHaveTextContent('Overlaps Dana 6:00 AM');
    await userEvent.click(early);

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = screen.getByRole('dialog', { name: 'Book for Ava' });
    expect(dialog).toHaveTextContent('1 clash with Ava’s other lessons');
    expect(within(dialog).getByRole('button', { name: 'Book anyway · 2 lessons' })).toBeEnabled();
  });

  test('switching skater clears the picks', async () => {
    const both: Family = { ...TWO_COACHES, skaters: [TWO_COACHES.skaters[0]!, { ...TWO_COACHES.skaters[1]!,
      coaches: [{ coachId: 'dana', firstName: 'Dana', lastName: 'Whitfield', status: 'ACTIVE' }] }] };
    server(both, { dana: DANA_PAGE, ben: BEN_PAGE });
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Jack' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled());
    expect(screen.getByText('No times picked yet.')).toBeInTheDocument();
  });
});

describe('resubmitting without a series the failed attempt booked (Batch 24)', () => {
  const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };
  afterEach(() => vi.useRealTimers());

  const wednesday = (date: string): MyLesson => ({ ...LESSONS[0]!, coachId: 'dana', studentId: 'ava', studentName: 'Ava Park', coachFirstName: 'Dana',
    date, startTime: '16:00', startsAtUtc: `${date}T22:00:00Z`,
    coachTz: 'America/Chicago', requiredNoticeHours: 24, recurrenceId: 'wed', intervalWeeks: 1 });

  /** The first attempt (a repeating Wednesday 4:00 PM) fails twice after booking; the second books Monday 6:00 AM, repeating. */
  async function resubmit(options: { seriesKey?: (failedKey: string) => string; again?: string; change?: () => Promise<Response> } = {}) {
    let failedKey = '';
    const changes: unknown[] = [];
    const { sent, fetchMock } = server(APPROVED, { dana: DANA_PAGE }, (request) => {
      if (!failedKey) failedKey = request.idempotencyKey;
      return request.idempotencyKey === failedKey ? json(500, { error: 'SERVER', message: 'x' }) : json(200, booked(request));
    });
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/client/bookings' && init?.method === 'GET') {
        return json(200, { recent: [], upcoming: ['2026-11-18', '2026-11-25', '2026-12-02'].map(wednesday),
          series: [{ coachId: 'dana', recurrenceId: 'wed', studentId: 'ava', studentName: 'Ava Park', coachFirstName: 'Dana', weekday: 'WEDNESDAY',
            startTime: '16:00', intervalWeeks: 1, endDate: '2026-12-02', lessonsLeft: 3, lastLesson: '2026-12-02',
            requestKey: (options.seriesKey ?? ((key: string) => key))(failedKey) }] });
      }
      if (url === '/api/client/series/change') {
        changes.push(JSON.parse(init!.body as string));
        return options.change ? options.change() : json(200, { cancelled: 3, late: true, coachFirstName: 'Dana', studentName: 'Ava Park', endDate: '2026-12-02', intervalWeeks: 1, status: 'ENDED' });
      }
      return base(url, init);
    });
    const bookOne = async (day: string, name: RegExp) => {
      window.location.hash = `#/book/day/${day}`;
      await userEvent.click(await screen.findByRole('button', { name }));
      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      await userEvent.click(screen.getByRole('checkbox', { name: /Repeat/ }));
      fireEvent.change(screen.getByLabelText('Until'), { target: { value: '2026-12-02' } });
      await userEvent.click(screen.getByRole('button', { name: /^Book \d+ lessons?$/ }));
    };
    open('#/book/day/2026-11-18');
    await bookOne('2026-11-18', /^4:00 PM/);
    await screen.findByRole('heading', { name: 'We couldn’t confirm Ava’s booking' });
    await bookOne(options.again === 'same' ? '2026-11-18' : '2026-11-16', options.again === 'same' ? /^4:00 PM/ : /^6:00 AM/);
    await screen.findByRole('heading', { name: '1 lesson booked for Ava' });
    return { sent, changes };
  }

  test('asks about it, and Keep them leaves it booked', async () => {
    at('2026-11-10T15:00:00Z');
    const { changes } = await resubmit();
    expect(await screen.findByText('You also have Wednesdays at 4:00 PM booked')).toBeInTheDocument();
    expect(screen.getByText('From your earlier attempt (3 lessons). Do you still want them?')).toBeInTheDocument();
    expect(screen.queryByText(/late cancellation fee/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(screen.getByText('Kept. Those lessons stay booked.')).toBeInTheDocument();
    expect(screen.queryByText('You also have Wednesdays at 4:00 PM booked')).not.toBeInTheDocument();
    expect(changes).toEqual([]);
  });

  test('names a lesson inside the notice period on the card, and Cancel them stops the series in one tap', async () => {
    at('2026-11-17T15:00:00Z'); // Wednesday's 4:00 PM is 31 hours away…
    const { changes } = await resubmit();
    await screen.findByText('You also have Wednesdays at 4:00 PM booked');
    expect(screen.queryByText(/late cancellation fee/)).not.toBeInTheDocument();
    cleanup(); sessionStorage.clear();

    at('2026-11-17T23:00:00Z'); // …and now 23, with Coach Dana's day still Tuesday
    const second = await resubmit();
    expect(await screen.findByText('Wed, Nov 18 · 4:00 PM is less than 24 hours away. Cancelling it may incur a late cancellation fee from Coach Dana.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel them' }));
    expect(await screen.findByText('3 lessons on Wednesdays at 4:00 PM cancelled. Coach Dana has been told, because it’s a late cancellation.')).toBeInTheDocument();
    expect(second.changes).toEqual([{ coachId: 'dana', recurrenceId: 'wed', change: 'STOP' }]);
    expect(changes).toEqual([]);
  });

  test('today’s lesson is said to stay booked', async () => {
    at('2026-11-18T15:00:00Z');
    await resubmit();
    expect(await screen.findByText('From your earlier attempt (2 lessons after today). Do you still want them? Today’s lesson stays booked either way.')).toBeInTheDocument();
  });

  test('a cancel that fails says so and keeps asking', async () => {
    at('2026-11-10T15:00:00Z');
    await resubmit({ change: () => json(409, { error: 'CONFLICT', message: 'This changed while you were looking at it.' }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel them' }));
    expect(await screen.findByText('This changed while you were looking at it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep them' })).toBeEnabled();
  });

  test('never asks about a series another booking made, or one that’s in the new request', async () => {
    at('2026-11-10T15:00:00Z');
    await resubmit({ seriesKey: () => 'some-other-request' });
    await waitFor(() => expect(sessionStorage.getItem('bb.family.failedBookings')).toBe('[]'));
    expect(screen.queryByText(/You also have/)).not.toBeInTheDocument();
    cleanup(); sessionStorage.clear();

    await resubmit({ again: 'same' });
    await waitFor(() => expect(sessionStorage.getItem('bb.family.failedBookings')).toBe('[]'));
    expect(screen.queryByText(/You also have/)).not.toBeInTheDocument();
  });
});

describe('the result page after a refresh', () => {
  test('goes to My bookings, and Back doesn’t return to it', async () => {
    const { fetchMock } = server(APPROVED, { dana: DANA_PAGE });
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) => url === '/api/client/bookings'
      ? json(200, { recent: [], upcoming: [], series: [] }) : base(url, init));
    window.location.hash = '#/book';
    const pagesBefore = window.history.length;
    open('#/book/result');

    expect(await screen.findByRole('heading', { name: 'My bookings' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/bookings');
    expect(screen.queryByText('Nothing booked yet')).not.toBeInTheDocument();
    // Opening the result page added one entry; the move to My bookings replaced it.
    expect(window.history.length).toBe(pagesBefore + 1);
  });
});

test('the rules card says what paying late means, on both booking pages, only for a coach with a rule for it', async () => {
  const warning = 'Lessons unpaid 7 days after they end have a $10 late-payment fee, and booking with Dana pauses until they’re paid.';
  for (const page of ['#/book', '#/book/day/2026-11-16']) {
    server(APPROVED, { dana: { ...DANA_PAGE, late: { feeMinor: 1000, currency: 'USD', feeDays: 7, blockDays: 7 } } });
    open(page);
    const rules = (await screen.findByRole('heading', { name: 'Coach Dana’s rules' })).closest('section')!;
    expect(within(rules).getByText('Cancelling')).toBeInTheDocument();
    expect(within(rules).getByText('Paying')).toBeInTheDocument();
    expect(within(rules).getByText(warning)).toBeInTheDocument();
    cleanup();
  }
  server(APPROVED, { dana: { ...DANA_PAGE, late: { feeMinor: null, currency: 'USD', feeDays: null, blockDays: null } } });
  open('#/book');
  const rules = (await screen.findByRole('heading', { name: 'Coach Dana’s rules' })).closest('section')!;
  expect(within(rules).queryByText('Paying')).not.toBeInTheDocument();
});

describe('booking paused for an unpaid balance', () => {
  const PAUSED = 'Booking with Dana is paused until your balance is paid. Already paid? You can book again once Dana confirms it.';

  test('the message takes the place of the calendar and of a day’s times; the other coach can still be booked', async () => {
    server(TWO_COACHES, { dana: { ...DANA_PAGE, bookingPaused: true }, ben: BEN_PAGE });
    open('#/book');
    expect(await screen.findByRole('heading', { name: PAUSED })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Payments' })).toHaveAttribute('href', '#/payments');
    expect(screen.queryByRole('heading', { name: 'Months' })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Coach'), 'ben');
    expect(await screen.findByRole('heading', { name: 'Months' })).toBeInTheDocument();
    cleanup();
    open('#/book/day/2026-11-16');
    expect(await screen.findByRole('heading', { name: PAUSED })).toBeInTheDocument();
  });

  test('a page left open: the refusal is shown once, with no Try again', async () => {
    server(APPROVED, { dana: DANA_PAGE }, () => json(409, { error: 'BOOKING_PAUSED', message: PAUSED }));
    open('#/book/day/2026-11-16');
    await userEvent.click(await screen.findByRole('button', { name: /^6:00 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: /^7:30 AM/ }));
    await userEvent.click(screen.getByRole('button', { name: /Continue/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Book/ }));
    expect(await screen.findByRole('heading', { name: 'Nothing was booked for Ava' })).toBeInTheDocument();
    expect(screen.getAllByText(PAUSED)).toHaveLength(1);
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Payments' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});
