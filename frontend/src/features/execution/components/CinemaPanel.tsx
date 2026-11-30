import { useEffect, useState } from 'react';
import { Button, Card, CardBody } from 'react-design-kit';
import { useRunFrames } from '../api/execution.api';
import { offsetLabel } from '../lib/runPresentation';
import styles from './CinemaPanel.module.css';

const PLAY_MS = 600;

/**
 * Cinema: the run replayed from the device screenshots taken while it ran
 * (every few seconds, Android). Step through, scrub, or play. Hidden when the
 * run has no frames (recording off, iOS, or a run from before it existed).
 */
export function CinemaPanel({ runId, live, frameUrl }: { runId: string; live: boolean; frameUrl: (name: string) => string }) {
  const { data: frames } = useRunFrames(runId, live);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const count = frames?.length ?? 0;
  const current = frames && count > 0 ? frames[Math.min(index, count - 1)] : null;

  useEffect(() => {
    if (!playing || count === 0) return;
    const timer = setInterval(() => {
      setIndex((i) => {
        if (i + 1 >= count) {
          setPlaying(false);
          return i;
        }
        return i + 1;
      });
    }, PLAY_MS);
    return () => clearInterval(timer);
  }, [playing, count]);

  if (!frames || count === 0 || !current) return null;
  const at = Math.min(index, count - 1);

  return (
    <Card>
      <CardBody>
        <div className={styles.head}>
          <span className={styles.title}>Cinema</span>
          <span className={styles.meta}>
            frame {at + 1}/{count} · {offsetLabel(current.at - frames[0].at)}
          </span>
        </div>
        <img className={styles.frame} src={frameUrl(current.name)} alt={`Device screen, frame ${at + 1} of ${count}`} />
        <input
          className={styles.scrub}
          type="range"
          min={0}
          max={count - 1}
          value={at}
          aria-label="Frame"
          onChange={(e) => {
            setPlaying(false);
            setIndex(Number(e.target.value));
          }}
        />
        <div className={styles.controls}>
          <Button size="sm" variant="ghost" disabled={at === 0} onClick={() => setIndex(at - 1)}>
            prev
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (!playing && at >= count - 1) setIndex(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? 'pause' : 'play'}
          </Button>
          <Button size="sm" variant="ghost" disabled={at >= count - 1} onClick={() => setIndex(at + 1)}>
            next
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
