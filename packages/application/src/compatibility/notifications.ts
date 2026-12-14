import type {
  CompatibilityRoutes,
  ContextMethod,
  IdSignalMethod,
  InputMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface NotificationsCompatibilityPorts {
  alerts: {
    create: InputMethod;
    list: ReadMethod;
    evaluate: IdSignalMethod;
    update: InputMethod;
  };
  inbox: {
    list: ContextMethod;
    markRead: InputMethod;
  };
}
export function notificationsCompatibility(
  p: NotificationsCompatibilityPorts,
): CompatibilityRoutes {
  return Object.freeze({
    'alerts.create': (input) => p.alerts.create(input),
    'alerts.list': () => p.alerts.list(),
    'alerts.evaluate': (input, context) => p.alerts.evaluate(inputId(input), context.signal),
    'alerts.update': (input) => p.alerts.update(input),
    'notifications.list': (input, context) => p.inbox.list(input, context),
    'notifications.read': (input) => p.inbox.markRead(input),
  });
}
