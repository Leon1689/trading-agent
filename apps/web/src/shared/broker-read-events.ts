// Advisory invalidation only. No account identity, grant or response is broadcast.
type Topic = 'broker-read' | 'protection-read' | 'funding-read';
export function onBrokerReadChange(clear: () => void, topic: Topic = 'broker-read'): () => void {
  const name = 'trading-agent-' + topic + '-change';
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
export function brokerReadChanged(topic: Topic = 'broker-read'): void {
  const name = 'trading-agent-' + topic + '-change';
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
