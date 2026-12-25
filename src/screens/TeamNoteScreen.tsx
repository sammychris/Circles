import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertTriangle, MessageCircle } from 'lucide-react-native';
import { Button } from '../components/Button';
import { ErrorLine } from '../components/ErrorLine';
import { AppealSheet } from '../components/host/HostSheets';
import { Text } from '../components/Text';
import { seeTeamNote, sendAppeal, type TeamNote } from '../lib/safety';
import { radius, size, space, useColors } from '../theme';

// A note from the Circles team, shown once before anything else (docs/design/pages/removed-warned-suspended.md
// › 2). A warning says which rule, and can be appealed; it never says who reported anything.
export function TeamNoteScreen({ note, onSeen }: { note: TeamNote; onSeen: () => void }) {
  const colors = useColors();
  const [appealing, setAppealing] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const warning = note.kind === 'warning';
  const Icon = warning ? AlertTriangle : MessageCircle;

  // Only once it's saved: a warning nobody recorded as read would come back for ever, or never.
  const seen = () => {
    setBusy(true);
    setError(null);
    seeTeamNote(note.id).then(onSeen, () => {
      setBusy(false);
      setError("That didn't save. Check your connection and try again.");
    });
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.gutter, paddingVertical: space[5], gap: space[5] }}>
        <View
          style={{
            width: size.avatarRoom,
            height: size.avatarRoom,
            borderRadius: radius.pill,
            backgroundColor: colors.emberSoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={size.icon} color={colors.ember} strokeWidth={size.iconStroke} />
        </View>
        <Text variant="display" accessibilityRole="header">
          {warning ? 'A reminder about our rules' : note.kind === 'appeal' ? 'We looked at your appeal' : 'From the Circles team'}
        </Text>
        {warning && note.rule ? (
          <>
            <Text variant="body" color="textSoft">
              We looked into something, and it broke this rule:
            </Text>
            <View style={{ backgroundColor: colors.surface, borderRadius: radius.card, padding: space[4] }}>
              <Text variant="bodyStrong">{note.rule}</Text>
            </View>
          </>
        ) : null}
        <Text variant="body">{note.body}</Text>
        {sent ? (
          <Text variant="body" color="textSoft">
            Your appeal is with the Circles team. They'll answer here.
          </Text>
        ) : null}
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: space[4], gap: space[2] }}>
        {error ? <ErrorLine message={error} /> : null}
        <Button label={warning ? 'I understand' : 'OK'} variant="primary" loading={busy} onPress={seen} />
        {warning && !sent ? <Button label="This wasn't me" variant="quiet" onPress={() => setAppealing(true)} /> : null}
      </View>
      <AppealSheet
        visible={appealing}
        title="This wasn't me"
        line="Tell the Circles team what happened. Someone will look at it again."
        max={1000}
        onClose={() => setAppealing(false)}
        onSend={(text) => {
          setAppealing(false);
          setError(null);
          sendAppeal(text, note.id).then(
            () => setSent(true),
            () => setError("That didn't send. Check your connection and try again."),
          );
        }}
      />
    </SafeAreaView>
  );
}
