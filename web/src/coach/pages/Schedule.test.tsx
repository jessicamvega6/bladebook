import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fakes, MFA_CODE } from '../../test/fakeAuth';
import { scheduleApi, type PreviewDto, type Profile, type ScheduleDto, type TempDto, type TemplateDto } from '../api';
import { ChooseDates, DeleteDates, ScheduleEditor, ScheduleHub, TimeOffForm, WeeklyEditor } from './Schedule';

const PROFILE: Profile = {
  firstName: 'Dana', lastName: 'Whitfield', initials: 'DW', loginEmail: 'dana@gmail.com', businessEmail: 'dana@gmail.com',
  pendingBusinessEmail: null, emails: [], phone: null, coachTimezone: 'America/Chicago', currency: 'USD', requiredNoticeHours: 24,
  coachCode: '7K2Q-M9XT', codeWorks: true, paymentInstructions: null, paymentTypes: [], showPhone: false, showEmail: false, emailSwitches: { morning: true, unpaid: true, lateCancellation: true },
  latePayments: { feeOn: false, feeMinor: null, feeDays: null, blockOn: false, blockDays: null, blockAcknowledged: null },
};

const MORNING: TemplateDto = {
  seq: 1, name: 'Morning ice', startTime: '06:00', endTime: '08:00', lessonMinutes: 30, priceMinor: 5000, maxSkaters: 1,
  iceType: 'BFSC_FREESTYLE', days: [1, 3], off: {},
};

function json(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

const NOTHING: PreviewDto = { cancel: [], reprice: [], kept: [], checkedIn: [], families: 0, big: [] };

function serve(schedule: ScheduleDto, onPut?: (body: { scheduleVersion: number; templates: TemplateDto[] }, auth: string) => Promise<Response>,
  extra: { preview?: PreviewDto; temps?: TempDto[]; onTemp?: (body: TempDto, method: string) => Promise<Response> } = {}) {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/coach/schedule/preview' || url === '/api/coach/schedule/temps/preview') return json(200, extra.preview ?? NOTHING);
    if (url === '/api/coach/schedule/temps' && (!init?.method || init.method === 'GET')) return json(200, extra.temps ?? []);
    if (url.startsWith('/api/coach/schedule/temps/') && (!init?.method || init.method === 'GET')) {
      return json(200, (extra.temps ?? []).find((temp) => url.endsWith(`/${temp.tempId}`)) ?? {});
    }
    if (url.startsWith('/api/coach/schedule/temps') && extra.onTemp) return extra.onTemp(JSON.parse(init!.body as string), init!.method!);
    if (url === '/api/coach/schedule' && (!init?.method || init.method === 'GET')) return json(200, schedule);
    if (url === '/api/coach/schedule' && init?.method === 'PUT' && onPut) {
      return onPut(JSON.parse(init.body as string), new Headers(init.headers).get('Authorization') ?? '');
    }
    return json(500, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const editor = (over: Partial<Parameters<typeof WeeklyEditor>[0]> = {}) => {
  const props = { api: scheduleApi('old'), profile: PROFILE, onSaved: vi.fn(), onToken: vi.fn(), onError: vi.fn(), ...over };
  render(<WeeklyEditor {...props} />);
  return props;
};

test('a coach with no schedule starts with one empty block and is told what it needs', async () => {
  serve({ scheduleVersion: 0, exists: false, templates: [] });
  editor();

  expect(await screen.findByRole('heading', { name: 'Edit Block 1' })).toBeInTheDocument();
  expect(screen.getByLabelText('Starts')).toHaveValue('05:00');
  expect(screen.getByLabelText('Ends')).toHaveValue('19:00');
  expect(screen.getByLabelText('Lesson length')).toHaveValue('');
  const problems = screen.getByRole('alert');
  expect(problems).toHaveTextContent('Block 1 needs a lesson length.');
  expect(problems).toHaveTextContent('Block 1 has no ice type. Pick one.');
  expect(screen.getByRole('button', { name: /Review changes/ })).toBeDisabled();
});

test('times run 12:00 AM to 11:45 PM in quarter hours (S3)', async () => {
  serve({ scheduleVersion: 0, exists: false, templates: [] });
  editor();
  const starts = await screen.findByLabelText('Starts');
  const options = within(starts).getAllByRole('option').map((option) => option.textContent);
  expect(options[0]).toBe('12:00 AM');
  expect(options[options.length - 1]).toBe('11:45 PM');
  expect(options).toHaveLength(96); // no blank choice
});

test('building a week and saving sends the templates with the version it opened', async () => {
  let sent: { scheduleVersion: number; templates: TemplateDto[] } | undefined;
  serve({ scheduleVersion: 0, exists: false, templates: [] }, (body) => { sent = body; return json(200, { ...body, scheduleVersion: 1, exists: true }); });
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Block 1' });

  await userEvent.type(screen.getByLabelText(/^Name/), 'Morning ice');
  await userEvent.selectOptions(screen.getByLabelText('Starts'), '06:00');
  await userEvent.selectOptions(screen.getByLabelText('Ends'), '08:00');
  await userEvent.selectOptions(screen.getByLabelText('Lesson length'), '30');
  await userEvent.type(screen.getByLabelText('Price per lesson'), '45.01');
  await userEvent.selectOptions(screen.getByLabelText('Ice type'), 'PUBLIC');
  await userEvent.click(screen.getByRole('button', { name: 'Mon' }));

  expect(screen.getByText('No clashes · 4 lessons a week')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  expect(screen.getByRole('heading', { name: 'Review your changes' })).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));

  await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
  expect(sent).toEqual({ scheduleVersion: 0, templates: [{ seq: 1, name: 'Morning ice', startTime: '06:00', endTime: '08:00',
    lessonMinutes: 30, priceMinor: 4501, maxSkaters: 1, iceType: 'PUBLIC', days: [1], off: {} }] });
});

test('a new block starts 5:00 AM to 7:00 PM with length and days cleared and the next number (S2, S4)', async () => {
  serve({ scheduleVersion: 3, exists: true, templates: [{ ...MORNING, seq: 4 }] });
  editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });

  await userEvent.click(screen.getByRole('button', { name: /Add a block/ }));

  expect(screen.getByRole('heading', { name: 'Edit Block 5' })).toBeInTheDocument();
  expect(screen.getByLabelText(/^Name/)).toHaveAttribute('placeholder', 'Block 5');
  expect(screen.getByLabelText('Starts')).toHaveValue('05:00');
  expect(screen.getByLabelText('Ends')).toHaveValue('19:00');
  expect(screen.getByLabelText('Lesson length')).toHaveValue('');
  expect(screen.queryAllByRole('button', { pressed: true, name: /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/ })).toHaveLength(0);
});

test('a saved block with no end opens ending at 7:00 PM, and clicking a slot with no length sets 30 (S6)', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [{ ...MORNING, startTime: '18:00', endTime: null, lessonMinutes: null }] });
  editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });

  const monday = screen.getAllByRole('button', { name: /^Mon .* on$/ }).map((button) => button.textContent);
  expect(monday).toEqual(['6:00 PM', '6:30 PM']);

  await userEvent.click(screen.getByRole('button', { name: 'Mon 6:30 PM on' }));

  expect(screen.getByLabelText('Lesson length')).toHaveValue('30');
  expect(screen.getByRole('button', { name: 'Mon 6:30 PM switched off' })).toBeInTheDocument();
});

test('an overlap is named with both blocks and their times', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING, { ...MORNING, seq: 2, name: '', startTime: '07:00', endTime: '09:00', days: [1] }] });
  editor();
  expect(await screen.findByText('Monday: Morning ice (6–8 AM) and Block 2 (7–9 AM) overlap in time.')).toBeInTheDocument();
});

test('a shared lesson whose price splits unevenly shows the odd-cents warning (S1)', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [{ ...MORNING, priceMinor: 4501, maxSkaters: 2 }] });
  editor();
  expect(await screen.findByText('Split 2 ways, $45.01 is $22.51 and $22.50. One family will pay a cent more.')).toBeInTheDocument();
  expect(screen.getByText('USD')).toBeInTheDocument();
});

test('a save past 15 minutes asks for the password again, keeps the edits and retries with the new sign-in', async () => {
  const auths: string[] = [];
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, (body, auth) => {
    auths.push(auth);
    return auth === 'Bearer old'
      ? json(401, { error: 'SIGN_IN_TO_SAVE', message: 'Enter your password again to save your schedule.' })
      : json(200, { ...body, scheduleVersion: 2, exists: true });
  });
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));

  const dialog = await screen.findByRole('dialog', { name: 'Confirm it’s you' });
  expect(props.onError).not.toHaveBeenCalled();
  // A wrong password: said in the dialog, nothing signed out, nothing saved, the edits still there.
  await userEvent.type(within(dialog).getByLabelText('Password'), 'wrong');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));
  expect(await within(dialog).findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
  expect(auths).toEqual(['Bearer old']);
  expect(props.onToken).not.toHaveBeenCalled();

  await userEvent.type(within(dialog).getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));
  await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
  const fresh = fakes.coach.token!;
  expect(props.onToken).toHaveBeenCalledWith(fresh);
  expect(auths).toEqual(['Bearer old', `Bearer ${fresh}`]);
  // The password went to Cognito (here the fake) for the profile's login email, never to api-coach.
  expect(fakes.coach.calls).toEqual([`confirmPassword ${PROFILE.loginEmail}`, `confirmPassword ${PROFILE.loginEmail}`]);
});

test('with two-step sign-in on, Confirm it’s you asks for the password and the code in one box (Batch 28a)', async () => {
  fakes.coach.signedInAs(PROFILE.loginEmail);
  fakes.coach.mfa.add(PROFILE.loginEmail);
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, (body, auth) => (auth === 'Bearer old'
    ? json(401, { error: 'SIGN_IN_TO_SAVE', message: 'Enter your password again to save your schedule.' })
    : json(200, { ...body, scheduleVersion: 2, exists: true })));
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));

  const dialog = await screen.findByRole('dialog', { name: 'Confirm it’s you' });
  const code = await within(dialog).findByLabelText('Code from your authenticator app');
  expect(within(dialog).getByText('The app shows a new code every 30 seconds. Any code it shows now works.')).toBeInTheDocument();
  await userEvent.type(within(dialog).getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));
  expect(within(dialog).getByText('Type the 6-digit code from your authenticator app.')).toBeInTheDocument();

  await userEvent.type(code, MFA_CODE);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));
  await waitFor(() => expect(props.onSaved).toHaveBeenCalled());
  expect(fakes.coach.calls).toEqual([`confirmPassword ${PROFILE.loginEmail} ${MFA_CODE}`]);
});

test('the third wrong password signs the coach out, unsaved; the box always warns, never singling out the last try (I33)', async () => {
  const auths: string[] = [];
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, (_body, auth) => {
    auths.push(auth);
    return json(401, { error: 'SIGN_IN_TO_SAVE', message: 'Enter your password again to save your schedule.' });
  });
  fakes.coach.signedInAs(PROFILE.loginEmail);
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));
  const dialog = await screen.findByRole('dialog', { name: 'Confirm it’s you' });
  const warning = 'Warning: several wrong passwords will sign you out, and your changes won’t be saved.';

  for (let attempt = 1; attempt <= 2; attempt++) {
    expect(within(dialog).getByText(warning)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));
    expect(await within(dialog).findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
    // The same words each time: nothing marks the next try as the last.
    expect(within(dialog).getByText(warning)).toBeInTheDocument();
    expect(within(dialog).queryByText(/one more|last (try|attempt|chance)|final/i)).not.toBeInTheDocument();
    expect(fakes.coach.token).not.toBeNull();
  }
  await userEvent.type(within(dialog).getByLabelText('Password'), 'wrong');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in again and save' }));

  await waitFor(() => expect(props.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: 'WRONG_PASSWORDS' })));
  expect(fakes.coach.token).toBeNull();
  expect(fakes.coach.calls.at(-1)).toBe('signOut');
  expect(auths).toEqual(['Bearer old']); // nothing more was sent to save
  expect(props.onSaved).not.toHaveBeenCalled();
});

/** The weekly editor's save, refused for a sign-in older than 15 minutes, up to the password box. */
async function toPasswordBox() {
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] },
    () => json(401, { error: 'SIGN_IN_TO_SAVE', message: 'Enter your password again to save your schedule.' }));
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));
  return { props, dialog: await screen.findByRole('dialog', { name: 'Confirm it’s you' }) };
}

async function wrongPassword(dialog: HTMLElement) {
  await userEvent.type(within(dialog).getByLabelText('Password'), 'wrong');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again and save' }));
  expect(await within(dialog).findByText('That email and password don’t match. Check them and try again.')).toBeInTheDocument();
}

test('the wrong-password count survives a reload and is shared by every editor in the tab (I33)', async () => {
  fakes.coach.signedInAs(PROFILE.loginEmail);
  const first = await toPasswordBox();
  await wrongPassword(first.dialog);
  await wrongPassword(first.dialog);
  cleanup();                                                    // a reload, or another editor
  const { props, dialog } = await toPasswordBox();
  await userEvent.type(within(dialog).getByLabelText('Password'), 'wrong');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again and save' }));
  await waitFor(() => expect(props.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: 'WRONG_PASSWORDS' })));
  expect(fakes.coach.token).toBeNull();
});

test('two quick wrong passwords both count (I33)', async () => {
  fakes.coach.signedInAs(PROFILE.loginEmail);
  const { props, dialog } = await toPasswordBox();
  await wrongPassword(dialog);
  fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'wrong' } });
  const form = dialog.querySelector('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(props.onError).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: 'WRONG_PASSWORDS' })));
});

test('a right password starts the count again (I33)', async () => {
  fakes.coach.signedInAs(PROFILE.loginEmail);
  const { props, dialog } = await toPasswordBox();
  await wrongPassword(dialog);
  await wrongPassword(dialog);
  await userEvent.type(within(dialog).getByLabelText('Password'), 'Right-pw1');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Sign in again and save' }));
  const again = await screen.findByRole('dialog', { name: 'Confirm it’s you' });   // the save is refused again
  await wrongPassword(again);
  await wrongPassword(again);
  expect(props.onError).not.toHaveBeenCalled();
  expect(fakes.coach.token).not.toBeNull();
});

test('a save from a stale window shows why and stays on the review', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] },
    () => json(409, { error: 'CONFLICT', message: 'Your schedule changed in another window. Reload the page and try again.' }));
  editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));
  expect(await screen.findByText('Your schedule changed in another window. Reload the page and try again.')).toBeInTheDocument();
});

test('Undo edits puts the saved week back', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] });
  editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Add a block/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Undo edits' }));
  expect(screen.queryByText(/Block 2/)).not.toBeInTheDocument();
});

test('the hub offers to build the week and to add dates, and lists time off and special schedules', async () => {
  serve({ scheduleVersion: 0, exists: false, templates: [] }, undefined, { temps: [CAMP, THANKSGIVING] });
  render(<ScheduleHub api={scheduleApi('t')} profile={PROFILE} flash="" onError={vi.fn()} />);
  expect(await screen.findByRole('link', { name: /Build your repeating weekly schedule/ })).toHaveAttribute('href', '#/schedule/weekly');
  expect(screen.getByRole('link', { name: /Add time off or a special schedule/ })).toHaveAttribute('href', '#/schedule/dates');
  const list = (await screen.findByRole('heading', { name: 'Time off and special schedules' })).closest('section')!;
  expect(list).toHaveTextContent('Holiday camp weekSpecial schedule');
  expect(list).toHaveTextContent('Dec 21 – 27');
  expect(list).toHaveTextContent('Thanksgiving breakNo lessons');
  // Both can be edited (time off since Batch 21, G-30) and deleted (owner, 2026-11-12).
  const edits = within(list).getAllByRole('link', { name: 'Edit' });
  expect(edits.map((link) => link.getAttribute('href'))).toEqual(['#/schedule/special/camp', '#/schedule/time-off/tg']);
  expect(within(list).getByRole('link', { name: 'Delete Thanksgiving break' })).toHaveAttribute('href', '#/schedule/delete/tg');
  expect(within(list).getByRole('link', { name: 'Delete Holiday camp week' })).toHaveAttribute('href', '#/schedule/delete/camp');
});

const CAMP: TempDto = {
  tempId: 'camp', kind: 'SPECIAL', name: 'Holiday camp week', displayName: 'Holiday camp week', startDate: '2026-12-21', endDate: '2026-12-27',
  templates: [{ seq: 5, name: 'Camp ice', startTime: '09:00', endTime: '16:00', lessonMinutes: 60, priceMinor: 8000, maxSkaters: 1, iceType: 'BFSC_FREESTYLE', days: [], off: {} }],
};
const THANKSGIVING: TempDto = { tempId: 'tg', kind: 'TIME_OFF', name: 'Thanksgiving break', displayName: 'Thanksgiving break', startDate: '2026-11-22', endDate: '2026-11-28', templates: [] };

const IMPACT = (date: string, startTime: string, name: string, price: number, newPrice: number | null = null) =>
  ({ date, startTime, durationMinutes: 30, priceMinor: price, newPriceMinor: newPrice, skaters: [{ studentId: name, name, familyId: name }] });

test('the review lists what the save cancels and re-prices, and a big cut must be ticked before accepting', async () => {
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, (body) => json(200, { ...body, scheduleVersion: 2, exists: true }), {
    preview: {
      cancel: [IMPACT('2026-11-16', '07:00', 'Mia R.', 5000)],
      reprice: [IMPACT('2026-11-23', '06:00', 'Ava P.', 5000, 500)],
      kept: [IMPACT('2026-11-12', '06:00', 'Leo M.', 5000, 6000)], checkedIn: [],
      families: 2, big: [{ seq: 1, label: 'Morning ice', fromMinor: 5000, toMinor: 500, percent: 90, cut: true }],
    },
  });
  const props = editor();
  await screen.findByRole('heading', { name: 'Edit Morning ice' });
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Check this price — it’s a big change');
  expect(alert).toHaveTextContent('Morning ice drops from $50 to $5, a 90% cut.');
  expect(screen.getByRole('heading', { name: '1 lesson will be cancelled' }).closest('section')).toHaveTextContent('Mia R.Mon, Nov 16 · 7:00 AM');
  expect(screen.getByRole('heading', { name: '1 upcoming lesson will change price' }).closest('section')).toHaveTextContent('Good news — some lessons are now cheaper.');
  expect(screen.getByRole('heading', { name: 'Not changed — inside your 24-hour notice' }).closest('section')).toHaveTextContent('stays $50');
  expect(screen.getByText('Families emailed').nextElementSibling).toHaveTextContent('2');

  const accept = screen.getByRole('button', { name: 'Tick the box above to continue' });
  expect(accept).toBeDisabled();
  await userEvent.click(screen.getByLabelText('I’ve checked the new price'));
  await userEvent.click(screen.getByRole('button', { name: 'Accept & email 2 families' }));
  await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(expect.objectContaining({ lessons: 2, families: 2 })));
});

test('Add dates offers time off or a special schedule, and points a sick day to Cancel this day', () => {
  render(<ChooseDates />);
  expect(screen.getByRole('link', { name: /No lessons/ })).toHaveAttribute('href', '#/schedule/time-off');
  expect(screen.getByRole('link', { name: /Special schedule/ })).toHaveAttribute('href', '#/schedule/special/new');
  expect(screen.getByText('Sick today?')).toBeInTheDocument();
});

describe('time off', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-10-14T15:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  test('an overlap is named and blocks review; clear dates show the booked count, review, and save', async () => {
    let saved: TempDto | undefined;
    serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, {
      temps: [THANKSGIVING], preview: { ...NOTHING, cancel: [IMPACT('2026-10-26', '06:00', 'Mia C.', 5000)], families: 1 },
      onTemp: (body) => { saved = body; return json(200, { ...body, tempId: 'new' }); },
    });
    const onSaved = vi.fn();
    render(<TimeOffForm api={scheduleApi('t')} profile={PROFILE} onSaved={onSaved} onToken={vi.fn()} onError={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Time off' });

    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-11-23' } });
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-11-24' } });
    expect(screen.getByText('These dates overlap Thanksgiving break (Nov 22 – 28) on Nov 23 – 24. Edit Thanksgiving break to change those days, or choose dates outside it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review changes/ })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-10-26' } });
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-10-27' } });
    await userEvent.type(screen.getByLabelText(/^Name/), 'Fall break');
    expect(await screen.findByText('1 booked lesson will be cancelled')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));

    expect(await screen.findByText('Fall break · no lessons Oct 26 – 27')).toBeInTheDocument();
    expect(screen.getByText(/These times stop existing, so nobody can rebook them./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept & email 1 family' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(saved).toEqual({ tempId: null, kind: 'TIME_OFF', name: 'Fall break', startDate: '2026-10-26', endDate: '2026-10-27', templates: [] });
  });

  const editForm = (tempId: string, onSaved = vi.fn()) =>
    render(<TimeOffForm api={scheduleApi('t')} profile={PROFILE} tempId={tempId} onSaved={onSaved} onToken={vi.fn()} onError={vi.fn()} />);

  test('editing opens with the saved name and dates, and review stays off until something changes (G-30)', async () => {
    serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, { temps: [THANKSGIVING] });
    editForm('tg');
    expect(await screen.findByRole('heading', { name: 'Edit Thanksgiving break' })).toBeInTheDocument();
    expect(screen.getByText('Now Nov 22 – 28')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Thanksgiving break');
    expect(screen.getByLabelText('First day off')).toHaveValue('2026-11-22');
    expect(screen.getByLabelText('Last day off')).toHaveValue('2026-11-28');
    expect(screen.getByText('Nothing has changed yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review changes/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: /Your schedule/ })).toHaveAttribute('href', '#/schedule');
    // Its own dates never count as an overlap.
    expect(screen.queryByText(/overlap/)).not.toBeInTheDocument();
  });

  test('moved dates: only the added dates count, the dates given back are listed, and the save puts the same time off', async () => {
    let sent: { body: TempDto; method: string } | undefined;
    serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, {
      temps: [THANKSGIVING], preview: { ...NOTHING, cancel: [IMPACT('2026-11-20', '06:00', 'Mia C.', 5000)], families: 1 },
      onTemp: (body, method) => { sent = { body, method }; return json(200, body); },
    });
    const onSaved = vi.fn();
    editForm('tg', onSaved);
    await screen.findByRole('heading', { name: 'Edit Thanksgiving break' });

    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-11-20' } });
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-11-26' } });
    expect(await screen.findByText('1 booked lesson will be cancelled')).toBeInTheDocument();
    expect(screen.getByText(/On the dates you’ve added \(Nov 20 – 21\)\./)).toBeInTheDocument();
    expect(screen.getByText('Nov 27 – 28 go back to your weekly schedule')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));

    expect(await screen.findByText('Thanksgiving break · no lessons Nov 20 – 26 · was Nov 22 – 28')).toBeInTheDocument();
    const back = screen.getByRole('heading', { name: 'Dates given back' }).closest('section')!;
    expect(back).toHaveTextContent('Nov 27 – 28');
    expect(back).toHaveTextContent('Open to book');
    await userEvent.click(screen.getByRole('button', { name: 'Accept & email 1 family' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ lessons: 1, families: 1 })));
    expect(sent).toEqual({ method: 'PUT', body: { tempId: 'tg', kind: 'TIME_OFF', name: 'Thanksgiving break', startDate: '2026-11-20', endDate: '2026-11-26', templates: [] } });
  });

  test('time off that has started keeps its first day, and its last day can’t move before today', async () => {
    const FALL: TempDto = { tempId: 'fb', kind: 'TIME_OFF', name: 'Fall break', displayName: 'Fall break', startDate: '2026-10-12', endDate: '2026-10-20', templates: [] };
    serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, { temps: [FALL] });
    editForm('fb');
    await screen.findByRole('heading', { name: 'Edit Fall break' });
    const first = screen.getByLabelText('First day off');
    expect(first).toHaveAttribute('readonly');
    expect(screen.getByText('Already started, so the first day stays.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-10-13' } });
    expect(screen.getByText('The last day can’t be before today.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review changes/ })).toBeDisabled();

    // Shortened to today: the days after it go back; the past days are never counted.
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-10-14' } });
    expect(await screen.findByText('Oct 15 – 20 go back to your weekly schedule')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Review changes/ })).toBeEnabled();
  });
});

test('a special schedule shows one column per date and switches a time off on that date only', async () => {
  let saved: TempDto | undefined;
  serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, {
    temps: [CAMP], onTemp: (body, method) => { saved = { ...body, tempId: method === 'PUT' ? 'camp' : null }; return json(200, body); },
  });
  const onSaved = vi.fn();
  render(<ScheduleEditor api={scheduleApi('t')} profile={PROFILE} special="camp" onSaved={onSaved} onToken={vi.fn()} onError={vi.fn()} />);
  expect(await screen.findByRole('heading', { name: 'Holiday camp week' })).toBeInTheDocument();
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-12-21');
  expect(screen.queryByRole('group', { name: 'Days' })).not.toBeInTheDocument();
  expect(screen.getByText(/Every date · 9:00 AM – 4:00 PM · 60 min · \$80/)).toBeInTheDocument();
  expect(screen.getByText('7 dates · 49 lessons')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Tue 22 10:00 AM on' }));
  expect(screen.getByText('7 dates · 48 lessons')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Wed 23 10:00 AM on' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Review changes/ }));
  expect(await screen.findByText('Holiday camp week · Dec 21 – 27 · weekly schedule resumes after Dec 27')).toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button', { name: 'Accept & save' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(saved?.tempId).toBe('camp');
  expect(saved?.templates[0]?.off).toEqual({ '2026-12-22': ['10:00'] });
});

test('deleting a special schedule reviews what it cancels, then deletes it', async () => {
  const deleted: string[] = [];
  const fetchMock = serve({ scheduleVersion: 1, exists: true, templates: [MORNING] }, undefined, {
    temps: [CAMP],
  });
  fetchMock.mockImplementation(((url: string, init?: RequestInit) => {
    if (url === '/api/coach/schedule/temps/camp/delete-preview') {
      return json(200, { ...NOTHING, cancel: [IMPACT('2026-12-22', '10:00', 'Noah C.', 8000)], families: 1 });
    }
    if (url === '/api/coach/schedule/temps/camp' && init?.method === 'DELETE') { deleted.push(url); return json(200, CAMP); }
    if (url === '/api/coach/schedule/temps/camp') return json(200, CAMP);
    return json(500, {});
  }) as never);
  const onSaved = vi.fn();
  render(<DeleteDates api={scheduleApi('t')} profile={PROFILE} tempId="camp" onSaved={onSaved} onToken={vi.fn()} onError={vi.fn()} />);
  expect(await screen.findByText('Delete Holiday camp week · Dec 21 – 27 · your weekly schedule applies to these dates again')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '1 lesson will be cancelled' }).closest('section')).toHaveTextContent('Noah C.');
  await userEvent.click(screen.getByRole('button', { name: 'Accept & email 1 family' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ lessons: 1, families: 1 })));
  expect(deleted).toEqual(['/api/coach/schedule/temps/camp']);
});
