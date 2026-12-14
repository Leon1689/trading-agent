import type {
  CompatibilityRoutes,
  ContextMethod,
  IdSignalMethod,
  InputMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface AssistantCompatibilityPorts {
  plans: {
    draft: ContextMethod;
    get: ContextMethod;
    list: ContextMethod;
    accept: InputMethod;
  };
  holdings: {
    analyze: InputMethod;
    brief: ContextMethod;
  };
  research: {
    opportunities: ContextMethod;
    predictionBoard: ContextMethod;
  };
  jobs: {
    configure: InputMethod;
    list: ReadMethod;
    run: IdSignalMethod;
  };
}
export function assistantCompatibility(p: AssistantCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'plan.draft': (input, context) => p.plans.draft(input, context),
    'plan.get': (input, context) => p.plans.get(input, context),
    'plan.list': (input, context) => p.plans.list(input, context),
    'plan.accept': (input) => p.plans.accept(input),
    'holdings.analyze': (input) => p.holdings.analyze(input),
    'holdings.brief': (input, context) => p.holdings.brief(input, context),
    'research.opportunities': (input, context) => p.research.opportunities(input, context),
    'predict.board': (input, context) => p.research.predictionBoard(input, context),
    'jobs.configure': (input) => p.jobs.configure(input),
    'jobs.list': () => p.jobs.list(),
    'jobs.run': (input, context) => p.jobs.run(inputId(input), context.signal),
  });
}
