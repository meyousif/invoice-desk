import { useEffect, useRef } from "react";
import { call } from "./api";

const EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart"];
const PING_EVERY_MS = 30 * 1000;

/**
 * Locks the app after `minutes` without mouse or keyboard use.
 * While the person is active, the main process is told now and then so its own timer agrees.
 */
export function useIdleLock(enabled, minutes, onLock) {
  const last = useRef(Date.now());
  const lastPing = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    last.current = Date.now();
    const onActivity = () => {
      last.current = Date.now();
      if (last.current - lastPing.current > PING_EVERY_MS) {
        lastPing.current = last.current;
        call("auth:activity").catch(() => {});
      }
    };
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = setInterval(() => {
      if (Date.now() - last.current > minutes * 60 * 1000) onLock();
    }, 5000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
      clearInterval(timer);
    };
  }, [enabled, minutes, onLock]);
}
