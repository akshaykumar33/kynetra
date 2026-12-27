import {
  acceptMove,
  ClientMessage,
  SPAWN,
  TICK_MS,
  type MemberState,
  type ServerMessage,
  type Status,
} from '@kynetra/shared';
import type { WebSocket } from 'ws';
import type { PeerMessage } from './bus';

const MAX_BUFFERED_BYTES = 1_000_000; // a client this far behind skips snapshots instead of growing memory
const MAX_MESSAGES_PER_SECOND = 40;
const PEER_BEAT_MS = 10_000; // how often instances repeat who they hold
const PEER_LOST_MS = 35_000; // an instance silent for this long is gone, and its people with it

interface Member {
  state: MemberState;
  sockets: Set<WebSocket>;
  lastMoveAt: number;
  moved: boolean;
  leaveTimer: NodeJS.Timeout | null;
}

/** Someone on this floor whose connection is held by another server instance. */
interface RemoteMember {
  state: MemberState;
  from: string;
  seenAt: number;
}

export interface RoomOptions {
  graceMs: number;
  /** Persists a status change the member made over the socket. */
  saveStatus: (userId: string, status: Exclude<Status, 'meeting'>) => Promise<void>;
  onEmpty: () => void;
  /** Tells other server instances what happened here. Left out when there is only one. */
  publish?: (msg: PeerMessage) => void;
}

/** One live floor. Holds who is here, where they stand and their status; positions are never persisted. */
export class FloorRoom {
  private members = new Map<string, Member>();
  private remotes = new Map<string, RemoteMember>();
  private timer: NodeJS.Timeout | null = null;
  private lastBeat = 0;
  /** Recent tick durations in ms, for the load test. */
  readonly tickDurations: number[] = [];

  constructor(private readonly opts: RoomOptions) {}

  get size() {
    return this.members.size;
  }

  join(userId: string, status: Status, socket: WebSocket) {
    let member = this.members.get(userId);
    if (member) {
      // reconnect, or a second tab: keep their place on the floor
      if (member.leaveTimer) clearTimeout(member.leaveTimer);
      member.leaveTimer = null;
    } else {
      // they may already be here through another instance, for example after a reconnect
      const remote = this.remotes.get(userId);
      this.remotes.delete(userId);
      member = {
        state: { id: userId, x: SPAWN.x, z: SPAWN.z, ry: Math.PI, ...remote?.state, status },
        sockets: new Set(),
        lastMoveAt: Date.now(),
        moved: false,
        leaveTimer: null,
      };
      this.members.set(userId, member);
      if (!remote) this.broadcast({ t: 'join', member: member.state }, userId);
      this.opts.publish?.({ t: 'join', member: member.state });
    }
    member.sockets.add(socket);
    this.send(socket, { t: 'welcome', you: userId, members: this.everyone() });

    let windowStart = Date.now();
    let count = 0;
    socket.on('message', raw => {
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > MAX_MESSAGES_PER_SECOND) return socket.close(1008, 'Too many messages');
      let parsed;
      try {
        parsed = ClientMessage.safeParse(JSON.parse(raw.toString()));
      } catch {
        return;
      }
      if (parsed.success) this.handle(userId, socket, parsed.data);
    });
    socket.on('close', () => this.disconnect(userId, socket));
    this.start();
  }

  private everyone(): MemberState[] {
    return [...this.members.values(), ...this.remotes.values()].map(m => m.state);
  }

  /** Applies what another instance reports about the people connected to it. */
  receive(from: string, msg: PeerMessage) {
    const now = Date.now();
    switch (msg.t) {
      case 'hello':
        this.beat(now);
        return;
      case 'here':
        for (const state of msg.members) this.addRemote(from, state, now);
        return;
      case 'join':
        this.addRemote(from, msg.member, now);
        return;
      case 'leave':
        if (this.remotes.get(msg.id)?.from !== from) return;
        this.remotes.delete(msg.id);
        this.broadcast(msg);
        return;
      case 'status': {
        const remote = this.remotes.get(msg.id);
        if (!remote) return;
        remote.state.status = msg.status;
        this.broadcast(msg);
        return;
      }
      case 'snapshot': {
        const moves = msg.moves.filter(m => this.remotes.has(m.id));
        for (const m of moves) Object.assign(this.remotes.get(m.id)!.state, { x: m.x, z: m.z, ry: m.ry });
        // re-stamped, because clients blend movement on one server clock
        if (moves.length) this.broadcast({ t: 'snapshot', at: now, moves });
      }
    }
  }

  private addRemote(from: string, state: MemberState, now: number) {
    const local = this.members.get(state.id);
    if (local?.sockets.size) return; // connected here as well: this copy is the one people see
    if (local) {
      // they dropped from this instance and came back through another one
      if (local.leaveTimer) clearTimeout(local.leaveTimer);
      this.members.delete(state.id);
    }
    const known = local || this.remotes.has(state.id);
    this.remotes.set(state.id, { state, from, seenAt: now });
    if (!known) this.broadcast({ t: 'join', member: state });
    if (this.members.size === 0) this.stop();
  }

  private beat(now: number) {
    this.lastBeat = now;
    const members = [...this.members.values()].filter(m => m.sockets.size).map(m => m.state);
    if (members.length) this.opts.publish?.({ t: 'here', members });
  }

  private dropSilentPeers(now: number) {
    for (const [id, remote] of this.remotes) {
      if (now - remote.seenAt <= PEER_LOST_MS) continue;
      this.remotes.delete(id);
      this.broadcast({ t: 'leave', id });
    }
  }

  private handle(userId: string, socket: WebSocket, msg: ClientMessage) {
    const member = this.members.get(userId);
    if (!member) return;
    switch (msg.t) {
      case 'move': {
        const now = Date.now();
        if (!acceptMove(member.state, msg, now - member.lastMoveAt)) {
          this.send(socket, { t: 'correct', seq: msg.seq, x: member.state.x, z: member.state.z });
          return;
        }
        member.state.x = msg.x;
        member.state.z = msg.z;
        member.state.ry = msg.ry;
        member.lastMoveAt = now;
        member.moved = true;
        return;
      }
      case 'status': {
        member.state.status = msg.status;
        this.broadcast({ t: 'status', id: userId, status: msg.status });
        this.opts.publish?.({ t: 'status', id: userId, status: msg.status });
        this.opts.saveStatus(userId, msg.status).catch(() => {});
        return;
      }
      case 'ping':
        this.send(socket, { t: 'pong', at: msg.at });
    }
  }

  private disconnect(userId: string, socket: WebSocket) {
    const member = this.members.get(userId);
    if (!member) return;
    member.sockets.delete(socket);
    if (member.sockets.size > 0 || member.leaveTimer) return;
    // brief network drops shouldn't make people vanish and reappear
    member.leaveTimer = setTimeout(() => {
      this.members.delete(userId);
      this.broadcast({ t: 'leave', id: userId });
      this.opts.publish?.({ t: 'leave', id: userId });
      if (this.members.size === 0) this.stop();
    }, this.opts.graceMs);
  }

  private start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.lastBeat = Date.now();
    this.opts.publish?.({ t: 'hello' });
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.remotes.clear();
    this.opts.onEmpty();
  }

  private tick() {
    const started = performance.now();
    const moves = [];
    for (const m of this.members.values()) {
      if (!m.moved) continue;
      m.moved = false;
      moves.push({ id: m.state.id, x: m.state.x, z: m.state.z, ry: m.state.ry });
    }
    if (moves.length) {
      const snapshot = { t: 'snapshot' as const, at: Date.now(), moves };
      this.broadcast(snapshot);
      this.opts.publish?.(snapshot);
    }
    const now = Date.now();
    if (now - this.lastBeat >= PEER_BEAT_MS) {
      this.beat(now);
      this.dropSilentPeers(now);
    }
    this.tickDurations.push(performance.now() - started);
    if (this.tickDurations.length > 600) this.tickDurations.shift();
  }

  private broadcast(msg: ServerMessage, exceptUserId?: string) {
    const data = JSON.stringify(msg); // serialise once for everyone
    for (const m of this.members.values()) {
      if (m.state.id === exceptUserId) continue;
      for (const s of m.sockets) if (s.readyState === s.OPEN && s.bufferedAmount < MAX_BUFFERED_BYTES) s.send(data);
    }
  }

  private send(socket: WebSocket, msg: ServerMessage) {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
  }

  close() {
    for (const m of this.members.values()) {
      if (m.leaveTimer) clearTimeout(m.leaveTimer);
      for (const s of m.sockets) s.close(1001, 'Server shutting down');
    }
    if (this.timer) clearInterval(this.timer);
  }
}
