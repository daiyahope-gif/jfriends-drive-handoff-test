// 計画の見せ方（先生の確認と、奉仕者に見える内容の両方で使う）。奉仕者の七画面は第C段階で作る。
import { esc, grouped, names, segmentOfDuty } from '../render-tables.mjs';
import { showPlace, showTime } from '../publish/published-content.mjs';

export const TABS = [['flow', '流れ'], ['people', '人ごと'], ['prep', '準備'], ['venue', '物品'], ['teardown', '片付け']];
// 公開した内容にも、下書きと同じ見せ方を使えるようにする。
export const asPlan = content => ({ ...content, people: content.people.map(p => ({ ...p, attendance: '参加' })), proposals: [], open: [], preparations: content.preparations.map(p => ({ ...p, personNames: p.personIds.map(id => content.people.find(x => x.id === id)?.name ?? '') })) });
const mark = d => (d.status === 'proposed' ? ' <span class="tag wait">AIの提案（未承認）</span>' : d.status === 'provisional' ? ' <span class="tag wait">仮</span>' : '');
// 同じ仕事でも人によって場所が違う時は、一つの場所だけを書かない（人ごとの欄で分かる）。
const onePlace = g => (new Set(g.map(showPlace)).size === 1 ? showPlace(g[0]) : '場所は人ごと');
const cues = g => { const all = [...new Set(g.map(d => d.cue).filter(Boolean))]; return all.length ? `<br><small>合図：${esc(all.join('／'))}</small>` : ''; };
const safety = plan => (plan.activity?.safety ? `<p class="careful"><b>安全の注意</b>　${esc(plan.activity.safety)}</p>` : '');
// 動きがまだ書かれていない担当も、空欄にせず未定と出す。
const workTitle = d => d.title ? esc(d.title) : '<span class="gone">動きは未定</span>';
const line = (plan, g, own) => `<li><b>${workTitle(g[0])}</b>${mark(g[0])}<br>${names(plan, g)}${own ? '' : ` <small>${showTime(g[0])}</small>`}${onePlace(g) ? ` <small>${esc(onePlace(g))}</small>` : ''}${cues(g)}${role(plan, g)}${noteOf(plan, g)}${moreOf(plan, 'duty', g[0].target)}</li>`;
// 第4段階：曲・みことば・手順・資料の枠を、それを使う所の下にたたんで置く。元は plan.details の一つだけ。
const lines = t => esc(t).replace(/\n/g, '<br>');
const fold = (title, body) => (body ? `<details class="more"><summary>${esc(title)}</summary>${body}</details>` : '');
const when = (date, time) => [date ? `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日` : '', time ? `${Number(time.slice(0, 2))}:${time.slice(3)}` : ''].filter(Boolean).join(' ');
const frames = (d, type, id) => d.materials.filter(m => m.refs.some(r => r.type === type && r.id === id)).map(m => `<li>${esc(m.title)} <small>${m.status === 'registered' ? '登録済' : '未登録'}</small>${m.note ? `<br><small>${lines(m.note)}</small>` : ''}</li>`);
const steps = (d, type, id) => d.steps.filter(s => s.work.type === type && s.work.id === id).map(s => `<li>${lines(s.text)}${[s.start ? when(null, s.start) : '', s.personNames.join('・'), s.placeName].filter(Boolean).length ? ` <small>${esc([s.start ? when(null, s.start) : '', s.personNames.join('・'), s.placeName].filter(Boolean).join('　'))}</small>` : ''}</li>`);
const places = (d, type, id) => d.layouts.filter(l => l.refs.some(r => r.type === type && r.id === id)).map(l => `<li>配置「${esc(l.title)}」${l.text ? `<br><small>${lines(l.text)}</small>` : ''}${l.route ? `<br><small>動線：${lines(l.route)}</small>` : ''}</li>`);
// ある進行・担当・準備・グループの「詳しい中身」。なければ何も出さない。
export function moreOf(plan, type, id) {
  const d = plan.details; if (!d) return '';
  const s = steps(d, type, id), m = frames(d, type, id), l = places(d, type, id);
  return (s.length ? fold(`手順：${s.length}件`, `<ol>${s.join('')}</ol>`) : '') + (m.length ? fold(`資料：${m.length}件`, `<ul>${m.join('')}</ul>`) : '') + (l.length ? fold(`配置：${l.length}件`, `<ul>${l.join('')}</ul>`) : '');
}
// 毎回の決まった準備は計画に番号がないので、受け渡しと同じ番号（PREP-仕事の番号）で探す。
export const prepMore = (plan, p) => p.id || p.jobId ? moreOf(plan, 'preparation', p.id ?? `PREP-${p.jobId}`) : '';
export function slotMore(plan, key) {
  const d = plan.details; if (!d) return '';
  const r = d.program.find(x => x.key === key), songs = d.songs.filter(x => x.programId === key), groups = key === 'activity' ? d.groups : [];
  return (r?.theme ? `<p class="more"><b>主題</b>　${esc(r.theme)}</p>` : '') + (r?.reference ? `<p class="more"><b>みことば</b>　${esc(r.reference)}</p>` : '') + (songs.length ? `<p class="more"><b>曲</b>　${songs.map(x => esc(x.title) + (x.note ? `（${esc(x.note)}）` : '')).join('、')}</p>` : '')
    + fold('聖句の本文', r?.body ? `<p>${lines(r.body)}</p>` : '') + fold('内容・やり方', r?.content ? `<p>${lines(r.content)}</p>` : '') + moreOf(plan, 'program', key) + groups.map(g => { const more = moreOf(plan, 'group', g.id); return more && `<div class="more"><b>${esc(g.name)}</b>${g.placeName ? `　<small>${esc(g.placeName)}</small>` : ''}${more}</div>`; }).join('');
}
// 分級の中の祈り・終わり前の声かけ・イベントへの移動は、時刻の行がない。中身がある時は、含まれる進行の中に名前を付けて出す。
function innerMore(plan, key) {
  if (!plan.details) return '';
  const inner = [...(plan.milestones ?? []), ...(plan.activity ? [{ key: 'transition', title: 'イベントへの移動', parentKey: 'activity' }] : [])].filter(m => !plan.program.some(s => s.key === m.key));
  const home = m => plan.program.some(s => s.key === m.parentKey) ? m.parentKey : (plan.program.filter(s => s.start <= (m.start ?? '')).at(-1) ?? plan.program[0]).key;
  return inner.filter(m => home(m) === key).map(m => { const more = slotMore(plan, m.key); return more && `<div class="more"><b>${esc(m.title)}</b>${more}</div>`; }).join('');
}
// 場所そのものに付けた手順。どの仕事にも付いていないので、会場の画面に場所ごとに出す。
const placeSteps = plan => [...new Map((plan.details?.steps ?? []).filter(s => s.work.type === 'place').map(s => [s.work.id, s.workPlaceName ?? s.work.id]))].map(([id, name]) => `<div class="card"><h3>${esc(name)}での手順</h3><ol>${steps(plan.details, 'place', id).join('')}</ol></div>`).join('');
const role = (plan, g) => { const main = g.find(d => d.main), own = g.filter(d => d.roleText); return (main ? `<br><small>主担当：${esc(main.personName)}</small>` : '') + (own.length ? `<br><small>${own.map(d => `${esc(d.personName)}：${esc(d.roleText)}`).join('／')}</small>` : ''); };
const noteOf = (plan, g) => (plan.details && g[0].note ? `<br><small>${lines(g[0].note)}</small>` : '');
// 担当が決まっていない仕事のうち、手順や備考がある物だけ。軽量ビューでは、担当の未定は確認事項に出るので、中身が隠れないようここに出す。
export const openMore = plan => { const list = plan.details ? plan.open.map(o => [o, noteOf(plan, [o]) + moreOf(plan, 'duty', o.target)]).filter(([, more]) => more) : []; return list.length ? `<div class="card"><h3>担当が未定の仕事の手順・備考</h3><ul class="plain">${list.map(([o, more]) => `<li><b>${esc(o.title)}</b>${more}</li>`).join('')}</ul></div>` : ''; };
const empty = text => `<p class="card small">${text}</p>`;

const READY = { ready: '準備済', missing: '足りない', unconfirmed: '未確認' };
const itemRows = (plan, i) => (i.rows ?? []).map(r => `<p class="small">${r.placeName ? `${esc(r.placeName)}：` : ''}${r.status === 'missing' ? '<span class="gone">足りない</span>' : READY[r.status]}${r.storagePlaceName ? `　保管：${esc(r.storagePlaceName)}` : ''}${r.note ? `<br>${lines(r.note)}` : ''}</p>${r.id ? moreOf(plan, 'item', r.id) : ''}`).join('');
export function preview(plan, tab) {
  const all = [...plan.duties, ...plan.proposals];
  if (tab === 'flow') {
    const homeOf = segmentOfDuty(plan.program), timed = all.filter(d => d.start), late = all.filter(d => !d.start && d.kind !== 'teardown');
    return plan.program.map(s => {
      const open = plan.open.filter(o => o.start === s.start && o.end === s.end);
      return `<div class="step"><div class="stamp">${esc(showTime({ start: s.start }).replace('〜', ''))}</div><div class="stepbody${s.key === 'activity' ? ' event' : ''}"><h3>${esc(s.title)}${s.source === 'provisional' ? ' <span class="tag wait">仮の時刻</span>' : ''}</h3><small>${esc([s.placeName, s.nurseryPlaceName && s.nurseryPlaceName !== s.placeName ? `ラブリーは${s.nurseryPlaceName}` : ''].filter(Boolean).join('、'))}</small>${s.key === 'activity' ? safety(plan) : ''}${slotMore(plan, s.key)}${innerMore(plan, s.key)}
        <ul>${grouped(plan, timed.filter(d => homeOf(d) === s.key)).map(g => line(plan, g, g[0].start === s.start && g[0].end === s.end)).join('')}${open.map(o => `<li><b>${esc(o.title)}</b><br><span class="gone">まだ決まっていません</span>${cues([o])}${noteOf(plan, [o])}${plan.details ? moreOf(plan, 'duty', o.target) : ''}</li>`).join('')}</ul></div></div>`;
    }).join('') + (late.length ? `<h3>きっかけで動く仕事</h3><div class="card"><ul class="plain">${grouped(plan, late).map(g => line(plan, g, true)).join('')}</ul></div>` : '');
  }
  if (tab === 'people') return plan.people.filter(p => p.attendance === '参加').map(p => {
    const mine = all.filter(d => d.personId === p.id);
    return `<details class="card"><summary>${esc(p.name)}　<small>${esc([p.role, p.className].filter(Boolean).join('・'))}　${mine.length}件</small></summary>${mine.some(d => ['activity', 'transition'].includes(d.kind)) ? safety(plan) : ''}<ul class="plain">${mine.map(d => `<li><small>${showTime(d)}</small><br><b>${workTitle(d)}</b>${mark(d)}${showPlace(d) ? ` <small>${esc(showPlace(d))}</small>` : ''}${cues([d])}${d.main ? '<br><small>主担当</small>' : ''}${d.roleText ? `<br><small>役割：${esc(d.roleText)}</small>` : ''}${noteOf(plan, [d])}${moreOf(plan, 'duty', d.target)}</li>`).join('') || '<li>まだ担当がありません</li>'}</ul></details>`;
  }).join('');
  if (tab === 'prep') return plan.preparations.map(p => `<div class="card"><h3>${esc(p.title)}</h3><p>${p.date ? `${Number(p.date.slice(5, 7))}月${Number(p.date.slice(8))}日${p.time ? ` ${showTime({ start: p.time }).replace('〜', '')}` : ''}` : '<span class="gone">日付は未定</span>'}　${esc(p.personNames.join('・')) || '<span class="gone">担当は未定</span>'}</p>${p.dueDate || p.dueTime ? `<p><b>期限</b>　${esc(when(p.dueDate, p.dueTime))}</p>` : ''}${p.placeName ? `<p class="small">場所：${esc(p.placeName)}</p>` : ''}${p.note ? `<p class="small">${lines(p.note)}</p>` : ''}${prepMore(plan, p)}</div>`).join('') || empty('前もってする準備は、書かれていません。');
  if (tab === 'venue') return placeSteps(plan) + (plan.details?.layouts ?? []).map(l => `<div class="card"><h3>配置「${esc(l.title)}」</h3><p class="small">${esc(l.placeName ?? '')}</p>${l.text ? `<p>${lines(l.text)}</p>` : ''}${l.route ? `<p><b>動線</b>　${lines(l.route)}</p>` : ''}</div>`).join('') + (plan.items.map(i => `<div class="card"><h3>${esc(i.name)}${i.total ? `　${i.total}` : ''}</h3><p>置く所：${esc(i.places.filter(p => p.placeName).map(p => `${p.placeName}${p.count ? ` ${p.count}` : ''}`).join('、') || '未記入')}</p><p class="small">戻す所：${esc(i.returnPlaceName ?? '未記入')}${i.returnNote ? `（${esc(i.returnNote)}）` : ''}</p>${plan.details ? itemRows(plan, i) : ''}</div>`).join('') || empty('使う物は、書かれていません。')) + ((plan.details?.materials ?? []).length ? `<div class="card"><h3>資料の枠</h3><ul>${plan.details.materials.map(m => `<li>${esc(m.title)} <small>${m.status === 'registered' ? '登録済' : '未登録'}</small>${m.note ? `<br><small>${lines(m.note)}</small>` : ''}</li>`).join('')}</ul></div>` : '');
  const rows = grouped(plan, all.filter(d => d.kind === 'teardown')).sort((a, b) => ((a[0].start ?? '99') < (b[0].start ?? '99') ? -1 : 1));
  return `<div class="card"><ul class="plain">${rows.map(g => line(plan, g, false)).join('')}${plan.open.filter(o => !plan.program.some(s => s.start === o.start && s.end === o.end)).map(o => `<li><b>${esc(o.title)}</b><br><span class="gone">まだ決まっていません</span>${cues([o])}${noteOf(plan, [o])}${plan.details ? moreOf(plan, 'duty', o.target) : ''}</li>`).join('')}</ul></div>`;
}
