// Draft-only planning utilities. A missing event fact is not false.
export function resolveConditionalTasks({ templates, facts }) {
  const tasks = [], issues = [], seen = new Set();
  for (const template of templates) {
    if (!template.id || seen.has(template.id)) throw new Error('Missing or duplicate template ID');
    seen.add(template.id);
    let applicability;
    if (template.when === 'always') applicability = 'required';
    else if (template.when === 'fact' && template.factKey) {
      const value = Object.hasOwn(facts, template.factKey) ? facts[template.factKey] : undefined;
      applicability = value === true ? 'required' : value === false ? 'not-needed' : 'needs-confirmation';
      if (applicability === 'needs-confirmation') issues.push({ code: 'unknown-condition', templateId: template.id, factKey: template.factKey });
    } else throw new Error('Invalid applicability rule');
    // Keep the source template and condition, including inactive rows, for audit.
    tasks.push({ ...template, applicability, completion: 'not-confirmed' });
  }
  return { tasks, issues, status: 'draft' };
}

export function planDismissal({ people, nurseryClassId, selectedNurseryGreeter = null }) {
  if (!nurseryClassId) throw new Error('Nursery class ID required');
  const seen = new Set();
  for (const p of people) {
    if (!p.id || seen.has(p.id)) throw new Error('Missing or duplicate person ID');
    seen.add(p.id);
  }
  const teachers = people.filter(p => p.attendance === '参加' && p.role === '教師');
  const nursery = teachers.filter(p => p.classId === nurseryClassId);
  const unknown = teachers.filter(p => !p.classId);
  const assignments = teachers.filter(p => p.classId && p.classId !== nurseryClassId)
    .map(p => ({ personId: p.id, duty: 'greeter' }));
  const issues = unknown.map(p => ({ code: 'missing-class', personId: p.id }));
  if (nursery.length !== 2) issues.push({ code: 'nursery-staffing-needs-review', available: nursery.length });
  else if (!nursery.some(p => p.id === selectedNurseryGreeter)) {
    issues.push({ code: 'nursery-duty-choice-required', candidateIds: nursery.map(p => p.id) });
  } else {
    for (const p of nursery) assignments.push({ personId: p.id, duty: p.id === selectedNurseryGreeter ? 'greeter' : 'nursery-cleanup' });
  }
  return { assignments, issues, status: 'draft' };
}

