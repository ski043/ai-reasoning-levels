/** Minutes and seconds until a moment, such as 9:41. */
import { useEffect, useState } from "react";

const left = (until: string) => Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000));

export function Countdown({ until, onOver }: { until: string; onOver?: () => void }) {
  const [seconds, setSeconds] = useState(() => left(until));
  useEffect(() => {
    let over = false;
    const count = () => {
      const now = left(until);
      setSeconds(now);
      if (now === 0 && !over) {
        over = true;
        onOver?.();
      }
    };
    count();
    const timer = setInterval(count, 250);
    return () => clearInterval(timer);
  }, [until, onOver]);
  return <time style={{ fontVariantNumeric: "lining-nums tabular-nums" }}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>;
}
