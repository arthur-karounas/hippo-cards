(function (root) {
  'use strict';
  function initDurakCore(global) {

  const SUITS = ['♠', '♣', '♥', '♦'];
  const RED_SUITS = new Set(['♥', '♦']);
  const RANK_NAMES = {
    2: '2', 3: '3', 4: '4', 5: '5',
    6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'В', 12: 'Д', 13: 'К', 14: 'Т'
  };

  function buildProtoDeck(deckSize) {
    const minRank = deckSize === 52 ? 2 : 6;
    const deck = [];
    let id = 0;
    for (let r = minRank; r <= 14; r++) {
      for (let s = 0; s < 4; s++) {
        deck.push(Object.freeze({
          id: id++,
          rank: r,
          suit: SUITS[s],
          suitIdx: s,
          label: RANK_NAMES[r] + SUITS[s]
        }));
      }
    }
    return deck;
  }

  const PROTO_DECK_36 = buildProtoDeck(36);
  const PROTO_DECK_52 = buildProtoDeck(52);

  function createDeck(deckSize) {
    return (deckSize === 52 ? PROTO_DECK_52 : PROTO_DECK_36).slice();
  }

  let _xorSeed = (Date.now() ^ (Math.random() * 0x100000000)) | 1;
  function shuffle(array, rng) {
    if (rng) {
      for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = array[i];
        array[i] = array[j];
        array[j] = tmp;
      }
      return array;
    }
    let s = _xorSeed;
    for (let i = array.length - 1; i > 0; i--) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      const j = ((s >>> 0) % (i + 1));
      const tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    _xorSeed = s | 1;
    return array;
  }

  function canBeat(atkCard, defCard, trumpSuit) {
    if (defCard.suit === atkCard.suit) {
      return defCard.rank > atkCard.rank;
    }
    return defCard.suit === trumpSuit && atkCard.suit !== trumpSuit;
  }

  function analyzeHand(hand, trumpSuit, minRank) {
    const rankCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const suitCounts = { '♠': 0, '♣': 0, '♥': 0, '♦': 0 };
    let trumpCount = 0;
    let lowTrashCount = 0;
    let highRoyalsCount = 0;
    const lowThreshold = minRank === 2 ? 7 : 9;

    for (let i = 0; i < hand.length; i++) {
      const c = hand[i];
      rankCounts[c.rank]++;
      suitCounts[c.suit]++;
      if (c.suit === trumpSuit) trumpCount++;
      else if (c.rank <= lowThreshold) lowTrashCount++;
      else if (c.rank >= 11) highRoyalsCount++;
    }

    let pairs = 0;
    let triples = 0;
    let quads = 0;
    let lowSetsCount = 0;
    const setRanks = [];

    for (let r = minRank; r <= 14; r++) {
      const cnt = rankCounts[r];
      if (cnt >= 2) {
        setRanks.push({ rank: r, count: cnt });
        if (cnt === 2) pairs++;
        else if (cnt === 3) triples++;
        else quads++;
        if (r <= lowThreshold + 1) lowSetsCount++;
      }
    }

    return {
      rankCounts,
      suitCounts,
      trumpCount,
      lowTrashCount,
      highRoyalsCount,
      pairs,
      triples,
      quads,
      totalSets: pairs + triples + quads,
      lowSetsCount,
      setRanks
    };
  }

  function createGameState(deckSize, rng) {
    const minRank = deckSize === 52 ? 2 : 6;
    const deck = shuffle(createDeck(deckSize), rng);
    const hands = [[], []]; // 0 = Hero (Аномалия), 1 = Opponent (Психотип человека)
    for (let i = 0; i < 6; i++) {
      hands[0].push(deck.pop());
      hands[1].push(deck.pop());
    }
    const trumpCard = deck[0];
    const trumpSuit = trumpCard.suit;
    // Козырь кладем под низ колоды (индекс 0 берется последним при pop)

    // Определяем, кто ходит первым (младший козырь)
    let attacker = 0;
    let lowestTrump0 = 99;
    let lowestTrump1 = 99;
    for (const c of hands[0]) if (c.suit === trumpSuit && c.rank < lowestTrump0) lowestTrump0 = c.rank;
    for (const c of hands[1]) if (c.suit === trumpSuit && c.rank < lowestTrump1) lowestTrump1 = c.rank;
    if (lowestTrump1 < lowestTrump0) attacker = 1;

    return {
      deckSize,
      minRank,
      deck,
      trumpCard,
      trumpSuit,
      hands,
      table: [], // элементы: { atk: Card, def: Card | null }
      discard: [],
      attacker,
      defender: 1 - attacker,
      phase: 'ATTACK', // 'ATTACK' | 'DEFEND' | 'THROW_IN' | 'GAME_OVER'
      defenderTaking: false,
      firstBitoDone: false,
      turnNumber: 1,
      maxCardsPerBout: 5,
      winner: null,
      history: [],
      memory: {
        trumpsInDiscard: 0,
        oppEmptySuitMask: 0,
        oppKnownRankMask: 0,
        oppEmptySuits: { '♠': false, '♣': false, '♥': false, '♦': false },
        oppKnownRanks: {},
        oppEarlyTrumpsUsed: 0,
        oppEarlyTakes: 0
      },
      stats: {
        maxHand0: 6,
        maxHand1: 6,
        minHand1BeforeEnd: 6,
        heroIntentionalTakes: 0,
        oppForcedTakes: 0,
        oppTrumpOnTrash: 0,
        avalancheBouts: 0,
        dribbleSingleStops: 0,
        zeroFeedTakes: 0,
        highCardLeads: 0,
        suitVacuumHits: 0,
        dogmaBreaks: 0,
        epaulettesWins: 0,
        trumpHoleHits: 0,
        heroTransfers: 0,
        counterTransfers: 0
      },
      boutTransfers: 0
    };
  }

  function getTableRankMask(state) {
    let mask = 0;
    const tbl = state.table;
    for (let i = 0; i < tbl.length; i++) {
      mask |= (1 << tbl[i].atk.rank);
      if (tbl[i].def) mask |= (1 << tbl[i].def.rank);
    }
    return mask;
  }

  function getTableRanks(state) {
    const set = new Set();
    for (let i = 0; i < state.table.length; i++) {
      set.add(state.table[i].atk.rank);
      if (state.table[i].def) set.add(state.table[i].def.rank);
    }
    return set;
  }

  function getUncoveredPairIndex(state) {
    for (let i = 0; i < state.table.length; i++) {
      if (!state.table[i].def) return i;
    }
    return -1;
  }

  function canThrowMore(state) {
    const maxBout = state.firstBitoDone ? 6 : 5;
    const tLen = state.table.length;
    if (tLen >= maxBout) return false;
    const defHandLen = state.hands[state.defender].length;
    let uncovered = 0;
    for (let i = 0; i < tLen; i++) {
      if (!state.table[i].def) uncovered++;
    }
    return defHandLen > uncovered;
  }

  // Проверка: можно ли перевести карты на соперника (Переводной Дурак)
  function canTransfer(state) {
    const tLen = state.table.length;
    if (tLen === 0) return false;
    const maxBout = state.firstBitoDone ? 6 : 5;
    if (tLen >= maxBout) return false;
    // Переводить можно только пока ни одна карта на столе ещё не побита
    for (let i = 0; i < tLen; i++) {
      if (state.table[i].def !== null) return false;
    }
    // У атакующего должно хватить карт в руке, чтобы отбить все переведённые карты (tLen + 1)
    return state.hands[state.attacker].length >= tLen + 1;
  }

  function getLegalMoves(state, playerIdx) {
    if (state.phase === 'GAME_OVER') return [];
    const hand = state.hands[playerIdx];

    if (state.phase === 'ATTACK' || state.phase === 'THROW_IN') {
      if (playerIdx !== state.attacker) return [];
      const moves = [];
      if (state.table.length === 0) {
        for (let i = 0; i < hand.length; i++) {
          moves.push({ type: 'ATTACK_CARD', card: hand[i] });
        }
        return moves;
      }
      if (canThrowMore(state)) {
        const mask = getTableRankMask(state);
        for (let i = 0; i < hand.length; i++) {
          if ((mask & (1 << hand[i].rank)) !== 0) {
            moves.push({ type: 'THROW_CARD', card: hand[i] });
          }
        }
      }
      // Если стол пуст нельзя пасовать, иначе можно сказать Бито / Завершить подкидывание
      moves.push({ type: state.defenderTaking ? 'FINISH_THROW' : 'BITO' });
      return moves;
    }

    if (state.phase === 'DEFEND') {
      if (playerIdx !== state.defender) return [];
      const idx = getUncoveredPairIndex(state);
      if (idx === -1) return [];
      const atkCard = state.table[idx].atk;
      const moves = [];
      const allowTransfer = canTransfer(state);
      const transferRank = state.table[0].atk.rank;

      if (allowTransfer) {
        for (let i = 0; i < hand.length; i++) {
          if (hand[i].rank === transferRank) {
            moves.push({ type: 'TRANSFER_CARD', card: hand[i] });
          }
        }
      }
      for (let i = 0; i < hand.length; i++) {
        if (canBeat(atkCard, hand[i], state.trumpSuit)) {
          moves.push({ type: 'DEFEND_CARD', card: hand[i], pairIndex: idx, atkCard });
        }
      }
      moves.push({ type: 'TAKE' });
      return moves;
    }

    return [];
  }

  function removeCardFromHand(hand, card) {
    const id = card.id;
    for (let i = 0; i < hand.length; i++) {
      if (hand[i].id === id) {
        hand.splice(i, 1);
        return;
      }
    }
  }

  function refillHands(state) {
    const hA = state.hands[state.attacker];
    const hD = state.hands[state.defender];
    const deck = state.deck;
    while (hA.length < 6 && deck.length > 0) hA.push(deck.pop());
    while (hD.length < 6 && deck.length > 0) hD.push(deck.pop());
    const len0 = state.hands[0].length;
    const len1 = state.hands[1].length;
    if (len0 > state.stats.maxHand0) state.stats.maxHand0 = len0;
    if (len1 > state.stats.maxHand1) state.stats.maxHand1 = len1;
    if (deck.length <= 4 && len1 > 0 && len1 < state.stats.minHand1BeforeEnd) {
      state.stats.minHand1BeforeEnd = len1;
    }
  }

  function checkWinner(state) {
    if (state.deck.length > 0) return false;
    const h0 = state.hands[0].length;
    const h1 = state.hands[1].length;
    if (h0 === 0 && h1 === 0) {
      state.phase = 'GAME_OVER';
      state.winner = 'DRAW';
      return true;
    }
    if (h0 === 0) {
      state.phase = 'GAME_OVER';
      state.winner = 0;
      return true;
    }
    if (h1 === 0) {
      state.phase = 'GAME_OVER';
      state.winner = 1;
      return true;
    }
    return false;
  }

  function applyMove(state, move) {
    const atk = state.attacker;
    const def = state.defender;

    if (move.type === 'TRANSFER_CARD') {
      removeCardFromHand(state.hands[def], move.card);
      state.table.push({ atk: move.card, def: null });
      state.boutTransfers = (state.boutTransfers || 0) + 1;
      if (def === 0) {
        state.stats.heroTransfers++;
        if (state.boutTransfers >= 2) state.stats.counterTransfers++;
      }
      // Меняем атакующего и защищающегося местами!
      state.attacker = def;
      state.defender = atk;
      state.phase = 'DEFEND';
      return;
    }

    if (move.type === 'ATTACK_CARD' || move.type === 'THROW_CARD') {
      removeCardFromHand(state.hands[atk], move.card);
      state.table.push({ atk: move.card, def: null });
      if (state.defenderTaking) {
        state.phase = 'THROW_IN';
      } else {
        state.phase = 'DEFEND';
      }
      return;
    }

    if (move.type === 'DEFEND_CARD') {
      removeCardFromHand(state.hands[def], move.card);
      const idx = move.pairIndex !== undefined ? move.pairIndex : getUncoveredPairIndex(state);
      const atkC = state.table[idx].atk;
      state.table[idx].def = move.card;

      if (def === 1) {
        state.memory.oppKnownRankMask &= ~(1 << move.card.rank);
        if (move.card.suit === state.trumpSuit && atkC.suit !== state.trumpSuit) {
          state.memory.oppEmptySuitMask |= (1 << atkC.suitIdx);
          state.memory.oppEmptySuits[atkC.suit] = true;
          if (state.turnNumber <= 4) state.memory.oppEarlyTrumpsUsed++;
        }
      }

      // Если все карты на столе покрыты
      if (getUncoveredPairIndex(state) === -1) {
        if (state.hands[def].length === 0 || state.hands[atk].length === 0 || !canThrowMore(state)) {
          // Автоматическое Бито
          finishBoutBito(state);
        } else {
          state.phase = 'ATTACK';
        }
      } else {
        state.phase = 'DEFEND';
      }
      return;
    }

    if (move.type === 'TAKE') {
      state.defenderTaking = true;
      if (canThrowMore(state)) {
        const mask = getTableRankMask(state);
        const atkHand = state.hands[atk];
        let hasThrow = false;
        for (let i = 0; i < atkHand.length; i++) {
          if ((mask & (1 << atkHand[i].rank)) !== 0) {
            hasThrow = true;
            break;
          }
        }
        if (hasThrow) {
          state.phase = 'THROW_IN';
          return;
        }
      }
      finishBoutTake(state);
      return;
    }

    if (move.type === 'BITO') {
      finishBoutBito(state);
      return;
    }

    if (move.type === 'FINISH_THROW') {
      finishBoutTake(state);
      return;
    }
  }

  function finishBoutBito(state) {
    for (let i = 0; i < state.table.length; i++) {
      const pair = state.table[i];
      state.discard.push(pair.atk);
      if (pair.atk.suit === state.trumpSuit) state.memory.trumpsInDiscard++;
      if (pair.def) {
        state.discard.push(pair.def);
        if (pair.def.suit === state.trumpSuit) state.memory.trumpsInDiscard++;
      }
    }
    state.table = [];
    state.boutTransfers = 0;
    state.defenderTaking = false;
    state.firstBitoDone = true;
    const deckHadCards = state.deck.length > 0;
    refillHands(state);
    if (deckHadCards) {
      state.memory.oppEmptySuitMask = 0;
      state.memory.oppEmptySuits['♠'] = false;
      state.memory.oppEmptySuits['♣'] = false;
      state.memory.oppEmptySuits['♥'] = false;
      state.memory.oppEmptySuits['♦'] = false;
    }
    if (!checkWinner(state)) {
      const oldDef = state.defender;
      state.attacker = oldDef;
      state.defender = 1 - oldDef;
      state.phase = 'ATTACK';
      state.turnNumber++;
    }
  }

  function finishBoutTake(state) {
    const def = state.defender;
    for (let i = 0; i < state.table.length; i++) {
      const pair = state.table[i];
      state.hands[def].push(pair.atk);
      if (def === 1) {
        state.memory.oppKnownRankMask |= (1 << pair.atk.rank);
      }
      if (pair.def) {
        state.hands[def].push(pair.def);
        if (def === 1) {
          state.memory.oppKnownRankMask |= (1 << pair.def.rank);
        }
      }
    }
    if (def === 1) {
      if (state.turnNumber <= 4) state.memory.oppEarlyTakes++;
      for (let i = 0; i < state.table.length; i++) {
        const p = state.table[i];
        if (!p.def && p.atk.suit !== state.trumpSuit && p.atk.rank <= 9) {
          state.memory.oppEmptySuitMask |= (1 << p.atk.suitIdx);
          state.memory.oppEmptySuits[p.atk.suit] = true;
          break;
        }
      }
    }
    state.table = [];
    state.boutTransfers = 0;
    state.defenderTaking = false;
    refillHands(state);
    if (!checkWinner(state)) {
      state.phase = 'ATTACK';
      state.turnNumber++;
    }
  }

  function sortHandForDisplay(hand, trumpSuit) {
    return [...hand].sort((a, b) => {
      const aT = a.suit === trumpSuit ? 1 : 0;
      const bT = b.suit === trumpSuit ? 1 : 0;
      if (aT !== bT) return aT - bT;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.suitIdx - b.suitIdx;
    });
  }

  global.DurakCore = {
    SUITS,
    RED_SUITS,
    RANK_NAMES,
    createDeck,
    canBeat,
    canTransfer,
    analyzeHand,
    createGameState,
    getTableRankMask,
    getTableRanks,
    getLegalMoves,
    applyMove,
    sortHandForDisplay
  };
  }
  root.__initDurakCore = initDurakCore;
  initDurakCore(root);
})(typeof self !== 'undefined' ? self : window);
