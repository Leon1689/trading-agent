// Advisory invalidation only. No account identity, grant or response is broadcast.
const name = 'trading-agent-broker-read-change';
export function onBrokerReadChange(clear: () => void): () => void {
  window.addEventListener(name, clear);
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(name);
    channel.onmessage = clear;
  } catch {
    /* This tab still listens for local changes. */
  }
  return () => {
    window.removeEventListener(name, clear);
    channel?.close();
  };
}
export function brokerReadChanged(): void {
  window.dispatchEvent(new Event(name));
  try {
    const channel = new BroadcastChannel(name);
    try {
      channel.postMessage('changed');
    } finally {
      channel.close();
    }
  } catch {
    /* Revocation is enforced by the server, even without browser coordination. */
  }
}
