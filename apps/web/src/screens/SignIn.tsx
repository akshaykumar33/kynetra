import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import cityArt from '../assets/city.jpg';
import focusArt from '../assets/focus.jpg';
import kitchenArt from '../assets/kitchen.jpg';
import knockArt from '../assets/knock.jpg';
import officeArt from '../assets/office.jpg';
import talkArt from '../assets/talk.jpg';

const PROVIDER_LABEL: Record<string, string> = { google: 'Google Workspace', microsoft: 'Microsoft' };

const MOMENTS = [
  {
    title: 'Walk up and talk',
    body: 'Voice opens when you step close and fades as you walk away. No links, no calendar slot.',
    art: talkArt,
    alt: 'Two teammates standing together, one saying hello, with a green circle showing how far voices carry',
  },
  {
    title: 'Knock before you enter',
    body: 'A closed door means a private conversation. Knock, and the people inside decide.',
    art: knockArt,
    alt: 'A glass meeting room with two people inside and someone waiting at the door',
  },
  {
    title: 'Run into people',
    body: 'The kitchen belongs to every team. Get a coffee and see who else is there.',
    art: kitchenArt,
    alt: 'The office kitchen, with steam over the coffee machine and a sofa beside it',
  },
  {
    title: 'Protect your focus',
    body: "Switch to focus and sound stops at your bubble. Colleagues can see you're busy.",
    art: focusArt,
    alt: 'Someone inside a quiet purple bubble while the office carries on around them',
  },
];

/** The picture stays put while you read; the moment you are reading decides which picture shows. */
function Moments() {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const items = [...(list.current?.children ?? [])];
    // the reader's line is a thin band across the middle of the window
    const watch = new IntersectionObserver(
      seen => seen.forEach(e => e.isIntersecting && setActive(items.indexOf(e.target))),
      { rootMargin: '-45% 0px -45% 0px' },
    );
    items.forEach(i => watch.observe(i));
    return () => watch.disconnect();
  }, []);
  return (
    <section className="moments" aria-labelledby="moments-title">
      <h2 id="moments-title">Works like the office you remember</h2>
      <div className="moments-body">
        <ol ref={list}>
          {MOMENTS.map((m, i) => (
            <li key={m.title} data-active={i === active}>
              <h3>{m.title}</h3>
              <p>{m.body}</p>
              <img src={m.art} alt={m.alt} width={1280} height={900} loading="lazy" />
            </li>
          ))}
        </ol>
        {/* the same pictures as in the list, so assistive tech hears them once */}
        <div className="moments-stage" aria-hidden="true">
          {MOMENTS.map((m, i) => (
            <img key={m.title} src={m.art} alt="" data-active={i === active} width={1280} height={900} loading="lazy" />
          ))}
        </div>
      </div>
    </section>
  );
}

export function SignIn() {
  const qc = useQueryClient();
  const providers = useQuery({ queryKey: ['providers'], queryFn: api.providers });
  const [email, setEmail] = useState('');
  const devLogin = useMutation({
    mutationFn: (e: string) => api.devLogin(e),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });

  const guestLogin = useMutation({
    mutationFn: (_simulated: boolean) => api.guestLogin(),
    // ?demo is read once at load, so the simulated floor needs a fresh page
    onSuccess: (_ok, simulated) =>
      simulated ? location.assign('/?demo=1') : qc.invalidateQueries({ queryKey: ['me'] }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    devLogin.mutate(email);
  };

  return (
    <main className="landing">
      <section className="landing-hero">
        <div className="landing-intro">
          <p className="eyebrow">Kynetra Office</p>
          <h1>Come on in</h1>
          <p className="lede">
            {providers.data?.guest
              ? 'An office floor for remote teams. Walk up to someone to talk, and walk away when you are done.'
              : "Sign in with your work account to join your team's floor."}
          </p>

          <div className="stack">
            {providers.data?.providers.map(p => (
              // a full-page navigation, not fetch: the provider takes over the window
              <a key={p} className="btn wide" href={`/auth/${p}/start`}>
                Continue with {PROVIDER_LABEL[p] ?? p}
              </a>
            ))}
            {providers.data &&
              providers.data.providers.length === 0 &&
              !providers.data.devLogin &&
              !providers.data.guest && <p className="hint">Sign-in isn't set up on this server yet. Ask your admin.</p>}
          </div>

          {providers.data?.guest && (
            <div className="stack">
              <button className="btn wide" disabled={guestLogin.isPending} onClick={() => guestLogin.mutate(true)}>
                {guestLogin.isPending ? 'Opening the door…' : 'Explore with simulated colleagues'}
              </button>
              <button
                className="btn ghost wide"
                disabled={guestLogin.isPending}
                onClick={() => guestLogin.mutate(false)}
              >
                Join the live floor
              </button>
              {guestLogin.isError && (
                <p className="error" role="alert">
                  {guestLogin.error.message}
                </p>
              )}
              <p className="hint">
                No account needed. The live floor shows only people who are here right now. Your guest pass and anything
                you make are deleted after 24 hours.
              </p>
            </div>
          )}

          {providers.data?.devLogin && (
            <form className="dev" onSubmit={submit}>
              <p className="eyebrow">Development sign-in</p>
              <label htmlFor="dev-email">Work email</label>
              <div className="row">
                <input
                  id="dev-email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@northgate.test"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
                <button className="btn" type="submit" disabled={devLogin.isPending}>
                  {devLogin.isPending ? 'Signing in…' : 'Sign in'}
                </button>
              </div>
              {devLogin.isError && (
                <p className="error" role="alert">
                  {devLogin.error.message}
                </p>
              )}
              <p className="hint">Only on development servers. Try you@northgate.test or lena@northgate.test.</p>
            </form>
          )}
        </div>
        <img
          className="landing-art"
          src={officeArt}
          width={1280}
          height={900}
          alt="Teammates at their desks on a shared office floor, two of them chatting"
        />
      </section>
      <Moments />
      <section className="landing-city">
        <img
          src={cityArt}
          width={1280}
          height={900}
          loading="lazy"
          alt="A small city at dusk with office towers, a town hall and a street of houses"
        />
        <div>
          <h2>Your floor is part of a city</h2>
          <p>
            Each company rents a floor in a tower. Everyone gets a home on the street outside, open to visitors or
            private.
          </p>
          {providers.data?.guest && (
            <button className="btn" disabled={guestLogin.isPending} onClick={() => guestLogin.mutate(true)}>
              Explore with simulated colleagues
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

interface NoticeProps {
  title: string;
  body?: string;
  retry?: () => void;
  signOut?: boolean;
}

/** A full-screen message for loading, empty and error states. */
export function Notice({ title, body, retry, signOut }: NoticeProps) {
  const qc = useQueryClient();
  const logout = useMutation({ mutationFn: api.logout, onSuccess: () => qc.resetQueries() });
  return (
    <main className="screen" aria-busy={!body && !retry}>
      <div className="card">
        <h1>{title}</h1>
        {body && <p className="lede">{body}</p>}
        {(retry || signOut) && (
          <div className="row">
            {retry && (
              <button className="btn" onClick={retry}>
                Try again
              </button>
            )}
            {signOut && (
              <button className="btn ghost" onClick={() => logout.mutate()}>
                Sign out
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
