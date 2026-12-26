import { alertWords, dial } from '../src/lib/danger';
import { EMERGENCY_NUMBER } from '../src/content/helplines';
import { Linking } from 'react-native';

jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

describe('danger alerts in words', () => {
  it('says who pressed, who they worry about and who the danger is', () => {
    expect(alertWords({ presser: 'kemi', worriedAbout: null, threat: null, blocked: false })).toBe('kemi pressed danger.');
    expect(alertWords({ presser: 'kemi', worriedAbout: null, threat: 'tunde', blocked: true })).toBe('kemi pressed danger. The danger is tunde, now blocked.');
    expect(alertWords({ presser: 'grace', worriedAbout: 'kemi', threat: null, blocked: false })).toBe('grace is worried about kemi.');
    expect(alertWords({ presser: 'grace', worriedAbout: 'kemi', threat: 'tunde', blocked: false })).toBe('grace is worried about kemi. The danger is tunde.');
    // Reported as maybe in danger, then named as the danger.
    expect(alertWords({ presser: 'ada', worriedAbout: 'tunde', threat: 'tunde', blocked: true })).toBe('ada pressed danger. The danger is tunde, now blocked.');
    expect(alertWords({ presser: null, worriedAbout: null, threat: null, blocked: false })).toBe('Someone who has left Circles pressed danger.');
  });
});

describe('Call 112', () => {
  it("opens the phone's dialler with 112, and never calls by itself", () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    dial(EMERGENCY_NUMBER!);
    expect(open).toHaveBeenCalledWith('tel:112');
    open.mockRestore();
  });
});
