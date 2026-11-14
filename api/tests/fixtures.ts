import type { Plan, PlanIssue } from '../src/planner/schema';

export function makeIssue(over: Partial<PlanIssue> = {}): PlanIssue {
  return {
    ref: 'T1',
    epicRef: 'E1',
    sprintRef: 'S1',
    type: 'story',
    title: 'Build login form',
    description: 'Create the login form.',
    acceptanceCriteria: ['User can sign in with email and password'],
    designNotes: '',
    priority: 'high',
    storyPoints: 3,
    requiredRole: 'frontend',
    dependsOn: [],
    testCases: [
      {
        title: 'Sign in with valid credentials',
        type: 'functional',
        priority: 'high',
        preconditions: 'A verified user exists',
        steps: [{ action: 'Enter valid email and password and submit', expected: 'User lands on the dashboard' }],
        expectedResult: 'Signed in',
      },
    ],
    ...over,
  };
}

export function makePlan(over: Partial<Plan> = {}): Plan {
  return {
    summary: 'A small plan',
    assumptions: ['Users have email addresses'],
    risks: [],
    epics: [{ ref: 'E1', title: 'Authentication', description: 'Sign-in flows' }],
    sprints: [
      { ref: 'S1', name: 'Sprint 1', goal: 'Users can sign in' },
      { ref: 'S2', name: 'Sprint 2', goal: 'Users can manage profile' },
    ],
    issues: [
      makeIssue({ ref: 'T1', sprintRef: 'S1' }),
      makeIssue({ ref: 'T2', sprintRef: 'S2', title: 'Profile page', requiredRole: 'fullstack', dependsOn: ['T1'] }),
    ],
    ...over,
  };
}
