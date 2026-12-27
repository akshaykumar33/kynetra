import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Group } from 'three';
import type { Status } from '@kynetra/shared';
import { REDUCED } from '../motion';

const STATUS_COLOR: Record<Status, string> = {
  available: '#3fb67d',
  meeting: '#e0a23a',
  focus: '#7c6bd6',
  away: '#a3a3a3',
};

/** What someone's hands are doing while they stand still. */
export type Pose = 'rest' | 'type' | 'sip' | 'wave';

interface Props {
  name: string;
  body: string;
  skin: string;
  hair: string;
  status: Status;
  remote?: boolean;
  /** 0..1 how fast the avatar is moving; drives the walk bob. */
  speedRef: { current: number };
  talking?: boolean;
  /** Saying something right now: the ring pulses. */
  speaking?: boolean;
  isMe?: boolean;
  /** Read every frame, so changing it never re-renders the figure. */
  poseRef?: { current: Pose };
}

// Stylised figure: rounded body, big head, stubby feet. Built from primitives so
// it stays light on phones and needs no model files.
export function Avatar({ name, body, skin, hair, status, remote, speedRef, talking, speaking, isMe, poseRef }: Props) {
  const rig = useRef<Group>(null);
  const footL = useRef<Group>(null);
  const footR = useRef<Group>(null);
  const ring = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const eyes = useRef<Group>(null);
  const cup = useRef<Group>(null);
  const phase = useRef(Math.random() * 10);
  const blinkAt = useRef(1 + Math.random() * 4);

  useFrame(({ clock }, dt) => {
    const s = speedRef.current;
    const now = clock.elapsedTime;
    phase.current += dt * (s > 0.05 ? 11 : 1.6);
    const t = phase.current;
    if (rig.current) {
      rig.current.position.y = s > 0.05 ? Math.abs(Math.sin(t)) * 0.09 : Math.sin(t) * 0.015;
      rig.current.rotation.z = s > 0.05 ? Math.sin(t) * 0.05 : 0;
    }
    if (footL.current && footR.current) {
      footL.current.position.z = s > 0.05 ? Math.sin(t) * 0.14 : 0;
      footR.current.position.z = s > 0.05 ? -Math.sin(t) * 0.14 : 0;
    }
    const walking = s > 0.05;
    const pose = walking ? 'rest' : (poseRef?.current ?? 'rest');
    if (armL.current && armR.current) {
      // where each arm wants to be (swing forward, lift sideways); it eases there from wherever it is
      let lx = 0;
      let rx = 0;
      let rz = 0.12;
      if (walking) {
        lx = -Math.sin(t) * 0.7;
        rx = Math.sin(t) * 0.7;
      } else if (pose === 'type') {
        const tap = REDUCED ? 0 : 0.09;
        lx = -1.15 + Math.sin(now * 13 + phase.current) * tap;
        rx = -1.15 + Math.cos(now * 11 + phase.current) * tap;
      } else if (pose === 'sip') {
        rx = REDUCED || Math.sin(now * 0.9) < 0.3 ? -1.1 : -2.05;
      } else if (pose === 'wave') {
        rz = 2.5 + (REDUCED ? 0 : Math.sin(now * 11) * 0.3);
      } else if (speaking || talking) {
        rx = REDUCED ? 0 : -0.35 + Math.sin(now * 2.6 + phase.current) * 0.3;
      }
      const k = Math.min(1, dt * 12);
      armL.current.rotation.x += (lx - armL.current.rotation.x) * k;
      armR.current.rotation.x += (rx - armR.current.rotation.x) * k;
      armR.current.rotation.z += (rz - armR.current.rotation.z) * k;
    }
    if (cup.current) cup.current.visible = pose === 'sip';
    if (eyes.current && !REDUCED) {
      if (now > blinkAt.current + 0.13) blinkAt.current = now + 2 + Math.random() * 4;
      eyes.current.scale.y = now > blinkAt.current ? 0.12 : 1;
    }
    if (ring.current) {
      const k = speaking ? 1.12 + Math.sin(t * 9) * 0.1 : talking ? 1 + Math.sin(t * 3) * 0.04 : 1;
      ring.current.scale.setScalar(k);
    }
  });

  return (
    <group>
      <group ref={ring} position={[0, 0.02, 0]}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.42, 0.5, 40]} />
          <meshBasicMaterial
            color={talking ? '#3fb67d' : isMe ? '#2f6f8f' : '#000000'}
            transparent
            opacity={talking || isMe ? 0.75 : 0.08}
          />
        </mesh>
      </group>
      <group ref={rig}>
        {/* body */}
        <mesh position={[0, 0.55, 0]} castShadow>
          <capsuleGeometry args={[0.27, 0.36, 6, 16]} />
          <meshStandardMaterial color={body} roughness={0.7} />
        </mesh>
        {/* head */}
        <mesh position={[0, 1.18, 0]} castShadow>
          <sphereGeometry args={[0.3, 24, 18]} />
          <meshStandardMaterial color={skin} roughness={0.8} />
        </mesh>
        {/* hair cap */}
        <mesh position={[0, 1.25, -0.03]} scale={[1.04, 0.82, 1.04]}>
          <sphereGeometry args={[0.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color={hair} roughness={0.9} />
        </mesh>
        {/* eyes face +z */}
        <group ref={eyes} position={[0, 1.2, 0.27]}>
          {[-0.1, 0.1].map(x => (
            <mesh key={x} position={[x, 0, 0]}>
              <sphereGeometry args={[0.035, 10, 8]} />
              <meshBasicMaterial color="#1d1d1d" />
            </mesh>
          ))}
        </group>
        {/* arms hang from the shoulders, so turning the group swings the whole arm */}
        {([armL, armR] as const).map((arm, i) => (
          <group key={i} ref={arm} position={[i ? 0.29 : -0.29, 0.76, 0]} rotation-z={i ? 0.12 : -0.12}>
            <mesh position={[0, -0.16, 0]}>
              <capsuleGeometry args={[0.065, 0.22, 4, 10]} />
              <meshStandardMaterial color={body} roughness={0.7} />
            </mesh>
            <mesh position={[0, -0.33, 0]}>
              <sphereGeometry args={[0.07, 10, 8]} />
              <meshStandardMaterial color={skin} roughness={0.8} />
            </mesh>
            {i === 1 && (
              <group ref={cup} position={[-0.06, -0.38, 0.03]} visible={false}>
                <mesh>
                  <cylinderGeometry args={[0.06, 0.05, 0.12, 12]} />
                  <meshStandardMaterial color="#f7f7f7" />
                </mesh>
              </group>
            )}
          </group>
        ))}
      </group>
      {[footL, footR].map((r, i) => (
        <group key={i} ref={r}>
          <mesh position={[i ? 0.12 : -0.12, 0.07, 0.04]}>
            <sphereGeometry args={[0.1, 12, 8]} />
            <meshStandardMaterial color="#3b3b3b" />
          </mesh>
        </group>
      ))}
      {status === 'focus' && <FocusBubble />}
      <Html position={[0, 1.75, 0]} center distanceFactor={18} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className={`nametag${isMe ? ' me' : ''}`}>
          <i style={{ background: STATUS_COLOR[status] }} />
          {name}
          {remote && <span className="where">home</span>}
        </div>
      </Html>
    </group>
  );
}

/** A quiet dome around someone who is focusing: sound stops at its edge. It grows in from their feet. */
function FocusBubble() {
  const dome = useRef<Group>(null);
  useFrame((_, dt) => {
    if (!dome.current) return;
    const s = dome.current.scale.x;
    dome.current.scale.setScalar(REDUCED ? 1 : s + (1 - s) * Math.min(1, dt * 7));
  });
  return (
    <group ref={dome} scale={0.01}>
      <mesh>
        <sphereGeometry args={[1.05, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshBasicMaterial color="#7c6bd6" transparent opacity={0.13} depthWrite={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]}>
        <ringGeometry args={[1.0, 1.05, 48]} />
        <meshBasicMaterial color="#7c6bd6" transparent opacity={0.55} />
      </mesh>
    </group>
  );
}

export { STATUS_COLOR };
