import AsyncStorage from '@react-native-async-storage/async-storage';

// Someone answered under 18 on this phone: rooms stay closed on it until their 18th birthday, whichever
// account is logged in, so a new account can't just try another date (docs/design/pages/age-check.md).
// shortcut: self-declared and per phone; phone checks can make it stronger later.
const KEY = 'circles.under18Until';
// The account that answered, so a date the team has put right opens rooms again on this phone too.
const BY = 'circles.under18By';

export async function underAgeUntil(): Promise<number> {
  try {
    return Number((await AsyncStorage.getItem(KEY)) ?? 0);
  } catch {
    return 0;
  }
}

// This account's date shows an adult: if it was the one that closed rooms here (a typing mistake the team
// has since corrected), they open again. Another account's date never opens them.
export async function clearUnderAge(userId: string): Promise<void> {
  try {
    if ((await AsyncStorage.getItem(BY)) === userId) await AsyncStorage.multiRemove([KEY, BY]);
  } catch {
    // Tried again next time Circles opens.
  }
}

export async function rememberUnderAge(dateOfBirth: string, userId: string): Promise<void> {
  const eighteen = new Date(dateOfBirth);
  eighteen.setFullYear(eighteen.getFullYear() + 18);
  try {
    await AsyncStorage.multiSet([
      [KEY, String(eighteen.getTime())],
      [BY, userId],
    ]);
  } catch {
    // The server still keeps this account out of rooms.
  }
}
