import { SPAWN, type ServerMessage } from '@kynetra/shared';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { split, type PeerMessage } from './bus';
import { FloorRoom } from './room';

class FakeSocket extends EventEmitter {
  OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  got: ServerMessage[] = [];
  send(data: string) {
    this.got.push(JSON.parse(data));
  }
  close() {}
  of(t: ServerMessage['t']) {
    return this.got.filter(m => m.t === t);
  }
}

/** Two server instances holding the same floor, linked the way the Postgres relay links them. */
function twoInstances() {
  const rooms: Record<string, FloorRoom> = {};
  let linked = true;
  const make = (name: string, other: string) =>
    new FloorRoom({
      graceMs: 50,
      saveStatus: async () => {},
      onEmpty: () => {},
      publish: msg => linked && rooms[other].receive(name, structuredClone(msg)),
    });
  rooms.a = make('a', 'b');
  rooms.b = make('b', 'a');
  return {
    join: (room: 'a' | 'b', id: string) => {
      const socket = new FakeSocket();
      rooms[room].join(id, 'available', socket as unknown as WebSocket);
      return socket;
    },
    cut: () => (linked = false),
    close: () => Object.values(rooms).forEach(r => r.close()),
  };
}

describe('people connected to different server instances', () => {
  let net: ReturnType<typeof twoInstances>;
  beforeEach(() => {
    vi.useFakeTimers();
    net = twoInstances();
  });
  afterEach(() => {
    net.close();
    vi.useRealTimers();
  });

  it('see each other arrive, move, change status and leave', () => {
    const ana = net.join('a', 'ana');
    const ben = net.join('b', 'ben');
    expect(ana.of('join')).toMatchObject([{ member: { id: 'ben' } }]);
    expect(ben.of('join')).toMatchObject([{ member: { id: 'ana' } }]);

    ben.emit('message', JSON.stringify({ t: 'move', seq: 1, x: SPAWN.x + 0.3, z: SPAWN.z, ry: 0 }));
    ben.emit('message', JSON.stringify({ t: 'status', status: 'focus' }));
    vi.advanceTimersByTime(150);
    expect(ana.of('snapshot')).toMatchObject([{ moves: [{ id: 'ben', x: SPAWN.x + 0.3 }] }]);
    expect(ana.of('status')).toMatchObject([{ id: 'ben', status: 'focus' }]);

    ben.emit('close');
    vi.advanceTimersByTime(60);
    expect(ana.of('leave')).toMatchObject([{ id: 'ben' }]);
  });

  it('are all in the welcome of whoever arrives next', () => {
    net.join('a', 'ana');
    net.join('b', 'ben');
    const welcome = net.join('b', 'cat').got[0] as Extract<ServerMessage, { t: 'welcome' }>;
    expect(welcome.members.map(m => m.id).sort()).toEqual(['ana', 'ben', 'cat']);
  });

  it('do not vanish when they reconnect through another instance', () => {
    const ana = net.join('a', 'ana');
    const ben = net.join('a', 'ben');
    ben.emit('close');
    net.join('b', 'ben');
    vi.advanceTimersByTime(60_000);
    expect(ana.of('join')).toHaveLength(1);
    expect(ana.of('leave')).toEqual([]);
  });

  it('are forgotten once their instance has gone silent', () => {
    const ana = net.join('a', 'ana');
    net.join('b', 'ben');
    net.cut();
    vi.advanceTimersByTime(30_000);
    expect(ana.of('leave')).toEqual([]);
    vi.advanceTimersByTime(20_000);
    expect(ana.of('leave')).toMatchObject([{ id: 'ben' }]);
  });
});

it('keeps every notification under the Postgres limit', () => {
  const members = Array.from({ length: 95 }, () => ({
    id: '14dcc9fd-52d1-4000-8000-000000000000',
    x: -12.12345678901234,
    z: -12.12345678901234,
    ry: 3.141592653589793,
    status: 'available' as const,
  }));
  const parts = split({ t: 'here', members }) as Extract<PeerMessage, { t: 'here' }>[];
  expect(parts.flatMap(p => p.members)).toHaveLength(95);
  for (const p of parts) expect(JSON.stringify(p).length).toBeLessThan(7500);
});
