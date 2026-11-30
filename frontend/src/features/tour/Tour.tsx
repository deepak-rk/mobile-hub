import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from 'react-design-kit';
import type { Tour as TourDef } from './tours';
import { markTourSeen } from './seen';
import styles from './Tour.module.css';

/** How long a step waits for its element to appear after navigating. */
const FIND_TIMEOUT_MS = 3000;

function samePath(current: string, wanted: string): boolean {
  return current === wanted.split('?')[0];
}

/**
 * Runs one tour over the live UI: opens each step's page, waits for its
 * element, highlights it and places the card beside it. Arrow keys and the
 * buttons move; Esc ends. A step whose element never appears is shown
 * centred rather than skipped.
 */
export function Tour({ tour, onClose }: { tour: TourDef; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const step = tour.steps[index];
  const last = index === tour.steps.length - 1;

  const end = useCallback(() => {
    markTourSeen(tour.id);
    onClose();
  }, [tour.id, onClose]);

  useEffect(() => {
    if (
      !samePath(location.pathname, step.path) ||
      location.search !==
        (step.path.includes('?') ? `?${step.path.split('?')[1]}` : location.search)
    ) {
      navigate(step.path);
    }
    // Only the step decides where to go.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useLayoutEffect(() => {
    setRect(null);
    setShowNotes(false);
    if (!step.target) return;
    const started = Date.now();
    let frame = 0;
    const find = () => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      if (el) {
        el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        setRect(el.getBoundingClientRect());
        return;
      }
      if (Date.now() - started < FIND_TIMEOUT_MS) frame = window.setTimeout(find, 100);
    };
    find();
    const onResize = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null;
      if (el) setRect(el.getBoundingClientRect());
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.clearTimeout(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [step.target, index, location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') end();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, tour.steps.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [end, tour.steps.length]);

  const pad = 6;
  const cardStyle = rect
    ? {
        top: Math.min(rect.bottom + 12, window.innerHeight - 220),
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 372)),
      }
    : undefined;

  return (
    <div className={styles.layer} role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          className={styles.spot}
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      ) : (
        <div className={styles.dim} />
      )}
      <div className={`${styles.card} ${rect ? '' : styles.centred}`} style={cardStyle}>
        <div className={styles.meta}>
          {tour.title} · {index + 1}/{tour.steps.length}
        </div>
        <h2 id="tour-title" className={styles.title}>
          {step.title}
        </h2>
        <p className={styles.body}>{step.body}</p>
        {step.notes ? (
          <>
            <button
              type="button"
              className={styles.notesToggle}
              aria-expanded={showNotes}
              onClick={() => setShowNotes((v) => !v)}
            >
              {showNotes ? 'hide notes' : 'notes'}
            </button>
            {showNotes ? <p className={styles.notes}>{step.notes}</p> : null}
          </>
        ) : null}
        <ol className={styles.steps} aria-label="Steps">
          {tour.steps.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                className={`${styles.dot} ${i === index ? styles.dotOn : ''}`}
                aria-label={`Step ${i + 1}: ${s.title}`}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => setIndex(i)}
              />
            </li>
          ))}
        </ol>
        <div className={styles.actions}>
          <Button size="sm" variant="ghost" onClick={end}>
            skip
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            back
          </Button>
          <Button size="sm" variant="primary" onClick={() => (last ? end() : setIndex(index + 1))}>
            {last ? 'done' : 'next'}
          </Button>
        </div>
      </div>
    </div>
  );
}
