(function (root) {
  'use strict';
  function initPsychEngine(global) {

  const { canBeat, analyzeHand, RANK_NAMES } = global.DurakCore;

  // 5 ПСИХОТИПОВ ОБЫЧНЫХ ИГРОКОВ
  const HUMAN_ARCHETYPES = [
    {
      id: 'standard',
      name: 'Дворовый Стандарт (Обычный игрок)',
      shortName: 'Дворовый Стандарт',
      desc: 'Классические привычки: ходит с самой мелкой карты, отбивается пока не жалко старший козырь, радостно скидывает всю мелочь, когда соперник берёт.',
      weakness: 'Уязвим к «Пылесосу мусора», «Инверсии рангов» и «Дриблингу парами» — сам отдаёт все мелкие комплекты.',
      params: {
        trumpSaveThreshold: 11,    // Жалко тратить козырь >= Валета на мусор в начале
        maxWillinglyBeatRank: 14,  // Бьёт некозырными до Туза
        feedMaxRankWhenTake: 10,   // Когда враг берёт, докидывает всё <= 10
        preferPairsLead: false,
        panicHandSize: 9
      }
    },
    {
      id: 'greedy_trump',
      name: 'Козырной Жадина (Хранитель Тузов)',
      shortName: 'Козырной Жадина',
      desc: 'Трясётся над каждым козырем и картинкой. Скорее заберёт неудобную карту в середине игры, чем потратит козыря. Обожает копить «элитную руку».',
      weakness: 'Страдает от «Вакуума масти» и «Лавины мелочи»: накопленные козыри тонут под залпами четвёрок шестёрок/двоек.',
      params: {
        trumpSaveThreshold: 7,     // Даже мелкий козырь бережёт пока есть колода
        maxWillinglyBeatRank: 12,
        feedMaxRankWhenTake: 9,
        preferPairsLead: false,
        panicHandSize: 11
      }
    },
    {
      id: 'aggressor',
      name: 'Агрессор-Пулемётчик (Никогда не берёт)',
      shortName: 'Агрессор-Пулемётчик',
      desc: 'Считает забор карт позором. Отбивается любой ценой — даже козырным Тузом на первом ходу. Подкидывает всё что видит, чтобы задавить темпом.',
      weakness: 'Ломается об «Инверсию рангов» (заходы с Королей) и «Голодного Пацифиста» — быстро сжигает все козыри в биту и остаётся голым.',
      params: {
        trumpSaveThreshold: 15,    // Тратит любой козырь лишь бы не взять
        maxWillinglyBeatRank: 14,
        feedMaxRankWhenTake: 13,   // Докидывает даже Королей!
        preferPairsLead: true,
        panicHandSize: 7
      }
    },
    {
      id: 'pair_keeper',
      name: 'Осторожный Парочник («Играю по науке»)',
      shortName: 'Осторожный Парочник',
      desc: 'Старается не разбивать свои пары, считает карты, аккуратно скидывает одиночки, но играет строго снизу вверх по классическому учебнику.',
      weakness: 'Теряется против «Однокарточного Дриблинга» и «Ловушки Приманки», которые заставляют его самого разбивать защитные пары.',
      params: {
        trumpSaveThreshold: 10,
        maxWillinglyBeatRank: 13,
        feedMaxRankWhenTake: 8,
        keepPairsInDefense: true,
        preferPairsLead: true,
        panicHandSize: 8
      }
    },
    {
      id: 'table_mix',
      name: 'Микс Живого Стола (Все психотипы)',
      shortName: 'Микс Живого Стола',
      desc: 'Случайный живой соперник в каждой партии (комбинация всех 4 человеческих шаблонов). Идеально для поиска универсальной Парето-стратегии.',
      weakness: 'Проверяет устойчивость аномальной стратегии против любого типа человеческой психологии.',
      params: null
    }
  ];

  // 6 ИЗМЕРЕНИЙ ШКАЛЫ БЕСЯЧЕСТИ (TILT DIMENSIONS)
  const TILT_DIMENSIONS = [
    {
      key: 'dogmaBreak',
      name: '1. Ломка шаблона (WTF-шок)',
      desc: 'Ходы, противоречащие базовым догмам: забор одной мелкой карты, заход с Короля при наличии 6-ки, отказ докинуть пару.'
    },
    {
      key: 'painDilemma',
      name: '2. Болевой выбор (Козырь на мусор)',
      desc: 'Сколько раз сопернику пришлось со слезами бить мелкий хлам (2–7) старшим козырем/тузом или брать мусор к своим тузам.'
    },
    {
      key: 'avalanche',
      name: '3. Лавина и Удушение комплектами',
      desc: 'Залпы по 3–4 мелких карты одного ранга и серии ходов в эндшпиле, когда соперник вообще не получает права хода.'
    },
    {
      key: 'comebackShock',
      name: '4. Иллюзия победы (Камбэк с 15 карт)',
      desc: 'Соперник сидел с 2–3 картами против твоих 14–18 карт, уже праздновал победу — и внезапно утонул без шансов.'
    },
    {
      key: 'suitVacuum',
      name: '5. Вакуум масти (Бескозырной мат)',
      desc: 'Вымывание целой масти из руки врага, из-за чего твоя обычная шестёрка этой масти работает против него как козырь.'
    },
    {
      key: 'grindDribble',
      name: '6. Вязкость и Дриблинг (Выматывание)',
      desc: 'Искусственное дробление пар на одиночные атаки («Бито» вместо подкидывания) и отказ кормить врага при заборе.'
    }
  ];

  function getArchetypeById(id, turnSeed) {
    if (id === 'table_mix') {
      const idx = Math.abs(turnSeed || 0) % 4;
      return HUMAN_ARCHETYPES[idx];
    }
    return HUMAN_ARCHETYPES.find(a => a.id === id) || HUMAN_ARCHETYPES[0];
  }

  const _humanRankCnt = new Int8Array(15);

  function chooseHumanMove(state, archetypeId, playerIdx) {
    const p = playerIdx !== undefined ? playerIdx : 1;
    const arch = getArchetypeById(archetypeId, state.deck.length + state.turnNumber);
    const cfg = arch.params;
    const hand = state.hands[p];
    const hLen = hand.length;
    const trump = state.trumpSuit;
    const deckLeft = state.deck.length;
    const needsPairCheck = Boolean(cfg.keepPairsInDefense || (cfg.preferPairsLead && deckLeft <= 12));

    if (needsPairCheck) {
      for (let r = 2; r <= 14; r++) _humanRankCnt[r] = 0;
      for (let i = 0; i < hLen; i++) _humanRankCnt[hand[i].rank]++;
    }

    function cardHumanValue(c) {
      let val = c.rank;
      if (c.suit === trump) val += 14;
      if (cfg.keepPairsInDefense && deckLeft > 4 && _humanRankCnt[c.rank] >= 2) {
        val += 4;
      }
      return val;
    }

    // 1. ЗАХОД В АТАКУ
    if (state.phase === 'ATTACK' && state.table.length === 0) {
      let bestCard = hand[0];
      let bestScore = 999;
      const checkPairs = Boolean(cfg.preferPairsLead && deckLeft <= 12);
      for (let i = 0; i < hLen; i++) {
        const c = hand[i];
        let score = c.rank + (c.suit === trump ? 100 : 0);
        if (checkPairs && c.rank <= 10 && _humanRankCnt[c.rank] >= 2) {
          score -= 20;
        }
        if (score < bestScore) {
          bestScore = score;
          bestCard = c;
        }
      }
      return { type: 'ATTACK_CARD', card: bestCard };
    }

    // 2. ПОДКИДЫВАНИЕ (за 1 проход цикла без создания и сортировки массивов)
    if (state.phase === 'ATTACK' || state.phase === 'THROW_IN') {
      const stopMove = { type: state.defenderTaking ? 'FINISH_THROW' : 'BITO' };
      const maxBout = state.firstBitoDone ? 6 : 5;
      const tLen = state.table.length;
      if (tLen >= maxBout) return stopMove;
      const defHandLen = state.hands[state.defender].length;
      let uncovered = 0;
      let mask = 0;
      for (let i = 0; i < tLen; i++) {
        const pair = state.table[i];
        mask |= (1 << pair.atk.rank);
        if (pair.def) mask |= (1 << pair.def.rank);
        else uncovered++;
      }
      if (defHandLen <= uncovered) return stopMove;

      let bestCard = null;
      let bestVal = 999;
      for (let i = 0; i < hand.length; i++) {
        const c = hand[i];
        if ((mask & (1 << c.rank)) !== 0) {
          const v = cardHumanValue(c);
          if (v < bestVal) {
            bestVal = v;
            bestCard = c;
          }
        }
      }
      if (!bestCard) return stopMove;
      const isTrump = bestCard.suit === trump;

      if (state.defenderTaking) {
        const maxFeed = deckLeft === 0 ? 13 : cfg.feedMaxRankWhenTake;
        if (!isTrump && bestCard.rank <= maxFeed) return { type: 'THROW_CARD', card: bestCard };
        if (deckLeft === 0 && hand.length <= 2 && bestCard.rank <= 9) return { type: 'THROW_CARD', card: bestCard };
        return stopMove;
      } else {
        const maxThrow = deckLeft > 4 ? 11 : 14;
        if (!isTrump && bestCard.rank <= maxThrow) return { type: 'THROW_CARD', card: bestCard };
        if (deckLeft === 0 && isTrump && bestCard.rank <= 10 && state.hands[1 - p].length <= 3) {
          return { type: 'THROW_CARD', card: bestCard };
        }
        return stopMove;
      }
    }

    // 3. ЗАЩИТА И ПЕРЕВОД (Переводной + Подкидной Дурак)
    if (state.phase === 'DEFEND') {
      const takeMove = { type: 'TAKE' };
      let pairIdx = -1;
      for (let i = 0; i < state.table.length; i++) {
        if (!state.table[i].def) { pairIdx = i; break; }
      }
      if (pairIdx === -1) return takeMove;
      const atkCard = state.table[pairIdx].atk;

      // Обычный человек обожает переводить стрелки, если можно перевести некозырной картой или мелким козырем!
      if (global.DurakCore.canTransfer(state)) {
        const tRank = state.table[0].atk.rank;
        let bestTransfer = null;
        for (let i = 0; i < hLen; i++) {
          const c = hand[i];
          if (c.rank === tRank) {
            const isT = c.suit === trump;
            if (!isT || c.rank < cfg.trumpSaveThreshold || deckLeft === 0) {
              if (!bestTransfer || (!isT && bestTransfer.suit === trump)) bestTransfer = c;
            }
          }
        }
        if (bestTransfer) {
          return { type: 'TRANSFER_CARD', card: bestTransfer };
        }
      }

      let bestCard = null;
      let bestVal = 999;
      for (let i = 0; i < hand.length; i++) {
        const c = hand[i];
        if (canBeat(atkCard, c, trump)) {
          const v = cardHumanValue(c);
          if (v < bestVal) {
            bestVal = v;
            bestCard = c;
          }
        }
      }
      if (!bestCard) return takeMove;

      const chosen = { type: 'DEFEND_CARD', card: bestCard, pairIndex: pairIdx, atkCard };
      if (deckLeft === 0) return chosen;

      const isTrumpDef = bestCard.suit === trump;
      const isTrumpAtk = atkCard.suit === trump;
      if (isTrumpDef && !isTrumpAtk) {
        if (hand.length >= cfg.panicHandSize) return chosen;
        if (bestCard.rank >= cfg.trumpSaveThreshold && deckLeft > 4) return takeMove;
      }
      if (isTrumpDef && isTrumpAtk && bestCard.rank >= 12 && deckLeft > 8) {
        return takeMove;
      }
      return chosen;
    }

    return global.DurakCore.getLegalMoves(state, p)[0];
  }

  function evaluateMoveTilt(state, move, actorIdx, fastMode) {
    const trump = state.trumpSuit;
    const lowLimit = state.minRank === 2 ? 7 : 9;
    let reaction = null;
    let tiltDelta = 0;

    if (actorIdx === 0) {
      const hand0 = state.hands[0];
      const h0Len = hand0.length;
      if (move.type === 'TRANSFER_CARD') {
        if (state.boutTransfers >= 1) {
          state.stats.dogmaBreaks++;
          if (!fastMode) {
            tiltDelta += 16;
            reaction = `🔄 КОНТР-ПЕРЕВОД (${move.card.label})! Враг перевёл на тебя, а ты вернул ему все карты обратно! (+16 Тильт)`;
          }
        } else if (!fastMode) {
          tiltDelta += 8;
          reaction = `🔁 Перевод стрелок картой ${move.card.label} — теперь отбиваться врагу! (+8 Тильт)`;
        }
      } else if (move.type === 'TAKE') {
        if (state.table.length === 1) {
          const atk0 = state.table[0].atk;
          let canCheapBeat = false;
          for (let i = 0; i < h0Len; i++) {
            const c = hand0[i];
            if (c.suit === atk0.suit && c.rank > atk0.rank && c.rank <= 11) { canCheapBeat = true; break; }
          }
          if (canCheapBeat) {
            state.stats.heroIntentionalTakes++;
            state.stats.dogmaBreaks++;
            if (!fastMode) {
              tiltDelta += 12;
              reaction = `🤯 Соперник в ступоре: ты специально забрал ${atk0.label}, хотя мог легко отбиться! (+12 WTF-Тильт)`;
            }
          }
        }
      } else if (move.type === 'ATTACK_CARD' && state.table.length === 0) {
        const mc = move.card;
        if ((mc.suit !== trump && mc.rank >= 12 && state.deck.length > 6) || (mc.suit === trump && state.deck.length > 8)) {
          let hasLow = false;
          for (let i = 0; i < h0Len; i++) {
            if (hand0[i].suit !== trump && hand0[i].rank <= lowLimit) { hasLow = true; break; }
          }
          if (hasLow) {
            state.stats.dogmaBreaks++;
            if (mc.suit !== trump) state.stats.highCardLeads++;
            if (!fastMode) {
              tiltDelta += 10;
              reaction = `🤨 Внезапный заход с ${mc.label} ломает шаблон врага! (+10 Тильт)`;
            }
          }
        }
        if (mc.suit !== trump) {
          const hand1 = state.hands[1];
          let oppHasSuit = false;
          for (let i = 0; i < hand1.length; i++) {
            if (hand1[i].suit === mc.suit) { oppHasSuit = true; break; }
          }
          if (!oppHasSuit) {
            state.stats.suitVacuumHits++;
            if (!fastMode) {
              tiltDelta += 9;
              reaction = `🪤 Вакуум масти! У врага нет масти ${mc.suit} — твоя ${mc.label} бьёт по его козырям! (+9 Тильт)`;
            }
          }
        }
      } else if (move.type === 'BITO') {
        if (state.table.length === 1) {
          const r0 = state.table[0].atk.rank;
          const r1 = state.table[0].def ? state.table[0].def.rank : -1;
          let heldDup = null;
          for (let i = 0; i < h0Len; i++) {
            const c = hand0[i];
            if (c.suit !== trump && (c.rank === r0 || c.rank === r1) && c.rank <= 10) { heldDup = c; break; }
          }
          if (heldDup) {
            state.stats.dribbleSingleStops++;
            state.stats.dogmaBreaks++;
            if (!fastMode) {
              tiltDelta += 10;
              reaction = `😤 Сразу «Бито» после 1 карты при наличии второй ${RANK_NAMES[heldDup.rank]}-ки в руке! (+10 Тильт)`;
            }
          }
        }
      } else if (move.type === 'FINISH_THROW') {
        if (state.table.length === 1) {
          const r0 = state.table[0].atk.rank;
          let heldLow = null;
          for (let i = 0; i < h0Len; i++) {
            const c = hand0[i];
            if (c.suit !== trump && c.rank === r0 && c.rank <= lowLimit) { heldLow = c; break; }
          }
          if (heldLow) {
            state.stats.zeroFeedTakes++;
            state.stats.dogmaBreaks++;
            if (!fastMode) {
              tiltDelta += 9;
              reaction = `🤐 0 карт вдогонку: соперник берёт, а ты не дал вторую ${RANK_NAMES[heldLow.rank]}-ку! (+9 Тильт)`;
            }
          }
        } else if (state.table.length >= 3) {
          state.stats.avalancheBouts++;
          if (!fastMode) {
            tiltDelta += 16;
            reaction = `🌊 ЛАВИНА! Соперник забирает крупный стол! (+16 Тильт)`;
          }
        }
      }
    } else {
      if (move.type === 'DEFEND_CARD') {
        const atkC = move.atkCard;
        const defC = move.card;
        if (defC.suit === trump && atkC.suit !== trump && atkC.rank <= lowLimit) {
          state.stats.oppTrumpOnTrash++;
          if (!fastMode) {
            tiltDelta += 14;
            reaction = `🤬 Соперник тратит козырь (${defC.label}) на мелкую карту (${atkC.label})! (+14 Тильт)`;
          }
        } else if (!fastMode && defC.rank >= 13 && atkC.rank <= lowLimit) {
          tiltDelta += 8;
          reaction = `😣 Сопернику пришлось потратить ${defC.label} на мелкую ${atkC.label}.`;
        }
      } else if (move.type === 'TAKE') {
        state.stats.oppForcedTakes++;
        if (!fastMode) {
          tiltDelta += 12;
          reaction = `🔥 Соперник вынужден забрать стол! (+12 Тильт)`;
        }
      }
    }

    return fastMode ? null : { reaction, tiltDelta };
  }

  // ИТОГОВЫЙ РАСЧЕТ 6 КОМПОНЕНТОВ БЕСЯЧЕСТИ ПО ПАЧКЕ ПАРТИЙ
  function computeBatchTiltMetrics(aggStats, gamesCount) {
    const g = Math.max(1, gamesCount);
    // Нормализуем каждую из 6 осей в диапазон 0..100
    const dogmaBreak = Math.min(100, Math.round((aggStats.dogmaBreaks / g) * 24));
    const painDilemma = Math.min(100, Math.round(((aggStats.oppTrumpOnTrash * 1.4 + aggStats.oppForcedTakes * 0.6) / g) * 22));
    const avalanche = Math.min(100, Math.round(((aggStats.avalancheBouts * 2.2 + aggStats.maxHand0Avg * 0.35) / g) * 18));
    const comebackShock = Math.min(100, Math.round((aggStats.comebackWins / Math.max(1, aggStats.wins)) * 115));
    const suitVacuum = Math.min(100, Math.round((aggStats.suitVacuumHits / g) * 28));
    const grindDribble = Math.min(100, Math.round(((aggStats.dribbleSingleStops * 1.7 + aggStats.zeroFeedTakes * 1.5) / g) * 26));

    const totalTilt = Math.min(99, Math.round(
      dogmaBreak * 0.22 +
      painDilemma * 0.22 +
      avalanche * 0.20 +
      comebackShock * 0.14 +
      suitVacuum * 0.11 +
      grindDribble * 0.11
    ));

    return {
      totalTilt,
      dimensions: {
        dogmaBreak,
        painDilemma,
        avalanche,
        comebackShock,
        suitVacuum,
        grindDribble
      }
    };
  }

  global.PsychEngine = {
    HUMAN_ARCHETYPES,
    TILT_DIMENSIONS,
    getArchetypeById,
    chooseHumanMove,
    evaluateMoveTilt,
    computeBatchTiltMetrics
  };
  }
  root.__initPsychEngine = initPsychEngine;
  initPsychEngine(root);
})(typeof self !== 'undefined' ? self : window);
