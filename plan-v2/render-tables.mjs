// 組み上がった下書きを、人が目で確かめるための表にする（確認用。アプリの画面ではない）。
import { ORIGINS } from './compose-week.mjs';
import { showWindow } from './check-plan.mjs';

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const table = (head, rows, cls = 'stack') => `<table class="${cls}"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-l="${esc(head[i])}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const tag = d => (d.origin === 'master' || d.origin === 'week' ? '' : ` <span class="tag ${d.origin}">${esc(ORIGINS[d.origin])}${d.status === 'proposed' ? '（未承認）' : ''}</span>`);
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
const all = plan => [...plan.duties, ...plan.proposals]; // 確認する人には、案も「未承認」と付けて見せる
const LEVEL = { error: '直す', decide: '決める', warning: '注意', info: '知らせ' };

// 名前を並べる。教師全員などの時は、まとめて一目で分かるように書く。
export function names(plan, duties) {
  const ids = new Set(duties.map(d => d.personId)), present = plan.people.filter(p => p.attendance === '参加');
  const groups = [['奉仕者全員', p => p.role !== 'お手伝いさん'], ['教師・教師補佐の全員', p => ['教師', '教師補佐'].includes(p.role)], ['教師全員', p => p.role === '教師'], ['教師補佐の全員', p => p.role === '教師補佐']];
  for (const [label, belongs] of groups) {
    const all = present.filter(belongs);
    if (all.length > 2 && all.length === ids.size && all.every(p => ids.has(p.id))) return label;
  }
  return present.filter(p => ids.has(p.id)).map(p => esc(p.name)).join('・');
}
const route = d => (d.toPlaceName && d.toPlaceName !== d.placeName ? `${d.placeName ? `${esc(d.placeName)} → ` : ''}${esc(d.toPlaceName)}へ` : esc(d.placeName ?? ''));

export function grouped(plan, duties) {
  const by = new Map();
  for (const d of duties) { const k = [d.title, d.start, d.end, d.origin].join('|'); by.set(k, [...(by.get(k) ?? []), d]); }
  return [...by.values()];
}

// どの進行の所に並べる仕事か（片付けは別の表なので null）。
export const segmentOfDuty = segs => d => {
  if (d.kind === 'teardown') return null;
  if (d.segment) return d.segment;
  if (['activity', 'transition'].includes(d.kind)) return 'activity';
  return [...segs].reverse().find(s => s.start <= d.start)?.key ?? segs[0].key;
};
export function programTable(plan) {
  const timed = all(plan).filter(d => d.start), segs = plan.program, homeOf = segmentOfDuty(segs);
  const line = (rows, s) => {
    const d = rows[0], places = [...new Set(rows.map(r => r.placeName).filter(Boolean))];
    const own = s && d.start === s.start && d.end === s.end ? '' : ` <small>${showWindow(d)}</small>`;
    const where = places.length === 1 && places[0] !== s?.placeName ? `<small>（${esc(places[0])}）</small>` : '';
    return `<b>${esc(d.title)}</b>${own}：${names(plan, rows)}${where}${tag(d)}`;
  };
  const rows = segs.map(s => [`<b>${showWindow(s).replace('（終わり未定）', '')}</b>`, `${esc(s.title)}${s.source === 'provisional' ? '<br><small>時刻は仮</small>' : ''}`, `${esc(s.placeName)}${s.nurseryPlaceName ? `<br><small>ラブリーは${esc(s.nurseryPlaceName)}</small>` : ''}`,
    list(grouped(plan, timed.filter(d => homeOf(d) === s.key)).map(g => line(g, s))) + openLines(plan, s)]);
  const untimed = all(plan).filter(d => !d.start && d.kind !== 'teardown');
  if (untimed.length) rows.push(['時刻なし', 'きっかけで動く仕事', '', list(grouped(plan, untimed).map(g => `${line(g, null).replace(' <small>時刻なし</small>', '')}${g[0].cue ? ` <small>${esc(g[0].cue)}</small>` : ''}`))]);
  return table(['時刻', '進行', '場所', '担当'], rows, 'stack program');
}
const openLines = (plan, s) => { const o = plan.open.filter(x => x.start && x.start === s.start && x.end === s.end); return o.length ? `<p class="need">まだ決まっていない：${o.map(x => esc(x.title)).join('、')}</p>` : ''; };

export function teardownTable(plan) {
  const rows = grouped(plan, all(plan).filter(d => d.kind === 'teardown')).sort((a, b) => ((a[0].start ?? '99') < (b[0].start ?? '99') ? -1 : 1))
    .map(g => [`<b>${showWindow(g[0])}</b>`, `${esc(g[0].title)}${tag(g[0])}`, names(plan, g), route(g[0]) || '<small>場所はマスターに未登録</small>', esc(g[0].cue)]);
  return table(['時刻', '片付け', '担当', '場所', '始めるきっかけ'], rows);
}
export function personTable(plan) {
  return table(['名前', '担当（時刻順）'], plan.people.filter(p => p.attendance === '参加').map(p => [
    `<b>${esc(p.name)}</b><br><small>${esc(p.role)}${p.className ? ` ${esc(p.className)}` : ''}</small>`,
    list(all(plan).filter(d => d.personId === p.id).map(d => `<small>${showWindow(d)}</small> ${esc(d.title)}${route(d) ? `<small>（${route(d)}）</small>` : ''}${tag(d)}`)),
  ]), 'stack person');
}
export const issueTable = issues => table(['区分', '内容'], issues.map(i => [`<span class="lv ${i.level}">${LEVEL[i.level]}</span>`, esc(i.message)]), 'stack issue');
export const openTable = plan => table(['決めること', '時刻', '案', '選べる人'], plan.open.map(o => [`<b>${esc(o.title)}</b>`, showWindow(o), esc(o.suggestion?.name ?? '人が決める'), esc(o.candidates.map(c => c.name).join('・') || '—')]));
export const itemTable = plan => table(['物', '数', '置く場所', '戻す場所'], plan.items.map(i => [`<b>${esc(i.name)}</b>`, i.total ? `${i.total}${i.countUnknown ? '（ほか数未記入）' : ''}` : '未記入', esc(i.places.filter(p => p.placeName).map(p => `${p.placeName}${p.count ? ` ${p.count}` : ''}`).join('、') || '未記入'), esc(i.returnPlaceName ?? '回収先へ')]));
export const prepTable = plan => table(['準備', '日付', '担当'], plan.preparations.map(p => [`<b>${esc(p.title)}</b>`, p.date ? `${Number(p.date.slice(5, 7))}月${Number(p.date.slice(8))}日${p.time ? ` ${showWindow({ start: p.time }).split('〜')[0]}` : ''}` : `<span class="need">未定</span>${p.usualDay ? ` <small>いつもは${esc(p.usualDay)}</small>` : ''}`, esc(p.personNames.join('・')) || '<span class="need">未定</span>']));
export const blockerTable = r => table(['公開を止めているもの', '数'], r.publishBlockers.map(b => [esc(b.message), `${b.count}件`]));

