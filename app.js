'use strict';
/* 세뱃돈 주세요! — 모바일 클라이언트
   화면은 서버가 보내 준 "내 시점 상태(view)"만 그립니다. 판정·정산은 모두 서버에서 처리합니다. */

const socket = io({ reconnectionDelayMax: 3000 });
// 혼자 테스트용: 주소 끝에 ?p=1, ?p=2 … 를 붙이면 탭마다 다른 플레이어로 접속
const SLOT = (new URLSearchParams(location.search).get('p') || '').replace(/[^0-9]/g, '').slice(0, 2);
const SFX = SLOT ? '.' + SLOT : '';
const LS_SESSION = 'sebae.session' + SFX, LS_BACKUP = 'sebae.backup' + SFX, LS_NICK = 'sebae.nick' + SFX;
const S = {
  session: readLS(LS_SESSION), view: null, adults: [], byId: {}, rules: null, frames: {},
  sel: [], phaseKey: '', dealDraft: { adults: [], money: '' }, homeMsg: '', busy: false,
  clockOffset: 0, showStatus: false, revealed: {}, revealTimer: null, viewCard: null, renameDraft: null, lastMsg: null,
};
const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);

function readLS(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeLS(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const won = (n) => `${n}원`;
const signed = (n) => n > 0 ? `+${n}` : `${n}`;
const $app = document.getElementById('app');
const L = (i) => (S.rules?.LABELS || 'ABCDE')[i];
const envName = (a, e) => `${L(a)}${e + 1}`;
const adultImg = (id) => `/cards/adult${pad(id)}.jpg`;
const moneyImg = (m) => `/cards/money${pad(m)}.jpg`;

// ── 통신 ───────────────────────────────────────────────────────────────────
function emit(ev, payload) {
  return new Promise((resolve) => {
    if (!socket.connected) { toast('서버와 연결이 끊겨 있습니다. 잠시 후 다시 시도해 주세요.'); return resolve({ ok: false }); }
    const t = setTimeout(() => resolve({ ok: false, timeout: true, error: '응답이 늦습니다. 다시 시도해 주세요.' }), 6000);
    socket.emit(ev, payload, (res) => { clearTimeout(t); resolve(res || { ok: false }); });
  });
}
async function act(type, args = {}) {
  if (S.busy) return {};
  S.busy = true; render();
  let res = await emit('action', { type, ...args });
  if (!res.ok && res.timeout) {
    toast('연결을 다시 잡는 중…', true);
    await reconnectNow();
    res = await emit('action', { type, ...args });
    if (!res.ok && /이미|지났/.test(res.error || '')) res = { ok: true };
  }
  S.busy = false;
  if (!res.ok && res.error) toast(res.error);
  render();
  return res;
}
async function reconnectNow() {
  socket.disconnect();
  await new Promise(r => { socket.once('connect', r); socket.connect(); setTimeout(r, 6000); });
  if (S.session && socket.connected) await emit('resume', { code: S.session.code, token: S.session.token });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.session) return;
  if (!socket.connected) socket.connect();
  else emit('resume', { code: S.session.code, token: S.session.token });
});
let toastTimer;
function toast(msg, ok = false) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'toast' + (ok ? ' ok' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
}

socket.on('connect', async () => { document.getElementById('conn').classList.add('hidden'); if (S.session) await resume(); else render(); });
socket.on('disconnect', () => {
  const el = document.getElementById('conn');
  el.textContent = '연결이 끊겼습니다. 다시 연결하는 중… (확정한 선택과 점수는 서버에 그대로 있습니다)';
  el.classList.remove('hidden');
});
socket.on('state', (msg) => applyState(msg));
function applyState(msg) {
  S.lastMsg = msg;
  const { view, backup } = msg;
  if (!S.session || view.code !== S.session.code || view.meId !== S.session.playerId) return;
  if (backup && backup.blob) {
    const old = readLS(LS_BACKUP);
    if (!old || old.code !== backup.code || old.version <= backup.version) writeLS(LS_BACKUP, backup);
  }
  S.clockOffset = view.serverNow - Date.now();
  const key = view.gameNo + ':' + view.phase + ':' + view.roundNo;
  if (key !== S.phaseKey) {
    S.phaseKey = key; S.sel = [];
    if (view.phase === 'DEAL_MONEY') S.dealDraft = { adults: [], money: '' };
    if (view.phase === 'DEAL_ADULTS') S.dealDraft = { adults: Array(view.adultsNeeded).fill(''), money: '' };
    if (view.phase !== 'ALLOWANCE' && window.MaknaeAnim) MaknaeAnim.stop();
    window.scrollTo(0, 0);
  }
  S.view = view;
  render();
}
async function resume() {
  const { code, token } = S.session;
  let res = await emit('resume', { code, token });
  if (!res.ok && res.code === 'NO_ROOM') {
    const b = readLS(LS_BACKUP);
    if (b && b.code === code) {
      res = await emit('restore', { code, token, blob: b.blob });
      if (res.ok) toast('서버가 재시작되어 휴대폰 백업으로 게임을 복원했습니다.', true);
      else if (res.code === 'EXISTS') res = await emit('resume', { code, token });
    }
  }
  if (!res.ok) {
    S.homeMsg = res.error ? `이전 게임에 다시 접속하지 못했습니다: ${res.error}` : '';
    if (['NO_ROOM', 'BAD_TOKEN', 'BAD_BACKUP'].includes(res.code)) { S.session = null; writeLS(LS_SESSION, null); }
    S.view = null;
  }
  render();
}
async function loadData() {
  const [a, r, f] = await Promise.all([fetch('/api/adults').then(x => x.json()), fetch('/api/rules').then(x => x.json()),
    fetch('/cards/frames.json').then(x => x.json()).catch(() => ({}))]);
  S.adults = a; S.byId = Object.fromEntries(a.map(x => [x.id, x])); S.rules = r; S.frames = f;
}

// 제한시간 · 7초 뒤 세배 시작
const serverNow = () => Date.now() + S.clockOffset;
function preOpen() { const v = S.view; return !!(v && v.phase === 'SELECT' && v.openAt && serverNow() < v.openAt); }
function remainingSec() {
  const v = S.view; if (!v) return null;
  if (v.paused) return Math.ceil(v.paused.remainingMs / 1000);
  if (!v.deadline) return null;
  return Math.max(0, Math.ceil((v.deadline - Math.max(serverNow(), v.openAt || 0)) / 1000));
}
function timerText() {
  const v = S.view; if (!v) return '';
  if (preOpen()) return `${Math.max(1, Math.ceil((v.openAt - serverNow()) / 1000))}초 뒤에 세배를 시작합니다`;
  const s = remainingSec(); return s == null ? '' : (v.paused ? '⏸ ' : '') + s + '초';
}
let wasPre = false;
setInterval(() => {
  const s = remainingSec(); const pre = preOpen();
  document.querySelectorAll('.cdv').forEach(x => { x.textContent = timerText(); x.classList.toggle('low', !pre && s != null && s <= 10 && !S.view.paused); });
  if (wasPre && !pre) render();
  wasPre = pre;
}, 200);
setInterval(() => {   // 시간이 끝났는데 갱신이 안 오면 스스로 다시 요청
  const v = S.view;
  if (!v || !S.session || !socket.connected || !v.deadline || v.paused) return;
  const over = Date.now() + S.clockOffset - v.deadline;
  if (over > 4000 && over < 60000 && !S.syncing) {
    S.syncing = true;
    emit('resume', { code: S.session.code, token: S.session.token }).finally(() => { setTimeout(() => { S.syncing = false; }, 4000); });
  }
}, 1000);

// ── 렌더링 ─────────────────────────────────────────────────────────────────
let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderNow(); });
}
function renderNow() {
  if (!S.rules) return;
  const v = S.view;
  const active = document.activeElement;
  const focusId = active && active.id; const caret = active && active.selectionStart;
  if (!S.session || !v) $app.innerHTML = homeHTML();
  else if (v.phase === 'LOBBY') $app.innerHTML = lobbyHTML(v);
  else $app.innerHTML = gameHTML(v);
  playAllowance(v);
  if (focusId) { const el = document.getElementById(focusId); if (el) { el.focus(); try { el.setSelectionRange(caret, caret); } catch {} } }
}
// 용돈 지급 장면: 모든 폰에서 같은 시각에 재생
function playAllowance(v) {
  if (!v || v.phase !== 'ALLOWANCE' || !v.anim || !window.MaknaeAnim) { if (window.MaknaeAnim && (!v || v.phase !== 'ALLOWANCE')) MaknaeAnim.stop(); return; }
  const res = v.round.result;
  const key = `${v.code}:${v.gameNo}:${v.roundNo}`;
  MaknaeAnim.play({ key, share: res.share, money: v.round.money, startAt: v.anim.startAt, endAt: v.anim.endAt, serverNow: serverNow(),
    payers: res.payerTitles.map(t => ({ name: nick(v, t.id), title: t.title })),
    maknae: res.maknae.map(id => nick(v, id)), exempt: res.exempt.map(id => nick(v, id)) });
}
const nick = (v, id) => v.players.find(p => p.id === id)?.nickname ?? '?';
// 카드 이미지에서 어른 그림만 잘라 보여 줌
function portrait(id) {
  const [fx, fy, fw, fh] = S.frames[id] || [0.2088, 0.1946, 0.5825, 0.4283];
  return `background-image:url(${adultImg(id)});background-size:${(100 / fw).toFixed(2)}% auto;` +
    `background-position:${(fx / (1 - fw) * 100).toFixed(2)}% ${(fy / (1 - fh) * 100).toFixed(2)}%`;
}
// 가족 서열: 누적 점수 높은 순. 최하위(공동 포함)는 막내
function familyOrder(v) {
  const ps = v.players.filter(p => !p.left);
  const min = Math.min(...ps.map(p => p.score));
  return ps.map(p => ({ p, rank: 1 + ps.filter(q => q.score > p.score).length, maknae: p.score === min && ps.some(q => q.score !== min) }))
    .sort((a, b) => a.rank - b.rank);
}

function homeHTML() {
  return `
  <div class="homehero">
    <div class="title">세뱃돈 주세요!</div><div class="sub" style="letter-spacing:.02em">형아~ 누나아~ 막내 용돈 좀 주라!</div>
    <div class="strip"><img src="${adultImg(1)}" style="--r:-6deg" alt=""><img src="${adultImg(38)}" style="--r:0deg;transform:translateY(-6px)" alt=""><img src="${moneyImg(15)}" style="--r:6deg" alt=""></div></div>
  ${S.session ? `<div class="card small muted">이전 방 ${esc(S.session.code)}에 다시 연결 중…</div>` : ''}
  ${S.homeMsg ? `<div class="card warnbox">${esc(S.homeMsg)}</div>` : ''}
  <div class="card"><h3>닉네임</h3>
    <input id="nick" type="text" maxlength="10" placeholder="예: 담온" value="${esc(readLS(LS_NICK) || (SLOT ? '테스트' + SLOT : ''))}" autocomplete="nickname"></div>
  <div class="card"><h3>방 참가하기</h3>
    <div class="row"><input id="code" type="text" maxlength="4" placeholder="방 코드 4자리" value="${esc(urlRoom || S.lastCode || '')}" style="text-transform:uppercase" autocapitalize="characters">
    <button class="teal" data-act="join" style="flex:0 0 auto">참가</button></div></div>
  ${urlRoom ? '' : `<div class="card"><h3>방장이라면: 새 게임방 만들기</h3>
    <button class="primary block" data-act="create" data-mode="offline">모여서 하기 (실물 카드)</button>
    <button class="blue block" data-act="create" data-mode="online" style="margin-top:8px">온라인으로 하기 (앱이 카드 뽑기)</button>
    <p class="small muted" style="margin:8px 0 0">온라인은 보이스톡 등을 켜 두고 하는 모드입니다. 용돈 카드와 어른 카드를 앱이 무작위로 뽑습니다.</p></div>`}
  <p class="small muted center">3~8명 · 8라운드 · 어른 카드 50장 + 동생 용돈 카드 15장</p>`;
}

function timerSelectHTML(v) {
  return `<div class="row wrap"><span class="grow">세배 시간</span>${S.rules.CONFIG.TIMER_CHOICES.map(t =>
    `<button class="sm ${v.options.timerSec === t ? 'teal' : 'ghost'}" data-act="timer" data-v="${t}">${timerLabel(t)}</button>`).join('')}</div>
    <p class="small muted" style="margin:6px 0 0">어른 카드 공개 7초 뒤 세배가 시작됩니다. 시간이 끝나면 고른 봉투까지만 인정합니다(1개만 골랐으면 1개만).</p>`;
}
function modeSelectHTML(v) {
  const on = v.options.mode === 'online';
  return `<div class="row wrap"><span class="grow">진행 방식</span>
    <button class="sm ${!on ? 'teal' : 'ghost'}" data-act="mode" data-v="offline">모여서(실물 카드)</button>
    <button class="sm ${on ? 'teal' : 'ghost'}" data-act="mode" data-v="online">온라인</button></div>
    <p class="small muted" style="margin:6px 0 0">${on ? '용돈 카드와 어른 카드를 앱이 무작위로 공개합니다.' : '실물 용돈 카드와 어른 카드를 뽑아 번호를 입력합니다.'}</p>`;
}
const timerLabel = (t) => t === 60 ? '1분' : t + '초';

function lobbyHTML(v) {
  const isHost = v.hostId === v.meId; const me = v.players.find(p => p.isMe);
  const n = v.players.length;
  const allReady = v.players.every(p => p.isHost || p.ready);
  const link = `${location.origin}/?room=${v.code}`;
  return `
  <div class="center"><div class="brand">세뱃돈 주세요! · 대기실</div>
    <div class="codebox">${esc(v.code)}</div>
    <img class="qr" src="/api/qr?code=${esc(v.code)}" alt="방 참가 QR코드">
    <div class="small muted">카메라로 QR을 찍거나 링크로 들어오세요</div>
    <div class="row" style="justify-content:center;margin-top:6px"><button class="sm ghost" data-act="share" data-link="${esc(link)}">링크 보내기</button></div></div>
  ${v.notice ? `<div class="card warnbox">${esc(v.notice)}</div>` : ''}
  <div class="card"><div class="spread"><h3>참가자 ${n}명</h3><span class="small muted">3~8명</span></div>
    <div class="plist">${v.players.map(p => `<div class="pl ${p.isMe ? 'me' : ''}"><div class="grow"><b>${esc(p.nickname)}</b>
      ${p.isHost ? '<span class="badge pink">방장</span>' : (p.ready ? '<span class="badge ok">레디</span>' : '<span class="badge">대기</span>')}
      ${p.online ? '' : '<span class="badge off">연결 끊김</span>'}</div>
      ${isHost && !p.isHost ? `<button class="sm ghost" data-act="kick" data-id="${p.id}" aria-label="내보내기">✕</button>` : ''}</div>`).join('')}</div></div>
  <div class="card"><h3>내 이름</h3><div class="row"><input id="rename" type="text" maxlength="10" value="${esc(S.renameDraft ?? me.nickname)}">
    <button class="teal" data-act="rename" style="flex:0 0 auto">반영</button></div>
    <p class="small muted">게임 시작 전까지 바꿀 수 있습니다. '← 뒤로'를 눌러 처음 화면에서 다시 들어와도 됩니다.</p></div>
  ${isHost ? `<div class="card">${modeSelectHTML(v)}<hr style="border:none;border-top:1px dashed var(--line);margin:12px 0">${timerSelectHTML(v)}</div>`
    : `<div class="card small muted">${v.options.mode === 'online' ? '온라인 모드(앱이 카드 뽑기)' : '모여서 하기(실물 카드)'} · 세배 시간 ${timerLabel(v.options.timerSec)}</div>`}
  <div class="actionbar"><div class="inner">
    <button class="ghost" data-act="leave">← 뒤로</button>
    ${isHost ? `<button class="primary" data-act="start" ${n >= 3 && n <= 8 && allReady && !S.busy ? '' : 'disabled'}>${allReady ? `게임 시작 (${n}명)` : '모두 레디하면 시작'}</button>`
      : `<button class="${me.ready ? 'ghost' : 'primary'}" data-act="ready" data-v="${me.ready ? 0 : 1}">${me.ready ? '레디 취소' : '레디'}</button>`}
  </div></div>`;
}

function topHTML(v) {
  const fam = familyOrder(v); const mine = fam.find(x => x.p.isMe);
  const myRank = mine ? (mine.maknae ? '막내' : `${mine.rank}위`) : '–';
  return `<div class="top">
    <div class="appbar"><div><div class="brand">세뱃돈 주세요!</div><div class="meta">ROUND ${v.roundNo} / ${v.totalRounds} · 방 ${esc(v.code)}</div></div>
      <span class="row"><button class="iconbtn" data-act="status">전체 현황</button><button class="iconbtn" data-act="leave">나가기</button></span></div>
    <div class="stats" style="grid-template-columns:repeat(3,1fr)">
      <div class="stat"><b>${v.players.find(p => p.isMe)?.score ?? 0}</b><span>내 누적(원)</span></div>
      <div class="stat hl"><b>${myRank}</b><span>가족 서열</span></div>
      <div class="stat"><b>${v.round?.money ? won(v.round.money) : '–'}</b><span>이번 동생 용돈</span></div>
    </div>
    <div class="board">${fam.map(({ p, rank, maknae }) => `<div class="bchip ${p.isMe ? 'me' : ''} ${rank === 1 && !maknae ? 'first' : ''}">
      <span class="br">${maknae ? '막' : rank}</span><span class="bn">${esc(p.nickname)}</span><span class="bs"><b>${p.score}</b>원</span></div>`).join('')}</div>${v.phase === 'SELECT' && (v.deadline || v.paused) ? `<div class="toptimer"><span>세배 ${preOpen() ? '' : '남은 시간'}</span><b class="cdv">${timerText()}</b></div>` : ''}</div>`;
}

function statusModalHTML(v) {
  if (!S.showStatus) return '';
  const fam = familyOrder(v);
  return `<div class="modal" data-act="closeStatus"><div class="sheet" data-stop="1">
    <div class="spread"><h2>가족 서열 (R${v.roundNo})</h2><button class="sm ghost" data-act="closeStatus">닫기</button></div>
    <p class="small muted">누적 점수가 높을수록 형·누나, 가장 낮으면 막내입니다.</p>
    <div class="plist">${fam.map(({ p, rank, maknae }) => `<div class="pl ${p.isMe ? 'me' : ''}">
      <div class="pri ${rank === 1 && !maknae ? 'first' : ''}">${maknae ? '막' : rank}</div>
      <div class="grow"><b>${esc(p.nickname)}</b>${p.isHost ? ' <span class="badge pink">방장</span>' : ''}${p.online ? '' : ' <span class="badge off">끊김</span>'}</div>
      <b>${p.score}원</b></div>`).join('')}</div></div></div>`;
}

function moneyBanner(v) {
  const m = v.round.money;
  return `<div class="money"><img src="${moneyImg(m)}" alt="" data-act="viewMoney" data-id="${m}"><div class="amt">${won(m)}</div>
    <div class="txt">이번 동생 용돈<br><span style="font-weight:600;color:var(--muted)">라운드 1등은 각자 ${won(m)}씩 막내에게 (1등이 막내면 면제)</span></div></div>`;
}

function adultHead(id, a) {
  const ad = S.byId[id];
  return `<div class="head"><div class="lbl">${L(a)}</div><div class="ph" style="${portrait(id)}" data-act="viewCard" data-id="${id}"></div>
    <div class="grow"><div class="nm">${esc(ad.name)}</div><div class="sum">No.${pad(id)} · 봉투 ${ad.envelopes.length}개 · 총 ${won(ad.envelopes.reduce((x, y) => x + y, 0))}</div></div>
    <button class="sm ghost" data-act="viewCard" data-id="${id}">카드</button></div>`;
}

function selectHTML(v) {
  const sel = S.sel; const pre = preOpen();
  const blocks = v.round.adults.map((id, a) => {
    const ad = S.byId[id];
    return `<div class="adult">${adultHead(id, a)}<div class="envs">${ad.envelopes.map((amt, e) => {
      const i = sel.findIndex(([x, y]) => x === a && y === e);
      return `<button class="env ${i >= 0 ? 'sel' : ''}" data-act="pick" data-a="${a}" data-e="${e}">
        ${i >= 0 ? `<span class="no">${i + 1}</span>` : ''}<span class="en">봉투 ${e + 1}</span><span class="ea">${won(amt)}</span></button>`;
    }).join('')}</div></div>`;
  }).join('');
  const slot = (i) => sel[i] ? `<span class="on">${i + 1}. ${envName(...sel[i])} · ${won(S.byId[v.round.adults[sel[i][0]]].envelopes[sel[i][1]])}</span>` : `<span>${i + 1}번째 봉투</span>`;
  const body = `${moneyBanner(v)}
    <div class="card" style="padding:10px 14px"><div class="small muted">어느 어른의 어느 자리에 세배할지 서로 다른 봉투를 최대 2개 고르세요. 같은 어른의 다른 봉투도 됩니다. 같은 봉투를 고른 사람끼리 나눠 받습니다(소수점 버림). 1개만 골라도 됩니다.</div>
    <div class="pickbar">${slot(0)}${slot(1)}</div></div>${blocks}`;
  const label = pre ? `<span class="cdv">${timerText()}</span>`
    : (sel.length === 2 ? `세배하기 · ${envName(...sel[0])} + ${envName(...sel[1])}` : sel.length === 1 ? `1개만 골라 세배하기 · ${envName(...sel[0])}` : '봉투를 고르세요') + ` · ⏱<span class="cdv">${timerText()}</span>`;
  const bar = `<button class="primary block" data-act="submit" ${sel.length && !S.busy && !pre ? '' : 'disabled'}>${label}</button>`;
  return { body, bar };
}
function timerBarHTML(v, label) {
  if (!v.deadline && !v.paused) return v.round?.overtime ? `<div class="card warnbox center">시간 종료 — 아직 고르지 않은 사람이 마저 고르면 바로 공개합니다.</div>` : '';
  return `<div class="timerbar"><div><div class="lbl">${label}</div><div class="small" style="opacity:.8">남은 시간</div></div><div id="cd" class="countdown">${remainingSec() ?? ''}초</div></div>`;
}

// 결과: 봉투별 공개 + 정산 단계
function envelopeResultHTML(v, res) {
  const byKey = Object.fromEntries(res.envelopes.map(x => [`${x.a}-${x.e}`, x]));
  return v.round.adults.map((id, a) => {
    const ad = S.byId[id];
    return `<div class="adult">${adultHead(id, a)}<div class="envs">${ad.envelopes.map((amt, e) => {
      const x = byKey[`${a}-${e}`];
      const mine = x && x.pickers.includes(v.meId);
      return `<div class="env res ${x ? '' : 'empty'} ${mine ? 'sel' : ''}"><span class="en">봉투 ${e + 1}</span><span class="ea">${won(amt)}</span>
        ${x ? `<span class="each">${x.pickers.length > 1 ? `${x.pickers.length}명 · ${won(x.each)}씩` : `${won(x.each)} 독차지`}${x.burned ? ` · ${x.burned}원 소멸` : ''}</span>
        <span class="who">${x.pickers.map(id2 => esc(nick(v, id2))).join(', ')}</span>` : '<span class="who">아무도 안 고름</span>'}</div>`;
    }).join('')}</div></div>`;
  }).join('');
}
function settlementHTML(v, res, money) {
  const N = (ids) => ids.map(id => esc(nick(v, id))).join(', ') || '없음';
  const row = Object.fromEntries(res.rows.map(r => [r.playerId, r]));
  const payLine = res.payers.length ? `<b>${N(res.payers)}</b> → 각자 ${won(money)}씩, 총 ${won(res.total)}` : '<b>없음</b>';
  return `<div class="card"><h3>📣 이번 라운드 발표</h3><ol class="steps2">
    <li><div>라운드 1등: <b>${N(res.firsts)}</b> <span class="small muted">(세뱃돈 ${won(res.maxReceipt)})</span></div></li>
    <li><div>막내(세뱃돈 반영 후 꼴찌): <b>${N(res.maknae)}</b> <span class="small muted">(${won(row[res.maknae[0]].pre)})</span></div></li>
    ${res.exempt.length ? `<li><div>면제: <b>${N(res.exempt)}</b> <span class="small muted">(1등이면서 막내)</span></div></li>` : ''}
    <li><div>막내에게 용돈을 줘야 할 사람: ${payLine}</div></li>
    <li><div>막내가 받을 용돈: ${res.share ? `<b>${N(res.maknae)}</b> 각자 ${won(res.share)}${res.allowanceBurned ? ` <span class="small muted">(나머지 ${won(res.allowanceBurned)} 소멸)</span>` : ''}` : '<b>0원</b>'}</div></li>
  </ol></div>`;
}
function scoreTableHTML(v, res, after) {
  const rows = [...res.rows].sort((a, b) => after ? b.final - a.final : b.pre - a.pre);
  const tags = (r) => `${r.isFirst ? '<span class="tag2 first">1등</span>' : ''}${r.isMaknae ? '<span class="tag2 mak">막내</span>' : ''}${r.exempt ? '<span class="tag2 ex">면제</span>' : ''}`;
  return `<div class="card"><h3>${after ? '용돈 반영 후 순위' : '이번 라운드 세뱃돈'}</h3><table class="t"><tr><th>이름</th><th>세뱃돈</th><th>${after ? '용돈' : '누적'}</th>${after ? '<th>최종</th>' : ''}</tr>
    ${rows.map(r => `<tr><td>${r.playerId === v.meId ? '<b>' : ''}${esc(nick(v, r.playerId))}${r.playerId === v.meId ? '</b>' : ''}${tags(r)}</td>
      <td>${r.receipt}</td>${after ? `<td>${r.delta ? `<span class="delta ${r.delta > 0 ? 'plus' : 'minus'}">${signed(r.delta)}</span>` : '0'}</td><td><b>${r.final}</b></td>` : `<td><b>${r.pre}</b></td>`}</tr>`).join('')}</table></div>`;
}
function myBannerHTML(v, res) {
  const r = res.rows.find(x => x.playerId === v.meId);
  if (!r) return '';
  const line = r.picks.length ? r.picks.map((p, i) => `${envName(...p)} ${won(r.got[i])}`).join(' + ') : '고른 봉투 없음';
  let extra = '';
  if (r.timedOut) extra = r.picks.length ? '시간 종료 — 고른 봉투까지만 인정' : '시간 안에 봉투를 고르지 못했어요';
  let role = '';
  if (r.exempt) role = '라운드 1등이지만 막내라서 용돈 면제!';
  else if (r.isFirst) role = `라운드 1등! 막내에게 용돈 ${won(v.round.money)}을 줘야 해요`;
  else if (r.isMaknae) role = '막내 당첨! 곧 용돈을 받아요';
  return `<div class="banner ${r.isFirst && !r.exempt ? 'lose' : 'win'}"><div class="head">이번 세뱃돈 ${won(r.receipt)}</div>
    <div class="detail">${line}${extra ? `<br><span class="small">${extra}</span>` : ''}${role ? `<br><b>${role}</b>` : ''}<br>누적 ${won(r.before)} → <b>${won(r.pre)}</b> (용돈 반영 전)</div></div>`;
}

function gameHTML(v) {
  const isHost = v.hostId === v.meId;
  const online = v.options.mode === 'online';
  let body = '', bar = '';
  const wait = (t) => `<button disabled>${esc(t)}</button>`;
  const hostName = nick(v, v.hostId);
  switch (v.phase) {
    case 'DEAL_MONEY': {
      const head = `<div class="card center"><div class="small muted">ROUND ${v.roundNo} / ${v.totalRounds}</div><h2>① 동생 용돈 카드</h2>
        <p class="small muted">이번 라운드 1등이 막내에게 줄 용돈을 먼저 공개합니다.</p></div>`;
      if (isHost && online) {
        body = head; bar = `<button class="primary" data-act="revealMoney" ${S.busy ? 'disabled' : ''}>용돈 카드 공개</button>`;
      } else if (isHost) {
        const d = S.dealDraft; const m = Number(d.money);
        let err = '';
        if (d.money !== '' && (m < 1 || m > 15)) err = '동생 용돈은 1~15원입니다.';
        else if (d.money !== '' && v.usedMoney.includes(m)) err = `동생 용돈 ${m}원 카드는 이미 사용했습니다.`;
        const ok = !err && m >= 1 && m <= 15;
        body = head + `<div class="card"><p class="small muted">용돈 더미에서 1장 공개하고 금액을 입력하세요.</p>
          <div class="row"><input id="moneyIn" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${esc(d.money)}" placeholder="1~15" style="max-width:120px;text-align:center">
          <span class="grow small muted">사용한 금액: ${v.usedMoney.length ? v.usedMoney.join(', ') + '원' : '없음'}</span>
          ${ok ? `<img src="${moneyImg(m)}" alt="" style="width:64px;border-radius:8px;box-shadow:var(--shadow)">` : ''}</div>
          ${err ? `<div class="warnbox">${esc(err)}</div>` : ''}</div>`;
        bar = `<button class="primary" data-act="setMoney" ${ok && !S.busy ? '' : 'disabled'}>용돈 카드 공개</button>`;
      } else { body = head + `<div class="card center muted">${esc(hostName)}(방장)님이 용돈 카드를 공개하는 중…</div>`; bar = wait('용돈 카드 공개를 기다리는 중'); }
      break;
    }
    case 'DEAL_ADULTS': {
      const k = v.adultsNeeded;
      const head = `<div class="card center reveal-money"><div class="small muted">ROUND ${v.roundNo} · 이번 동생 용돈</div>
        <img src="${moneyImg(v.round.money)}" alt="" style="width:120px;border-radius:12px;box-shadow:var(--shadow);margin:8px 0" data-act="viewMoney" data-id="${v.round.money}">
        <div class="bigq">라운드 1등은 막내에게 <span style="color:var(--pink)">${won(v.round.money)}</span>씩!</div></div>
        <div class="card center"><h2>② 어른 카드 ${k}장</h2><p class="small muted">공개되면 7초 뒤에 세배를 시작합니다.</p></div>`;
      if (isHost && online) {
        body = head; bar = `<button class="primary" data-act="revealAdults" ${S.busy ? 'disabled' : ''}>어른 카드 공개</button>`;
      } else if (isHost) {
        const d = S.dealDraft; const ids = d.adults.map(Number);
        let err = '';
        for (const id of ids) if (id && !S.byId[id]) err = '어른 카드 번호는 01~50입니다.';
        for (const id of ids) if (v.usedAdultIds.includes(id)) err = `${pad(id)}번 어른 카드는 이미 사용했습니다.`;
        if (new Set(ids.filter(Boolean)).size !== ids.filter(Boolean).length) err = '같은 어른 카드를 두 번 입력했습니다.';
        const ok = !err && ids.length === k && ids.every(id => S.byId[id]);
        body = head + `<div class="card"><p class="small muted">어른 카드를 ${k}장 뽑아 공개하고, 왼쪽부터 A·B·C… 순서로 번호를 입력하세요.</p>
          <div class="dealgrid">${d.adults.map((x, i) => `<label>${L(i)}<input id="adult${i}" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${esc(x)}" placeholder="번호"></label>`).join('')}</div>
          <div class="dealprev">${ids.filter(id => S.byId[id] && !v.usedAdultIds.includes(id)).map(id => `<img src="${adultImg(id)}" alt="">`).join('')}</div>
          ${err ? `<div class="warnbox">${esc(err)}</div>` : ''}</div>`;
        bar = `<button class="primary" data-act="setAdults" ${ok && !S.busy ? '' : 'disabled'}>어른 카드 공개 → 7초 뒤 세배</button>`;
      } else { body = head; bar = wait('어른 카드 공개를 기다리는 중'); }
      break;
    }
    case 'SELECT': {
      const parts = v.players.filter(p => !p.left && v.round.participants.includes(p.id));
      const done = parts.filter(p => p.submitted).length;
      if (v.round.myPicks) {
        const mp = v.round.myPicks;
        body = `${moneyBanner(v)}<div class="card center"><h2>세배 완료</h2>
          <p>내 봉투: ${mp.map(p => `<b>${envName(...p)}</b> (${won(S.byId[v.round.adults[p[0]]].envelopes[p[1]])})`).join(' + ')}</p>
          <p class="muted">모두 세배하거나 시간이 끝나면 동시에 공개됩니다.</p><div class="bigq">${done} / ${parts.length}</div>
          <p class="small muted">아직: ${parts.filter(p => !p.submitted).map(p => esc(p.nickname)).join(', ') || '없음'}</p></div>`;
        bar = `<button disabled>공개를 기다리는 중 · ⏱<span class="cdv">${timerText()}</span></button>`;
      } else ({ body, bar } = selectHTML(v));
      if (isHost && (v.deadline || v.paused) && !preOpen()) body = `<div class="card row"><span class="grow small">방장: 시간 ${v.paused ? '일시정지 중' : '진행 중'}</span>${v.paused
        ? '<button class="sm teal" data-act="resume">▶ 다시 시작</button>' : '<button class="sm ghost" data-act="pause">⏸ 일시정지</button>'}</div>` + body;
      if (v.paused) body = `<div class="card warnbox center">⏸ 방장이 시간을 멈췄습니다. 선택은 계속할 수 있습니다.</div>` + body;
      break;
    }
    case 'RESULT': {
      const res = v.round.result;
      body = myBannerHTML(v, res) + settlementHTML(v, res, v.round.money) + scoreTableHTML(v, res, false)
        + `<h3 style="margin:16px 2px 0">봉투 공개</h3>` + envelopeResultHTML(v, res);
      bar = isHost ? `<button class="primary" data-act="startAllowance" ${S.busy ? 'disabled' : ''}>🧧 용돈 지급 타임!</button>` : wait(`${hostName}(방장)님이 용돈 지급 타임을 열면 다 같이 봅니다`);
      break;
    }
    case 'ALLOWANCE': {
      body = `<div class="card center"><h2>🧧 용돈 지급 타임!</h2><p class="muted">막내의 반응을 다 같이 지켜보세요…</p></div>`;
      bar = wait('잠시 후 순위가 나옵니다');
      break;
    }
    case 'STANDINGS': {
      const res = v.round.result;
      const last = v.roundNo >= v.totalRounds;
      body = `<div class="card center"><div class="small muted">ROUND ${v.roundNo} / ${v.totalRounds}</div><h2>용돈까지 반영한 현재 순위</h2></div>`
        + familyHTML(v) + scoreTableHTML(v, res, true);
      bar = isHost ? `<button class="primary" data-act="nextRound" ${S.busy ? 'disabled' : ''}>${last ? '최종 순위 보기' : `다음 라운드(R${v.roundNo + 1})로`}</button>`
        : wait(last ? '방장이 최종 순위를 엽니다' : '방장이 다음 라운드로 넘깁니다');
      break;
    }
    case 'GAME_OVER': {
      body = gameOverHTML(v);
      bar = `<button class="ghost" data-act="leave">나가기</button>` + (isHost ? `<button class="primary" data-act="endGame" data-quiet="1">대기실로 (다시 하기)</button>` : wait('방장이 다시 하기를 누르면 대기실로'));
      break;
    }
  }
  const takeover = v.canTakeHost && !isHost ? `<div class="card warnbox">방장 연결이 끊겼습니다. <button class="sm teal" data-act="takeHost">방장 권한 가져오기</button></div>` : '';
  const hostTools = v.phase !== 'GAME_OVER' && isHost ? `<details class="card small"><summary>방장 메뉴</summary>
    <p><button class="sm" style="background:var(--lose);color:#fff" data-act="endGame">전체 게임 종료 → 대기실로</button>
    <span class="muted">설명용 플레이를 끝내고 처음부터 다시 할 때</span></p>
    <p>방장 넘기기: ${v.players.filter(p => !p.isMe && !p.left).map(p => `<button class="sm ghost" data-act="giveHost" data-id="${p.id}">${esc(p.nickname)}</button>`).join(' ')}</p></details>` : '';
  let popup = '';
  const rkey = `${v.code}:${v.gameNo}:${v.roundNo}`;
  if (v.phase === 'SELECT' && preOpen() && !S.revealed[rkey]) {
    popup += `<div class="reveal"><div class="lbl">ROUND ${v.roundNo} · 세배하러 가자!</div>
      <div class="revealrow">${v.round.adults.map(id => `<img src="${adultImg(id)}" alt="">`).join('')}<img src="${moneyImg(v.round.money)}" alt=""></div>
      <div class="prebig"><b class="cdv">${timerText()}</b></div>
      <button class="ghost" data-act="closeReveal" data-k="${rkey}">닫고 봉투 미리 보기</button></div>`;
  }
  if (S.viewCard) popup += `<div class="modal" data-act="closeCard"><div class="sheet" data-stop="1"><div class="spread"><h2>카드</h2><button class="sm ghost" data-act="closeCard">닫기</button></div>
    <img class="cardview" src="${S.viewCard}" alt=""></div></div>`;
  return `${v.phase === 'GAME_OVER' ? '' : topHTML(v)}${takeover}${body}${hostTools}
    <div class="actionbar"><div class="inner">${bar}</div></div>${popup}${statusModalHTML(v)}`;
}
// 가족 서열 카드(첫째·둘째… / 막내)
function familyHTML(v) {
  const ORD = ['첫째', '둘째', '셋째', '넷째', '다섯째', '여섯째', '일곱째', '여덟째'];
  return `<div class="card"><div class="plist">${familyOrder(v).map(({ p, rank, maknae }) => `<div class="pl ${p.isMe ? 'me' : ''}">
    <div class="pri ${rank === 1 && !maknae ? 'first' : ''}">${maknae ? '막' : rank}</div>
    <div class="grow"><b>${esc(p.nickname)}</b> <span class="small muted">${maknae ? '막내' : ORD[rank - 1] || rank + '위'}</span></div><b>${won(p.score)}</b></div>`).join('')}</div></div>`;
}

function gameOverHTML(v) {
  const rk = v.ranking;
  const winners = rk.filter(r => r.rank === 1);
  return `<div class="center" style="margin:16px 0"><div class="brand">세뱃돈 주세요! · FINAL</div>
    <div class="title rank1 namefont">${winners.map(w => esc(w.nickname)).join(' · ')}</div>
    <div class="muted">${winners.length > 1 ? '공동 우승!' : '우승!'} (${won(winners[0].score)})</div></div>
    <div class="card"><table class="t"><tr><th>순위</th><th>최종</th><th>1등</th><th>막내</th></tr>
    ${rk.map(r => `<tr><td>${r.rank}. ${esc(r.nickname)}</td><td><b>${r.score}</b></td><td>${r.rounds.filter(x => x.isFirst).length}회</td><td>${r.rounds.filter(x => x.isMaknae).length}회</td></tr>`).join('')}</table>
    <p class="small muted">최종 동점은 공동 승리입니다.</p></div>
    ${rk.map(r => `<details class="card"><summary><b>${esc(r.nickname)}</b>의 라운드 기록</summary>
      <table class="t"><tr><th>R</th><th>수령</th><th>용돈 전</th><th>용돈</th><th>최종</th></tr>
      ${r.rounds.map(x => `<tr><td>${x.roundNo}${x.isFirst ? ' 1등' : ''}${x.isMaknae ? ' 막내' : ''}</td><td>${x.receipt}</td><td>${x.pre}</td><td>${signed(x.delta)}</td><td><b>${x.final}</b></td></tr>`).join('')}</table></details>`).join('')}
    <div class="card"><button class="sm ghost" data-act="copyLog">전체 기록 복사(플레이테스트 메모용)</button></div>`;
}

// ── 입력 처리 ─────────────────────────────────────────────────────────────
let draftTimer = null;
function sendDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { const v = S.view; if (v && v.phase === 'SELECT') emit('action', { type: 'draft', roundNo: v.roundNo, picks: S.sel }); }, 300);
}
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'nick') writeLS(LS_NICK, t.value);
  if (t.id === 'rename') S.renameDraft = t.value;
  if (/^adult\d$/.test(t.id)) { S.dealDraft.adults[Number(t.id.slice(5))] = t.value.replace(/\D/g, '').slice(0, 2); render(); }
  if (t.id === 'moneyIn') { S.dealDraft.money = t.value.replace(/\D/g, '').slice(0, 2); render(); }
});
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-stop]') && !e.target.closest('[data-act]')) return;
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const a = b.dataset.act, v = S.view;
  switch (a) {
    case 'create': case 'join': {
      const nickname = document.getElementById('nick').value.trim();
      if (!nickname) return toast('닉네임을 입력해 주세요.');
      const payload = { nickname };
      if (a === 'create') payload.mode = b.dataset.mode === 'online' ? 'online' : 'offline';
      if (a === 'join') { payload.code = document.getElementById('code').value.trim().toUpperCase(); if (payload.code.length !== 4) return toast('방 코드 4자리를 입력해 주세요.'); }
      S.session = null;
      const res = await emit(a, payload);
      if (!res.ok) return toast(res.error || '실패했습니다.');
      S.session = { code: res.code, token: res.token, playerId: res.playerId }; S.homeMsg = '';
      writeLS(LS_SESSION, S.session); writeLS(LS_BACKUP, null);
      if (urlRoom) history.replaceState(null, '', SLOT ? '/?p=' + SLOT : '/');
      if (S.lastMsg) applyState(S.lastMsg);
      return;
    }
    case 'leave':
      if (v && !['LOBBY', 'GAME_OVER'].includes(v.phase) && !window.confirm('게임 중에 나가면 이번 게임에 다시 들어올 수 없습니다. 나갈까요?')) return;
      if (v) S.lastCode = v.code;
      await emit('leaveRoom', {});
      S.session = null; S.view = null; writeLS(LS_SESSION, null); writeLS(LS_BACKUP, null);
      return render();
    case 'share': {
      const link = b.dataset.link;
      if (navigator.share) { try { await navigator.share({ title: '세뱃돈 주세요!', text: `방 코드 ${v.code}`, url: link }); } catch {} return; }
      try { await navigator.clipboard.writeText(link); toast('링크를 복사했습니다. 단톡방에 붙여 넣으세요.', true); } catch { toast(link); }
      return;
    }
    case 'rename': {
      const name = (S.renameDraft ?? '').trim();
      if (!name) return toast('이름을 입력해 주세요.');
      const r = await act('setNickname', { nickname: name });
      if (r.ok) { S.renameDraft = null; writeLS(LS_NICK, name); toast('이름을 바꿨습니다.', true); render(); }
      return;
    }
    case 'ready': return act('setReady', { ready: b.dataset.v === '1' });
    case 'kick': return act('removePlayer', { playerId: b.dataset.id });
    case 'timer': return act('setOptions', { timerSec: Number(b.dataset.v) });
    case 'start': return act('startGame');
    case 'mode': return act('setOptions', { mode: b.dataset.v });
    case 'setMoney': return act('setMoney', { money: Number(S.dealDraft.money), roundNo: v.roundNo });
    case 'revealMoney': return act('revealMoney', { roundNo: v.roundNo });
    case 'setAdults': return act('setAdults', { adultIds: S.dealDraft.adults.map(Number), roundNo: v.roundNo });
    case 'revealAdults': return act('revealAdults', { roundNo: v.roundNo });
    case 'startAllowance': return act('startAllowance', { roundNo: v.roundNo });
    case 'nextRound': return act('nextRound', { roundNo: v.roundNo });
    case 'pick': {
      const pa = Number(b.dataset.a), pe = Number(b.dataset.e);
      const i = S.sel.findIndex(([x, y]) => x === pa && y === pe);
      if (i >= 0) S.sel.splice(i, 1);
      else { if (S.sel.length >= 2) S.sel.shift(); S.sel.push([pa, pe]); }
      sendDraft();
      return render();
    }
    case 'submit': return act('submit', { roundNo: v.roundNo, picks: S.sel });
    case 'pause': return act('pause');
    case 'resume': return act('resume');
    case 'endGame':
      if (!b.dataset.quiet && !window.confirm('전체 게임을 종료하고 대기실로 돌아갈까요?\n모든 점수가 처음 상태로 돌아갑니다.')) return;
      return act('endGame');
    case 'closeReveal': S.revealed[b.dataset.k] = 1; clearTimeout(S.revealTimer); S.revealTimer = null; return render();
    case 'viewCard': S.viewCard = adultImg(Number(b.dataset.id)); return render();
    case 'viewMoney': S.viewCard = moneyImg(Number(b.dataset.id)); return render();
    case 'closeCard': S.viewCard = null; return render();
    case 'status': S.showStatus = true; return render();
    case 'closeStatus': S.showStatus = false; return render();
    case 'takeHost': return act('takeHost');
    case 'giveHost': return act('giveHost', { playerId: b.dataset.id });
    case 'copyLog': {
      const lines = v.ranking.map(r => `${r.nickname}: ` + r.rounds.map(x => `R${x.roundNo} ${x.receipt}/${signed(x.delta)}→${x.final}`).join(' | '));
      try { await navigator.clipboard.writeText(lines.join('\n')); toast('기록을 복사했습니다.', true); } catch { toast('복사할 수 없는 브라우저입니다.'); }
    }
  }
});

loadData().then(render).catch(() => { $app.innerHTML = '<div class="card warnbox">데이터를 불러오지 못했습니다. 새로고침해 주세요.</div>'; });
