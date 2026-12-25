// What the Circles team did, as the person sees it: a warning, and a paused account.
// @ts-expect-error comes with jest-expo, without types
import { act, create } from 'react-test-renderer';
import { PausedScreen } from '../src/screens/PausedScreen';
import { TeamNoteScreen } from '../src/screens/TeamNoteScreen';
import { myAppeal, seeTeamNote } from '../src/lib/safety';

jest.mock('lucide-react-native', () => new Proxy({ __esModule: true }, { get: (t, k) => (k in t ? (t as any)[k] : () => null) }));
jest.mock('../src/components/LegalModal', () => ({ LegalModal: () => null }));
jest.mock('../src/components/host/HostSheets', () => ({ AppealSheet: () => null }));
jest.mock('../src/lib/safety', () => ({ seeTeamNote: jest.fn(), sendAppeal: jest.fn(), myAppeal: jest.fn() }));
const note = { id: 7, kind: 'warning' as const, rule: 'Being unkind', body: 'Please be kinder.', created_at: '2026-12-25T10:00:00Z' };

async function show(what: React.ReactElement) {
  let view: any;
  await act(async () => { view = create(what); });
  return { text: () => JSON.stringify(view.toJSON()), press: async (label: string) => {
    const b = view.root.findAll((n: any) => n.props.label === label)[0];
    await act(async () => { b.props.onPress(); });
  } };
}

it('a warning shows its rule, and only goes away once it is saved as read', async () => {
  const seen = jest.fn();
  const v = await show(<TeamNoteScreen note={note} onSeen={seen} />);
  expect(v.text()).toContain('Being unkind');
  expect(v.text()).toContain('Please be kinder.');
  (seeTeamNote as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await v.press('I understand');
  expect(seen).not.toHaveBeenCalled();
  expect(v.text()).toContain("didn't save");
  (seeTeamNote as jest.Mock).mockResolvedValueOnce(undefined);
  await v.press('I understand');
  expect(seen).toHaveBeenCalled();
});

it('a paused person can appeal once, and reads the answer there', async () => {
  const paused = <PausedScreen ban={{ reason: 'Hate or harassment', until: '2027-01-01T10:00:00Z' }} onLogOut={() => {}} onDelete={() => {}} />;
  (myAppeal as jest.Mock).mockResolvedValueOnce(null);
  expect((await show(paused)).text()).toContain('"Appeal"');
  (myAppeal as jest.Mock).mockResolvedValueOnce({ sent_at: '2026-12-25T10:00:00Z', answered_at: null, reply: null });
  const sent = (await show(paused)).text();
  expect(sent).toContain('Appeal sent on');
  expect(sent).not.toContain('"Appeal"');
  (myAppeal as jest.Mock).mockResolvedValueOnce({ sent_at: '2026-12-25T10:00:00Z', answered_at: '2026-12-26T10:00:00Z', reply: 'It stays.' });
  expect((await show(paused)).text()).toContain('It stays.');
});
