// exp() and pow() of the Watcom runtime as the original computes them at the demo's x87 precision (PC53, CW 0x127f):
//   exp 0x3c4c2: x * log2(e) with the x87's 64-bit fldl2e constant (rounded once to a double), frndint (nearest even), f2xm1, +1, fscale;
//   pow 0x3c354: integer exponents 1 <= |y| < 2^240 by square-and-multiply, others as exp(log2|x| * (y * ln2)), with the 64-bit fldln2.
// The guest ran under QEMU/Unicorn, whose f2xm1/fyl2x are the host's double functions: Math.pow(2, f) and log(x)/log(2) here.

const L2E = 0xB8AA3B295C17F0BCn, LN2 = 0xB17217F7D1CF79ACn;   // fldl2e (scale 2^-63), fldln2 (scale 2^-64), 64-bit mantissas
// x times a 64-bit constant C * 2^sc, rounded once to a double (nearest even), exactly through BigInt
function mulConst(x, C, sc) {
  if (x === 0 || !isFinite(x)) return x * Number(C) * 2 ** sc;
  const s = x < 0 ? -1 : 1; let a = Math.abs(x), e = 0;
  while (a < 2 ** 52) { a *= 2; e--; } while (a >= 2 ** 53) { a /= 2; e++; }
  const p = BigInt(a) * C, sh = BigInt(p.toString(2).length - 53); let q = p >> sh;
  const rem = p - (q << sh), half = 1n << (sh - 1n); if (rem > half || (rem === half && (q & 1n))) q += 1n;
  return s * Number(q) * 2 ** (e + sc + Number(sh));
}
const roundEven = t => { let n = Math.round(t); if (Math.abs(t - Math.trunc(t)) === 0.5 && (n & 1)) n -= 1; return n; };

export function exp(x) {
  if (!(x > -709.7827128933839)) return 0;   // below the lower limit (or NaN): the wrapper returns 0
  const t = mulConst(x, L2E, -63), n = roundEven(t);
  return (Math.pow(2, t - n) - 1 + 1) * Math.pow(2, n);
}
export function pow(x, y) {
  if (x === 0) return 0;
  if (Number.isInteger(y) && Math.abs(y) >= 1 && Math.abs(y) < 2 ** 240) {
    let k = Math.abs(y), a = x;
    while (!(k & 1) && k > 1) { a *= a; k = Math.floor(k / 2); }
    k = Math.floor(k / 2); let c = a, r = a;
    while (k) { c *= c; if (k & 1) r *= c; k = Math.floor(k / 2); }
    return y < 0 ? 1 / r : r;
  }
  return exp((Math.log(Math.abs(x)) / Math.log(2)) * mulConst(y, LN2, -64));
}
// log 0x3c530: fyl2x with fldln2, as Unicorn does it (host double log(x)/log(2), times ln 2); x <= 0 (or NaN) -> the error handler's -inf
export const ln = x => !(x > 0) ? -Infinity : (Math.log(x) / Math.log(2)) * Math.LN2;
