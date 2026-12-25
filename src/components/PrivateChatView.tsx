import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AlertCircle, Clock, DoorOpen } from 'lucide-react-native';
import { PRIVATE_DAYS, PRIVATE_MAX, PROBLEM_WORDS, cleanPrivate, dayWords, runs, type PrivateMessage, type PrivatePerson } from '../lib/privateChat';
import type { Pending } from '../lib/outbox';
import { usePrivateChat } from '../lib/usePrivateChat';
import { clockWords } from '../lib/when';
import { border, bubble, opacity, radius, size, space, useColors } from '../theme';
import { Button } from './Button';
import { Composer } from './Composer';
import { LoadError, SkeletonRows } from './Scheduled';
import { Sheet } from './Sheet';
import { Text } from './Text';

type Props = {
  me: string;
  person: PrivatePerson;
  // Opened inside a room. here: they're in it right now. paused: why the room's chat isn't open yet.
  room?: { id: string; here: boolean; friend: boolean; paused: string | null } | null;
  // A message of theirs, tapped.
  onReport: (messageId: string | null) => void;
  onBlock: () => void;
  // Friends, with nothing written yet: a room for the two of you.
  onInvite?: () => void;
  onSent?: () => void;
};

// What was being written to each person, kept while you look elsewhere. Gone with the app.
const drafts = new Map<string, string>();

// The messages between two people and where to write the next one. Used by the page in People and by the
// sheet in a room (docs/design/pages/private-messages.md).
export function PrivateChatView({ me, person, room = null, onReport, onBlock, onInvite, onSent }: Props) {
  const colors = useColors();
  const name = person.nickname;
  const chat = usePrivateChat(me, person.id, room?.here ? room.id : null, onSent);
  const { messages, pending } = chat;
  const list = useRef<ScrollView>(null);
  const atBottom = useRef(true);
  const [tapped, setTapped] = useState<PrivateMessage | null>(null);
  const [failed, setFailed] = useState<Pending | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const friend = chat.friend ?? room?.friend ?? true;
  const left = !!room && !friend && !room.here;
  // Closed: you aren't friends, and you aren't in a room together. Never why, or whose doing it was.
  const closed = chat.state === 'ready' && !friend && (!room || left);
  const count = messages.length + pending.length;
  const newest = messages[messages.length - 1]?.no ?? 0;
  useEffect(() => {
    if (atBottom.current) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 0);
  }, [count, newest, chat.state]);

  const send = (text: string) => {
    if (!cleanPrivate(text)) return false;
    atBottom.current = true;
    setNote(null);
    chat.send(text);
    return true;
  };

  const key = `${me}:${person.id}`;
  const paused = room && !friend ? room.paused : null;
  // Never a padlock: messages aren't locked end to end.
  const WhenIcon = room && !friend ? DoorOpen : Clock;
  const blocked = [...pending].reverse().find((p) => p.problem);

  if (chat.state === 'loading') return <SkeletonRows />;
  if (chat.state === 'failed') return <LoadError what="your messages" onRetry={() => void chat.look()} />;

  return (
    <View style={{ flexShrink: 1, flexGrow: 1, gap: space[4] }}>
      <ScrollView
        ref={list}
        style={{ flexShrink: 1, flexGrow: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: space[2], paddingBottom: space[2] }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={({ nativeEvent: e }) => {
          atBottom.current = e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - space[7];
        }}
      >
        {closed && !room ? (
          <View style={{ flexGrow: 1, justifyContent: 'center', gap: space[2] }}>
            <Text variant="title" center>
              This chat is closed
            </Text>
            <Text variant="body" color="textSoft" center>
              {`You can write to ${name} again if you save each other, or while you're in the same room.`}
            </Text>
          </View>
        ) : (
          <>
            {chat.more ? (
              <Button
                label="Earlier messages"
                variant="quiet"
                loading={busy}
                onPress={() => {
                  atBottom.current = false;
                  setBusy(true);
                  void chat.earlier().then((ok) => {
                    setBusy(false);
                    if (!ok) setNote("Couldn't load those. Check your connection.");
                  });
                }}
              />
            ) : (
              <View style={{ gap: space[2], alignItems: 'center', paddingBottom: space[4] }}>
                <WhenIcon size={size.iconButton20} color={colors.textMeta} strokeWidth={size.iconStroke} />
                <Text variant="meta" color="textMeta" center>
                  {room && !friend
                    ? "Open while you're both in this room. Save each other, and you can write any time."
                    : `Messages are deleted after ${PRIVATE_DAYS} days.`}
                </Text>
              </View>
            )}
            {count === 0 && !closed ? (
              <View style={{ flexGrow: 1, justifyContent: 'center', gap: space[4] }}>
                <Text variant="body" color="textSoft" center>
                  {`Nothing here yet. Say hello to ${name}.`}
                </Text>
                {onInvite ? <Button label={`Invite ${name} to a room`} onPress={onInvite} /> : null}
              </View>
            ) : null}
            {runs(messages).map(({ m, newDay, endsRun }) => (
              <View key={m.id} style={{ gap: space[1] }}>
                {newDay ? (
                  <Text variant="meta" color="textMeta" center style={{ paddingVertical: space[2] }}>
                    {dayWords(m.at)}
                  </Text>
                ) : null}
                <Bubble mine={m.mine} name={name} text={m.text} time={endsRun ? clockWords(m.at) : null} onPress={() => setTapped(m)} />
              </View>
            ))}
            {pending.map((p) => (
              <Bubble key={p.key} mine name={name} text={p.text} time={p.problem ? null : 'Sending…'} problem={p.problem ? 'Not sent' : null} onPress={p.problem ? () => setFailed(p) : undefined} />
            ))}
          </>
        )}
      </ScrollView>

      {closed ? (
        <View style={{ gap: space[3] }}>
          {left ? (
            <Text variant="body" color="textSoft" center accessibilityLiveRegion="polite">
              {`${name} has left the room, so this chat is closed. If you save each other, you can write any time.`}
            </Text>
          ) : null}
          <Button label={`Report ${name}`} variant="quiet" onPress={() => onReport(null)} />
        </View>
      ) : (
        <Composer
          maxLength={PRIVATE_MAX}
          paused={!!paused}
          placeholder={paused ? 'Not open yet' : undefined}
          note={paused ?? (blocked?.problem ? PROBLEM_WORDS[blocked.problem](name) : null) ?? note ?? (chat.offline ? "You're offline. New messages show when you're back." : null)}
          phoneLine={`${name} will see it, and could keep it. You can stay in touch here without it.`}
          onSend={send}
          draft={drafts.get(key)}
          onDraft={(t) => drafts.set(key, t)}
        />
      )}

      <Sheet visible={!!tapped} onClose={() => setTapped(null)}>
        {tapped ? (
          <>
            <View style={{ gap: space[2] }}>
              <Text variant="title" accessibilityRole="header">
                {tapped.mine ? 'Your message' : `From ${name}`}
              </Text>
              <Text variant="body" color="textSoft" selectable>
                {tapped.text ?? (tapped.mine ? 'You took this message back.' : `${name} took this message back.`)}
              </Text>
            </View>
            <View style={{ gap: space[3] }}>
              {tapped.mine ? (
                tapped.text !== null ? (
                  <>
                    <Button
                      label="Take it back"
                      onPress={() => {
                        const m = tapped;
                        setTapped(null);
                        void chat.takeBack(m.id).then((ok) => setNote(ok ? `Taken back. ${name} may have read it already.` : "That didn't work. Check your connection."));
                      }}
                    />
                  </>
                ) : null
              ) : (
                <>
                  <Button
                    label="Report this message"
                    onPress={() => {
                      const m = tapped;
                      setTapped(null);
                      onReport(m.id);
                    }}
                  />
                  <Button
                    label={`Block ${name}`}
                    onPress={() => {
                      setTapped(null);
                      onBlock();
                    }}
                  />
                </>
              )}
              <Button label="Close" variant="quiet" onPress={() => setTapped(null)} />
            </View>
          </>
        ) : null}
      </Sheet>
      <Sheet visible={!!failed} onClose={() => setFailed(null)}>
        {failed ? (
          <>
            <View style={{ gap: space[2] }}>
              <Text variant="title" accessibilityRole="header">
                Not sent
              </Text>
              <Text variant="body" color="textSoft">
                {failed.text}
              </Text>
            </View>
            <View style={{ gap: space[3] }}>
              <Button
                label="Try again"
                onPress={() => {
                  chat.again(failed);
                  setFailed(null);
                }}
              />
              <Button
                label="Delete it"
                variant="quiet"
                onPress={() => {
                  chat.drop(failed.key);
                  setFailed(null);
                }}
              />
            </View>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

// One message. Whose it is shows by side, by colour (yours in lamplight, theirs in quiet grey), and in words for screen readers.
function Bubble({
  mine,
  name,
  text,
  time,
  problem = null,
  onPress,
}: {
  mine: boolean;
  name: string;
  text: string | null;
  time: string | null;
  problem?: string | null;
  onPress?: () => void;
}) {
  const colors = useColors();
  const said = text ?? (mine ? 'You took a message back' : `${name} took a message back`);
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', alignItems: mine ? 'flex-end' : 'flex-start', maxWidth: bubble.maxWidth, gap: space[1] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${text === null ? '' : mine ? 'You: ' : `${name}: `}${said}${problem ? `. ${problem}` : ''}`}
        accessibilityHint={problem ? 'Try again or delete it' : mine ? 'Take it back' : 'Report or block'}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => ({
          minHeight: size.minTarget,
          justifyContent: 'center',
          paddingHorizontal: space[4],
          paddingVertical: space[2],
          borderRadius: radius.card,
          backgroundColor: text === null ? 'transparent' : mine ? colors.emberTint : colors.surface,
          borderWidth: border.hairline,
          borderColor: text === null ? 'transparent' : mine ? colors.emberSoft : colors.raised,
          opacity: pressed ? opacity.pressed : 1,
        })}
      >
        <Text variant={text === null ? 'meta' : 'body'} color={text === null ? 'textMeta' : 'text'}>
          {said}
        </Text>
      </Pressable>
      {problem ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1], paddingHorizontal: space[2] }}>
          <AlertCircle size={size.iconMeta} color={colors.danger} strokeWidth={size.iconStroke} />
          <Text variant="meta" color="danger">
            {problem}
          </Text>
        </View>
      ) : time ? (
        <Text variant="meta" color="textMeta" style={{ paddingHorizontal: space[2] }}>
          {time}
        </Text>
      ) : null}
    </View>
  );
}
