// Read-only adapter for the approved master sheet. No network or persistence.
import { contentVersion, readMaster } from './master.mjs';

export const TIMELINE_SHEET = '13_基本タイムライン';
export const PATTERNS = Object.freeze({ ordinary: 'イベントなし', shortGame: 'イベントあり・ゲーム短縮', noGame: 'イベントあり・ゲームなし', festival: '祭り・イベント先行' });
const required = ['進行ID','内容','共通時刻', ...Object.values(PATTERNS)];
const ids = ['prep','meeting','freeplay','countdown','worship-1','game','worship-2','verse','message','offering','report','activity','class','closing-cue','prayer','farewell','handover'];
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const clean = v => String(v ?? '').trim();
const fail = message => { throw new Error(`基本タイムライン: ${message}`); };

export function readTimeline(table) {
  if (!Array.isArray(table) || !table.length || !Array.isArray(table[0])) fail('シートなし');
  const header = table[0].map(clean);
  for (const key of required) if (header.filter(c => c === key).length !== 1) fail(`列の不足または重複: ${key}`);
  const rows = new Map();
  for (const row of table.slice(1)) {
    if (!Array.isArray(row)) fail('行形式が不正');
    if (!row.some(v => clean(v))) continue;
    const r = Object.fromEntries(required.map(c => [c, clean(row[header.indexOf(c)])]));
    const id = r['進行ID'];
    if (!ids.includes(id) || rows.has(id)) fail(`進行IDが不明または重複: ${id}`);
    if (!r['内容']) fail(`${id}: 内容なし`);
    for (const col of required.slice(2)) if (r[col] && r[col] !== '対象外' && !time.test(r[col])) fail(`${id}: ${col}の時刻が不正`);
    rows.set(id,r);
  }
  for (const id of ids) if (!rows.has(id)) fail(`必須行なし: ${id}`);
  const normalized = ids.map(id => rows.get(id));
  // Validate all four patterns, not just today's choice.
  for (const pattern of Object.keys(PATTERNS)) buildTimeline(normalized, pattern);
  return normalized;
}

export function buildTimeline(rows, pattern) {
  if (!Object.hasOwn(PATTERNS,pattern)) fail('パターンを指定してください');
  const entries = rows.map(row => {
    const value = row[PATTERNS[pattern]] || row['共通時刻'];
    if (!value) fail(`${row['進行ID']}: ${PATTERNS[pattern]}の時刻が未登録`);
    return { key: row['進行ID'], title: row['内容'], start: value, origin: 'master' };
  });
  const included = entries.filter(x => x.start !== '対象外');
  const byId = new Map(included.map(x => [x.key,x]));
  for(const id of ids.filter(x => !['game','activity','class'].includes(x))) if(!byId.has(id)) fail(`${id}: 必須進行が対象外`);
  const expected = {game: ['ordinary','shortGame'].includes(pattern), activity: pattern !== 'ordinary', class: ['ordinary','festival'].includes(pattern)};
  for (const [key,present] of Object.entries(expected)) if(byId.has(key) !== present) fail(`${key}: パターンと対象外指定が矛盾`);
  const milestones = new Set(['closing-cue','handover']);
  if (pattern === 'ordinary') {
    if(byId.get('prayer').start !== byId.get('class').start) fail('通常週の祈りは分級開始と同時');
    milestones.add('prayer');
  }
  const ordered = ['prep','meeting','freeplay','countdown','worship-1',...(pattern==='festival'?['activity']:[]),...(expected.game?['game']:[]),'worship-2','verse','message','offering','report',...(expected.activity&&pattern!=='festival'?['activity']:[]),...(expected.class?['class']:[]),...(pattern!=='ordinary'?['prayer']:[]),'farewell'];
  const program = ordered.map(id=>byId.get(id));
  for(let i=1;i<program.length;i++) if(program[i].start<=program[i-1].start) fail(`${program[i].key}: 進行順と開始時刻が矛盾`);
  if(byId.get('closing-cue').start >= byId.get('farewell').start) fail('終了前の声かけが解散以降');
  if(byId.get('handover').start <= byId.get('farewell').start) fail('引き渡しは解散後');
  // Next start is a boundary for a time slot, not a confirmed duration.
  return { pattern, program: program.map((x,i)=>({...x, nextStart: program[i+1]?.start ?? null})), milestones: included.filter(x=>milestones.has(x.key)).map(x=>({...x, parentKey:x.key==='prayer'?'class':null})), excluded: entries.filter(x=>x.start==='対象外').map(x=>x.key), handover:byId.get('handover').start };
}

// Reuse the existing master reader, including role/history checks. Include sheet 13
// in the version fingerprint so that a time-only master revision is detectable.
export function readMasterBasis(sheets,{date,pattern}) {
  const master = readMaster(sheets,{date});
  if(master.issues.length) return {ok:false,issues:master.issues};
  const timeline = readTimeline(sheets[TIMELINE_SHEET]);
  const plan = buildTimeline(timeline,pattern);
  const has = key => plan.program.some(x=>x.key===key) || plan.milestones.some(x=>x.key===key);
  const jobs = master.jobs.map(job => {
    const applies = job.applies==='毎週' || (job.applies==='通常礼拝' && pattern==='ordinary') || (['基本イベント','イベント開催週'].includes(job.applies)&&pattern!=='ordinary');
    let state = applies?'applicable':'not-applicable';
    if(!['毎週','通常礼拝','基本イベント','イベント開催週'].includes(job.applies)) state='needs-review';
    if(['JOB013','JOB014'].includes(job.id)&&!has('game')) state='not-applicable';
    // Approved 12/31 correction: event/festival class activity prep is JOB006;
    // JOB007 is ordinary-week prep, not a test for whether pastoral care exists.
    // These are conditional rules rather than direct assignee lists.
    if(state==='applicable'&&job.kind==='運用ルール') state='rule';
    return {...job,state};
  });
  return {ok:true, master, masterVersion:contentVersion([master.version,timeline]), ...plan, jobs};
}
