// 仮設定。共通マスターにまだ書かれていないことを、架空データの検証のために補う。
// ここにあるものは先生が採用した決まりではない。計画の中では、いつも「仮設定」と表示する。
// 決まったら共通マスターに移し、ここから消す。
const HALL = 'LOC-HALL', NURSERY = 'LOC-NURSERY';
const seg = (key, start, end, { order = null, title = null, nursery = null } = {}) => ({ key, start, end, masterOrder: order, title, placeId: HALL, nurseryPlaceId: nursery });
const opening = [
  seg('prep', '08:15', '08:30', { title: '朝の準備', nursery: NURSERY }),
  seg('meeting', '08:30', '08:40', { title: '打ち合わせ・祈り' }),
  seg('freeplay', '08:40', '08:55', { order: 1, nursery: NURSERY }),
  seg('countdown', '08:55', '09:00', { title: 'カウントダウン・礼拝への移行', nursery: NURSERY }),
];

export const provisionalSettings = {
  // 先生が採用した仮設定をここに書く（まだ一つもない）。書かれたものだけ「仮」の印が外れ、公開できるようになる。
  //   segments … 'ordinary:message' のように、週の種類と進行の項目。additions … 'TMP-SOUND' のような仕事の番号。
  adopted: { segments: [], additions: [], handover: false, sweep: false },
  programs: {
    // 前に使われた週の進行表の時刻をもとにした仮の時刻。
    ordinary: [...opening,
      seg('worship-1', '09:00', '09:05', { order: 2 }),
      seg('game', '09:05', '09:15', { order: 3, nursery: NURSERY }),
      seg('worship-2', '09:15', '09:20', { order: 4, nursery: NURSERY }),
      seg('verse', '09:20', '09:25', { order: 5, nursery: NURSERY }),
      seg('message', '09:25', '09:30', { order: 6, nursery: NURSERY }),
      seg('offering', '09:30', '09:35', { order: 7, nursery: NURSERY }),
      seg('report', '09:35', '09:40', { order: 8, nursery: NURSERY }),
      seg('class', '09:40', '09:55', { order: 9, nursery: NURSERY }),
      seg('prayer', '09:55', '10:00', { title: '声かけ・まとめ・祈り', nursery: NURSERY }),
      seg('farewell', '10:00', null, { title: '解散・見送り' })],
    activity: [...opening,
      seg('worship-1', '09:00', '09:06', { order: 2 }),
      seg('game', '09:06', '09:15', { order: 3, nursery: NURSERY }),
      seg('worship-2', '09:15', '09:20', { order: 4, nursery: NURSERY }),
      seg('verse', '09:20', '09:25', { order: 5, nursery: NURSERY }),
      seg('message', '09:25', '09:30', { order: 6, nursery: NURSERY }),
      seg('offering', '09:30', '09:33', { order: 7, nursery: NURSERY }),
      seg('report', '09:33', '09:35', { order: 8, nursery: NURSERY }),
      seg('activity', '09:35', '09:55', { order: 9, nursery: NURSERY }),
      seg('prayer', '09:55', '10:00', { order: 10, nursery: NURSERY }),
      seg('farewell', '10:00', null, { title: '解散・見送り' })],
  },
  handover: '10:10',
  nurseryClassId: 'CL01',
  // 毎週の仕事を、進行のどこで行うか（[はじめの項目, 終わりの項目]。複数あれば複数回）。
  jobSegments: {
    JOB001: [['prep', 'prep']], JOB002: [['prep', 'prep']], JOB003: [['prep', 'prep']], JOB004: [['prep', 'prep']], JOB005: [['prep', 'prep']],
    JOB006: [['prep', 'prep']], JOB007: [['prep', 'prep']], JOB008: [['freeplay', 'countdown']], JOB009: [['freeplay', 'freeplay']],
    JOB010: [['countdown', 'countdown']], JOB011: [['countdown', 'countdown']], JOB012: [['worship-1', 'worship-1'], ['worship-2', 'worship-2']],
    JOB013: [['game', 'game']], JOB014: [['game', 'game']], JOB015: [['verse', 'verse']], JOB016: [['message', 'message']], JOB017: [['offering', 'report']],
  },
  untimedJobs: ['JOB020'],
  backstageJobs: ['JOB014'], // 役割別の仕事のうち、裏方のもの（教師がすると、お友だちから離れる）
  jobPlaces: { JOB001: 'LOC-HALL-ENTRANCE-OUT', JOB005: null },
  // 共通マスターに無い、毎週の仕事の候補。
  weeklyAdditions: [
    { id: 'TMP-MEETING', title: '朝の打ち合わせ・祈り', roles: ['全体責任者', '教師', '教師補佐', 'スタッフ'], segments: ['meeting', 'meeting'], kind: 'worship' },
    { id: 'TMP-SOUND', title: '礼拝中の音響を操作する', fixedDuty: 'PA', segments: ['worship-1', 'report'], kind: 'support' },
    { id: 'TMP-GAME-MC', title: 'ゲームの司会', fixedDuty: '司会', segments: ['game', 'game'], kind: 'lead' },
    { id: 'TMP-MESSAGE', title: 'メッセージを語る', choose: true, segments: ['message', 'message'], kind: 'lead' },
    { id: 'TMP-PIANO', title: 'ピアノ', choose: true, candidates: ['demo-05', 'demo-04'], cue: '賛美の時', kind: 'music' },
    { id: 'TMP-DRUM', title: 'ドラム', fixedDuty: 'ドラム', cue: '賛美の時', kind: 'music' },
    { id: 'TMP-GUITAR', title: 'ギター', fixedDuty: 'ギター', cue: '賛美の時', kind: 'music' },
    { id: 'TMP-CLASS-LEAD', title: '分級を導く', roles: ['教師'], segments: ['class', 'class'], kind: 'friends', only: 'ordinary' },
    { id: 'TMP-CLASS-SUPPORT', title: '分級を支える', roles: ['教師補佐'], segments: ['class', 'class'], kind: 'friends', only: 'ordinary' },
    { id: 'TMP-PHOTO', title: '写真を撮る', fixedDuty: '写真', segments: [['class', 'class'], ['activity', 'activity']], kind: 'support' },
    { id: 'TMP-PRAYER', title: 'クラスごとの声かけ・祈り', roles: ['教師', '教師補佐'], segments: ['prayer', 'prayer'], kind: 'friends' },
    { id: 'TMP-FLAG', title: 'のぼり旗を片付ける', fixedDuty: 'のぼり旗', segments: ['farewell', 'handover'], kind: 'teardown' },
  ],
  // この項目には、この仕事の担当が要る。
  segmentNeeds: { meeting: 'TMP-MEETING', game: 'TMP-GAME-MC', message: 'TMP-MESSAGE', class: 'TMP-CLASS-LEAD', prayer: 'TMP-PRAYER' },
  // 片付けの時間（その週に言われなかった時）。
  teardownWindows: {
    default: ['prayer', 'handover'],
    'RT-PULPIT': ['farewell', 'handover'], 'RT-SWEEP': ['farewell', 'handover'], 'RT-MOP': ['farewell', 'handover'],
    'RT-VAC': ['farewell', 'handover'], 'RT-READY': [null, 'handover'],
  },
  // 前の仕事が終わってから次の仕事（物品 → 机拭き → 机の収納 → 清掃 → 引き渡し）。
  teardownOrder: [['RT-PACK', 'RT-UV', 'RT-TOWEL', 'RT-BIN'], ['RT-WIPE'], ['RT-TABLE'], ['RT-SHEET', 'RT-CURTAIN'], ['RT-SWEEP', 'RT-MOP', 'RT-VAC'], ['RT-READY']],
  teardownItems: { 'RT-TOWEL': ['IT-WET', 'IT-HAND'] },
  packTemplateId: 'RT-PACK',
  itemsLeftInPlace: ['IT-LOWTABLE'],
  sweepEveryWeek: true,
  // 予定表に載せる準備（イベントのある週）。
  flyerJobs: ['JOB023', 'JOB024', 'JOB025', 'JOB026'],
  maximumTasksInOneWindow: 3,
};

