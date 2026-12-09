// Talks to the main process. Every call returns data or throws an ApiError with a plain message.

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const sessionListeners = new Set();

/** Called with "LOCKED" or "NOT_SIGNED_IN" when the main process refuses because of the session. */
export function onSessionProblem(fn) {
  sessionListeners.add(fn);
  return () => sessionListeners.delete(fn);
}

export async function call(channel, ...args) {
  const res = await window.api.invoke(channel, ...args);
  if (res && res.ok) return res.data;
  const code = res?.code || "ERROR";
  if (code === "LOCKED" || code === "NOT_SIGNED_IN") sessionListeners.forEach((fn) => fn(code));
  throw new ApiError(code, res?.message || "Something went wrong.");
}
