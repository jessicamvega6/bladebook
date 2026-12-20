/**
 * The one shape every phone box tidies a number into when the person leaves it: "(205) 555-0142".
 * A North American number (10 digits, or 11 starting with 1, with or without a +) takes that shape. Anything else
 * (an overseas number, too few or too many digits, a letter) comes back as typed, so the form's own check can
 * still show what is wrong with it.
 */
export function formatPhone(typed: string): string {
  const trimmed = typed.trim();
  if (!/^[0-9 +().-]+$/.test(trimmed)) return typed;
  const plus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  else if (plus || digits.length !== 10) return typed;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}
