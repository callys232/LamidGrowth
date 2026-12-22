export interface Policy {
  rules: {
    pathways: boolean;
    reviews: boolean;
    specialists: boolean;
    documents: boolean;
    deliverableReviews: boolean;
    workflowCommands: boolean;
    briefings: boolean;
    goalPlans: boolean;
    agentSessions: boolean;
    learnFromOutcomes: boolean;
    humanHandoffs: boolean;
    blockedSpecialists: string[];
    specialistRuns: 'ask' | 'allow';
    maxSessionSteps: number;
    sessions: Record<'lookups' | 'toolRuns' | 'consults', 'block' | 'ask' | 'allow'>;
    allowedSources: string[];
    maxPointsPerRequest: number;
    instructions: string;
    changes: Record<
      | 'action.prepare'
      | 'progress.snapshot'
      | 'review.reminder'
      | 'capability.run'
      | 'goal.advance',
      'block' | 'ask' | 'allow'
    >;
  };
  configured: boolean;
  enabled: boolean;
  dailyLimit: number;
  version: number;
  provider: string | null;
  model: string | null;
  reviewCost: number;
  accountEligible: boolean;
}
export interface Review {
  id: string;
  principalId: string;
  objectiveId: string;
  question: string;
  status: string;
  model: string;
  createdAt: string;
  review?: {
    summary: string;
    assumptions: string[];
    suggestions: { title: string; rationale: string }[];
    evidenceIds: string[];
  };
  sources: { id: string; version: number; kind: string }[];
}
