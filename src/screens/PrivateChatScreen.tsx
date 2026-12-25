import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, MoreHorizontal } from 'lucide-react-native';
import { BlockSheet } from '../components/BlockSheet';
import { MiniProfileSheet } from '../components/MiniProfileSheet';
import { PrivateChatView } from '../components/PrivateChatView';
import { ReportSheet } from '../components/ReportSheet';
import { Text } from '../components/Text';
import { TopIcon } from '../components/TopIcon';
import { askFirst } from '../lib/ask';
import type { Danger } from '../lib/danger';
import { unsavePerson } from '../lib/people';
import type { PrivatePerson } from '../lib/privateChat';
import { motion, size, space, useColors } from '../theme';

type Props = {
  me: { id: string; nickname: string };
  person: PrivatePerson;
  // With something to say in People: "Femi is blocked."
  onBack: (notice?: string) => void;
  onInvite: (person: PrivatePerson) => void;
  onDanger: (danger: Danger) => void;
};

// A friend's page in People: your messages, and everything about them behind ⋯.
export function PrivateChatScreen({ me, person, onBack, onInvite, onDanger }: Props) {
  const colors = useColors();
  const name = person.nickname;
  const [more, setMore] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [report, setReport] = useState<{ messageId: string | null } | null>(null);
  const [reporting, setReporting] = useState(false);
  // Let one sheet slide away before the next: two can't swap in the same moment on every phone.
  const next = (then: () => void) => setTimeout(then, motion.slow);
  const openReport = (messageId: string | null) => {
    setReport({ messageId });
    setReporting(true);
  };
  // From ⋯ they are the danger. From a report ("Someone may be in danger") it may be them who needs help.
  const danger = (who: { threat: PrivatePerson | null; atRisk: PrivatePerson | null }, messageId: string | null, details?: string) =>
    onDanger({ room: null, others: [], separate: null, ...who, details, privateChat: { messageId } });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: size.minTarget, paddingHorizontal: space[3], gap: space[1] }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to People"
            onPress={() => onBack()}
            style={{ width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' }}
          >
            <ChevronLeft size={size.icon} color={colors.text} strokeWidth={size.iconStroke} />
          </Pressable>
          <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
            {name}
          </Text>
          <TopIcon Icon={MoreHorizontal} label={`More: a room together, block or report ${name}`} onPress={() => setMore(true)} />
        </View>
        <View style={{ flex: 1, paddingHorizontal: space.gutter, paddingTop: space[3], paddingBottom: space[4] }}>
          <PrivateChatView me={me.id} person={person} onReport={(id) => next(() => openReport(id))} onBlock={() => next(() => setBlocking(true))} onInvite={() => onInvite(person)} />
        </View>
      </KeyboardAvoidingView>

      <MiniProfileSheet
        person={more ? person : null}
        saved
        friend
        onClose={() => setMore(false)}
        onInvite={() => {
          setMore(false);
          onInvite(person);
        }}
        onToggleSave={() => {
          setMore(false);
          next(() =>
            askFirst(`Remove ${name} from your friends?`, "You won't be able to write to each other. They aren't told.", 'Remove', () =>
              void unsavePerson(me.id, person.id).then(
                () => onBack(`${name} is no longer in your friends.`),
                () => onBack("That didn't work. Check that you're online."),
              ),
            ),
          );
        }}
        onBlock={() => {
          setMore(false);
          next(() => setBlocking(true));
        }}
        onReport={() => {
          setMore(false);
          next(() => openReport(null));
        }}
        onDanger={() => {
          setMore(false);
          next(() => danger({ threat: person, atRisk: null }, null));
        }}
      />
      <BlockSheet
        me={me.id}
        person={blocking ? person : null}
        onClose={() => setBlocking(false)}
        onBlocked={() => {
          void unsavePerson(me.id, person.id).catch(() => {});
          onBack(`${name} is blocked. Undo in Me, Blocked people.`);
        }}
      />
      <ReportSheet
        visible={reporting}
        roomId={null}
        people={[]}
        startWith={person}
        privateChat={report}
        onClose={() => setReporting(false)}
        onAlsoBlock={() => next(() => setBlocking(true))}
        onDanger={(_, details) => next(() => danger({ threat: null, atRisk: person }, report?.messageId ?? null, details))}
      />
    </SafeAreaView>
  );
}
