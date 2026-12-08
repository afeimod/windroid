/* Offline XP card game rules. UI independent; seeded deals support replay and testing. */
(function (root) {
  'use strict';
  const XP = root.XP = root.XP || {};
  const SUITS = ['c', 'd', 's', 'h'];
  const copy = value => JSON.parse(JSON.stringify(value));
  const red = card => card.suit === 'd' || card.suit === 'h';
  function random(seed) { let x = Number(seed) >>> 0; return () => { x += 0x6d2b79f5; let t = Math.imul(x ^ x >>> 15, 1 | x); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function deck(copies = 1, suits = SUITS) { const cards = []; for (let n = 0; n < copies; n++) for (const suit of suits) for (let rank = 1; rank <= 13; rank++) cards.push({ id: suit + rank + '-' + n, suit, rank, up: true }); return cards; }
  function shuffle(cards, seed) { const rng = random(seed); for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; } return cards; }
  function descending(cards, sameSuit) { return cards.length > 0 && cards.every((c, i) => c.up && (!i || cards[i - 1].rank === c.rank + 1 && (sameSuit ? cards[i - 1].suit === c.suit : red(cards[i - 1]) !== red(c)))); }
  function foundationOK(card, pile) { return card && card.rank === (pile.at(-1)?.rank || 0) + 1 && (!pile.length || pile[0].suit === card.suit); }
  class Base {
    constructor(kind, seed) { this.kind = kind; this.seed = Number(seed ?? Date.now()) >>> 0; this.history = []; }
    snapshot() { return copy(this.state); }
    save() { this.history.push(this.snapshot()); if (this.history.length > 150) this.history.shift(); }
    undo() { if (!this.history.length) return false; this.state = this.history.pop(); return true; }
    restart() { this.reset(); return true; }
    newGame(seed) { this.seed = Number(seed ?? Date.now()) >>> 0; this.reset(); return true; }
    result(ok, message = '') { this.error = ok ? '' : message; return ok; }
  }
  class Klondike extends Base {
    constructor(seed, options = {}) { super('solitaire', seed); this.drawCount = options.drawCount === 3 ? 3 : 1; this.reset(); }
    reset() { const cards = shuffle(deck(), this.seed), tableau = Array.from({ length: 7 }, () => []); for (let col = 0; col < 7; col++) for (let i = 0; i <= col; i++) { const c = cards.pop(); c.up = i === col; tableau[col].push(c); } this.state = { tableau, stock: cards, waste: [], foundations: [[], [], [], []], moves: 0, score: 0, won: false }; this.history = []; }
    draw() { const s = this.state; if (s.won || !s.stock.length && !s.waste.length) return false; this.save(); if (!s.stock.length) { s.stock = s.waste.reverse(); s.waste = []; s.score = Math.max(0, s.score - 100); } else for (let n = 0; n < this.drawCount && s.stock.length; n++) s.waste.push(s.stock.pop()); s.moves++; return true; }
    source(from) { const s = this.state; if (from.zone === 'waste') return s.waste; if (from.zone === 'foundation') return s.foundations[from.pile]; if (from.zone === 'tableau') return s.tableau[from.pile]; return null; }
    move(from, to) { const s = this.state, source = this.source(from); if (s.won || !source || !source.length || from.zone === to.zone && from.pile === to.pile) return false; const index = from.zone === 'tableau' ? (from.index ?? source.length - 1) : source.length - 1; const cards = source.slice(index); if (index < 0 || !descending(cards, false)) return this.result(false, 'sequence'); let target;
      if (to.zone === 'foundation') { target = s.foundations[to.pile]; if (!target || cards.length !== 1 || !foundationOK(cards[0], target)) return this.result(false, 'foundation'); }
      else if (to.zone === 'tableau') { target = s.tableau[to.pile]; if (!target || (target.length ? !target.at(-1).up || target.at(-1).rank !== cards[0].rank + 1 || red(target.at(-1)) === red(cards[0]) : cards[0].rank !== 13)) return this.result(false, 'tableau'); }
      else return false;
      this.save(); source.splice(index); target.push(...cards); if (from.zone === 'tableau' && source.length && !source.at(-1).up) { source.at(-1).up = true; s.score += 5; } if (to.zone === 'foundation') s.score += 10; if (from.zone === 'foundation') s.score = Math.max(0, s.score - 15); if (from.zone === 'waste' && to.zone === 'tableau') s.score += 5; s.moves++; s.won = s.foundations.every(p => p.length === 13); return this.result(true); }
    auto(from) { const source = this.source(from); if (!source?.length || from.index !== undefined && from.index !== source.length - 1) return false; for (let i = 0; i < 4; i++) if (foundationOK(source.at(-1), this.state.foundations[i]) && this.move({ ...from, index: source.length - 1 }, { zone: 'foundation', pile: i })) return true; return false; }
  }
  class FreeCell extends Base {
    constructor(seed) { super('freecell', seed); this.reset(); }
    reset() {
      // Microsoft FreeCell's original numbered-deal generator, not a generic shuffle.
      this.seed = ((Math.max(1, this.seed) - 1) % 32000) + 1;
      const cards = [], tableau = Array.from({ length: 8 }, () => []);
      for (let rank = 1; rank <= 13; rank++) for (const suit of ['c', 'd', 'h', 's']) cards.push({ id: suit + rank + '-0', suit, rank, up: true });
      let seed = this.seed >>> 0, position = 0;
      while (cards.length) { seed = (Math.imul(seed, 214013) + 2531011) >>> 0; const index = ((seed >>> 16) & 32767) % cards.length; tableau[position++ % 8].push(cards[index]); cards[index] = cards.at(-1); cards.pop(); }
      this.state = { tableau, cells: [[], [], [], []], foundations: [[], [], [], []], moves: 0, score: 0, won: false }; this.history = [];
    }
    source(from) { return this.state[from.zone === 'cell' ? 'cells' : from.zone === 'foundation' ? 'foundations' : 'tableau']?.[from.pile]; }
    capacity(destination) { const s = this.state, free = s.cells.filter(p => !p.length).length, empty = s.tableau.filter((p, i) => !p.length && i !== destination).length; return (free + 1) * Math.pow(2, empty); }
    move(from, to) { const s = this.state, source = this.source(from), target = this.source(to); if (s.won || from.zone === 'foundation' || !['cell', 'tableau'].includes(from.zone) || !source?.length || !target || source === target) return false; const index = from.zone === 'tableau' ? (from.index ?? source.length - 1) : source.length - 1, cards = source.slice(index); if (index < 0 || !descending(cards, false)) return false;
      if (to.zone === 'cell' && (cards.length !== 1 || target.length)) return false;
      if (to.zone === 'foundation' && (cards.length !== 1 || !foundationOK(cards[0], target))) return false;
      if (to.zone === 'tableau' && (cards.length > this.capacity(to.pile) || target.length && (target.at(-1).rank !== cards[0].rank + 1 || red(target.at(-1)) === red(cards[0])))) return false;
      if (!['cell', 'foundation', 'tableau'].includes(to.zone)) return false;
      this.save(); source.splice(index); target.push(...cards); s.moves++; s.score = s.foundations.reduce((n, p) => n + p.length * 10, 0); s.won = s.foundations.every(p => p.length === 13); return this.result(true); }
    auto(from) { const p = this.source(from); if (!p?.length || from.index !== undefined && from.index !== p.length - 1) return false; for (let i = 0; i < 4; i++) if (foundationOK(p.at(-1), this.state.foundations[i]) && this.move({ ...from, index: p.length - 1 }, { zone: 'foundation', pile: i })) return true; return false; }
  }
  class Spider extends Base {
    constructor(seed, options = {}) { super('spider', seed); this.suits = [1, 2, 4].includes(options.suits) ? options.suits : 1; this.reset(); }
    reset() { const suitSet = this.suits === 1 ? ['s'] : this.suits === 2 ? ['s', 'h'] : SUITS, cards = shuffle(deck(8 / suitSet.length, suitSet), this.seed), tableau = Array.from({ length: 10 }, () => []); for (let col = 0; col < 10; col++) { const length = col < 4 ? 6 : 5; for (let i = 0; i < length; i++) { const c = cards.pop(); c.up = i === length - 1; tableau[col].push(c); } } this.state = { tableau, stock: cards, completed: [], score: 500, moves: 0, won: false }; this.history = []; }
    collect() { const s = this.state; let changed; do { changed = false; for (const p of s.tableau) { const run = p.slice(-13); if (run.length === 13 && run[0].rank === 13 && descending(run, true)) { s.completed.push(p.splice(-13)); s.score += 100; if (p.length) p.at(-1).up = true; changed = true; } } } while (changed); s.won = s.completed.length === 8; }
    move(from, to) { const s = this.state; if (s.won || from.zone !== 'tableau' || to.zone !== 'tableau' || from.pile === to.pile) return false; const source = s.tableau[from.pile], target = s.tableau[to.pile]; if (!source?.length || !target) return false; const index = from.index ?? source.length - 1, cards = source.slice(index); if (index < 0 || !descending(cards, true) || target.length && target.at(-1).rank !== cards[0].rank + 1) return this.result(false, 'sequence'); this.save(); source.splice(index); target.push(...cards); if (source.length) source.at(-1).up = true; s.moves++; s.score = Math.max(0, s.score - 1); this.collect(); return this.result(true); }
    deal() { const s = this.state; if (s.won || s.stock.length < 10) return this.result(false, 'stock'); if (s.tableau.some(p => !p.length)) return this.result(false, 'empty'); this.save(); for (const pile of s.tableau) { const card = s.stock.pop(); card.up = true; pile.push(card); } s.moves++; s.score = Math.max(0, s.score - 1); this.collect(); return this.result(true); }
    draw() { return this.deal(); }
    hint() { const s = this.state; if (s.won) return null; const moves = []; for (let from = 0; from < 10; from++) { const source = s.tableau[from]; for (let index = 0; index < source.length; index++) { const run = source.slice(index); if (!descending(run, true)) continue; for (let to = 0; to < 10; to++) { if (from === to) continue; const target = s.tableau[to]; if (target.length ? target.at(-1).rank !== run[0].rank + 1 : index === 0) continue; moves.push({ from: { zone: 'tableau', pile: from, index }, to: { zone: 'tableau', pile: to }, priority: (index > 0 && !source[index - 1].up ? 4 : 0) + (target.at(-1)?.suit === run[0].suit ? 2 : 0) + (target.length ? 1 : 0) }); } } } moves.sort((a, b) => b.priority - a.priority); if (moves.length) { const { from, to } = moves[0]; return { from, to }; } return s.stock.length >= 10 && s.tableau.every(p => p.length) ? { deal: true } : null; }
    serialize(elapsed = 0) { return { format: 'winoid-spider-save', version: 1, seed: this.seed, suits: this.suits, elapsed: Math.max(0, Math.floor(elapsed)), state: this.snapshot() }; }
    load(payload) {
      // Validate the complete deck and shape before mutating the live game. Saves are
      // local remake snapshots, deliberately not accepted as original Windows .sav.
      if (!payload || payload.format !== 'winoid-spider-save' || payload.version !== 1 || ![1, 2, 4].includes(payload.suits) || !Number.isInteger(payload.seed) || payload.seed < 0 || payload.seed > 0xffffffff || !Number.isInteger(payload.elapsed) || payload.elapsed < 0 || payload.elapsed > 31536000) return false;
      const s = payload.state, suits = payload.suits === 1 ? ['s'] : payload.suits === 2 ? ['s', 'h'] : SUITS;
      if (!s || !Array.isArray(s.tableau) || s.tableau.length !== 10 || !s.tableau.every(Array.isArray) || !Array.isArray(s.stock) || s.stock.length > 50 || s.stock.length % 10 || !Array.isArray(s.completed) || s.completed.length > 8 || !s.completed.every(Array.isArray) || !Number.isInteger(s.moves) || s.moves < 0 || !Number.isInteger(s.score) || s.score < 0 || typeof s.won !== 'boolean' || s.won !== (s.completed.length === 8)) return false;
      const expected = new Map(deck(8 / suits.length, suits).map(c => [c.id, c])); const cards = [...s.tableau.flat(), ...s.stock, ...s.completed.flat()];
      if (cards.length !== 104 || new Set(cards.map(c => c?.id)).size !== 104 || cards.some(c => !c || !expected.has(c.id) || expected.get(c.id).rank !== c.rank || expected.get(c.id).suit !== c.suit || typeof c.up !== 'boolean') || s.tableau.some(p => p.length && !p.at(-1).up) || s.completed.some(p => p.length !== 13 || p[0].rank !== 13 || !descending(p, true))) return false;
      this.seed = payload.seed; this.suits = payload.suits; this.state = copy(s); this.history = []; this.error = ''; return true;
    }
  }
  const penalty = c => c.suit === 'h' ? 1 : c.suit === 's' && c.rank === 12 ? 13 : 0;
  const heartRank = c => c.rank === 1 ? 14 : c.rank;
  class Hearts extends Base {
    constructor(seed) { super('hearts', seed); this.round = 0; this.total = [0, 0, 0, 0]; this.reset(); }
    reset() { this.round = 0; this.total = [0, 0, 0, 0]; this.roundScores = []; this.startRound(); }
    startRound() { const cards = shuffle(deck(), (this.seed + this.round * 2654435761) >>> 0), hands = Array.from({ length: 4 }, () => []); cards.forEach((c, i) => hands[i % 4].push(c)); hands.forEach(p => p.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank)); this.state = { hands, total: this.total.slice(), points: [0, 0, 0, 0], trick: [], lastTrick: [], taken: [[], [], [], []], round: this.round, passDirection: ['left', 'right', 'across', 'none'][this.round % 4], phase: this.round % 4 === 3 ? 'play' : 'pass', turn: 0, leader: 0, heartsBroken: false, tricks: 0, moves: 0, won: false, winner: null, shootMoon: null }; this.history = []; this.findLeader(); }
    findLeader() { const player = this.state.hands.findIndex(p => p.some(c => c.suit === 'c' && c.rank === 2)); this.state.turn = this.state.leader = player < 0 ? 0 : player; }
    pass(indices) { const s = this.state; if (s.phase !== 'pass' || !Array.isArray(indices) || indices.length !== 3 || new Set(indices).size !== 3 || indices.some(i => !Number.isInteger(i) || !s.hands[0][i])) return false; const selected = [indices.map(i => s.hands[0][i]), ...s.hands.slice(1).map(hand => hand.slice().sort((a, b) => (penalty(b) * 3 + b.rank) - (penalty(a) * 3 + a.rank)).slice(0, 3))]; const delta = s.passDirection === 'left' ? 1 : s.passDirection === 'right' ? 3 : 2; for (let p = 0; p < 4; p++) s.hands[p] = s.hands[p].filter(c => !selected[p].includes(c)); for (let p = 0; p < 4; p++) s.hands[(p + delta) % 4].push(...selected[p]); s.hands.forEach(p => p.sort((a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit) || a.rank - b.rank)); s.phase = 'play'; this.findLeader(); return true; }
    legal(player = this.state.turn) { const s = this.state, hand = s.hands[player]; if (s.phase !== 'play' || player !== s.turn) return []; let cards = hand.map((c, i) => i); if (s.tricks === 0 && !s.trick.length) return cards.filter(i => hand[i].suit === 'c' && hand[i].rank === 2); if (s.trick.length) { const suit = s.trick[0].card.suit, matching = cards.filter(i => hand[i].suit === suit); if (matching.length) cards = matching; else if (s.tricks === 0) { const safe = cards.filter(i => penalty(hand[i]) === 0); if (safe.length) cards = safe; } } else if (!s.heartsBroken) { const nonHearts = cards.filter(i => hand[i].suit !== 'h'); if (nonHearts.length) cards = nonHearts; } return cards; }
    play(index, player = this.state.turn) { const s = this.state; if (!this.legal(player).includes(index)) return false; const card = s.hands[player].splice(index, 1)[0]; s.trick.push({ player, card }); if (card.suit === 'h') s.heartsBroken = true; s.moves++; if (s.trick.length === 4) { const suit = s.trick[0].card.suit, winning = s.trick.filter(t => t.card.suit === suit).reduce((a, b) => heartRank(a.card) > heartRank(b.card) ? a : b); const points = s.trick.reduce((n, t) => n + penalty(t.card), 0); s.points[winning.player] += points; s.taken[winning.player].push(...s.trick.map(t => t.card)); s.lastTrick = copy(s.trick); s.trick = []; s.turn = s.leader = winning.player; s.tricks++; if (s.tricks === 13) this.scoreRound(); } else s.turn = (player + 1) % 4; return true; }
    scoreRound() { const s = this.state; const moon = s.points.findIndex(n => n === 26); if (moon >= 0) { s.shootMoon = moon; for (let p = 0; p < 4; p++) this.total[p] += p === moon ? 0 : 26; } else for (let p = 0; p < 4; p++) this.total[p] += s.points[p]; s.total = this.total.slice(); this.roundScores.push({ round: s.round, points: s.points.slice(), added: moon >= 0 ? s.points.map((_, p) => p === moon ? 0 : 26) : s.points.slice(), total: s.total.slice() }); s.phase = 'roundEnd'; if (this.total.some(n => n >= 100)) { s.phase = 'gameEnd'; s.winner = this.total.indexOf(Math.min(...this.total)); s.won = s.winner === 0; } }
    aiStep() { const s = this.state; if (s.phase !== 'play' || s.turn === 0) return false; const legal = this.legal(), hand = s.hands[s.turn], leadSuit = s.trick[0]?.card.suit; let choices = legal.slice(); if (leadSuit && hand[legal[0]].suit !== leadSuit) choices.sort((a, b) => penalty(hand[b]) * 20 + hand[b].rank - penalty(hand[a]) * 20 - hand[a].rank); else if (s.trick.length) { const high = Math.max(...s.trick.filter(t => t.card.suit === leadSuit).map(t => heartRank(t.card))), below = choices.filter(i => heartRank(hand[i]) < high); if (below.length) choices = below.sort((a, b) => heartRank(hand[b]) - heartRank(hand[a])); else choices.sort((a, b) => heartRank(hand[a]) - heartRank(hand[b])); } else choices.sort((a, b) => heartRank(hand[a]) - heartRank(hand[b])); return this.play(choices[0]); }
    nextRound() { if (this.state.phase !== 'roundEnd') return false; this.round++; this.startRound(); return true; }
    undo() { return false; }
  }
  XP.cardGameModels = { Klondike, FreeCell, Spider, Hearts, deck, shuffle, random, red, penalty, descending, create(id, seed, options) { const Constructor = { solitaire: Klondike, freecell: FreeCell, hearts: Hearts, spider: Spider }[id]; if (!Constructor) throw new Error('Unknown card game: ' + id); return new Constructor(seed, options); } };
})(typeof window === 'undefined' ? globalThis : window);
