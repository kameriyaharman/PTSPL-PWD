/*
 * Safe expression evaluator used by the Activity & Formula Master.
 * No eval(): a small Pratt parser supporting
 *   numbers, identifiers, + - * / % ^, comparisons, && || !, ?: ,
 *   functions: if(c,a,b) min max round(x,d) abs floor ceil sqrt sum
 * Shared byte-for-byte with web and mobile (see scripts/sync-engine.js).
 */
'use strict';

function tokenize(src) {
  const t = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i; while (j < src.length && /[0-9.eE]/.test(src[j])) j++;
      t.push({ k: 'num', v: parseFloat(src.slice(i, j)) }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
      t.push({ k: 'id', v: src.slice(i, j) }); i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) { t.push({ k: 'op', v: two }); i += 2; continue; }
    if ('+-*/%^<>!?:(),'.includes(c)) { t.push({ k: 'op', v: c }); i++; continue; }
    throw new Error('Bad character in formula: ' + c);
  }
  return t;
}

const BP = { '?': 1, '||': 2, '&&': 3, '==': 4, '!=': 4, '<': 5, '<=': 5, '>': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '^': 8 };

function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (v) => { const x = next(); if (!x || x.v !== v) throw new Error('Expected ' + v); };

  function nud(tok) {
    if (!tok) throw new Error('Unexpected end of formula');
    if (tok.k === 'num') return { t: 'n', v: tok.v };
    if (tok.k === 'id') {
      if (peek() && peek().v === '(') {
        next();
        const args = [];
        if (peek() && peek().v !== ')') {
          do { args.push(expr(0)); } while (peek() && peek().v === ',' && next());
        }
        expect(')');
        return { t: 'f', name: tok.v, args };
      }
      return { t: 'v', name: tok.v };
    }
    if (tok.v === '(') { const e = expr(0); expect(')'); return e; }
    if (tok.v === '-') return { t: 'u', op: '-', a: expr(9) };
    if (tok.v === '!') return { t: 'u', op: '!', a: expr(9) };
    throw new Error('Unexpected token ' + tok.v);
  }

  function expr(rbp) {
    let left = nud(next());
    while (peek() && peek().k === 'op' && (BP[peek().v] || 0) > rbp) {
      const op = next().v;
      if (op === '?') {
        const a = expr(0); expect(':'); const b = expr(0);
        left = { t: 'c', c: left, a, b };
      } else {
        const r = op === '^' ? BP[op] - 1 : BP[op];
        left = { t: 'b', op, l: left, r: expr(r) };
      }
    }
    return left;
  }
  const ast = expr(0);
  if (p < toks.length) throw new Error('Unexpected token ' + toks[p].v);
  return ast;
}

const FN = {
  if: (c, a, b) => (c ? a : b),
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  round: (x, d = 0) => { const m = Math.pow(10, d); return Math.round((x + Number.EPSILON) * m) / m; },
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt,
  sum: (...a) => a.reduce((s, x) => s + x, 0),
};

function num(v) {
  if (v === true) return 1;
  if (v === false || v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function run(node, vars) {
  switch (node.t) {
    case 'n': return node.v;
    case 'v': return num(vars[node.name]);
    case 'u': { const a = run(node.a, vars); return node.op === '-' ? -a : (a ? 0 : 1); }
    case 'c': return run(node.c, vars) ? run(node.a, vars) : run(node.b, vars);
    case 'f': {
      const f = FN[node.name];
      if (!f) throw new Error('Unknown function ' + node.name);
      return f(...node.args.map((a) => run(a, vars)));
    }
    case 'b': {
      const l = run(node.l, vars);
      if (node.op === '&&') return l ? (run(node.r, vars) ? 1 : 0) : 0;
      if (node.op === '||') return l ? 1 : (run(node.r, vars) ? 1 : 0);
      const r = run(node.r, vars);
      switch (node.op) {
        case '+': return l + r; case '-': return l - r; case '*': return l * r;
        case '/': return r === 0 ? 0 : l / r; // never Infinity/NaN (BUG-003)
        case '%': return r === 0 ? 0 : l % r; case '^': return Math.pow(l, r);
        case '<': return l < r ? 1 : 0; case '<=': return l <= r ? 1 : 0;
        case '>': return l > r ? 1 : 0; case '>=': return l >= r ? 1 : 0;
        case '==': return l === r ? 1 : 0; case '!=': return l !== r ? 1 : 0;
      }
    }
  }
  throw new Error('Bad formula node');
}

const cache = new Map();
function evaluate(src, vars) {
  if (src === undefined || src === null || src === '') return 0;
  let ast = cache.get(src);
  if (!ast) { ast = parse(String(src)); cache.set(src, ast); }
  const v = run(ast, vars || {});
  return Number.isFinite(v) ? v : 0;
}

function check(src) { try { parse(String(src)); return null; } catch (e) { return e.message; } }

module.exports = { evaluate, check, parse };
