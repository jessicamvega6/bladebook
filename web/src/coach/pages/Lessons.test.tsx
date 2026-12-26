import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { lessonsApi, type CancelledDto, type CancelledPageDto, type PastLessonDto } from '../api';
import { Lessons, noticeText } from './Lessons';

afterEach(() => vi.unstubAllGlobals());

const past = (startTime: string, fullName: string, status: PastLessonDto['skater']['status']): PastLessonDto => ({
  date: '2026-11-16', startTime, durationMinutes: 30, sharedWith: [],
  skater: { studentId: fullName, shortName: fullName, fullName, familyName: 'Sarah Park', status, outcomeAt: null },
});

const NONE_CANCELLED: CancelledPageDto = { rows: [], total: 0, late: 0, page: 0, pages: 1 };
const isCancelled = (url: string) => url.includes('/lessons/cancelled');

test('a date range lists every lesson that happened, flags unrecorded ones, and corrects attendance', async () => {
  const puts: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      puts.push(JSON.parse(init.body as string));
      return Promise.resolve(new Response(JSON.stringify({ ...past('06:30', 'Jack Park', 'NO_SHOW').skater }), { status: 200 }));
    }
    if (isCancelled(_url)) return Promise.resolve(new Response(JSON.stringify(NONE_CANCELLED), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify([past('06:00', 'Ava Park', 'CHECKED_IN'), past('06:30', 'Jack Park', 'NOT_RECORDED')]), { status: 200 }));
  }));
  render(<Lessons today="2026-11-20" api={lessonsApi('t')} onError={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-16' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-16' } });

  expect(await screen.findByText('1 lesson has no attendance')).toBeInTheDocument();
  const card = screen.getByRole('heading', { name: '2 lessons' }).closest('section')!;
  expect(card).toHaveTextContent('Nov 16, 2026 – Nov 16, 2026 · 1 attended · 0 no-show · 1 not recorded');
  const jack = within(card).getByText('Jack Park').closest('.row') as HTMLElement;
  expect(jack).toHaveClass('row--attn');
  await userEvent.click(within(jack).getByRole('button', { name: 'No-show' }));
  expect(await screen.findByText('Jack Park, Nov 16 6:30 AM: marked no-show.')).toBeInTheDocument();
  expect(puts).toEqual([{ date: '2026-11-16', startTime: '06:30', studentId: 'Jack Park', outcome: 'NO_SHOW' }]);
  await waitFor(() => expect(within(jack).getByRole('button', { name: 'No-show' })).toHaveAttribute('aria-pressed', 'true'));
});

test('an end before the start is refused and nothing is fetched for it', async () => {
  const fetchMock = vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(isCancelled(url) ? NONE_CANCELLED : []), { status: 200 })));
  vi.stubGlobal('fetch', fetchMock);
  render(<Lessons today="2026-11-20" api={lessonsApi('t')} onError={vi.fn()} />);
  await screen.findByText('No lessons in this range');
  fetchMock.mockClear();
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-10' } });
  expect(screen.getByText('The end date is before the start date.')).toBeInTheDocument();
  expect(screen.getByText('Pick a date range')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('the page opens on this week, Sunday to Saturday; Today and This month fill the dates', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    if (!isCancelled(url)) urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(isCancelled(url) ? NONE_CANCELLED : []), { status: 200 }));
  }));
  render(<Lessons today="2026-11-20" api={lessonsApi('t')} onError={vi.fn()} />);
  await screen.findByText('No lessons in this range');
  expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('From')).toHaveValue('2026-11-15');
  expect(screen.getByLabelText('To')).toHaveValue('2026-11-21');
  expect(screen.queryByRole('button', { name: 'All unpaid' })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Today' }));
  expect(screen.getByLabelText('From')).toHaveValue('2026-11-20');
  expect(screen.getByLabelText('To')).toHaveValue('2026-11-20');
  await userEvent.click(screen.getByRole('button', { name: 'This month' }));
  expect(screen.getByLabelText('From')).toHaveValue('2026-11-01');
  expect(screen.getByLabelText('To')).toHaveValue('2026-11-30');
  await waitFor(() => expect(urls.some((url) => url.includes('from=2026-11-01') && url.includes('to=2026-11-30'))).toBe(true));
});

// ------------------------------------------------------------------ the Cancelled tab (Batch 36)

const cancel = (over: Partial<CancelledDto>): CancelledDto => ({
  date: '2026-10-09', startTime: '16:00', durationMinutes: 30, studentId: 's', shortName: 'Noah C.', fullName: 'Noah Chen',
  familyName: 'Mei Chen', cause: 'FAMILY', timeOffName: null, cancelledAt: '2026-10-08T19:10', noticeHours: 21, charge: null, ...over,
});

function stub(pages: (page: number) => CancelledPageDto) {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    urls.push(url);
    if (isCancelled(url)) return Promise.resolve(new Response(JSON.stringify(pages(Number(new URL(url, 'http://x').searchParams.get('page')))), { status: 200 }));
    return Promise.resolve(new Response('[]', { status: 200 }));
  }));
  return urls;
}

async function openCancelled() {
  render(<Lessons today="2026-11-20" api={lessonsApi('t')} onError={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-10-05' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-10-14' } });
  await userEvent.click(await screen.findByRole('button', { name: /^Cancelled · / }));
}

test('the Cancelled tab lists each cause, marks the late one and links it to Payments', async () => {
  stub(() => ({ total: 5, late: 1, page: 0, pages: 1, rows: [
    cancel({ studentId: 'p', fullName: 'Priya Rao', familyName: 'Priya Rao', date: '2026-10-07', cause: 'COACH', cancelledAt: '2026-10-05T09:30' }),
    cancel({ studentId: 'n', charge: 'UNPAID' }),
    cancel({ studentId: 'e', fullName: 'Ella Alvarez', date: '2026-10-10', cause: 'SCHEDULE' }),
    cancel({ studentId: 's', fullName: 'Sam Rivera', date: '2026-10-12', noticeHours: 72 }),
    cancel({ studentId: 'l', fullName: 'Leo Martin', date: '2026-10-13', cause: 'TIME_OFF', timeOffName: 'Thanksgiving' }),
  ] }));
  await openCancelled();

  const card = (await screen.findByRole('heading', { name: '5 cancelled lessons' })).closest('section')!;
  expect(card).toHaveTextContent('Oct 5, 2026 – Oct 14, 2026 · 1 cancelled late, which you may charge on Payments · the rest are never charged');
  const noah = within(card).getByText('Noah Chen').closest('.row') as HTMLElement;
  expect(noah).toHaveClass('row--late');
  expect(noah).toHaveTextContent('Cancelled late');
  expect(noah).toHaveTextContent('Cancelled Thu, Oct 8, 7:10 PM · 21 hours’ notice');
  expect(within(noah).getByRole('link', { name: 'Charge or waive on Payments' })).toHaveAttribute('href', '#/payments');
  expect(within(card).getByText('Priya Rao').closest('.row')).toHaveTextContent('You cancelled itNot charged');
  expect(within(card).getByText('Ella Alvarez').closest('.row')).toHaveTextContent('Schedule change');
  expect(within(card).getByText('Sam Rivera').closest('.row')).toHaveTextContent('By the family · 3 days’ notice');
  expect(within(card).getByText('Leo Martin').closest('.row')).toHaveTextContent('Time off: Thanksgiving');
});

test('a paid or waived late cancellation shows its status, not the link', async () => {
  stub(() => ({ total: 2, late: 2, page: 0, pages: 1, rows: [cancel({ studentId: 'a', charge: 'PAID' }), cancel({ studentId: 'b', fullName: 'Owen B', charge: 'WAIVED' })] }));
  await openCancelled();
  await screen.findByRole('heading', { name: '2 cancelled lessons' });
  expect(screen.getByText('Paid')).toBeInTheDocument();
  expect(screen.getByText('Waived')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Charge or waive on Payments' })).not.toBeInTheDocument();
});

test('more than 50 are shown 50 to a page with Previous and Next', async () => {
  const urls = stub((page) => ({ total: 64, late: 0, page, pages: 2,
    rows: Array.from({ length: page === 0 ? 50 : 14 }, (_, index) => cancel({ studentId: `s${page}-${index}`, fullName: `Skater ${page * 50 + index + 1}`, cause: 'TIME_OFF' })) }));
  await openCancelled();
  expect(await screen.findByText('1–50 of 64')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('51–64 of 64')).toBeInTheDocument();
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  expect(urls.some((url) => url.includes('/lessons/cancelled') && url.endsWith('page=1'))).toBe(true);
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
});

test('an empty range says nothing was cancelled', async () => {
  stub(() => NONE_CANCELLED);
  await openCancelled();
  expect(await screen.findByText('Nothing cancelled in this range')).toBeInTheDocument();
});

test('the notice reads in hours under two days, then whole days', () => {
  expect(noticeText(1)).toBe('1 hour’s');
  expect(noticeText(21)).toBe('21 hours’');
  expect(noticeText(47)).toBe('47 hours’');
  expect(noticeText(48)).toBe('2 days’');
  expect(noticeText(141)).toBe('5 days’');
});
