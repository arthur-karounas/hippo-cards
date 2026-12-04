(function () {
  'use strict';

  const {
    RED_SUITS,
    createGameState,
    getLegalMoves,
    applyMove,
    analyzeHand,
    sortHandForDisplay
  } = window.DurakCore;

  const {
    HUMAN_ARCHETYPES,
    chooseHumanMove
  } = window.PsychEngine;

  const {
    getCompassRulesText,
    chooseAnomalyMove
  } = window.GenomeLab;

  const THE_ANNOYING_STRATEGY = {
    id: 'ultimate_annoying_98',
    name: 'Частая масть + Засада ≤4 + Приманка ≤5 + Пара 6-6 в конец',
    genome: {
      leadRule: 'lead_longest_suit',
      throwBitoRule: 'bito_if_opp_le4',
      bitoRankLimit: 12,
      throwTakeRule: 'take_feed_max1_single',
      takeRankLimit: 9,
      defenseRule: 'def_take_single_low_bait',
      defTrumpLimit: 10,
      defHandCap: 5,
      transferRule: 'tr_no_trump_transfer',
      endgameRule: 'end_keep_66_last'
    }
  };

  const CATEGORIES = [
    { id: 'ALL', label: 'Все типы соперников (случайно)', arch: 'table_mix' },
    { id: 'C_STD', label: 'Соперник: Дворовый Стандарт', arch: 'standard' },
    { id: 'C_GRD', label: 'Соперник: Козырной Жадина', arch: 'greedy_trump' },
    { id: 'C_AGG', label: 'Соперник: Агрессор', arch: 'aggressor' },
    { id: 'C_PAR', label: 'Соперник: Осторожный Парочник', arch: 'pair_keeper' }
  ];

  const LS_STREAK_KEY = 'hippo_durak_streak_v2';

  const Trainer = {
    stage: 'full',
    startPref: 'random',
    catId: 'ALL',
    deckSize: 36,
    gameNum: 1,
    streak: loadStreak(),
    cleanGame: true,
    state: null,
    initialSnapshot: null,
    undoStack: [],
    activeArchId: 'standard',
    historyTokens: [],
    hintMove: null,
    wrongMove: null
  };

  function loadStreak() {
    try { return parseInt(localStorage.getItem(LS_STREAK_KEY) || '0', 10) || 0; } catch (_) { return 0; }
  }
  function saveStreak(val) {
    try { localStorage.setItem(LS_STREAK_KEY, String(val)); } catch (_) {}
  }

  const el = (id) => document.getElementById(id);

  function cloneState(st) {
    return JSON.parse(JSON.stringify(st));
  }

  function createTrainingDeal() {
    const cat = CATEGORIES.find(c => c.id === Trainer.catId) || CATEGORIES[0];
    const pool = ['standard', 'greedy_trump', 'aggressor', 'pair_keeper'];
    Trainer.activeArchId = cat.arch === 'table_mix'
      ? pool[Math.floor(Math.random() * pool.length)]
      : cat.arch;

    const st = createGameState(Trainer.deckSize);

    if (Trainer.startPref === 'defend') {
      st.attacker = 1;
      st.defender = 0;
    } else if (Trainer.startPref === 'attack') {
      st.attacker = 0;
      st.defender = 1;
    }

    if (Trainer.stage === 'endgame') {
      while (st.deck.length > 0) {
        st.discard.push(st.deck.pop());
      }
      st.firstBitoDone = true;
      const h0 = st.hands[0];
      const a0 = analyzeHand(h0, st.trumpSuit, st.minRank);
      const hasLowPair = a0.setRanks.some(sr => sr.rank <= st.minRank + 1);
      if (!hasLowPair && st.discard.length >= 2) {
        const targetRank = st.minRank;
        const fromDiscard = st.discard.filter(c => c.rank === targetRank && c.suit !== st.trumpSuit);
        if (fromDiscard.length >= 2 && h0.length >= 2) {
          h0[0] = fromDiscard[0];
          h0[1] = fromDiscard[1];
        }
      }
    }

    return st;
  }

  function startNewGame(action) {
    Trainer.hintMove = null;
    Trainer.wrongMove = null;
    Trainer.undoStack = [];
    Trainer.cleanGame = true;
    Trainer.historyTokens = [];

    if (action === 'replay' && Trainer.initialSnapshot) {
      Trainer.state = cloneState(Trainer.initialSnapshot);
    } else {
      if (action === 'next') Trainer.gameNum++;
      Trainer.state = createTrainingDeal();
      Trainer.initialSnapshot = cloneState(Trainer.state);
    }

    if (Trainer.state.attacker === 1) {
      runOpponentSteps();
    }

    const exp = getExpectedAction();
    setStatus(`Твой ход (шаг ${exp ? exp.activeRuleIdx : 1})`, '');
    render();
  }

  function setStatus(txt, cls) {
    const s = el('status');
    s.textContent = txt;
    s.className = 'status' + (cls ? ' ' + cls : '');
  }

  function getExpectedAction() {
    const st = Trainer.state;
    if (!st || st.phase === 'GAME_OVER') return null;
    const heroTurn = (st.phase === 'DEFEND' && st.defender === 0) ||
                     ((st.phase === 'ATTACK' || st.phase === 'THROW_IN') && st.attacker === 0);
    if (!heroTurn) return null;
    return chooseAnomalyMove(st, THE_ANNOYING_STRATEGY, false);
  }

  function describeMoveLabel(mv) {
    if (!mv) return '';
    if (mv.type === 'TAKE') return '«Беру»';
    if (mv.type === 'BITO') return '«Бито»';
    if (mv.type === 'FINISH_THROW') return '«Бери»';
    if (mv.type === 'TRANSFER_CARD') return `перевод ${mv.card.label}`;
    return mv.card.label;
  }

  function isMoveMatchingPattern(userMove, expMove, st) {
    if (!expMove) return true;
    if (userMove.type !== expMove.type) return false;
    if (!userMove.card || !expMove.card) return true;
    if (userMove.card.id === expMove.card.id) return true;

    const trump = st.trumpSuit;
    const uT = userMove.card.suit === trump;
    const eT = expMove.card.suit === trump;
    if (uT === eT && userMove.card.rank === expMove.card.rank) {
      if (st.phase === 'ATTACK' && st.table.length === 0 && st.deck.length > 0) {
        const a0 = analyzeHand(st.hands[0], trump, st.minRank);
        return a0.suitCounts[userMove.card.suit] === a0.suitCounts[expMove.card.suit];
      }
      return true;
    }
    return false;
  }

  function explainPatternReason(exp, st) {
    const rIdx = exp.activeRuleIdx;
    const h0 = st.hands[0];
    const h1Len = st.hands[1].length;
    const trump = st.trumpSuit;
    const a0 = analyzeHand(h0, trump, st.minRank);

    if (rIdx === 1) {
      let bestSuit = null, bestCnt = -1;
      for (const s of ['♠', '♣', '♥', '♦']) {
        if (s !== trump && a0.suitCounts[s] > bestCnt) { bestCnt = a0.suitCounts[s]; bestSuit = s; }
      }
      return `По шагу 1: ходи младшей картой своей самой частой некозырной масти (${bestSuit}).`;
    }
    if (rIdx === 2) {
      if (exp.move.type === 'BITO') {
        if (h1Len > 4) return 'По шагу 2: у соперника в руке больше 4 карт — вторую карту не подкидывай, говори «Бито».';
        return 'По шагу 2: некозырных карт до Дамы нет — говори «Бито».';
      }
      return `По шагу 2: у соперника ≤ 4 карт — подкидывай некозырные карты до Дамы (${exp.move.card.label}).`;
    }
    if (rIdx === 3) {
      if (exp.move.type === 'FINISH_THROW') {
        if (st.table.length >= 2) return 'По шагу 3: 1 карта вдогонку уже дана — больше не докидывай.';
        return 'По шагу 3: одиночных карт ≤ 9 нет (свои пары не разбивай) — не докидывай.';
      }
      return `По шагу 3: соперник берёт — докинь 1 одиночную карту ≤ 9 (${exp.move.card.label}).`;
    }
    if (rIdx === 4) {
      if (exp.move.type === 'TAKE') {
        if (h0.length <= 5 && st.table.length === 1 && st.table[0].atk.rank <= 8) {
          return `По шагу 4а (приманка): у тебя ≤ 5 карт и пошли картой ≤ 8 (${st.table[0].atk.label}) — сразу говори «Беру» (даже не переводи).`;
        }
        return 'По шагу 4в: при ≤ 5 картах козырь старше 10 не трать — говори «Беру».';
      }
      if (exp.move.type === 'TRANSFER_CARD') {
        return `По шагу 4б: есть такая же некозырная цифра (${exp.move.card.label}) — переводи на соперника.`;
      }
      return `По шагу 4в: бей в масть (приоритет: цифра со стола → одиночка → пара) или козырем (${exp.move.card.label}).`;
    }
    if (rIdx === 5) {
      if (st.phase === 'DEFEND') {
        if (exp.move.type === 'TRANSFER_CARD') {
          return `По шагу 5а (защита без колоды): когда колоды нет, ВСЕГДА переводим той же цифрой (${exp.move.card.label}) — даже козырем.`;
        }
        if (exp.move.type === 'DEFEND_CARD') {
          return `По шагу 5а (защита без колоды): перевести нечем — бей младшей в масть или младшим козырем (${exp.move.card.label}).`;
        }
        return 'По шагу 5а (защита без колоды): побить нечем — бери.';
      }
      if (st.table.length === 0) {
        return `По шагу 5б (заход без колоды): мелкую пару (6-6 / 7-7) держи на конец, а из остальных карт ходи самой младшей некозырной (или младшим козырем, если остальные только козыри) — ${exp.move.card.label}.`;
      }
      if (exp.move.type === 'THROW_CARD') {
        return `По шагу 5в (подкидывание без колоды): подкидывай от младшей все подходящие некозырные карты (${exp.move.card.label}).`;
      }
      return 'По шагу 5в: карт для подкидывания больше нет.';
    }
    return '';
  }

  function handleUserMove(userMove) {
    const st = Trainer.state;
    if (!st || st.phase === 'GAME_OVER') return;

    const exp = getExpectedAction();
    const matches = isMoveMatchingPattern(userMove, exp ? exp.move : null, st);

    if (!matches && exp && exp.move) {
      Trainer.cleanGame = false;
      Trainer.streak = 0;
      saveStreak(0);
      Trainer.wrongMove = userMove;
      Trainer.hintMove = exp.move;

      const userLbl = describeMoveLabel(userMove);
      const expLbl = describeMoveLabel(exp.move);
      const explanation = explainPatternReason(exp, st);
      setStatus(`Ошибка на ${userLbl}. Лучше ${expLbl}. ${explanation}`, 'err');
      render(exp.activeRuleIdx);
      return;
    }

    Trainer.undoStack.push({
      state: cloneState(st),
      historyTokens: Trainer.historyTokens.slice(),
      cleanGame: Trainer.cleanGame
    });

    Trainer.hintMove = null;
    Trainer.wrongMove = null;

    recordMoveToken('Ты', userMove);
    applyMove(st, userMove);
    runOpponentSteps();

    if (st.phase === 'GAME_OVER') {
      if (st.winner === 0) {
        if (Trainer.cleanGame) {
          Trainer.streak++;
          saveStreak(Trainer.streak);
        }
        let msg = 'Партия выиграна.';
        if (!Trainer.cleanGame) msg += ' (были поправки по ходу)';
        setStatus(msg, 'ok');
      } else if (st.winner === 1) {
        setStatus('Партия завершена (победа соперника). Нажми «Продолжить» или «Сначала».', '');
      } else {
        setStatus('Ничья.', '');
      }
      render(5);
      return;
    }

    const nextExp = getExpectedAction();
    setStatus(`Твой ход (шаг ${nextExp ? nextExp.activeRuleIdx : 1})`, '');
    render(nextExp ? nextExp.activeRuleIdx : 1);
  }

  function recordMoveToken(who, mv) {
    if (mv.type === 'ATTACK_CARD' || mv.type === 'THROW_CARD') {
      Trainer.historyTokens.push(mv.card.label);
    } else if (mv.type === 'TRANSFER_CARD') {
      Trainer.historyTokens.push('⇄' + mv.card.label);
    } else if (mv.type === 'DEFEND_CARD') {
      const lastIdx = Trainer.historyTokens.length - 1;
      if (lastIdx >= 0 && !Trainer.historyTokens[lastIdx].includes('/')) {
        Trainer.historyTokens[lastIdx] += '/' + mv.card.label;
      } else {
        Trainer.historyTokens.push(mv.atkCard.label + '/' + mv.card.label);
      }
    } else if (mv.type === 'TAKE') {
      Trainer.historyTokens.push(who === 'Ты' ? 'взял' : 'враг-взял');
    } else if (mv.type === 'BITO') {
      Trainer.historyTokens.push('бито');
    }
  }

  function runOpponentSteps() {
    const st = Trainer.state;
    if (!st || st.phase === 'GAME_OVER') return;

    let safety = 0;
    while (st.phase !== 'GAME_OVER' && safety < 25) {
      const activePlayer = st.phase === 'DEFEND' ? st.defender : st.attacker;
      if (activePlayer !== 1) break;
      safety++;

      const mv = chooseHumanMove(st, Trainer.activeArchId, 1);
      if (!mv) break;
      recordMoveToken('Враг', mv);
      applyMove(st, mv);
    }
  }

  let dragState = null;

  function clearDragVisuals() {
    const layer = el('drag-layer');
    if (layer) layer.innerHTML = '';
    const bz = el('battle-zone');
    if (bz) bz.classList.remove('drag-hover');
    const orig = el('hero-hand') && el('hero-hand').querySelector('.drag-origin');
    if (orig) orig.classList.remove('drag-origin');
  }

  function isPointOverDropZone(clientX, clientY) {
    const boardRect = el('board-box').getBoundingClientRect();
    const heroRect = el('hero-zone').getBoundingClientRect();
    if (clientX < boardRect.left || clientX > boardRect.right || clientY < boardRect.top) return false;
    // Любая точка выше руки игрока (над полем боя / центром стола) считается зоной сброса карты на стол
    return clientY < heroRect.top + 12;
  }

  function updateCardDragGhost(clientX, clientY) {
    if (!dragState) return;
    const boardRect = el('board-box').getBoundingClientRect();
    const layer = el('drag-layer');
    let ghost = layer.firstElementChild;
    if (!ghost) {
      ghost = dragState.cardEl.cloneNode(true);
      ghost.classList.remove('hint-glow', 'wrong-glow', 'drag-origin');
      ghost.classList.add('drag-ghost');
      layer.appendChild(ghost);
      dragState.cardEl.classList.add('drag-origin');
    }
    const w = 46;
    const h = 66;
    ghost.style.left = (clientX - boardRect.left - w / 2) + 'px';
    ghost.style.top = (clientY - boardRect.top - h / 2) + 'px';

    const overTable = isPointOverDropZone(clientX, clientY);
    el('battle-zone').classList.toggle('drag-hover', overTable);
  }

  function createCardEl(card, trumpSuit, isPlayable, isHinted, isWrong, onPlay) {
    const div = document.createElement('div');
    const isRed = RED_SUITS.has(card.suit);
    const isTrump = card.suit === trumpSuit;
    div.className = 'playing-card' +
      (isRed ? ' red' : '') +
      (isTrump ? ' trump-card' : '') +
      (isPlayable ? ' playable' : ' disabled-card') +
      (isHinted ? ' hint-glow' : '') +
      (isWrong ? ' wrong-glow' : '');
    div.innerHTML = `
      <div class="c-top">${card.label}</div>
      <div class="c-center">${card.suit}</div>
      <div class="c-bot">${isTrump ? '★' : card.suit}</div>
    `;

    if (isPlayable && onPlay) {
      div.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        dragState = {
          cardEl: div,
          onPlay,
          startX: e.clientX,
          startY: e.clientY,
          pointerId: e.pointerId,
          active: false
        };
        try { div.setPointerCapture(e.pointerId); } catch (_) {}
      });

      div.addEventListener('pointermove', (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
        if (dist > 6) {
          dragState.active = true;
        }
        if (dragState.active) {
          updateCardDragGhost(e.clientX, e.clientY);
        }
      });

      const finishCardPointer = (e) => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        const cur = dragState;
        dragState = null;
        clearDragVisuals();
        if (e.type === 'pointercancel') return;

        if (!cur.active) {
          // Обычный быстрый клик / тап по карте
          cur.onPlay();
        } else if (isPointOverDropZone(e.clientX, e.clientY)) {
          // Карту перетащили на игровой стол и отпустили
          cur.onPlay();
        }
      };

      div.addEventListener('pointerup', finishCardPointer);
      div.addEventListener('pointercancel', finishCardPointer);
    }
    return div;
  }

  function renderDeckVisual(st) {
    const box = el('deck-visual');
    const isRed = RED_SUITS.has(st.trumpSuit);
    if (st.deck.length === 0) {
      box.innerHTML = `<div class="deck-empty-mark ${isRed ? 'red' : ''}">${st.trumpSuit}</div>`;
      return;
    }
    const tc = st.trumpCard;
    let html = `
      <div class="deck-trump-card ${isRed ? 'red' : ''}">
        <div>${tc.label}</div>
        <div style="align-self:center;font-size:1rem">${tc.suit}</div>
      </div>
    `;
    if (st.deck.length > 1) {
      html += `<div class="deck-stack-back"></div>`;
    }
    box.innerHTML = html;
  }

  const STRUCTURED_RULES_HTML = [
    `<div class="rule-title">1. Твой заход (колода лежит)</div>
     <div class="rule-sub">• Посчитай, какой некозырной масти у тебя в руке больше всего карт, и ходи самой младшей картой этой масти.</div>
     <div class="rule-sub">• При равенстве числа карт у мастей приоритет: ♠ → ♣ → ♥ → ♦ (если в руке только козыри — ходи младшим козырем).</div>`,

    `<div class="rule-title">2. Подкидывание (враг отбился, колода лежит)</div>
     <div class="rule-sub">• Если у врага в руке <b>больше 4 карт</b> — сразу говори «Бито» после 1 карты.</div>
     <div class="rule-sub">• Если у врага <b>4 карты или меньше</b> — подкидывай от самой младшей все некозырные карты до Дамы включительно (Королей, Тузов и козыри не подкидывай — «Бито»).</div>`,

    `<div class="rule-title">3. Докидка (враг сказал «Беру», колода лежит)</div>
     <div class="rule-sub">• Если на столе <b>1 карта</b> — докинь вдогонку ровно 1 самую младшую некозырную одиночку (карту без пары в руке) ранга до 9 включительно.</div>
     <div class="rule-sub">• Если на столе уже ≥ 2 карт или одиночек ≤ 9 нет — не докидывай («Пусть берёт»).</div>`,

    `<div class="rule-title">4. Твоя защита (колода лежит)</div>
     <div class="rule-sub"><b>а) Приманка:</b> если одновременно у тебя ≤ 5 карт И у врага ≥ 4 карт И на столе 1 карта ранга ≤ 8 И в прошлой защите ты не брал — сразу скажи «Беру» (даже не переводи).</div>
     <div class="rule-sub"><b>б) Перевод:</b> иначе, если есть такая же некозырная цифра — переводи на врага (козырем не переводи).</div>
     <div class="rule-sub"><b>в) Отбой:</b> иначе бей в масть (сначала цифрой, которая уже есть на столе → иначе младшей одиночкой → иначе младшей из пары) или козырем ≤ 10.</div>
     <div class="rule-sub-nested">↳ Если нужен козырь старше 10: когда одновременно у тебя ≤ 5 карт И у врага ≥ 4 карт И на столе ≤ 2 карт И в прошлой защите ты не брал — говори «Беру», иначе бей младшим козырем.</div>`,

    `<div class="rule-title">5. Когда колоды нет</div>
     <div class="rule-sub"><b>а) Защита:</b> если есть такая же цифра — ВСЕГДА переводи на врага (сначала некозырной, а если нет — ДАЖЕ КОЗЫРЕМ, кроме случая когда отбой 1 карты оставляет тебе 1 карту или 1 пару на выход); если перевести нечем — бей младшей в масть или младшим козырем.</div>
     <div class="rule-sub"><b>б) Заход:</b> если есть мелкая некозырная пара (6-6 или 7-7) и другие карты — эту пару держи до конца, а из остальных карт ходи самой младшей некозырной (если остальные только козыри — младшим козырем).</div>
     <div class="rule-sub"><b>в) Подкидывание:</b> подкидывай от младшей все подходящие некозырные карты (козыри — только для выхода в 0).</div>`
  ];

  function renderCompass(activeRuleIdx) {
    const st = Trainer.state;
    const isDone = st && st.phase === 'GAME_OVER';

    const shortSteps = [
      '1. Заход — младшая карта самой частой масти (♠→♣→♥→♦)',
      '2. Подкидывание — при >4 у врага «Бито», при ≤4 некозырные ≤ Д',
      '3. На «Беру» — максимум 1 одиночка ≤ 9 (пары не отдавать)',
      '4. Защита — а) при ≤5 бери ≤8; б) перевод без коз.; в) отбой ≤10',
      '5. Без колоды — а) перевод любой (и коз.!); б) заход младшей (6-6/7-7 в конец)'
    ];
    el('open-algo-ord').innerHTML = shortSteps.map((lbl, idx) => {
      const cls = (!isDone && activeRuleIdx === idx + 1) ? 'cur' : '';
      return `<div class="step-tok ${cls}">${lbl}</div>`;
    }).join('');

    for (let i = 1; i <= 5; i++) {
      const row = el('or-' + i);
      if (row) {
        if (!row.innerHTML) row.innerHTML = STRUCTURED_RULES_HTML[i - 1];
        row.classList.toggle('on', !isDone && activeRuleIdx === i);
      }
    }
  }

  function render(forcedRuleIdx) {
    const st = Trainer.state;
    if (!st) return;

    const exp = getExpectedAction();
    const activeRuleIdx = forcedRuleIdx || (exp ? exp.activeRuleIdx : (st.deck.length === 0 ? 5 : 1));
    const arch = HUMAN_ARCHETYPES.find(a => a.id === Trainer.activeArchId) || HUMAN_ARCHETYPES[0];

    el('stats').textContent = `Партия ${Trainer.gameNum} • ${arch.shortName} • Серия: ${Trainer.streak}`;
    el('stage-full').classList.toggle('active', Trainer.stage === 'full');
    el('stage-endgame').classList.toggle('active', Trainer.stage === 'endgame');
    el('btn-deck-size').textContent = `Колода: ${Trainer.deckSize}`;

    // Карты соперника (рубашки)
    const oppHandEl = el('opp-hand');
    oppHandEl.innerHTML = '';
    for (let i = 0; i < st.hands[1].length; i++) {
      const b = document.createElement('div');
      b.className = 'card-back';
      oppHandEl.appendChild(b);
    }

    // Визуал колоды и открытого козыря (без цифр)
    renderDeckVisual(st);

    // Поле боя
    const bZone = el('battle-zone');
    bZone.innerHTML = '';
    for (const pair of st.table) {
      const wrap = document.createElement('div');
      wrap.className = 'battle-pair';
      const atkEl = createCardEl(pair.atk, st.trumpSuit, false, false, false);
      atkEl.classList.add('atk');
      wrap.appendChild(atkEl);
      if (pair.def) {
        const defEl = createCardEl(pair.def, st.trumpSuit, false, false, false);
        defEl.classList.add('def');
        wrap.appendChild(defEl);
      }
      bZone.appendChild(wrap);
    }

    // Легальные ходы
    const heroTurn = (st.phase === 'DEFEND' && st.defender === 0) ||
                     ((st.phase === 'ATTACK' || st.phase === 'THROW_IN') && st.attacker === 0);
    const legal = (heroTurn && st.phase !== 'GAME_OVER') ? getLegalMoves(st, 0) : [];
    const cardMovesMap = new Map();
    let mainBtnMove = null;

    for (const m of legal) {
      if (m.card) {
        if (!cardMovesMap.has(m.card.id) || m.type === 'TRANSFER_CARD') {
          cardMovesMap.set(m.card.id, m);
        }
      }
      if (m.type === 'TAKE' || m.type === 'BITO' || m.type === 'FINISH_THROW') {
        mainBtnMove = m;
      }
    }

    // Кнопка Бито / Беру
    const mainBtn = el('btn-action-main');
    mainBtn.classList.remove('hint-btn-glow', 'wrong-btn-glow');
    if (mainBtnMove && st.phase !== 'GAME_OVER') {
      mainBtn.classList.remove('hidden');
      mainBtn.textContent =
        mainBtnMove.type === 'TAKE' ? 'Беру' :
        (mainBtnMove.type === 'BITO' ? 'Бито' : 'Пусть берёт');
      if (Trainer.hintMove && Trainer.hintMove.type === mainBtnMove.type) {
        mainBtn.classList.add('hint-btn-glow');
      }
      if (Trainer.wrongMove && Trainer.wrongMove.type === mainBtnMove.type) {
        mainBtn.classList.add('wrong-btn-glow');
      }
      mainBtn.onclick = () => handleUserMove(mainBtnMove);
    } else {
      mainBtn.classList.add('hidden');
      mainBtn.onclick = null;
    }

    // Твоя рука
    const hHandEl = el('hero-hand');
    hHandEl.innerHTML = '';
    const sorted = sortHandForDisplay(st.hands[0], st.trumpSuit);
    for (const c of sorted) {
      const mv = cardMovesMap.get(c.id);
      const isHinted = Boolean(
        Trainer.hintMove && Trainer.hintMove.card &&
        (Trainer.hintMove.card.id === c.id || (Trainer.hintMove.card.rank === c.rank && c.suit === Trainer.hintMove.card.suit))
      );
      const isWrong = Boolean(Trainer.wrongMove && Trainer.wrongMove.card && Trainer.wrongMove.card.id === c.id);
      const cardEl = createCardEl(c, st.trumpSuit, Boolean(mv), isHinted, isWrong, () => handleUserMove(mv));
      hHandEl.appendChild(cardEl);
    }

    const isDone = st.phase === 'GAME_OVER';
    el('btn-undo').disabled = Trainer.undoStack.length === 0;
    el('btn-hint').disabled = isDone;
    el('btn-next').classList.toggle('primary', isDone);

    const mvEl = el('moves');
    mvEl.textContent = Trainer.historyTokens.join('  ');
    mvEl.scrollTop = mvEl.scrollHeight;

    renderCompass(activeRuleIdx);
  }

  function undoMove() {
    if (Trainer.undoStack.length === 0) return;
    const snap = Trainer.undoStack.pop();
    Trainer.state = snap.state;
    Trainer.historyTokens = snap.historyTokens;
    Trainer.cleanGame = snap.cleanGame;
    Trainer.hintMove = null;
    Trainer.wrongMove = null;
    const exp = getExpectedAction();
    setStatus(`Ход откачен. Твой ход (шаг ${exp ? exp.activeRuleIdx : 1})`, '');
    render(exp ? exp.activeRuleIdx : 1);
  }

  function showHint() {
    const st = Trainer.state;
    if (!st || st.phase === 'GAME_OVER') return;
    const exp = getExpectedAction();
    if (!exp || !exp.move) return;
    Trainer.hintMove = exp.move;
    Trainer.wrongMove = null;
    const lbl = describeMoveLabel(exp.move);
    const explanation = explainPatternReason(exp, st);
    setStatus(`Подсказка: ${lbl}. ${explanation}`, '');
    render(exp.activeRuleIdx);
  }

  function initEvents() {
    const selEl = el('cat-sel');
    selEl.innerHTML = CATEGORIES.map(c => `<option value="${c.id}">${c.label}</option>`).join('');
    selEl.value = Trainer.catId;
    selEl.addEventListener('change', (e) => {
      Trainer.catId = e.target.value;
      startNewGame('reset');
    });

    el('stage-full').addEventListener('click', () => {
      if (Trainer.stage === 'full') return;
      Trainer.stage = 'full';
      startNewGame('reset');
    });
    el('stage-endgame').addEventListener('click', () => {
      if (Trainer.stage === 'endgame') return;
      Trainer.stage = 'endgame';
      startNewGame('reset');
    });

    [['random', 'pref-random'], ['defend', 'pref-defend'], ['attack', 'pref-attack']].forEach(([val, id]) => {
      el(id).addEventListener('click', () => {
        Trainer.startPref = val;
        ['pref-random', 'pref-defend', 'pref-attack'].forEach(bid => el(bid).classList.toggle('active', bid === id));
        startNewGame('reset');
      });
    });

    el('btn-deck-size').addEventListener('click', () => {
      Trainer.deckSize = Trainer.deckSize === 36 ? 52 : 36;
      startNewGame('reset');
    });

    el('btn-replay').addEventListener('click', () => startNewGame('replay'));
    el('btn-next').addEventListener('click', () => startNewGame('next'));
    el('btn-undo').addEventListener('click', undoMove);
    el('btn-hint').addEventListener('click', showHint);

    window.addEventListener('online', () => { el('offline-badge').textContent = 'Готов'; });
    window.addEventListener('offline', () => { el('offline-badge').textContent = 'Офлайн'; });

    document.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && Trainer.state && Trainer.state.phase === 'GAME_OVER') {
        e.preventDefault();
        startNewGame('next');
      }
    });
  }

  function boot() {
    initEvents();
    startNewGame('reset');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
