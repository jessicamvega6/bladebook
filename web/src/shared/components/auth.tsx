/**
 * Parts the sign-in forms share on both websites (ADR-023 d11): the password rules, ticked off as they're met (the
 * design's pwRules), and the 6-digit code boxes (the design's codeBoxes).
 */
import { useId, useRef, useState } from 'react';
import { Icon } from './harbor';
import './auth.css';

/** The user pool's policy (infra/lib/identity-stack.ts): at least 8 characters with upper, lower, a number and a symbol. */
export const PASSWORD_RULES: Array<[string, (password: string) => boolean]> = [
  ['At least 8 characters', (password) => password.length >= 8],
  ['An uppercase letter', (password) => /[A-Z]/.test(password)],
  ['A lowercase letter', (password) => /[a-z]/.test(password)],
  ['A number', (password) => /[0-9]/.test(password)],
  ['A symbol (!@#$…)', (password) => /[^A-Za-z0-9]/.test(password)],
];

export function passwordOk(password: string): boolean {
  return PASSWORD_RULES.every(([, ok]) => ok(password));
}

export function PasswordRules({ password }: { password: string }) {
  return (
    <ul className="rules">{PASSWORD_RULES.map(([text, rule]) => (
      <li key={text} className={rule(password) ? 'is-ok' : ''}><Icon name={rule(password) ? 'check' : 'x'} size={13} />{text}</li>
    ))}</ul>
  );
}

/**
 * Six boxes, one digit each. One real input underneath takes the typing and a pasted code (and the phone's offer to
 * fill in the code from the email), so it reads as a single "Code" field to a screen reader.
 */
export function CodeInput({ value, onChange, label = 'Code', error }: {
  value: string; onChange: (value: string) => void; label?: string; error?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');
  const at = Math.min(value.length, 5);
  return (
    <div className={`field${error ? ' field--error' : ''}`}>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="otp otp--input" onClick={() => input.current?.focus()}>
        <input id={id} ref={input} className="otp__real" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
          value={value} aria-invalid={error ? true : undefined}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))} />
        {digits.map((digit, index) => (
          <span key={index} aria-hidden="true" className={`otp__box${digit.trim() ? ' is-filled' : ''}${focused && index === at ? ' is-focus' : ''}`}>{digit.trim()}</span>
        ))}
      </div>
      {error && <div className="hint hint--error"><Icon name="alert" size={14} />{error}</div>}
    </div>
  );
}
