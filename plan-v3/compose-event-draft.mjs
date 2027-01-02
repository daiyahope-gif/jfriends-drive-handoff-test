import { generateStandardAssignments } from './standard-assignments.mjs';
import { resolveConditionalTasks } from './conditional-tasks.mjs';
import { generateClassEventAssignments } from './class-event-assignments.mjs';
import { generateAdditionalAssignments } from './additional-assignments.mjs';
import { validateEventDraft } from './validate-event-draft.mjs';

// Single draft interface: no database, AI API, publication or approval side effects.
export function composeEventDraft({ people, fixedDuties, slots, standardRules, cleanupTemplates, eventFacts, classPlan, additionalTasks, nurseryChoice, compatibleAssignments = [] }) {
  const standard = generateStandardAssignments({ people, fixedDuties, slots, rules: standardRules });
  const cleanup = resolveConditionalTasks({ templates: cleanupTemplates, facts: eventFacts });
  // classPlan が null の週は、クラスごとの活動がない週。空の活動を作って埋めない。
  const classes = classPlan === null ? { assignments: [], issues: [] } : generateClassEventAssignments({ ...classPlan, people });
  const applicable = new Map(cleanup.tasks.map(t => [t.id, t.applicability]));
  const tasks = additionalTasks.map(t => t.conditionalTemplateId ? { ...t, applicability: applicable.get(t.conditionalTemplateId) ?? 'needs-confirmation' } : t);
  const extra = generateAdditionalAssignments({ people, fixedDuties, tasks, nurseryChoice });
  const assignments = { standard: standard.assignments, classes: classes.assignments, additional: extra.assignments };
  const issues = [
    ...standard.issues.map(i => ({ ...i, source: 'standard' })),
    ...cleanup.issues.map(i => ({ ...i, source: 'cleanup' })),
    ...classes.issues.map(i => ({ ...i, source: 'classes' })),
    ...extra.issues.map(i => ({ ...i, source: 'additional' })),
    ...validateEventDraft({ people, slots, cleanupTasks: cleanup.tasks, tasks, classPlan, nurseryChoice, assignments, compatibleAssignments }),
  ];
  return {
    status: 'draft', reviewRequired: true,
    canSubmitForReview: issues.length === 0,
    assignments,
    cleanupTasks: cleanup.tasks, alternatives: extra.alternatives, issues,
  };
}

