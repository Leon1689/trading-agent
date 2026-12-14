import type {
  CompatibilityRoutes,
  ContextMethod,
  InputMethod,
  SignalMethod,
} from '../../../domain/src/compatibility.ts';
export interface ResearchCompatibilityPorts {
  research: {
    compare: SignalMethod;
    brief: SignalMethod;
    stock: SignalMethod;
  };
  portfolios: {
    save: InputMethod;
    list: ContextMethod;
    get: ContextMethod;
    backtestLive: SignalMethod;
  };
  watchlist: {
    add: ContextMethod;
    list: ContextMethod;
    remove: ContextMethod;
  };
}
export function researchCompatibility(p: ResearchCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'research.compare': (input, context) => p.research.compare(input, context.signal),
    'research.brief': (input, context) => p.research.brief(input, context.signal),
    'research.stock': (input, context) => p.research.stock(input, context.signal),
    'portfolio.save': (input) => p.portfolios.save(input),
    'portfolio.list': (input, context) => p.portfolios.list(input, context),
    'portfolio.get': (input, context) => p.portfolios.get(input, context),
    'portfolio.backtestLive': (input, context) => p.portfolios.backtestLive(input, context.signal),
    'watchlist.add': (input, context) => p.watchlist.add(input, context),
    'watchlist.list': (input, context) => p.watchlist.list(input, context),
    'watchlist.remove': (input, context) => p.watchlist.remove(input, context),
  });
}
