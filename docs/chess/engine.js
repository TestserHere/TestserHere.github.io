/* Chess rules and a computer player. Works in the page, in a Web Worker and in Node (for tests).
   Squares are 0 to 63: 0 is a8, 7 is h8, 56 is a1, 63 is h1. White pieces are capital letters. */

(function (root) {
  'use strict';

  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  const colourOf = (p) => (p ? (p === p.toUpperCase() ? 'w' : 'b') : null);
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const sqIndex = (n) => (8 - Number(n[1])) * 8 + (n.charCodeAt(0) - 97);

  /* ---------- Positions ---------- */

  function fromFen(fen) {
    const [rows, turn, castle, ep, half, full] = fen.trim().split(/\s+/);
    const board = [];
    for (const ch of rows.replace(/\//g, '')) {
      if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) board.push('');
      else board.push(ch);
    }
    return { board, turn: turn || 'w', castle: !castle || castle === '-' ? '' : castle, ep: !ep || ep === '-' ? -1 : sqIndex(ep), half: Number(half) || 0, full: Number(full) || 1 };
  }

  function toFen(s, short) {
    let out = '';
    for (let r = 0; r < 8; r++) {
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = s.board[r * 8 + c];
        if (!p) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        out += p;
      }
      if (empty) out += empty;
      if (r < 7) out += '/';
    }
    out += ' ' + s.turn + ' ' + (s.castle || '-') + ' ' + (s.ep < 0 ? '-' : sqName(s.ep));
    return short ? out : out + ' ' + s.half + ' ' + s.full;
  }

  const copy = (s) => ({ board: s.board.slice(), turn: s.turn, castle: s.castle, ep: s.ep, half: s.half, full: s.full });

  /* ---------- Attacks ---------- */

  function attacked(s, sq, by) {
    const b = s.board, r = sq >> 3, c = sq & 7;
    const up = by === 'w';
    // Pawns: a white pawn attacks the squares diagonally above it.
    const pr = r + (up ? 1 : -1);
    if (pr >= 0 && pr < 8) {
      const pawn = up ? 'P' : 'p';
      if (c > 0 && b[pr * 8 + c - 1] === pawn) return true;
      if (c < 7 && b[pr * 8 + c + 1] === pawn) return true;
    }
    const knight = up ? 'N' : 'n', king = up ? 'K' : 'k';
    for (const [dr, dc] of KNIGHT) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === knight) return true;
    }
    for (const [dr, dc] of KING) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === king) return true;
    }
    const rook = up ? 'R' : 'r', bishop = up ? 'B' : 'b', queen = up ? 'Q' : 'q';
    for (const [dr, dc] of ROOK_DIRS) {
      let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = b[rr * 8 + cc];
        if (p) { if (p === rook || p === queen) return true; break; }
        rr += dr; cc += dc;
      }
    }
    for (const [dr, dc] of BISHOP_DIRS) {
      let rr = r + dr, cc = c + dc;
      while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
        const p = b[rr * 8 + cc];
        if (p) { if (p === bishop || p === queen) return true; break; }
        rr += dr; cc += dc;
      }
    }
    return false;
  }

  const kingSquare = (s, colour) => s.board.indexOf(colour === 'w' ? 'K' : 'k');
  const inCheck = (s, colour) => { const k = kingSquare(s, colour || s.turn); return k >= 0 && attacked(s, k, other(colour || s.turn)); };

  /* ---------- Moves ---------- */

  // Moves that follow how pieces move, before checking whether they leave your own king in check.
  function pseudoMoves(s, capturesOnly) {
    const b = s.board, me = s.turn, out = [];
    const add = (from, to, flag, promo) => out.push({ from, to, flag: flag || '', promo: promo || '' });
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p || colourOf(p) !== me) continue;
      const r = i >> 3, c = i & 7, t = p.toLowerCase();
      if (t === 'p') {
        const dir = me === 'w' ? -1 : 1, last = me === 'w' ? 0 : 7, home = me === 'w' ? 6 : 1;
        const one = i + dir * 8;
        const promoAdd = (to, flag) => { if ((to >> 3) === last) ['q', 'r', 'b', 'n'].forEach((x) => add(i, to, flag, x)); else add(i, to, flag); };
        if (!b[one] && (!capturesOnly || (one >> 3) === last)) {
          promoAdd(one);
          if (!capturesOnly && r === home && !b[one + dir * 8]) add(i, one + dir * 8, 'double');
        }
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (cc < 0 || cc > 7) continue;
          const to = (r + dir) * 8 + cc;
          if (b[to] && colourOf(b[to]) !== me) promoAdd(to);
          else if (to === s.ep) add(i, to, 'ep');
        }
      } else if (t === 'n' || t === 'k') {
        for (const [dr, dc] of t === 'n' ? KNIGHT : KING) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
          const to = rr * 8 + cc;
          if (!b[to]) { if (!capturesOnly) add(i, to); } else if (colourOf(b[to]) !== me) add(i, to);
        }
        if (t === 'k' && !capturesOnly) castles(s, i, add);
      } else {
        const dirs = t === 'r' ? ROOK_DIRS : t === 'b' ? BISHOP_DIRS : ROOK_DIRS.concat(BISHOP_DIRS);
        for (const [dr, dc] of dirs) {
          let rr = r + dr, cc = c + dc;
          while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
            const to = rr * 8 + cc;
            if (!b[to]) { if (!capturesOnly) add(i, to); } else { if (colourOf(b[to]) !== me) add(i, to); break; }
            rr += dr; cc += dc;
          }
        }
      }
    }
    return out;
  }

  function castles(s, k, add) {
    const b = s.board, me = s.turn, them = other(me);
    if (me === 'w' && k === 60) {
      if (s.castle.includes('K') && b[63] === 'R' && !b[61] && !b[62] && !attacked(s, 60, them) && !attacked(s, 61, them) && !attacked(s, 62, them)) add(60, 62, 'castle');
      if (s.castle.includes('Q') && b[56] === 'R' && !b[59] && !b[58] && !b[57] && !attacked(s, 60, them) && !attacked(s, 59, them) && !attacked(s, 58, them)) add(60, 58, 'castle');
    } else if (me === 'b' && k === 4) {
      if (s.castle.includes('k') && b[7] === 'r' && !b[5] && !b[6] && !attacked(s, 4, them) && !attacked(s, 5, them) && !attacked(s, 6, them)) add(4, 6, 'castle');
      if (s.castle.includes('q') && b[0] === 'r' && !b[3] && !b[2] && !b[1] && !attacked(s, 4, them) && !attacked(s, 3, them) && !attacked(s, 2, them)) add(4, 2, 'castle');
    }
  }

  const ROOK_HOPS = { 62: [63, 61], 58: [56, 59], 6: [7, 5], 2: [0, 3] };
  const RIGHTS = { 60: 'KQ', 4: 'kq', 63: 'K', 56: 'Q', 7: 'k', 0: 'q' };

  function make(s, m) {
    const b = s.board, p = b[m.from];
    const undo = { castle: s.castle, ep: s.ep, half: s.half, full: s.full, captured: b[m.to], capSq: m.to };
    b[m.to] = m.promo ? (s.turn === 'w' ? m.promo.toUpperCase() : m.promo) : p;
    b[m.from] = '';
    if (m.flag === 'ep') {
      undo.capSq = m.to + (s.turn === 'w' ? 8 : -8);
      undo.captured = b[undo.capSq];
      b[undo.capSq] = '';
    } else if (m.flag === 'castle') {
      const [rf, rt] = ROOK_HOPS[m.to];
      b[rt] = b[rf];
      b[rf] = '';
    }
    s.ep = m.flag === 'double' ? (m.from + m.to) / 2 : -1;
    if (s.castle) {
      for (const sq of [m.from, m.to]) if (RIGHTS[sq]) for (const ch of RIGHTS[sq]) s.castle = s.castle.replace(ch, '');
    }
    s.half = p.toLowerCase() === 'p' || undo.captured ? 0 : s.half + 1;
    if (s.turn === 'b') s.full++;
    s.turn = other(s.turn);
    return undo;
  }

  function unmake(s, m, undo) {
    const b = s.board;
    s.turn = other(s.turn);
    const p = b[m.to];
    b[m.from] = m.promo ? (s.turn === 'w' ? 'P' : 'p') : p;
    b[m.to] = '';
    b[undo.capSq] = undo.captured;
    if (m.flag === 'castle') {
      const [rf, rt] = ROOK_HOPS[m.to];
      b[rf] = b[rt];
      b[rt] = '';
    }
    s.castle = undo.castle; s.ep = undo.ep; s.half = undo.half; s.full = undo.full;
  }

  function legalMoves(s) {
    const me = s.turn;
    return pseudoMoves(s, false).filter((m) => {
      const u = make(s, m);
      const ok = !inCheck(s, me);
      unmake(s, m, u);
      return ok;
    });
  }

  /* ---------- Notation ---------- */

  function san(s, m, legal) {
    legal = legal || legalMoves(s);
    let out;
    const p = s.board[m.from], t = p.toUpperCase();
    if (m.flag === 'castle') out = (m.to & 7) === 6 ? 'O-O' : 'O-O-O';
    else {
      const capture = !!s.board[m.to] || m.flag === 'ep';
      if (t === 'P') out = (capture ? 'abcdefgh'[m.from & 7] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo.toUpperCase() : '');
      else {
        const rivals = legal.filter((x) => x.to === m.to && x.from !== m.from && s.board[x.from] === p);
        let dis = '';
        if (rivals.length) {
          if (!rivals.some((x) => (x.from & 7) === (m.from & 7))) dis = 'abcdefgh'[m.from & 7];
          else if (!rivals.some((x) => (x.from >> 3) === (m.from >> 3))) dis = String(8 - (m.from >> 3));
          else dis = sqName(m.from);
        }
        out = t + dis + (capture ? 'x' : '') + sqName(m.to);
      }
    }
    const u = make(s, m);
    if (inCheck(s)) out += legalMoves(s).length ? '+' : '#';
    unmake(s, m, u);
    return out;
  }

  const uci = (m) => sqName(m.from) + sqName(m.to) + (m.promo || '');
  function fromUci(s, text, legal) {
    return (legal || legalMoves(s)).find((m) => uci(m) === text) || null;
  }

  /* ---------- Game state ---------- */

  function insufficient(s) {
    const pieces = [];
    s.board.forEach((p, i) => { if (p && p.toLowerCase() !== 'k') pieces.push({ p: p.toLowerCase(), i }); });
    if (!pieces.length) return true;
    if (pieces.length === 1 && (pieces[0].p === 'n' || pieces[0].p === 'b')) return true;
    // Only bishops, all on the same colour of square.
    if (pieces.every((x) => x.p === 'b')) {
      const shade = (i) => ((i >> 3) + (i & 7)) % 2;
      return pieces.every((x) => shade(x.i) === shade(pieces[0].i));
    }
    return false;
  }

  /* ---------- The computer player ---------- */

  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  // Square bonuses for white, a8 first. Black reads them upside down.
  const PST = {
    p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
    kEnd: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
  };

  function evaluate(s) {
    let score = 0, heavy = 0;
    for (const p of s.board) if (p && 'qrQR'.includes(p)) heavy += VALUE[p.toLowerCase()];
    const endgame = heavy <= 1300;
    for (let i = 0; i < 64; i++) {
      const p = s.board[i];
      if (!p) continue;
      const t = p.toLowerCase();
      const white = p !== t;
      const idx = white ? i : (7 - (i >> 3)) * 8 + (i & 7);
      const v = VALUE[t] + (t === 'k' && endgame ? PST.kEnd : PST[t])[idx];
      score += white ? v : -v;
    }
    return s.turn === 'w' ? score : -score;
  }

  const MATE = 100000;

  function order(s, moves, first) {
    const b = s.board;
    const key = (m) => {
      if (first && m.from === first.from && m.to === first.to && m.promo === first.promo) return -1e9;
      let k = 0;
      if (b[m.to]) k -= VALUE[b[m.to].toLowerCase()] * 10 - VALUE[b[m.from].toLowerCase()];
      if (m.promo) k -= VALUE[m.promo] * 10;
      return k;
    };
    return moves.map((m) => [key(m), m]).sort((a, b2) => a[0] - b2[0]).map((x) => x[1]);
  }

  function search(start, options) {
    const s = copy(start);
    const deadline = Date.now() + (options.time || 1000);
    const maxDepth = options.depth || 3;
    let nodes = 0, stop = false;

    function quiesce(alpha, beta, qdepth) {
      if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
      if (stop) return 0;
      const stand = evaluate(s);
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
      if (qdepth > 6) return alpha;
      const me = s.turn;
      for (const m of order(s, pseudoMoves(s, true))) {
        const u = make(s, m);
        if (inCheck(s, me)) { unmake(s, m, u); continue; }
        const v = -quiesce(-beta, -alpha, qdepth + 1);
        unmake(s, m, u);
        if (stop) return 0;
        if (v >= beta) return beta;
        if (v > alpha) alpha = v;
      }
      return alpha;
    }

    function negamax(depth, alpha, beta, ply) {
      if ((++nodes & 2047) === 0 && Date.now() > deadline) stop = true;
      if (stop) return 0;
      if (depth <= 0) return quiesce(alpha, beta, 0);
      if (s.half >= 100) return 0;
      const me = s.turn;
      let legal = 0;
      for (const m of order(s, pseudoMoves(s, false))) {
        const u = make(s, m);
        if (inCheck(s, me)) { unmake(s, m, u); continue; }
        legal++;
        const v = -negamax(depth - 1, -beta, -alpha, ply + 1);
        unmake(s, m, u);
        if (stop) return 0;
        if (v >= beta) return beta;
        if (v > alpha) alpha = v;
      }
      if (!legal) return inCheck(s, me) ? -MATE + ply : 0;
      return alpha;
    }

    const rootMoves = legalMoves(s);
    if (!rootMoves.length) return null;
    const noise = options.noise || 0;
    let best = rootMoves[0], bestScore = -Infinity;
    let scored = rootMoves.map((m) => ({ m, v: 0 }));
    for (let depth = 1; depth <= maxDepth; depth++) {
      const results = [];
      let alpha = -Infinity;
      for (const { m } of scored) {
        const u = make(s, m);
        // Noise needs exact scores for every move, so only cut off when there is none.
        const v = -negamax(depth - 1, -MATE - 1, noise ? MATE + 1 : -alpha, 1);
        unmake(s, m, u);
        if (stop) break;
        results.push({ m, v });
        if (v > alpha) alpha = v;
      }
      if (stop && depth > 1) break;
      if (results.length === scored.length || depth === 1) {
        const done = results.length ? results : scored;
        // Moves not reached before time ran out keep their old place at the end.
        const missing = scored.filter((x) => !done.includes(x) && !done.some((d) => d.m === x.m));
        scored = done.slice().sort((a, b) => b.v - a.v).concat(missing);
        best = scored[0].m;
        bestScore = scored[0].v;
      }
      if (stop || Math.abs(bestScore) > MATE - 100) break;
    }
    if (noise) {
      // Easier levels pick from moves close to the best, so they make human-looking mistakes.
      const pool = scored.filter((x) => x.v >= bestScore - noise && x.v > -MATE + 100);
      if (pool.length) best = pool[Math.floor((options.random || Math.random)() * pool.length)].m;
    }
    return { move: best, score: bestScore, nodes };
  }

  const api = { START, fromFen, toFen, copy, legalMoves, pseudoMoves, make, unmake, san, uci, fromUci, inCheck, attacked, insufficient, evaluate, search, sqName, sqIndex, colourOf, other };

  // In a Web Worker: answer search requests.
  if (typeof importScripts === 'function' && typeof self !== 'undefined' && !root.document) {
    self.onmessage = (e) => {
      const { id, fen, options } = e.data;
      const result = search(fromFen(fen), options);
      self.postMessage({ id, move: result && uci(result.move), score: result && result.score });
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChessEngine = api;
})(typeof self !== 'undefined' ? self : this);
