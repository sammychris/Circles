import { View } from 'react-native';
import { TableAction } from '../../components/TableAction';
import { Text } from '../../components/Text';
import { space } from '../../theme';

// Watching a team game: there's a seat on the smaller team for anyone who came late or stepped out.
export function WatchingTeams({ full, onJoin }: { full: boolean; onJoin: () => void }) {
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="meta" color="textSoft">
        {full ? "You're watching: both teams are full. You're in the next game." : "You're watching. Join in, and you go on the smaller team."}
      </Text>
      {full ? null : <TableAction label="Join the game" onPress={onJoin} />}
    </View>
  );
}
