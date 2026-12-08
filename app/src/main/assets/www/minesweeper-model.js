/* Deterministic, DOM-independent Minesweeper rules. UI uses the same model as regression tests. */
(function () {
  'use strict';
  const XP = window.XP = window.XP || {};
  class Minesweeper {
    constructor(rows = 9, cols = 9, mines = 10, random = Math.random) {
      this.rows = Math.min(24, Math.max(9, Math.trunc(Number(rows) || 9)));
      this.cols = Math.min(30, Math.max(9, Math.trunc(Number(cols) || 9)));
      // Supplied XP winmine: custom-dialog handler 0x010015ed..0x01001634
      // clamps rows 9..24, columns 9..30, mines 10..min(999,(rows-1)*(cols-1)).
      this.mines = Math.min(999, (this.rows - 1) * (this.cols - 1), Math.max(10, Math.trunc(Number(mines) || 10)));
      this.random = random;
      this.cells = Array.from({ length: this.rows * this.cols }, () => ({ mine: false, open: false, mark: '', count: 0, exploded: false, wrong: false }));
      this.started = false; this.ended = false; this.won = false; this.revealed = 0;
      this.plant();
    }
    neighbors(index) {
      const row = Math.floor(index / this.cols), col = index % this.cols, result = [];
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        if ((y || x) && row + y >= 0 && row + y < this.rows && col + x >= 0 && col + x < this.cols) result.push((row + y) * this.cols + col + x);
      }
      return result;
    }
    get flags() { return this.cells.filter(cell => cell.mark === 'flag').length; }
    recount() {
      this.cells.forEach((cell, i) => { cell.count = this.neighbors(i).filter(n => this.cells[n].mine).length; });
    }
    plant() {
      // The supplied EXE places mines before the first reveal (0x010036c7).
      // Math.random replaces its CRT random source; duplicate locations are retried.
      const coordinate = size => Math.min(size - 1, Math.max(0, Math.floor((Number(this.random()) || 0) * size)));
      let placed = 0, attempts = 0;
      while (placed < this.mines && attempts++ < this.cells.length * 64) {
        const col = coordinate(this.cols), row = coordinate(this.rows), cell = this.cells[row * this.cols + col];
        if (!cell.mine) { cell.mine = true; placed++; }
      }
      // Bound hostile/constant injected random callbacks without freezing the UI.
      for (const cell of this.cells) { if (placed === this.mines) break; if (!cell.mine) { cell.mine = true; placed++; } }
      this.recount();
    }
    protectFirst(index) {
      if (!this.cells[index].mine) return true;
      // 0x01003512 moves a first-click mine to a row-major unmined location;
      // it does not clear the eight neighboring squares.
      let destination = -1;
      for (let row = 0; row < this.rows - 1 && destination < 0; row++) {
        for (let col = 0; col < this.cols - 1; col++) {
          const candidate = row * this.cols + col;
          if (!this.cells[candidate].mine) { destination = candidate; break; }
        }
      }
      // The EXE returns without revealing if this restricted scan finds no vacancy.
      if (destination < 0) return false;
      this.cells[index].mine = false; this.cells[destination].mine = true; this.recount(); return true;
    }
    mark(index, questions = true) {
      const cell = this.cells[index]; if (!cell || this.ended || cell.open) return false;
      cell.mark = cell.mark === '' ? 'flag' : cell.mark === 'flag' && questions ? 'question' : '';
      return true;
    }
    reveal(index) {
      const cell = this.cells[index];
      if (!cell || this.ended || cell.open || cell.mark === 'flag') return false;
      if (!this.started) { if (!this.protectFirst(index)) return false; this.started = true; }
      if (cell.mine) { this.lose(index); return true; }
      const stack = [index], queued = new Set(stack);
      while (stack.length) {
        const i = stack.pop(), current = this.cells[i];
        if (current.open || current.mine || current.mark === 'flag') continue;
        current.open = true; current.mark = ''; this.revealed++;
        if (current.count === 0) for (const neighbor of this.neighbors(i)) {
          if (!queued.has(neighbor)) { queued.add(neighbor); stack.push(neighbor); }
        }
      }
      if (this.revealed === this.cells.length - this.mines) {
        this.ended = this.won = true;
        this.cells.forEach(c => { if (c.mine) c.mark = 'flag'; });
      }
      return true;
    }
    chord(index) {
      const cell = this.cells[index];
      if (!cell || this.ended || !cell.open || !cell.count) return false;
      const around = this.neighbors(index);
      if (around.filter(i => this.cells[i].mark === 'flag').length !== cell.count) return false;
      let changed = false;
      for (const i of around) { if (this.ended) break; changed = this.reveal(i) || changed; }
      return changed;
    }
    lose(index) {
      this.ended = true; this.won = false;
      this.cells[index].exploded = true;
      this.cells.forEach(cell => { if (cell.mine && cell.mark !== 'flag') cell.open = true; if (!cell.mine && cell.mark === 'flag') cell.wrong = true; });
    }
  }
  XP.MinesweeperModel = Minesweeper;
})();
