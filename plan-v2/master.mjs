// 共通マスター（12枚のシートと同じ形の表）を、ある日曜の時点の内容として読む。
// 読むだけで、マスターには何も書かない。人についての備考は読まない（配慮の内容が計画に写らないようにするため）。
const REQUIRED = {
  '01_奉仕者': ['奉仕者ID', '登録名'],
  '03_奉仕活動履歴': ['奉仕者ID', '活動状態', '開始日', '終了日（含む）'],
  '04_奉仕者所属履歴': ['奉仕者ID', '基本役割', 'クラスID', '開始日', '終了日（含む）'],
  '05_クラス': ['クラスID', 'クラス名', '表示順'],
  '06_固定担当履歴': ['奉仕者ID', '担当名', '開始日', '終了日（含む）'],
  '07_基本テンプレート': ['テンプレートID', '種別', '順序', '内容', '備考', '担当方式', '担当指定（固定担当名・役割）', '開始目安', '終了目安', '開始条件', '適用条件'],
  '09_場所': ['場所ID', '場所名', '親場所ID'],
  '10_物品': ['物品ID', '物品名', '通常保管場所ID', '撤収・復旧方法', '使用条件'],
  '11_復旧作業テンプレート': ['作業テンプレートID', '作業名', '作業種別', '物品ID', '実施場所ID', '移動先場所ID', '発生条件', '開始条件', '主担当区分'],
};
export const KNOWN_ROLES = ['全体責任者', '教師', '教師補佐', 'スタッフ', 'お手伝いさん'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// 内容が変わったことに気づくための目印。改ざん防止の署名ではない。
export function contentVersion(value) {
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(JSON.stringify(value))) h = ((h ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return `m-${h.toString(16).padStart(16, '0')}`;
}

const cell = v => (v === undefined || v === null ? '' : String(v).trim());

function rows(sheet, name, issues) {
  if (!Array.isArray(sheet) || !sheet.length) { issues.push({ code: 'master-sheet-missing', sheet: name }); return []; }
  const header = sheet[0].map(cell);
  const missing = REQUIRED[name].filter(c => !header.includes(c));
  if (missing.length) { issues.push({ code: 'master-column-missing', sheet: name, columns: missing }); return []; }
  return sheet.slice(1).filter(r => r.some(v => cell(v))).map(r => Object.fromEntries(REQUIRED[name].map(c => [c, cell(r[header.indexOf(c)])])));
}

export function readMaster(sheets, { date }) {
  if (!isRealDate(date)) throw new TypeError('A real date is required');
  const issues = [];
  const table = Object.fromEntries(Object.keys(REQUIRED).map(n => [n, rows(sheets?.[n], n, issues)]));
  // 目印は、計画に使う列だけから作る（備考の書き換えでは変わらない）。
  const version = contentVersion(table);

  const unique = (list, key, sheet) => {
    const map = new Map();
    for (const r of list) {
      if (!r[key]) issues.push({ code: 'master-id-missing', sheet });
      else if (map.has(r[key])) issues.push({ code: 'master-id-duplicate', sheet, id: r[key] });
      else map.set(r[key], r);
    }
    return map;
  };
  const effective = (r, sheet) => {
    for (const c of ['開始日', '終了日（含む）']) if (r[c] && !isRealDate(r[c])) { issues.push({ code: 'master-date-invalid', sheet, personId: r['奉仕者ID'] }); return false; }
    return (!r['開始日'] || r['開始日'] <= date) && (!r['終了日（含む）'] || date <= r['終了日（含む）']);
  };

  const names = unique(table['01_奉仕者'], '奉仕者ID', '01_奉仕者');
  const classes = [...unique(table['05_クラス'], 'クラスID', '05_クラス').values()]
    .map(r => ({ id: r['クラスID'], name: r['クラス名'], order: Number(r['表示順']) || 0 })).sort((a, b) => a.order - b.order);
  const classIds = new Set(classes.map(c => c.id));
  const activeOn = new Map(), roleOn = new Map();
  for (const [sheet, target] of [['03_奉仕活動履歴', activeOn], ['04_奉仕者所属履歴', roleOn]]) {
    for (const r of table[sheet].filter(x => effective(x, sheet))) {
      const id = r['奉仕者ID'];
      if (!names.has(id)) issues.push({ code: 'master-unknown-person', sheet, id });
      else if (target.has(id)) issues.push({ code: 'master-overlapping-history', sheet, personId: id });
      else target.set(id, r);
    }
  }
  const people = [];
  for (const [id, r] of names) {
    if (activeOn.get(id)?.['活動状態'] !== '活動中') continue;
    const a = roleOn.get(id);
    if (!a) { issues.push({ code: 'master-role-missing', personId: id }); continue; }
    if (!KNOWN_ROLES.includes(a['基本役割'])) { issues.push({ code: 'master-role-unknown', personId: id, role: a['基本役割'] }); continue; }
    if (a['クラスID'] && !classIds.has(a['クラスID'])) { issues.push({ code: 'master-class-unknown', personId: id, id: a['クラスID'] }); continue; }
    people.push({ id, name: r['登録名'], role: a['基本役割'], classId: a['クラスID'] || null });
  }
  const present = new Set(people.map(p => p.id));
  const fixedDuties = table['06_固定担当履歴'].filter(r => effective(r, '06_固定担当履歴'))
    .filter(r => names.has(r['奉仕者ID']) || (issues.push({ code: 'master-unknown-person', sheet: '06_固定担当履歴', id: r['奉仕者ID'] }), false))
    .filter(r => present.has(r['奉仕者ID'])).map(r => ({ personId: r['奉仕者ID'], duty: r['担当名'] }));

  const places = [...unique(table['09_場所'], '場所ID', '09_場所').values()].map(r => ({ id: r['場所ID'], name: r['場所名'], parentId: r['親場所ID'] || null }));
  const placeIds = new Set(places.map(p => p.id));
  const place = (id, where) => {
    if (id && !placeIds.has(id)) { issues.push({ code: 'master-place-unknown', where, id }); return null; }
    return id || null;
  };
  const items = [...unique(table['10_物品'], '物品ID', '10_物品').values()]
    .map(r => ({ id: r['物品ID'], name: r['物品名'], homePlaceId: place(r['通常保管場所ID'], r['物品ID']), returnNote: r['撤収・復旧方法'], usage: r['使用条件'] }));
  const itemIds = new Set(items.map(i => i.id));

  const templateRows = table['07_基本テンプレート'];
  const programOf = kind => templateRows.filter(r => r['種別'] === kind).sort((a, b) => Number(a['順序']) - Number(b['順序'])).map(r => r['内容']);
  const jobs = [...unique(templateRows.filter(r => !r['テンプレートID'].startsWith('TPL')), 'テンプレートID', '07_基本テンプレート').values()].map(r => ({
    id: r['テンプレートID'], kind: r['種別'], title: r['内容'], note: r['備考'], mode: r['担当方式'], target: r['担当指定（固定担当名・役割）'],
    start: r['開始目安'] || null, end: r['終了目安'] || null, cue: r['開始条件'], applies: r['適用条件'],
  }));
  const teardown = [...unique(table['11_復旧作業テンプレート'], '作業テンプレートID', '11_復旧作業テンプレート').values()].map(r => {
    if (r['物品ID'] && !itemIds.has(r['物品ID'])) issues.push({ code: 'master-item-unknown', where: r['作業テンプレートID'], id: r['物品ID'] });
    return {
      id: r['作業テンプレートID'], title: r['作業名'], kind: r['作業種別'], itemId: r['物品ID'] || null,
      placeId: place(r['実施場所ID'], r['作業テンプレートID']), toPlaceId: place(r['移動先場所ID'], r['作業テンプレートID']),
      occurs: r['発生条件'], cue: r['開始条件'], roles: r['主担当区分'].split('・').filter(Boolean),
    };
  });
  return { date, version, people, classes, fixedDuties, places, items, jobs, teardown, programTitles: { ordinary: programOf('通常'), activity: programOf('基本イベント') }, issues };
}

