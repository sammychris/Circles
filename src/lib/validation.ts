// Small checks shared by the sign-up screens. The database repeats the important ones (18+, nickname),
// so these are for quick, friendly messages, not for safety.

export const ADULT_AGE = 18;
export const NICKNAME_MAX = 20;

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

// Email codes are 6 digits (some Supabase projects use 8).
export function cleanCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 8);
}

export function isCodeComplete(code: string): boolean {
  return code.length >= 6;
}

// Returns a real calendar date, or null for things like 31 February.
export function parseDateOfBirth(day: string, month: string, year: string, today = new Date()): Date | null {
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return null;
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (y < 1900) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > today.getTime()) return null;
  return date;
}

export function isAdult(dob: Date, today = new Date()): boolean {
  const cutoff = new Date(Date.UTC(today.getUTCFullYear() - ADULT_AGE, today.getUTCMonth(), today.getUTCDate()));
  return dob.getTime() <= cutoff.getTime();
}

// How old someone is today.
export function ageOn(dob: Date, today = new Date()): number {
  const years = today.getUTCFullYear() - dob.getUTCFullYear();
  const hadBirthday =
    today.getUTCMonth() > dob.getUTCMonth() || (today.getUTCMonth() === dob.getUTCMonth() && today.getUTCDate() >= dob.getUTCDate());
  return hadBirthday ? years : years - 1;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "5 March 1992"
export function dateInWords(dob: Date): string {
  return `${dob.getUTCDate()} ${MONTHS[dob.getUTCMonth()]} ${dob.getUTCFullYear()}`;
}

// "2026-10-08" style, as the database wants it.
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type NicknameProblem = 'tooShort' | 'tooLong' | 'badCharacters' | 'looksLikeNumber' | 'reserved' | null;

// Names that could pass for the Circles team. The database refuses them too (open_test_extras migration).
const RESERVED_ANYWHERE = /(circles|admin|moderator|official)/i;
const RESERVED_EXACT = new Set(['host', 'support', 'team', 'staff', 'mod', 'help', 'helpline', 'system']);

export function isReservedNickname(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return RESERVED_ANYWHERE.test(lower) || RESERVED_EXACT.has(lower);
}

export function nicknameProblem(input: string): NicknameProblem {
  const name = input.trim();
  if (name.length < 2) return 'tooShort';
  if (name.length > NICKNAME_MAX) return 'tooLong';
  if (!/^[A-Za-z0-9_]+$/.test(name)) return 'badCharacters';
  if (/[0-9]{7,}/.test(name)) return 'looksLikeNumber';
  if (isReservedNickname(name)) return 'reserved';
  return null;
}

export const NICKNAME_PROBLEM_TEXT: Record<Exclude<NicknameProblem, null>, string> = {
  tooShort: 'Use at least 2 characters.',
  tooLong: `Use ${NICKNAME_MAX} characters or fewer.`,
  badCharacters: 'Use only letters, numbers and _ (no spaces).',
  looksLikeNumber: "That looks like a phone number. Pick something that isn't.",
  reserved: 'That name is kept for the Circles team. Pick another.',
};

export const PASSWORD_MIN = 8;

// Accounts without an email get a login-only address for their password (the room server's
// set_password). It never receives mail and is never shown.
export const LOGIN_ONLY_EMAIL = '@users.circles.invalid';

export function realEmail(email: string | null | undefined): string | null {
  return email && !email.endsWith(LOGIN_ONLY_EMAIL) ? email : null;
}

// supabase-js reports a dropped connection as a failed fetch rather than a status code.
export function looksOffline(message: string | undefined): boolean {
  return !!message && /network request failed|failed to fetch|fetch failed/i.test(message);
}
