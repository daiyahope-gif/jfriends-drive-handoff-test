// 組み上がった一週分の計画を点検する。
//   error  … このままでは公開できない。直す。
//   decide … 正しいかどうかを機械では決められない。人が決める。
//   warning … 保存も公開も止めないが、続いている間はいつも見せる注意（基本より短い時間など）。
//   info   … 知っておくとよいこと。公開は止めない。
// 文は、開発を知らない人がそのまま読んで分かる言葉で書く。
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const show = t => (t ? `${Number(t.slice(0, 2))}:${t.slice(3)}` : '');
export const showWindow = w => (w.start && w.end ? `${show(w.start)}〜${show(w.end)}` : w.start ? `${show(w.start)}〜（終わり未定）` : w.end ? `${show(w.end)}まで` : '時刻なし');

// 実際の時刻で重なるか。片方しか時刻がない仕事は、分かる所だけで見る。
export function windowsOverlap(a, b) {
  if (!a.start || !b.start) return false;
  const s1 = mins(a.start), s2 = mins(b.start), e1 = a.end ? mins(a.end) : s1 + 1, e2 = b.end ? mins(b.end) : s2 + 1;
  return s1 < e2 && s2 < e1;
}

// 時刻が足りず、重なるとも重ならないとも言えない（始まりが分からない、終わりが分からないまま次が始まる）。
export function mayOverlap(a, b) {
  if (windowsOverlap(a, b)) return false;
  const openBefore = (x, y) => x.start ? !x.end && y.start >= x.start : !x.end || mins(x.end) > mins(y.start);
  if (a.start && b.start) return openBefore(a, b) || openBefore(b, a);
  if (!a.start && !b.start) return true;
  return a.start ? openBefore(b, a) : openBefore(a, b);
}

const INPUT_TEXT = {
  'input-date': '日付が正しくありません', 'input-not-sunday': '日曜日ではない日付です', 'input-wrong-format': '今週の内容の形が違います', 'input-wrong-version': '今週の内容の形の版が違います',
  'input-master-changed': 'この内容を作った後に、共通マスターが変わっています。今のマスターで確かめ直してください', 'input-unknown-field': '決めていない欄があります', 'input-duplicate': '同じものが二度入っています',
  'input-unknown-person': '登録されていない奉仕者です', 'input-unknown-class': '登録されていないクラスです', 'input-unknown-place': '登録されていない場所です', 'input-unknown-item': '登録されていない物品です', 'input-unknown-target': '登録されていない仕事です',
  'input-time': '時刻が正しくありません', 'input-time-order': '終わりの時刻が始まりより前です', 'input-program-required': 'この項目は外せません',
  'input-preparation-too-late': '準備の日付が、礼拝の日より後になっています', 'input-text': '名前や内容が空か、長すぎます（120文字まで）', 'input-program-key': '今週の進行にない項目です',
  'input-music': '楽器の「なし」と担当の指定が両方あります', 'input-cover': '代わりに入る人の指定が正しくありません', 'input-cover-not-away': '代わりの人を選べるのは、欠席にした教師だけです。先に欠席にしてください', 'input-cover-person': '代わりに入れるのは、教師・教師補佐・全体責任者です',
  'input-auto-start': '自動でずらした時刻の記録が正しくありません',
  'input-missing-reference': '手順・資料・配置・物が指している先が、今週の計画にありません。先に指している所を直してください', 'input-duty-time': '時刻をここで変えられるのは、片付け・清掃だけです', 'input-status': '担当の決まり方（確定・提案・未定）と担当者が合っていません',
};
const MASTER_TEXT = {
  'master-sheet-missing': '必要な表がありません', 'master-column-missing': '必要な列がありません', 'master-overlapping-history': '同じ人の、期間の重なる記録があります', 'master-condition-unknown': '知らない適用条件・発生条件です',
  'master-program-changed': 'マスターの進行の項目数が、用意した時刻と合いません', 'master-unknown-person': '登録されていない奉仕者の記録があります', 'master-id-duplicate': '同じ番号が二つあります', 'master-role-missing': '役割の記録がありません', 'master-role-unknown': '知らない役割です',
};
const rest = o => Object.entries(o).filter(([k]) => k !== 'code').map(([, v]) => (Array.isArray(v) ? v.join('・') : v)).filter(v => v !== undefined && v !== null).join(' ');
// 画面に出す短い理由（欄の内部の名前は付けない）。
export const inputReason = code => INPUT_TEXT[code] ?? MASTER_TEXT[code] ?? null;
export const describeInputError = e => ({ ...e, level: 'error', message: `今週の内容を直してください：${INPUT_TEXT[e.code] ?? '入力の形が違います'}（${rest(e)}）` });
export const describeMasterIssue = e => ({ ...e, level: 'error', message: `共通マスターを確かめてください：${MASTER_TEXT[e.code] ?? '読み取れない所があります'}（${rest(e)}）` });

// 先生の確認は、確かめた時の具体的な条件（人・仕事・時刻・場所など）を一つの文字にして覚える。
// 条件が一つでも変わると別の文字になるので、変わった時だけもう一度尋ねる。
const conditionOf = d => [d.target, d.title, d.start ?? '', d.end ?? '', d.placeId ?? '', d.toPlaceId ?? ''];
const keyOf = (kind, ...parts) => JSON.stringify([kind, ...parts]);

// confirmed を渡した時は、先生が画面で確かめたものだけを確認済みとする（AIの文にある「確認済み」は数えない）。
// 渡さない時は、今週の内容に書かれた確認をそのまま使う（組み立てだけを試す時）。
export function checkPlan({ plan, week, settings, master, draft, unspecified, dropped, weeklyAdditions, activity, confirmed = null, granted = [], awayDecided = [] }) {
  const accepted = (key, text) => { if (!confirmed?.includes(key)) return false; granted.push({ key, text }); return true; };
  const claimed = said => (confirmed && said ? 'AIの文には「確認済み」とありますが、先生が確かめるまで数えません。' : '');
  const issues = [];
  const add = (level, code, message, extra = {}) => issues.push({ level, code, message, ...extra });
  const { duties, people, open } = plan;
  const personOf = new Map(people.map(p => [p.id, p])), name = id => personOf.get(id)?.name ?? id;
  const present = people.filter(p => p.attendance === '参加');
  const decisionOf = new Map((week.decisions ?? []).map(d => [d.target, d]));
  const className = id => master.classes.find(c => c.id === id)?.name ?? id;

  const near = id => { const list = present.filter(p => p.classId === id); return list.length ? `同じクラスの奉仕者：${list.map(p => p.name).join('・')}。` : ''; };
  // 今週、その人が受け持つクラス（自分のクラスと、代わりに入るクラス）。
  const covers = (plan.covers ?? []).filter(c => c.active), covering = id => covers.filter(c => c.personId === id);
  const classesOf = p => [...new Set([p.classId, ...covering(p.id).map(c => c.classId)].filter(Boolean))], inClass = (p, id) => classesOf(p).includes(id);

  // その仕事の間、そのクラスに残れる人。クラスごとに見て、いると言い切れない人（ほかのクラスと兼ねる、時刻が決まらない仕事がある）は分ける。
  // 演奏の時刻は担当に書かれていないので、進行の賛美の時間で見る。始まりの分からない撤収は、見送りの後なので数えない。
  const PLAYING = ['TMP-PIANO', 'TMP-DRUM', 'TMP-GUITAR'], songs = plan.program.filter(s => ['worship-1', 'worship-2'].includes(s.key) && s.start);
  const friendsHere = { start: (plan.program.find(s => s.key === 'freeplay') ?? { start: '00:00' }).start, end: plan.program.find(s => s.key === 'farewell').start };
  const leaves = x => x.backstage || x.kind === 'lead' || PLAYING.includes(x.target);
  const watchers = (id, d) => {
    const free = [], unsure = [], gone = [], songTime = PLAYING.includes(d.target) && !d.start;
    const spans = songTime ? songs : [d];
    for (const p of present.filter(p => (songTime || p.id !== d.personId) && inClass(p, id))) {
      let away = null, open = null, later = null;
      for (const x of duties.filter(x => x.personId === p.id && leaves(x))) {
        const plays = PLAYING.includes(x.target) && !x.start;
        if (songTime && plays) { away = '演奏'; break; }
        if (!plays && !x.start && x.kind === 'teardown') continue;
        // 賛美の間だけ離れる人は、もっと長い仕事の間ずっといないわけではないので、「分からない」に置く。
        if (plays) { if (!d.start ? true : songs.some(s => windowsOverlap(s, d) || mayOverlap(s, d))) open ??= '賛美の演奏もある'; }
        else if (spans.some(s => s.start && windowsOverlap(x, s))) away ??= `「${x.title}」`;
        else if (!spans.length || spans.some(s => mayOverlap(x, s)) && (windowsOverlap(x, friendsHere) || mayOverlap(x, friendsHere))) {
          // 「〜の後」と決まっている仕事は、時刻を選べるので離れるとは見ない。ただし、あることは示す。
          if (!x.start && /後$/.test(x.cue ?? '')) later ??= x.title;
          else if (!d.start && !songTime) open ??= '時刻が未定';
          else open ??= `「${x.title}」の${x.start ? '終わりの' : ''}時刻が未定`;
        }
      }
      if (away) { gone.push({ id: p.id, name: p.name, why: away }); continue; }
      const why = classesOf(p).length > 1 ? 'ほかのクラスも受け持つ' : open;
      if (why) unsure.push({ id: p.id, name: p.name, why }); else free.push({ id: p.id, name: p.name, later });
    }
    return { id, free, unsure, gone };
  };
  const watchText = w => w.free.length ? `${className(w.id)}には${w.free.map(p => p.name + (p.later ? `（「${p.later}」の時刻は見守りと重ならないように調整）` : '')).join('・')}がいます。` : w.unsure.length ? `${className(w.id)}に残れるか分かりません（${w.unsure.map(p => `${p.name}：${p.why}`).join('、')}）。` : `${className(w.id)}を見守る人がいません${w.gone.length ? `（${w.gone.map(p => `${p.name}は${p.why}へ回る時間がある`).join('、')}）` : ''}。`;

  // ── 人 ──
  const unanswered = people.filter(p => p.attendance === '未回答');
  const helpers = unanswered.filter(p => p.role === 'お手伝いさん'), others = unanswered.filter(p => p.role !== 'お手伝いさん');
  if (others.length) add('decide', 'attendance-unanswered', `参加か欠席かがまだ分からない人がいます：${others.map(p => p.name).join('・')}。分かるまで担当を割り当てていません。`, { personIds: others.map(p => p.id) });
  if (helpers.length) add('info', 'helper-unanswered', `お手伝いさん（${helpers.map(p => p.name).join('・')}）は、参加と言われていないので数に入れていません。`, { personIds: helpers.map(p => p.id) });
  const idleHelpers = present.filter(p => p.role === 'お手伝いさん' && !duties.some(d => d.personId === p.id));
  if (idleHelpers.length) add('decide', 'helper-role-needed', `${idleHelpers.map(p => p.name).join('・')}が参加します。どこを手伝ってもらうかは、人が決めてください（自動では割り当てません）。`, { personIds: idleHelpers.map(p => p.id) });
  const supportKey = id => keyOf('support', id, ...[...new Set(duties.filter(d => d.personId === id).map(d => d.target))].sort());
  const support = (week.support ?? []).filter(s => (confirmed ? !accepted(supportKey(s.personId), `${name(s.personId)}の配慮を、本人と確かめた`) : !s.confirmed));
  if (support.length) add('decide', 'support-needs-confirmation', `配慮の確認が必要な人がいます：${support.map(s => name(s.personId)).join('・')}。内容は計画に書かず、本人と確かめてください。${claimed(support.some(s => s.confirmed))}`, { personIds: support.map(s => s.personId), confirm: support.map(s => ({ key: supportKey(s.personId), text: `${name(s.personId)}と確かめた` })) });

  // いつも決まった人がいる仕事で、その人が全員いない時
  for (const duty of new Set(master.fixedDuties.map(f => f.duty))) {
    const holders = master.fixedDuties.filter(f => f.duty === duty).map(f => f.personId);
    if (!holders.length || holders.some(id => personOf.get(id)?.attendance !== '欠席')) continue; // 未回答は、上でまとめて尋ねている
    const jobs = [...master.jobs.filter(j => j.mode === '固定担当' && j.target === duty).map(j => ({ id: j.id, title: j.title })), ...settings.weeklyAdditions.filter(j => j.fixedDuty === duty)];
    if (jobs.length && jobs.every(j => decisionOf.has(j.id)||week.music?.[j.id]==='none')) continue;
    const free = present.filter(p => ['スタッフ', '教師補佐'].includes(p.role));
    add('decide', 'fixed-duty-holder-away', `「${duty}」の担当（${holders.map(name).join('・')}）が欠席です。代わりの人か、なしで行うかを決めてください。候補：${free.map(p => p.name).join('・') || 'なし'}。`, { duty, candidates: free.map(p => p.id) });
  }

  // 欠席の教師と、代わりに入る人
  const needsCover = new Set();
  if (plan.covers) for (const t of people.filter(p => p.role === '教師' && p.classId && p.attendance === '欠席')) {
    const cover = plan.covers.find(c => c.forId === t.id);
    if (cover?.active) continue;
    needsCover.add(t.classId);
    if (cover) add('error', 'cover-person-away', `${t.name}（${className(t.classId)}）の代わりの${cover.personName}も、参加になっていません。代わりに入る人を選び直してください。`, { personId: t.id, coverFor: t.id });
    else add('decide', 'teacher-cover-needed', `${t.name}が欠席です。${className(t.classId)}の代わりに入る人を決めてください。${near(t.classId)}`, { personId: t.id, coverFor: t.id });
  }
  // 担任のいないクラス・大人が一人だけになるクラス
  const classesWithTeacher = new Set([...present.filter(p => p.role === '教師').map(p => p.classId), ...covers.map(c => c.classId)]);
  for (const c of master.classes) if (!classesWithTeacher.has(c.id) && !needsCover.has(c.id) && !unanswered.some(p => p.role === '教師' && p.classId === c.id)) {
    add('decide', 'class-without-teacher', `${c.name}に、参加と分かっている教師がいません。だれが受け持つかを決めてください。${near(c.id)}`, { classId: c.id });
  }
  if(settings.masterTimeline){
    // 分級の枠がある週は、一人いれば足りるのではなく、クラスごとに導く人がいるかを見る。提案はまだ数えない。
    if(plan.program.some(s=>s.key==='class')){
      const leads=duties.filter(d=>d.target==='TMP-CLASS-LEAD'&&d.status!=='proposed'&&(d.coverFor||['教師','教師補佐'].includes(d.role)));
      const without=master.classes.filter(c=>!leads.some(d=>d.classId===c.id));
      if(without.length){
        const near=present.filter(p=>['教師','教師補佐'].includes(p.role)&&without.some(c=>c.id===p.classId));
        add('decide','class-lead-missing',`分級を導く人が決まっていないクラスがあります：${without.map(c=>c.name).join('・')}。${near.length?`そのクラスの参加者：${near.map(p=>p.name).join('・')}。`:''}`,{target:'TMP-CLASS-LEAD',classIds:without.map(c=>c.id),candidates:near.map(p=>p.id)});
      }
    }
    for(const c of master.classes){
      const covered=duties.some(d=>d.target==='JOB031'&&d.classId===c.id&&d.status==='confirmed'&&(d.coverFor||['教師','教師補佐'].includes(d.role)));
      if(!covered){
        const candidates=present.filter(p=>p.classId===c.id&&['教師','教師補佐'].includes(p.role)).sort((a,b)=>Number(b.role==='教師補佐')-Number(a.role==='教師補佐'));
        add('decide','class-prayer-missing',c.name+'のメッセージのまとめ・祈りの担当を確認してください。',{classId:c.id,candidates:candidates.map(p=>p.id)});
      }
    }
    const nurseryPresent=present.some(p=>inClass(p,settings.nurseryClassId));
    if(nurseryPresent&&!duties.some(d=>d.target==='JOB030'&&d.toPlaceId)) add('decide','nursery-move-review','ラブリーの母子室への移動の合図・担当を確認してください。',{target:'JOB030'});
  }
  const music = duties.filter(d => PLAYING.includes(d.target));
  for (const id of new Set(music.flatMap(d => classesOf(personOf.get(d.personId))))) {
    // 演奏・裏方・前に立つ仕事を合わせて見る。時刻の重なりを「両方できる」と確かめても、この点検は残す。
    const { free, unsure, gone } = watchers(id, { target: 'TMP-PIANO' }), why = list => list.map(p => `${p.name}：${p.why}`).join('、');
    if (free.length) continue;
    const text = !unsure.length ? gone.every(p => p.why === '演奏') ? `${className(id)}のそばにいる人がいなくなります（${gone.map(p => p.name).join('・')}が演奏）。見守る人を決めてください。` : `${className(id)}のそばにいると言える人がいません（${why(gone)}）。見守る人を決めてください。`
      : unsure.every(p => p.why === 'ほかのクラスも受け持つ') && gone.every(p => p.why === '演奏') ? `${className(id)}のそばにいるのは、ほかのクラスも受け持つ${unsure.map(p => p.name).join('・')}だけです。見守れるかを確かめてください。`
      : `${className(id)}のそばに残れるか分かりません（${why([...unsure, ...gone])}）。見守れるかを確かめてください。`;
    add('decide', 'class-unattended-during-music', `賛美の演奏中、${text}`, { classId: id });
  }

  for (const a of awayDecided) add('error', 'assigned-person-away', `参加と分かっていない人（${a.personIds.map(name).join('・')}）に「${titleOf(a.target, week, master, settings)}」が割り当てられています。別の人にしてください。`, { target: a.target, personIds: a.personIds });

  // ── まだ決まっていない仕事 ──
  for (const o of open) add('decide', 'assignee-needed', `「${o.title}」（${showWindow(o)}）の担当を決めてください。${o.suggestion ? `案：${o.suggestion.name}。` : ''}${o.candidates.length ? `候補：${o.candidates.map(c => c.name).join('・')}。` : ''}`, { target: o.target, suggestion: o.suggestion?.id ?? null });
  const proposed = duties.filter(d => d.status === 'proposed');
  for (const target of new Set(proposed.map(d => d.target))) {
    const rows = proposed.filter(d => d.target === target);
    add('decide', 'proposal-needs-confirmation', `AIの提案です。「${rows[0].title}」を${rows.map(d => d.personName).join('・')}にお願いしてよいですか。`, { target });
  }
  const knownInDraft = new Set(['assignee-needs-confirmation', 'attendance-needs-confirmation', 'required-cleanup-unassigned', 'concurrent-assignment-needs-confirmation', 'unknown-condition', 'condition-needs-confirmation', 'missing-assignee']);
  const openTargets = new Set(open.map(o => o.target));
  for (const i of draft.issues) {
    if (i.code === 'nursery-duty-choice-required') add('decide', i.code, `ラブリーの教師（${i.candidateIds.map(name).join('・')}）のうち、どちらが見送り、どちらが母子室の清掃をするかを決めてください。`);
    else if (i.code === 'nursery-staffing-needs-review') add('decide', i.code, `ラブリーの教師が二人そろっていません（参加と分かっているのは${i.available}人）。見送りと母子室の清掃を、だれがするかを決めてください。`);
    else if (i.code === 'invalid-selected-person') {
      const ids = [...(week.decisions ?? []), ...(week.dayDuties ?? []).map(d => ({ ...d, target: d.id }))].find(d => i.taskId.split(/[#@]/)[0] === d.target)?.personIds ?? [];
      const away = ids.filter(id => personOf.get(id)?.attendance !== '参加');
      add('error', 'assigned-person-away', `参加と分かっていない人（${away.map(name).join('・')}）に「${titleOf(i.taskId, week, master, settings)}」が割り当てられています。別の人にしてください。`, { target: i.taskId, personIds: away });
    } else if (i.code === 'required-cleanup-unassigned' && !openTargets.has(i.templateId) && i.templateId !== 'RT-FAREWELL' && !issues.some(x => x.code === 'assigned-person-away' && x.target === i.templateId)) add('error', i.code, `片付け「${titleOf(i.templateId, week, master, settings)}」の担当がいません。`, { target: i.templateId });
    else if (i.code === 'missing-assignee' && !issues.some(x => x.code === 'fixed-duty-holder-away') && !others.length) add('decide', i.code, `「${titleOf(i.templateId, week, master, settings)}」をする人がいません。`, { target: i.templateId });
    else if (i.code === 'unassigned-class') add('error', i.code, `${name(i.personId)}のクラスの、活動の場所が決まっていません。`);
    else if (i.code === 'leader-or-location-required') add('decide', i.code, 'イベントに移る時に全体を見る人（全体責任者）と場所を決めてください。');
    else if (i.code === 'insufficient-support') add('decide', i.code, `活動の手が足りないグループがあります（${groupName(activity, i.groupId, className)}）。支える人を決めてください。`, { groupId: i.groupId });
    else if (i.code === 'missing-class-teacher') add('decide', i.code, `活動のグループ（${groupName(activity, i.groupId, className)}）に、教師のそろわないクラスがあります${i.classIds ? `（${i.classIds.map(className).join('・')}）。ほかの人の担当は、そのまま残しています。` : '。このグループの担当は、まだ割り当てていません。'}`, { groupId: i.groupId });
    else if (i.code === 'paired-teacher-division-required') add('decide', i.code, i.teachers === 1 ? `${groupName(activity, i.groupId, className)}の準備と見守りは教師二人で分けますが、今は一人だけです。もう一人を決めてください。` : `${groupName(activity, i.groupId, className)}の教師二人の、準備と見守りの分担を決めてください。`, { groupId: i.groupId });
    else if (i.code === 'invalid-extra-support') add('error', i.code, `${name(i.personId)}は、その活動グループの手伝いに入れません（欠席、役割、または別のクラスの所属）。`);
    else if (i.code === 'missing-location') add('error', i.code, `活動グループ（${groupName(activity, i.groupId, className)}）の場所が決まっていません。`);
    else if (i.code === 'missing-action') { if (!issues.some(x => x.code === i.code)) add('decide', i.code, '活動中に何をするかが、書かれていない担当があります。'); }
    else if (!knownInDraft.has(i.code)) add('error', i.code, `組み立ての部品が問題を返しました（${rest(i)}）。`);
  }

  // ── 時刻の重なり ──
  const saidPair = (p, a, b) => (week.compatible ?? []).some(c => c.personId === p && c.targets.includes(a.target) && c.targets.includes(b.target));
  const pairKey = (p, a, b) => keyOf('together', p, ...[conditionOf(a), conditionOf(b)].map(c => JSON.stringify(c)).sort());
  const pairText = (a, b) => `「${a.title}」${showWindow(a)}と「${b.title}」${showWindow(b)}`;
  const confirmedPair = (p, a, b) => (confirmed ? accepted(pairKey(p, a, b), `${name(p)}は、${pairText(a, b)}を両方できる`) : saidPair(p, a, b));
  const isClassWork = d => ['TMP-CLASS-LEAD', 'TMP-CLASS-SUPPORT', 'JOB031'].includes(d.target) || (d.target.startsWith('ACT-') && d.groupId);
  const sequential = new Set(['prep', 'teardown']);
  for (const p of present) {
    const mine = duties.filter(d => d.personId === p.id);
    const found = [], both = [];
    // 終わりが未定でも、同じクラスの次の仕事が始まれば終わっている（クラスがそこへ移るため）。
    const until = d => d.end || !d.start ? d : { ...d, end: mine.filter(x => x.classId === d.classId && isClassWork(x) && x.start > d.start).map(x => x.start).sort()[0] ?? null };
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      const a = mine[i], b = mine[j];
      const twoClasses = (a.coverFor || b.coverFor) && a.classId && b.classId && a.classId !== b.classId && isClassWork(a) && isClassWork(b);
      if (!windowsOverlap(a, b) && !(twoClasses && mayOverlap(until(a), until(b)))) continue;
      if (settings.masterTimeline?.pattern==='ordinary' && [a.target,b.target].includes('JOB031') && [a.target,b.target].includes('TMP-CLASS-LEAD') && a.classId===b.classId) continue; // まとめ・祈りは分級の内側の牧会業務
      if ((a.kind === 'transition' && b.kind === 'activity') || (a.kind === 'activity' && b.kind === 'transition')) continue; // 移動の時間は、下でまとめて見る
      // 兼務（自分のクラスと代わるクラスを持つこと）は、代わりの人を選んだ時に先生が決めている。同じ場所なら尋ね直さない。
      // 同じ時間に場所が分かれる時と、場所か時刻が未定で分からない時だけ、仕事ごとではなく一度で尋ねる。見守りの点検は、兼務でも別に続ける。
if (twoClasses) { if (!a.placeId || !b.placeId || a.placeId !== b.placeId) both.push(a, b); continue; }
      if (sequential.has(a.kind) && a.kind === b.kind) {
        // 同じ時間枠の準備・片付けは、順番にできれば重なりとしない（共通マスター JOB022）。
        if ((a.start === b.start && a.end === b.end) || confirmedPair(p.id, a, b)) continue;
        found.push([a, b, 'teardown-windows-overlap']);
      } else if (!confirmedPair(p.id, a, b)) found.push([a, b, 'time-overlap']);
    }
    if (both.length) {
      const list = [...new Map(both.map(d => [d.id, d])).values()], classes = classesOf(p).filter(id => list.some(d => d.classId === id)).map(className), sure = both.some((a, k) => k % 2 === 0 && a.placeId && both[k + 1].placeId && windowsOverlap(a, both[k + 1])), text = sure ? `${classes.join('と')}の場所が分かれる時間は、一人で両方にはいられないと分かった上で兼務する` : `${classes.join('と')}の場所か時刻がまだ決まっていないと分かっている（決まったら、見守りを確かめ直す）`;
      const key = keyOf('cover', p.id, ...list.map(d => JSON.stringify([d.classId, ...conditionOf(d)])).sort(), ...(sure ? [] : ['unknown']));
      if (!(confirmed && accepted(key, `${p.name}が${text}`))) add('decide', 'cover-two-classes', (at => sure ? `${p.name}は${classes.join('と')}を兼務しますが、同じ時間に場所が分かれます（${at}）。どう見守るかを決めるか、別の人にしてください。`
        : `${p.name}が兼務する${classes.join('と')}の、場所か時刻が決まっていません（${at}）。同じ所で見られるかを確かめてください。`)([...new Set(list.map(d => `${showWindow(d)} ${d.className}は${d.placeName ?? '場所未定'}`))].join('、')), { personId: p.id, confirm: [{ key, text }] });
    }
    for (const code of ['teardown-windows-overlap', 'time-overlap']) {
      const pairs = found.filter(f => f[2] === code);
      if (!pairs.length) continue;
      const involved = [...new Map(pairs.flatMap(([a, b]) => [a, b]).map(d => [d.id, d])).values()];
      const list = involved.map(d => `「${d.title}」${showWindow(d)}`).join('、');
      add('decide', code, code === 'time-overlap' ? `${p.name}の担当の時刻が重なっています：${list}。両方できるか、どちらかを別の人にするかを決めてください。${claimed(pairs.some(([a, b]) => saidPair(p.id, a, b)))}`
        : `${p.name}の片付けの時間が重なっています：${list}。先の仕事が終わってから次に移れるかを確かめてください。${claimed(pairs.some(([a, b]) => saidPair(p.id, a, b)))}`, { personId: p.id, targets: involved.map(d => d.target), confirm: pairs.map(([a, b]) => ({ key: pairKey(p.id, a, b), text: `${pairText(a, b)}は両方できる` })) });
    }
    const windows = new Map();
    for (const d of mine.filter(d => sequential.has(d.kind) && d.start && d.end)) windows.set(`${d.start}-${d.end}`, [...(windows.get(`${d.start}-${d.end}`) ?? []), d]);
    for (const rows of windows.values()) if (rows.length > settings.maximumTasksInOneWindow) add('decide', 'too-many-in-one-window', `${p.name}に、${showWindow(rows[0])}の仕事が${rows.length}つあります。間に合うかを確かめてください。`, { personId: p.id });
  }

  // 教師が、お友だちと過ごす時間（受付から見送りまで）に裏方へ回っていないか。
  // だれが決めた担当かによらず見る。時刻の両立が確認されていても、この確認は省かない。
  const closing = plan.program.find(s => s.key === 'farewell').start;
  const friendTime = { start: (plan.program.find(s => s.key === 'freeplay') ?? plan.program.find(s => s.key === 'countdown') ?? { start: closing }).start, end: settings.handover };
  for (const d of duties) {
    const stand = covering(d.personId)[0], as = stand ? `${stand.forName}の代わり` : '教師';
    if ((d.role !== '教師' && !stand) || !d.backstage || d.target === 'NURSERY-CLEAN') continue;
    const inFriendTime = d.start ? windowsOverlap(d, friendTime) : d.end ? d.end > friendTime.start : true; // 時刻のない裏方も尋ねる
    if (!inFriendTime) continue;
    const classes = classesOf(personOf.get(d.personId)), seen = classes.map(id => watchers(id, d)), beside = d.start ? [...new Set(duties.filter(x => x.groupId && x.personId !== d.personId && ['transition', 'activity'].includes(x.kind) && !x.backstage && windowsOverlap(x, d) && plan.activity && classes.some(c => activity.groups.find(g => g.id === x.groupId)?.classIds.includes(c)) && !classes.includes(x.classId)).map(x => x.personName))] : [];
    // 残る人が変われば、前に認めた印はそのまま使わず、もう一度尋ねる。
    const said = (week.teacherExceptions ?? []).some(e => e.personId === d.personId && e.target === d.target), key = keyOf('teacher', d.personId, ...conditionOf(d), ...seen.map(w => JSON.stringify([w.id, w.free.map(p => p.id + (p.later ?? '')).sort(), [...w.unsure, ...w.gone].map(p => p.id + p.why).sort()])));
    if (confirmed ? accepted(key, `${d.personName}（${as}）が「${d.title}」（${showWindow(d)}）へ回ることを、今週だけ認めた`) : said) continue;
    add('decide', 'teacher-away-from-friends', `${d.personName}（${as}）が、お友だちと過ごす時間に裏方の仕事「${d.title}」（${showWindow(d)}）へ回っています。その間、${seen.length ? seen.map(watchText).join('') : 'クラスを見守る人がいません。'}${beside.length ? `（同じ活動グループには${beside.join('・')}がいますが、自分のクラスを受け持っています。）` : ''}別の人に替えるか、この週だけの例外として認めるかを決めてください。${claimed(said)}`, { personId: d.personId, target: d.target, confirm: [{ key, text: '今週だけ、この時刻と場所で認める' }] });
  }
  // 前に立つ仕事（司会・メッセージ）の間、クラスを見る大人が残るか
  for (const d of duties.filter(d => d.kind === 'lead')) for (const id of d.coverFor ? [d.classId] : classesOf(personOf.get(d.personId))) {
    const w = watchers(id, d);
    if (!w.free.length) add('decide', 'class-unattended-during-lead', `${d.personName}が「${d.title}」（${showWindow(d)}）をする間、${watchText(w)}見守る人を決めてください。`, { classId: id, target: d.target, personId: d.personId });
  }

  // ── 進行 ──
  const segs = plan.program;
  // 今週の指定と、もとの時刻を合わせた後の時刻で確かめる（片方だけ変えると逆になることがある）。
  for (const s of segs) if (s.end && s.start >= s.end) add('error', 'time-order', `進行の「${s.title}」が、始まり${show(s.start)}・終わり${show(s.end)}になっています。時刻を直してください。`, { segment: s.key });
  for (const d of duties) if (d.start && d.end && d.start >= d.end && !segs.some(s => s.key === d.segment && s.start === d.start && s.end === d.end)) add('error', 'time-order', `${d.personName}の「${d.title}」が、始まり${show(d.start)}・終わり${show(d.end)}になっています。時刻を直してください。`, { target: d.target });
  for (const o of open) if (o.start && o.end && o.start >= o.end) add('error', 'time-order', `「${o.title}」が、始まり${show(o.start)}・終わり${show(o.end)}になっています。時刻を直してください。`, { target: o.target });
  if (settings.masterTimeline) checkBaseTimes({ plan, base: settings.masterTimeline, add });
  const lost = dropped.filter(d => decisionOf.has(d.target)), gone = dropped.filter(d => !decisionOf.has(d.target));
  if (lost.length) add('decide', 'decided-duty-dropped', `進行の項目を外したので、担当を決めてあった${lost.map(d => `「${d.title}」`).join('')}が計画に入っていません。このままでよいかを決めてください。`, { targets: lost.map(d => d.target) });
  if (gone.length) add('info', 'duty-dropped', `進行の項目を外したので、${gone.map(d => `「${d.title}」`).join('')}は今週はありません。`, { targets: gone.map(d => d.target) });
  for (let i = 1; i < segs.length; i++) {
    if (segs[i - 1].end && segs[i].start < segs[i - 1].end) add('error', 'program-overlap', `進行の「${segs[i - 1].title}」と「${segs[i].title}」の時刻が重なっています。`);
    else if (segs[i - 1].end && segs[i].start > segs[i - 1].end && !(segs[i].key === 'activity' && plan.activity.transition.end)) add('info', 'program-gap', `進行の「${segs[i - 1].title}」と「${segs[i].title}」の間が空いています（${show(segs[i - 1].end)}〜${show(segs[i].start)}）。`);
  }
  for (const s of [...segs,...(plan.milestones??[]).filter(x=>x.key==='prayer')]) {
    const need = settings.segmentNeeds[s.key];
    if (need) {
      if (openTargets.has(need) || duties.some(d => d.target === need)) continue;
      if (weeklyAdditions === 'all' && draft.issues.some(i => i.templateId === need || i.taskId === need)) continue;
      add('decide', 'segment-duty-missing', `進行の「${s.title}」（${showWindow(s)}）に、「${settings.weeklyAdditions.find(j => j.id === need)?.title ?? master.jobs.find(j=>j.id===need)?.title ?? need}」の担当がありません。`, { segment: s.key });
    } else if (s.key !== 'farewell' && !duties.some(d => windowsOverlap(d, s))) add('decide', 'segment-duty-missing', `進行の「${s.title}」（${showWindow(s)}）に、担当がありません。`, { segment: s.key });
  }
  const wrongPlace = duties.filter(d => d.placeSource === 'person' && d.segment).filter(d => {
    const s = [...segs,...(plan.milestones??[])].find(x => x.key === d.segment), expected = d.classId === settings.nurseryClassId && s?.nurseryPlaceId ? s.nurseryPlaceId : s?.placeId;
    return expected !== d.placeId;
  });
  if (wrongPlace.length) add('decide', 'place-differs-from-program', `${wrongPlace.map(d => d.personName).join('・')}の「${wrongPlace[0].title}」（${showWindow(wrongPlace[0])}）の場所は${wrongPlace[0].placeName}ですが、進行では${segs.find(s => s.key === wrongPlace[0].segment).placeName}です。どちらかに合わせてください。`, { personIds: wrongPlace.map(d => d.personId) });

  // ── イベント ──
  if (activity) {
    const t = plan.activity.transition;
    if (t.start >= activity.start || (t.end && t.end > activity.start)) add('decide', 'transition-without-time', `「${activity.title}」に移る時間（机を出す・集まる）が取られていません。移動も活動も${show(activity.start)}に始まることになっています。何分取るかを決めてください。`);
    const report = segs.find(s => s.key === (settings.masterTimeline?.pattern==='festival'?'worship-1':'report'));
    if (report?.end && t.start < report.end) add('error', 'transition-before-report-ends', '報告が終わる前に、イベントへの移動が始まることになっています。');
    const about = activity.safety?.about?.trim() ?? '';
    // 安全の確認は、確かめた内容・時刻・場所・使う物と結びつく。
    const safetyKey = text => keyOf('safety', activity.title, activity.start, activity.end, text, ...activity.groups.map(g => `${g.classIds.join('+')}@${g.locationId ?? ''}`).sort(), '物', ...plan.items.map(i => `${i.name}:${i.total}`).sort());
    if (confirmed) {
      if (!about || !accepted(safetyKey(about), `「${activity.title}」の安全：${about}`)) add('decide', about ? 'safety-unconfirmed' : 'safety-not-stated', about ? `「${activity.title}」の安全について、次の内容を確かめてください：${about}。${claimed(activity.safety.confirmed)}` : `「${activity.title}」の安全について、何に気をつけるか（やけど・刃物・においや食べ物など）が書かれていません。`, { about, safety: true, ...(about ? { confirm: [{ key: safetyKey(about), text: 'この内容を確かめた' }] } : {}) });
    } else if (!activity.safety) add('decide', 'safety-not-stated', `「${activity.title}」の安全の確認（やけど・刃物・においや食べ物など）が済んでいるか、書かれていません。`);
    else if (!activity.safety.confirmed) add('decide', 'safety-unconfirmed', `安全の確認がまだです：${activity.safety.about ?? activity.title}。`);
    if (unspecified.length) add('decide', 'items-not-stated', `使うかどうかが書かれていない物・清掃があります：${[...new Set(unspecified)].join('・')}。使わなければ「ほかは使わない」と教えてください。`);
  }

  // ── 事前の準備（週の種類によらず見る）──
  const missing = plan.preparations.filter(p => !p.personIds.length || !p.date);
  if (missing.length) add('decide', 'preparation-incomplete', `事前の準備で、担当か日付が決まっていないものが${missing.length}件あります：${missing.slice(0, 3).map(p => `「${p.title}」`).join('')}${missing.length > 3 ? 'など' : ''}。`, { count: missing.length });

  // ── 詳しい指定（手順・役割・主担当）に名前がある人 ──
  if (plan.details) {
    const away = id => personOf.get(id)?.attendance !== '参加', said = [];
    for (const s of plan.details.steps) said.push(...s.personIds.filter(away).map(id => [id, `手順「${s.text.slice(0, 20)}」`]));
    for (const d of plan.details.duties) {
      const now = duties.filter(x => x.target === d.target), named = [...new Set([d.mainPersonId, ...d.roles.map(r => r.personId)].filter(Boolean))], title = d.title;
      said.push(...named.filter(away).map(id => [id, `「${title}」の役割`]));
      const outside = named.filter(id => !away(id) && !now.some(x => x.personId === id));
      if (outside.length) add('decide', 'role-person-not-assigned', `「${title}」の主担当・役割に${outside.map(name).join('・')}の名前がありますが、この仕事の担当に入っていません。担当に加えるか、役割を直してください。`, { target: d.target, personIds: outside });
    }
    for (const p of plan.preparations) said.push(...p.personIds.filter(id => personOf.get(id)?.attendance === '欠席').map(id => [id, `準備「${p.title}」`]));
    for (const id of new Set(said.map(x => x[0]))) add('decide', 'detail-person-away', `${name(id)}は参加と分かっていませんが、${said.filter(x => x[0] === id).map(x => x[1]).join('、')}に名前があります。だれがするかを確かめてください。`, { personId: id });
  }

  // ── 物と片付け ──
  for (const it of plan.items) {
    const limit = it.itemId ? week.available?.[it.itemId] : undefined;
    if (limit !== undefined && it.total > limit) add('error', 'more-than-available', `${it.name}を${it.total}使う計画ですが、用意できるのは${limit}です。`);
    if (it.rows?.some(r => r.status === 'missing')) add('decide', 'item-missing', `${it.name}が「足りない」になっています。用意の仕方を決めてください。`);
    const handled = it.itemId && settings.itemsLeftInPlace.includes(it.itemId);
    const tidy = [...duties, ...open].some(d => d.target === settings.packTemplateId && d.title.includes(it.name)) || duties.some(d => d.kind === 'teardown' && d.items.includes(it.name))
      || open.some(o => master.teardown.some(t => t.id === o.target && ((it.itemId && t.itemId === it.itemId) || (settings.teardownItems[t.id] ?? []).includes(it.itemId))));
    const ownReturn = it.rows?.length && it.rows.every(r => r.refs.some(f => f.type === 'duty' && [...duties, ...open].some(d => d.target === f.id && d.kind === 'teardown')));
    if (!handled && !tidy && !ownReturn && !issues.some(i => i.code === 'assigned-person-away')) add('error', 'item-without-teardown', `${it.name}を使いますが、片付ける仕事がありません。`);
    const collected = Object.entries(settings.teardownItems).some(([, ids]) => ids.includes(it.itemId));
    if (!it.returnPlaceId && !collected) add('decide', 'item-return-place-missing', `${it.name}を戻す場所が決まっていません。`);
  }
  const at = id => duties.filter(d => d.target === id);
  settings.teardownOrder.forEach((group, i) => settings.teardownOrder.slice(i + 1).flat().forEach(later => group.forEach(earlier => {
    for (const a of at(earlier)) for (const b of at(later)) if (a.start && b.end && b.end <= a.start) {
      if (!issues.some(x => x.code === 'teardown-order' && x.earlier === earlier && x.later === later)) add('error', 'teardown-order', `片付けの順番が逆です。「${a.title}」（${showWindow(a)}）が終わる前に「${b.title}」（${showWindow(b)}）が終わることになっています。`, { earlier, later });
    }
  })));
  const late = duties.filter(d => ((d.end && d.end > settings.handover) || (!d.end && d.start && d.start >= settings.handover)));
  if (late.length) add('error', 'after-handover', `${show(settings.handover)}の会堂の引き渡しに間に合わない仕事があります：${[...new Set(late.map(d => `「${d.title}」${showWindow(d)}`))].join('、')}。`);
  if (closing >= settings.handover) add('error', 'closing-after-handover', `解散が${show(closing)}で、${show(settings.handover)}の引き渡しまでに片付ける時間がありません。`);
  if (activity && activity.end > closing) add('error', 'activity-past-closing', `「${activity.title}」が、解散の${show(closing)}より後まで続くことになっています。`);

  // 担当が、共通マスターのいつもの決まりと違う時は、そのことだけを知らせる
  const differs = [];
  for (const d of week.decisions ?? []) {
    const job = master.jobs.find(j => j.id === d.target), tpl = master.teardown.find(t => t.id === d.target);
    if (!job && !tpl) continue;
    const roles = tpl ? tpl.roles : job.mode === '役割別' ? job.target.split('・') : null;
    const usual = roles ? present.filter(p => roles.includes(p.role)) : master.fixedDuties.filter(f => f.duty === job.target).map(f => personOf.get(f.personId)).filter(Boolean);
    const outside = d.personIds.filter(id => !usual.some(p => p.id === id));
    const narrowed = !tpl && !outside.length && d.personIds.length < usual.length;
    if (outside.length || narrowed) differs.push(`「${job?.title ?? tpl.title}」は${d.personIds.map(name).join('・')}（いつもの決まりは${roles ? roles.join('・') : job.target}）`);
  }
  if (differs.length) add('info', 'differs-from-master', `この日だけの指定で、いつもの決まりと違う担当があります。${differs.join('、')}。`);
  const rank = { error: 0, decide: 1, warning: 2, info: 3 };
  return issues.sort((a, b) => rank[a.level] - rank[b.level]);
}

// 基本タイムラインの時間と比べる。変更した時だけでなく、保存した後も、直るまで出し続ける。
//   一般の進行        … 基本の半分以下（暫定の基準）
//   分級・まとめ・祈り … 少しでも短い時
// 通常週の祈りのように分級の中にあるものや、合図には、もともと長さがない。長さを作って比べない。
export const FRIEND_SLOTS = ['class', 'prayer'];
export const slotMinutes = s => (s?.start && s?.end ? mins(s.end) - mins(s.start) : null);
function checkBaseTimes({ plan, base, add }) {
  for (const s of plan.program) {
    const usual = base.slotMinutes?.[s.key], now = slotMinutes(s), friends = FRIEND_SLOTS.includes(s.key);
    if (!usual || now === null || now <= 0 || now >= usual || !(friends || now <= usual / 2)) continue;
    add('warning', 'shortened-program-slot', `「${s.title}」の時間が、基本の${usual}分から${now}分に短くなっています。${friends ? 'お友だちと過ごす時間です。この時間でよいか確かめてください。' : '実施できるか確かめてください。'}`, { segment: s.key, usual, now });
  }
  const cue = (plan.milestones ?? []).find(m => m.key === 'closing-cue'), end = plan.program.find(s => s.key === 'farewell');
  if (!cue?.start) return;
  const prayer = [...plan.program, ...plan.milestones].find(s => s.key === 'prayer');
  const late = [...plan.program.filter(s => ['class', 'activity'].includes(s.key)), ...(prayer && !prayer.parentKey ? [prayer] : [])].filter(s => s.start > cue.start);
  for (const s of late) add('error', 'starts-after-closing-cue', `「${s.title}」${prayer?.parentKey === s.key ? 'とその中のまとめ・祈り' : ''}が${show(s.start)}に始まり、${show(cue.start)}の「${cue.title}」より後になっています。時刻を直してください。`, { segment: s.key });
  if (!end?.start || !base.cueMinutes) return;
  const gap = mins(end.start) - mins(cue.start);
  if (gap <= 0) add('error', 'closing-cue-mismatch', `「${cue.title}」が${show(cue.start)}で、解散の${show(end.start)}より前になっていません。声かけの時刻を合わせてください。`, { segment: cue.key });
  else if (gap !== base.cueMinutes) add('warning', 'closing-cue-mismatch', `「${cue.title}」が${show(cue.start)}で、解散（${show(end.start)}）の${gap}分前になっています。${base.cueMinutes}分前に合わせるか確かめてください。`, { segment: cue.key });
}

const groupName = (activity, id, className) => activity?.groups.find(g => g.id === id)?.classIds.map(className).join('・') ?? id;
function titleOf(id, week, master, settings) {
  const key = id.split(/[#@]/)[0];
  return master.jobs.find(j => j.id === key)?.title ?? master.teardown.find(t => t.id === key)?.title ?? settings.weeklyAdditions.find(j => j.id === key)?.title ?? week.dayDuties?.find(d => d.id === key)?.title ?? key;
}

