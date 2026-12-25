import { Pressable, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { dayWords, lastWords, type PrivateChat, type PrivatePerson } from '../lib/privateChat';
import { clockWords, sameDay } from '../lib/when';
import { opacity, size, space, useColors } from '../theme';
import { Avatar } from './Avatar';
import { Text } from './Text';

// One person and the last thing written between you (People › Friends, and a room's chat). New ones are
// said in words, never with a colour alone.
export function PrivateRow({ person, chat, onPress }: { person: PrivatePerson; chat?: PrivateChat; onPress: () => void }) {
  const colors = useColors();
  const unread = chat?.unread ?? 0;
  const line = chat ? lastWords(chat) : null;
  const when = chat ? (sameDay(chat.lastAt, new Date()) ? clockWords(chat.lastAt) : dayWords(chat.lastAt)) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${person.nickname}. ${unread > 0 ? `${unread} new. ` : ''}${line ? `${line}. ${when}.` : 'Write to them'}`}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.minTarget + space[5], opacity: pressed ? opacity.pressed : 1 })}
    >
      <Avatar userId={person.id} nickname={person.nickname} diameter={size.avatarList} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {person.nickname}
        </Text>
        {line ? (
          <Text variant={unread > 0 ? 'metaStrong' : 'meta'} color={unread > 0 ? 'text' : 'textMeta'} numberOfLines={1}>
            {line}
          </Text>
        ) : null}
      </View>
      {chat ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text variant="meta" color="textMeta">
            {when}
          </Text>
          {unread > 0 ? <Text variant="metaStrong">{unread > 99 ? '99+ new' : `${unread} new`}</Text> : null}
        </View>
      ) : (
        <ChevronRight size={size.icon} color={colors.textMeta} strokeWidth={size.iconStroke} />
      )}
    </Pressable>
  );
}
