import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';

// Alerts on the lock screen ("Ada_K invited you to Ludo night"), sent by the room server through
// Expo's push service. This phone's address (an Expo push token) is saved for whoever is signed in,
// only once they've allowed notifications; Circles never asks just for this on its own.
// Never about a support room (they can't be invited to).

const KEY = 'circles.pushToken';
const CHANNEL = 'invitations';
// Danger alerts, for the Circles team's phones only (the room server sends them to nobody else).
const DANGER_CHANNEL = 'danger';
const supported = Platform.OS !== 'web';
// Alerts only reach the phone app; a browser can't get them, so pages say that instead of blaming the phone.
export const alertsWork = supported;
export const ALERTS_NEED_PHONE = "Alerts come to the Circles app on your phone, and this is the web version. Open Circles on your phone and tap this there.";

// Saves this phone's address if notifications are allowed. Quietly does nothing otherwise, or when
// Firebase isn't set up in this build yet.
export async function registerPush(): Promise<void> {
  if (!supported) return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, {
        name: 'Invitations and messages',
        importance: Notifications.AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync(DANGER_CHANNEL, {
        name: 'Danger alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 600, 300, 600, 300, 600],
      });
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    const { error } = await supabase.rpc('save_push_token', { p_token: token });
    if (error) return;
    await AsyncStorage.setItem(KEY, token);
  } catch {
    // No alerts on this phone for now; invitations still show in Groups.
  }
}

// "Turn on alerts": the phone's own question, then the address is saved.
export async function turnOnAlerts(): Promise<boolean> {
  if (!supported) return false;
  try {
    const now = await Notifications.getPermissionsAsync();
    const granted = now.granted || (now.canAskAgain && (await Notifications.requestPermissionsAsync()).granted);
    if (granted) await registerPush();
    return granted;
  } catch {
    return false;
  }
}

export async function alertsAllowed(): Promise<boolean> {
  if (!supported) return true;
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return true;
  }
}

// Logging out: this phone stops getting that account's alerts. Runs while still signed in. The phone
// also drops its address altogether, so even if the server couldn't be told (offline), the old
// address stops working and the room server forgets it at the next alert. A new address is made at
// the next sign-in.
export async function forgetPush(): Promise<void> {
  if (!supported) return;
  try {
    const token = await AsyncStorage.getItem(KEY);
    if (token) await supabase.rpc('forget_push_token', { p_token: token });
  } catch {
    // Covered by dropping the address below.
  }
  try {
    await Notifications.unregisterForNotificationsAsync();
    await AsyncStorage.removeItem(KEY);
  } catch {
    // Nothing else to do.
  }
}
