/**
 * Home (design: client/screens-account.js SCREENS.home and acHomePending; FeatureDecriptions/ClientHomeView).
 *
 * Waiting with every coach: the waiting page, naming each coach (owner, 2026-10-13). Nothing of a waiting
 * coach is shown beyond the name (ADR-022 d6).
 * Approved by a coach (Batch 4 closes G-16): Book a lesson, banners for coaches still waiting, Today and Coming
 * up from the family's own lessons with every coach, the skaters, one card per coach with the contact details and
 * payment types that coach shows, and Go to. Batch 5: each lesson's price, My bookings in Go to and "All bookings"
 * on Coming up. Payments is Phase 2. Batch 11: shared-lesson invitations to answer, and the staying family's cards.
 */
import { useState } from 'react';
import { Avatar, Badge, Banner, Card, Icon, Row } from '../../shared/components/harbor';
import { repeatsText } from '../../shared/logic/booking';
import { firstName, joinNames } from '../../shared/logic/names';
import { DAYS, formatMoney, formatTime, shortDate, todayIn } from '../../shared/logic/schedule';
import type { Family, FamilyApi, Invitation, MyLesson } from '../api';
import { InvitationsCard, WaitingCards } from './Sharing';
import { Loading } from '../../shared/components/Loading';

type Coach = Family['coaches'][number];
type Skater = Family['skaters'][number];

const PAYMENT_LABEL = { CASH: 'Cash', CASHAPP: 'Cash App', VENMO: 'Venmo', PAYPAL: 'PayPal' } as const;
const names = (list: string[]) => joinNames(list.map(firstName));
const coachWords = (cs: Coach[]) => joinNames(cs.map((coach) => `Coach ${coach.firstName}`));

/** A skater a coach declined, or who has no coach yet (ADR-025, 2026-11-06), is with no coach. */
const NO_COACH = <Badge tone="neutral" icon="info">Not with a coach yet</Badge>;

function skaterBadges(skater: Skater, multi: boolean) {
  if (!skater.coaches.length) return NO_COACH;
  return (
    <span className="ac-kc__list">{skater.coaches.map((coach) => coach.status === 'ACTIVE'
      ? <Badge key={coach.firstName + coach.lastName} tone="success" icon="check">
        {multi ? `Coach ${coach.firstName}` : 'Approved'}</Badge>
      : <Badge key={coach.firstName + coach.lastName} tone="warning" icon="clock">{multi ? `Waiting for Coach ${coach.firstName}` : 'Waiting for approval'}</Badge>)}
    </span>
  );
}

function Skaters({ family }: { family: Family }) {
  const multi = family.coaches.length > 1;
  return (
    <Card title="Your skaters" flush action={<a className="link" href="#/profile">Profile</a>}>
      {family.skaters.map((skater) => (
        <Row key={skater.name} lead={<Avatar name={skater.name} size="sm" />} title={skater.name} sub={skater.isMinor ? 'Under 18' : 'Adult'} side={skaterBadges(skater, multi)} />
      ))}
    </Card>
  );
}

function CoachCard({ coach, multi }: { coach: Coach; multi: boolean }) {
  const ok = coach.status === 'ACTIVE';
  const details = coach.details;
  const contact = details ? [
    ...(details.phone ? [<span key="p"><Icon name="phone" size={14} />{details.phone}</span>] : []),
    ...(details.email ? [<span key="e"><Icon name="mail" size={14} />{details.email}</span>] : []),
  ] : [];
  const payment = details ? details.payments.map((method) => <span key={method.type}><Icon name="card" size={14} />{PAYMENT_LABEL[method.type]}{method.handle ? ` ${method.handle}` : ''}</span>) : [];
  // Each group has its own title, and a group with nothing in it isn't shown.
  const groups = ([['Contact', contact], ['Payment', payment]] as const).filter(([, items]) => items.length);
  const full = `${coach.firstName} ${coach.lastName}`;
  return (
    <Card title={multi ? undefined : 'Your coach'} className="ac-coachcard">
      <div className="found found--plain">
        <Avatar name={full} />
        <div><div className="found__name">Coach {full}</div>{multi && <div className="found__sub">{coach.skaterNames.map(firstName).join(', ')}</div>}</div>
        {multi && !ok && <Badge tone="warning" icon="clock">Waiting</Badge>}
      </div>
      {!ok
        ? <p className="fine">Waiting for Coach {coach.firstName} to approve {names(coach.waitingNames)}. Contact details and booking show once they do.</p>
        : groups.length ? groups.map(([title, items]) => (
          <div key={title} className="ac-group"><div className="eyebrow">{title}</div><div className="ac-contact">{items}</div></div>
        )) : <p className="fine">Reply to any lesson email to reach Coach {coach.firstName}.</p>}
    </Card>
  );
}

function Waiting({ family }: { family: Family }) {
  const waits = family.coaches.filter((coach) => coach.waitingNames.length);
  const multi = waits.length > 1;
  const one = waits[0];
  const lead = !one ? '' : multi ? `Waiting for ${coachWords(waits)} to approve your skaters`
    : `Waiting for Coach ${one.firstName} to approve ${one.waitingNames.length === family.skaters.length && family.skaters.length > 1 ? 'your skaters' : names(one.waitingNames)}`;
  return (
    <>
      <div className="phead"><div className="phead__text">
        <h1 className="h1">Welcome, {family.contact.firstName}</h1>
        <p className="lede">You’re signed up with {coachWords(family.coaches)}.</p>
      </div></div>
      {one && (
        <div className="alertcard ac-wait">
          <div className="alertcard__head"><Icon name="clock" size={20} />
            <div>
              <div className="alertcard__title">{lead}</div>
              <div className="alertcard__body">{multi ? 'Until a coach approves, you won’t see their times and can’t book with them.' : `Until then you won’t see Coach ${one.firstName}’s times and can’t book.`} Each coach checks that they know each family who signs up with their code.</div>
            </div>
          </div>
          {multi && (
            <div className="listbox ac-waitlist">{waits.map((waiting) => (
              <Row key={waiting.firstName + waiting.lastName} lead={<Avatar name={`${waiting.firstName} ${waiting.lastName}`} size="sm" />} title={`Coach ${waiting.firstName} ${waiting.lastName}`}
                sub={`Waiting to approve ${names(waiting.waitingNames)}`}
                side={<Badge tone="warning" icon="clock">Waiting</Badge>} />
            ))}</div>
          )}
        </div>
      )}
      <Skaters family={family} />
      <Card title="What happens next">
        <ol className="ac-steps">
          <li><b>{multi ? 'Each coach approves' : `Coach ${(one ?? family.coaches[0])?.firstName ?? ''} approves`} each skater.</b> Usually within a day.</li>
          <li><b>Booking opens{multi ? ' with each coach as they approve' : ''}.</b> You’ll see open times and can book single or weekly lessons.</li>
        </ol>
      </Card>
    </>
  );
}

/**
 * A lesson row (design: acLessonRow): the coach's time, the skater, and the coach when there's more than one.
 * The date sits to the right of the name (owner, 2026-11-11); the Today card leaves it out, its heading says it.
 */
/** Home's lesson rows say a lesson is shared, or that its skater's invitation is waiting (design: acLessonRow). */
const shareNote = (lesson: MyLesson) => {
  const st = lesson.share?.partnerStatus ?? '';
  return lesson.share?.joined || ['BOOKED', 'CHECKED_IN', 'NO_SHOW'].includes(st) ? ' · shared' : st === 'INVITED' ? ' · invited to share' : '';
};

function LessonRow({ l, multi, showDate }: { l: MyLesson; multi: boolean; showDate: boolean }) {
  return (
    <Row lead={<><span className="ac-when num"><b>{formatTime(l.startTime)}</b></span><Avatar name={l.studentName} size="sm" /></>}
      title={<>{l.studentName}{showDate && <span className="ac-date">{dateOf(l.date)}</span>}</>}
      sub={`${multi ? `Coach ${l.coachFirstName} · ` : ''}${l.durationMinutes} min${l.priceMinor == null ? '' : ` · ${formatMoney(l.priceMinor)}`}${l.recurrenceId && l.intervalWeeks ? ` · ${repeatsText(l.intervalWeeks)}` : ''}${shareNote(l)}`}
      side={<Badge tone="primary">Booked</Badge>} />
  );
}

const dateOf = (date: string) => `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${shortDate(date)}`;

function Lessons({ lessons, multi }: { lessons: MyLesson[] | null; multi: boolean }) {
  if (!lessons) return <Card title="Today"><Loading /></Card>;
  const now = Date.now();
  const today = lessons.filter((lesson) => lesson.date === todayIn(lesson.coachTz));
  // Coming up starts tomorrow: today's lessons are in the Today card (owner, 2026-11-11). The Today card says nothing
  // about later lessons; those are Coming up's (Polish List, 2026-12-17).
  const next = lessons
    .filter((lesson) => lesson.date !== todayIn(lesson.coachTz) && Date.parse(lesson.startsAtUtc) > now).slice(0, 4);
  return (
    <>
      <Card title="Today" sub={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} flush className="ac-lessons">
        {today.length ? today.map((lesson) => <LessonRow key={lesson.coachId + lesson.studentId + lesson.date + lesson.startTime} l={lesson} multi={multi} showDate={false} />)
          : <div className="pempty"><span className="pempty__icon"><Icon name="calendar" size={22} /></span><b>No lessons today</b></div>}
      </Card>
      <Card title="Coming up" flush className="ac-lessons" action={<a className="link" href="#/bookings">All bookings</a>}>
        {next.length ? next.map((lesson) => <LessonRow key={lesson.coachId + lesson.studentId + lesson.date + lesson.startTime} l={lesson} multi={multi} showDate />)
          : <div className="pempty"><b>Nothing booked</b><span className="muted"><a className="link" href="#/book">Book a lesson</a></span></div>}
      </Card>
    </>
  );
}

function GoTo() {
  return (
    <Card title="Go to">
      <div className="quick">
        <a className="quick__item" href="#/book"><span className="quick__icon"><Icon name="calendar" size={18} /></span><span>Book a lesson</span></a>
        <a className="quick__item" href="#/bookings"><span className="quick__icon"><Icon name="repeat" size={18} /></span><span>My bookings</span></a>
        <a className="quick__item" href="#/profile"><span className="quick__icon"><Icon name="user" size={18} /></span><span>Profile</span></a>
        <span className="quick__item is-disabled" aria-disabled="true"><span className="quick__icon"><Icon name="card" size={18} /></span><span>Payments</span><small>Phase 2</small></span>
      </div>
    </Card>
  );
}

/** Where Home keeps the banners dismissed in this tab: this tab only, like the sign-in (ADR-023). */
const DISMISSED_KEY = 'bladebook.family.home.dismissed';

function readDismissed(): string[] {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(DISMISSED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * One banner per coach still to approve some skaters. Each can be dismissed for the rest of this tab's visit (Polish
 * List, 2026-12-17); it comes back if that coach's list of waiting skaters changes, since that's news.
 */
function WaitingBanners({ coaches }: { coaches: Family['coaches'] }) {
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);
  const dismiss = (bannerKey: string) => {
    const next = [...dismissed, bannerKey];
    setDismissed(next);
    try { window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(next)); } catch { /* hidden until reload only */ }
  };
  return (
    <>
      {coaches.filter((coach) => coach.waitingNames.length).map((coach) => {
        const bannerKey = `waiting:${coach.firstName} ${coach.lastName}:${[...coach.waitingNames].sort().join(',')}`;
        if (dismissed.includes(bannerKey)) return null;
        return (
          <Banner key={coach.firstName + coach.lastName} tone="warning" onDismiss={() => dismiss(bannerKey)}
            title={`${names(coach.waitingNames)} ${coach.waitingNames.length === 1 ? 'is' : 'are'} waiting for Coach ${coach.firstName}’s approval`}>
            You can book with Coach {coach.firstName} once they approve.
          </Banner>
        );
      })}
    </>
  );
}

/**
 * {@code invitations}: shared-lesson invitations for the family's skaters (Batch 11). {@code sharing}: the calls the staying
 * family's cards need; without it they aren't shown.
 */
export function Home({ family, lessons = null, invitations = [], sharing }: {
  family: Family; lessons?: MyLesson[] | null; invitations?: Invitation[];
  sharing?: { api: FamilyApi; onChanged: () => void; onError: (error: unknown) => void };
}) {
  if (family.waiting) return <Waiting family={family} />;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const multi = family.coaches.length > 1;
  return (
    <>
      <div className="phead"><div className="phead__text">
        <h1 className="h1">{greeting}, {family.contact.firstName}</h1>
        <p className="lede">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </div><div className="phead__actions"><a className="btn btn--primary" href="#/book"><Icon name="calendar" /><span>Book a lesson</span></a></div></div>
      <WaitingBanners coaches={family.coaches} />
      <InvitationsCard invitations={invitations} />
      {sharing && lessons && <WaitingCards lessons={lessons} api={sharing.api} onChanged={sharing.onChanged} onError={sharing.onError} />}
      <div className="split split--today">
        <div className="stack"><Lessons lessons={lessons} multi={multi} /><Skaters family={family} /></div>
        <div className="stack">
          {multi && <div className="ac-cardshead">Your coaches</div>}
          {family.coaches.map((coach) => <CoachCard key={coach.firstName + coach.lastName} coach={coach} multi={multi} />)}
          <GoTo />
        </div>
      </div>
    </>
  );
}
