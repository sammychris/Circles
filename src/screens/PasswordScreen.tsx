import { useState } from 'react';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { PASSWORD_MIN, looksOffline } from '../lib/validation';
import { PasswordError, setPassword } from '../rooms/api';
import { OFFLINE_TEXT } from './EmailScreen';

// Sets or changes the password, from Me or straight after a password reset email.
// The password they have now is asked first, so a phone left open can't be used to take the account.
export function PasswordScreen({ title, askCurrent, onClose, onSaved }: { title: string; askCurrent: boolean; onClose: () => void; onSaved: () => void }) {
  const [current, setCurrent] = useState('');
  const [currentError, setCurrentError] = useState<string | null>(null);
  // The server can still ask for it (a reset email from more than an hour ago).
  const [asking, setAsking] = useState(askCurrent);
  const [password, setPasswordText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const short = password.length < PASSWORD_MIN;
    if (short) setError(`Use at least ${PASSWORD_MIN} characters.`);
    if (asking && !current) setCurrentError('Type the password you have now.');
    if (short || (asking && !current)) return;
    setBusy(true);
    setError(null);
    setCurrentError(null);
    try {
      await setPassword(password, asking ? current : undefined);
      onSaved();
    } catch (e) {
      setBusy(false);
      if (e instanceof PasswordError) {
        setAsking(true);
        setCurrentError(
          e.code === 'locked'
            ? 'Too many wrong tries. Wait 15 minutes, then try again.'
            : e.code === 'wrong_current'
              ? "That isn't the password you have now. Try again."
              : 'Type the password you have now.',
        );
        return;
      }
      setError(looksOffline((e as Error).message) ? OFFLINE_TEXT : "We couldn't save your password. Try again.");
    }
  }

  return (
    <AuthLayout
      title={title}
      body="You'll log in with your nickname and this password."
      onBack={onClose}
      footer={<Button label="Save password" variant="primary" loading={busy} onPress={() => void save()} />}
    >
      {asking ? (
        <TextField
          label="Password you have now"
          value={current}
          onChangeText={(t) => {
            setCurrent(t);
            setCurrentError(null);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          maxLength={72}
          helper="Forgot it? Log out, then tap Forgot your password. That needs an email on your account."
          error={currentError}
          autoFocus
        />
      ) : null}
      <TextField
        label="New password"
        value={password}
        onChangeText={(t) => {
          setPasswordText(t);
          setError(null);
        }}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        maxLength={72}
        helper={`At least ${PASSWORD_MIN} characters.`}
        error={error}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        autoFocus={!asking}
      />
    </AuthLayout>
  );
}
