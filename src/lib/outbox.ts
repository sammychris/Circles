import { sendPrivate, type PrivateMessage, type SendProblem } from './privateChat';

// What you've written and hasn't gone yet, to one person. It lives outside the page, so closing the chat
// neither stops a message on its way nor hides one that didn't go. Gone with the app, like a draft.
export type Pending = { key: string; text: string; at: Date; problem: SendProblem | null };

export type Outbox = {
  list: Pending[];
  // Told when the list changes, and when a message has gone.
  listeners: Set<(gone: PrivateMessage | null) => void>;
  queue: Promise<unknown>;
};
const boxes = new Map<string, Outbox>();

export function outboxFor(me: string, person: string): Outbox {
  const id = `${me}:${person}`;
  let box = boxes.get(id);
  if (!box) boxes.set(id, (box = { list: [], listeners: new Set(), queue: Promise.resolve() }));
  return box;
}

export function setList(box: Outbox, list: Pending[], gone: PrivateMessage | null = null) {
  box.list = list;
  box.listeners.forEach((f) => f(gone));
}

// One after another, so they arrive in the order they were written. roomId: how to reach someone who isn't a
// friend, asked for at the moment it's sent.
export function post(box: Outbox, person: string, item: Pending, roomId: () => { friend: boolean | null; room: string | null }) {
  setList(box, [...box.list.filter((p) => p.key !== item.key), { ...item, problem: null }]);
  box.queue = box.queue.then(async () => {
    const { friend, room } = roomId();
    const go = (via: string | null) => sendPrivate(person, item.text, item.key, via).catch((): SendProblem => 'offline');
    let result = await go(friend === false || friend === null ? room : null);
    // Un-saved a moment ago, but still in the same room: that way is open.
    if (result === 'closed' && friend && room) result = await go(room);
    if (typeof result === 'string') {
      const problem = result;
      setList(box, box.list.map((p) => (p.key === item.key ? { ...p, problem } : p)));
    } else setList(box, box.list.filter((p) => p.key !== item.key), result);
  });
}
