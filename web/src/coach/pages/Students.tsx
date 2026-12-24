/**
 * Students (design: coach/screens-students.js — students, pending, pending-decline, pending-empty).
 *
 * Students: every approved skater with their organization and number, and the family's contact details,
 * searchable. Read-only (A4): families change their details on their own profile. Personal prices and Remove
 * are Phase 2 (owner, 2026-10-13).
 * Waiting for approval: sign-ups grouped by family; approve one skater or a whole family, or decline, which
 * deletes the record (ADR-MASTER section 5). Declining emails the family (Batch 13; locally to the outbox, SC-21).
 */
import { useId, useState } from 'react';
import { Avatar, Banner, Button, Card, Dialog, Field, Icon, Row } from '../../shared/components/harbor';
import { joinNames } from '../../shared/logic/names';
import { orgName } from '../../shared/logic/registrationNumber';
import type { Profile, StudentApi, StudentDto, StudentsDto } from '../api';

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function Contact({ s }: { s: StudentDto }) {
  return (
    <div className="stu-contact">
      <span><Icon name="mail" size={13} />{s.clientEmail}</span>
      <span><Icon name="phone" size={13} />{s.clientPhone}</span>
    </div>
  );
}

function Tabs({ data, on }: { data: StudentsDto; on: 'students' | 'pending' }) {
  const tab = (label: string, count: number, href: string, active: boolean, attn = false) => (
    <a className={`seg__opt${active ? ' is-on' : ''}`} href={href} aria-current={active ? 'page' : undefined}>
      {label} <span className={`stu-count${attn && count ? ' stu-count--attn' : ''}`}>{count}</span>
    </a>
  );
  return (
    <div className="seg" role="group" aria-label="Students">
      {tab('Students', data.active.length, '#/students', on === 'students')}
      {tab('Waiting for approval', data.pending.length, '#/students/pending', on === 'pending', true)}
    </div>
  );
}

/** A family's waiting skaters, in sign-up order. */
function families(pending: StudentDto[]): StudentDto[][] {
  const by = new Map<string, StudentDto[]>();
  for (const student of pending) by.set(student.familyId, [...(by.get(student.familyId) ?? []), student]);
  return [...by.values()];
}

function Roster({ data }: { data: StudentsDto }) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const list = data.active.filter((student) => !query
    || [student.studentName, student.clientName, student.clientEmail, student.clientPhone]
      .some((detail) => detail.toLowerCase().includes(query)));
  const familyCount = new Set(data.active.map((student) => student.familyId)).size;
  return (
    <>
      <div className="stu-search"><Field label="Search" value={search} onChange={setSearch} placeholder="Name, family, email or phone" /></div>
      <Card flush title={plural(list.length, 'student')} sub={query ? `Matching “${search.trim()}”` : plural(familyCount, 'family', 'families')}>
        {list.length ? (
          <>
            <div className="stu-tablewrap">
              <table className="table stu-table">
                <thead><tr><th>Skater</th><th>Skater number</th><th>Family contact</th></tr></thead>
                <tbody>{list.map((student) => (
                  <tr key={student.studentId}>
                    <td><span className="cellname"><Avatar name={student.studentName} size="sm" /><span><b>{student.studentName}</b><span className="stu-sub">{student.isMinor ? 'Minor' : 'Adult'}</span></span></span></td>
                    <td><span className="mono">{student.registrationNumber}</span><span className="stu-sub">{orgName(student.skatingOrg)}</span></td>
                    <td><b>{student.clientName}</b><span className="stu-sub">{student.relationship === 'SELF' ? 'Books for themselves' : 'Guardian'}</span><Contact s={student} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="card__note"><Icon name="info" size={14} /> Contact details are the family’s. Families change them on their own profile.</div>
          </>
        ) : query ? (
          <div className="pempty"><span className="pempty__icon"><Icon name="users" size={22} /></span><b>No students match “{search.trim()}”</b><span className="muted">Try a first name, a family name or a phone number.</span></div>
        ) : (
          <div className="pempty"><span className="pempty__icon"><Icon name="users" size={22} /></span><b>No students yet</b><span className="muted">Skaters appear here once you approve them under <a className="link" href="#/students/pending">Waiting for approval</a>.</span></div>
        )}
      </Card>
    </>
  );
}

function Pending({ data, profile, busy, onApprove, onDecline }: {
  data: StudentsDto; profile: Profile; busy: boolean; onApprove: (skaters: StudentDto[]) => void;
  onDecline: (student: StudentDto) => void;
}) {
  return (
    <>
      <Banner tone="info" title="They can’t see your times until you approve them">
        A family waiting here sees only their own account: no schedule, no open times, no contact details. Your coach code can be passed around, so approving is how you check you know them.
      </Banner>
      {data.pending.length ? (
        <div className="stack">{families(data.pending).map((skaters) => {
          const first = skaters[0]!;
          return (
            <Card key={first.familyId} flush title={first.clientName}
              sub={first.relationship === 'SELF' ? 'Signing up for themselves' : `Guardian · ${plural(skaters.length, 'skater')}`}
              action={skaters.length > 1 ? <Button variant="secondary" sm icon="check" disabled={busy} onClick={() => onApprove(skaters)}>Approve all</Button> : undefined}>
              <div className="stu-family"><Contact s={first} /><span className="muted-sm">Signed up {shortDate(first.signedUpAt)}</span></div>
              {skaters.map((skater) => (
                <Row key={skater.studentId} lead={<Avatar name={skater.studentName} size="sm" />} title={skater.studentName}
                  sub={<>{skater.isMinor ? 'Minor' : 'Adult · booking for themselves'} · {orgName(skater.skatingOrg)} <span className="mono">{skater.registrationNumber}</span></>}
                  side={<>
                    <Button variant="ghost" sm disabled={busy} onClick={() => onDecline(skater)}>Decline</Button>
                    <Button sm icon="check" disabled={busy} onClick={() => onApprove([skater])}>Approve</Button>
                  </>} />
              ))}
            </Card>
          );
        })}</div>
      ) : (
        <Card>
          <div className="pempty"><span className="pempty__icon"><Icon name="check" size={22} /></span><b>Nobody is waiting</b>
            <span className="muted">When a family signs up with your code, they’ll appear here. Share your code: <b className="mono">{profile.coachCode}</b></span></div>
        </Card>
      )}
    </>
  );
}

export function Students({ api, profile, data, tab, onChange, onError }: {
  api: StudentApi; profile: Profile; data: StudentsDto; tab: 'students' | 'pending';
  onChange: (students: StudentsDto) => void; onError: (error: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [declining, setDeclining] = useState<StudentDto | null>(null);
  const titleId = useId();

  const run = async (call: () => Promise<StudentsDto>, done: string) => {
    setBusy(true);
    setFlash('');
    try {
      onChange(await call());
      setFlash(done);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };
  const approve = (skaters: StudentDto[]) => run(() => api.approve(skaters.map((skater) => skater.studentId)),
    `${joinNames(skaters.map((skater) => skater.studentName))} approved. ${skaters[0]!.clientName} can now book.`);
  const decline = (student: StudentDto) => {
    setDeclining(null);
    void run(() => api.decline(student.studentId),
      `${student.studentName} declined. ${student.relationship === 'SELF' ? 'They’ve' : `${student.clientName} has`} been emailed.`);
  };
  const head = tab === 'students' ? 'Everyone you coach, and how to reach their family.' : 'New families who entered your coach code.';

  return (
    <>
      <div className="phead">
        <div className="phead__text"><h1 className="h1">Students</h1><p className="lede">{head}</p></div>
        <div className="phead__actions"><Tabs data={data} on={tab} /></div>
      </div>
      {flash && <Banner tone="success">{flash}</Banner>}
      {tab === 'students' ? <Roster data={data} /> : <Pending data={data} profile={profile} busy={busy} onApprove={approve} onDecline={setDeclining} />}
      {declining && (
        <Dialog labelledBy={titleId} onClose={() => setDeclining(null)}>
          <div className="dialog__icon dialog__icon--danger"><Icon name="x" size={22} /></div>
          <h2 className="h2" id={titleId}>Decline {declining.studentName}?</h2>
          <p className="fine">{declining.clientName} gets an email saying you don’t have availability to take on new students.</p>
          <Banner tone="warning" title={`${declining.studentName} is deleted`}>Nothing about them is kept. If they sign up again, they’ll be back on this list.</Banner>
          <div className="dialog__actions">
            <Button variant="secondary" onClick={() => setDeclining(null)}>Keep waiting</Button>
            <Button variant="danger" onClick={() => decline(declining)}>Decline and email</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
