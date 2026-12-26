import { Component, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { night, space } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

// If a page breaks, say so with a way on, instead of a blank screen. "Try again" builds the app afresh;
// on the web it reloads the page.
export class SomethingWrong extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  again = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.reload();
    else this.setState({ broken: false });
  };

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.gutter, gap: space[4], backgroundColor: night.bg }}>
        <Text variant="title" center accessibilityRole="header">
          Something went wrong
        </Text>
        <Text variant="body" color="textSoft" center>
          It's not you, it's us. Your account is fine.
        </Text>
        <Button label="Try again" variant="primary" onPress={this.again} />
      </View>
    );
  }
}
