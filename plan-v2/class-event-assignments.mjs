// Draft-only class activity planning. Explicit event choices come from the manager.
// covers: people chosen by the manager to stand in for an absent teacher ({ forId, personId, classId }).
// keepPresent: a gap stays an issue, but the people who are present keep their own duties.
export function generateClassEventAssignments({ people, groups, extraSupport = [], transitionSlot, activitySlot, leaderId, leaderLocationId, covers = [], keepPresent = false }) {
  const assignments = [], issues = [], seenPeople = new Set(), seenGroups = new Set(), seenClasses = new Set();
  for (const person of people) {
    if (!person.id || seenPeople.has(person.id)) throw new Error('Missing or duplicate person ID');
    seenPeople.add(person.id);
  }
  for (const group of groups) {
    if (!group.id || seenGroups.has(group.id) || !Array.isArray(group.classIds) || !group.classIds.length) throw new Error('Invalid group');
    seenGroups.add(group.id);
    for (const id of group.classIds) {
      if (!id || seenClasses.has(id)) throw new Error('Overlapping or invalid event classes');
      seenClasses.add(id);
    }
  }
  const active = people.filter(p => p.attendance === '参加');
  for (const p of active.filter(p => p.role === '教師' && (!p.classId || !seenClasses.has(p.classId)))) {
    issues.push({ code: 'unassigned-class', personId: p.id });
  }
  if (!transitionSlot || !activitySlot || transitionSlot === activitySlot) return { assignments, issues: [{ code: 'missing-or-invalid-event-slots' }], status: 'draft' };
  const extraIds = new Set(), badExtra = new Set();
  for (const e of extraSupport) {
    const person = active.find(p => p.id === e.personId);
    if (!person || !['教師補佐', 'スタッフ'].includes(person.role) || !seenGroups.has(e.groupId) || extraIds.has(e.personId) || (person.classId && groups.some(g => g.id !== e.groupId && g.classIds.includes(person.classId)))) {
      issues.push({ code: 'invalid-extra-support', personId: e.personId, groupId: e.groupId });
      badExtra.add(e);
    }
    extraIds.add(e.personId);
  }
  if (issues.some(i => !keepPresent || i.code !== 'invalid-extra-support')) return { assignments, issues, status: 'draft' };
  function add(personId, group, stage, duty, action, coverFor = null) {
    assignments.push({ personId, ...(coverFor ? { coverFor } : {}), groupId: group?.id ?? null, stage, duty, action, slotId: stage === 'transition' ? transitionSlot : activitySlot, locationId: group?.locationId ?? leaderLocationId });
  }
  const leader = active.find(p => p.id === leaderId && p.role === '全体責任者');
  if (leader && leaderLocationId) add(leader.id, null, 'transition', 'coordinate', '全体の移行を安全に進める');
  else issues.push({ code: 'leader-or-location-required' });
  for (const group of groups) {
    if (!group.locationId) { issues.push({ code: 'missing-location', groupId: group.id }); continue; }
    const standIns = covers.filter(c => group.classIds.includes(c.classId));
    const teachers = [...active.filter(p => p.role === '教師' && group.classIds.includes(p.classId)).map(p => ({ id: p.id, classId: p.classId, coverFor: null })), ...standIns.map(c => ({ id: c.personId, classId: c.classId, coverFor: c.forId }))];
    // A helper who stands in as the teacher is no longer counted as a helper of that group.
    const helpers = active.filter(p => !standIns.some(c => c.personId === p.id)).filter(p => (p.role === '教師補佐' && group.classIds.includes(p.classId)) || extraSupport.some(e => !badExtra.has(e) && e.groupId === group.id && e.personId === p.id));
    const without = group.classIds.filter(id => !teachers.some(p => p.classId === id));
    if (without.length) { issues.push({ code: 'missing-class-teacher', groupId: group.id, ...(keepPresent ? { classIds: without } : {}) }); if (!keepPresent) continue; }
    if (group.mode === 'paired-teachers') {
      const setsUp = p => (p.coverFor ?? p.id) === group.setupTeacherId;
      if (teachers.length !== 2 || helpers.length || !teachers.some(setsUp)) { if (teachers.length || !without.length) issues.push({ code: 'paired-teacher-division-required', groupId: group.id, ...(keepPresent ? { teachers: teachers.length } : {}) }); if (!keepPresent) continue; }
      for (const p of teachers) {
        const setup = setsUp(p);
        add(p.id, group, 'transition', setup ? 'setup' : 'watch', setup ? '活動場所・材料を準備' : 'お友だちを見守る', p.coverFor);
        add(p.id, group, 'activity', setup ? 'lead-activity' : 'watch-support', setup ? group.activityLeadAction : group.activityWatchAction, p.coverFor);
      }
    } else if (group.mode === 'teacher-guides') {
      if (!Number.isInteger(group.minimumSupport) || group.minimumSupport < 0 || helpers.length < group.minimumSupport) { issues.push({ code: 'insufficient-support', groupId: group.id }); if (!keepPresent) continue; }
      for (const p of teachers) {
        add(p.id, group, 'transition', 'guide', 'お友だちを集め、安全な場所へ誘導', p.coverFor);
        add(p.id, group, 'activity', 'lead-activity', group.activityLeadAction, p.coverFor);
      }
      for (const p of helpers) {
        add(p.id, group, 'transition', 'setup', '活動場所・材料を準備');
        add(p.id, group, 'activity', 'activity-support', group.activitySupportAction);
      }
    } else issues.push({ code: 'unknown-group-mode', groupId: group.id });
  }
  for (const a of assignments) if (typeof a.action !== 'string' || !a.action.trim()) issues.push({ code: 'missing-action', groupId: a.groupId, duty: a.duty });
  return { assignments, issues, status: 'draft' };
}

