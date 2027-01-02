// 運営計画の保存と公開。置き場所（Firestore の検証環境か、試作の中のメモリー）は backend が受け持つ。
//
//   operationPlans/{日付}                 奉仕者が見る入口。今どの版を公開しているか。
//     versions/{番号}                     公開した版。後から変えない。直しも「前の版に戻す」も、次の番号の版になる。
//   operationPlanDrafts/{日付}            先生だけの下書き。「今週の内容」を文字のまま持つ。
//     published/{番号}                    公開した時の「今週の内容」。前の版に戻した後も、その内容から直せるようにする。
//   operationPlanLinks/{アプリの奉仕者}   アプリに入っている人が、計画のだれか。先生が確かめて結ぶ。
//   operationPlanPeople/{計画の人}        その逆引き。一人が二つの登録に結ばれるのを防ぐ。
//
// 公開する内容は、画面から受け取らない。保存した下書きから、その時の共通の登録と採用済みの設定で組み直し、
// 点検に通り、先生が見た内容と同じ時だけ公開する。
// どの書き込みも一回でまとめて行う。途中で切れたら何も変わらない。返事だけが届かなかった時は、
// もう一度押しても二重にならない。ほかの端末が先に変えていたら、上書きせずに断る。
import { isMemoryBackend } from './memory-backend.mjs';
import { composeWeek } from '../compose-week.mjs';
import { readMaster } from '../master.mjs';
import { contentText, publishedContent } from './published-content.mjs';

export const PLANS = 'operationPlans', DRAFTS = 'operationPlanDrafts', LINKS = 'operationPlanLinks', PEOPLE = 'operationPlanPeople';
const planPath = date => `${PLANS}/${date}`, draftPath = date => `${DRAFTS}/${date}`, versionPath = (date, n) => `${PLANS}/${date}/versions/${n}`;
const refuse = code => { throw Object.assign(new Error(code), { code }); };
const sourcePath = (date, n) => `${DRAFTS}/${date}/published/${n}`;
// 入口は変わるたびに revision が一つ進む。取り下げも含め、画面を開いた後の変化にはこれで気づく。
const same = (head, expected) => (head?.revision ?? 0) === expected;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const at = v => (typeof v?.toMillis === 'function' ? v.toMillis() : v ?? null);

// 下書き（今週の内容と、先生が確かめた条件）から計画を組む。画面も公開も、必ずこの一つを通る。
export const composeDraft = ({ week, confirmations = [] }, { masterSheets, settings }) => composeWeek({ masterSheets, week, settings, confirmed: confirmations });
const listed = v => [...new Set(v ?? [])].sort();

// loadBasis は、今の共通の登録と採用済みの設定（{ masterSheets, settings }）を返す。
export function makePlanStore(backend, { today, loadBasis, commonTrialOnly = false }) {
  if (commonTrialOnly && (!isMemoryBackend(backend) || backend.uid !== 'demo-admin')) refuse('trial-backend-required');
  const openDay = date => { if (!DATE.test(date ?? '')) refuse('invalid'); if (date < today()) refuse('day-over'); };
  const store = {
    async readDay(date) {
      // 三つを同じ瞬間の内容として読む（読んでいる間にほかの端末が変えても、混ざらない）。
      return backend.run(async tx => {
        const head = await tx.get(planPath(date)), draft = await tx.get(draftPath(date));
        return { date, head, draft, current: head ? await tx.get(versionPath(date, head.current)) : null, over: date < today() };
      }, { maxAttempts: 1 });
    },
    async readDays() {
      const [heads, drafts] = await Promise.all([backend.list(PLANS), backend.list(DRAFTS)]);
      return [...new Set([...heads, ...drafts].map(d => d.id))].sort().map(date => {
        const head = heads.find(h => h.id === date)?.data ?? null, draft = drafts.find(d => d.id === date)?.data ?? null;
        return { date, head, waiting: Boolean(draft && draft.publishedAs === null), over: date < today() };
      });
    },
    async readVersions(date) {
      return (await backend.list(`${PLANS}/${date}/versions`)).map(d => ({ ...d.data, at: at(d.data.publishedAt) })).sort((a, b) => b.number - a.number);
    },
    // 同じ計画の番号が、別の日曜にすでに使われていないか（日付の書き間違いに気づくため）。
    async otherDateOf(planId, date) { return (await backend.list(DRAFTS)).find(d => d.id !== date && d.data.planId === planId)?.id ?? null; },
    // 取り込みも小さな直しも、下書きを一つ書くだけ。公開中の計画には触れない。
    async saveDraft({ date, planId, text, confirmations = [], masterVersion, expectedRevision, expectedPublished, commonTrial }) {
      openDay(date);
      if (Boolean(commonTrial) !== commonTrialOnly) refuse('trial-boundary');
      if (commonTrialOnly && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER || expectedPublished !== 0)) refuse('invalid');
      return backend.run(async tx => {
        const now = await tx.get(draftPath(date)), head = await tx.get(planPath(date)), revision = expectedRevision + 1, published = head?.current ?? 0;
        if ((now && Boolean(now.commonTrial) !== commonTrialOnly) || (commonTrialOnly && head)) refuse('trial-boundary');
        if (now?.revision === revision && now.planId === planId && now.text === text && contentText(now.commonTrial ?? null) === contentText(commonTrial ?? null) && JSON.stringify(now.confirmations) === JSON.stringify(listed(confirmations)) && now.masterVersion === masterVersion && now.publishedAs === null && now.basedOn === published) return { revision, status: 'already' };
        if ((now?.revision ?? 0) !== expectedRevision || published !== expectedPublished) refuse('changed-elsewhere');
        tx.set(draftPath(date), { serviceDate: date, planId, text, confirmations: listed(confirmations), previousText: now && now.text !== text ? now.text : now?.previousText ?? null, masterVersion, revision, basedOn: published, publishedAs: null, savedBy: backend.uid, savedAt: backend.now(), ...(commonTrialOnly ? { commonTrial } : {}) });
        return { revision, status: 'saved' };
      });
    },
    // 公開は、版を加えることと入口を切り替えることを一度に行う。奉仕者には前の版か新しい版のどちらかだけが見える。
    // shown は、先生が公開を決めた時に見ていた内容（publishedContent の結果）。
    async publish({ date, shown, expectedRevision, expectedHead }) {
      openDay(date);
      if (commonTrialOnly) refuse('trial-only');
      const basis = await loadBasis(), wanted = contentText(shown);
      return backend.run(async tx => {
        const draft = await tx.get(draftPath(date)), head = await tx.get(planPath(date)), published = head?.current ?? 0;
        if (!draft) refuse('no-draft');
        if (draft.commonTrial || JSON.parse(draft.text).timelinePattern !== undefined) refuse('trial-only');
        // 返事だけが届かなかった時の送り直し。同じ下書き・同じ入口・同じ内容の時だけ「済んでいる」とする。
        if (draft.revision === expectedRevision + 1 && draft.publishedAs === published && head?.state === 'published' && same(head, expectedHead + 1)) {
          const done = await tx.get(versionPath(date, published));
          if (done?.restoredFrom === null && contentText(done.content) === wanted) return { number: published, status: 'already' };
        }
        if (draft.revision !== expectedRevision || draft.publishedAs !== null) refuse('changed-elsewhere');
        if (draft.basedOn !== published || !same(head, expectedHead)) refuse('published-meanwhile');
        const result = composeDraft({ week: JSON.parse(draft.text), confirmations: draft.confirmations }, basis);
        if (result.plan && result.plan.masterVersion !== draft.masterVersion) refuse('master-changed');
        if (!result.canPublish || result.plan.serviceDate !== date) refuse('not-ready');
        const content = publishedContent(result.plan), masterVersion = draft.masterVersion;
        if (contentText(content) !== wanted) refuse('differs-from-shown');
        const number = published + 1;
        tx.set(versionPath(date, number), { number, planId: draft.planId, serviceDate: date, content, masterVersion, restoredFrom: null, publishedBy: backend.uid, publishedAt: backend.now() });
        tx.set(sourcePath(date, number), { text: draft.text, confirmations: draft.confirmations });
        tx.set(planPath(date), { serviceDate: date, current: number, state: 'published', revision: expectedHead + 1, changedBy: backend.uid, changedAt: backend.now() });
        tx.set(draftPath(date), { ...draft, revision: draft.revision + 1, basedOn: number, publishedAs: number, savedBy: backend.uid, savedAt: backend.now() });
        return { number, status: 'published' };
      });
    },
    // 前の版に戻す時も、版は消さない。その内容で次の番号の版を作る。
    async restore({ date, number: from, expectedHead }) {
      if (commonTrialOnly) refuse('trial-only');
      openDay(date);
      return backend.run(async tx => {
        const head = await tx.get(planPath(date)), published = head?.current ?? 0;
        if (head && same(head, expectedHead + 1) && head.state === 'published' && (await tx.get(versionPath(date, published)))?.restoredFrom === from) return { number: published, status: 'already' };
        if (!head || !same(head, expectedHead)) refuse('changed-elsewhere');
        const old = await tx.get(versionPath(date, from)), source = await tx.get(sourcePath(date, from)), draft = await tx.get(draftPath(date));
        if (!old || !source) refuse('no-version');
        const number = published + 1;
        tx.set(versionPath(date, number), { ...old, number, restoredFrom: from, publishedBy: backend.uid, publishedAt: backend.now() });
        tx.set(sourcePath(date, number), source);
        tx.set(planPath(date), { serviceDate: date, current: number, state: 'published', revision: expectedHead + 1, changedBy: backend.uid, changedAt: backend.now() });
        // 次の直しは、戻した内容から始める。直している途中の下書きがある時は、消さずに残す。
        if (draft?.publishedAs) tx.set(draftPath(date), { ...draft, planId: old.planId, masterVersion: old.masterVersion, text: source.text, confirmations: source.confirmations, previousText: draft.text === source.text ? draft.previousText : draft.text, revision: draft.revision + 1, basedOn: number, publishedAs: number, savedBy: backend.uid, savedAt: backend.now() });
        return { number, status: 'restored' };
      });
    },
    // 間違えて公開した時に、奉仕者から見えなくする。版は残る。
    async withdraw({ date, expectedHead }) {
      if (commonTrialOnly) refuse('trial-only');
      openDay(date);
      return backend.run(async tx => {
        const head = await tx.get(planPath(date));
        if (head && head.state === 'withdrawn' && same(head, expectedHead + 1)) return { status: 'already' };
        if (!head || !same(head, expectedHead) || head.state !== 'published') refuse('changed-elsewhere');
        tx.set(planPath(date), { ...head, state: 'withdrawn', revision: expectedHead + 1, changedBy: backend.uid, changedAt: backend.now() });
        return { status: 'withdrawn' };
      });
    },
    // 奉仕者の読み方。公開していない日と取り下げた日は、区別なく「まだありません」（null）になる。
    async readPublished(date) {
      // 入口を読んでから版を読むまでの間に、公開し直しや取り下げがあると、版が読めない。入口から読み直す。
      for (let i = 0; ; i++) {
        const head = (await backend.list(PLANS, [['serviceDate', date], ['state', 'published']]))[0]?.data;
        if (!head) return null;
        try { const found = await backend.get(versionPath(date, head.current)); if (found) return found; } catch (error) { if (error?.code !== 'permission-denied' || i >= 2) throw error; }
        if (i >= 2) return null;
      }
    },
    readLinks: async () => (await backend.list(LINKS)).map(d => ({ staffId: d.id, personId: d.data.personId })),
    readMyLink: async staffId => (await backend.get(`${LINKS}/${staffId}`))?.personId ?? null,
    async linkPerson({ staffId, personId, expected }) {
      if (commonTrialOnly) refuse('trial-only');
      if (personId !== null) {
        const { masterSheets } = await loadBasis();
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(personId) || !readMaster(masterSheets, { date: today() }).people.some(p => p.id === personId)) refuse('unknown-person');
      }
      return backend.run(async tx => {
        const path = `${LINKS}/${staffId}`, now = (await tx.get(path))?.personId ?? null, owner = personId === null ? null : (await tx.get(`${PEOPLE}/${personId}`))?.staffId ?? null;
        if (now === personId) return { status: 'already' };
        if (now !== expected) refuse('changed-elsewhere');
        if (owner !== null) refuse('person-taken');
        const by = { linkedBy: backend.uid, linkedAt: backend.now() };
        tx.set(path, { personId, ...by });
        if (now !== null) tx.set(`${PEOPLE}/${now}`, { staffId: null, ...by });
        if (personId !== null) tx.set(`${PEOPLE}/${personId}`, { staffId, ...by });
        return { status: personId === null ? 'cleared' : 'linked' };
      });
    },
  };
  return store;
}
export const REFUSALS = {
  'day-over': 'この日曜は終わっているので、もう変えられません。', 'changed-elsewhere': 'ほかの端末で先に変わっています。何も上書きしていません。読み直してから、もう一度行ってください。',
  'published-meanwhile': '下書きを作った後に、公開中の計画が変わっています。読み直して、違いを確かめてください。', 'master-changed': '共通の登録（奉仕者・仕事など）が変わっています。読み直して、もう一度点検してください。',
  'not-ready': '決めていないことか、仮の設定が残っているので、公開していません。読み直して確かめてください。', 'differs-from-shown': '確かめた内容と、公開しようとした内容が違うので、公開していません。読み直して、もう一度見てください。',
  'unknown-person': '計画に登録されていない人なので、結んでいません。', 'person-taken': 'その人は、もう別の登録に結ばれています。先にそちらを外してください。',
  'no-draft': '下書きがありません。', 'no-version': 'その版が見つかりません。', invalid: '日付が正しくありません。',
};
// 断られたことがはっきりしている時（何も変わっていない）と、返事が届かず結果が分からない時を分ける。
export const isCertain = error => Object.hasOwn(REFUSALS, error?.code) || error?.code === 'permission-denied';
export const explain = error => REFUSALS[error?.code] ?? (error?.code === 'permission-denied' ? 'この操作は、管理者のログインでだけできます。' : '通信ができませんでした。電波のよい所で、もう一度行ってください。');
