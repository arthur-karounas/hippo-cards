(function (root) {
  'use strict';
  function initGenomeLab(global) {

  const { analyzeHand, getLegalMoves, createGameState, applyMove, RANK_NAMES } = global.DurakCore;
  const { chooseHumanMove, evaluateMoveTilt, computeBatchTiltMetrics } = global.PsychEngine;

  // ТОЧНЫЕ ИЗМЕРИМЫЕ ПАРАМЕТРЫ, КОТОРЫЕ ПОДСТАВЛЯЮТСЯ ПРЯМО В ТЕКСТ 5 ПРАВИЛ И В КОД:
  const BITO_RANK_LIMITS = [8, 9, 10, 11, 12];       // 5 вариантов порога ранга при подкидывании в отбой
  const TAKE_RANK_LIMITS = [8, 9, 10, 11, 12];       // 5 вариантов порога ранга при докидке вдогонку
  const DEF_TRUMP_LIMITS = [0, 8, 9, 10, 11, 12, 14]; // 7 вариантов: какого макс. козыря не жалко потратить в защите (0 = козыри не тратить)
  const DEF_HAND_CAPS = [6, 7, 8, 9];                // 4 варианта: при скольких картах в руке разрешён намеренный забор
  // 4 стратегии Перевода и реакции на чужой Перевод (Переводной Дурак):
  const TRANSFER_RULES = [
    'tr_always_up_to_trump',   // Переводить всегда (некозырной или козырем <= порога)
    'tr_no_trump_transfer',    // Переводить только некозырными (козыри в перевод не отдавать)
    'tr_hold_low_le8_trap',    // Мелочь <=8 НЕ переводить (скрывать пару/бить), переводить только >=9
    'tr_take_transferred_pair' // Если враг перевёл на тебя пару <=9 (и нет 3-й карты для контр-перевода) — забирать готовую пару в руку
  ];

  const GENE_OPTIONS = {
    // 1. ТВОЙ ЗАХОД НА ПУСТОЙ СТОЛ (КОЛОДА ЛЕЖИТ) — 11 вариантов
    leadRule: [
      { id: 'lead_low_single', tag: 'Младшая одиночка (пары держать)' },
      { id: 'lead_insured_single', tag: 'Одиночка со страховкой в масть от перевода' },
      { id: 'lead_high_single_k_10', tag: 'Старшая одиночка от К вниз до 10' },
      { id: 'lead_high_single_q_9', tag: 'Старшая одиночка от Д вниз до 9' },
      { id: 'lead_mid_9_11', tag: 'Средняя карта 9, 10 или В (6–8 держать)' },
      { id: 'lead_mid_8_10', tag: 'Средняя карта 8, 9 или 10 (6–7 держать)' },
      { id: 'lead_pair_first', tag: '1-я из пары (ловушка под свой контр-перевод)' },
      { id: 'lead_longest_suit', tag: 'Младшая карта самой частой масти в руке' },
      { id: 'lead_opp_empty_suit', tag: 'Масть, которую враг бил козырем или брал' },
      { id: 'lead_avoid_taken_ranks', tag: 'Одиночка ранга, которого враг не брал в прошлом ходу' },
      { id: 'lead_low_trump_if_3', tag: 'Младший козырь ≤10 (если в руке ≥3 козырей)' }
    ],

    // 2. ПОДКИДЫВАНИЕ, КОГДА ВРАГ ОТБИЛСЯ (КОЛОДА ЛЕЖИТ) — 7 вариантов
    throwBitoRule: [
      { id: 'bito_after_1', tag: 'Всегда сразу «Бито» после 1 карты' },
      { id: 'bito_singles_only', tag: 'Только одиночки (пары не разбивать)' },
      { id: 'bito_any_up_to_lim', tag: 'Любые некозырные карты до порога' },
      { id: 'bito_only_if_triple', tag: 'Только если в руке 3 или 4 карты этого ранга' },
      { id: 'bito_only_empty_suit', tag: 'Только масть, которую враг крыл козырем' },
      { id: 'bito_only_longest_suit', tag: 'Только свою самую частую масть в руке' },
      { id: 'bito_if_opp_le4', tag: 'Подкидывать только если у врага в руке ≤ 4 карт' }
    ],

    // 3. ДОКИДКА ВДОГОНКУ, КОГДА ВРАГ СКАЗАЛ «БЕРУ» — 7 вариантов
    throwTakeRule: [
      { id: 'take_feed_0', tag: '0 карт вдогонку (ничего не докидывать)' },
      { id: 'take_feed_max1_single', tag: 'Ровно 1 одиночную карту (пары не отдавать)' },
      { id: 'take_feed_max2_singles', tag: 'Максимум 2 одиночные карты (пары не отдавать)' },
      { id: 'take_feed_all_singles', tag: 'Все одиночные карты до порога (пары держать)' },
      { id: 'take_feed_all_up_to_lim', tag: 'Все некозырные карты до порога' },
      { id: 'take_feed_except_longest_suit', tag: 'Все некозырные, кроме своей самой частой масти' },
      { id: 'take_feed_heavy_near_end', tag: 'Одиночки ≤8, а перед концом колоды — все карты до порога' }
    ],

    // 4. ТВОЯ ЗАЩИТА (КОГДА КОЛОДА ЛЕЖИТ) — 8 вариантов
    defenseRule: [
      { id: 'def_strict_min', tag: 'Бить младшей в масть (всеми доступными до порога козыря)' },
      { id: 'def_keep_pairs', tag: 'Не разбивать свои пары (бить только одиночкой в масть)' },
      { id: 'def_take_for_pair', tag: 'Брать (через раз), если карта на столе даёт пару ≤ 9' },
      { id: 'def_take_for_triple', tag: 'Брать (через раз), если карта на столе даёт тройку/каре' },
      { id: 'def_take_longest_suit', tag: 'Брать (через раз), если на столе твоя самая частая масть ≤ 9' },
      { id: 'def_keep_kings_aces', tag: 'Не тратить в защите Королей и Тузов (только карты ≤ Д)' },
      { id: 'def_take_single_low_bait', tag: 'Брать (через раз) одиночную карту ≤ 8, если в руке ≤ 5 карт' },
      { id: 'def_iron_never_take', tag: 'Отбиваться всегда любой доступной картой (включая старший козырь)' }
    ],

    // 5. КОНЦОВКА БЕЗ КОЛОДЫ (КОГДА КОЗЫРЬ СО СТОЛА ЗАБРАЛИ) — 9 вариантов
    endgameRule: [
      { id: 'end_block_opp_le2_then_pair', tag: 'При ≤2 у врага — только пара или Т/К; иначе одиночка → выход парой' },
      { id: 'end_single_high_then_pair', tag: 'Сначала старшая одиночка → выход парой в 0 карт' },
      { id: 'end_single_low_then_pair', tag: 'Сначала младшая одиночка → выход парой в 0 карт' },
      { id: 'end_sets_first_low', tag: 'Сразу залп с самой младшей пары или тройки' },
      { id: 'end_sets_first_biggest', tag: 'Сразу залп с самого крупного комплекта (каре → тройка → пара)' },
      { id: 'end_top_down_cascade', tag: 'Атака строго по убыванию: от Тузов и Королей вниз к 6' },
      { id: 'end_keep_66_last', tag: 'Держать самую мелкую пару (6-6 / 2-2) строго на последний ход' },
      { id: 'end_empty_suit_first', tag: 'Атака в пустую масть врага, иначе с младшей карты' },
      { id: 'end_longest_suit_first', tag: 'Атака со своей самой длинной масти от младшей вверх' }
    ]
  };

  // ПОЛНАЯ ГЛУБИНА ПРОСТРАНСТВА ВАРИАЦИЙ:
  // 10 * 7 * 5 (bitoRank) * 6 * 5 (takeRank) * 8 * 7 (defTrump) * 4 (handCap) * 8 (endgame) = 18 816 000 уникальных алгоритмов!
  const TOTAL_GENOME_SPACE =
    GENE_OPTIONS.leadRule.length *
    GENE_OPTIONS.throwBitoRule.length *
    BITO_RANK_LIMITS.length *
    GENE_OPTIONS.throwTakeRule.length *
    TAKE_RANK_LIMITS.length *
    GENE_OPTIONS.defenseRule.length *
    DEF_TRUMP_LIMITS.length *
    DEF_HAND_CAPS.length *
    TRANSFER_RULES.length *
    GENE_OPTIONS.endgameRule.length;

  function rName(r) {
    return RANK_NAMES[r] || String(r);
  }

  // ГЕНЕРАТОР ТОЧНОГО, ИЗМЕРИМОГО ТЕКСТА 5 ПРАВИЛ ПО ГЕНОМУ (БЕЗ АБСТРАКЦИЙ, 1-В-1 С КОДОМ)
  function getCompassRulesText(genome) {
    const bLim = rName(genome.bitoRankLimit || 10);
    const tLim = rName(genome.takeRankLimit || 10);
    const dTrump = genome.defTrumpLimit !== undefined ? genome.defTrumpLimit : 11;
    const hCap = genome.defHandCap || 7;

    // Пункт 1: Твой заход (колода лежит)
    let r1 = '';
    let t1 = '';
    switch (genome.leadRule) {
      case 'lead_insured_single':
        t1 = 'Заход: одиночка со страховкой от перевода';
        r1 = '1. Твой заход (колода лежит) — ходи самой младшей некозырной одиночкой, к масти которой у тебя в руке есть ещё одна карта старше по рангу (чтобы легко побить, если враг переведёт). Если такой нет — любой младшей одиночкой.';
        break;
      case 'lead_high_single_k_10':
        t1 = 'Заход: одиночка К→10';
        r1 = '1. Твой заход (колода лежит) — ходи самой старшей некозырной одиночкой от Короля вниз до 10-ки (Тузов и пары не трогай). Если одиночек 10–К нет — ходи самой младшей некозырной картой.';
        break;
      case 'lead_high_single_q_9':
        t1 = 'Заход: одиночка Д→9';
        r1 = '1. Твой заход (колода лежит) — ходи самой старшей некозырной одиночкой от Дамы вниз до 9-ки (Королей, Тузов и пары не трогай). Если таких нет — самой младшей некозырной картой.';
        break;
      case 'lead_mid_9_11':
        t1 = 'Заход: средняя 9–В';
        r1 = '1. Твой заход (колода лежит) — ходи самой младшей некозырной картой ранга 9, 10 или Валет (карты 6, 7, 8 держи в руке). Если карт 9–В нет — ходи самой младшей картой.';
        break;
      case 'lead_mid_8_10':
        t1 = 'Заход: средняя 8–10';
        r1 = '1. Твой заход (колода лежит) — ходи самой младшей некозырной картой ранга 8, 9 или 10 (карты 6 и 7 держи в руке). Если карт 8–10 нет — ходи самой младшей картой.';
        break;
      case 'lead_pair_first':
        t1 = 'Заход: 1-я из пары (ловушка на перевод)';
        r1 = '1. Твой заход (колода лежит) — ходи одной картой из своей самой младшей пары или тройки (если враг переведёт этой же цифрой, у тебя в руке уже готова вторая карта для обратного контр-перевода). Если пар нет — младшей одиночкой.';
        break;
      case 'lead_longest_suit':
        t1 = 'Заход: самая частая масть';
        r1 = '1. Твой заход (колода лежит) — посчитай, какой некозырной масти у тебя в руке больше всего карт, и ходи самой младшей картой этой масти (при равенстве числа карт у мастей приоритет: ♠ → ♣ → ♥ → ♦; если в руке только козыри — младшим козырем).';
        break;
      case 'lead_opp_empty_suit':
        t1 = 'Заход: пустая масть врага';
        r1 = '1. Твой заход (колода лежит) — если враг в прошлых ходах бил какую-то масть козырем или брал её со стола, ходи младшей картой этой масти. Иначе — самой младшей некозырной одиночкой.';
        break;
      case 'lead_avoid_taken_ranks':
        t1 = 'Заход: мимо взятых врагом цифр';
        r1 = '1. Твой заход (колода лежит) — не ходи теми рангами (цифрами), которые враг забрал себе в руку в прошлом раунде; ходи самой младшей некозырной одиночкой любого другого ранга.';
        break;
      case 'lead_low_trump_if_3':
        t1 = 'Заход: козырь (при ≥3 коз.)';
        r1 = '1. Твой заход (колода лежит) — если у тебя в руке ≥ 3 козырей и младший из них ранга ≤ 10, ходи этим младшим козырем. Иначе — самой младшей некозырной одиночкой.';
        break;
      default:
        t1 = 'Заход: младшая одиночка';
        r1 = '1. Твой заход (колода лежит) — ходи самой младшей некозырной одиночкой (картой без пары). Если все карты в руке парные — ходи с самой младшей пары.';
    }

    // Пункт 2: Подкидывание, когда враг отбился
    let r2 = '';
    let t2 = '';
    switch (genome.throwBitoRule) {
      case 'bito_after_1':
        t2 = 'Отбой: сразу «Бито» (0 докидок)';
        r2 = '2. Подкидывание (враг отбился) — никогда не подкидывай вторую карту. Сразу говори «Бито» после первой отбитой карты, даже если в руке есть пара.';
        break;
      case 'bito_singles_only':
        t2 = `Отбой: только одиночки ≤${bLim}`;
        r2 = `2. Подкидывание (враг отбился) — подкидывай только некозырную одиночку (не из своей пары) ранга до ${bLim} включительно. Карты старше ${bLim}, свои пары и козыри не подкидывай — говори «Бито».`;
        break;
      case 'bito_only_if_triple':
        t2 = `Отбой: только тройки ≤${bLim}`;
        r2 = `2. Подкидывание (враг отбился) — если у тебя в руке только пара этого ранга, вторую карту не подкидывай («Бито»). Подкидывай только если у тебя 3 или 4 карты этого ранга (до ${bLim}).`;
        break;
      case 'bito_only_empty_suit':
        t2 = `Отбой: только пустая масть ≤${bLim}`;
        r2 = `2. Подкидывание (враг отбился) — подкидывай некозырную карту (ранга до ${bLim}) только той масти, которую враг уже бил козырем или брал. Другие масти не подкидывай — «Бито».`;
        break;
      case 'bito_only_longest_suit':
        t2 = `Отбой: только частая масть ≤${bLim}`;
        r2 = `2. Подкидывание (враг отбился) — подкидывай карту (ранга до ${bLim}) только своей самой многочисленной масти в руке. Другие масти не подкидывай — «Бито».`;
        break;
      case 'bito_if_opp_le4':
        t2 = `Отбой: докидка ≤${bLim} при ≤4 у врага`;
        r2 = `2. Подкидывание (враг отбился) — если у врага в руке > 4 карт, сразу говори «Бито» после 1 карты. Если у врага ≤ 4 карт — подкидывай все некозырные карты ранга до ${bLim} включительно.`;
        break;
      default:
        t2 = `Отбой: все некозырные ≤${bLim}`;
        r2 = `2. Подкидывание (враг отбился) — подкидывай любые некозырные карты ранга до ${bLim} включительно. Карты старше ${bLim} и козыри не подкидывай — говори «Бито».`;
    }

    // Пункт 3: Докидка вдогонку, когда враг сказал «Беру»
    let r3 = '';
    let t3 = '';
    switch (genome.throwTakeRule) {
      case 'take_feed_0':
        t3 = 'На «Беру»: 0 карт вдогонку';
        r3 = '3. Докидка (враг сказал «Беру») — пока колода лежит, не докидывай вдогонку вообще ни одной карты (0 карт вдогонку).';
        break;
      case 'take_feed_max1_single':
        t3 = `На «Беру»: макс. 1 одиночка ≤${tLim}`;
        r3 = `3. Докидка (враг сказал «Беру») — докинь вдогонку максимум 1 некозырную одиночку ранга до ${tLim} включительно (свои пары не разбивай). Больше 1 карты не докидывай.`;
        break;
      case 'take_feed_max2_singles':
        t3 = `На «Беру»: макс. 2 одиночки ≤${tLim}`;
        r3 = `3. Докидка (враг сказал «Беру») — докинь вдогонку не более 2 некозырных одиночек ранга до ${tLim} включительно (свои пары не отдавай).`;
        break;
      case 'take_feed_all_singles':
        t3 = `На «Беру»: все одиночки ≤${tLim}`;
        r3 = `3. Докидка (враг сказал «Беру») — докидывай все некозырные одиночки ранга до ${tLim} включительно, но карты из своих пар и троек оставляй себе.`;
        break;
      case 'take_feed_except_longest_suit':
        t3 = `На «Беру»: все ≤${tLim} кроме частой масти`;
        r3 = `3. Докидка (враг сказал «Беру») — докидывай некозырные карты ранга до ${tLim}, кроме карт твоей самой многочисленной масти (её копи у себя).`;
        break;
      case 'take_feed_heavy_near_end':
        t3 = `На «Беру»: одиночки ≤8, в конце колоды все ≤${tLim}`;
        r3 = `3. Докидка (враг сказал «Беру») — пока колода высокая, докидывай только одиночки ≤ 8 (пары не отдавай); а когда в колоде остались последние карты над козырем — докидывай все некозырные карты до ${tLim}.`;
        break;
      default:
        t3 = `На «Беру»: все некозырные ≤${tLim}`;
        r3 = `3. Докидка (враг сказал «Беру») — докидывай вдогонку все некозырные карты ранга до ${tLim} включительно (карты старше ${tLim} и козыри не отдавай).`;
    }

    // Пункт 4: Твоя защита и Перевод (колода лежит)
    const trRule = genome.transferRule || 'tr_always_up_to_trump';
    let transferText = '';
    let trShort = '';
    if (trRule === 'tr_no_trump_transfer') {
      trShort = 'перевод без коз.';
      transferText = 'ПЕРЕВОД: если есть такая же некозырная цифра — переводи на врага (козырем никогда не переводи).';
    } else if (trRule === 'tr_hold_low_le8_trap') {
      trShort = 'перевод только ≥9';
      transferText = 'ПЕРЕВОД: мелкие карты ≤ 8 НЕ переводи (скрывай свою пару: бей в масть или бери); переводи на врага только карты ранга ≥ 9.';
    } else if (trRule === 'tr_take_transferred_pair') {
      trShort = 'брать перевод пары ≤9';
      transferText = `ПЕРЕВОД: одиночную атаку переводи той же цифрой. Но если враг сам ПЕРЕВЁЛ на тебя (на столе ≥ 2 карт одного ранга ≤ 9) и 3-й карты для обратного перевода нет — не бей их, сразу говори «Беру» (забирай готовую пару себе в руку ≤ ${hCap} карт).`;
    } else {
      trShort = 'перевод всегда';
      transferText = dTrump === 0
        ? 'ПЕРЕВОД: если есть такая же некозырная цифра — всегда переводи на врага.'
        : `ПЕРЕВОД: если есть такая же цифра (некозырная или козырь ≤ ${rName(dTrump)}) — всегда переводи на врага.`;
    }

    const matchTableNote = 'При выборе карты в масть старайся бить той цифрой, которая уже лежит на столе (чтобы не открывать врагу новую цифру для докидки).';
    const trumpClause =
      dTrump === 0 ? `${transferText} ${matchTableNote} Козыри в защите не трать (если в масть нечем крыть — «Беру»).` :
      dTrump >= 14 ? `${transferText} ${matchTableNote} Иначе бей в масть или любым младшим козырем.` :
      `${transferText} ${matchTableNote} Иначе бей в масть или козырем ≤ ${rName(dTrump)} (козырь старше ${rName(dTrump)} не трать — «Беру»).`;

    let r4 = '';
    let t4 = '';
    switch (genome.defenseRule) {
      case 'def_iron_never_take':
        t4 = 'Защита: бить всё (не брать)';
        r4 = '4. Твоя защита (колода лежит) — всегда отбивайся младшей подходящей картой в масть, а при отсутствии масти — любым младшим козырем. Бери только когда побить физически невозможно.';
        break;
      case 'def_keep_pairs':
        t4 = `Защита: хранить пары, коз. ≤${dTrump || 'нет'}`;
        r4 = `4. Твоя защита (колода лежит) — бей младшей одиночной картой в масть (свои пары не разбивай, если у тебя ≤ ${hCap} карт). ${trumpClause}`;
        break;
      case 'def_take_for_pair':
        t4 = `Защита: брать в пару ≤9 (рука ≤${hCap})`;
        r4 = `4. Твоя защита (колода лежит) — если на столе карта ранга ≤ 9 совпадает по цифре с картой в твоей руке (даёт пару/тройку) и у тебя ≤ ${hCap} карт — говори «Беру» (но не 2 защиты подряд). Иначе бей в масть. ${trumpClause}`;
        break;
      case 'def_take_for_triple':
        t4 = `Защита: брать в тройку (рука ≤${hCap})`;
        r4 = `4. Твоя защита (колода лежит) — если на столе карта того же ранга, что твоя готовая пара в руке (даёт тройку/каре) и у тебя ≤ ${hCap} карт — говори «Беру» (не 2 раза подряд). Иначе бей в масть. ${trumpClause}`;
        break;
      case 'def_take_longest_suit':
        t4 = `Защита: скупать частую масть (≤${hCap})`;
        r4 = `4. Твоя защита (колода лежит) — если в тебя пошли твоей самой многочисленной мастью (ранг ≤ 9) и у тебя ≤ ${hCap} карт — говори «Беру» (не 2 раза подряд). Остальные масти бей в масть. ${trumpClause}`;
        break;
      case 'def_keep_kings_aces':
        t4 = `Защита: К/Т не тратить, коз. ≤${dTrump || 'нет'}`;
        r4 = `4. Твоя защита (колода лежит) — отбивайся в масть только картами до Дамы включительно (Королей и Тузов при руке ≤ ${hCap} карт не трать — говори «Беру»). ${trumpClause}`;
        break;
      case 'def_take_single_low_bait':
        t4 = `Защита: приманка ≤5 / перевод без коз. / отбой ≤${rName(dTrump)}`;
        r4 = `4. Твоя защита (колода лежит) — а) Приманка: если одновременно у тебя ≤ 5 карт И у врага ≥ 4 карт И на столе 1 карта ранга ≤ 8 И в прошлой защите ты не брал — сразу скажи «Беру»; б) Перевод: иначе, если есть такая же некозырная цифра — переводи на врага (козырем не переводи); в) Отбой: иначе бей в масть (сначала цифрой, которая уже есть на столе → иначе младшей одиночкой → иначе младшей из пары) или козырем ≤ ${rName(dTrump)}. Если нужен козырь старше ${rName(dTrump)}: когда одновременно у тебя ≤ ${hCap} карт И у врага ≥ 4 карт И на столе ≤ 2 карт И в прошлой защите ты не брал — говори «Беру», иначе бей младшим козырем.`;
        break;
      default:
        t4 = `Защита: ${trShort}, коз. ≤${dTrump || 'нет'}`;
        r4 = `4. Твоя защита (колода лежит) — бей самой младшей подходящей картой в масть. ${trumpClause}`;
    }

    // Пункт 5: Концовка без колоды
    let r5 = '';
    let t5 = '';
    switch (genome.endgameRule) {
      case 'end_block_opp_le2_then_pair':
        t5 = 'Без колоды: при ≤2 у врага пара/старшая → выход';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё (если после отбоя у тебя останется 1 карта или 1 пара — не переводи, а побей и выйди следующим ходом). В атаке: если у врага ≤ 2 карт — никогда не ходи мелкой одиночкой (ходи только с пары/тройки или старшей карты Т/К/козырь); иначе сначала ходи старшей одиночкой, а пару оставь на выход.';
        break;
      case 'end_single_high_then_pair':
        t5 = 'Без колоды: старшая одиночка → пара';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: если у тебя есть и одиночки, и пара — сначала ходи самой старшей некозырной одиночкой, а пару оставь последним ходом для выхода в 0 карт.';
        break;
      case 'end_single_low_then_pair':
        t5 = 'Без колоды: младшая одиночка → пара';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: сначала избавься от самой младшей некозырной одиночки, а готовую пару/тройку оставь на последний ход.';
        break;
      case 'end_sets_first_biggest':
        t5 = 'Без колоды: залп с тройки/пары';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: сразу заходи с ранга, которого у тебя больше всего карт в руке (каре → тройка → пара), и подкидывай все карты этого ранга.';
        break;
      case 'end_top_down_cascade':
        t5 = 'Без колоды: сверху вниз Т→К→6';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: всегда заходи с самой старшей некозырной карты в руке по убыванию (Туз → Король → Дама → ... → 6).';
        break;
      case 'end_keep_66_last':
        t5 = 'Без колоды: перевод любой (и коз.), пару 6-6/7-7 в конец';
        r5 = '5. Когда колоды нет — а) Защита: если есть такая же цифра — ВСЕГДА переводи на врага (сначала некозырной, а если нет — ДАЖЕ КОЗЫРЕМ, кроме случая когда отбой 1 карты оставляет тебе 1 карту или 1 пару на выход); если перевести нечем — бей младшей в масть или младшим козырем; б) Заход: если есть мелкая некозырная пара (6-6 или 7-7) и другие карты — эту пару держи до конца, а из остальных карт ходи самой младшей некозырной (если остальные только козыри — младшим козырем); в) Подкидывание: подкидывай от младшей все подходящие некозырные карты (козыри — только для выхода в 0).';
        break;
      case 'end_empty_suit_first':
        t5 = 'Без колоды: удар в пустую масть';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: ходи младшей картой той масти, которую враг крыл козырем или брал; если такой нет — самой младшей некозырной картой.';
        break;
      case 'end_longest_suit_first':
        t5 = 'Без колоды: удар длинной мастью';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: ходи самой младшей картой той некозырной масти, которой у тебя в руке больше всего.';
        break;
      default:
        t5 = 'Без колоды: с младшей пары/карты';
        r5 = '5. Когда колоды нет (козырь забрали) — в защите бей всё. В атаке: если есть пара/тройка — ходи с самой младшей пары и подкидывай дубли; иначе ходи с самой младшей карты.';
    }

    return {
      tags: [t1, t2, t3, t4, t5],
      rules: [r1, r2, r3, r4, r5],
      weapon: t1.replace('Заход: ', '')
    };
  }

  const PRESET_STRATEGIES = [
    {
      id: 'surgical_grandmaster',
      name: 'Пустая масть врага + Старшая одиночка перед парой',
      origin: 'preset',
      shortDesc: 'Высокий винрейт: заходим в пустую масть врага, в отбой подкидываем одиночки ≤10, а без колоды пробиваем старшей одиночкой и выходим парой.',
      genome: {
        leadRule: 'lead_opp_empty_suit',
        throwBitoRule: 'bito_singles_only',
        bitoRankLimit: 10,
        throwTakeRule: 'take_feed_all_up_to_lim',
        takeRankLimit: 10,
        defenseRule: 'def_keep_pairs',
        defTrumpLimit: 10,
        defHandCap: 7,
        endgameRule: 'end_block_opp_le2_then_pair'
      }
    },
    {
      id: 'rank_inversion_sniper',
      name: 'Заход с одиночки К→10 + 0 карт вдогонку',
      origin: 'preset',
      shortDesc: 'Ходим со старших одиночек (К, Д, В, 10), при заборе врагом даём 0 карт вдогонку, а мелкие пары бережём на выход без колоды.',
      genome: {
        leadRule: 'lead_high_single_k_10',
        throwBitoRule: 'bito_singles_only',
        bitoRankLimit: 9,
        throwTakeRule: 'take_feed_0',
        takeRankLimit: 9,
        defenseRule: 'def_strict_min',
        defTrumpLimit: 11,
        defHandCap: 7,
        endgameRule: 'end_single_high_then_pair'
      }
    },
    {
      id: 'dribble_grinder',
      name: 'Заход 1-й из пары + Сразу «Бито» после 1 карты',
      origin: 'preset',
      shortDesc: 'Ходим первой картой из своей пары, но после ответа врага всегда сразу говорим «Бито» (вторую карту этой же пары кидаем следующим заходом).',
      genome: {
        leadRule: 'lead_pair_first',
        throwBitoRule: 'bito_after_1',
        bitoRankLimit: 10,
        throwTakeRule: 'take_feed_max1_single',
        takeRankLimit: 9,
        defenseRule: 'def_strict_min',
        defTrumpLimit: 12,
        defHandCap: 7,
        endgameRule: 'end_empty_suit_first'
      }
    },
    {
      id: 'goblin_avalanche',
      name: 'Забор в пару ≤9 (через раз) + Залп комплектами',
      origin: 'preset',
      shortDesc: 'Если карта на столе даёт нам пару ≤9 (и в руке ≤7 карт) — забираем стол (не 2 раза подряд), а без колоды бьём накопленными комплектами.',
      genome: {
        leadRule: 'lead_low_single',
        throwBitoRule: 'bito_singles_only',
        bitoRankLimit: 10,
        throwTakeRule: 'take_feed_all_singles',
        takeRankLimit: 9,
        defenseRule: 'def_take_for_pair',
        defTrumpLimit: 11,
        defHandCap: 7,
        endgameRule: 'end_sets_first_biggest'
      }
    },
    {
      id: 'suit_inquisitor',
      name: 'Скупка частой масти + Атака в пустую масть',
      origin: 'preset',
      shortDesc: 'Скупаем свою самую частую масть со стола (до 7 карт в руке, через раз) и атакуем по мастям, которые враг бил козырем.',
      genome: {
        leadRule: 'lead_opp_empty_suit',
        throwBitoRule: 'bito_any_up_to_lim',
        bitoRankLimit: 11,
        throwTakeRule: 'take_feed_except_longest_suit',
        takeRankLimit: 10,
        defenseRule: 'def_take_longest_suit',
        defTrumpLimit: 11,
        defHandCap: 7,
        endgameRule: 'end_longest_suit_first'
      }
    },
    {
      id: 'boomerang_cascade',
      name: 'Обход взятых врагом цифр + Каскад Т→К→6 без колоды',
      origin: 'preset',
      shortDesc: 'Не ходим в ранги, которые враг забрал в прошлом ходу, подкидываем до Дамы, а без колоды атакуем строго сверху вниз от Тузов к 6.',
      genome: {
        leadRule: 'lead_avoid_taken_ranks',
        throwBitoRule: 'bito_any_up_to_lim',
        bitoRankLimit: 12,
        throwTakeRule: 'take_feed_max1_single',
        takeRankLimit: 10,
        defenseRule: 'def_strict_min',
        defTrumpLimit: 12,
        defHandCap: 7,
        endgameRule: 'end_top_down_cascade'
      }
    },
    {
      id: 'epaulettes_finisher',
      name: 'Заход со средних 9–В + Мелкая пара 6-6 в конец',
      origin: 'preset',
      shortDesc: 'Пока колода лежит — заходим с 9, 10, В (не трогая 6–8), а без колоды держим самую мелкую пару 6-6 до последнего хода.',
      genome: {
        leadRule: 'lead_mid_9_11',
        throwBitoRule: 'bito_singles_only',
        bitoRankLimit: 10,
        throwTakeRule: 'take_feed_all_singles',
        takeRankLimit: 10,
        defenseRule: 'def_strict_min',
        defTrumpLimit: 11,
        defHandCap: 7,
        endgameRule: 'end_keep_66_last'
      }
    },
    {
      id: 'human_baseline',
      name: 'Эталон: Обычная стандартная игра',
      origin: 'baseline',
      shortDesc: 'Классическая игра: заход с самой мелкой карты, подкидывание всей мелочи ≤10, стандартная защита.',
      genome: {
        leadRule: 'lead_low_single',
        throwBitoRule: 'bito_any_up_to_lim',
        bitoRankLimit: 10,
        throwTakeRule: 'take_feed_all_up_to_lim',
        takeRankLimit: 10,
        defenseRule: 'def_strict_min',
        defTrumpLimit: 12,
        defHandCap: 6,
        endgameRule: 'end_sets_first_low',
        isBaseline: true
      }
    }
  ];

  // СВЕРХБЫСТРЫЙ ДЕТЕРМИНИРОВАННЫЙ ИСПОЛНИТЕЛЬ АЛГОРИТМА ИЗ 5 ПУНКТОВ (0 лишних массивов и сортировок)
  const _rankCntBuf = new Int8Array(15);
  const _suitCntBuf = new Int8Array(4);
  const SUIT_BY_IDX = ['♠', '♣', '♥', '♦'];

  function chooseAnomalyMove(state, strategy, fastMode) {
    const genome = strategy.genome;
    if (genome.isBaseline) {
      const mv = chooseHumanMove(state, 'standard', 0);
      return { move: mv, activeRuleIdx: 1, reason: fastMode ? '' : 'Стандартный ход.' };
    }

    const hand = state.hands[0];
    const hLen = hand.length;
    const oppHandLen = state.hands[1].length;
    const trump = state.trumpSuit;
    const hasDeck = state.deck.length > 0;
    const mem = state.memory;

    const bLim = genome.bitoRankLimit || 10;
    const tLim = genome.takeRankLimit || 10;
    const dTrump = genome.defTrumpLimit !== undefined ? genome.defTrumpLimit : 11;
    const hCap = genome.defHandCap || 7;

    // Мгновенный подсчёт рангов и мастей в статических типизированных буферах (0 аллокаций!)
    for (let r = 2; r <= 14; r++) _rankCntBuf[r] = 0;
    _suitCntBuf[0] = 0; _suitCntBuf[1] = 0; _suitCntBuf[2] = 0; _suitCntBuf[3] = 0;

    let trumpCount = 0;
    let nonTrumpCount = 0;
    let minTrumpCard = null;

    for (let i = 0; i < hLen; i++) {
      const c = hand[i];
      _rankCntBuf[c.rank]++;
      _suitCntBuf[c.suitIdx]++;
      if (c.suit === trump) {
        trumpCount++;
        if (!minTrumpCard || c.rank < minTrumpCard.rank) minTrumpCard = c;
      } else {
        nonTrumpCount++;
      }
    }

    let totalSets = 0;
    for (let r = state.minRank; r <= 14; r++) {
      if (_rankCntBuf[r] >= 2) totalSets++;
    }

    let mostFreqSuit = null;
    let bestSuitCnt = -1;
    for (let s = 0; s < 4; s++) {
      const sym = SUIT_BY_IDX[s];
      if (sym !== trump && _suitCntBuf[s] > bestSuitCnt) {
        bestSuitCnt = _suitCntBuf[s];
        mostFreqSuit = sym;
      }
    }

    // =========================================================================
    // ПУНКТ 5: КОГДА КОЛОДЫ НА СТОЛЕ УЖЕ НЕТ (!hasDeck)
    // =========================================================================
    if (!hasDeck) {
      if (state.phase === 'DEFEND') {
        const takeMove = { type: 'TAKE' };
        let pairIdx = -1;
        for (let i = 0; i < state.table.length; i++) {
          if (!state.table[i].def) { pairIdx = i; break; }
        }
        if (pairIdx === -1) return { move: takeMove, activeRuleIdx: 5, reason: '' };
        const atkCard = state.table[pairIdx].atk;

        // СЛЕПАЯ ЗОНА №3: Если на столе 1 карта и после её отбоя у нас останется 1 карта или 1 готовая пара — НЕ переводим, а бьём для мгновенного выхода на следующем ходу!
        const canWinNextTurnIfBeat = state.table.length === 1 && (hLen <= 2 || (hLen === 3 && totalSets >= 1));
        if (!canWinNextTurnIfBeat && global.DurakCore.canTransfer(state)) {
          const tRank = state.table[0].atk.rank;
          let bestTr = null;
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.rank === tRank && (!bestTr || (c.suit !== trump && bestTr.suit === trump))) bestTr = c;
          }
          if (bestTr) {
            return { move: { type: 'TRANSFER_CARD', card: bestTr }, activeRuleIdx: 5, reason: fastMode ? '' : `Пункт 5: переводим картой ${bestTr.label} на соперника.` };
          }
        }
        const tblMask5 = global.DurakCore.getTableRankMask(state);
        let bestDefCard = null;
        let bestScore = 999;
        for (let i = 0; i < hLen; i++) {
          const c = hand[i];
          if ( (c.suit === atkCard.suit && c.rank > atkCard.rank) || (c.suit === trump && atkCard.suit !== trump) ) {
            const matchBonus = ((tblMask5 & (1 << c.rank)) !== 0 && c.suit !== trump) ? -18 : 0;
            const sc = c.rank + (c.suit === trump ? 100 : 0) + matchBonus;
            if (sc < bestScore) { bestScore = sc; bestDefCard = c; }
          }
        }
        if (!bestDefCard) return { move: takeMove, activeRuleIdx: 5, reason: fastMode ? '' : 'Пункт 5: крыть нечем — берём.' };
        return {
          move: { type: 'DEFEND_CARD', card: bestDefCard, pairIndex: pairIdx, atkCard },
          activeRuleIdx: 5,
          reason: fastMode ? '' : `Пункт 5: бьём картой ${bestDefCard.label}.`
        };
      }

      if (state.phase === 'ATTACK' && state.table.length === 0) {
        const eg = genome.endgameRule;
        let pick = null;

        // СЛЕПАЯ ЗОНА №2: Когда у врага <= 2 карт без колоды — не дарим ему выход мелкой одиночкой!
        if ((eg === 'end_block_opp_le2_then_pair' || oppHandLen === 1) && oppHandLen <= 2 && hLen > 1) {
          // 1) Если есть пара/тройка — заходим с неё, чтобы нагрузить все карты врага
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (nonTrumpCount > 0 && c.suit === trump) continue;
            if (_rankCntBuf[c.rank] >= 2 && (!pick || c.rank < pick.rank)) pick = c;
          }
          // 2) Если пар нет — бьём самой старшей картой (Т/К), чтобы он не смог побить и выйти!
          if (!pick) {
            for (let i = 0; i < hLen; i++) {
              const c = hand[i];
              if (nonTrumpCount > 0 && c.suit === trump) continue;
              if (!pick || c.rank > pick.rank) pick = c;
            }
          }
        } else if ((eg === 'end_single_high_then_pair' || eg === 'end_block_opp_le2_then_pair') && totalSets >= 1 && nonTrumpCount > 0) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && (!pick || c.rank > pick.rank)) pick = c;
          }
        } else if (eg === 'end_single_low_then_pair' && totalSets >= 1 && nonTrumpCount > 0) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (eg === 'end_sets_first_biggest') {
          let bestCnt = 1;
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (nonTrumpCount > 0 && c.suit === trump) continue;
            const cnt = _rankCntBuf[c.rank];
            if (cnt >= 2 && (cnt > bestCnt || (cnt === bestCnt && (!pick || c.rank < pick.rank)))) {
              bestCnt = cnt; pick = c;
            }
          }
        } else if (eg === 'end_sets_first_low') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (nonTrumpCount > 0 && c.suit === trump) continue;
            if (_rankCntBuf[c.rank] >= 2 && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (eg === 'end_top_down_cascade') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (nonTrumpCount > 0 && c.suit === trump) continue;
            if (!pick || c.rank > pick.rank) pick = c;
          }
        } else if (eg === 'end_keep_66_last' && nonTrumpCount > 0) {
          let lowPairRank = -1;
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] >= 2 && c.rank <= state.minRank + 1) {
              lowPairRank = c.rank; break;
            }
          }
          if (lowPairRank !== -1 && hLen > _rankCntBuf[lowPairRank]) {
            for (let i = 0; i < hLen; i++) {
              const c = hand[i];
              if (c.rank !== lowPairRank && (nonTrumpCount === _rankCntBuf[lowPairRank] || c.suit !== trump)) {
                if (!pick || c.rank < pick.rank) pick = c;
              }
            }
          }
        } else if (eg === 'end_empty_suit_first' && nonTrumpCount > 0) {
          const eMask = mem.oppEmptySuitMask;
          if (eMask !== 0) {
            for (let i = 0; i < hLen; i++) {
              const c = hand[i];
              if (c.suit !== trump && (eMask & (1 << c.suitIdx)) !== 0 && (!pick || c.rank < pick.rank)) pick = c;
            }
          }
        } else if (eg === 'end_longest_suit_first' && mostFreqSuit && nonTrumpCount > 0) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit === mostFreqSuit && (!pick || c.rank < pick.rank)) pick = c;
          }
        }

        if (!pick) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (nonTrumpCount > 0 && c.suit === trump) continue;
            if (!pick || c.rank < pick.rank) pick = c;
          }
        }
        return { move: { type: 'ATTACK_CARD', card: pick }, activeRuleIdx: 5, reason: fastMode ? '' : `Пункт 5: заход с ${pick.label}.` };
      }

      if (state.phase === 'ATTACK' || state.phase === 'THROW_IN') {
        const stopMove = { type: state.defenderTaking ? 'FINISH_THROW' : 'BITO' };
        const maxBout = state.firstBitoDone ? 6 : 5;
        const tLen = state.table.length;
        if (tLen >= maxBout) return { move: stopMove, activeRuleIdx: 5, reason: '' };
        let uncovered = 0;
        let mask = 0;
        for (let i = 0; i < tLen; i++) {
          const p = state.table[i];
          mask |= (1 << p.atk.rank);
          if (p.def) mask |= (1 << p.def.rank);
          else uncovered++;
        }
        if (oppHandLen <= uncovered) return { move: stopMove, activeRuleIdx: 5, reason: '' };

        let bestThrow = null;
        let bestSc = 999;
        let totalThrows = 0;
        for (let i = 0; i < hLen; i++) {
          const c = hand[i];
          if ((mask & (1 << c.rank)) !== 0) {
            totalThrows++;
            const sc = c.rank + (c.suit === trump ? 100 : 0);
            if (sc < bestSc) { bestSc = sc; bestThrow = c; }
          }
        }
        if (!bestThrow) return { move: stopMove, activeRuleIdx: 5, reason: '' };
        if (bestThrow.suit !== trump || hLen <= totalThrows) {
          return { move: { type: 'THROW_CARD', card: bestThrow }, activeRuleIdx: 5, reason: fastMode ? '' : `Пункт 5: подкидываем ${bestThrow.label}.` };
        }
        return { move: stopMove, activeRuleIdx: 5, reason: '' };
      }
    }

    // =========================================================================
    // КОГДА КОЛОДА ЛЕЖИТ НА СТОЛЕ (hasDeck === true): ПУНКТЫ 1, 2, 3, 4
    // =========================================================================

    // ПУНКТ 1: ЗАХОД НА ПУСТОЙ СТОЛ (За 1 проход цикла!)
    if (state.phase === 'ATTACK' && state.table.length === 0) {
      const lr = genome.leadRule;
      let pick = null;

      if (lr === 'lead_low_trump_if_3' && trumpCount >= 3 && minTrumpCard && minTrumpCard.rank <= 10) {
        pick = minTrumpCard;
      } else if (nonTrumpCount > 0) {
        if (lr === 'lead_insured_single') {
          // Ищем младшую некозырную одиночку, к масти которой у нас в руке есть более старшая карта (страховка от перевода)
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && _suitCntBuf[c.suitIdx] >= 2) {
              let hasHigherInSuit = false;
              for (let j = 0; j < hLen; j++) {
                if (hand[j].suit === c.suit && hand[j].rank > c.rank) { hasHigherInSuit = true; break; }
              }
              if (hasHigherInSuit && (!pick || c.rank < pick.rank)) pick = c;
            }
          }
        } else if (lr === 'lead_high_single_k_10') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && c.rank >= 10 && c.rank <= 13 && (!pick || c.rank > pick.rank)) pick = c;
          }
        } else if (lr === 'lead_high_single_q_9') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && c.rank >= 9 && c.rank <= 12 && (!pick || c.rank > pick.rank)) pick = c;
          }
        } else if (lr === 'lead_mid_9_11') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && c.rank >= 9 && c.rank <= 11 && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (lr === 'lead_mid_8_10') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && c.rank >= 8 && c.rank <= 10 && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (lr === 'lead_pair_first') {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] >= 2 && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (lr === 'lead_longest_suit' && mostFreqSuit) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit === mostFreqSuit && (!pick || c.rank < pick.rank)) pick = c;
          }
        } else if (lr === 'lead_opp_empty_suit') {
          const eMask = mem.oppEmptySuitMask;
          if (eMask !== 0) {
            for (let i = 0; i < hLen; i++) {
              const c = hand[i];
              if (c.suit !== trump && (eMask & (1 << c.suitIdx)) !== 0 && (!pick || c.rank < pick.rank)) pick = c;
            }
            if (pick) state.stats.suitVacuumHits++;
          }
        } else if (lr === 'lead_avoid_taken_ranks') {
          const kMask = mem.oppKnownRankMask;
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && (kMask & (1 << c.rank)) === 0 && (!pick || c.rank < pick.rank)) pick = c;
          }
        }

        // Fallback 1: младшая некозырная одиночка
        if (!pick) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && _rankCntBuf[c.rank] === 1 && (!pick || c.rank < pick.rank)) pick = c;
          }
        }
        // Fallback 2: любая младшая некозырная
        if (!pick) {
          for (let i = 0; i < hLen; i++) {
            const c = hand[i];
            if (c.suit !== trump && (!pick || c.rank < pick.rank)) pick = c;
          }
        }
      }

      if (!pick) pick = minTrumpCard || hand[0];
      return { move: { type: 'ATTACK_CARD', card: pick }, activeRuleIdx: 1, reason: fastMode ? '' : `Пункт 1: заход с ${pick.label}.` };
    }

    // ПУНКТ 2 (ОТБОЙ) И ПУНКТ 3 (ДОКИДКА НА «БЕРУ»)
    if (state.phase === 'ATTACK' || state.phase === 'THROW_IN') {
      const isTaking = state.defenderTaking;
      const stopMove = { type: isTaking ? 'FINISH_THROW' : 'BITO' };
      const ruleIdx = isTaking ? 3 : 2;

      if (isTaking && genome.throwTakeRule === 'take_feed_0') {
        return { move: stopMove, activeRuleIdx: 3, reason: fastMode ? '' : 'Пункт 3: 0 карт вдогонку.' };
      }
      if (!isTaking && genome.throwBitoRule === 'bito_after_1') {
        return { move: stopMove, activeRuleIdx: 2, reason: fastMode ? '' : 'Пункт 2: сразу «Бито» после 1 карты.' };
      }
      if (!isTaking && genome.throwBitoRule === 'bito_if_opp_le4' && oppHandLen > 4) {
        return { move: stopMove, activeRuleIdx: 2, reason: fastMode ? '' : 'Пункт 2: у врага >4 карт — «Бито».' };
      }

      const maxBout = state.firstBitoDone ? 6 : 5;
      const tLen = state.table.length;
      if (tLen >= maxBout) return { move: stopMove, activeRuleIdx: ruleIdx, reason: '' };
      if (isTaking) {
        if (genome.throwTakeRule === 'take_feed_max1_single' && tLen >= 2) return { move: stopMove, activeRuleIdx: 3, reason: '' };
        if (genome.throwTakeRule === 'take_feed_max2_singles' && tLen >= 3) return { move: stopMove, activeRuleIdx: 3, reason: '' };
      }

      let uncovered = 0;
      let mask = 0;
      for (let i = 0; i < tLen; i++) {
        const p = state.table[i];
        mask |= (1 << p.atk.rank);
        if (p.def) mask |= (1 << p.def.rank);
        else uncovered++;
      }
      if (oppHandLen <= uncovered) return { move: stopMove, activeRuleIdx: ruleIdx, reason: '' };

      const lim = isTaking ? tLim : bLim;
      const rule = isTaking ? genome.throwTakeRule : genome.throwBitoRule;
      let pick = null;

      for (let i = 0; i < hLen; i++) {
        const c = hand[i];
        if (c.suit === trump || c.rank > lim || (mask & (1 << c.rank)) === 0) continue;
        if (isTaking) {
          if ((rule === 'take_feed_max1_single' || rule === 'take_feed_max2_singles' || rule === 'take_feed_all_singles') && _rankCntBuf[c.rank] !== 1) continue;
          if (rule === 'take_feed_heavy_near_end' && state.deck.length > 4 && (_rankCntBuf[c.rank] !== 1 || c.rank > 8)) continue;
          if (rule === 'take_feed_except_longest_suit' && c.suit === mostFreqSuit) continue;
        } else {
          if (rule === 'bito_singles_only' && _rankCntBuf[c.rank] !== 1) continue;
          if (rule === 'bito_only_if_triple' && _rankCntBuf[c.rank] < 2) continue;
          if (rule === 'bito_only_empty_suit' && (mem.oppEmptySuitMask & (1 << c.suitIdx)) === 0) continue;
          if (rule === 'bito_only_longest_suit' && c.suit !== mostFreqSuit) continue;
        }
        if (!pick || c.rank < pick.rank) pick = c;
      }

      if (pick) {
        return { move: { type: 'THROW_CARD', card: pick }, activeRuleIdx: ruleIdx, reason: fastMode ? '' : `Пункт ${ruleIdx}: подкидываем ${pick.label}.` };
      }
      return { move: stopMove, activeRuleIdx: ruleIdx, reason: '' };
    }

    // ПУНКТ 4: ТВОЯ ЗАЩИТА (КОЛОДА ЛЕЖИТ)
    if (state.phase === 'DEFEND') {
      const takeMove = { type: 'TAKE' };
      let pairIdx = -1;
      for (let i = 0; i < state.table.length; i++) {
        if (!state.table[i].def) { pairIdx = i; break; }
      }
      if (pairIdx === -1) return { move: takeMove, activeRuleIdx: 4, reason: '' };
      const atkCard = state.table[pairIdx].atk;
      const firstAtk = state.table[0].atk;
      const dr = genome.defenseRule;

      const canIntentionalTake = !state._tookLastDefense && hLen <= hCap && oppHandLen >= 4 && state.table.length <= 2;

      const trRule = genome.transferRule || 'tr_always_up_to_trump';
      const wantToCollect = canIntentionalTake && (
        (dr === 'def_take_for_triple' && firstAtk.suit !== trump && _rankCntBuf[firstAtk.rank] >= 2) ||
        (dr === 'def_take_longest_suit' && mostFreqSuit && firstAtk.suit === mostFreqSuit && firstAtk.rank <= 9) ||
        (dr === 'def_take_single_low_bait' && hLen <= 5 && state.table.length === 1 && firstAtk.rank <= 8)
      );

      const skipLowTransfer = (trRule === 'tr_hold_low_le8_trap' && firstAtk.rank <= 8);
      if (!wantToCollect && !skipLowTransfer && global.DurakCore.canTransfer(state)) {
        const tRank = firstAtk.rank;
        const maxTrTrump = trRule === 'tr_no_trump_transfer' ? 0 : dTrump;
        let bestTr = null;
        for (let i = 0; i < hLen; i++) {
          const c = hand[i];
          if (c.rank === tRank) {
            const isT = c.suit === trump;
            if (!isT || c.rank <= maxTrTrump) {
              if (!bestTr || (!isT && bestTr.suit === trump)) bestTr = c;
            }
          }
        }
        if (bestTr) {
          state._tookLastDefense = false;
          return {
            move: { type: 'TRANSFER_CARD', card: bestTr },
            activeRuleIdx: 4,
            reason: fastMode ? '' : `Пункт 4: переводим картой ${bestTr.label} того же ранга на соперника.`
          };
        }
      }

      // Если враг сам ПЕРЕВЁЛ на нас пару мелких карт (<=9) и перевести обратно нечем — по правилу tr_take_transferred_pair забираем готовую пару себе!
      if (trRule === 'tr_take_transferred_pair' && canIntentionalTake && state.boutTransfers >= 1 && state.table.length >= 2 && firstAtk.rank <= 9) {
        state._tookLastDefense = true;
        return {
          move: takeMove,
          activeRuleIdx: 4,
          reason: fastMode ? '' : `Пункт 4: враг перевёл на нас готовую пару ${rName(firstAtk.rank)} — забираем эту пару себе в руку.`
        };
      }

      if (canIntentionalTake) {
        if (dr === 'def_take_for_pair' && firstAtk.suit !== trump && firstAtk.rank <= 9 && _rankCntBuf[firstAtk.rank] >= 1) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: забираем ${firstAtk.label} в пару.` };
        }
        if (dr === 'def_take_for_triple' && firstAtk.suit !== trump && _rankCntBuf[firstAtk.rank] >= 2) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: забираем ${firstAtk.label} в тройку.` };
        }
        if (dr === 'def_take_longest_suit' && mostFreqSuit && firstAtk.suit === mostFreqSuit && firstAtk.rank <= 9) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: забираем частую масть ${firstAtk.label}.` };
        }
        if (dr === 'def_take_single_low_bait' && hLen <= 5 && state.table.length === 1 && firstAtk.rank <= 8) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: берём мелкую ${firstAtk.label}.` };
        }
      }

      const tblMask4 = global.DurakCore.getTableRankMask(state);
      let bestDefCard = null;
      let bestScore = 999;
      for (let i = 0; i < hLen; i++) {
        const c = hand[i];
        if ( (c.suit === atkCard.suit && c.rank > atkCard.rank) || (c.suit === trump && atkCard.suit !== trump) ) {
          const isT = c.suit === trump ? 1 : 0;
          const isP = (!isT && _rankCntBuf[c.rank] >= 2) ? 1 : 0;
          const matchTableBonus = (!isT && (tblMask4 & (1 << c.rank)) !== 0) ? -18 : 0;
          const sc = isT * 100 + isP * 25 + c.rank + matchTableBonus;
          if (sc < bestScore) { bestScore = sc; bestDefCard = c; }
        }
      }

      if (!bestDefCard) {
        state._tookLastDefense = true;
        return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : 'Пункт 4: крыть нечем — «Беру».' };
      }

      const isTrump = bestDefCard.suit === trump;
      if (dr !== 'def_iron_never_take' && canIntentionalTake) {
        if (isTrump && bestDefCard.rank > dTrump) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: козырь ${bestDefCard.label} выше порога — «Беру».` };
        }
        if (dr === 'def_keep_pairs' && !isTrump && _rankCntBuf[bestDefCard.rank] >= 2) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: не разбиваем пару — «Беру».` };
        }
        if (dr === 'def_keep_kings_aces' && !isTrump && bestDefCard.rank >= 13) {
          state._tookLastDefense = true;
          return { move: takeMove, activeRuleIdx: 4, reason: fastMode ? '' : `Пункт 4: не тратим ${bestDefCard.label} — «Беру».` };
        }
      }

      state._tookLastDefense = false;
      return {
        move: { type: 'DEFEND_CARD', card: bestDefCard, pairIndex: pairIdx, atkCard },
        activeRuleIdx: 4,
        reason: fastMode ? '' : `Пункт 4: бьём картой ${bestDefCard.label}.`
      };
    }

    return { move: getLegalMoves(state, 0)[0], activeRuleIdx: 1, reason: '' };
  }

  // ===========================================================================
  // СВЕРХБЫСТРОЕ ЯДРО НА ПЛОСКИХ ТИПИЗИРОВАННЫХ МАССИВАХ (ZERO-ALLOCATION VM)
  // Кодировка карты в 1 байте: card = (rank << 2) | suit (rank = c >> 2, suit = c & 3)
  // 0 объектов в куче, 0 вызовов GC, 0 сравнений строк внутри партии!
  // ===========================================================================
  const _vmDeck36 = new Int32Array(36);
  const _vmDeck52 = new Int32Array(52);
  (function initVmDecks() {
    let idx = 0;
    for (let r = 6; r <= 14; r++) for (let s = 0; s < 4; s++) _vmDeck36[idx++] = (r << 2) | s;
    idx = 0;
    for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) _vmDeck52[idx++] = (r << 2) | s;
  })();

  const _vmCurDeck = new Int32Array(52);
  const _vmHand0 = new Int32Array(52);
  const _vmHand1 = new Int32Array(52);
  const _vmTblAtk = new Int32Array(6);
  const _vmTblDef = new Int32Array(6);
  const _vmRC0 = new Int32Array(15);
  const _vmSC0 = new Int32Array(4);
  const _vmRC1 = new Int32Array(15);
  let _vmSeed = (Date.now() ^ ((Math.random() * 0x7fffffff) | 0)) | 1;

  const LEAD_CODE_MAP = {
    lead_low_single: 0, lead_insured_single: 1, lead_high_single_k_10: 2, lead_high_single_q_9: 3,
    lead_mid_9_11: 4, lead_mid_8_10: 5, lead_pair_first: 6, lead_longest_suit: 7,
    lead_opp_empty_suit: 8, lead_avoid_taken_ranks: 9, lead_low_trump_if_3: 10
  };
  const BITO_CODE_MAP = {
    bito_after_1: 0, bito_singles_only: 1, bito_any_up_to_lim: 2, bito_only_if_triple: 3,
    bito_only_empty_suit: 4, bito_only_longest_suit: 5, bito_if_opp_le4: 6
  };
  const TAKE_CODE_MAP = {
    take_feed_0: 0, take_feed_max1_single: 1, take_feed_max2_singles: 2,
    take_feed_all_singles: 3, take_feed_all_up_to_lim: 4, take_feed_except_longest_suit: 5,
    take_feed_heavy_near_end: 6
  };
  const DEF_CODE_MAP = {
    def_strict_min: 0, def_keep_pairs: 1, def_take_for_pair: 2, def_take_for_triple: 3,
    def_take_longest_suit: 4, def_keep_kings_aces: 5, def_take_single_low_bait: 6, def_iron_never_take: 7
  };
  const TR_CODE_MAP = {
    tr_always_up_to_trump: 0, tr_no_trump_transfer: 1, tr_hold_low_le8_trap: 2, tr_take_transferred_pair: 3
  };
  const END_CODE_MAP = {
    end_single_high_then_pair: 0, end_single_low_then_pair: 1, end_sets_first_low: 2, end_sets_first_biggest: 3,
    end_top_down_cascade: 4, end_keep_66_last: 5, end_empty_suit_first: 6, end_longest_suit_first: 7,
    end_block_opp_le2_then_pair: 8
  };

  // Предкомпиляция строкового генома в целочисленные коды
  function getCompiledGenome(g) {
    if (g._compiled) return g._compiled;
    g._compiled = {
      isBase: g.isBaseline ? 1 : 0,
      lr: LEAD_CODE_MAP[g.leadRule] || 0,
      br: BITO_CODE_MAP[g.throwBitoRule] || 0,
      bLim: g.bitoRankLimit || 10,
      tr: TAKE_CODE_MAP[g.throwTakeRule] || 0,
      tLim: g.takeRankLimit || 10,
      dr: DEF_CODE_MAP[g.defenseRule] || 0,
      dTrump: g.defTrumpLimit !== undefined ? g.defTrumpLimit : 11,
      hCap: g.defHandCap || 7,
      trRule: TR_CODE_MAP[g.transferRule] || 0,
      eg: END_CODE_MAP[g.endgameRule] || 0
    };
    return g._compiled;
  }

  const _vmResultStats = {
    winner: 0,
    stats: {
      maxHand0: 6,
      minHand1BeforeEnd: 6,
      dogmaBreaks: 0,
      oppTrumpOnTrash: 0,
      oppForcedTakes: 0,
      avalancheBouts: 0,
      suitVacuumHits: 0,
      dribbleSingleStops: 0,
      zeroFeedTakes: 0
    }
  };

  // Константы 4 характеров врагов: [trumpSaveThreshold, feedMaxRankWhenTake, keepPairs, preferPairsLead, panicHandSize]
  const ARCH_PARAMS = [
    [11, 10, 0, 0, 9],  // 0: standard
    [7,  9,  0, 0, 11], // 1: greedy_trump
    [15, 13, 0, 1, 7],  // 2: aggressor
    [10, 8,  1, 1, 8]   // 3: pair_keeper
  ];

  function simulateSingleGame(strategy, archetypeId, deckSize) {
    const cg = getCompiledGenome(strategy.genome);
    const archIdx = archetypeId === 'greedy_trump' ? 1 : (archetypeId === 'aggressor' ? 2 : (archetypeId === 'pair_keeper' ? 3 : 0));
    const ap = ARCH_PARAMS[archIdx];
    const oppTrumpSave = ap[0];
    const oppFeedMax = ap[1];
    const oppKeepPairs = ap[2];
    const oppPrefPairs = ap[3];
    const oppPanicSize = ap[4];

    const minRank = deckSize === 52 ? 2 : 6;
    const lowLimit = minRank === 2 ? 7 : 9;
    const proto = deckSize === 52 ? _vmDeck52 : _vmDeck36;

    // Копируем и тасуем колоду в плоском массиве
    let s = _vmSeed;
    for (let i = 0; i < deckSize; i++) _vmCurDeck[i] = proto[i];
    for (let i = deckSize - 1; i > 0; i--) {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      const j = (s >>> 0) % (i + 1);
      const tmp = _vmCurDeck[i]; _vmCurDeck[i] = _vmCurDeck[j]; _vmCurDeck[j] = tmp;
    }
    _vmSeed = s | 1;

    let deckTop = deckSize;
    let len0 = 6;
    let len1 = 6;
    for (let i = 0; i < 6; i++) {
      _vmHand0[i] = _vmCurDeck[--deckTop];
      _vmHand1[i] = _vmCurDeck[--deckTop];
    }
    const trumpSuit = _vmCurDeck[0] & 3;

    let lowT0 = 99, lowT1 = 99;
    for (let i = 0; i < 6; i++) {
      const c0 = _vmHand0[i], c1 = _vmHand1[i];
      if ((c0 & 3) === trumpSuit && (c0 >> 2) < lowT0) lowT0 = c0 >> 2;
      if ((c1 & 3) === trumpSuit && (c1 >> 2) < lowT1) lowT1 = c1 >> 2;
    }

    let attacker = lowT1 < lowT0 ? 1 : 0;
    let defender = 1 - attacker;
    let tLen = 0;
    let firstBitoDone = 0;
    let tookLastDef0 = 0;
    let oppEmptySuitMask = 0;
    let oppKnownRankMask = 0;
    let boutTransfers = 0;

    let maxHand0 = 6;
    let minHand1BeforeEnd = 6;
    let dogmaBreaks = 0;
    let oppTrumpOnTrash = 0;
    let oppForcedTakes = 0;
    let avalancheBouts = 0;
    let suitVacuumHits = 0;
    let dribbleSingleStops = 0;
    let zeroFeedTakes = 0;

    // Главный цикл раундов (bouts)
    let safetyBouts = 0;
    while (safetyBouts++ < 85) {
      if (deckTop === 0 && (len0 === 0 || len1 === 0)) break;
      tLen = 0;
      boutTransfers = 0;
      let defenderTaking = 0;
      const maxBout = firstBitoDone ? 6 : 5;

      // Цикл внутри одного раунда
      let boutSteps = 0;
      while (boutSteps++ < 28) {
        // А) ФАЗА АТАКИ ИЛИ ПОДКИДЫВАНИЯ
        if (tLen === 0 || defenderTaking || _vmTblDef[tLen - 1] !== -1) {
          const defLen = defender === 0 ? len0 : len1;
          let uncovered = 0;
          let tblMask = 0;
          for (let i = 0; i < tLen; i++) {
            tblMask |= (1 << (_vmTblAtk[i] >> 2));
            if (_vmTblDef[i] !== -1) tblMask |= (1 << (_vmTblDef[i] >> 2));
            else uncovered++;
          }

          let chosenIdx = -1;
          if (tLen >= maxBout || defLen <= uncovered) {
            chosenIdx = -1;
          } else if (attacker === 0 && !cg.isBase) {
            // Атака / Подкидывание нашего Игрока 0
            for (let r = 2; r <= 14; r++) _vmRC0[r] = 0;
            _vmSC0[0] = 0; _vmSC0[1] = 0; _vmSC0[2] = 0; _vmSC0[3] = 0;
            let trumpCnt = 0, nonTrumpCnt = 0, minTrumpIdx = -1, minTrumpR = 99;
            for (let i = 0; i < len0; i++) {
              const c = _vmHand0[i], r = c >> 2, su = c & 3;
              _vmRC0[r]++; _vmSC0[su]++;
              if (su === trumpSuit) { trumpCnt++; if (r < minTrumpR) { minTrumpR = r; minTrumpIdx = i; } }
              else nonTrumpCnt++;
            }
            let mostFreqSuit = -1, bestSC = -1;
            for (let su = 0; su < 4; su++) {
              if (su !== trumpSuit && _vmSC0[su] > bestSC) { bestSC = _vmSC0[su]; mostFreqSuit = su; }
            }

            if (tLen === 0) {
              // Заход на пустой стол
              if (deckTop === 0) {
                // Пункт 5 (без колоды)
                const eg = cg.eg;
                let hasSet = 0;
                for (let r = minRank; r <= 14; r++) if (_vmRC0[r] >= 2) { hasSet = 1; break; }
                let bestVal = 999;
                // СЛЕПАЯ ЗОНА №2 в FastVM: если у врага <= 2 карт, не дарим ему лёгкий выход мелкой одиночкой!
                if ((eg === 8 || len1 === 1) && len1 <= 2 && len0 > 1) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                    if (_vmRC0[r] >= 2 && r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                  if (chosenIdx === -1) {
                    let maxR = -1;
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2, su = c & 3;
                      if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                      if (r > maxR) { maxR = r; chosenIdx = i; }
                    }
                  }
                } else if ((eg === 0 || eg === 8) && hasSet && nonTrumpCnt > 0) {
                  let maxR = -1;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2;
                    if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && r > maxR) { maxR = r; chosenIdx = i; }
                  }
                } else if (eg === 1 && hasSet && nonTrumpCnt > 0) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2;
                    if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                } else if (eg === 3) {
                  let bestCnt = 1;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                    const cnt = _vmRC0[r];
                    if (cnt >= 2 && (cnt > bestCnt || (cnt === bestCnt && r < bestVal))) { bestCnt = cnt; bestVal = r; chosenIdx = i; }
                  }
                } else if (eg === 2) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                    if (_vmRC0[r] >= 2 && r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                } else if (eg === 4) {
                  let maxR = -1;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                    if (r > maxR) { maxR = r; chosenIdx = i; }
                  }
                } else if (eg === 5 && nonTrumpCnt > 0) {
                  let lowPR = -1;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2;
                    if ((c & 3) !== trumpSuit && _vmRC0[r] >= 2 && r <= minRank + 1) { lowPR = r; break; }
                  }
                  if (lowPR !== -1 && len0 > _vmRC0[lowPR]) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2, su = c & 3;
                      if (r !== lowPR && (nonTrumpCnt === _vmRC0[lowPR] || su !== trumpSuit) && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  }
                } else if (eg === 6 && nonTrumpCnt > 0 && oppEmptySuitMask !== 0) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (su !== trumpSuit && (oppEmptySuitMask & (1 << su)) !== 0 && r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                } else if (eg === 7 && mostFreqSuit !== -1 && nonTrumpCnt > 0) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2;
                    if ((c & 3) === mostFreqSuit && r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                }
                if (chosenIdx === -1) {
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (nonTrumpCnt > 0 && su === trumpSuit) continue;
                    if (r < bestVal) { bestVal = r; chosenIdx = i; }
                  }
                }
              } else {
                // Пункт 1 (колода лежит)
                const lr = cg.lr;
                let bestVal = 999;
                if (lr === 10 && trumpCnt >= 3 && minTrumpIdx !== -1 && minTrumpR <= 10) {
                  chosenIdx = minTrumpIdx;
                } else if (nonTrumpCnt > 0) {
                  if (lr === 1) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2, su = c & 3;
                      if (su !== trumpSuit && _vmRC0[r] === 1 && _vmSC0[su] >= 2 && r < bestVal) {
                        for (let j = 0; j < len0; j++) {
                          if ((_vmHand0[j] & 3) === su && (_vmHand0[j] >> 2) > r) { bestVal = r; chosenIdx = i; break; }
                        }
                      }
                    }
                  } else if (lr === 2) {
                    let maxR = -1;
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && r >= 10 && r <= 13 && r > maxR) { maxR = r; chosenIdx = i; }
                    }
                  } else if (lr === 3) {
                    let maxR = -1;
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && r >= 9 && r <= 12 && r > maxR) { maxR = r; chosenIdx = i; }
                    }
                  } else if (lr === 4) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && r >= 9 && r <= 11 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  } else if (lr === 5) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && r >= 8 && r <= 10 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  } else if (lr === 6) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && _vmRC0[r] >= 2 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  } else if (lr === 7 && mostFreqSuit !== -1) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) === mostFreqSuit && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  } else if (lr === 8 && oppEmptySuitMask !== 0) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2, su = c & 3;
                      if (su !== trumpSuit && (oppEmptySuitMask & (1 << su)) !== 0 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                    if (chosenIdx !== -1) suitVacuumHits++;
                  } else if (lr === 9) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && (oppKnownRankMask & (1 << r)) === 0 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  }
                  if (chosenIdx === -1) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && _vmRC0[r] === 1 && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  }
                  if (chosenIdx === -1) {
                    for (let i = 0; i < len0; i++) {
                      const c = _vmHand0[i], r = c >> 2;
                      if ((c & 3) !== trumpSuit && r < bestVal) { bestVal = r; chosenIdx = i; }
                    }
                  }
                }
                if (chosenIdx === -1) chosenIdx = minTrumpIdx !== -1 ? minTrumpIdx : 0;
              }
              // Проверка тильта при заходе
              const mc = _vmHand0[chosenIdx], mr = mc >> 2, msu = mc & 3;
              if (deckTop > 6 && ((msu !== trumpSuit && mr >= 12) || (msu === trumpSuit && deckTop > 8)) && nonTrumpCnt > 1) dogmaBreaks++;
              if (msu !== trumpSuit) {
                let oppHasSu = 0;
                for (let i = 0; i < len1; i++) if ((_vmHand1[i] & 3) === msu) { oppHasSu = 1; break; }
                if (!oppHasSu) suitVacuumHits++;
              }
            } else {
              // Подкидывание Игроком 0
              if (deckTop === 0) {
                let bestSc = 999, totTh = 0;
                for (let i = 0; i < len0; i++) {
                  const c = _vmHand0[i], r = c >> 2, su = c & 3;
                  if ((tblMask & (1 << r)) !== 0) {
                    totTh++;
                    const sc = r + (su === trumpSuit ? 100 : 0);
                    if (sc < bestSc) { bestSc = sc; chosenIdx = i; }
                  }
                }
                if (chosenIdx !== -1 && (_vmHand0[chosenIdx] & 3) === trumpSuit && len0 > totTh) chosenIdx = -1;
              } else if (defenderTaking) {
                const tr = cg.tr, lim = cg.tLim;
                if (tr !== 0 && !(tr === 1 && tLen >= 2) && !(tr === 2 && tLen >= 3)) {
                  let bestR = 99;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (su === trumpSuit || r > lim || (tblMask & (1 << r)) === 0) continue;
                    if ((tr === 1 || tr === 2 || tr === 3) && _vmRC0[r] !== 1) continue;
                    if (tr === 6 && deckTop > 4 && (_vmRC0[r] !== 1 || r > 8)) continue;
                    if (tr === 5 && su === mostFreqSuit) continue;
                    if (r < bestR) { bestR = r; chosenIdx = i; }
                  }
                }
              } else {
                const br = cg.br, lim = cg.bLim;
                if (br !== 0 && !(br === 6 && len1 > 4)) {
                  let bestR = 99;
                  for (let i = 0; i < len0; i++) {
                    const c = _vmHand0[i], r = c >> 2, su = c & 3;
                    if (su === trumpSuit || r > lim || (tblMask & (1 << r)) === 0) continue;
                    if (br === 1 && _vmRC0[r] !== 1) continue;
                    if (br === 3 && _vmRC0[r] < 2) continue;
                    if (br === 4 && (oppEmptySuitMask & (1 << su)) === 0) continue;
                    if (br === 5 && su !== mostFreqSuit) continue;
                    if (r < bestR) { bestR = r; chosenIdx = i; }
                  }
                }
              }
              // Тильт при отказе от подкидывания (Дриблинг / Пацифист)
              if (chosenIdx === -1 && tLen === 1) {
                const r0 = _vmTblAtk[0] >> 2;
                for (let i = 0; i < len0; i++) {
                  const c = _vmHand0[i];
                  if ((c & 3) !== trumpSuit && (c >> 2) === r0 && (c >> 2) <= 10) {
                    if (defenderTaking) zeroFeedTakes++;
                    else dribbleSingleStops++;
                    dogmaBreaks++;
                    break;
                  }
                }
              }
            }
          } else {
            // Атака / Подкидывание Бота-Человека ( или Baseline )
            const hArr = attacker === 0 ? _vmHand0 : _vmHand1;
            const hL = attacker === 0 ? len0 : len1;
            if ((oppKeepPairs || (oppPrefPairs && deckTop <= 12)) && attacker === 1) {
              for (let r = 2; r <= 14; r++) _vmRC1[r] = 0;
              for (let i = 0; i < hL; i++) _vmRC1[hArr[i] >> 2]++;
            }
            if (tLen === 0) {
              let bestSc = 999;
              const chkP = attacker === 1 && oppPrefPairs && deckTop <= 12;
              for (let i = 0; i < hL; i++) {
                const c = hArr[i], r = c >> 2, su = c & 3;
                let sc = r + (su === trumpSuit ? 100 : 0);
                if (chkP && r <= 10 && _vmRC1[r] >= 2) sc -= 20;
                if (sc < bestSc) { bestSc = sc; chosenIdx = i; }
              }
            } else {
              let bestVal = 999;
              for (let i = 0; i < hL; i++) {
                const c = hArr[i], r = c >> 2, su = c & 3;
                if ((tblMask & (1 << r)) !== 0) {
                  let v = r + (su === trumpSuit ? 14 : 0);
                  if (attacker === 1 && oppKeepPairs && deckTop > 4 && _vmRC1[r] >= 2) v += 4;
                  if (v < bestVal) { bestVal = v; chosenIdx = i; }
                }
              }
              if (chosenIdx !== -1) {
                const bc = hArr[chosenIdx], br = bc >> 2, bsu = bc & 3, isT = bsu === trumpSuit;
                if (defenderTaking) {
                  const maxF = deckTop === 0 ? 13 : (attacker === 1 ? oppFeedMax : 10);
                  if (!(!isT && br <= maxF) && !(deckTop === 0 && hL <= 2 && br <= 9)) chosenIdx = -1;
                } else {
                  const maxT = deckTop > 4 ? 11 : 14;
                  const oL = attacker === 0 ? len1 : len0;
                  if (!(!isT && br <= maxT) && !(deckTop === 0 && isT && br <= 10 && oL <= 3)) chosenIdx = -1;
                }
              }
            }
          }

          if (chosenIdx !== -1) {
            // Кладём карту на стол
            if (attacker === 0) {
              _vmTblAtk[tLen] = _vmHand0[chosenIdx];
              _vmHand0[chosenIdx] = _vmHand0[--len0];
            } else {
              _vmTblAtk[tLen] = _vmHand1[chosenIdx];
              _vmHand1[chosenIdx] = _vmHand1[--len1];
            }
            _vmTblDef[tLen] = -1;
            tLen++;
            if (defenderTaking) continue; // продолжаем докидывать вдогонку
          } else {
            // Атакующий сказал «Бито» или завершил докидку на «Беру»
            break;
          }
        }

        // Б) ФАЗА ЗАЩИТЫ И ПЕРЕВОДА (когда на столе есть непокрытая карта)
        let uncovIdx = -1;
        let allUncov = 1;
        for (let i = 0; i < tLen; i++) {
          if (_vmTblDef[i] === -1) { if (uncovIdx === -1) uncovIdx = i; }
          else allUncov = 0;
        }
        if (uncovIdx === -1) continue;

        const atkC = _vmTblAtk[uncovIdx], atkR = atkC >> 2, atkSu = atkC & 3;
        const atkHandLen = attacker === 0 ? len0 : len1;
        const allowTransfer = allUncov && tLen < maxBout && atkHandLen >= tLen + 1;

        if (defender === 0 && !cg.isBase) {
          // Защита или Перевод нашего Игрока 0
          for (let r = 2; r <= 14; r++) _vmRC0[r] = 0;
          _vmSC0[0] = 0; _vmSC0[1] = 0; _vmSC0[2] = 0; _vmSC0[3] = 0;
          for (let i = 0; i < len0; i++) {
            const c = _vmHand0[i]; _vmRC0[c >> 2]++; _vmSC0[c & 3]++;
          }
          let mostFreqSuit = -1, bestSC = -1;
          for (let su = 0; su < 4; su++) {
            if (su !== trumpSuit && _vmSC0[su] > bestSC) { bestSC = _vmSC0[su]; mostFreqSuit = su; }
          }

          const dr = cg.dr, dTrump = cg.dTrump, hCap = cg.hCap, trRule = cg.trRule;
          const firstAtk = _vmTblAtk[0], fR = firstAtk >> 2, fSu = firstAtk & 3;
          const canIntTake = deckTop > 0 && !tookLastDef0 && len0 <= hCap && len1 >= 4 && tLen <= 2;

          // Проверка перевода Игроком 0
          const wantCollect = canIntTake && (
            (dr === 3 && fSu !== trumpSuit && _vmRC0[fR] >= 2) ||
            (dr === 4 && mostFreqSuit !== -1 && fSu === mostFreqSuit && fR <= 9) ||
            (dr === 6 && len0 <= 5 && tLen === 1 && fR <= 8)
          );
          const skipLowTr = deckTop > 0 && trRule === 2 && fR <= 8;

          const canWinNextIfBeat = deckTop === 0 && tLen === 1 && (len0 <= 2 || (len0 === 3 && (_vmRC0[_vmHand0[0] >> 2] >= 2 || _vmRC0[_vmHand0[1] >> 2] >= 2)));
          if (!wantCollect && !skipLowTr && !canWinNextIfBeat && allowTransfer) {
            const maxTrT = deckTop === 0 ? 14 : (trRule === 1 ? 0 : dTrump);
            let trIdx = -1;
            for (let i = 0; i < len0; i++) {
              const c = _vmHand0[i], r = c >> 2, su = c & 3;
              if (r === fR && (su !== trumpSuit || r <= maxTrT)) {
                if (trIdx === -1 || (su !== trumpSuit && (_vmHand0[trIdx] & 3) === trumpSuit)) trIdx = i;
              }
            }
            if (trIdx !== -1) {
              _vmTblAtk[tLen] = _vmHand0[trIdx];
              _vmTblDef[tLen] = -1;
              tLen++;
              _vmHand0[trIdx] = _vmHand0[--len0];
              tookLastDef0 = 0;
              boutTransfers++;
              if (boutTransfers >= 2) dogmaBreaks++;
              attacker = 0; defender = 1;
              continue;
            }
          }

          // Намеренный забор переведённой пары или нужной карты
          let doIntentionalTake = 0;
          if (canIntTake) {
            if (trRule === 3 && boutTransfers >= 1 && tLen >= 2 && fR <= 9) doIntentionalTake = 1;
            else if (dr === 2 && fSu !== trumpSuit && fR <= 9 && _vmRC0[fR] >= 1) doIntentionalTake = 1;
            else if (dr === 3 && fSu !== trumpSuit && _vmRC0[fR] >= 2) doIntentionalTake = 1;
            else if (dr === 4 && mostFreqSuit !== -1 && fSu === mostFreqSuit && fR <= 9) doIntentionalTake = 1;
            else if (dr === 6 && len0 <= 5 && tLen === 1 && fR <= 8) doIntentionalTake = 1;
          }

          if (doIntentionalTake) {
            tookLastDef0 = 1;
            dogmaBreaks++;
            defenderTaking = 1;
            continue;
          }

          // Поиск лучшей карты защиты (с приоритетом закрытия тех цифр, что уже лежат на столе!)
          let defTblMask = 0;
          for (let i = 0; i < tLen; i++) {
            defTblMask |= (1 << (_vmTblAtk[i] >> 2));
            if (_vmTblDef[i] !== -1) defTblMask |= (1 << (_vmTblDef[i] >> 2));
          }
          let defIdx = -1, bestSc = 999;
          for (let i = 0; i < len0; i++) {
            const c = _vmHand0[i], r = c >> 2, su = c & 3;
            if ((su === atkSu && r > atkR) || (su === trumpSuit && atkSu !== trumpSuit)) {
              const isT = su === trumpSuit ? 1 : 0;
              const isP = (!isT && deckTop > 0 && _vmRC0[r] >= 2) ? 1 : 0;
              const matchBonus = (!isT && (defTblMask & (1 << r)) !== 0) ? -18 : 0;
              const sc = isT * 100 + isP * 25 + r + matchBonus;
              if (sc < bestSc) { bestSc = sc; defIdx = i; }
            }
          }

          if (defIdx === -1) {
            tookLastDef0 = 1;
            defenderTaking = 1;
            continue;
          }

          const dc = _vmHand0[defIdx], drk = dc >> 2, dsu = dc & 3;
          if (deckTop > 0 && dr !== 7 && canIntTake) {
            if ((dsu === trumpSuit && drk > dTrump) ||
                (dr === 1 && dsu !== trumpSuit && _vmRC0[drk] >= 2) ||
                (dr === 5 && dsu !== trumpSuit && drk >= 13)) {
              tookLastDef0 = 1;
              dogmaBreaks++;
              defenderTaking = 1;
              continue;
            }
          }

          tookLastDef0 = 0;
          _vmTblDef[uncovIdx] = dc;
          _vmHand0[defIdx] = _vmHand0[--len0];
        } else {
          // Защита или Перевод Бота-Человека (Игрока 1 или Baseline)
          const hArr = defender === 0 ? _vmHand0 : _vmHand1;
          const hL = defender === 0 ? len0 : len1;
          const fR = _vmTblAtk[0] >> 2;

          if (allowTransfer) {
            const tSave = defender === 1 ? oppTrumpSave : 12;
            let trIdx = -1;
            for (let i = 0; i < hL; i++) {
              const c = hArr[i], r = c >> 2, su = c & 3;
              if (r === fR && (su !== trumpSuit || r < tSave || deckTop === 0)) {
                if (trIdx === -1 || (su !== trumpSuit && (hArr[trIdx] & 3) === trumpSuit)) trIdx = i;
              }
            }
            if (trIdx !== -1) {
              _vmTblAtk[tLen] = hArr[trIdx];
              _vmTblDef[tLen] = -1;
              tLen++;
              if (defender === 0) _vmHand0[trIdx] = _vmHand0[--len0];
              else _vmHand1[trIdx] = _vmHand1[--len1];
              boutTransfers++;
              const oldDef = defender; defender = attacker; attacker = oldDef;
              continue;
            }
          }

          if (defender === 1 && oppKeepPairs && deckTop > 4) {
            for (let r = 2; r <= 14; r++) _vmRC1[r] = 0;
            for (let i = 0; i < hL; i++) _vmRC1[hArr[i] >> 2]++;
          }

          let defIdx = -1, bestVal = 999;
          for (let i = 0; i < hL; i++) {
            const c = hArr[i], r = c >> 2, su = c & 3;
            if ((su === atkSu && r > atkR) || (su === trumpSuit && atkSu !== trumpSuit)) {
              let v = r + (su === trumpSuit ? 14 : 0);
              if (defender === 1 && oppKeepPairs && deckTop > 4 && _vmRC1[r] >= 2) v += 4;
              if (v < bestVal) { bestVal = v; defIdx = i; }
            }
          }

          if (defIdx === -1) {
            if (defender === 1) oppForcedTakes++;
            defenderTaking = 1;
            continue;
          }

          const dc = hArr[defIdx], drk = dc >> 2, dsu = dc & 3;
          if (deckTop > 0) {
            const tSave = defender === 1 ? oppTrumpSave : 12;
            const pSize = defender === 1 ? oppPanicSize : 9;
            if (dsu === trumpSuit && atkSu !== trumpSuit && hL < pSize && drk >= tSave && deckTop > 4) {
              if (defender === 1) oppForcedTakes++;
              defenderTaking = 1;
              continue;
            }
            if (dsu === trumpSuit && atkSu === trumpSuit && drk >= 12 && deckTop > 8) {
              if (defender === 1) oppForcedTakes++;
              defenderTaking = 1;
              continue;
            }
          }

          if (defender === 1) {
            oppKnownRankMask &= ~(1 << drk);
            if (dsu === trumpSuit && atkSu !== trumpSuit) {
              oppEmptySuitMask |= (1 << atkSu);
              if (atkR <= lowLimit) oppTrumpOnTrash++;
            }
            _vmTblDef[uncovIdx] = dc;
            _vmHand1[defIdx] = _vmHand1[--len1];
          } else {
            _vmTblDef[uncovIdx] = dc;
            _vmHand0[defIdx] = _vmHand0[--len0];
          }
        }
      }

      // Завершение раунда: Взял или Бито
      if (defenderTaking) {
        if (defender === 1 && tLen >= 3) avalancheBouts++;
        if (defender === 0) {
          for (let i = 0; i < tLen; i++) {
            _vmHand0[len0++] = _vmTblAtk[i];
            if (_vmTblDef[i] !== -1) _vmHand0[len0++] = _vmTblDef[i];
          }
        } else {
          for (let i = 0; i < tLen; i++) {
            const aC = _vmTblAtk[i];
            _vmHand1[len1++] = aC;
            oppKnownRankMask |= (1 << (aC >> 2));
            if (_vmTblDef[i] !== -1) {
              const dC = _vmTblDef[i];
              _vmHand1[len1++] = dC;
              oppKnownRankMask |= (1 << (dC >> 2));
            } else if ((aC & 3) !== trumpSuit && (aC >> 2) <= 9) {
              oppEmptySuitMask |= (1 << (aC & 3));
            }
          }
        }
      } else {
        firstBitoDone = 1;
      }

      // Добор из колоды до 6 карт
      const hadDeck = deckTop > 0;
      if (attacker === 0) {
        while (len0 < 6 && deckTop > 0) _vmHand0[len0++] = _vmCurDeck[--deckTop];
        while (len1 < 6 && deckTop > 0) _vmHand1[len1++] = _vmCurDeck[--deckTop];
      } else {
        while (len1 < 6 && deckTop > 0) _vmHand1[len1++] = _vmCurDeck[--deckTop];
        while (len0 < 6 && deckTop > 0) _vmHand0[len0++] = _vmCurDeck[--deckTop];
      }
      if (hadDeck && !defenderTaking) oppEmptySuitMask = 0;
      if (len0 > maxHand0) maxHand0 = len0;
      if (deckTop <= 4 && len1 > 0 && len1 < minHand1BeforeEnd) minHand1BeforeEnd = len1;

      if (!defenderTaking) {
        attacker = defender;
        defender = 1 - attacker;
      }
    }

    _vmResultStats.winner = (len0 === 0 && len1 === 0) ? 'DRAW' : (len0 === 0 ? 0 : 1);
    const st = _vmResultStats.stats;
    st.maxHand0 = maxHand0;
    st.minHand1BeforeEnd = minHand1BeforeEnd;
    st.dogmaBreaks = dogmaBreaks;
    st.oppTrumpOnTrash = oppTrumpOnTrash;
    st.oppForcedTakes = oppForcedTakes;
    st.avalancheBouts = avalancheBouts;
    st.suitVacuumHits = suitVacuumHits;
    st.dribbleSingleStops = dribbleSingleStops;
    st.zeroFeedTakes = zeroFeedTakes;
    return _vmResultStats;
  }

  function evaluateStrategyBatch(strategy, _unusedArch, deckSize, gamesCount, accumulate) {
    const N = gamesCount || 120;
    const archetypes = ['standard', 'greedy_trump', 'aggressor', 'pair_keeper'];

    if (!accumulate || !strategy._rawAccum) {
      strategy._rawAccum = {
        games: 0,
        wins: 0,
        draws: 0,
        comebackWins: 0,
        maxHand0Sum: 0,
        dogmaBreaks: 0,
        oppTrumpOnTrash: 0,
        oppForcedTakes: 0,
        avalancheBouts: 0,
        suitVacuumHits: 0,
        dribbleSingleStops: 0,
        zeroFeedTakes: 0,
        byArch: {
          standard: { g: 0, w: 0 },
          greedy_trump: { g: 0, w: 0 },
          aggressor: { g: 0, w: 0 },
          pair_keeper: { g: 0, w: 0 }
        }
      };
    }

    const acc = strategy._rawAccum;

    for (let i = 0; i < N; i++) {
      const archId = archetypes[i & 3];
      const st = simulateSingleGame(strategy, archId, deckSize);
      acc.games++;
      acc.byArch[archId].g++;

      if (st.winner === 0) {
        acc.wins++;
        acc.byArch[archId].w += 1;
        if (st.stats.maxHand0 >= 9 || st.stats.minHand1BeforeEnd <= 3) acc.comebackWins++;
      } else if (st.winner === 'DRAW') {
        acc.draws++;
        acc.byArch[archId].w += 0.5;
      }
      acc.maxHand0Sum += st.stats.maxHand0;
      acc.dogmaBreaks += st.stats.dogmaBreaks;
      acc.oppTrumpOnTrash += st.stats.oppTrumpOnTrash;
      acc.oppForcedTakes += st.stats.oppForcedTakes;
      acc.avalancheBouts += st.stats.avalancheBouts;
      acc.suitVacuumHits += st.stats.suitVacuumHits;
      acc.dribbleSingleStops += st.stats.dribbleSingleStops;
      acc.zeroFeedTakes += st.stats.zeroFeedTakes;
    }

    const totalG = acc.games;
    const rawWinrate = ((acc.wins + acc.draws * 0.5) / totalG) * 100;

    const archRates = {};
    let minArchWinrate = 100;
    for (const k of archetypes) {
      const ag = acc.byArch[k].g;
      const r = ag > 0 ? Math.round((acc.byArch[k].w / ag) * 100) : 50;
      archRates[k] = r;
      if (r < minArchWinrate) minArchWinrate = r;
    }

    const marginOfError = Number((1.96 * Math.sqrt((0.5 * 0.5) / totalG) * 100).toFixed(1));
    const lcbWinrate = Number((rawWinrate - marginOfError * 0.45).toFixed(1));
    const winrate = Number(rawWinrate.toFixed(1));

    const comebackRate = acc.wins > 0 ? Math.round((acc.comebackWins / acc.wins) * 100) : 0;
    const avgPeakHand = Number((acc.maxHand0Sum / totalG).toFixed(1));
    const tiltData = computeBatchTiltMetrics({
      wins: acc.wins,
      comebackWins: acc.comebackWins,
      maxHand0Avg: acc.maxHand0Sum,
      dogmaBreaks: acc.dogmaBreaks,
      oppTrumpOnTrash: acc.oppTrumpOnTrash,
      oppForcedTakes: acc.oppForcedTakes,
      avalancheBouts: acc.avalancheBouts,
      suitVacuumHits: acc.suitVacuumHits,
      dribbleSingleStops: acc.dribbleSingleStops,
      zeroFeedTakes: acc.zeroFeedTakes
    }, totalG);

    let anomalyBonus = 0;
    const g = strategy.genome;
    if (!g.isBaseline) {
      if (g.transferRule === 'tr_hold_low_le8_trap' || g.transferRule === 'tr_take_transferred_pair') anomalyBonus += 12;
      if (g.leadRule === 'lead_pair_first' || g.leadRule === 'lead_insured_single') anomalyBonus += 10;
      if (g.leadRule === 'lead_high_single_k_10' || g.leadRule === 'lead_high_single_q_9' || g.leadRule === 'lead_low_trump_if_3') anomalyBonus += 15;
      if (g.throwBitoRule === 'bito_after_1' || g.throwBitoRule === 'bito_only_if_triple' || g.throwBitoRule === 'bito_if_opp_le4') anomalyBonus += 16;
      if (g.throwTakeRule === 'take_feed_0' || g.throwTakeRule === 'take_feed_max1_single') anomalyBonus += 14;
      if (g.defenseRule === 'def_take_for_pair' || g.defenseRule === 'def_take_for_triple' || g.defenseRule === 'def_take_longest_suit' || g.defenseRule === 'def_take_single_low_bait') anomalyBonus += 16;
      if (g.defTrumpLimit === 0 || g.defTrumpLimit <= 8) anomalyBonus += 10;
      if (g.endgameRule === 'end_top_down_cascade' || g.endgameRule === 'end_keep_66_last') anomalyBonus += 13;
    }

    const tiltScore = g.isBaseline
      ? Math.min(35, tiltData.totalTilt)
      : Math.min(98, Math.round(tiltData.totalTilt * 0.72 + anomalyBonus));

    const fragilityPenalty = minArchWinrate < 43 ? (43 - minArchWinrate) * 1.5 : 0;
    const paretoScore = Number((lcbWinrate * 1.15 + tiltScore * 0.75 - fragilityPenalty).toFixed(1));

    strategy.metrics = {
      games: totalG,
      winrate,
      lcbWinrate,
      marginOfError,
      minArchWinrate,
      archRates,
      tiltScore,
      comebackRate,
      avgPeakHand,
      paretoScore,
      dimensions: tiltData.dimensions,
      isParetoOptimal: false
    };
    return strategy.metrics;
  }

  function markParetoFrontier(strategies) {
    const viable = strategies.filter(s =>
      s.metrics &&
      s.metrics.winrate >= 46.5 &&
      (s.metrics.minArchWinrate === undefined || s.metrics.minArchWinrate >= 42)
    );
    for (const s of strategies) {
      if (s.metrics) s.metrics.isParetoOptimal = false;
    }
    for (const s of viable) {
      s.metrics.isParetoOptimal = true;
      const sWin = s.metrics.lcbWinrate !== undefined ? s.metrics.lcbWinrate : s.metrics.winrate;
      for (const other of viable) {
        if (other === s) continue;
        const oWin = other.metrics.lcbWinrate !== undefined ? other.metrics.lcbWinrate : other.metrics.winrate;
        const dominates =
          oWin >= sWin &&
          other.metrics.tiltScore >= s.metrics.tiltScore &&
          (oWin > sWin || other.metrics.tiltScore > s.metrics.tiltScore);
        if (dominates) {
          s.metrics.isParetoOptimal = false;
          break;
        }
      }
    }
  }

  let mutCounter = 1;
  const globalSeenGenomes = new Set();

  const LEAD_IDS = GENE_OPTIONS.leadRule.map(x => x.id);
  const BITO_IDS = GENE_OPTIONS.throwBitoRule.map(x => x.id);
  const TAKE_IDS = GENE_OPTIONS.throwTakeRule.map(x => x.id);
  const DEF_IDS = GENE_OPTIONS.defenseRule.map(x => x.id);
  const END_IDS = GENE_OPTIONS.endgameRule.map(x => x.id);
  const ARCH_LIST = ['standard', 'greedy_trump', 'aggressor', 'pair_keeper'];
  const _probeHolder = { genome: null };

  function getGenomeKey(g) {
    return `${g.leadRule}|${g.throwBitoRule}|${g.bitoRankLimit}|${g.throwTakeRule}|${g.takeRankLimit}|${g.defenseRule}|${g.defTrumpLimit}|${g.defHandCap}|${g.transferRule || 'tr_always_up_to_trump'}|${g.endgameRule}`;
  }

  function fastPass16(genome, deckSize, minHalfPoints) {
    _probeHolder.genome = genome;
    let halfPts = 0;
    for (let i = 0; i < 16; i++) {
      const st = simulateSingleGame(_probeHolder, ARCH_LIST[i & 3], deckSize);
      if (st.winner === 0) halfPts += 2;
      else if (st.winner === 'DRAW') halfPts += 1;
      if (halfPts + (15 - i) * 2 < minHalfPoints) return false;
    }
    return halfPts >= minHalfPoints;
  }

  function runFastEvolutionTick(existingStrategies, candidatesPerTick, deckSize, searchGoal, skipLeaderVerify) {
    const isWinrateGoal = searchGoal === 'winrate';
    const pickRandom = arr => arr[(Math.random() * arr.length) | 0];
    if (globalSeenGenomes.size === 0) {
      for (const s of existingStrategies) {
        globalSeenGenomes.add(getGenomeKey(s.genome));
      }
    }

    const nonBase = existingStrategies.filter(s => s.metrics && !s.genome.isBaseline && s.metrics.winrate >= 47);
    const eliteParents = isWinrateGoal
      ? [...nonBase].sort((a, b) => b.metrics.lcbWinrate - a.metrics.lcbWinrate).slice(0, 6)
      : nonBase.filter(s => s.metrics.isParetoOptimal);

    let testedCount = 0;
    let gamesSimulated = 0;
    const minHalfPts16 = isWinrateGoal ? 15 : 13;

    for (let i = 0; i < candidatesPerTick; i++) {
      let id1, id2, id3, id4, id5, bLim, tLim, dTrump, hCap, trRule;

      if (eliteParents.length >= 1 && Math.random() < 0.78) {
        const pA = pickRandom(eliteParents).genome;
        const pB = pickRandom(eliteParents).genome;
        id1 = Math.random() < 0.5 ? pA.leadRule : pB.leadRule;
        id2 = Math.random() < 0.5 ? pA.throwBitoRule : pB.throwBitoRule;
        id3 = Math.random() < 0.5 ? pA.throwTakeRule : pB.throwTakeRule;
        id4 = Math.random() < 0.5 ? pA.defenseRule : pB.defenseRule;
        id5 = Math.random() < 0.5 ? pA.endgameRule : pB.endgameRule;
        bLim = Math.random() < 0.5 ? pA.bitoRankLimit : pB.bitoRankLimit;
        tLim = Math.random() < 0.5 ? pA.takeRankLimit : pB.takeRankLimit;
        dTrump = Math.random() < 0.5 ? pA.defTrumpLimit : pB.defTrumpLimit;
        hCap = Math.random() < 0.5 ? pA.defHandCap : pB.defHandCap;
        trRule = Math.random() < 0.5 ? (pA.transferRule || 'tr_always_up_to_trump') : (pB.transferRule || 'tr_always_up_to_trump');

        const mutSlot = (Math.random() * 10) | 0;
        if (mutSlot === 0) id1 = pickRandom(LEAD_IDS);
        else if (mutSlot === 1) id2 = pickRandom(BITO_IDS);
        else if (mutSlot === 2) id3 = pickRandom(TAKE_IDS);
        else if (mutSlot === 3) id4 = pickRandom(DEF_IDS);
        else if (mutSlot === 4) id5 = pickRandom(END_IDS);
        else if (mutSlot === 5) bLim = pickRandom(BITO_RANK_LIMITS);
        else if (mutSlot === 6) tLim = pickRandom(TAKE_RANK_LIMITS);
        else if (mutSlot === 7) dTrump = pickRandom(DEF_TRUMP_LIMITS);
        else if (mutSlot === 8) hCap = pickRandom(DEF_HAND_CAPS);
        else trRule = pickRandom(TRANSFER_RULES);
      } else {
        id1 = pickRandom(LEAD_IDS);
        id2 = pickRandom(BITO_IDS);
        id3 = pickRandom(TAKE_IDS);
        id4 = pickRandom(DEF_IDS);
        id5 = pickRandom(END_IDS);
        bLim = pickRandom(BITO_RANK_LIMITS);
        tLim = pickRandom(TAKE_RANK_LIMITS);
        dTrump = pickRandom(DEF_TRUMP_LIMITS);
        hCap = pickRandom(DEF_HAND_CAPS);
        trRule = pickRandom(TRANSFER_RULES);
      }

      const genome = {
        leadRule: id1,
        throwBitoRule: id2,
        bitoRankLimit: bLim,
        throwTakeRule: id3,
        takeRankLimit: tLim,
        defenseRule: id4,
        defTrumpLimit: dTrump,
        defHandCap: hCap,
        transferRule: trRule,
        endgameRule: id5
      };

      const sig = getGenomeKey(genome);
      if (globalSeenGenomes.has(sig)) continue;
      globalSeenGenomes.add(sig);
      testedCount++;

      gamesSimulated += 14;
      if (!fastPass16(genome, deckSize, minHalfPts16)) {
        continue;
      }

      const candidate = {
        id: 'algo_' + (mutCounter++),
        name: '',
        origin: 'mutation',
        shortDesc: '',
        genome
      };

      evaluateStrategyBatch(candidate, 'table_mix', deckSize, 60, true);
      gamesSimulated += 60;
      const sprintThreshold = isWinrateGoal ? 51.5 : 48.0;
      if (candidate.metrics.winrate < sprintThreshold || candidate.metrics.minArchWinrate < 40) {
        continue;
      }

      const compass = getCompassRulesText(genome);
      candidate.name = `${compass.tags[0].replace('Заход: ', '')} + ${compass.tags[1].replace('Отбой: ', '')}`;
      candidate.shortDesc = `${compass.tags[0]} · ${compass.tags[1]} · ${compass.tags[2]} · ${compass.tags[3]}.`;

      evaluateStrategyBatch(candidate, 'table_mix', deckSize, 320, true);
      gamesSimulated += 320;

      const deepThreshold = isWinrateGoal ? 51.5 : 48.0;
      if (candidate.metrics.winrate >= deepThreshold && candidate.metrics.minArchWinrate >= 43) {
        candidate._isNewDiscovery = true;
        existingStrategies.push(candidate);
      }
    }

    if (!skipLeaderVerify) {
      for (const s of existingStrategies) {
        if (s.metrics && s.metrics.games < 6000) {
          evaluateStrategyBatch(s, 'table_mix', deckSize, 80, true);
          gamesSimulated += 80;
        }
      }
    }

    // Удаляем любые стратегии (включая старые пресеты), чей винрейт на дистанции оказался ниже 45%
    for (let i = existingStrategies.length - 1; i >= 0; i--) {
      const s = existingStrategies[i];
      if (!s.genome.isBaseline && s.metrics && s.metrics.winrate < 45 && existingStrategies.length > 8) {
        existingStrategies.splice(i, 1);
      }
    }

    markParetoFrontier(existingStrategies);

    if (existingStrategies.length > 30) {
      const keepIds = new Set();
      for (const s of existingStrategies) {
        if (s.genome.isBaseline || (s.metrics && s.metrics.isParetoOptimal)) keepIds.add(s.id);
      }
      const mutsByWin = [...existingStrategies]
        .filter(s => s.metrics)
        .sort((a, b) => b.metrics.lcbWinrate - a.metrics.lcbWinrate)
        .slice(0, 10);
      mutsByWin.forEach(s => keepIds.add(s.id));

      const mutsByPareto = [...existingStrategies]
        .filter(s => s.metrics)
        .sort((a, b) => b.metrics.paretoScore - a.metrics.paretoScore)
        .slice(0, 10);
      mutsByPareto.forEach(s => keepIds.add(s.id));

      const filtered = existingStrategies.filter(s => keepIds.has(s.id));
      existingStrategies.length = 0;
      existingStrategies.push(...filtered);
    }

    const newParetoHits = existingStrategies.filter(s => s.origin === 'mutation' && s.metrics && s.metrics.isParetoOptimal).length;
    return {
      testedCount,
      totalUniqueTested: globalSeenGenomes.size,
      gamesSimulated,
      newParetoHits
    };
  }

  function resetSearchPool() {
    globalSeenGenomes.clear();
    mutCounter = 1;
  }

  function mergeStrategyAccum(target, sourceAccum) {
    if (!sourceAccum || !sourceAccum.games) return;
    if (!target._rawAccum) {
      target._rawAccum = JSON.parse(JSON.stringify(sourceAccum));
    } else {
      const a = target._rawAccum;
      const b = sourceAccum;
      a.games += b.games;
      a.wins += b.wins;
      a.draws += b.draws;
      a.comebackWins += b.comebackWins;
      a.maxHand0Sum += b.maxHand0Sum;
      a.dogmaBreaks += b.dogmaBreaks;
      a.oppTrumpOnTrash += b.oppTrumpOnTrash;
      a.oppForcedTakes += b.oppForcedTakes;
      a.avalancheBouts += b.avalancheBouts;
      a.suitVacuumHits += b.suitVacuumHits;
      a.dribbleSingleStops += b.dribbleSingleStops;
      a.zeroFeedTakes += b.zeroFeedTakes;
      for (const k of ['standard', 'greedy_trump', 'aggressor', 'pair_keeper']) {
        if (b.byArch && b.byArch[k]) {
          a.byArch[k].g += b.byArch[k].g;
          a.byArch[k].w += b.byArch[k].w;
        }
      }
    }
    const acc = target._rawAccum;
    const totalG = Math.max(1, acc.games);
    const rawWinrate = ((acc.wins + acc.draws * 0.5) / totalG) * 100;
    const archRates = {};
    let minArchWinrate = 100;
    for (const k of ['standard', 'greedy_trump', 'aggressor', 'pair_keeper']) {
      const ag = acc.byArch[k].g;
      const r = ag > 0 ? Math.round((acc.byArch[k].w / ag) * 100) : 50;
      archRates[k] = r;
      if (r < minArchWinrate) minArchWinrate = r;
    }
    const marginOfError = Number((1.96 * Math.sqrt((0.5 * 0.5) / totalG) * 100).toFixed(1));
    const lcbWinrate = Number((rawWinrate - marginOfError * 0.45).toFixed(1));
    const winrate = Number(rawWinrate.toFixed(1));
    const comebackRate = acc.wins > 0 ? Math.round((acc.comebackWins / acc.wins) * 100) : 0;
    const avgPeakHand = Number((acc.maxHand0Sum / totalG).toFixed(1));
    const tiltData = computeBatchTiltMetrics({
      wins: acc.wins,
      comebackWins: acc.comebackWins,
      maxHand0Avg: acc.maxHand0Sum,
      dogmaBreaks: acc.dogmaBreaks,
      oppTrumpOnTrash: acc.oppTrumpOnTrash,
      oppForcedTakes: acc.oppForcedTakes,
      avalancheBouts: acc.avalancheBouts,
      suitVacuumHits: acc.suitVacuumHits,
      dribbleSingleStops: acc.dribbleSingleStops,
      zeroFeedTakes: acc.zeroFeedTakes
    }, totalG);

    let anomalyBonus = 0;
    const g = target.genome;
    if (!g.isBaseline) {
      if (g.transferRule === 'tr_hold_low_le8_trap' || g.transferRule === 'tr_take_transferred_pair') anomalyBonus += 12;
      if (g.leadRule === 'lead_pair_first' || g.leadRule === 'lead_insured_single') anomalyBonus += 10;
      if (g.leadRule === 'lead_high_single_k_10' || g.leadRule === 'lead_high_single_q_9' || g.leadRule === 'lead_low_trump_if_3') anomalyBonus += 15;
      if (g.throwBitoRule === 'bito_after_1' || g.throwBitoRule === 'bito_only_if_triple' || g.throwBitoRule === 'bito_if_opp_le4') anomalyBonus += 16;
      if (g.throwTakeRule === 'take_feed_0' || g.throwTakeRule === 'take_feed_max1_single') anomalyBonus += 14;
      if (g.defenseRule === 'def_take_for_pair' || g.defenseRule === 'def_take_for_triple' || g.defenseRule === 'def_take_longest_suit' || g.defenseRule === 'def_take_single_low_bait') anomalyBonus += 16;
      if (g.defTrumpLimit === 0 || g.defTrumpLimit <= 8) anomalyBonus += 10;
      if (g.endgameRule === 'end_top_down_cascade' || g.endgameRule === 'end_keep_66_last') anomalyBonus += 13;
    }
    const tiltScore = g.isBaseline
      ? Math.min(35, tiltData.totalTilt)
      : Math.min(98, Math.round(tiltData.totalTilt * 0.72 + anomalyBonus));
    const fragilityPenalty = minArchWinrate < 43 ? (43 - minArchWinrate) * 1.5 : 0;
    const paretoScore = Number((lcbWinrate * 1.15 + tiltScore * 0.75 - fragilityPenalty).toFixed(1));

    target.metrics = {
      games: totalG,
      winrate,
      lcbWinrate,
      marginOfError,
      minArchWinrate,
      archRates,
      tiltScore,
      comebackRate,
      avgPeakHand,
      paretoScore,
      dimensions: tiltData.dimensions,
      isParetoOptimal: false
    };
  }

  global.GenomeLab = {
    GENE_OPTIONS,
    TOTAL_GENOME_SPACE,
    PRESET_STRATEGIES,
    getCompassRulesText,
    chooseAnomalyMove,
    simulateSingleGame,
    evaluateStrategyBatch,
    mergeStrategyAccum,
    markParetoFrontier,
    runFastEvolutionTick,
    resetSearchPool
  };
  }
  root.__initGenomeLab = initGenomeLab;
  initGenomeLab(root);
})(typeof self !== 'undefined' ? self : window);
