// アプリの中でできる小さな直し。どれも「今週の内容」を書き換えた新しい写しを返す。
// 計画そのものは直接書き換えない。直した内容から組み直し、もう一度すべて点検するため。
const copy = week => JSON.parse(JSON.stringify(week));
const edit = change => (week, ...args) => { const w = copy(week); change(w, ...args); return w; };

export const setAttendance = edit((w, personId, state) => { w.attendance = { ...w.attendance, people: { ...w.attendance?.people, [personId]: state } }; });
export const setAssignees = edit((w, target, personIds) => {
  const day = (w.dayDuties ?? []).find(d => d.id === target), said = (w.decisions ?? []).find(d => d.target === target), found = day ?? said;
  if (found) Object.assign(found, { personIds: [...personIds], status: 'confirmed' });
  else (w.decisions ??= []).push({ target, personIds: [...personIds], status: 'confirmed' });
});
export const acceptProposal = edit((w, target) => { for (const d of [...(w.decisions ?? []).filter(d => d.target === target), ...(w.dayDuties ?? []).filter(d => d.id === target)]) d.status = 'confirmed'; });
export const setNurseryGreeter = edit((w, personId) => { w.nurseryGreeter = personId; });
export const setSegmentTime = edit((w, key, start, end) => {
  const time = end ? { start, end } : { start };
  if (key === 'activity' && w.activity) { Object.assign(w.activity, time); }
  const found = (w.programChanges ?? []).findLast(c => c.key === key && c.op !== 'remove');
  if (found) Object.assign(found, time);
  else if (!(key === 'activity' && w.activity)) (w.programChanges ??= []).push({ op: 'set', key, ...time });
});
export const setSafety = edit((w, about) => { w.activity.safety = { ...w.activity.safety, confirmed: w.activity.safety?.confirmed ?? false, about }; });
export const nothingElseUsed = edit(w => { w.itemsComplete = true; });
// 重なり・教師の例外・安全・配慮の「確かめた」は、ここには書かない。下書きの confirmations に、確かめた時の条件ごと残す。

// 担当を画面で替えられる仕事か（クラスごとの活動や見送りは、組み直しで決まるので替えられない）。
export const canReassign = (week, target, { settings, master }) => (week.dayDuties ?? []).some(d => d.id === target) || Object.hasOwn(settings.jobSegments, target)
  || settings.weeklyAdditions.some(j => j.id === target) || (target !== 'RT-FAREWELL' && master.teardown.some(t => t.id === target));

