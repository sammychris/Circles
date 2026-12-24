import AsyncStorage from '@react-native-async-storage/async-storage';

// A random code this phone keeps, sent along when logging in or signing up. A phone that has logged in
// to an account before can always try its password, whatever wrong tries others make on the nickname.
// It isn't a login by itself and says nothing about the phone or the person.
const KEY = 'circles.device';

export async function deviceCode(): Promise<string | undefined> {
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved) return saved;
    const bytes = new Uint8Array(16);
    if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
    else bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
    const code = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await AsyncStorage.setItem(KEY, code);
    return code;
  } catch {
    return undefined;
  }
}
