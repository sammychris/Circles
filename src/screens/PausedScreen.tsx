import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ban } from 'lucide-react-native';
import { Button } from '../components/Button';
import { ErrorLine } from '../components/ErrorLine';
import { AppealSheet } from '../components/host/HostSheets';
import { LegalModal } from '../components/LegalModal';
import { Text } from '../components/Text';
import { TERMS } from '../content/legal';
import { myAppeal, sendAppeal, type Appeal, type Ban as BanInfo } from '../lib/safety';
import { radius, size, space, useColors } from '../theme';

function when(until: string): string {
  const d = new Date(until);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
const day = (at: string) => new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

// Account suspended or closed (docs/design/pages/removed-warned-suspended.md › 3). Firm, calm, never shaming.
export function PausedScreen({ ban, onLogOut, onDelete }: { ban: BanInfo; onLogOut: () => void; onDelete: () => void }) {
  const colors = useColors();
  // Unknown until it's loaded, so nobody is asked to appeal twice.
  const [appeal, setAppeal] = useState<Appeal | null | undefined>(undefined);
  const [appealing, setAppealing] = useState(false);
  const [rules, setRules] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    myAppeal().then(setAppeal, () => setAppeal(null));
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.gutter, paddingVertical: space[5], justifyContent: 'center', gap: space[5] }}>
        <View
          style={{
            width: size.avatarRoom,
            height: size.avatarRoom,
            borderRadius: radius.pill,
            backgroundColor: colors.dangerSoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ban size={size.icon} color={colors.danger} strokeWidth={size.iconStroke} />
        </View>
        <Text variant="display" accessibilityRole="header">
          {ban.until ? 'Your account is paused' : 'Your account has been closed'}
        </Text>
        <Text variant="body" color="textSoft">
          {ban.until
            ? `Until ${when(ban.until)}, because of: ${ban.reason}.`
            : `Because of a serious breach of our rules: ${ban.reason}.`}
        </Text>
        <View style={{ backgroundColor: colors.surface, borderRadius: radius.card, padding: space[4], gap: space[2] }}>
          {appeal?.answered_at ? (
            <>
              <Text variant="bodyStrong">We looked at your appeal</Text>
              <Text variant="body">{appeal.reply}</Text>
            </>
          ) : appeal ? (
            <Text variant="body">{`Appeal sent on ${day(appeal.sent_at)}. The Circles team will answer here.`}</Text>
          ) : (
            <Text variant="body">Be kind. Everyone in Circles is a real person.</Text>
          )}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: space.gutter, paddingBottom: space[4], gap: space[2] }}>
        {error ? <ErrorLine message={error} /> : null}
        {appeal === null ? <Button label="Appeal" variant="primary" onPress={() => setAppealing(true)} /> : null}
        <Button label="Read the rules" variant="quiet" onPress={() => setRules(true)} />
        <Button label="Log out" variant="quiet" onPress={onLogOut} />
        <Button label="Delete my account" variant="quiet" onPress={onDelete} />
      </View>
      <LegalModal doc={rules ? TERMS : null} onClose={() => setRules(false)} />
      <AppealSheet
        visible={appealing}
        title="Appeal"
        line="Tell the Circles team what happened, in your own words. You can send one appeal, and someone will look at it."
        max={1000}
        onClose={() => setAppealing(false)}
        onSend={(text) => {
          setAppealing(false);
          setError(null);
          sendAppeal(text, null).then(
            () => setAppeal({ sent_at: new Date().toISOString(), answered_at: null, reply: null }),
            () => setError("That didn't send. Check your connection and try again."),
          );
        }}
      />
    </SafeAreaView>
  );
}
