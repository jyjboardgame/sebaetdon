'use strict';
/* 세뱃돈 주세요! — 용돈 지급 장면(막내 리액션 19단계)
   0원 시무룩 · 1~15원 한 단계씩 · 16~20 · 21~25 · 26원 이상. 그림은 모두 코드로 그린 오리지널 캐릭터. */
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rand = (a, b) => a + Math.random() * (b - a);

  function levelOf(amount) {
    if (amount <= 0) return 0;
    if (amount <= 15) return amount;
    if (amount <= 20) return 16;
    if (amount <= 25) return 17;
    return 18;
  }

  // 단계별 연출: face(표정) · move(몸동작) · fx(효과 [종류, 개수]) · bg(배경) · shout(외침) · extra
  const LV = [
    /* 0  */ { face: 'sad', move: 'slump', fx: [['rain', 26]], bg: 'gloom', shout: '…힝' },
    /* 1  */ { face: 'smile', move: 'bow', fx: [['spark', 3]], shout: '감사합니다…' },
    /* 2  */ { face: 'smile', move: 'blush', fx: [['heart', 3]], shout: '헤헤' },
    /* 3  */ { face: 'grin', move: 'nod', fx: [['coin', 4]], shout: '고마워요!' },
    /* 4  */ { face: 'grin', move: 'hop1', fx: [['heart', 6]], shout: '오예!' },
    /* 5  */ { face: 'open', move: 'hop2', fx: [['heart', 10], ['spark', 6]], shout: '야호!' },
    /* 6  */ { face: 'open', move: 'clap', fx: [['heart', 10], ['spark', 10]], shout: '짝짝짝!' },
    /* 7  */ { face: 'open', move: 'jump', fx: [['coin', 14], ['spark', 8]], shout: '우와아!' },
    /* 8  */ { face: 'star', move: 'wiggle', fx: [['coin', 14], ['spark', 16]], shout: '반짝반짝!' },
    /* 9  */ { face: 'star', move: 'spin1', fx: [['confetti', 30], ['coin', 10]], shout: '빙글빙글~' },
    /* 10 */ { face: 'open', move: 'bigjump', fx: [['confetti', 45], ['heart', 12]], shout: '와아아아!!', bg: 'warm' },
    /* 11 */ { face: 'star', move: 'run', fx: [['star', 24], ['confetti', 30]], shout: '신난다!!', bg: 'warm', shake: 'soft' },
    /* 12 */ { face: 'star', move: 'jumpspin', fx: [['firework', 2], ['confetti', 40]], shout: '최고예요!!', bg: 'night' },
    /* 13 */ { face: 'joycry', move: 'spin2', fx: [['confetti', 60], ['heart', 20], ['firework', 2]], shout: '감동이에요ㅠㅠ', bg: 'night' },
    /* 14 */ { face: 'star', move: 'backflip', fx: [['firework', 4], ['confetti', 60], ['coin', 16]], shout: '공중제비!!!', bg: 'night', shake: 'soft' },
    /* 15 */ { face: 'cool', move: 'kingdance', fx: [['confetti', 80], ['money', 26], ['firework', 3]], shout: '킹받는 댄스 타임 🕺', bg: 'disco', dance: true },
    /* 16 */ { face: 'cool', move: 'kingdance2', fx: [['money', 50], ['confetti', 90], ['firework', 5]], shout: '플렉스 댄스!!! 💸', bg: 'disco', dance: true, shake: 'mid', spot: true },
    /* 17 */ { face: 'star', move: 'rocket', fx: [['firework', 9], ['money', 50], ['star', 40]], shout: '하늘을 날아요!!! 🚀', bg: 'rainbow', shake: 'mid', rainbow: true },
    /* 18 */ { face: 'cool', move: 'kingdance2', fx: [['firework', 14], ['money', 80], ['confetti', 120], ['star', 40]], shout: '용돈 폭발 파티!!! 👑', bg: 'strobe', dance: true, shake: 'hard', crown: true, clones: true, spot: true },
  ];

  // 막내 캐릭터(색동 한복, 단발머리) — 표정만 바꿔 끼움
  function face(kind) {
    const eyes = {
      sad: '<path d="M38 52q6 -4 12 0M70 52q6 -4 12 0" class="ln"/><path d="M44 58q0 8 -3 12" stroke="#7cc6ff" stroke-width="3" fill="none" class="tear"/>',
      smile: '<path d="M38 54q6 -6 12 0M70 54q6 -6 12 0" class="ln"/>',
      grin: '<circle cx="44" cy="53" r="4.5" fill="#3a2418"/><circle cx="76" cy="53" r="4.5" fill="#3a2418"/><circle cx="45.5" cy="51.5" r="1.5" fill="#fff"/><circle cx="77.5" cy="51.5" r="1.5" fill="#fff"/>',
      open: '<circle cx="44" cy="52" r="5.5" fill="#3a2418"/><circle cx="76" cy="52" r="5.5" fill="#3a2418"/><circle cx="46" cy="50" r="2" fill="#fff"/><circle cx="78" cy="50" r="2" fill="#fff"/>',
      star: '<path d="M44 44l2.6 5.4 5.9.8-4.3 4.1 1 5.8L44 57.3l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="#FFC93C" stroke="#E08A00" stroke-width="1"/><path d="M76 44l2.6 5.4 5.9.8-4.3 4.1 1 5.8L76 57.3l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="#FFC93C" stroke="#E08A00" stroke-width="1"/>',
      joycry: '<path d="M38 54q6 -6 12 0M70 54q6 -6 12 0" class="ln"/><path d="M40 58q-3 10 -6 16M80 58q3 10 6 16" stroke="#7cc6ff" stroke-width="4" fill="none" class="tear"/>',
      cool: '<rect x="32" y="45" width="24" height="13" rx="5" fill="#111"/><rect x="64" y="45" width="24" height="13" rx="5" fill="#111"/><path d="M56 50h8" stroke="#111" stroke-width="3"/><path d="M36 48l6 -2" stroke="#fff" stroke-width="2" opacity=".7"/>',
    }[kind];
    const mouth = {
      sad: '<path d="M52 76q8 -7 16 0" class="ln"/>',
      smile: '<path d="M52 72q8 7 16 0" class="ln"/>',
      grin: '<path d="M50 70q10 12 20 0z" fill="#B23A48"/>',
      open: '<ellipse cx="60" cy="74" rx="9" ry="8" fill="#B23A48"/><ellipse cx="60" cy="78" rx="5" ry="3" fill="#ff8fa3"/>',
      star: '<path d="M48 69q12 16 24 0z" fill="#B23A48"/><path d="M52 70h16" stroke="#fff" stroke-width="3"/>',
      joycry: '<path d="M48 68q12 18 24 0z" fill="#B23A48"/>',
      cool: '<path d="M50 72q10 6 22 -3" class="ln"/>',
    }[kind];
    return eyes + mouth;
  }
  function kidSVG(kind, crown) {
    return `<svg class="kid" viewBox="0 0 120 170" aria-hidden="true">
      <g class="kid-body">
        <ellipse cx="60" cy="164" rx="30" ry="5" fill="rgba(0,0,0,.15)" class="shadow"/>
        <g class="arm arm-l"><path d="M34 100q-16 10 -18 26" stroke-width="13" stroke-linecap="round" fill="none" stroke="url(#saek)"/><circle cx="16" cy="128" r="6" fill="#FFE0C7"/></g>
        <g class="arm arm-r"><path d="M86 100q16 10 18 26" stroke-width="13" stroke-linecap="round" fill="none" stroke="url(#saek)"/><circle cx="104" cy="128" r="6" fill="#FFE0C7"/></g>
        <path d="M36 96q24 -10 48 0l8 58h-64z" fill="#F7E7C8"/>
        <path d="M60 92l-14 22h28z" fill="#C2454F"/>
        <path d="M32 140h56l4 16h-64z" fill="#C2454F"/>
        <circle cx="60" cy="58" r="38" fill="#FFE0C7"/>
        <path d="M22 56q0 -42 38 -42t38 42q-6 -18 -20 -22q-8 10 -18 8q-12 -2 -16 -10q-16 6 -22 24z" fill="#3a2418"/>
        <circle cx="36" cy="66" r="7" fill="#FF9AAE" opacity=".7" class="cheek"/><circle cx="84" cy="66" r="7" fill="#FF9AAE" opacity=".7" class="cheek"/>
        ${face(kind)}
        ${crown ? '<path d="M38 24l8 -16 8 12 6 -16 6 16 8 -12 8 16z" fill="#FFC93C" stroke="#C98A1E" stroke-width="2"/>' : ''}
      </g>
      <defs><linearGradient id="saek" x1="0" x2="1"><stop offset="0" stop-color="#E9455A"/><stop offset=".25" stop-color="#FFC93C"/><stop offset=".5" stop-color="#3CB371"/><stop offset=".75" stop-color="#3D7BE0"/><stop offset="1" stop-color="#B05CE0"/></linearGradient></defs>
    </svg>`;
  }

  const FX_EMOJI = { heart: ['❤️', '💖', '💕'], coin: ['🪙'], spark: ['✨'], star: ['⭐', '🌟'], money: ['💸', '💵', '🧧'] };
  function spawnFx(layer, kind, count, dur) {
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      const delay = rand(0, dur * 0.75);
      if (kind === 'rain') {
        el.className = 'fx-rain'; el.style.left = rand(0, 100) + '%'; el.style.animationDelay = delay + 'ms';
        el.style.animationDuration = rand(600, 1000) + 'ms';
      } else if (kind === 'confetti') {
        el.className = 'fx-conf'; el.style.left = rand(0, 100) + '%';
        el.style.background = ['#E9455A', '#FFC93C', '#3CB371', '#3D7BE0', '#B05CE0', '#FF8A00'][i % 6];
        el.style.setProperty('--dx', rand(-60, 60) + 'px'); el.style.setProperty('--rot', rand(360, 1080) + 'deg');
        el.style.animationDelay = delay + 'ms'; el.style.animationDuration = rand(1600, 2600) + 'ms';
      } else if (kind === 'firework') {
        el.className = 'fx-fw'; el.style.left = rand(10, 90) + '%'; el.style.top = rand(8, 45) + '%';
        el.style.setProperty('--c', ['#FFC93C', '#FF6B9A', '#7CE0FF', '#B7FF6B', '#FFFFFF'][i % 5]);
        el.style.animationDelay = rand(0, dur * 0.8) + 'ms';
        for (let k = 0; k < 12; k++) { const r = document.createElement('i'); r.style.setProperty('--a', (k * 30) + 'deg'); el.appendChild(r); }
      } else {
        const list = FX_EMOJI[kind]; el.textContent = list[i % list.length];
        el.className = kind === 'money' ? 'fx-fall' : 'fx-up';
        el.style.left = rand(4, 96) + '%'; el.style.fontSize = rand(18, kind === 'money' ? 34 : 28) + 'px';
        el.style.setProperty('--dx', rand(-40, 40) + 'px');
        el.style.animationDelay = delay + 'ms'; el.style.animationDuration = rand(1200, 2200) + 'ms';
      }
      layer.appendChild(el);
    }
  }

  // payers: [{name, title}], maknae: [names], share: 막내 1명이 받는 돈, money: 용돈 카드, exemptFirst: 1등이 막내였던 경우
  function caption({ payers, maknae, share, money, exempt }) {
    const ga = (w) => josa(w, '이', '가'), ege = '에게';
    const mk = maknae.map(esc).join('·');
    if (!payers.length) {
      if (exempt.length) return `라운드 1등 ${exempt.map(esc).join('·')}${ga(exempt.at(-1))} 바로 막내라서<br>아무도 용돈을 주지 않았습니다…`;
      return `아무도 용돈을 주지 않았습니다…`;
    }
    const who = payers.map(p => `${p.title} ${esc(p.name)}`).join(', ');
    const last = payers.at(-1).name;
    if (share <= 0) return `${who}${ga(last)} 용돈 ${money * payers.length}원을 냈지만<br>막내 ${mk} 여럿이 나누니 한 명당 0원…`;
    if (maknae.length > 1) return `${who}${ga(last)}<br>귀여운 막내 ${mk}${ege} 용돈을 ${share}원씩 주었습니다!`;
    return `${who}${ga(last)}<br>귀여운 막내 ${mk}${ege} 용돈 ${share}원을 주었습니다!`;
  }
  function josa(word, withFinal, withoutFinal) {
    const ch = String(word || '').trim().slice(-1);
    const code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 ? withFinal : withoutFinal;
    if (/[0-9]/.test(ch)) return [2, 4, 5, 9].includes(Number(ch)) ? withoutFinal : withFinal;
    if (/[lmnrLMNR]/.test(ch)) return withFinal;
    return withoutFinal;
  }

  // 장면 재생. 같은 장면을 다시 그리지 않도록 key로 관리
  let current = null;
  function play(opts) {
    const { key, share, startAt, endAt, serverNow } = opts;
    if (current && current.key === key) return;
    stop();
    const level = levelOf(share);
    const cfg = LV[level];
    const total = Math.max(1200, endAt - serverNow);
    const kids = Math.min(opts.maknae.length || 1, 3);
    const root = document.createElement('div');
    root.className = `allow bg-${cfg.bg || 'soft'} ${cfg.shake ? 'shake-' + cfg.shake : ''}`;
    root.style.setProperty('--dur', total + 'ms');
    root.innerHTML = `
      ${cfg.spot ? '<div class="spot s1"></div><div class="spot s2"></div>' : ''}
      ${cfg.rainbow ? '<div class="rainbow"></div>' : ''}
      ${level === 0 ? '<div class="cloud">☁️</div>' : ''}
      <div class="fx"></div>
      <div class="cap">${caption(opts)}</div>
      <div class="kids">${[...Array(kids)].map((_, i) => `<div class="kidwrap mv-${cfg.move}" style="--i:${i}">
        ${kidSVG(cfg.face, cfg.crown)}<div class="kname">${esc((opts.maknae[i] || '막내'))}</div></div>`).join('')}
        ${cfg.clones ? [0, 1, 2, 3].map(i => `<div class="kidwrap clone mv-${cfg.move}" style="--i:${i}">${kidSVG('cool', false)}</div>`).join('') : ''}</div>
      <div class="amt ${level === 0 ? 'zero' : ''}">${share > 0 ? '+' + share + '원' : '0원'}</div>
      <div class="shout lv${level}">${esc(cfg.shout)}</div>
      ${level >= 18 ? '<div class="daebak">대박!!!</div>' : ''}
      <div class="bar"><i></i></div>`;
    document.body.appendChild(root);
    const layer = root.querySelector('.fx');
    for (const [k, n] of cfg.fx) spawnFx(layer, k, n, total);
    current = { key, root, timer: setTimeout(stop, total + 600) };
  }
  function stop() {
    if (!current) return;
    clearTimeout(current.timer);
    current.root.remove();
    current = null;
  }
  window.MaknaeAnim = { play, stop, levelOf, isPlaying: (k) => !!current && (k == null || current.key === k) };
})();
