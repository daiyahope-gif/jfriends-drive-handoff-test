// 奉仕者に見せる内容だけを、欄を一つずつ選んで写す。選んでいない欄は、後で計画に増えても写らない。
// 奉仕者が動くための業務の情報（始める合図、安全の注意、戻し方）は写す。
// 写さないもの：決めていないこと、候補、AIの提案、出欠の状態、配慮の確認、共通マスターの備考、仮設定や出どころの印。
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]));

export function publishedContent(plan) {
  return {
    title: plan.title ?? null,
    activity: plan.activity ? pick(plan.activity, ['title', 'start', 'end', 'safety']) : null,
    program: [...plan.program,...(plan.milestones??[])].sort((a,b)=>a.start.localeCompare(b.start)).map(s => ({...pick(s, ['key', 'title', 'start', 'end', 'placeName', 'nurseryPlaceName']),...(s.parentKey?{parentKey:s.parentKey}:{}),...(s.endKind?{endKind:s.endKind}:{})})),
    people: plan.people.filter(p => p.attendance === '参加').map(p => pick(p, ['id', 'name', 'role', 'classId', 'className'])),
    duties: plan.duties.map(d => ({ ...pick(d, ['id', 'target', 'title', 'kind', 'personId', 'start', 'end', 'segment', 'placeName', 'toPlaceName', 'cue', 'groupId']), backstage: d.backstage === true, items: [...(d.items ?? [])] })),
    items: plan.items.map(i => ({ ...pick(i, ['name', 'total', 'returnPlaceName', 'returnNote']), countUnknown: i.countUnknown === true, places: i.places.map(p => pick(p, ['placeName', 'count'])) })),
    preparations: plan.preparations.map(p => ({ ...pick(p, ['title', 'date', 'time']), personIds: [...p.personIds] })),
  };
}

const show = t => (t ? `${Number(t.slice(0, 2))}:${t.slice(3)}` : '');
export const showTime = w => (w.start && w.end ? `${show(w.start)}〜${show(w.end)}` : w.start ? `${show(w.start)}〜` : w.end ? `${show(w.end)}まで` : '時刻なし');
export const showPlace = d => (d.toPlaceName && d.toPlaceName !== d.placeName ? `${d.placeName ? `${d.placeName} → ` : ''}${d.toPlaceName}` : d.placeName ?? '');

const canonical = v => (Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v);
// 先生が確かめた内容と、公開する内容が同じかを見比べるための文字（保存した順番の違いには左右されない）。
export const contentText = content => JSON.stringify(canonical(content));

export const showDate = d => (d ? `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日` : '日付は未定');
export const showItem = i => `${i.name}${i.total ? ` ${i.total}` : ''}${i.countUnknown ? '（数の未記入あり）' : ''}、置く所：${i.places.filter(p => p.placeName || p.count).map(p => `${p.placeName ?? '場所は未記入'}${p.count ? ` ${p.count}` : ''}`).join('・') || '未記入'}、戻す所：${i.returnPlaceName ?? '未記入'}${i.returnNote ? `（${i.returnNote}）` : ''}`;
const showPrep = (p, people) => `「${p.title}」${showDate(p.date)}${p.time ? ` ${show(p.time)}` : ''}、担当：${p.personIds.map(id => people.get(id) ?? id).join('・') || '未定'}`;
const minus = (a, b) => { const rest = [...b]; return a.filter(x => { const i = rest.indexOf(x); if (i < 0) return true; rest.splice(i, 1); return false; }); };
const cue = d => (d.cue ? `・合図：${d.cue}` : '');

// 違いがすべて「その進行の項目の時刻が動いたこと」で説明できるか。
function onlyShifted(before, after, id) {
  const of = (c, segs) => c.duties.filter(d => d.personId === id).map(d => {
    const s = c.program.find(x => x.key === d.segment), follows = s && s.start === d.start && s.end === d.end && segs.program.some(x => x.key === d.segment);
    return JSON.stringify([d.target, d.title, showPlace(d), d.cue, d.items, follows ? `進行：${d.segment}` : showTime(d)]);
  }).sort().join();
  return of(before, after) === of(after, before);
}

// 公開する前に「だれの、何が変わるか」を先生に見せる。変わる所は、必ずどこかに一行は出す。
export function whatChanges(before, after) {
  if (!before) return null;
  const lines = [], shifted = [], text = d => `「${d.title}」${showTime(d)}${showPlace(d) ? `（${showPlace(d)}）` : ''}${cue(d)}${d.items.length ? `・物：${d.items.join('・')}` : ''}`;
  const people = new Map([...before.people, ...after.people].map(p => [p.id, p.name]));
  for (const [id, name] of people) {
    const old = before.people.find(p => p.id === id), now = after.people.find(p => p.id === id);
    if (old && !now) { lines.push({ who: name, gone: [], added: [], away: true }); continue; }
    const of = c => c.duties.filter(d => d.personId === id).map(text), gone = minus(of(before), of(after)), added = minus(of(after), of(before));
    if (old) { const as = p => [p.name, p.role, p.className].filter(Boolean).join('・'); if (as(old) !== as(now)) { gone.unshift(as(old)); added.unshift(as(now)); } }
    // 進行の時刻が動いただけで、仕事も場所も同じ人は、一人ずつ並べずに人数で知らせる。
    if (old && (gone.length || added.length) && onlyShifted(before, after, id) && !added.some(x => !x.startsWith('「'))) { shifted.push(name); continue; }
    if (gone.length || added.length || !old) lines.push({ who: name, gone, added, joined: !old });
  }
  const other = [], compare = (about, of, more = {}) => { const gone = minus(of(before), of(after)), added = minus(of(after), of(before)); if (gone.length || added.length) other.push({ about, gone, added, ...more }); };
  const doing = [...new Set(after.duties.filter(d => ['activity', 'transition'].includes(d.kind)).map(d => people.get(d.personId)))];
  compare('安全の注意', c => (c.activity?.safety ? [c.activity.safety] : []), { important: true, who: doing });
  compare('題名・活動', c => [c.title && `題名：${c.title}`, c.activity && `「${c.activity.title}」${showTime(c.activity)}`].filter(Boolean));
  compare('全体の流れ', c => c.program.map(s => `「${s.title}」${showTime(s)}（${[s.placeName, s.nurseryPlaceName && `ラブリーは${s.nurseryPlaceName}`].filter(Boolean).join('、')}）`));
  compare('事前の準備', c => c.preparations.map(p => showPrep(p, people)));
  compare('使う物', c => c.items.map(showItem));
  const none = contentText(before) === contentText(after);
  if (!none && !lines.length && !shifted.length && !other.length) other.push({ about: '細かな登録', gone: [], added: ['並び順か、画面に出ない番号が変わります。担当・時刻・場所・合図・安全・物・準備は同じです。'] });
  return { people: lines, shifted, other, none };
}

// はじめて公開する時に、短く確かめるための要点。
export function summary(content) {
  const at = k => content.program.find(s => s.key === k), first = content.program[0], end = at('farewell') ?? content.program.at(-1), worship = at('worship-1');
  return [`${show(first.start)} ${first.title}${worship ? ` → ${show(worship.start)} 礼拝` : ''} → ${show(end.start)} ${end.title}`, `参加 ${content.people.length}人・担当 ${content.duties.length}件`,
    ...(content.activity ? [`活動：${content.activity.title}（${showTime(content.activity)}）`] : []), ...(content.activity?.safety ? [`安全の注意：${content.activity.safety}`] : []),
    ...(content.preparations.length ? [`事前の準備：${content.preparations.length}件`] : [])];
}

