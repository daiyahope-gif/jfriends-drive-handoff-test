// Pure planning prototype. No network, persistence, or production access.
// The caller resolves date-effective roster, fixed duties and event slots.
export function generateStandardAssignments({ people, fixedDuties, slots, rules }) {
  if (!Array.isArray(people) || !Array.isArray(fixedDuties) || !Array.isArray(rules) || !slots || typeof slots !== 'object') {
    throw new TypeError('Invalid planning inputs');
  }
  const ids = new Set();
  for (const p of people) {
    if (!p.id || ids.has(p.id)) throw new Error('Missing or duplicate person ID');
    ids.add(p.id);
  }
  const active = people.filter(p => p.attendance === '参加');
  const assignments = [], issues = [], seen = new Set();
  for (const rule of rules) {
    if (!rule.templateId || (!!rule.roles === !!rule.fixedDuty)) throw new Error('Invalid assignment rule');
    const slotId = rule.slot === null ? null : (Object.hasOwn(slots, rule.slot) ? slots[rule.slot] : null);
    if (rule.slot !== null && !slotId) {
      issues.push({ code: 'missing-slot', templateId: rule.templateId, slot: rule.slot });
      continue;
    }
    const candidates = active.filter(p => rule.roles ? rule.roles.includes(p.role) : fixedDuties.some(f => f.personId === p.id && f.duty === rule.fixedDuty));
    if (!candidates.length && rule.required !== false) {
      issues.push({ code: 'missing-assignee', templateId: rule.templateId, slot: rule.slot });
      continue;
    }
    if (rule.maximumAssignees !== undefined && candidates.length > rule.maximumAssignees) {
      issues.push({ code: 'ambiguous-assignee', templateId: rule.templateId, slot: rule.slot, count: candidates.length });
      continue;
    }
    for (const p of candidates) {
      const key = JSON.stringify([rule.templateId, p.id, slotId]);
      if (seen.has(key)) continue;
      seen.add(key);
      assignments.push({ templateId: rule.templateId, personId: p.id, slotId, classId: p.classId ?? null });
    }
  }
  return { assignments, issues, status: 'draft' };
}

