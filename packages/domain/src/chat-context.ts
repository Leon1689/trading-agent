export type Selection = { accountId: string | null; revision: number };
export type ConstraintAction = 'PIN' | 'RELEASE';
export interface ResearchConstraint {
  text: string | null;
  userTurn: number;
  selection: Selection;
  scopes: string[];
}
