/** A number that runs to its new value instead of jumping, for points changing hands. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { settings } from '../state/settings.ts';

export function CountUp({ value, from, ms = 700, prefix = '', format = (n) => n.toLocaleString('en-US') }: {
  value: number;
  /** Where to start the first time it is shown (default: at `value`, still). */
  from?: number;
  ms?: number;
  prefix?: string;
  format?: (n: number) => string;
}) {
  const still = settings.value.reducedMotion;
  const [shown, setShown] = useState(from !== undefined && !still ? from : value);
  const at = useRef(shown);
  useEffect(() => {
    const start = at.current;
    if (start === value) return;
    if (still) {
      at.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      at.current = t >= 1 ? value : Math.round(start + (value - start) * (1 - Math.pow(1 - t, 3)));
      setShown(at.current);
      if (t < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, still, ms]);
  const text = (n: number) => prefix + format(n);
  // a screen reader hears the result, not the run
  return shown === value ? <>{text(value)}</> : (
    <>
      <span aria-hidden="true">{text(shown)}</span>
      <span class="sr-only">{text(value)}</span>
    </>
  );
}
