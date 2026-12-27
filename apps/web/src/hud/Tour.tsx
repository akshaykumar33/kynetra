import { ROOM_DOOR } from '@kynetra/shared';
import { useEffect, useState } from 'react';
import { player, positions, useOffice, walkTo, walkToPerson } from '../state';

interface Stop {
  title: string;
  body: string;
  action: string;
  go: () => void;
}

const STOPS: Stop[] = [
  {
    title: 'Walk up and talk',
    body: 'Step into the green circle and your voice opens.',
    action: 'Walk to a teammate',
    go: () => {
      const { people, statuses } = useOffice.getState();
      const far = (id: string) => {
        const at = positions.get(id);
        return at ? Math.hypot(at.x - player.pos.x, at.z - player.pos.z) : Infinity;
      };
      const [nearest] = people
        .filter(p => statuses[p.id] === 'available' && positions.has(p.id))
        .sort((a, b) => far(a.id) - far(b.id));
      if (nearest) walkToPerson(nearest.id);
    },
  },
  {
    title: 'Knock before you enter',
    body: 'A closed door means a private room. Knock and they let you in.',
    action: 'Go to the Harbour room',
    go: () => void walkTo(ROOM_DOOR.x, ROOM_DOOR.z + 1.2),
  },
  {
    title: 'Bump into people',
    body: 'The kitchen is open to every team. Drop by for a coffee.',
    action: 'Go to the kitchen',
    go: () => void walkTo(-11.4, -7),
  },
  {
    title: 'Protect your focus',
    body: 'Switch on focus and the sound stops at your bubble.',
    action: 'Start focusing',
    go: () => void useOffice.getState().setMyStatus('focus'),
  },
];

/** Which stop the visitor is on is worked out from what they really did, not from pressing "next". */
function useStop() {
  const [stop, setStop] = useState(0);
  const reached = useOffice(s => {
    if (stop === 0) return s.nearby.some(id => s.statuses[id] === 'available');
    if (stop === 1) return s.knock === 'admitted';
    if (stop === 2) return s.zoneId === 'lounge';
    if (stop === 3) return s.myStatus === 'focus';
    return false;
  });
  useEffect(() => {
    if (!reached) return;
    // a moment to see what happened before the next idea arrives
    const t = setTimeout(() => setStop(n => n + 1), 2200);
    return () => clearTimeout(t);
  }, [reached, stop]);
  return { stop, reached };
}

/** Four things to try, one at a time. Only on the simulated floor. */
export function Tour({ onClose, onLeave }: { onClose: () => void; onLeave?: () => void }) {
  const { stop, reached } = useStop();
  const setMyStatus = useOffice(s => s.setMyStatus);
  const current = STOPS[stop];
  return (
    <section className="panel tour" aria-label="Office tour">
      <div className="tour-top">
        <ol className="tour-dots" aria-label={`${Math.min(stop, STOPS.length)} of ${STOPS.length} done`}>
          {STOPS.map((s, i) => (
            <li
              key={s.title}
              className={i < stop || (i === stop && reached) ? 'done' : i === stop ? 'now' : undefined}
            />
          ))}
        </ol>
        <button className="link" onClick={onClose}>
          {current ? 'Skip tour' : 'Close'}
        </button>
      </div>
      <div key={stop} className="tour-step" role="status">
        {current ? (
          <>
            <b>{current.title}</b>
            <p>{current.body}</p>
            <button className="btn" disabled={reached} onClick={current.go}>
              {reached ? 'Done' : current.action}
            </button>
          </>
        ) : (
          <>
            <b>That's a day at the office</b>
            <p>Keep exploring, or take the lift down to see the city around it.</p>
            <button
              className="btn"
              onClick={() => {
                void setMyStatus('available');
                onClose();
                onLeave?.();
              }}
            >
              {onLeave ? 'Take the lift down' : 'Keep exploring'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
