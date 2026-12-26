import { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { clock } from '../../rooms/phase';
import type { RoomRequest } from '../../rooms/api';
import { myOpenSession, type OpenSession } from '../../support/api';
import { useHere } from '../../rooms/here';
import { radius, space, useColors } from '../../theme';
import { Button } from '../Button';
import { Text } from '../Text';

const CHECK_MS = 10_000;

// The one-on-one this person can still go back to, checked while the page is open and whenever the app
// comes back to the front. Nothing about it is kept on the phone.
export function useOpenSession(): { session: OpenSession | null; check: () => void } {
  const [session, setSession] = useState<OpenSession | null>(null);
  const check = useCallback(() => {
    void myOpenSession()
      .then(setSession)
      .catch(() => {});
  }, []);
  useEffect(() => {
    check();
    const timer = setInterval(check, CHECK_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [check]);
  return { session, check };
}

export const sessionRequest = (s: OpenSession): RoomRequest => ({ kind: 'join', roomId: s.roomId, ...(s.iHost ? {} : { oneOnOneId: s.id }) });

// "Go back to your session": shown to both people while it's open, wherever they'd look for it. Only on
// their own screen (CLAUDE.md, Never list), and `quiet` (Home) doesn't say with whom.
export function OpenSessionCard({ session, onEnter, quiet = false }: { session: OpenSession | null; onEnter: (r: RoomRequest) => void; quiet?: boolean }) {
  const colors = useColors();
  // Already in it (minimised): its own bar brings them back.
  const here = useHere();
  if (!session || session.roomId === here) return null;
  const left = Math.max(0, session.secondsLeft);
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: colors.emberTint, borderRadius: radius.card, padding: space[4], gap: space[3] }}>
      <View style={{ gap: space[1] }}>
        <Text variant="heading">{quiet ? 'Your session is still open' : `Your session with ${session.nickname} is still open`}</Text>
        <Text variant="meta" color="textSoft" style={{ fontVariant: ['tabular-nums'] }}>
          {session.paused ? `The clock has stopped. ${clock(left)} left when you're both back.` : `${clock(left)} left.`}
        </Text>
      </View>
      <Button label="Go back to your session" variant="primary" onPress={() => onEnter(sessionRequest(session))} />
    </View>
  );
}
