'use strict';
// 세뱃돈 주세요! — 규칙 엔진 v2 (최신 통합 룰북 FINAL LOCK v1.0 + 2026-12-18 앱 진행 방식)
// 네트워크와 무관한 순수 로직. 모든 판정은 여기서만 이루어집니다.

const ADULTS = require('./adults.json');
const ADULT_BY_ID = new Map(ADULTS.map(a => [a.id, a]));

const CONFIG = {
  MIN_PLAYERS: 3,
  MAX_PLAYERS: 8,
  TOTAL_ROUNDS: 8,
  ADULTS_BY_PLAYERS: { 3: 2, 4: 3, 5: 3, 6: 4, 7: 4, 8: 5 },
  MONEY_MIN: 1,
  MONEY_MAX: 15,
  MAX_PICKS: 2,              // 서로 다른 봉투 최대 2개(1개만 골라도 됨)
  TIMER_CHOICES: [30, 45, 60],
  DEFAULT_TIMER: 30,
  PREOPEN_MS: 7000,          // 어른 카드 공개 후 세배 시작까지
  ALLOWANCE_MS: 5500,        // 용돈 지급 장면 길이
};
const LABELS = ['A', 'B', 'C', 'D', 'E'];
const ORDINALS = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째'];

const PHASE = {
  LOBBY: 'LOBBY',
  DEAL_MONEY: 'DEAL_MONEY',     // ① 동생 용돈 카드 공개
  DEAL_ADULTS: 'DEAL_ADULTS',   // ② 어른 카드 공개
  SELECT: 'SELECT',             // ③ 7초 뒤 세배(봉투 최대 2개 비공개 선택)
  RESULT: 'RESULT',             // ④ 봉투 공개 + 1등·막내 발표
  ALLOWANCE: 'ALLOWANCE',       // ⑤ 용돈 지급 장면(모두 함께)
  STANDINGS: 'STANDINGS',       // ⑥ 용돈 반영 순위
  GAME_OVER: 'GAME_OVER',
};

class GameError extends Error {
  constructor(msg, code) { super(msg); this.name = 'GameError'; this.code = code; }
}
const fail = (msg) => { throw new GameError(msg); };
let rng = Math.random;
function setRng(f) { rng = f || Math.random; }
function shuffle(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ── 생성/로비 ──────────────────────────────────────────────────────────────
function newPlayer(id, nickname, tokenHash) {
  return { id, nickname, tokenHash, ready: false, score: 0, rounds: [] };
}
function cleanNick(n) {
  const s = String(n || '').trim().replace(/\s+/g, ' ').slice(0, 10);
  if (!s) fail('닉네임을 입력해 주세요.');
  return s;
}
function createRoom({ code, hostId, nickname, tokenHash, mode = 'offline', now = Date.now() }) {
  const room = {
    code, createdAt: now, updatedAt: now, version: 1, gameNo: 1,
    hostId, phase: PHASE.LOBBY, roundNo: 0, order: [hostId],
    usedAdultIds: [], usedMoney: [],
    options: { timerSec: CONFIG.DEFAULT_TIMER, mode: mode === 'online' ? 'online' : 'offline' },
    players: {}, round: null, history: [], deadline: null, openAt: null, paused: null, anim: null, notice: null,
  };
  room.players[hostId] = newPlayer(hostId, cleanNick(nickname), tokenHash);
  return room;
}
function joinRoom(room, { playerId, nickname, tokenHash }) {
  if (room.phase !== PHASE.LOBBY) fail('이미 게임이 시작된 방입니다. 기존 참가자만 다시 접속할 수 있습니다.');
  if (room.order.length >= CONFIG.MAX_PLAYERS) fail(`최대 ${CONFIG.MAX_PLAYERS}명까지 참가할 수 있습니다.`);
  const nick = cleanNick(nickname);
  if (Object.values(room.players).some(p => p.nickname === nick)) fail('같은 닉네임이 이미 있습니다.');
  room.players[playerId] = newPlayer(playerId, nick, tokenHash);
  room.order.push(playerId);
  touch(room);
}
function requireHost(room, actorId) { if (actorId !== room.hostId) fail('방장만 할 수 있는 동작입니다.'); }
const active = (room) => room.order.filter(pid => !room.players[pid].left);
const isOnline = (room) => room.options.mode === 'online';

function setReady(room, pid, ready) {
  if (room.phase !== PHASE.LOBBY) fail('대기실에서만 레디할 수 있습니다.');
  room.players[pid].ready = !!ready; touch(room);
}
function setNickname(room, pid, nickname) {
  if (room.phase !== PHASE.LOBBY) fail('이름은 게임 시작 전에만 바꿀 수 있습니다.');
  const nick = cleanNick(nickname);
  if (Object.values(room.players).some(p => p.id !== pid && p.nickname === nick)) fail('같은 이름이 이미 있습니다.');
  room.players[pid].nickname = nick; touch(room);
}
function removePlayer(room, actorId, targetId) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.LOBBY) fail('게임 시작 후에는 참가자를 내보낼 수 없습니다.');
  if (targetId === room.hostId || !room.players[targetId]) fail('내보낼 수 없는 참가자입니다.');
  delete room.players[targetId];
  room.order = room.order.filter(id => id !== targetId);
  touch(room);
}
function setOptions(room, actorId, opts) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.LOBBY) fail('게임 시작 후에는 설정을 바꿀 수 없습니다.');
  if (opts.timerSec != null) {
    if (!CONFIG.TIMER_CHOICES.includes(Number(opts.timerSec))) fail('세배 시간은 30초·45초·1분 중에서 고릅니다.');
    room.options.timerSec = Number(opts.timerSec);
  }
  if (opts.mode != null) room.options.mode = opts.mode === 'online' ? 'online' : 'offline';
  touch(room);
}
function startGame(room, actorId) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.LOBBY) fail('이미 시작된 게임입니다.');
  const n = room.order.length;
  if (n < CONFIG.MIN_PLAYERS || n > CONFIG.MAX_PLAYERS) fail(`${CONFIG.MIN_PLAYERS}~${CONFIG.MAX_PLAYERS}명일 때만 시작할 수 있습니다. (현재 ${n}명)`);
  const notReady = room.order.filter(pid => pid !== room.hostId && !room.players[pid].ready);
  if (notReady.length) fail(`아직 레디하지 않은 사람: ${notReady.map(pid => room.players[pid].nickname).join(', ')}`);
  room.notice = null;
  room.roundNo = 1;
  beginRound(room);
  touch(room);
}
function beginRound(room) {
  room.round = { money: null, adults: null, participants: [], picks: {}, drafts: {}, result: null };
  room.deadline = null; room.openAt = null; room.paused = null; room.anim = null;
  room.phase = PHASE.DEAL_MONEY;
}
const adultsNeeded = (room) => CONFIG.ADULTS_BY_PLAYERS[active(room).length];

// ── ① 동생 용돈 카드 ───────────────────────────────────────────────────────
function checkMoney(room, money) {
  const m = Number(money);
  if (!Number.isInteger(m) || m < CONFIG.MONEY_MIN || m > CONFIG.MONEY_MAX) return '동생 용돈은 1~15원입니다.';
  if (room.usedMoney.includes(m)) return `동생 용돈 ${m}원 카드는 이미 사용했습니다.`;
  return null;
}
function guardDeal(room, actorId, phase, roundNo) {
  requireHost(room, actorId);
  if (room.phase !== phase || roundNo !== room.roundNo) fail('이미 공개했거나 지금은 공개하는 단계가 아닙니다.');
}
function setMoney(room, actorId, { money, roundNo }) {          // 오프라인: 실물 카드 금액 입력
  guardDeal(room, actorId, PHASE.DEAL_MONEY, roundNo);
  if (isOnline(room)) fail('온라인 모드에서는 \'용돈 카드 공개\'를 누르면 앱이 뽑습니다.');
  const err = checkMoney(room, money); if (err) fail(err);
  applyMoney(room, Number(money));
}
function revealMoney(room, actorId, { roundNo }) {              // 온라인: 앱이 무작위로
  guardDeal(room, actorId, PHASE.DEAL_MONEY, roundNo);
  if (!isOnline(room)) fail('오프라인 모드에서는 실물 카드 금액을 입력합니다.');
  const left = [...Array(CONFIG.MONEY_MAX)].map((_, i) => i + 1).filter(m => !room.usedMoney.includes(m));
  applyMoney(room, left[Math.floor(rng() * left.length)]);
}
function applyMoney(room, m) {
  room.usedMoney.push(m);
  room.round.money = m;
  room.phase = PHASE.DEAL_ADULTS;
  touch(room);
}

// ── ② 어른 카드 → ③ 7초 뒤 세배 ───────────────────────────────────────────
function checkAdults(room, adultIds) {
  const need = adultsNeeded(room);
  const ids = (adultIds || []).map(Number);
  if (ids.length !== need) return `이번 인원은 어른 카드 ${need}장입니다.`;
  for (const id of ids) {
    if (!ADULT_BY_ID.has(id)) return '어른 카드 번호는 01~50입니다.';
    if (room.usedAdultIds.includes(id)) return `${pad(id)}번 어른 카드는 이미 사용했습니다.`;
  }
  if (new Set(ids).size !== ids.length) return '같은 어른 카드를 두 번 입력했습니다.';
  return null;
}
function setAdults(room, actorId, { adultIds, roundNo }, now = Date.now()) {
  guardDeal(room, actorId, PHASE.DEAL_ADULTS, roundNo);
  if (isOnline(room)) fail('온라인 모드에서는 \'어른 카드 공개\'를 누르면 앱이 뽑습니다.');
  const err = checkAdults(room, adultIds); if (err) fail(err);
  applyAdults(room, adultIds.map(Number), now);
}
function revealAdults(room, actorId, { roundNo }, now = Date.now()) {
  guardDeal(room, actorId, PHASE.DEAL_ADULTS, roundNo);
  if (!isOnline(room)) fail('오프라인 모드에서는 실물 카드 번호를 입력합니다.');
  const pool = ADULTS.map(a => a.id).filter(id => !room.usedAdultIds.includes(id));
  applyAdults(room, shuffle(pool).slice(0, adultsNeeded(room)), now);
}
function applyAdults(room, ids, now) {
  room.usedAdultIds.push(...ids);
  Object.assign(room.round, { adults: ids, participants: active(room), picks: {}, drafts: {} });
  const pre = process.env.KCONTI_TEST_PREOPEN_MS != null ? Number(process.env.KCONTI_TEST_PREOPEN_MS) : CONFIG.PREOPEN_MS;
  const testMs = Number(process.env.KCONTI_TEST_TIMER_MS); // 자동 테스트 전용
  room.openAt = now + pre;
  room.deadline = room.openAt + (testMs > 0 ? testMs : room.options.timerSec * 1000);
  room.paused = null;
  room.phase = PHASE.SELECT;
  touch(room);
}

// ── 봉투 선택: pick = [어른 위치, 봉투 위치], 서로 다른 봉투 1~2개 ─────────────
function normPicks(room, picks, { allowEmpty = false } = {}) {
  if (!Array.isArray(picks)) return { err: '봉투를 골라 주세요.' };
  if (picks.length > CONFIG.MAX_PICKS) return { err: '봉투는 최대 2개입니다.' };
  if (!picks.length && !allowEmpty) return { err: '봉투를 1개 이상 골라 주세요.' };
  const out = [];
  for (const p of picks) {
    const a = Number(p && p[0]), e = Number(p && p[1]);
    const adult = ADULT_BY_ID.get(room.round.adults[a]);
    if (!adult || !Number.isInteger(e) || e < 0 || e >= adult.envelopes.length) return { err: '없는 봉투입니다.' };
    if (out.some(([x, y]) => x === a && y === e)) return { err: '같은 봉투를 두 번 고를 수 없습니다. 서로 다른 봉투를 고르세요.' };
    out.push([a, e]);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { picks: out };
}
function saveDraft(room, pid, { roundNo, picks }) {
  if (room.phase !== PHASE.SELECT || roundNo !== room.roundNo) return;
  if (!room.round.participants.includes(pid) || room.round.picks[pid]) return;
  room.round.drafts[pid] = Array.isArray(picks) ? picks.slice(0, CONFIG.MAX_PICKS) : [];
}
function submitPicks(room, pid, { roundNo, picks }, now = Date.now()) {
  if (room.phase !== PHASE.SELECT || roundNo !== room.roundNo) fail('세배 시간이 끝났거나 아직 시작하지 않았습니다.');
  if (room.openAt && now < room.openAt - 300) fail('아직 세배 시작 전입니다. 잠시만 기다려 주세요.');
  const r = room.round;
  if (!r.participants.includes(pid)) fail('이번 라운드 참가자가 아닙니다.');
  const { picks: np, err } = normPicks(room, picks);
  if (err) fail(err);
  if (r.picks[pid]) {
    if (JSON.stringify(r.picks[pid]) === JSON.stringify(np)) return { duplicate: true };
    fail('이미 세배를 마쳤습니다.');
  }
  r.picks[pid] = np;
  delete r.drafts[pid];
  touch(room);
  maybeResolve(room);
  return { duplicate: false };
}
function maybeResolve(room) {
  const r = room.round;
  if (room.phase === PHASE.SELECT && r.participants.every(pid => r.picks[pid] || room.players[pid].left)) resolveRound(room);
}
function pauseTimer(room, actorId, now = Date.now()) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.SELECT || !room.deadline) fail(room.paused ? '이미 일시정지 중입니다.' : '지금은 멈출 시간이 없습니다.');
  if (room.openAt && now < room.openAt) fail('세배가 시작된 뒤에 멈출 수 있습니다.');
  room.paused = { remainingMs: Math.max(0, room.deadline - now) }; room.deadline = null; touch(room);
}
function resumeTimer(room, actorId, now = Date.now()) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.SELECT || !room.paused) fail('일시정지 상태가 아닙니다.');
  room.deadline = now + Math.max(room.paused.remainingMs, 3000); room.paused = null; touch(room);
}

// 시간 흐름: 세배 시간 종료(고른 만큼만 인정하고 바로 정산), 용돈 장면 종료
function tick(room, now = Date.now()) {
  if (room.phase === PHASE.SELECT && room.deadline && now >= room.deadline) {
    const r = room.round;
    for (const pid of r.participants) {
      if (r.picks[pid] || room.players[pid].left) continue;
      const { picks } = normPicks(room, (r.drafts[pid] || []).slice(0, CONFIG.MAX_PICKS), { allowEmpty: true });
      r.picks[pid] = picks || [];             // 덜 고른 만큼은 못 받음(개인 책임)
      r.timedOut = [...(r.timedOut || []), pid];
    }
    room.deadline = null;
    resolveRound(room);
    touch(room);
    return true;
  }
  if (room.phase === PHASE.ALLOWANCE && room.anim && now >= room.anim.endAt) {
    finishAllowance(room);
    touch(room);
    return true;
  }
  return false;
}

// ── 정산 (룰북 ①~⑦ 순서 그대로) ───────────────────────────────────────────
function settle(entries, money) {
  const ids = entries.map(e => e.id);
  const by = Object.fromEntries(entries.map(e => [e.id, e]));
  const maxReceipt = Math.max(...entries.map(e => e.receipt));
  const firsts = ids.filter(id => by[id].receipt === maxReceipt);            // ① 라운드 1등 전원
  const pre = Object.fromEntries(ids.map(id => [id, by[id].before + by[id].receipt])); // ② 누적 반영
  const minPre = Math.min(...ids.map(id => pre[id]));
  const maknae = ids.filter(id => pre[id] === minPre);                        // ③ 막내 전원
  const exempt = firsts.filter(id => maknae.includes(id));                    // ④ 막내인 1등 면제
  const payers = firsts.filter(id => !exempt.includes(id));                   // ⑤ 나머지 1등 각자 전액 납부
  const total = money * payers.length;
  const share = Math.floor(total / maknae.length);                            // ⑥ 막내 N빵, 나머지 버림
  const rows = {};
  for (const id of ids) {
    const isFirst = firsts.includes(id), isMaknae = maknae.includes(id);
    const delta = (payers.includes(id) ? -money : 0) + (isMaknae ? share : 0);
    rows[id] = { receipt: by[id].receipt, before: by[id].before, pre: pre[id], isFirst, isMaknae,
      exempt: exempt.includes(id), delta, final: pre[id] + delta };          // ⑦ 최종 누적(재판정 없음)
  }
  return { rows, firsts, maknae, exempt, payers, total, share, allowanceBurned: total - share * maknae.length, maxReceipt };
}

function resolveRound(room) {
  const r = room.round;
  const ids = r.participants.filter(pid => !room.players[pid].left && r.picks[pid]);
  const env = {};
  for (const pid of ids) for (const [a, e] of r.picks[pid]) {
    const key = `${a}-${e}`;
    env[key] ||= { a, e, amount: ADULT_BY_ID.get(r.adults[a]).envelopes[e], pickers: [] };
    env[key].pickers.push(pid);
  }
  for (const x of Object.values(env)) { x.each = Math.floor(x.amount / x.pickers.length); x.burned = x.amount - x.each * x.pickers.length; }
  const rows = {};
  for (const pid of ids) {
    const got = r.picks[pid].map(([a, e]) => env[`${a}-${e}`].each);
    rows[pid] = { playerId: pid, picks: r.picks[pid], got, receipt: got.reduce((s, x) => s + x, 0), before: room.players[pid].score,
      timedOut: (r.timedOut || []).includes(pid) };
  }
  const st = settle(ids.map(pid => ({ id: pid, before: rows[pid].before, receipt: rows[pid].receipt })), r.money);
  // 용돈 지급 전 서열(첫째·둘째…) — 용돈 장면 문구에 사용
  const preRank = (id) => 1 + ids.filter(x => st.rows[x].pre > st.rows[id].pre).length;
  for (const pid of ids) {
    const x = Object.assign(rows[pid], st.rows[pid]);
    x.preRank = preRank(pid);
    room.players[pid].score = x.pre;          // 용돈은 '용돈 지급 타임' 뒤에 반영
    room.players[pid].pending = x.delta;
    room.players[pid].rounds.push({ roundNo: room.roundNo, receipt: x.receipt, pre: x.pre, delta: x.delta, final: x.final,
      isFirst: x.isFirst, isMaknae: x.isMaknae, picks: x.picks.length });
  }
  r.result = {
    envelopes: Object.values(env).sort((p, q) => p.a - q.a || p.e - q.e),
    rows: ids.map(pid => rows[pid]),
    firsts: st.firsts, maknae: st.maknae, exempt: st.exempt, payers: st.payers, total: st.total, share: st.share,
    allowanceBurned: st.allowanceBurned, maxReceipt: st.maxReceipt,
    payerTitles: st.payers.map(id => ({ id, title: ORDINALS[preRank(id) - 1] || `${preRank(id)}째` })),
  };
  room.history = room.history.filter(h => h.roundNo !== room.roundNo);
  room.history.push({ roundNo: room.roundNo, adults: r.adults, money: r.money, result: r.result });
  room.deadline = null; room.paused = null; room.openAt = null;
  room.phase = PHASE.RESULT;
}

// ⑤ 방장: 용돈 지급 타임 → 모두 같은 장면을 봄
function startAllowance(room, actorId, { roundNo }, now = Date.now()) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.RESULT || roundNo !== room.roundNo) fail('이미 진행했거나 지금은 용돈 지급 단계가 아닙니다.');
  const ms = process.env.KCONTI_TEST_ANIM_MS != null ? Number(process.env.KCONTI_TEST_ANIM_MS) : CONFIG.ALLOWANCE_MS;
  room.anim = { startAt: now, endAt: now + ms };
  room.phase = PHASE.ALLOWANCE;
  touch(room);
}
function finishAllowance(room) {
  for (const pid of room.order) {
    const p = room.players[pid];
    if (p.pending != null) { p.score += p.pending; p.pending = null; }
  }
  room.anim = null;
  room.phase = PHASE.STANDINGS;
}
// ⑥ 방장: 다음 라운드 / 최종 순위
function nextRound(room, actorId, { roundNo }) {
  requireHost(room, actorId);
  if (room.phase !== PHASE.STANDINGS || roundNo !== room.roundNo) fail('이미 다음으로 넘어갔습니다.');
  room.order = room.order.filter(id => !room.players[id].left);
  if (room.roundNo >= CONFIG.TOTAL_ROUNDS) { room.phase = PHASE.GAME_OVER; touch(room); return { done: true }; }
  room.roundNo += 1;
  beginRound(room);
  touch(room);
  return { next: true };
}

// ── 나가기 / 전체 종료 ─────────────────────────────────────────────────────
function passHost(room, leaver) {
  if (room.hostId !== leaver) return;
  const next = room.order.find(id => id !== leaver && !room.players[id].left);
  if (next) room.hostId = next;
}
function resetToLobby(room, notice = null) {
  for (const id of Object.keys(room.players)) if (room.players[id].left) delete room.players[id];
  room.order = room.order.filter(id => room.players[id]);
  for (const id of room.order) { const o = room.players[id]; room.players[id] = newPlayer(o.id, o.nickname, o.tokenHash); }
  Object.assign(room, { phase: PHASE.LOBBY, roundNo: 0, round: null, history: [], usedAdultIds: [], usedMoney: [],
    deadline: null, openAt: null, paused: null, anim: null, notice, gameNo: (room.gameNo || 1) + 1 });
  touch(room);
}
function endGame(room, actorId) {
  requireHost(room, actorId);
  if (room.phase === PHASE.LOBBY) fail('이미 대기실입니다.');
  resetToLobby(room, `${room.players[actorId].nickname}(방장)님이 게임을 종료했습니다. 모두 레디하면 다시 시작합니다.`);
}
function leaveRoom(room, pid) {
  const p = room.players[pid];
  if (!p || p.left) return { empty: active(room).length === 0 };
  if ([PHASE.LOBBY, PHASE.GAME_OVER].includes(room.phase)) {
    passHost(room, pid);
    delete room.players[pid];
    room.order = room.order.filter(id => id !== pid);
    touch(room);
    return { empty: room.order.length === 0 };
  }
  p.left = true;
  passHost(room, pid);
  if (active(room).length < CONFIG.MIN_PLAYERS) {
    resetToLobby(room, `${p.nickname}님이 나가서 인원이 ${CONFIG.MIN_PLAYERS}명 미만이 되었습니다. 대기실로 돌아왔습니다.`);
    return { empty: room.order.length === 0 };
  }
  if (room.phase === PHASE.SELECT) maybeResolve(room);
  touch(room);
  return { empty: false };
}

// 최종 순위: 누적 점수 높은 순, 동점은 공동(룰북: 최종 동점 공동 승리)
function ranking(room) {
  const ps = room.order.map(id => room.players[id]).filter(p => !p.left);
  return ps.map(p => ({ playerId: p.id, nickname: p.nickname, score: p.score, rounds: p.rounds,
      rank: 1 + ps.filter(q => q.score > p.score).length }))
    .sort((a, b) => a.rank - b.rank || room.order.indexOf(a.playerId) - room.order.indexOf(b.playerId));
}

// ── 플레이어별 화면 상태(공개 전 선택은 본인 것만) ─────────────────────────
function viewFor(room, viewerId, now = Date.now()) {
  const r = room.round;
  const players = room.order.map((pid, idx) => {
    const p = room.players[pid];
    const o = { id: pid, nickname: p.nickname, idx, isHost: pid === room.hostId, isMe: pid === viewerId,
      ready: p.ready, left: !!p.left, score: p.score };
    if (r && room.phase === PHASE.SELECT) o.submitted = !!r.picks[pid];
    return o;
  });
  const view = {
    code: room.code, version: room.version, gameNo: room.gameNo, phase: room.phase, roundNo: room.roundNo,
    totalRounds: CONFIG.TOTAL_ROUNDS, hostId: room.hostId, meId: viewerId, serverNow: now,
    deadline: room.deadline, openAt: room.openAt, anim: room.anim,
    paused: room.paused ? { remainingMs: room.paused.remainingMs } : null,
    options: { ...room.options }, notice: room.notice, players,
    activeCount: active(room).length, adultsNeeded: room.phase === PHASE.LOBBY ? null : adultsNeeded(room),
    usedAdultIds: [...room.usedAdultIds], usedMoney: [...room.usedMoney],
    round: null,
    history: room.phase === PHASE.GAME_OVER ? room.history : [],
  };
  if (r) view.round = {
    money: r.money, adults: r.adults, participants: r.participants,
    myPicks: r.picks[viewerId] || null,
    result: [PHASE.RESULT, PHASE.ALLOWANCE, PHASE.STANDINGS].includes(room.phase) ? r.result : null,
  };
  if (room.phase === PHASE.GAME_OVER) view.ranking = ranking(room);
  return view;
}

function touch(room) { room.version += 1; room.updatedAt = Date.now(); }
function pad(n) { return String(n).padStart(2, '0'); }

module.exports = {
  CONFIG, PHASE, LABELS, ORDINALS, ADULTS, ADULT_BY_ID, GameError, setRng,
  createRoom, joinRoom, setReady, setNickname, removePlayer, setOptions, startGame,
  settle, checkMoney, checkAdults, setMoney, revealMoney, setAdults, revealAdults,
  saveDraft, submitPicks, tick, pauseTimer, resumeTimer, startAllowance, nextRound,
  leaveRoom, endGame, ranking, viewFor, adultsNeeded,
};
