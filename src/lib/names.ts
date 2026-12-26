// Names that pass for the Circles team or a host, and insults: the same rules as the database's
// refuse_reserved_nickname (scripts/name-cases.json is checked against both). 0 and o are the same
// letter here, and so are 1, l and I, so "Circ1es_Staff" and "CircIes" are refused too.

const SAME: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', l: 'i', _: '' };

export function plainName(name: string): string {
  return Array.from(name.toLowerCase())
    .map((c) => SAME[c] ?? c)
    .join('');
}

const TEAM_ANYWHERE = /(circies|admin|moderator|officiai|support|heipiine|heipdesk|therapist|counseiior|counseior|safetyteam)/;
const TEAM_WHOLE = new Set(['host', 'team', 'staff', 'mod', 'mods', 'heip', 'system']);
const TEAM_PART = new Set(['staff', 'mod', 'mods', 'host']);
const RUDE_ANYWHERE = /(fuck|nigger|nigga|faggot|motherf)/;
const RUDE_IN_WORD = /(bitch|whore|siut|cunt|bastard|assho|dickhead|retard|stupid|idiot|pussy|paedophi|pedophi|ashawo|oiosho|anuofia)/;
const RUDE_WORD = new Set(['fooi', 'mumu', 'werey', 'rapist']);

export function nameProblem(name: string): 'reserved' | 'rude' | null {
  // "Badminton" has "admin" in it.
  const whole = plainName(name).replace(/badminton/g, '');
  if (RUDE_ANYWHERE.test(whole)) return 'rude';
  if (TEAM_ANYWHERE.test(whole) || TEAM_WHOLE.has(plainName(name.replace(/[0-9_]+$/, '')))) return 'reserved';
  for (const part of name.toLowerCase().split('_')) {
    // "staff1" is still staff.
    if (TEAM_PART.has(part.replace(/[0-9]+$/, ''))) return 'reserved';
    const plain = plainName(part);
    if (RUDE_IN_WORD.test(plain) || RUDE_WORD.has(plain)) return 'rude';
  }
  return null;
}
