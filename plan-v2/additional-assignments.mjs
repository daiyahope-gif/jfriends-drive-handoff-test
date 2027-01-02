import { planDismissal } from './conditional-tasks.mjs';

// Resolve explicit event decisions and unambiguous reusable responsibilities.
// All output is draft-only; true ambiguity remains an issue, never an assignment.
export function generateAdditionalAssignments({ people, fixedDuties, tasks, nurseryChoice = null }) {
  const active = people.filter(p => p.attendance === '参加');
  const ids = new Set();
  for (const p of people) {
    if (!p.id || ids.has(p.id)) throw new Error('Missing or duplicate person ID');
    ids.add(p.id);
  }
  const assignments = [], issues = [], alternatives = [], seen = new Set(), taskIds = new Set();
  const add = (task, personId, source) => {
    const key = JSON.stringify([task.id, personId, task.slotId]);
    if (!seen.has(key)) { seen.add(key); assignments.push({ taskId: task.id, personId, slotId: task.slotId, source }); }
  };
  for (const t of tasks) {
    if (!t.id || taskIds.has(t.id)) throw new Error('Missing or duplicate task ID');
    taskIds.add(t.id);
    if (t.applicability === 'not-needed') continue;
    if (t.applicability !== 'required') { issues.push({ code: 'condition-needs-confirmation', taskId: t.id }); continue; }
    if (t.slotId === undefined || (t.slotId !== null && !t.slotId)) { issues.push({ code: 'slot-needs-confirmation', taskId: t.id }); continue; }
    let candidates = active;
    if (t.fixedDuty) candidates = candidates.filter(p => fixedDuties.some(f => f.personId === p.id && f.duty === t.fixedDuty));
    if (t.roles) candidates = candidates.filter(p => t.roles.includes(p.role));
    if (t.excludeClassIds) candidates = candidates.filter(p => !t.excludeClassIds.includes(p.classId));
    if (Array.isArray(t.selectedPersonIds)) {
      const selected = [...new Set(t.selectedPersonIds)];
      if (!selected.length || selected.some(id => !candidates.some(p => p.id === id))) { issues.push({ code: 'invalid-selected-person', taskId: t.id }); continue; }
      if (t.maximumAssignees !== undefined && selected.length > t.maximumAssignees) { issues.push({ code: 'too-many-selected-people', taskId: t.id }); continue; }
      selected.forEach(id => add(t, id, 'explicit-choice'));
    } else if (t.fixedDuty || t.roles) {
      if (!candidates.length || (t.maximumAssignees !== undefined && candidates.length > t.maximumAssignees)) { issues.push({ code: 'assignee-needs-confirmation', taskId: t.id, candidateIds: candidates.map(p => p.id) }); continue; }
      candidates.forEach(p => add(t, p.id, 'reusable-rule'));
    } else issues.push({ code: 'assignee-needs-confirmation', taskId: t.id });
  }
  if (nurseryChoice) {
    const { nurseryClassId, selectedGreeter, greeterTaskId, cleanupTaskId, slotId, people: staff = people } = nurseryChoice; // staff: with the people standing in for an absent teacher
    if (!nurseryClassId || !greeterTaskId || !cleanupTaskId || greeterTaskId === cleanupTaskId || !slotId || taskIds.has(greeterTaskId) || taskIds.has(cleanupTaskId)) throw new Error('Invalid or duplicate nursery choice definition');
    const r = planDismissal({ people: staff, nurseryClassId, selectedNurseryGreeter: selectedGreeter });
    issues.push(...r.issues);
    const issue = r.issues.find(i => i.code === 'nursery-duty-choice-required');
    if (issue) {
      const [a, b] = issue.candidateIds;
      for (const [greeter, cleaner] of [[a, b], [b, a]]) {
        alternatives.push({ choiceId: 'nursery-dismissal', selectedGreeter: greeter, assignments: [{ taskId: greeterTaskId, personId: greeter, slotId }, { taskId: cleanupTaskId, personId: cleaner, slotId }] });
      }
    } else {
      for (const a of r.assignments.filter(a => staff.some(p => p.id === a.personId && p.classId === nurseryClassId))) {
        add({ id: a.duty === 'greeter' ? greeterTaskId : cleanupTaskId, slotId }, a.personId, 'explicit-choice');
      }
    }
  }
  return { assignments, alternatives, issues, status: 'draft' };
}

