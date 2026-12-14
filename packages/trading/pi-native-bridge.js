/** Official CLI extension adapter. The typed bridge owns validation and pending calls. */
import { randomUUID } from 'node:crypto';
import { registerNativeChildBridge } from '../agent-runtime/src/native-child-bridge.ts';
export default async function bridge(pi) {
  if (!process.send) throw Error('Launch this extension through the trading native entry');
  let disconnected = () => {};
  await registerNativeChildBridge(pi, {
    newId: randomUUID,
    hasCredential: (name) => Boolean(process.env[name]),
    send(message) {
      if (!process.connected || !process.send) throw Error('Native IPC disconnected');
      process.send(message, (error) => {
        if (error) disconnected();
      });
    },
    onMessage(receive) {
      process.on('message', receive);
      return () => process.removeListener('message', receive);
    },
    onDisconnect(close) {
      disconnected = close;
      process.on('disconnect', close);
      if (!process.connected) close();
      return () => {
        disconnected = () => {};
        process.removeListener('disconnect', close);
      };
    },
  });
}
