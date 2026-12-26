/**
 * The published versions of the Terms and Conditions and the two privacy policies, from the one list the server checks a
 * sign-up against (backend: LegalVersions). A version takes effect at the start of its date in Central time.
 */
import published from '../../../../backend/core/src/main/resources/bladebook/legal-versions.json';
import { todayIn } from '../logic/schedule';

export type LegalSide = 'coach' | 'family';
export type LegalDocument = 'terms' | 'privacy-coach' | 'privacy-family';
export interface LegalVersion { version: string; effectiveDate: string }
export type LegalVersions = Record<LegalDocument, LegalVersion[]>;

/** What a ticked box agreed to: the versions shown beside it. The server stamps the time. */
export interface Acceptance { termsVersion: string; privacyVersion: string }

export const LEGAL_VERSIONS: LegalVersions = published;

export const legalToday = () => todayIn('America/Chicago');

/** The version in force on a day (yyyy-mm-dd): the latest whose date has come. The first one, before any has. */
export function inForce(versions: LegalVersion[], day: string): LegalVersion {
  const oldestFirst = [...versions].sort((one, other) => one.effectiveDate.localeCompare(other.effectiveDate));
  return oldestFirst.filter((version) => version.effectiveDate <= day).at(-1) ?? oldestFirst[0]!;
}

export const privacyFor = (side: LegalSide): LegalDocument => (side === 'coach' ? 'privacy-coach' : 'privacy-family');

/** What agreeing on a website agrees to today. */
export function currentAcceptance(side: LegalSide): Acceptance {
  const day = legalToday();
  return {
    termsVersion: inForce(LEGAL_VERSIONS.terms, day).version,
    privacyVersion: inForce(LEGAL_VERSIONS[privacyFor(side)], day).version,
  };
}

export const sameAcceptance = (one: Acceptance, other: Acceptance) =>
  one.termsVersion === other.termsVersion && one.privacyVersion === other.privacyVersion;
