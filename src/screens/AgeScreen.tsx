import { useRef, useState } from 'react';
import { TextInput, View } from 'react-native';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { TextField } from '../components/TextField';
import { ErrorLine } from '../components/ErrorLine';
import { supabase } from '../lib/supabase';
import { ageOn, dateInWords, looksOffline, parseDateOfBirth, toIsoDate } from '../lib/validation';
import { OFFLINE_TEXT } from './EmailScreen';
import { space } from '../theme';

type Props = { onSaved: () => void; onBack: () => void };

// New accounts only: asked once, after the email code and before the nickname (docs/design/pages/age-check.md).
export function AgeScreen({ onSaved, onBack }: Props) {
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The date is read back before it's saved: it can only be given once.
  const [checking, setChecking] = useState<Date | null>(null);
  const monthRef = useRef<TextInput>(null);
  const yearRef = useRef<TextInput>(null);

  function check() {
    const dob = parseDateOfBirth(day, month, year);
    if (!day || !month || !year) setError('Fill in the day, the month and the year.');
    else if (year.length < 4) setError('Write the year in full, like 1992.');
    else if (Number(year) > new Date().getFullYear() || Number(year) < 1900) setError('Check the year.');
    else if (!dob) setError("That date doesn't exist. Check the day and the month.");
    else setChecking(dob);
  }

  async function save(dob: Date) {
    setBusy(true);
    setError(null);
    const { error: saveError } = await supabase.rpc('set_date_of_birth', { dob: toIsoDate(dob) });
    setBusy(false);
    if (saveError) {
      if (saveError.message.includes('already_set')) {
        setError("You've already told us your date of birth.");
        onSaved();
        return;
      }
      setError(
        saveError.message.includes('invalid_date')
          ? 'Check the date.'
          : looksOffline(saveError.message)
            ? OFFLINE_TEXT
            : "We couldn't save that. Try again.",
      );
      return;
    }
    onSaved();
  }

  const digitsOnly = (t: string) => t.replace(/\D/g, '');

  if (checking) {
    const change = () => {
      setChecking(null);
      setError(null);
    };
    return (
      <AuthLayout
        title="Is this right?"
        body={`You were born on ${dateInWords(checking)}, so you're ${ageOn(checking)}. Check the year: you can't change this later by yourself.`}
        onBack={busy ? undefined : change}
        backHint="Takes you back to change the date"
        footer={
          <>
            {error ? <ErrorLine message={error} /> : null}
            <Button label="Yes, that's right" variant="primary" loading={busy} onPress={() => void save(checking)} />
            <Button label="Change the date" variant="quiet" disabled={busy} onPress={change} />
          </>
        }
      />
    );
  }

  return (
    <AuthLayout
      title="Before your first room"
      body="Rooms are live voice with people you don't know, so they're for people 18 and over. When were you born? We never show your age to anyone."
      onBack={onBack}
      backHint="Takes you back to Home"
      footer={
        <Button label="Continue" variant="primary" onPress={check} />
      }
    >
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', gap: space[3] }}>
          <TextField
            label="Day"
            value={day}
            onChangeText={(t) => {
              const v = digitsOnly(t).slice(0, 2);
              setDay(v);
              setError(null);
              if (v.length === 2) monthRef.current?.focus();
            }}
            placeholder="DD"
            invalid={!!error}
            keyboardType="number-pad"
            maxLength={2}
            style={{ flex: 1 }}
            autoFocus
          />
          <TextField
            ref={monthRef}
            label="Month"
            value={month}
            onChangeText={(t) => {
              const v = digitsOnly(t).slice(0, 2);
              setMonth(v);
              setError(null);
              if (v.length === 2) yearRef.current?.focus();
            }}
            placeholder="MM"
            invalid={!!error}
            keyboardType="number-pad"
            maxLength={2}
            style={{ flex: 1 }}
          />
          <TextField
            ref={yearRef}
            label="Year"
            value={year}
            onChangeText={(t) => {
              setYear(digitsOnly(t).slice(0, 4));
              setError(null);
            }}
            placeholder="YYYY"
            invalid={!!error}
            keyboardType="number-pad"
            maxLength={4}
            style={{ flex: 1.4 }}
          />
        </View>
        {error ? <ErrorLine message={error} /> : null}
      </View>
    </AuthLayout>
  );
}
