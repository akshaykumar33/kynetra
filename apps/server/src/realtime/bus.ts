import { randomUUID } from 'node:crypto';
import type { MemberState, ServerMessage } from '@kynetra/shared';
import postgres from 'postgres';

/** What one server instance tells the others about the people connected to it. */
export type PeerMessage =
  | Extract<ServerMessage, { t: 'join' | 'leave' | 'snapshot' | 'status' }>
  | { t: 'hello' } // "I just opened this floor: who is on yours?"
  | { t: 'here'; members: MemberState[] }; // answer to hello, and a regular sign of life

export type PeerHandler = (orgId: string, from: string, msg: PeerMessage) => void;

/** Links the instances of a scaled-out server, so people on the same floor meet whichever one they reached. */
export interface PeerBus {
  publish: (orgId: string, msg: PeerMessage) => void;
  onMessage: (handler: PeerHandler) => void;
  close: () => Promise<void>;
}

const CHANNEL = 'kynetra_floor';
const MAX_ITEMS = 40; // Postgres refuses notifications of 8000 bytes or more

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += MAX_ITEMS) out.push(items.slice(i, i + MAX_ITEMS));
  return out;
}

/** Splits long lists so that each notification stays under Postgres' limit. */
export function split(msg: PeerMessage): PeerMessage[] {
  if (msg.t === 'here') return chunks(msg.members).map(members => ({ ...msg, members }));
  if (msg.t === 'snapshot') return chunks(msg.moves).map(moves => ({ ...msg, moves }));
  return [msg];
}

/**
 * Relays through Postgres LISTEN/NOTIFY. Notifications pass through memory only: nothing is stored.
 * `url` must be a direct connection; LISTEN does not work through a transaction pooler.
 */
export function openPostgresBus(url: string, onError: (err: unknown) => void): PeerBus {
  const id = randomUUID();
  const sql = postgres(url, { max: 1 });
  const handlers: PeerHandler[] = [];
  // the driver listens on its own connection and subscribes again after a dropped one
  sql
    .listen(CHANNEL, payload => {
      const { from, org, msg } = JSON.parse(payload) as { from: string; org: string; msg: PeerMessage };
      if (from !== id) for (const h of handlers) h(org, from, msg);
    })
    .catch(onError);
  return {
    publish: (org, msg) => {
      for (const part of split(msg)) sql.notify(CHANNEL, JSON.stringify({ from: id, org, msg: part })).catch(onError);
    },
    onMessage: handler => void handlers.push(handler),
    close: () => sql.end({ timeout: 2 }),
  };
}
