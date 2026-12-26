/**
 * The Terms and Conditions and Privacy Policy on each website (`#/terms`, `#/privacy`, open to anyone, signed in or not),
 * and the box that agrees to them at sign-up. One set of terms covers everyone; the coach website's Privacy page is the
 * policy for coaches and the family website's the one for families, and each links to the other. `#/terms/<version>`
 * shows one published version, for a link that must keep saying the same thing.
 */
import { useEffect, useState } from 'react';
import { Banner, Card, Check, Icon } from '../components/harbor';
import { Loading } from '../components/Loading';
import { otherSite } from '../sites';
import { Markdown } from './markdown';
import { currentAcceptance, inForce, LEGAL_VERSIONS, legalToday, longDate, privacyFor, upcoming, type Acceptance, type LegalDocument, type LegalSide, type LegalVersions } from './versions';
import './legal.css';

export const TERMS = '#/terms';
export const PRIVACY = '#/privacy';

/** The page a route opens: which document, and the version if it names one. Null for any other route. */
export function legalRoute(route: string, side: LegalSide): { document: LegalDocument; version?: string } | null {
  const match = /^#\/(terms|privacy)(?:\/([\w.-]+))?$/.exec(route);
  return match && { document: match[1] === 'terms' ? 'terms' : privacyFor(side), version: match[2] };
}

/** Each version's text, loaded only when its page is opened. */
const TEXTS = import.meta.glob<string>('../../../../docs/legal/published/*/*.md', { query: '?raw', import: 'default' });
const textOf = (document: LegalDocument, version: string) =>
  TEXTS[`../../../../docs/legal/published/${document}/${version}.md`]?.() ?? Promise.reject(new Error('No such version'));

export function LegalPage({ side, document, version, published = LEGAL_VERSIONS }: {
  side: LegalSide; document: LegalDocument; version?: string; published?: LegalVersions;
}) {
  const versions = published[document];
  const next = upcoming(versions, legalToday());
  const current = inForce(versions, legalToday());
  const shown = version ? versions.find((candidate) => candidate.version === version) : current;
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const name = shown?.version;
  useEffect(() => {
    if (!name) return;
    let live = true;
    setText(null);
    setFailed(false);
    textOf(document, name).then((loaded) => { if (live) setText(loaded); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [document, name]);

  const home = document === 'terms' ? TERMS : PRIVACY;
  const other: LegalSide = side === 'coach' ? 'family' : 'coach';
  return (
    <Card>
      {!shown && <Banner tone="warning" title="There’s no such version"><a className="link" href={home}>Read the current version</a>.</Banner>}
      {shown && shown !== current && shown.effectiveDate < current.effectiveDate && (
        <Banner tone="info" title="This is an earlier version"><a className="link" href={home}>Read the current version</a>.</Banner>
      )}
      {shown && shown.effectiveDate > current.effectiveDate && (
        <Banner tone="info" title={`This version takes effect on ${longDate(shown.effectiveDate)}`}>Until then, <a className="link" href={home}>the current version</a> applies.</Banner>
      )}
      {next && shown === current && (
        <Banner tone="info" title={`A new version takes effect on ${longDate(next.effectiveDate)}`}>
          {next.notice && <ul className="legal-changes">{next.notice.changes.map((change) => <li key={change}>{change}</li>)}</ul>}
          <a className="link" href={`${home}/${next.version}`}>Read the new version</a>
        </Banner>
      )}
      {failed && <Banner tone="danger" title="Couldn’t load this page">Check your connection and reload the page.</Banner>}
      {shown && !failed && (text === null ? <Loading /> : <Markdown text={text} />)}
      <nav className="legal-nav" aria-label="Terms and privacy">
        {document === 'terms' ? <a className="link" href={PRIVACY}>Privacy Policy</a> : <a className="link" href={TERMS}>Terms and Conditions</a>}
        {document !== 'terms' && (
          <a className="link" href={`${otherSite(side)}${PRIVACY}`}>Privacy Policy for {other === 'coach' ? 'coaches' : 'families'}</a>
        )}
      </nav>
    </Card>
  );
}

/** A link to one of the pages. A new tab, so nothing typed is lost. */
const LegalLink = ({ href, children }: { href: string; children: string }) => (
  <a className="link" href={href} target="_blank" rel="noopener">{children}</a>
);

/** The sign-up box: never ticked to begin with. Ticking it keeps the versions shown at that moment. */
export function AgreeBox({ side, accepted, onChange, error }: {
  side: LegalSide; accepted: Acceptance | null; onChange: (accepted: Acceptance | null) => void; error?: string;
}) {
  return (
    <div className={`agree${error ? ' agree--error' : ''}`}>
      <Check checked={!!accepted} onChange={(ticked) => onChange(ticked ? currentAcceptance(side) : null)}
        label={<>I agree to the <LegalLink href={TERMS}>Terms and Conditions</LegalLink> and the <LegalLink href={PRIVACY}>Privacy Policy</LegalLink></>} />
      {error && <div className="hint hint--error" role="alert"><Icon name="alert" size={14} />{error}</div>}
    </div>
  );
}

/** Said when the button is pressed with the box empty; the server says the same. */
export const NOT_AGREED = 'Tick the box to agree to the Terms and Conditions and the Privacy Policy.';

/** Under Log in, so the pages can be found again after sign-up. */
export const LegalLinks = () => (
  <p className="fine legal-links"><LegalLink href={TERMS}>Terms and Conditions</LegalLink> · <LegalLink href={PRIVACY}>Privacy Policy</LegalLink></p>
);
