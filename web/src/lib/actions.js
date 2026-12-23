// Sends a live action with a fresh actionId and waits for the ack (4 s). On a timeout or BUSY
// it retries with the SAME actionId (1 s, 2 s, 4 s), so a retry is never applied twice.
// Actions go out one after another, in order; while offline they wait.
const queues = new WeakMap();

function waitConnected(socket) {
  if (socket.connected) return Promise.resolve();
  return new Promise((resolve) => socket.once('connect', resolve));
}

async function sendOnce(socket, event, payload) {
  await waitConnected(socket);
  try {
    return await socket.timeout(4000).emitWithAck(event, payload);
  } catch {
    return { ok: false, error: { code: 'TIMEOUT' } };
  }
}

export function sendAction(socket, event, payload, { onPending } = {}) {
  const msg = { actionId: crypto.randomUUID(), ...payload };
  const run = async () => {
    const delays = [1000, 2000, 4000];
    for (let attempt = 0; ; attempt++) {
      const ack = await sendOnce(socket, event, msg);
      const retry = !ack?.ok && ['TIMEOUT', 'BUSY', 'RATE_LIMITED'].includes(ack?.error?.code);
      if (!retry) return ack;
      if (attempt >= delays.length) {
        // Keep the action until the connection comes back; it is safe to resend.
        if (!socket.connected) {
          attempt = -1;
          continue;
        }
        return ack;
      }
      onPending?.();
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  };
  const prev = queues.get(socket) ?? Promise.resolve();
  const next = prev.then(run, run);
  queues.set(socket, next.catch(() => {}));
  return next;
}

// crypto.randomUUID needs a secure context (https or localhost). Fallback for plain-http LAN tests.
if (typeof crypto !== 'undefined' && !crypto.randomUUID) {
  crypto.randomUUID = () =>
    '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
      (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));
}
