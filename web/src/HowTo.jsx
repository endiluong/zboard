// The windows with the short films of howto.js: one at a time the first time a screen is opened, and all of them in Help.
import { useEffect, useRef, useState } from 'react';
import { closed, HELP, screenTopics, topics, useWaiting } from './howto.js';
import { Icon } from './icons.jsx';

function Window({ title, className = '', onClose, children }) {
  const ref = useRef(null);
  const outside = useRef(false); // where the press began
  useEffect(() => {
    const before = document.activeElement;
    ref.current.showModal();
    ref.current.querySelector('.main, .howto-tiles button').focus({ preventScroll: true });
    return () => before?.isConnected && before.focus?.({ preventScroll: true });
  }, []);
  return (
    <dialog
      ref={ref}
      className={`howto ${className}`}
      aria-label={title}
      onClose={onClose}
      onPointerDown={(e) => (outside.current = e.target === ref.current)}
      onClick={(e) => outside.current && e.target === ref.current && ref.current.close()}
    >
      <div className="howto-box">{children(() => ref.current.close())}</div>
    </dialog>
  );
}

// A press stops it and starts it again. It waits for that press where people asked their device for less movement.
function Film({ topic }) {
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  return (
    <button className="howto-film" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Stop the film' : 'Play the film'} style={{ backgroundImage: `url("${topic.still}")` }}>
      <img src={playing ? topic.moving : topic.still} alt="" draggable={false} />
      {!playing && (
        <span className="howto-play">
          <Icon name="play" size={30} />
        </span>
      )}
    </button>
  );
}

// One film with its words. The next one is fetched ahead.
function Steps({ list, at, onStep, first, last }) {
  const topic = list[at];
  const next = list[at + 1];
  return (
    <>
      <Film key={topic.id} topic={topic} />
      {next && <link rel="prefetch" as="image" href={next.moving} />}
      <div className="howto-words" aria-live="polite">
        <h2>{topic.title}</h2>
        <p>{topic.text}</p>
      </div>
      <footer>
        {first}
        <span className="howto-gap" />
        {at > 0 && <button onClick={() => onStep(at - 1)}>Back</button>}
        {next ? (
          <button className="main" autoFocus onClick={() => onStep(at + 1)}>
            Next
          </button>
        ) : (
          last
        )}
      </footer>
    </>
  );
}

const Head = ({ children, close }) => (
  <header>
    {children}
    <span className="howto-gap" />
    <button className="icon-btn" onClick={close} aria-label="Close">
      <Icon name="x" size={18} />
    </button>
  </header>
);

function FirstTime({ screen }) {
  const [list] = useState(() => screenTopics(screen));
  const [at, setAt] = useState(0);
  const many = list.length > 1;
  return (
    <Window title="How it works" onClose={() => closed(screen)}>
      {(close) => (
        <>
          <Head close={close}>
            <strong>How it works</strong>
            {many && (
              <span className="muted">
                {at + 1} of {list.length}
              </span>
            )}
          </Head>
          <Steps
            list={list}
            at={at}
            onStep={setAt}
            first={at < list.length - 1 ? <button className="howto-skip" onClick={close}>Skip</button> : <span className="muted">See it again: Menu, Help</span>}
            last={
              <button className="main" autoFocus onClick={close}>
                Got it
              </button>
            }
          />
        </>
      )}
    </Window>
  );
}

/** What a screen shows the first time it is opened. In the app once, whatever is open. */
export default function HowTo() {
  const screen = useWaiting();
  return screen ? <FirstTime key={screen} screen={screen} /> : null;
}

export function Help({ onClose }) {
  const [groups] = useState(() => HELP.map(([name, ids]) => [name, topics(ids)]).filter(([, list]) => list.length));
  const list = groups.flatMap(([, some]) => some);
  const [at, setAt] = useState(null);
  return (
    <Window title="Help" className={at === null ? 'howto-help' : ''} onClose={onClose}>
      {(close) =>
        at === null ? (
          <>
            <Head close={close}>
              <strong>Help</strong>
            </Head>
            <div className="howto-list scrolls">
              {groups.map(([name, some]) => (
                <section key={name}>
                  <h2>{name}</h2>
                  <div className="howto-tiles">
                    {some.map((t) => (
                      <button key={t.id} onClick={() => setAt(list.indexOf(t))}>
                        <img src={t.still} alt="" loading="lazy" draggable={false} />
                        <span>{t.title}</span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </>
        ) : (
          <>
            <Head close={close}>
              <button className="howto-back" autoFocus onClick={() => setAt(null)}>
                <Icon name="chevronLeft" size={18} /> Help
              </button>
            </Head>
            <Steps list={list} at={at} onStep={setAt} last={<button className="main" autoFocus onClick={() => setAt(null)}>All topics</button>} />
          </>
        )
      }
    </Window>
  );
}
