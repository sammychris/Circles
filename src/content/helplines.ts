// Real, checked numbers from Sammy. Never guess one: wrong numbers in a crisis do real harm.
// Until Sammy provides them these stay null, and the help screens say so plainly instead.

// The under-18 screen.
export const YOUTH_HELPLINE: string | null = null;

// The "Need more help" screen (docs/screens/03-need-more-help.png).
export const CRISIS_LINE: { name: string; number: string } | null = null;
// From Sammy, 2026-12-25. Nigeria's national emergency number (ncc.gov.ng) and Europe's (the European
// Commission); mobile networks in many other countries connect it too, but not everywhere.
export const EMERGENCY_NUMBER: string | null = '112';
export const WHERE_IT_WORKS =
  "112 is the emergency number in Nigeria and across Europe, and many phones connect it in other countries. If it doesn't work where you are, call your local emergency number or go to the nearest hospital.";
