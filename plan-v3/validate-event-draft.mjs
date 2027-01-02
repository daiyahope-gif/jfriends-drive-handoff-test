// Draft integrity checks across generators. No persistence, publication or approval.
// Slot IDs must be registered in slots; null denotes intentionally untimed standard/extra work.
// Concurrent duties are questions, not proof of physical conflict. Only an explicitly
// confirmed exact pair for this person/slot can resolve that question.
// The caller must supply compatibility decisions from the manager, not AI inference.
export function validateEventDraft({ people, slots, cleanupTasks, tasks, classPlan, nurseryChoice, assignments, compatibleAssignments = [] }) {
  const issues = [];
  const addIssue = issue => issues.push({ ...issue, source: 'validation' });
  for (const p of people) {
    if (!['参加', '欠席'].includes(p.attendance)) {
      addIssue({ code: 'attendance-needs-confirmation', personId: p.id });
    }
  }

  const validSlots = new Set(Object.values(slots).filter(id => typeof id === 'string' && id.trim()));
  const checkedSlots = new Set();
  function checkSlot(slotId, allowUntimed = false) {
    if (slotId === null && allowUntimed) return;
    if (!validSlots.has(slotId) && !checkedSlots.has(slotId)) {
      checkedSlots.add(slotId);
      addIssue({ code: 'unknown-slot-id', slotId });
    }
  }
  if (classPlan !== null) {
    checkSlot(classPlan.transitionSlot);
    checkSlot(classPlan.activitySlot);
  }
  for (const t of tasks) if (t.applicability === 'required') checkSlot(t.slotId, true);
  if (nurseryChoice) checkSlot(nurseryChoice.slotId);
  for (const [source, rows] of Object.entries(assignments)) {
    for (const a of rows) checkSlot(a.slotId, source !== 'classes');
  }

  const assignedTaskIds = new Set(assignments.additional.map(a => a.taskId));
  for (const t of cleanupTasks) {
    if (t.applicability !== 'required') continue;
    // Use the explicit foreign key, not a matching title or task identifier.
    const covered = tasks.some(task => task.conditionalTemplateId === t.id && assignedTaskIds.has(task.id));
    if (!covered) addIssue({ code: 'required-cleanup-unassigned', templateId: t.id });
  }

  const part = value => encodeURIComponent(String(value));
  const byPersonSlot = new Map();
  for (const [source, rows] of Object.entries(assignments)) {
    for (const a of rows) {
      if (!validSlots.has(a.slotId)) continue;
      const assignmentId = source === 'standard' ? 'standard:' + part(a.templateId)
        : source === 'classes' ? 'classes:' + [a.groupId ?? '', a.stage, a.duty, ...(a.coverFor ? [a.coverFor] : [])].map(part).join(':')
        : 'additional:' + part(a.taskId);
      const key = JSON.stringify([a.personId, a.slotId]);
      if (!byPersonSlot.has(key)) byPersonSlot.set(key, []);
      byPersonSlot.get(key).push({ assignmentId, personId: a.personId, slotId: a.slotId });
    }
  }

  for (const rows of byPersonSlot.values()) {
    const { personId, slotId } = rows[0];
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i].assignmentId, b = rows[j].assignmentId;
        if (a === b) {
          addIssue({ code: 'duplicate-assignment', personId, slotId, assignmentId: a });
          continue;
        }
        const confirmed = Array.isArray(compatibleAssignments) && compatibleAssignments.some(pair =>
          pair?.personId === personId && pair.slotId === slotId &&
          Array.isArray(pair.assignmentIds) && pair.assignmentIds.length === 2 &&
          pair.assignmentIds.includes(a) && pair.assignmentIds.includes(b));
        if (!confirmed) addIssue({ code: 'concurrent-assignment-needs-confirmation', personId, slotId, assignmentIds: [a, b] });
      }
    }
  }
  return issues;
}

