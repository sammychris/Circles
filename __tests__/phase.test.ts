import { canTalk, clock, minPeopleFor, roomPhase, secondsLeft } from '../src/rooms/phase';

const talk = { isSupport: false, hostPresent: false };
const support = { isSupport: true, hostPresent: true };

describe('roomPhase', () => {
  it('lets one person wait, and goes live when a second arrives', () => {
    expect(roomPhase({ ...talk, count: 1, everLive: false })).toBe('waiting');
    expect(roomPhase({ ...talk, count: 2, everLive: false })).toBe('live');
  });

  it('starts a countdown when a live room drops to one, and recovers at two', () => {
    expect(roomPhase({ ...talk, count: 1, everLive: true })).toBe('countdown');
    expect(roomPhase({ ...talk, count: 0, everLive: true })).toBe('countdown');
    expect(roomPhase({ ...talk, count: 2, everLive: true })).toBe('live');
  });

  it('needs three people in a support room, so nobody is alone with one stranger', () => {
    expect(minPeopleFor(true)).toBe(3);
    expect(minPeopleFor(false)).toBe(2);
    expect(roomPhase({ ...support, count: 2, everLive: false })).toBe('waiting');
    expect(roomPhase({ ...support, count: 3, everLive: false })).toBe('live');
    // Once started, nobody is cut off because someone else went.
    expect(roomPhase({ ...support, count: 2, everLive: true })).toBe('live');
    expect(roomPhase({ ...support, count: 1, everLive: true })).toBe('countdown');
  });

  it('never starts a support room without a host, and lets people finish when the host goes', () => {
    expect(roomPhase({ count: 5, everLive: false, isSupport: true, hostPresent: false })).toBe('waiting');
    expect(roomPhase({ count: 5, everLive: true, isSupport: true, hostPresent: false })).toBe('finishing');
    expect(roomPhase({ count: 1, everLive: true, isSupport: true, hostPresent: false })).toBe('countdown');
    expect(canTalk('finishing')).toBe(true);
    expect(canTalk('countdown')).toBe(false);
    expect(roomPhase({ count: 3, everLive: false, isSupport: true, hostPresent: true })).toBe('live');
  });
});

describe('countdown', () => {
  it('counts down two minutes and stops at zero', () => {
    expect(secondsLeft(0, 0)).toBe(120);
    expect(secondsLeft(0, 18_500)).toBe(102);
    expect(secondsLeft(0, 500_000)).toBe(0);
  });

  it('shows minutes and seconds', () => {
    expect(clock(102)).toBe('1:42');
    expect(clock(9)).toBe('0:09');
  });
});

describe('one-on-one (CIRCLES_INTENT.md › Support)', () => {
  const one = { isSupport: true, hostPresent: true, oneOnOne: true };
  it('goes live with the host and one person, and pauses when one leaves', () => {
    expect(roomPhase({ ...one, count: 1, everLive: false })).toBe('waiting');
    expect(roomPhase({ ...one, count: 2, everLive: false })).toBe('live');
    expect(roomPhase({ ...one, count: 1, everLive: true })).toBe('countdown');
  });
  it('never without the host', () => {
    expect(roomPhase({ ...one, hostPresent: false, count: 2, everLive: false })).toBe('waiting');
  });
  it('leaves group support rooms at 3', () => {
    expect(minPeopleFor(true, false)).toBe(3);
    expect(minPeopleFor(true, true)).toBe(2);
  });
});
