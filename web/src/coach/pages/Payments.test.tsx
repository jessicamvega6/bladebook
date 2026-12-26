import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { paymentsApi, type PausedFamilyDto, type PaymentRowDto, type PaymentsDto } from '../api';
import { Payments } from './Payments';

afterEach(() => vi.unstubAllGlobals());

const row = (startTime: string, fullName: string, o: Partial<PaymentRowDto> = {}): PaymentRowDto => ({
  date: '2026-11-16', startTime, durationMinutes: 30, studentId: fullName, fullName, familyName: 'Sarah Park', relationship: 'GUARDIAN',
  attendance: 'CHECKED_IN', amountMinor: 5000, currency: 'USD', status: 'UNPAID', paidVia: null, paidViaOther: null, sharedWith: [], closedYear: null, viewOnly: false, paidAt: null, lateCancel: null, ...o,
});

const VIEW: PaymentsDto = {
  rows: [row('06:00', 'Ava Park'), row('06:30', 'Jack Park', { attendance: 'NO_SHOW' }), row('07:00', 'Mia Rossi', { status: 'PAID', paidVia: 'VENMO', paidAt: '2026-11-16T14:00:00Z' }),
    row('07:30', 'Leo Martin', { status: 'WAIVED', attendance: 'NOT_RECORDED' })],
  totals: { unpaid: { USD: 10000 }, unpaidCount: 2, paid: { USD: 5000 }, paidCount: 1, noShows: 1, noShowsUnpaid: { USD: 5000 }, notRecorded: 1 },
  choices: ['VENMO', 'OTHER'], currency: 'USD', thisYear: 2026,
};

function serve(onPost: (path: string, body: Record<string, unknown>) => Response = (_path, body) =>
  new Response(JSON.stringify(row(body.startTime as string, body.studentId as string, { status: 'PAID',
    paidVia: (body.paidVia as PaymentRowDto['paidVia']) ?? null,
    paidViaOther: (body.paidViaOther as string | null) ?? null })), { status: 200 }), paused: () => PausedFamilyDto[] = () => []) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      posts.push({ path: url, body });
      return Promise.resolve(onPost(url, body));
    }
    if (url === '/api/coach/booking-blocks') return Promise.resolve(new Response(JSON.stringify({ families: paused() }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify(VIEW), { status: 200 }));
  }));
  return posts;
}

/** For a test's own fetch: no family is waiting for an answer. */
const nonePaused = (url: string) => (url === '/api/coach/booking-blocks' ? new Response('{"families":[]}', { status: 200 }) : null);

const pick = () => {
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-16' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-16' } });
};

test('a date range shows the figures and the unpaid lessons; All shows paid and waived too', async () => {
  serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  expect(await screen.findByRole('heading', { name: 'Unpaid lessons' })).toBeInTheDocument();
  expect(document.querySelectorAll('.stat')[0]).toHaveTextContent('Unpaid$1002 lessons');
  expect(screen.getByText('No-shows').closest('.stat')).toHaveTextContent('$50 unpaid');
  expect(screen.getByRole('link', { name: 'Check attendance' })).toHaveAttribute('href', '#/lessons');
  expect(screen.getAllByRole('row')).toHaveLength(3); // header + 2 unpaid
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  const mia = screen.getByText('Mia Rossi').closest('tr')!;
  expect(mia).toHaveTextContent('Venmo · Change');
  expect(within(mia).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  // Waived is final (R7): no Undo.
  const leo = screen.getByText('Leo Martin').closest('tr')!;
  expect(leo).toHaveTextContent('Final');
  expect(within(leo).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

/** The ranges the page asked the server for, in order: "from..to". */
const rangesAsked = () => (fetch as unknown as { mock: { calls: Array<[string, RequestInit?]> } }).mock.calls
  .filter(([url, init]) => url.includes('from=') && init?.method !== 'POST')
  .map(([url]) => { const asked = new URL(url, 'http://x').searchParams; return `${asked.get('from')}..${asked.get('to')}`; });

test('the page opens on every unpaid lesson, a year back to today, with All unpaid pressed', async () => {
  serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Unpaid lessons' })).toBeInTheDocument();
  expect(rangesAsked()).toEqual(['2025-11-20..2026-11-20']);
  expect(screen.getByRole('button', { name: 'All unpaid' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('From')).toHaveValue('2025-11-20');
  expect(screen.getByLabelText('To')).toHaveValue('2026-11-20');
});

test('Today, This week (Sunday to Saturday) and This month fill the dates; All unpaid goes back to Unpaid', async () => {
  serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  await screen.findByRole('heading', { name: 'Unpaid lessons' });

  await userEvent.click(screen.getByRole('button', { name: 'Today' }));
  await userEvent.click(screen.getByRole('button', { name: 'This week' }));
  expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'All unpaid' })).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(screen.getByRole('button', { name: 'This month' }));
  await waitFor(() => expect(rangesAsked().slice(1)).toEqual(['2026-11-20..2026-11-20', '2026-11-15..2026-11-21', '2026-11-01..2026-11-30']));

  // A range picked by hand presses none of them.
  pick();
  expect(screen.queryByRole('button', { pressed: true, name: /Today|This week|This month|All unpaid/ })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  await userEvent.click(screen.getByRole('button', { name: 'All unpaid' }));
  expect(screen.getByRole('button', { name: 'Unpaid' })).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByRole('heading', { name: 'Unpaid lessons' })).toBeInTheDocument();
});

test('Mark paid asks how they paid, from the coach’s types and Other, and says what was recorded', async () => {
  const posts = serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Mark paid' }));
  const dialog = screen.getByRole('dialog', { name: 'Mark paid' });
  expect(within(dialog).getAllByRole('button').map((button) => button.textContent))
    .toEqual(['Venmo', 'Other', 'Cancel', 'Mark paid']);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Venmo' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
  expect(await screen.findByText('Ava Park, Nov 16: marked paid by Venmo.')).toBeInTheDocument();
  expect(posts).toEqual([{ path: '/api/coach/payments/paid', body: { date: '2026-11-16', startTime: '06:00', studentId: 'Ava Park', paidVia: 'VENMO',
    paidViaOther: null, seen: { status: 'UNPAID', paidAt: null, paidVia: null, lateFeeMinor: 0 } } }]);
});

test('Other opens a box for what they used, sent and shown with it; no tick above the title', async () => {
  const posts = serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Mark paid' }));
  const dialog = screen.getByRole('dialog', { name: 'Mark paid' });
  expect(dialog.querySelector('.dialog__icon')).toBeNull();
  expect(within(dialog).queryByLabelText(/What did they use/)).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Other' }));
  const box = within(dialog).getByLabelText(/What did they use/);
  expect(box).toHaveAttribute('maxLength', '40');
  await userEvent.type(box, ' Zelle ');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
  expect(await screen.findByText('Ava Park, Nov 16: marked paid by Other: Zelle.')).toBeInTheDocument();
  expect(posts[0]!.body).toMatchObject({ paidVia: 'OTHER', paidViaOther: 'Zelle' });
});

test('What Other was is dropped when another type is picked instead', async () => {
  const posts = serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Mark paid' }));
  const dialog = screen.getByRole('dialog', { name: 'Mark paid' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Other' }));
  await userEvent.type(within(dialog).getByLabelText(/What did they use/), 'Zelle');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Venmo' }));
  expect(within(dialog).queryByLabelText(/What did they use/)).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Mark paid' }));
  await screen.findByText('Ava Park, Nov 16: marked paid by Venmo.');
  expect(posts[0]!.body).toMatchObject({ paidVia: 'VENMO', paidViaOther: null });
});

test('Change on a lesson paid by Other opens with what it was, and the table shows it', async () => {
  const view = { ...VIEW, rows: [row('07:00', 'Mia Rossi', { status: 'PAID', paidVia: 'OTHER', paidViaOther: 'Zelle', paidAt: '2026-11-16T14:00:00Z' })] };
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify(view), { status: 200 }))));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  await screen.findByRole('heading', { name: 'Unpaid lessons' });
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  const mia = screen.getByText('Mia Rossi').closest('tr')!;
  expect(within(mia).getByText(/Other: Zelle/)).toBeInTheDocument();
  await userEvent.click(within(mia).getByRole('link', { name: 'Change' }));
  expect(within(screen.getByRole('dialog')).getByLabelText(/What did they use/)).toHaveValue('Zelle');
});

test('a write carries the lesson as the page showed it, so a change made in another window is caught', async () => {
  const posts = serve();
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  await screen.findByRole('heading', { name: 'Unpaid lessons' });
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  const mia = screen.getByText('Mia Rossi').closest('tr')!;
  await userEvent.click(within(mia).getByRole('link', { name: 'Change' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Other' }));
  await userEvent.click(within(dialog).getAllByRole('button').at(-1)!);
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].body).toEqual({ date: '2026-11-16', startTime: '07:00', studentId: 'Mia Rossi', paidVia: 'OTHER',
    paidViaOther: null, seen: { status: 'PAID', paidAt: '2026-11-16T14:00:00Z', paidVia: 'VENMO', lateFeeMinor: 0 } });
});

test('Waive always asks first, and a lesson changed elsewhere says so', async () => {
  const posts = serve((path) => (path.endsWith('/waive')
    ? new Response(JSON.stringify({ error: 'CONFLICT', message: 'This lesson changed in another window. Reload the page and try again.' }), { status: 409 })
    : new Response('{}', { status: 200 })));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Waive' }));
  const dialog = screen.getByRole('dialog', { name: 'Waive this lesson?' });
  expect(dialog).toHaveTextContent('The family won’t owe anything for it. This can’t be undone.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it unpaid' }));
  expect(posts).toEqual([]);
  await userEvent.click(within(ava).getByRole('button', { name: 'Waive' }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Waive lesson' }));
  expect(await screen.findByText('This lesson changed in another window. Reload the page and try again.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('Undo on a payment that counted in a closed year asks first; other paid lessons undo at once', async () => {
  // Owner, 2026-11-16: the server says which payments counted in a closed year; the page never works it out.
  const view: PaymentsDto = { ...VIEW, rows: [row('06:00', 'Ava Park', { date: '2025-12-29', status: 'PAID', closedYear: 2025, amountMinor: 4500 }),
    row('07:00', 'Mia Rossi', { status: 'PAID', paidVia: 'VENMO' })] };
  const posts: string[] = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      posts.push(`${url} ${body.studentId as string}`);
      return Promise.resolve(new Response(JSON.stringify(row(body.startTime as string, body.studentId as string)), { status: 200 }));
    }
    return Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify(view), { status: 200 }));
  }));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  await screen.findByRole('heading', { name: 'Unpaid lessons' });
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Undo' }));
  const dialog = screen.getByRole('dialog', { name: 'Undo a payment from 2025?' });
  expect(dialog).toHaveTextContent('2025 is closed, so its figures won’t change. Undoing this takes $45 off 2026’s figures, in this month.');
  expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancel', 'Undo payment']);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(posts).toEqual([]);
  await userEvent.click(within(ava).getByRole('button', { name: 'Undo' }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Undo payment' }));
  expect(await screen.findByText('Ava Park, Dec 29: back to unpaid.')).toBeInTheDocument();
  expect(posts).toEqual(['/api/coach/payments/undo Ava Park']);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  await userEvent.click(within(screen.getByText('Mia Rossi').closest('tr')!).getByRole('button', { name: 'Undo' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await waitFor(() => expect(posts).toEqual(['/api/coach/payments/undo Ava Park', '/api/coach/payments/undo Mia Rossi']));
});

test('a lesson from before last year is view only: a paid one says so, an unpaid one offers Waive alone', async () => {
  // G-39, Batch 27 (owner, 2026-11-15 and 2026-11-16): the server says which rows are view only.
  const view: PaymentsDto = { ...VIEW, rows: [
    row('06:00', 'Ava Park', { date: '2024-12-30', status: 'PAID', paidVia: 'VENMO', viewOnly: true }),
    row('06:30', 'Jack Park', { date: '2024-12-30', viewOnly: true }),
    row('07:00', 'Mia Rossi', { date: '2024-12-30', status: 'WAIVED', viewOnly: true }),
    row('07:30', 'Leo Martin', { date: '2025-01-06', status: 'PAID', paidVia: 'VENMO' })] };
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify(view), { status: 200 }))));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  await screen.findByRole('heading', { name: 'Unpaid lessons' });
  await userEvent.click(screen.getByRole('button', { name: 'All' }));

  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  expect(within(ava).queryAllByRole('button')).toEqual([]);
  expect(within(ava).getByText('View only')).toHaveAttribute('title', 'Lessons from before January 1, 2025 can be viewed but not changed.');
  expect(within(ava).getByText('Venmo')).toBeInTheDocument();                 // how they paid still shows…
  expect(within(ava).queryByRole('link')).not.toBeInTheDocument();              // …but can't be changed

  const jack = screen.getByText('Jack Park').closest('tr')!;
  expect(within(jack).getAllByRole('button').map((button) => button.textContent)).toEqual(['Waive']);
  expect(within(screen.getByText('Mia Rossi').closest('tr')!).getByText('Final')).toBeInTheDocument();

  const leo = screen.getByText('Leo Martin').closest('tr')!;                    // last year's lesson stays editable
  expect(within(leo).getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  expect(within(leo).getByRole('link', { name: 'Change' })).toBeInTheDocument();
});

test('a family’s late cancellation is listed as Cancelled late, and Waive marks the money as not owed ie:waved', async () => {
  const key = 'CANCELLED#2026-11-15T14:30:00Z#b1#SEAT#2026-11-16#06:00#ava';
  const late = row('06:00', 'Ava Park', { attendance: null, lateCancel: { key, cancelledAt: '2026-11-15T08:30', noticeHours: 21 } });
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      posts.push({ url, body });
      return Promise.resolve(new Response(JSON.stringify({ ...late, status: 'WAIVED' }), { status: 200 }));
    }
    return Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify({ ...VIEW, rows: [late, row('06:00', 'Ava Park')] }), { status: 200 }));
  }));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();

  const rows = (await screen.findAllByText('Ava Park')).map((name) => name.closest('tr')!);
  expect(rows).toHaveLength(2);
  const cancelled = rows.find((tr) => tr.textContent!.includes('Cancelled late'))!;
  expect(cancelled).toHaveTextContent('Cancelled Sun, Nov 15, 8:30 AM · 21 hours’ notice');
  expect(cancelled).toHaveTextContent('$50Unpaid');
  await userEvent.click(within(cancelled).getByRole('button', { name: 'Waive' }));
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Waive this lesson?' })).getByRole('button', { name: /^Waive/ }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].url).toMatch(/\/payments\/waive$/);
  expect(posts[0].body).toMatchObject({ lateCancelKey: key, seen: { status: 'UNPAID', paidAt: null, paidVia: null, lateFeeMinor: 0 } });
});

test('a lesson the family reported paid shows as "Rported Paid" and confirming it sets it as paid by that type ', async () => {
  const view = { ...VIEW, rows: [row('06:00', 'Ava Park', { report: { via: 'VENMO', at: '2026-11-16T18:00:00Z' } })] };
  vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify(view), { status: 200 }))));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  expect(within(ava).getByText('Reported paid')).toBeInTheDocument();
  expect(within(ava).getByText('Venmo · Nov 16 · by the family')).toBeInTheDocument();
  expect(within(ava).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();
  await userEvent.click(within(ava).getByRole('button', { name: 'Confirm paid' }));
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Venmo' })).toHaveAttribute('aria-pressed', 'true');
});

test('a late lesson is owed as one amount, split out; its fee can be waived alone, after asking', async () => {
  const late = row('06:00', 'Ava Park', { amountMinor: 6000, lateFee: { minor: 1000, waived: false } });
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  let rows = [late, row('06:30', 'Jack Park', { lateFee: { minor: 1000, waived: true } })];
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });
      const after = { ...late, amountMinor: 5000, lateFee: { minor: 1000, waived: true } };
      rows = [after];
      return Promise.resolve(new Response(JSON.stringify(after), { status: 200 }));
    }
    return Promise.resolve(nonePaused(url) ?? new Response(JSON.stringify({ ...VIEW, rows }), { status: 200 }));
  }));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} feeDays={7} onError={vi.fn()} />);
  pick();

  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  expect(ava).toHaveTextContent('$60.00($50.00 + $10.00 late-payment fee)');
  const jack = screen.getByText('Jack Park').closest('tr')!;
  expect(jack).toHaveTextContent('$50.00$10.00 late-payment fee waived');
  expect(within(jack).queryByRole('button', { name: /fee/ })).not.toBeInTheDocument();
  expect(screen.getByText(/still unpaid 7 days after it ends, at 2 AM Central time/)).toBeInTheDocument();

  await userEvent.click(within(ava).getByRole('button', { name: 'Waive $10 fee' }));
  const dialog = screen.getByRole('dialog', { name: 'Waive the $10.00 late-payment fee?' });
  expect(dialog).toHaveTextContent('$60.00 ($50.00 + $10.00 late-payment fee)');
  expect(dialog).toHaveTextContent('Ava’s lesson will still be owed at $50.00.This can’t be undone.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
  expect(posts).toHaveLength(0);
  await userEvent.click(within(ava).getByRole('button', { name: 'Waive $10 fee' }));
  await userEvent.click(screen.getByRole('button', { name: 'Waive fee' }));
  expect(await screen.findByText('Ava Park, Nov 16: late-payment fee waived. Still owed at $50.00.')).toBeInTheDocument();
  expect(posts[0]!.url).toBe('/api/coach/payments/waive-fee');
  expect(posts[0]!.body).toMatchObject({ seen: { status: 'UNPAID', lateFeeMinor: 1000 } });
});

const ROSSIS: PausedFamilyDto = { studentId: 'mia', skaters: [{ name: 'Ava R.', lessons: 0 }, { name: 'Leah R.', lessons: 1 }, { name: 'Mia R.', lessons: 2 }], sharedLessons: 0 };

test('a paused family’s banner names its skaters; Keep clears it', async () => {
  let families = [ROSSIS];
  const posts = serve(() => { families = []; return new Response(null, { status: 204 }); }, () => families);
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  const title = await screen.findByText('Ava R., Leah R. and Mia R.: booking paused for an unpaid balance.');
  expect(title.closest('.banner')).toHaveTextContent('Keep or cancel their upcoming lessons? Leah R. (1 lesson), Mia R. (2 lessons)');
  await userEvent.click(screen.getByRole('button', { name: 'Keep lessons' }));
  expect(await screen.findByText('Lessons kept: Leah R. (1 lesson), Mia R. (2 lessons).')).toBeInTheDocument();
  expect(posts).toEqual([{ path: '/api/coach/booking-blocks/keep', body: { studentId: 'mia' } }]);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep lessons' })).not.toBeInTheDocument());
});

test('Cancel lessons asks first, says when a lesson is shared, and sends nothing on Go back', async () => {
  let families = [{ ...ROSSIS, sharedLessons: 1 }];
  const posts = serve(() => { families = []; return new Response(JSON.stringify({ lessonsCancelled: 3 }), { status: 200 }); }, () => families);
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel lessons' }));
  const dialog = screen.getByRole('dialog', { name: 'Cancel lessons for Leah R. (1 lesson) and Mia R. (2 lessons)?' });
  expect(dialog).toHaveTextContent('1 of these lessons is shared with another skater.');
  expect(dialog).toHaveTextContent('This can’t be undone.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
  expect(posts).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Cancel lessons' }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel lessons' }));
  expect(await screen.findByText('Lessons cancelled: Leah R. (1 lesson), Mia R. (2 lessons). We’ve emailed the family.')).toBeInTheDocument();
  expect(posts).toEqual([{ path: '/api/coach/booking-blocks/cancel', body: { studentId: 'mia' } }]);
});

test('an answer that is no longer wanted says so and the banner goes', async () => {
  let families = [ROSSIS];
  serve(() => { families = []; return new Response(JSON.stringify({ error: 'CONFLICT', message: 'This has already been answered.' }), { status: 409 }); }, () => families);
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Keep lessons' }));
  expect(await screen.findByText('This has already been answered.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Keep lessons' })).not.toBeInTheDocument());
});

test('after a Cancel answer, a payment that lifts the pause says the lessons don’t come back', async () => {
  serve((_path, body) => new Response(JSON.stringify(row(body.startTime as string, 'Ava Park', { status: 'WAIVED',
    bookingPause: { paused: false, skaters: ['Ava P.', 'Jack P.'], lessonsCancelled: true } })), { status: 200 }));
  render(<Payments today="2026-11-20" api={paymentsApi('t')} onError={vi.fn()} />);
  pick();
  const ava = (await screen.findByText('Ava Park')).closest('tr')!;
  await userEvent.click(within(ava).getByRole('button', { name: 'Waive' }));
  await userEvent.click(screen.getByRole('button', { name: 'Waive lesson' }));
  const note = (await screen.findByText('Ava Park, Nov 16: waived.')).closest('.banner')!;
  expect(note).toHaveTextContent('Ava P. and Jack P. can book again. The lessons you cancelled can’t be brought back. Any recurring lessons will need to be booked again.');
});
