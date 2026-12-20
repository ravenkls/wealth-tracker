import { useEffect, useState } from "react";

// The current time, refreshed every `interval` milliseconds, or every frame for a figure that
// visibly ticks. Anyone who asked for less motion gets one update a second instead of every frame.
export function useNow(interval: number | "frame") {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const still = interval === "frame" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (interval === "frame" && !still) {
      let frame = requestAnimationFrame(function tick() {
        setNow(Date.now());
        frame = requestAnimationFrame(tick);
      });
      return () => cancelAnimationFrame(frame);
    }
    const timer = setInterval(() => setNow(Date.now()), still ? 1000 : (interval as number));
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
