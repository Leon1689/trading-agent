/** Compatibility exports: typed application services use pure investment/holdings rules and narrow ports. */
export { InvestmentAssistantService as InvestmentAssistant } from '../application/src/investment-assistant.ts';
export { createInvestmentAssistant } from '../infrastructure/src/investment-assistant-adapters.ts';
