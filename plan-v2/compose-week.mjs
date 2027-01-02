// 一週分の運営計画を組む入口。イベントのない週もある週も、この一つの仕組みで組む。
// 担当の割り当ては前からある部品（composeEventDraft）が行い、ここでは
//   共通マスター ＋ 今週の内容 → 部品への入力 → 名前・時刻・場所のある下書き ＋ 点検の結果
// をつなぐ。保存も公開もしない。人が決めることは決めずに、候補を添えて返す。
import { composeEventDraft } from './compose-event-draft.mjs';
import { readMaster } from './master.mjs';
import { checkWeekInput } from './week-input.mjs';
import { checkPlan, windowsOverlap, describeInputError, describeMasterIssue } from './check-plan.mjs';
import { provisionalSettings } from './provisional-settings.mjs';
import { buildDetails } from './plan-details.mjs';

// 担当の並び。時刻のない朝の準備は先頭、ほかの時刻のない仕事は最後。
const orderOf = d => d.start ?? d.end ?? (d.kind === 'prep' ? '00' : '99');
export const PLAN_FORMAT = 'jfriends-plan-draft';
export const PLAN_FORMAT_VERSION = 1;
export const ORIGINS = { master: '毎週の決まり', week: '今週の内容', person: '人の指定', ai: 'AIの提案', provisional: '仮設定' };

const rejected = issues => ({ status: 'rejected', canSubmitForReview: false, canPublish: false, publishBlockers: [], plan: null, issues });

export function composeWeek({ masterSheets, week, settings = provisionalSettings, weeklyAdditions = 'all', confirmed = null }) {
  // 先生が採用した仮設定の印（settings.adopted）。今は空で、架空データの検証だけが印を付ける。
  const adopted = { segments: [], additions: [], handover: false, sweep: false, ...settings.adopted };
  week = JSON.parse(JSON.stringify(week ?? null)); // 受け取るのは文字で渡せる内容だけ。渡された元の内容は変えない
  // 日付が壊れていてもマスターの読み取りで止まらないよう、日付は先に確かめる。
  let master;
  try { master = readMaster(masterSheets, { date: week?.serviceDate }); } catch {
    return rejected([describeInputError({ code: 'input-date', where: 'serviceDate', value: week?.serviceDate })]);
  }
  if (master.issues.length) return rejected(master.issues.map(describeMasterIssue));
  const errors = checkWeekInput(week, { master, settings });
  if (errors.length) return rejected(errors.map(describeInputError));

  const activity = week.activity ?? null;
  const decisions = new Map((week.decisions ?? []).map(d => [d.target, d]));
  const people = master.people.map(p => {
    const said = week.attendance?.people?.[p.id];
    // お手伝いさんは毎週の人数が決まっていないので、個別に言われた時だけ参加とみなす。
    const attendance = said ?? (p.role === 'お手伝いさん' ? '未回答' : week.attendance?.default ?? '未回答');
    return { ...p, attendance };
  });
  // 欠席の教師の代わりに入る人（人が選んだものだけ）。その人が参加の時だけ、担当に数える。
  const covers = (week.teacherCovers ?? []).map(c => ({ forId: c.forPersonId, personId: c.personId, classId: people.find(p => p.id === c.forPersonId).classId }));
  const activeCovers = covers.filter(c => people.find(p => p.id === c.personId).attendance === '参加');
  const personOf = new Map(people.map(p => [p.id, p]));
  const placeOf = new Map(master.places.map(p => [p.id, p]));
  const itemOf = new Map(master.items.map(i => [i.id, i]));
  const jobOf = new Map(master.jobs.map(j => [j.id, j]));
  const nursery = settings.nurseryClassId;

  const program = buildProgram({ master, week, settings, activity, adopted });
  if (program.issues.length) return rejected(program.issues);
  const segments = program.segments, segmentOf = new Map(segments.map(s => [s.key, s]));
  const span = pair => {
    if (!pair) return null;
    // 今週外した項目があれば、その範囲に残っている項目の時刻を使う。一つも残らなければ、その仕事はない。
    const [from, to] = pair, order = settings.programs[activity ? 'activity' : 'ordinary'].map(s => s.key);
    const last = to === 'handover' ? order.length - 1 : order.indexOf(to), firstKey = from === null ? last : order.indexOf(from);
    if (firstKey < 0 || last < 0) return null;
    const kept = order.slice(firstKey, last + 1).filter(k => segmentOf.has(k)).map(k => segmentOf.get(k));
    if (!kept.length) return null;
    const a = from === null ? null : kept[0], b = to === 'handover' ? { end: settings.handover } : kept.at(-1);
    // 差し込んだ項目が同じ仕事の続きなら、終わりの時刻をそこまで延ばす。
    const tail = segments.filter(s => s.sameDutyAs === (b.key ?? to) && s.end).map(s => s.end);
    return { start: a?.start ?? null, end: [b.end, ...tail].filter(Boolean).sort().at(-1) ?? null, segment: a ?? null,
      timeSource: (to === 'handover' && !adopted.handover) || kept.some(s => s.source === 'provisional') ? 'provisional' : kept.some(s => s.source === 'week') ? 'week' : 'master' };
  };

  // 時間枠の番号は時刻から作る。同じ時刻なら同じ枠。
  const slots = {}, windowOf = new Map([[null, { start: null, end: null }]]);
  const slot = (start, end) => {
    if (!start && !end) return null;
    const id = `T${start ?? '-----'}_${end ?? '-----'}`;
    slots[id] = id; windowOf.set(id, { start: start ?? null, end: end ?? null });
    return id;
  };

  const meta = new Map(); // 部品が返す番号 → 仕事の説明
  const standardRules = [], additionalTasks = [], undecided = [], dropped = [], decidedTasks = [], awayDecided = [];
  // 決めてある担当の一部だけが欠席の時は、残る人の担当を残し、欠席の人の分を確認事項に出す。
  const stillHere = d => { const here = d.personIds.filter(id => personOf.get(id).attendance === '参加'); return settings.masterTimeline && here.length ? here : d.personIds; };
  const moreOf = new Map((week.dutyDetails ?? []).map(d => [d.target, d]));
  // 仕事ごとの詳しい指定（きっかけ・指示・場所）。担当者の決まり方には触れない。
  const put = (id, info) => {
    const more = moreOf.get(info.target);
    meta.set(id, more ? { ...info, cue: more.cue ?? info.cue, note: more.note ?? info.note, placeId: more.placeId ?? info.placeId, toPlaceId: more.toPlaceId ?? info.toPlaceId, fixedPlace: info.fixedPlace || Boolean(more.placeId) } : info);
    return id;
  };
  const decided = (id, info, win) => {
    const d = decisions.get(info.target);
    const w = { start: d.start === undefined ? win.start : d.start, end: d.end === undefined ? win.end : d.end };
    if (d.status === 'undecided') { // 人が「未定」とした。いつもの人を当てはめず、決める仕事として残す。
      additionalTasks.push({ id: put(id, info), applicability: 'required', slotId: slot(w.start, w.end), ...(info.conditionalTemplateId ? { conditionalTemplateId: info.conditionalTemplateId } : {}) });
      undecided.push({ id, win: { ...win, ...w } });
      return;
    }
    decidedTasks.push({ id, target: info.target, personIds: d.personIds, slotId: slot(w.start, w.end) });
    additionalTasks.push({ id: put(id, {
      ...info, origin: d.status === 'proposed' ? 'ai' : 'person', status: d.status,
      placeId: d.placeId === undefined ? info.placeId : d.placeId, toPlaceId: d.toPlaceId === undefined ? info.toPlaceId : d.toPlaceId,
      fixedPlace: d.placeId !== undefined, timeSource: d.start !== undefined && d.end !== undefined ? 'person' : win.timeSource,
    }), applicability: 'required', slotId: slot(w.start, w.end), selectedPersonIds: stillHere(d), ...(info.conditionalTemplateId ? { conditionalTemplateId: info.conditionalTemplateId } : {}) });
  };

  // 1. 毎週の仕事（共通マスター）
  const applies = job => job.applies === '毎週' || (activity ? ['基本イベント', 'イベント開催週'] : ['通常礼拝']).includes(job.applies);
  for (const job of master.jobs) {
    if (!['固定担当', '役割別担当'].includes(job.kind)) continue;
    if (!['毎週', '基本イベント', 'イベント開催週', '通常礼拝'].includes(job.applies)) return rejected([describeMasterIssue({ code: 'master-condition-unknown', id: job.id, value: job.applies })]);
    if (!applies(job) || job.id === 'JOB019') continue; // 見送りは片付けと一緒に組む
    if (job.id === 'JOB018') continue;                  // イベント中の担当は、クラスごとの活動で具体的に組む
    const who = job.mode === '固定担当' ? { fixedDuty: job.target } : { roles: job.target.split('・').filter(Boolean) };
    const wins = settings.untimedJobs.includes(job.id) ? [{ start: null, end: null, segment: null }]
      : settings.jobSegments[job.id] ? settings.jobSegments[job.id].map(span).filter(Boolean)
      : [{ start: job.start, end: job.end, segment: null, unplaced: true }];
    if (!wins.length) dropped.push({ target: job.id, title: job.title });
    wins.forEach((win, i) => {
      const id = settings.masterTimeline ? `${job.id}@${win.segment?.key ?? 'once'}` : wins.length > 1 ? `${job.id}#${i + 1}` : job.id;
      const info = {
        target: job.id, title: job.title, note: job.note, cue: job.cue, origin: 'master', status: 'confirmed', rule: who,
        kind: ['JOB028','JOB029'].includes(job.id) && settings.masterTimeline ? 'lead' : win.segment?.key === 'prep' ? 'prep' : job.id === 'JOB020' ? 'anytime' : job.mode === '固定担当' ? 'support' : 'friends', segment: win.segment?.key ?? null,
        timeSource: win.unplaced ? 'master' : win.timeSource ?? null, backstage: settings.backstageJobs.includes(job.id),
        placeId: Object.hasOwn(settings.jobPlaces, job.id) ? settings.jobPlaces[job.id] ?? 'LOC-HALL' : win.segment?.placeId ?? null, toPlaceId: null, byProgramPlace: !Object.hasOwn(settings.jobPlaces, job.id),
      };
      if (decisions.has(job.id)) { decided(id, info, win); return; }
      standardRules.push({ templateId: put(id, info), ...who, slot: slot(win.start, win.end) });
    });
  }

  if(settings.masterTimeline){
    const job=jobOf.get('JOB030'), ids=people.filter(p=>p.classId===nursery&&p.attendance==='参加'&&['教師','教師補佐'].includes(p.role)).map(p=>p.id);
    if(job&&ids.length)additionalTasks.push({id:put('JOB030@move',{target:job.id,title:job.title,note:job.note,cue:job.cue||'最初の賛美終了後',origin:'master',status:'confirmed',kind:'friends',placeId:segmentOf.get('worship-1')?.placeId??null,toPlaceId:nurseryRoom(settings,segments),fixedPlace:true}),applicability:'required',slotId:null,selectedPersonIds:ids});
  }
  // 2. 共通マスターに無い毎週の仕事（仮設定）
  for (const job of settings.weeklyAdditions) {
    if (job.only === 'ordinary' && activity) continue;
    if(settings.masterTimeline && week.music?.[job.id]==='none') continue;
    if (weeklyAdditions === 'decided-only' && !decisions.has(job.id)) continue;
    const pairs = job.segments ? (Array.isArray(job.segments[0]) ? job.segments : [job.segments]) : null;
    const win = pairs ? pairs.map(span).find(Boolean) : { start: null, end: null, segment: null };
    if (!win) { dropped.push({ target: job.id, title: job.title }); continue; }
    const info = { target: job.id, title: job.title, note: '', cue: job.cue ?? '', origin: adopted.additions.includes(job.id) ? 'master' : 'provisional', status: adopted.additions.includes(job.id) ? 'confirmed' : 'provisional', timeSource: win.timeSource ?? null, kind: job.kind, segment: job.segments ? win.segment?.key ?? null : null, placeId: job.segments ? win.segment?.placeId ?? null : null, toPlaceId: null, byProgramPlace: true, rule: job.fixedDuty ? { fixedDuty: job.fixedDuty } : { roles: job.roles ?? [] }, candidates: job.candidates };
    if (decisions.has(job.id)) decided(job.id, info, win);
    else if (job.choose || (settings.masterTimeline && week.music?.[job.id] === 'undecided')) {
      if (week.music?.[job.id] === 'undecided') info.title = `${job.title}（使うか未定）`;
      additionalTasks.push({ id: put(job.id, info), applicability: 'required', slotId: slot(win.start, win.end) });
      undecided.push({ id: job.id, win });
    } else standardRules.push({ templateId: put(job.id, info), ...info.rule, slot: slot(win.start, win.end) });
  }

  // 3. 使う物と、片付け
  const used = new Map();
  for (const it of week.items ?? []) {
    const key = it.itemId ?? `NAME:${it.name}`, base = it.itemId ? itemOf.get(it.itemId) : { id: null, name: it.name, homePlaceId: null };
    const row = used.get(key) ?? { itemId: it.itemId ?? null, name: base.name, returnNote: base.returnNote ?? '', returnPlaceId: base.homePlaceId, total: 0, countUnknown: false, places: [], ...(settings.masterTimeline ? { rows: [] } : {}) };
    if (it.returnPlaceId) row.returnPlaceId = it.returnPlaceId;
    if (it.count) row.total += it.count; else row.countUnknown = true;
    if (it.placeId || it.count) row.places.push({ placeId: it.placeId ?? null, placeName: placeOf.get(it.placeId)?.name ?? null, count: it.count ?? null });
    row.rows?.push({ id: it.id ?? null, count: it.count ?? null, status: it.status ?? 'unconfirmed', placeName: placeOf.get(it.placeId)?.name ?? null, storagePlaceName: placeOf.get(it.storagePlaceId)?.name ?? null, note: it.note ?? null, refs: it.refs ?? [] });
    used.set(key, row);
  }
  const usedIds = new Set([...used.values()].map(u => u.itemId).filter(Boolean));
  const ownTemplate = new Set(master.teardown.filter(t => t.itemId && t.id !== settings.packTemplateId && t.occurs === '使用時のみ').map(t => t.itemId));
  const grouped = new Set(Object.values(settings.teardownItems).flat());
  // その日の片付けの仕事に結びつけた物は、そちらで片付ける。「まとめて戻す」には重ねて入れない。
  const ownReturn = new Set((week.dayDuties ?? []).filter(d => d.kind === 'teardown').map(d => d.id));
  const returned = u => Boolean(u.rows?.length) && u.rows.every(r => r.refs.some(f => f.type === 'duty' && ownReturn.has(f.id)));
  const packed = [...used.values()].filter(u => !returned(u) && !(u.itemId && (ownTemplate.has(u.itemId) || grouped.has(u.itemId) || settings.itemsLeftInPlace.includes(u.itemId))));
  const complete = !activity || week.itemsComplete === true;
  const facts = {}, unspecified = [];
  const usage = (id, itemIds, names) => {
    if (itemIds.some(i => usedIds.has(i))) facts[id] = true;
    else if (complete) facts[id] = false;
    else unspecified.push(...names);
  };
  for (const t of master.teardown) {
    if (t.occurs === '使用時のみ') {
      if (t.id === settings.packTemplateId) facts[t.id] = packed.length > 0; // 使う物の一覧そのものから決まる
      else { const itemIds = t.itemId ? [t.itemId] : settings.teardownItems[t.id] ?? []; usage(t.id, itemIds, itemIds.map(i => itemOf.get(i).name)); }
    } else if (t.occurs === '必要な場合') {
      const said = week.cleaning?.[t.id];
      if (said !== undefined) facts[t.id] = said;
      else if (t.id === 'RT-SWEEP' && settings.sweepEveryWeek) facts[t.id] = true;
      else if (t.id === 'RT-WIPE') facts[t.id] = usedIds.has('IT-TABLE') ? true : complete ? false : undefined;
      else if (complete) facts[t.id] = false;
      else unspecified.push(t.title);
    } else if (t.occurs !== '毎週必須') return rejected([describeMasterIssue({ code: 'master-condition-unknown', id: t.id, value: t.occurs })]);
    if (facts[t.id] === undefined) delete facts[t.id];
  }
  const cleanupTemplates = master.teardown.map(t => ({ id: t.id, ...(t.occurs === '毎週必須' ? { when: 'always' } : { when: 'fact', factKey: t.id }) }));
  for (const t of master.teardown) {
    if (t.id === 'RT-FAREWELL') continue;
    if (t.occurs !== '毎週必須' && facts[t.id] !== true) continue;
    const usual = span(settings.teardownWindows[t.id] ?? settings.teardownWindows.default), said = moreOf.get(t.id);
    const win = said?.start || said?.end ? { ...usual, start: said.start ?? usual.start, end: said.end ?? usual.end, timeSource: 'person' } : usual;
    const pack = t.id === settings.packTemplateId;
    const homes = pack ? [...new Set(packed.map(u => u.returnPlaceId))] : [];
    const provisionalNeed = t.id === 'RT-SWEEP' && week.cleaning?.[t.id] === undefined && !adopted.sweep;
    const info = {
      target: t.id, title: pack ? `イベント物品をまとめて戻す（${packed.map(u => u.name).join('・')}）` : t.title, note: provisionalNeed ? '毎週掃くかどうかは仮設定' : '', cue: t.cue, origin: provisionalNeed ? 'provisional' : 'master', status: provisionalNeed ? 'provisional' : 'confirmed', timeSource: win.timeSource,
      kind: 'teardown', segment: null, placeId: t.placeId, toPlaceId: pack ? (homes.length === 1 ? homes[0] : null) : t.toPlaceId, rule: { roles: t.roles }, conditionalTemplateId: t.id,
      items: pack ? packed.map(u => u.name) : [...used.values()].filter(u => u.itemId && (u.itemId === t.itemId || (settings.teardownItems[t.id] ?? []).includes(u.itemId))).map(u => u.name),
    };
    if (decisions.has(t.id)) decided(t.id, info, win);
    else {
      additionalTasks.push({ id: put(t.id, info), conditionalTemplateId: t.id, slotId: slot(win.start, win.end) });
      undecided.push({ id: t.id, win });
    }
  }

  // 4. 見送り。小学科の教師は見送り、ラブリーの教師は一人が見送り、一人が母子室の清掃。
  const farewell = jobOf.get('JOB019'), end = span(['farewell', 'handover']);
  const farewellInfo = { target: 'JOB019', title: farewell?.title ?? '解散後にお友だちを見送る', note: farewell?.note ?? '', cue: '解散', origin: 'master', status: 'confirmed', kind: 'farewell', timeSource: segmentOf.get('farewell').source, segment: null, placeId: 'LOC-HALL-ENTRANCE-OUT', toPlaceId: null, rule: { roles: ['教師'] } };
  const farewellSlot = slot(end.start, null);
  additionalTasks.push({ id: put('JOB019', farewellInfo), conditionalTemplateId: 'RT-FAREWELL', roles: ['教師'], excludeClassIds: [nursery], slotId: farewellSlot });
  put('JOB019-N', { ...farewellInfo, origin: 'person' });
  put('NURSERY-CLEAN', { target: 'NURSERY-CLEAN', title: '母子室を清掃する（机拭き・掃除機・用具の返却）', note: '', cue: '解散後', origin: 'person', status: 'confirmed', kind: 'teardown', timeSource: adopted.handover ? segmentOf.get('farewell').source : 'provisional', segment: null, placeId: nurseryRoom(settings, segments), toPlaceId: 'LOC-KITCHEN-MOP', rule: { roles: ['教師'] }, fixedPlace: true });
  const windowByTask = { 'NURSERY-CLEAN': { start: end.start, end: settings.handover } };

  // 5. その日だけの仕事
  for (const d of week.dayDuties ?? []) if (d.status === 'undecided') {
    const win = { start: d.start ?? null, end: d.end ?? null };
    additionalTasks.push({ id: put(d.id, { target: d.id, title: d.title, note: '', cue: '', origin: 'person', status: 'undecided', kind: d.kind, segment: null, placeId: d.placeId ?? null, toPlaceId: d.toPlaceId ?? null, fixedPlace: true, rule: {} }), applicability: 'required', slotId: slot(win.start, win.end) });
    undecided.push({ id: d.id, win });
  } else additionalTasks.push({
    id: put(d.id, { target: d.id, title: d.title, note: '', cue: '', origin: d.status === 'proposed' ? 'ai' : 'person', status: d.status, kind: d.kind, timeSource: d.start || d.end ? 'person' : null, segment: null, placeId: d.placeId ?? null, toPlaceId: d.toPlaceId ?? null, fixedPlace: true, rule: {} }),
    applicability: 'required', slotId: slot(d.start, d.end), selectedPersonIds: stillHere(d),
  });

  for (const d of [...(week.decisions ?? []), ...(week.dayDuties ?? [])]) if (stillHere(d) !== d.personIds) {
    const target = d.target ?? d.id, away = d.personIds.filter(id => personOf.get(id).attendance !== '参加' && !(CLASS_WORK.includes(target) && activeCovers.some(c => c.forId === id)));
    if (away.length) awayDecided.push({ target, personIds: away });
  }

  // 6. クラスごとの活動（ある週だけ）
  let classPlan = null;
  const transition = activity ? { start: activity.transition?.start ?? segmentOf.get(settings.masterTimeline?.pattern==='festival'?'worship-1':'report')?.end ?? activity.start, end: activity.transition?.end ?? null } : null;
  if (activity) classPlan = {
    groups: activity.groups, extraSupport: activity.extraSupport ?? [], leaderId: activity.coordinatorId ?? null, leaderLocationId: activity.coordinatorPlaceId ?? null,
    transitionSlot: slot(transition.start, transition.end), activitySlot: slot(activity.start, activity.end),
    covers: activeCovers, keepPresent: Boolean(settings.masterTimeline),
  };

  // ラブリーの見送りと清掃も、代わりの人を入れた二人で分ける。
  const nurseryCovers = activeCovers.filter(c => c.classId === nursery), greeter = week.nurseryGreeter ?? null;
  const nurseryStaff = [...people.filter(p => !nurseryCovers.some(c => c.personId === p.id)), ...nurseryCovers.filter((c, i) => nurseryCovers.findIndex(x => x.personId === c.personId) === i).map(c => ({ id: c.personId, role: '教師', classId: nursery, attendance: '参加' }))];
  const draft = composeEventDraft({
    people, fixedDuties: master.fixedDuties, slots, standardRules: standardRules.map(r => ({ ...r })), cleanupTemplates, eventFacts: facts, classPlan, additionalTasks,
    nurseryChoice: { nurseryClassId: nursery, people: nurseryStaff, selectedGreeter: nurseryCovers.find(c => c.forId === greeter)?.personId ?? greeter, greeterTaskId: 'JOB019-N', cleanupTaskId: 'NURSERY-CLEAN', slotId: farewellSlot },
  });

  // 7. 番号だけの結果を、人が読める仕事の一覧にする（名前と場所は、この時点の写し）
  const overrides = week.placeOverrides ?? [];
  const workOf = (taskId, m) => `${taskId ?? `${m.target}@${m.groupId ?? 'group'}`}${m.cover ? `+${m.cover.forId}` : ''}`;
  const makeDuty = (taskId, personId, slotId, extra = {}) => {
    const m = { ...meta.get(taskId), ...extra }, own = personOf.get(personId), cover = m.cover ?? null, person = cover ? { ...own, classId: cover.classId } : own, baseTitle = m.title, win = windowByTask[taskId] ?? windowOf.get(slotId);
    let placeId = m.placeId, placeSource = null;
    if (!m.fixedPlace && m.segment && m.byProgramPlace) {
      const s = segmentOf.get(m.segment);
      placeId = person.classId === nursery && s?.nurseryPlaceId ? s.nurseryPlaceId : m.placeId;
      const o = overrides.find(x => x.target === m.target && x.segment === m.segment && x.classId === person.classId);
      if (o) { placeId = o.placeId; placeSource = 'person'; }
    }
    return {
      id: settings.masterTimeline ? [workOf(taskId, m),personId].join('|') : [taskId, personId, win.start ?? '-', win.end ?? '-'].join('|'), ...(settings.masterTimeline ? {workId:workOf(taskId, m)} : {}), target: m.target, title: cover ? `${baseTitle}（${master.classes.find(c => c.id === cover.classId)?.name ?? ''}・${personOf.get(cover.forId).name}の代わり）` : baseTitle, ...(cover ? { baseTitle, coverFor: cover.forId } : {}), kind: m.kind,
      personId, personName: person.name, role: person.role, classId: person.classId, className: master.classes.find(c => c.id === person.classId)?.name ?? null,
      start: win.start, end: win.end, segment: m.segment ?? null, timeSource: win.start || win.end ? m.timeSource ?? null : null, backstage: Boolean(m.backstage) || ['prep', 'teardown', 'support'].includes(m.kind),
      placeId: placeId ?? null, placeName: placeOf.get(placeId)?.name ?? null, placeSource, toPlaceId: m.toPlaceId ?? null, toPlaceName: placeOf.get(m.toPlaceId)?.name ?? null,
      cue: m.cue ?? '', note: m.note ?? '', items: m.items ?? [], origin: m.origin, status: m.status, groupId: m.groupId ?? null,
      ...(moreOf.get(m.target)?.mainPersonId === personId ? { main: true } : {}), ...(moreOf.get(m.target)?.roles?.some(r => r.personId === personId) ? { roleText: moreOf.get(m.target).roles.find(r => r.personId === personId).text } : {}),
    };
  };
  const nurseryTask = id => ['JOB019-N', 'NURSERY-CLEAN'].includes(id);
  const own = [...draft.assignments.standard.map(a => ({ taskId: a.templateId, personId: a.personId, slotId: a.slotId })), ...draft.assignments.additional.map(a => {
    const cover = nurseryTask(a.taskId) ? nurseryCovers.find(c => c.personId === a.personId) : null;
    return { taskId: a.taskId, personId: a.personId, slotId: a.slotId, ...(cover ? { cover } : {}) };
  })];
  // 教師が一人だけ残った時も、その人の決めてあった方（見送りか清掃）は消さない。
  const nurseryHere = nurseryStaff.filter(p => p.classId === nursery && p.role === '教師' && p.attendance === '参加');
  if (settings.masterTimeline && greeter && nurseryHere.length === 1 && personOf.get(nurseryHere[0].id).classId === nursery) own.push({ taskId: nurseryHere[0].id === greeter ? 'JOB019-N' : 'NURSERY-CLEAN', personId: nurseryHere[0].id, slotId: farewellSlot });
  const withCovers = settings.masterTimeline ? addCoverWork({ own, activeCovers, standardRules, additionalTasks, decidedTasks, personOf, meta, slots }) : own;
  const duties = [
    ...draft.assignments.classes.map(a => makeDuty(null, a.personId, a.slotId, { target: `ACT-${a.stage}-${a.duty}`, title: a.action, kind: a.stage, placeId: a.locationId, origin: 'week', status: 'confirmed', timeSource: 'week', cue: a.stage === 'transition' ? (settings.masterTimeline?.pattern==='festival'?'賛美①終了後':'報告が終わったら') : '', groupId: a.groupId, ...(settings.masterTimeline&&a.stage==='activity'?{note:jobOf.get('JOB018')?.note}: {}), ...(a.coverFor ? { cover: activeCovers.find(c => c.forId === a.coverFor) } : {}) }))
      .map(d => settings.masterTimeline ? d : ({ ...d, id: `${d.target}${d.id}` })),
    ...withCovers.map(a => makeDuty(a.taskId, a.personId, a.slotId, a.cover ? { cover: a.cover } : {})),
  ].sort((a, b) => orderOf(a) < orderOf(b) ? -1 : orderOf(a) > orderOf(b) ? 1 : a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : a.id < b.id ? -1 : 1);

  // 8. まだ人が決まっていない仕事には、候補と案を添える（案は割り当てではない）
  const load = [...duties];
  const open = undecided.map(({ id, win }) => {
    const m = meta.get(id);
    const present = people.filter(p => p.attendance === '参加');
    const pool = m.candidates ? m.candidates.map(c => present.find(p => p.id === c)).filter(Boolean) : m.rule.roles?.length ? present.filter(p => m.rule.roles.includes(p.role)) : m.rule.fixedDuty ? present.filter(p => master.fixedDuties.some(f => f.duty === m.rule.fixedDuty && f.personId === p.id)) : [];
    const free = pool.filter(p => !load.some(d => d.personId === p.id && windowsOverlap(d, win) && !(d.kind === 'teardown' && d.start === win.start && d.end === win.end)));
    const count = p => load.filter(d => d.personId === p.id && d.kind === 'teardown').length;
    const pick = m.kind === 'teardown' ? [...free].sort((a, b) => count(a) - count(b))[0] : free[0];
    if (pick) load.push({ personId: pick.id, start: win.start, end: win.end, kind: m.kind });
    return { target: m.target, title: m.title, start: win.start, end: win.end, ...(moreOf.has(m.target) ? { cue: m.cue, note: m.note } : {}), placeName: placeOf.get(m.placeId)?.name ?? null, toPlaceName: placeOf.get(m.toPlaceId)?.name ?? null, candidates: pool.map(p => ({ id: p.id, name: p.name })), suggestion: pick ? { id: pick.id, name: pick.name } : null };
  });

  const plan = {
    format: PLAN_FORMAT, formatVersion: PLAN_FORMAT_VERSION, status: 'draft',
    planId: week.planId, serviceDate: week.serviceDate, title: week.title ?? null, masterVersion: master.version,
    activity: activity ? { title: activity.title, start: activity.start, end: activity.end, transition, safety: activity.safety?.about ?? null } : null,
    program: segments.filter(s=>!s.milestone).map(s => ({ key: s.key, title: s.title, start: s.start, end: s.end, source: s.source, placeId: s.placeId, placeName: placeOf.get(s.placeId)?.name ?? null, nurseryPlaceId: s.nurseryPlaceId, nurseryPlaceName: placeOf.get(s.nurseryPlaceId)?.name ?? null, ...(settings.masterTimeline ? { startOrigin: s.startOrigin ?? 'master', autoStart: s.autoStart ?? null } : {}) })),
    ...(settings.masterTimeline ? {milestones:segments.filter(s=>s.milestone).map(s=>({key:s.key,title:s.title,start:s.start,end:s.end,parentKey:s.parentKey??null,source:s.source,placeId:s.placeId,nurseryPlaceId:s.nurseryPlaceId})),timelinePattern:settings.masterTimeline.pattern} : {}),
    people: people.map(({ id, name, role, classId, attendance }) => ({ id, name, role, classId, className: master.classes.find(c => c.id === classId)?.name ?? null, attendance })),
    ...(settings.masterTimeline ? { covers: covers.map(c => ({ ...c, forName: personOf.get(c.forId).name, personName: personOf.get(c.personId).name, className: master.classes.find(x => x.id === c.classId)?.name ?? null, active: activeCovers.includes(c) })) } : {}),
    duties, open,
    nurseryChoices: draft.alternatives.map(a => ({ greeterId: a.selectedGreeter, greeterName: personOf.get(a.selectedGreeter).name, cleanerName: personOf.get(a.assignments[1].personId).name })),
    nurseryAlternatives: draft.alternatives.map(a => a.assignments.map(x => makeDuty(x.taskId, x.personId, x.slotId))),
    items: [...used.values()].map(u => ({ ...u, returnPlaceName: placeOf.get(u.returnPlaceId)?.name ?? null })),
    preparations: buildPreparations({ week, master, settings, activity, personOf }),
  };
  if (settings.masterTimeline) plan.details = buildDetails({ week, plan, master });
  const granted = [];
  const issues = checkPlan({ confirmed, granted, plan, week, master, settings, draft, unspecified, dropped, weeklyAdditions, activity, awayDecided });
  // 人が認めていないAIの提案は、担当とは別の所に置く。担当の一覧だけを読む側に、案が混ざらないようにするため。
  plan.proposals = duties.filter(d => d.status === 'proposed');
  plan.duties = duties.filter(d => d.status !== 'proposed');
  const stops = i => !['info', 'warning'].includes(i.level); // 注意は見せ続けるが、止めない
  const canSubmitForReview = !issues.some(stops);
  const publishBlockers = [
    ...(settings.masterTimeline ? [{code:'trial-only',message:'共通マスター接続試作。公開機能には未接続です。'}] : []),
    ...(canSubmitForReview ? [] : [{ code: 'issues-remain', count: issues.filter(stops).length, message: '直すこと・決めることが残っています。' }]),
    ...[['provisional-duties', plan.duties.filter(d => d.status === 'provisional').length, '先生がまだ採用していない、仮の仕事があります。'],
      ['provisional-times', plan.program.filter(s => s.source === 'provisional').length + plan.duties.filter(d => d.timeSource === 'provisional').length, '先生がまだ採用していない、仮の時刻があります。'],
      ['proposals', plan.proposals.length, '人が認めていないAIの提案があります。']].filter(([, n]) => n).map(([code, count, message]) => ({ code, count, message })),
  ];
  // canSubmitForReview：組み立てと点検の上で残りがない。canPublish：それに加えて、仮のものが一つもない。
  return structuredClone({ status: 'draft', canSubmitForReview, canPublish: publishBlockers.length === 0, publishBlockers, plan, issues, granted });
}

// クラスごとに教師が受け持つ仕事。代わりの人は、自分のクラスの分とは別に、代わるクラスの分を持つ。
export const CLASS_WORK = ['TMP-CLASS-LEAD', 'JOB031'];
// 代わりに入る人へ、欠席の教師が教師として受け持つはずだった仕事を渡す。
// 楽器やメッセージのように、その人だから頼んだ仕事は渡さない（確認事項で人が選ぶ）。
function addCoverWork({ own, activeCovers, standardRules, additionalTasks, decidedTasks, personOf, meta, slots }) {
  let rows = [...own];
  const classOf = r => r.cover?.classId ?? personOf.get(r.personId).classId;
  const give = (cover, taskId, slotId) => {
    const perClass = CLASS_WORK.includes(meta.get(taskId).target), role = personOf.get(cover.personId).role;
    // 教師でない人が代わりに導く時は、名前だけの担当を、受け持つクラスの担当に置き換える。
    if (perClass && role !== '教師') rows = rows.filter(r => r.cover || r.taskId !== taskId || r.personId !== cover.personId);
    if (rows.some(r => r.personId === cover.personId && r.taskId === taskId && (!perClass || classOf(r) === cover.classId))) return;
    rows.push({ taskId, personId: cover.personId, slotId, cover });
  };
  for (const cover of activeCovers) {
    for (const r of standardRules) if (r.roles?.includes('教師')) give(cover, r.templateId, r.slot === null ? null : slots[r.slot]);
    for (const t of additionalTasks) if (t.roles?.includes('教師') && !t.selectedPersonIds && !t.excludeClassIds?.includes(cover.classId)) give(cover, t.id, t.slotId);
    for (const t of decidedTasks) {
      if (!CLASS_WORK.includes(t.target)) continue;
      const other = t.personIds.some(id => id !== cover.personId && personOf.get(id).attendance === '参加' && personOf.get(id).classId === cover.classId);
      if (t.personIds.includes(cover.forId) || (t.personIds.includes(cover.personId) && !other)) give(cover, t.id, t.slotId);
    }
    const move = additionalTasks.find(t => t.id === 'JOB030@move');
    if (move && own.some(r => r.taskId === move.id && personOf.get(r.personId).classId === cover.classId)) give(cover, move.id, null);
    // 同じクラスの補佐が導く時は、「支える」の代わりに「導く」を持つ。
    if (personOf.get(cover.personId).classId === cover.classId && rows.some(r => r.cover === cover && meta.get(r.taskId).target === 'TMP-CLASS-LEAD')) rows = rows.filter(r => r.personId !== cover.personId || meta.get(r.taskId).target !== 'TMP-CLASS-SUPPORT');
  }
  return rows;
}

function nurseryRoom(settings, segments) { return segments.find(s => s.nurseryPlaceId)?.nurseryPlaceId ?? null; }

function buildProgram({ master, week, settings, activity, adopted }) {
  const kind = activity ? 'activity' : 'ordinary', titles = master.programTitles[kind], issues = [];
  let segments = settings.programs[kind].map(s => ({ ...s, title: s.masterOrder ? titles[s.masterOrder - 1] : s.title,
    // 共通マスターの仕事に同じ時刻が書かれていれば、仮の時刻ではない。
    source: adopted.segments.includes(`${kind}:${s.key}`) || master.jobs.some(j => j.start === s.start && (j.end ?? null) === s.end && (settings.jobSegments[j.id]?.some(([a, b]) => a === s.key && b === s.key) || (s.key === 'farewell' && j.id === 'JOB019'))) ? 'master' : 'provisional' }));
  // 共通マスターの進行に項目が増減したら、仮の時刻を当てはめずに止める。
  if (!settings.masterTimeline && Math.max(...segments.map(s => s.masterOrder ?? 0)) !== titles.length) return { segments: [], issues: [describeMasterIssue({ code: 'master-program-changed', id: kind })] };
  if (activity) {
    const s = segments.find(x => x.key === 'activity');
    Object.assign(s, { title: activity.title, start: activity.start, end: activity.end, source: 'week', startOrigin: 'week' });
  }
  for (const c of week.programChanges ?? []) {
    if (c.op === 'remove') segments = segments.filter(s => s.key !== c.key);
    else if (c.op === 'set') {
      const s = segments.find(x => x.key === c.key);
      for (const k of ['title', 'start', 'end']) if (c[k] !== undefined) s[k] = c[k];
      s.source = 'week';
      // 人が決めた時刻と、「後ろもずらす」で動いた時刻を分けて持つ。
      if (c.start !== undefined) { s.startOrigin = c.autoStart ? 'auto' : 'week'; s.autoStart = c.autoStart ?? null; }
    } else {
      const i = segments.findIndex(x => x.key === c.after), base = segments[i];
      segments.splice(i + 1, 0, { key: c.key, title: c.title, start: c.start, end: c.end, sameDutyAs: c.sameDutyAs ?? null, placeId: base.placeId, nurseryPlaceId: base.nurseryPlaceId, masterOrder: null, source: 'week', startOrigin: 'week' });
    }
  }
  for (const d of week.programDetails ?? []) {
    const s = segments.find(x => x.key === d.key);
    if (s && d.placeId) s.placeId = d.placeId;
    if (s && d.nurseryPlaceId) s.nurseryPlaceId = d.nurseryPlaceId;
  }
  if (settings.masterTimeline) {
    const main=segments.filter(s=>!s.milestone);
    const explicit=new Set((week.programChanges??[]).filter(c=>c.op==='insert'||c.end!==undefined).map(c=>c.key));
    if(activity) explicit.add('activity');
    for(let i=0;i<main.length;i++){
      const s=main[i], next=main[i+1];
      if(!explicit.has(s.key)) s.end=next?.start??null;
      if(next && (s.start>=next.start || (s.end && s.end>next.start)))
        issues.push({level:'error',code:'following-start-conflict',segment:s.key,nextSegment:next.key,message:'後続の進行と重なります。後ろもずらしますか？'});
    }
  }
  return { segments, issues };
}

function buildPreparations({ week, master, settings, activity, personOf }) {
  const given = (week.preparations ?? []).map(p => ({ ...(p.id!==undefined?{id:p.id}:{}), ...(p.dueDate || p.dueTime || p.placeId || p.note ? { dueDate: p.dueDate ?? null, dueTime: p.dueTime ?? null, placeName: master.places.find(x => x.id === p.placeId)?.name ?? null, note: p.note ?? null } : {}),title: p.title, jobId: p.jobId ?? null, date: p.date ?? null, time: p.time ?? null, personIds: p.personIds ?? [], personNames: (p.personIds ?? []).map(id => personOf.get(id).name), ...(p.jobId ? { usualDay: master.jobs.find(j => j.id === p.jobId)?.cue ?? '' } : {}), origin: 'week' }));
  if (!activity) return given;
  const listed = new Set(given.map(p => p.jobId));
  return [...given, ...master.jobs.filter(j => settings.flyerJobs.includes(j.id) && !listed.has(j.id))
    .map(j => ({ title: j.title, jobId: j.id, date: null, time: j.start, usualDay: j.cue, personIds: [], personNames: [], origin: 'master' }))];
}

