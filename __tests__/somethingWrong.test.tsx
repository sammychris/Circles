// If a page breaks, people see words and a way on, never a blank screen.
// @ts-expect-error comes with jest-expo, without types
import { act, create } from 'react-test-renderer';
import { SomethingWrong } from '../src/components/SomethingWrong';

function Breaks(): never {
  throw new Error('test');
}

it('shows a message and a button when a page breaks', async () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  let view: { toJSON(): unknown } | undefined;
  await act(async () => {
    view = create(
      <SomethingWrong>
        <Breaks />
      </SomethingWrong>,
    );
  });
  const text = JSON.stringify(view!.toJSON());
  expect(text).toContain('Something went wrong');
  expect(text).toMatch(/button/);
  quiet.mockRestore();
});
