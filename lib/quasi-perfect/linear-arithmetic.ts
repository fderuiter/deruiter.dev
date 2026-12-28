import { renderASTString } from "./engine";
import type { ASTNode } from "./types";

/**
 * Configuration options for linear arithmetic entailment verification.
 */
export interface LinearArithmeticOptions {
  /**
   * When true, applies integer strict-inequality tightening (`a < b` becomes
   * `a - b + 1 <= 0`) and integer GCD ceiling tightening (used by `omega`).
   */
  integerMode: boolean;
  /**
   * When true, treats `Function` AST nodes as opaque linear atoms keyed by
   * their canonical rendered string (used by `linarith`). When false, any
   * `Function` node is rejected as non-linear (used by `omega`).
   */
  allowOpaqueFunctions: boolean;
  /**
   * Maximum number of active constraints permitted during Fourier-Motzkin
   * elimination before aborting safely. Defaults to 256.
   */
  maxConstraints?: number;
}

/**
 * Failure categories returned when linear arithmetic entailment is not proven.
 */
export type LinearEntailmentFailureReason =
  "non_relational" | "nonlinear" | "not_entailed" | "limit_exceeded";

/**
 * Result of verifying whether active hypotheses linearly entail a target goal.
 */
export interface LinearEntailmentResult {
  entailed: boolean;
  reason?: LinearEntailmentFailureReason;
}

interface LinearExpr {
  coeffs: Map<string, bigint>;
  constant: bigint;
}

interface LinearConstraint {
  coeffs: Map<string, bigint>;
  constant: bigint;
  strict: boolean;
}

type EliminationStatus = "unsat" | "sat" | "limit_exceeded";

const ZERO = BigInt(0);
const ONE = BigInt(1);
const NEG_ONE = BigInt(-1);
const DEFAULT_MAX_CONSTRAINTS = 256;
const MAX_CONSTANT_EXPONENT = BigInt(64);
const MAX_AST_DEPTH = 128;

function absBigInt(n: bigint): bigint {
  return n < ZERO ? -n : n;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== ZERO) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function ceilDivBigInt(numerator: bigint, denominator: bigint): bigint {
  if (numerator >= ZERO) {
    return (numerator + denominator - ONE) / denominator;
  }
  return numerator / denominator;
}

function powBigInt(base: bigint, exponent: bigint): bigint {
  let result = ONE;
  let b = base;
  let e = exponent;
  const two = BigInt(2);
  while (e > ZERO) {
    if (e % two === ONE) {
      result *= b;
    }
    e = e / two;
    if (e > ZERO) {
      b *= b;
    }
  }
  return result;
}

function parseBigIntConstant(value: string | number | boolean): bigint | null {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    return BigInt(trimmed);
  }
  return null;
}

function addLinearExpr(a: LinearExpr, b: LinearExpr, sign: bigint): LinearExpr {
  const coeffs = new Map<string, bigint>(a.coeffs);
  for (const [key, val] of b.coeffs.entries()) {
    const next = (coeffs.get(key) ?? ZERO) + sign * val;
    if (next === ZERO) {
      coeffs.delete(key);
    } else {
      coeffs.set(key, next);
    }
  }
  return {
    coeffs,
    constant: a.constant + sign * b.constant,
  };
}

function scaleLinearExpr(expr: LinearExpr, factor: bigint): LinearExpr {
  if (factor === ZERO) {
    return { coeffs: new Map<string, bigint>(), constant: ZERO };
  }
  const coeffs = new Map<string, bigint>();
  for (const [key, val] of expr.coeffs.entries()) {
    coeffs.set(key, val * factor);
  }
  return {
    coeffs,
    constant: expr.constant * factor,
  };
}

function parseLinearExpr(
  node: ASTNode,
  options: LinearArithmeticOptions,
  visited: Set<ASTNode>,
  depth: number
): LinearExpr | null {
  if (depth > MAX_AST_DEPTH || visited.has(node)) {
    return null;
  }
  visited.add(node);

  try {
    switch (node.type) {
      case "Constant": {
        const value = parseBigIntConstant(node.value);
        if (value === null) return null;
        return { coeffs: new Map<string, bigint>(), constant: value };
      }

      case "Variable": {
        const name = String(node.value).trim();
        if (!name) return null;
        return {
          coeffs: new Map<string, bigint>([[`var:${name}`, ONE]]),
          constant: ZERO,
        };
      }

      case "Function": {
        if (!options.allowOpaqueFunctions) {
          return null;
        }
        const canonical = renderASTString(node).trim();
        if (!canonical) return null;
        return {
          coeffs: new Map<string, bigint>([[`fn:${canonical}`, ONE]]),
          constant: ZERO,
        };
      }

      case "Operator": {
        const children = node.children ?? [];
        const op = String(node.value);

        if (children.length === 1) {
          const inner = parseLinearExpr(
            children[0],
            options,
            visited,
            depth + 1
          );
          if (!inner) return null;
          if (op === "+") return inner;
          if (op === "-") return scaleLinearExpr(inner, NEG_ONE);
          return null;
        }

        if (children.length !== 2) return null;
        const left = parseLinearExpr(children[0], options, visited, depth + 1);
        const right = parseLinearExpr(children[1], options, visited, depth + 1);
        if (!left || !right) return null;

        if (op === "+") {
          return addLinearExpr(left, right, ONE);
        }
        if (op === "-") {
          return addLinearExpr(left, right, NEG_ONE);
        }
        if (op === "*" || op === "×") {
          if (left.coeffs.size === 0) {
            return scaleLinearExpr(right, left.constant);
          }
          if (right.coeffs.size === 0) {
            return scaleLinearExpr(left, right.constant);
          }
          return null;
        }
        if (op === "^") {
          if (
            left.coeffs.size === 0 &&
            right.coeffs.size === 0 &&
            right.constant >= ZERO &&
            right.constant <= MAX_CONSTANT_EXPONENT
          ) {
            return {
              coeffs: new Map<string, bigint>(),
              constant: powBigInt(left.constant, right.constant),
            };
          }
          return null;
        }
        if (op === "/" || op === "÷") {
          if (
            left.coeffs.size === 0 &&
            right.coeffs.size === 0 &&
            right.constant !== ZERO &&
            left.constant % right.constant === ZERO
          ) {
            return {
              coeffs: new Map<string, bigint>(),
              constant: left.constant / right.constant,
            };
          }
          return null;
        }
        return null;
      }

      default:
        return null;
    }
  } finally {
    visited.delete(node);
  }
}

function normalizeConstraint(
  raw: LinearConstraint,
  integerMode: boolean
): LinearConstraint {
  const coeffs = new Map<string, bigint>();
  let g = ZERO;

  for (const [key, val] of raw.coeffs.entries()) {
    if (val !== ZERO) {
      coeffs.set(key, val);
      g = g === ZERO ? absBigInt(val) : gcdBigInt(g, val);
    }
  }

  let constant = raw.constant;
  let strict = raw.strict;

  if (integerMode && strict) {
    constant += ONE;
    strict = false;
  }

  if (coeffs.size === 0) {
    return { coeffs, constant, strict };
  }

  if (integerMode) {
    if (g > ONE) {
      for (const [key, val] of coeffs.entries()) {
        coeffs.set(key, val / g);
      }
      constant = ceilDivBigInt(constant, g);
    }
  } else {
    const fullGcd = constant === ZERO ? g : gcdBigInt(g, constant);
    if (fullGcd > ONE) {
      for (const [key, val] of coeffs.entries()) {
        coeffs.set(key, val / fullGcd);
      }
      constant = constant / fullGcd;
    }
  }

  return { coeffs, constant, strict };
}

function isContradiction(constraint: LinearConstraint): boolean {
  if (constraint.coeffs.size !== 0) return false;
  return constraint.strict
    ? constraint.constant >= ZERO
    : constraint.constant > ZERO;
}

function isTautology(constraint: LinearConstraint): boolean {
  if (constraint.coeffs.size !== 0) return false;
  return constraint.strict
    ? constraint.constant < ZERO
    : constraint.constant <= ZERO;
}

function makeConstraint(
  expr: LinearExpr,
  strict: boolean,
  integerMode: boolean
): LinearConstraint {
  return normalizeConstraint(
    {
      coeffs: expr.coeffs,
      constant: expr.constant,
      strict,
    },
    integerMode
  );
}

function parseHypothesisConstraints(
  node: ASTNode,
  options: LinearArithmeticOptions,
  out: LinearConstraint[],
  visited: Set<ASTNode>,
  depth: number
): void {
  if (depth > MAX_AST_DEPTH || visited.has(node)) {
    return;
  }
  visited.add(node);

  try {
    if (node.type === "Conjunction" && node.children) {
      for (const child of node.children) {
        parseHypothesisConstraints(child, options, out, visited, depth + 1);
      }
      return;
    }

    if (
      (node.type !== "Equality" && node.type !== "Inequality") ||
      !node.children ||
      node.children.length !== 2
    ) {
      return;
    }

    const left = parseLinearExpr(node.children[0], options, new Set(), 0);
    const right = parseLinearExpr(node.children[1], options, new Set(), 0);
    if (!left || !right) {
      return;
    }

    const op = String(node.value);
    const lhsMinusRhs = addLinearExpr(left, right, NEG_ONE);
    const rhsMinusLhs = addLinearExpr(right, left, NEG_ONE);

    if (node.type === "Equality" || op === "=") {
      out.push(makeConstraint(lhsMinusRhs, false, options.integerMode));
      out.push(makeConstraint(rhsMinusLhs, false, options.integerMode));
    } else if (op === "≤" || op === "<=") {
      out.push(makeConstraint(lhsMinusRhs, false, options.integerMode));
    } else if (op === "≥" || op === ">=") {
      out.push(makeConstraint(rhsMinusLhs, false, options.integerMode));
    } else if (op === "<") {
      out.push(makeConstraint(lhsMinusRhs, true, options.integerMode));
    } else if (op === ">") {
      out.push(makeConstraint(rhsMinusLhs, true, options.integerMode));
    }
    // Non-convex relations such as ≠ in hypotheses are safely ignored.
  } finally {
    visited.delete(node);
  }
}

function constraintSignature(coeffs: Map<string, bigint>): string {
  return [...coeffs.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, val]) => `${key}=${val.toString()}`)
    .join(";");
}

function deduplicateConstraints(
  constraints: LinearConstraint[]
): { status: "unsat" } | { status: "ok"; constraints: LinearConstraint[] } {
  const tightest = new Map<string, LinearConstraint>();

  for (const constraint of constraints) {
    if (isContradiction(constraint)) {
      return { status: "unsat" };
    }
    if (isTautology(constraint)) {
      continue;
    }

    const sig = constraintSignature(constraint.coeffs);
    const existing = tightest.get(sig);
    if (!existing) {
      tightest.set(sig, constraint);
      continue;
    }

    // For E + k <= 0, larger k (or strict at equal k) is tighter.
    if (
      constraint.constant > existing.constant ||
      (constraint.constant === existing.constant &&
        constraint.strict &&
        !existing.strict)
    ) {
      tightest.set(sig, constraint);
    }
  }

  return { status: "ok", constraints: [...tightest.values()] };
}

function selectPivotVariable(constraints: LinearConstraint[]): string | null {
  const counts = new Map<string, { pos: number; neg: number }>();

  for (const constraint of constraints) {
    for (const [key, coeff] of constraint.coeffs.entries()) {
      const entry = counts.get(key) ?? { pos: 0, neg: 0 };
      if (coeff > ZERO) {
        entry.pos += 1;
      } else if (coeff < ZERO) {
        entry.neg += 1;
      }
      counts.set(key, entry);
    }
  }

  let bestVar: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const [key, { pos, neg }] of counts.entries()) {
    const score = pos * neg - (pos + neg);
    if (score < bestScore) {
      bestScore = score;
      bestVar = key;
    }
  }

  return bestVar;
}

function combineConstraints(
  posConstraint: LinearConstraint,
  negConstraint: LinearConstraint,
  pivot: string,
  integerMode: boolean
): LinearConstraint {
  const cPos = posConstraint.coeffs.get(pivot) ?? ZERO;
  const cNeg = -(negConstraint.coeffs.get(pivot) ?? ZERO);
  const g = gcdBigInt(cPos, cNeg);
  const mulPos = cNeg / g;
  const mulNeg = cPos / g;

  const coeffs = new Map<string, bigint>();
  for (const [key, val] of posConstraint.coeffs.entries()) {
    if (key === pivot) continue;
    coeffs.set(key, val * mulPos);
  }
  for (const [key, val] of negConstraint.coeffs.entries()) {
    if (key === pivot) continue;
    const next = (coeffs.get(key) ?? ZERO) + val * mulNeg;
    if (next === ZERO) {
      coeffs.delete(key);
    } else {
      coeffs.set(key, next);
    }
  }

  const constant =
    posConstraint.constant * mulPos + negConstraint.constant * mulNeg;
  const strict = posConstraint.strict || negConstraint.strict;

  return normalizeConstraint({ coeffs, constant, strict }, integerMode);
}

function checkUnsatisfiable(
  initialConstraints: LinearConstraint[],
  options: LinearArithmeticOptions
): EliminationStatus {
  const maxConstraints = options.maxConstraints ?? DEFAULT_MAX_CONSTRAINTS;
  const initialDedup = deduplicateConstraints(initialConstraints);
  if (initialDedup.status === "unsat") {
    return "unsat";
  }

  let current = initialDedup.constraints;
  if (current.length > maxConstraints) {
    return "limit_exceeded";
  }

  while (current.length > 0) {
    const pivot = selectPivotVariable(current);
    if (!pivot) {
      return "sat";
    }

    const pos: LinearConstraint[] = [];
    const neg: LinearConstraint[] = [];
    const rest: LinearConstraint[] = [];

    for (const constraint of current) {
      const coeff = constraint.coeffs.get(pivot);
      if (coeff === undefined || coeff === ZERO) {
        rest.push(constraint);
      } else if (coeff > ZERO) {
        pos.push(constraint);
      } else {
        neg.push(constraint);
      }
    }

    const nextConstraints: LinearConstraint[] = [...rest];

    for (const p of pos) {
      for (const n of neg) {
        const combined = combineConstraints(p, n, pivot, options.integerMode);
        if (isContradiction(combined)) {
          return "unsat";
        }
        if (!isTautology(combined)) {
          nextConstraints.push(combined);
          if (nextConstraints.length > maxConstraints) {
            return "limit_exceeded";
          }
        }
      }
    }

    const dedup = deduplicateConstraints(nextConstraints);
    if (dedup.status === "unsat") {
      return "unsat";
    }
    current = dedup.constraints;
    if (current.length > maxConstraints) {
      return "limit_exceeded";
    }
  }

  return "sat";
}

function checkEntailsConstraints(
  hypothesisConstraints: LinearConstraint[],
  negatedGoalConstraints: LinearConstraint[],
  options: LinearArithmeticOptions
): LinearEntailmentResult {
  const status = checkUnsatisfiable(
    [...hypothesisConstraints, ...negatedGoalConstraints],
    options
  );
  if (status === "unsat") {
    return { entailed: true };
  }
  if (status === "limit_exceeded") {
    return { entailed: false, reason: "limit_exceeded" };
  }
  return { entailed: false, reason: "not_entailed" };
}

/**
 * Verifies whether a relational goal (`Equality` or `Inequality`) is linearly
 * entailed by the active hypotheses using exact BigInt Fourier-Motzkin
 * elimination.
 *
 * Non-linear, quantified, or non-relational hypotheses in context are ignored
 * rather than failing the check. Equality goals are verified by checking both
 * directions (`lhs <= rhs` and `rhs <= lhs`).
 */
export function verifyLinearEntailment(
  target: ASTNode,
  hypotheses: ASTNode[],
  options: LinearArithmeticOptions
): LinearEntailmentResult {
  if (
    (target.type !== "Equality" && target.type !== "Inequality") ||
    !target.children ||
    target.children.length !== 2
  ) {
    return { entailed: false, reason: "non_relational" };
  }

  const left = parseLinearExpr(target.children[0], options, new Set(), 0);
  const right = parseLinearExpr(target.children[1], options, new Set(), 0);
  if (!left || !right) {
    return { entailed: false, reason: "nonlinear" };
  }

  const hypothesisConstraints: LinearConstraint[] = [];
  for (const hyp of hypotheses) {
    parseHypothesisConstraints(
      hyp,
      options,
      hypothesisConstraints,
      new Set(),
      0
    );
  }

  const op = String(target.value);
  const lhsMinusRhs = addLinearExpr(left, right, NEG_ONE);
  const rhsMinusLhs = addLinearExpr(right, left, NEG_ONE);

  if (target.type === "Equality" || op === "=") {
    // Verify lhs <= rhs (negation: rhs - lhs < 0) and rhs <= lhs (negation: lhs - rhs < 0).
    const leResult = checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(rhsMinusLhs, true, options.integerMode)],
      options
    );
    if (!leResult.entailed) {
      return leResult;
    }
    return checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(lhsMinusRhs, true, options.integerMode)],
      options
    );
  }

  if (op === "≤" || op === "<=") {
    return checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(rhsMinusLhs, true, options.integerMode)],
      options
    );
  }

  if (op === "≥" || op === ">=") {
    return checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(lhsMinusRhs, true, options.integerMode)],
      options
    );
  }

  if (op === "<") {
    return checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(rhsMinusLhs, false, options.integerMode)],
      options
    );
  }

  if (op === ">") {
    return checkEntailsConstraints(
      hypothesisConstraints,
      [makeConstraint(lhsMinusRhs, false, options.integerMode)],
      options
    );
  }

  if (op === "≠" || op === "!=") {
    return checkEntailsConstraints(
      hypothesisConstraints,
      [
        makeConstraint(lhsMinusRhs, false, options.integerMode),
        makeConstraint(rhsMinusLhs, false, options.integerMode),
      ],
      options
    );
  }

  return { entailed: false, reason: "non_relational" };
}
