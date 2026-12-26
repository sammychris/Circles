import { Alert, Platform } from 'react-native';

// Asks before doing something; Alert does nothing in a browser, so the web uses the browser's own box.
export function askFirst(title: string, body: string, ok: string, onOk: () => void, cancel = 'Cancel') {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${body}`)) onOk();
    return;
  }
  Alert.alert(title, body, [
    { text: cancel, style: 'cancel' },
    { text: ok, style: 'destructive', onPress: onOk },
  ]);
}
