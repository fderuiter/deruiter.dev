/**
 * The dynamic Python block script and its companion test (ticket #4013,
 * RND-CODE-003, RND-CODE-009).
 *
 * The script recomputes the schedule from the seed. It is a fresh,
 * standard-library implementation of the engine's documented contract:
 * MT19937 with uint32 arithmetic and floats as `u / 2^32`, the SHA-256 and
 * FNV-1a seed derivation, a uniform draw from the block-size pool, the
 * backward Fisher-Yates shuffle, the pass-intersection-site traversal with
 * shared or per-site caps, and the separate identifier stream. Before it
 * allocates anything it checks the first 100 values of both streams
 * against the vectors it carries, then starts both streams again.
 *
 * The injection rules of the static renderers apply: plan text reaches the
 * script only through `pythonString`, and comments hold fixed wording,
 * digests and integers.
 */

import type { RandomizationArtifact } from "../../../types";
import { RANDOMIZATION_EXPORT_USE_STATEMENT } from "../export-data";
import type { DynamicBlockPlan } from "./dynamic-plan";
import { commentBlock, pythonString, token, type RenderedCode } from "./render";
import type { CodeTable } from "./table";

/** File names of the dynamic Python script and its companion. */
export const DYNAMIC_PYTHON_SCRIPT_FILE = "randomization_schedule_dynamic.py";
/** File name of the dynamic Python companion test. */
export const DYNAMIC_PYTHON_COMPANION_FILE = "test_randomization_dynamic.py";

/** Version of the dynamic script layout and engine contract it follows. */
export const RANDOMIZATION_DYNAMIC_GENERATOR_VERSION = 1 as const;

function tuple(values: readonly string[]): string {
  return values.length === 1 ? `(${values[0]},)` : `(${values.join(", ")})`;
}

function intTuple(values: readonly number[]): string {
  return tuple(values.map((value) => String(value)));
}

function segment(entry: DynamicBlockPlan["maskSegments"][number]): string {
  switch (entry.kind) {
    case "literal":
      return tuple([pythonString("literal"), pythonString(entry.value)]);
    case "seq":
      return tuple([pythonString("seq"), String(entry.width)]);
    case "rnd":
      return tuple([pythonString("rnd"), String(entry.length)]);
    default:
      return tuple([pythonString(entry.kind)]);
  }
}

/** Everything the dynamic renderer needs. */
export interface DynamicRenderInput {
  readonly artifact: RandomizationArtifact;
  readonly table: CodeTable;
  readonly planDigest: string;
  readonly plan: DynamicBlockPlan;
}

/** Python 3.8 or later, standard library only. */
export function renderDynamicPython(input: DynamicRenderInput): RenderedCode {
  const { artifact, table, planDigest, plan } = input;
  const header = [
    "Randomization schedule, dynamic Python script.",
    "This script recomputes the allocation rows from the seed with a fresh",
    "implementation of the engine contract for permuted blocks drawn from a",
    "random pool. It first checks 100 values of each MT19937 stream, then",
    "writes CSV that must equal test_data.csv byte for byte. Sequence",
    "equivalence means those CSV bytes, not the bytes of this script.",
    `Content SHA-256: ${artifact.digest.hex}`,
    `Plan SHA-256: ${planDigest}`,
    `Algorithm: ${token(artifact.provenance.algorithmId)}`,
    `Rows: ${plan.rowCount}`,
    `Dynamic generator version: ${RANDOMIZATION_DYNAMIC_GENERATOR_VERSION}`,
    RANDOMIZATION_EXPORT_USE_STATEMENT,
  ];
  const script = [
    "# -*- coding: utf-8 -*-",
    commentBlock(header, "# "),
    "#",
    `# Usage: python3 ${DYNAMIC_PYTHON_SCRIPT_FILE} [output.csv]`,
    "",
    "import csv",
    "import hashlib",
    "import sys",
    "",
    `CONTENT_SHA256 = ${pythonString(artifact.digest.hex)}`,
    `PLAN_SHA256 = ${pythonString(planDigest)}`,
    `ROW_COUNT = ${plan.rowCount}`,
    `SEED = ${pythonString(plan.seed)}`,
    `COLUMNS = ${tuple(table.columns.map((column) => pythonString(column.name)))}`,
    "",
    "# Arm codes in arm order and their reduced ratios.",
    `ARM_CODES = ${tuple(plan.armCodes.map(pythonString))}`,
    `RATIOS = ${intTuple(plan.reducedRatios)}`,
    `BLOCK_SIZES = ${intTuple(plan.blockSizes)}`,
    `ALLOW_PARTIAL_FINAL_BLOCK = ${plan.allowPartialFinalBlock ? "True" : "False"}`,
    `PER_SITE_CAPS = ${plan.perSiteCaps ? "True" : "False"}`,
    "# (site id, empty for study-wide caps; stratum key; cap)",
    "CAPS = (",
    ...plan.caps.map(
      (cap) =>
        `    ${tuple([pythonString(cap.siteId), pythonString(cap.stratumKey), String(cap.cap)])},`
    ),
    ")",
    "# (site id, site code) in declared order",
    "SITES = (",
    ...plan.sites.map(
      (site) =>
        `    ${tuple([pythonString(site.id), pythonString(site.code)])},`
    ),
    ")",
    "# (stratum key, stratum label, level IDs in factor order), Cartesian order",
    "INTERSECTIONS = (",
    ...plan.intersections.map(
      (entry) =>
        `    ${tuple([
          pythonString(entry.stratumKey),
          pythonString(entry.stratumLabel),
          tuple(entry.levelIds.map(pythonString)),
        ])},`
    ),
    ")",
    `MASK = ${tuple(plan.maskSegments.map(segment))}`,
    `MASK_HAS_RANDOM = ${plan.hasRandomToken ? "True" : "False"}`,
    `MAX_COLLISION_RETRIES = ${plan.maxCollisionRetries}`,
    'RND_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"',
    "",
    "# First 100 uint32 values of the allocation and identifier streams.",
    `ALLOCATION_VECTOR = ${intTuple(plan.allocationVector)}`,
    `IDENTIFIER_VECTOR = ${intTuple(plan.identifierVector)}`,
    "",
    "MASK32 = 0xFFFFFFFF",
    "",
    "",
    "class MT19937(object):",
    "    def __init__(self, seed):",
    "        self.mt = [0] * 624",
    "        self.index = 624",
    "        self.mt[0] = seed & MASK32",
    "        for i in range(1, 624):",
    "            prev = self.mt[i - 1]",
    "            self.mt[i] = (1812433253 * (prev ^ (prev >> 30)) + i) & MASK32",
    "",
    "    def _twist(self):",
    "        mt = self.mt",
    "        for i in range(624):",
    "            y = (mt[i] & 0x80000000) | (mt[(i + 1) % 624] & 0x7FFFFFFF)",
    "            value = mt[(i + 397) % 624] ^ (y >> 1)",
    "            if y & 1:",
    "                value ^= 0x9908B0DF",
    "            mt[i] = value & MASK32",
    "        self.index = 0",
    "",
    "    def next_uint32(self):",
    "        if self.index >= 624:",
    "            self._twist()",
    "        y = self.mt[self.index]",
    "        self.index += 1",
    "        y ^= y >> 11",
    "        y ^= (y << 7) & 0x9D2C5680",
    "        y ^= (y << 15) & 0xEFC60000",
    "        y ^= y >> 18",
    "        return y & MASK32",
    "",
    "    def next_float(self):",
    "        return self.next_uint32() / 4294967296.0",
    "",
    "",
    "def fnv1a_31(hex32):",
    "    value = 2166136261",
    "    for ch in hex32:",
    "        value ^= ord(ch)",
    "        value = (value * 16777619) & MASK32",
    "    return value % 2147483647",
    "",
    "",
    "def sha256_hex32(text):",
    '    return hashlib.sha256(text.encode("ascii")).hexdigest()[:32]',
    "",
    "",
    "def allocation_seed():",
    '    is_hex = len(SEED) == 32 and all(ch in "0123456789abcdefABCDEF" for ch in SEED)',
    "    return fnv1a_31(SEED.lower() if is_hex else sha256_hex32(SEED))",
    "",
    "",
    "def identifier_seed():",
    '    return fnv1a_31(sha256_hex32(SEED + "-id"))',
    "",
    "",
    "def draw_index(stream, count):",
    "    return int(stream.next_float() * count)",
    "",
    "",
    "def check_vectors():",
    "    for seed, expected, name in (",
    '        (allocation_seed(), ALLOCATION_VECTOR, "allocation"),',
    '        (identifier_seed(), IDENTIFIER_VECTOR, "identifier"),',
    "    ):",
    "        stream = MT19937(seed)",
    "        actual = tuple(stream.next_uint32() for _ in range(len(expected)))",
    "        if actual != expected:",
    '            raise RuntimeError("PRNG vector mismatch on the %s stream" % name)',
    "",
    "",
    "def build_block(stream):",
    "    size = BLOCK_SIZES[draw_index(stream, len(BLOCK_SIZES))]",
    "    multiplier = size // sum(RATIOS)",
    "    block = []",
    "    for arm, ratio in enumerate(RATIOS):",
    "        block.extend([arm] * (ratio * multiplier))",
    "    for i in range(len(block) - 1, 0, -1):",
    "        j = draw_index(stream, i + 1)",
    "        block[i], block[j] = block[j], block[i]",
    "    return size, block",
    "",
    "",
    "def check_digit(text):",
    '    digits = [ord(ch) - 48 for ch in text if "0" <= ch <= "9"]',
    "    total = 0",
    "    double = False",
    "    for value in reversed(digits):",
    "        if double:",
    "            value *= 2",
    "            if value > 9:",
    "                value -= 9",
    "        total += value",
    "        double = not double",
    "    return (10 - (total % 10)) % 10",
    "",
    "",
    "class SubjectIds(object):",
    "    def __init__(self, stream):",
    "        self.stream = stream",
    "        self.counters = {}",
    "        self.seen = set()",
    "",
    "    def _render(self, site_code, stratum_label, number):",
    "        parts = []",
    "        slot = -1",
    "        for entry in MASK:",
    "            kind = entry[0]",
    '            if kind == "literal":',
    "                parts.append(entry[1])",
    '            elif kind == "site":',
    "                parts.append(site_code)",
    '            elif kind == "stratum":',
    "                parts.append(stratum_label)",
    '            elif kind == "seq":',
    "                parts.append(str(number).zfill(entry[1]))",
    '            elif kind == "rnd":',
    '                parts.append("".join(RND_ALPHABET[draw_index(self.stream, 36)] for _ in range(entry[1])))',
    '            elif kind == "checksum":',
    "                slot = len(parts)",
    '                parts.append("")',
    "        if slot >= 0:",
    '            parts[slot] = str(check_digit("".join(parts)))',
    '        return "".join(parts)',
    "",
    "    def next_id(self, site_code, stratum_label):",
    "        number = self.counters.get(site_code, 0) + 1",
    "        self.counters[site_code] = number",
    "        attempts = 1 + MAX_COLLISION_RETRIES if MASK_HAS_RANDOM else 1",
    "        for _ in range(attempts):",
    "            candidate = self._render(site_code, stratum_label, number)",
    "            if candidate not in self.seen:",
    "                self.seen.add(candidate)",
    "                return candidate",
    '        raise RuntimeError("SUBJECT_ID_COLLISION")',
    "",
    "",
    "def generate_rows():",
    "    check_vectors()",
    "    stream = MT19937(allocation_seed())",
    "    ids = SubjectIds(MT19937(identifier_seed()))",
    "    remaining = {}",
    "    for site_id, stratum_key, cap in CAPS:",
    '        remaining[(site_id if PER_SITE_CAPS else "", stratum_key)] = cap',
    "    block_numbers = {}",
    "    rows = []",
    "    emitted = True",
    "    while emitted:",
    "        emitted = False",
    "        for stratum_key, stratum_label, level_ids in INTERSECTIONS:",
    "            for site_id, site_code in SITES:",
    '                key = (site_id if PER_SITE_CAPS else "", stratum_key)',
    "                left = remaining.get(key, 0)",
    "                if left <= 0:",
    "                    continue",
    "                size, block = build_block(stream)",
    "                cell = (site_id, stratum_key)",
    "                number = block_numbers.get(cell, 0) + 1",
    "                block_numbers[cell] = number",
    "                emit = min(left, len(block))",
    "                if emit < len(block) and not ALLOW_PARTIAL_FINAL_BLOCK:",
    '                    raise RuntimeError("A cap cuts a block short and partial blocks are not allowed")',
    "                for position in range(emit):",
    "                    rows.append(",
    "                        (ids.next_id(site_code, stratum_label), site_code, ARM_CODES[block[position]], number, size, stratum_key)",
    "                        + tuple(level_ids)",
    "                    )",
    "                remaining[key] = left - emit",
    "                emitted = True",
    "    return rows",
    "",
    "",
    "def write_csv(path, rows):",
    '    with open(path, "w", newline="", encoding="utf-8") as handle:',
    '        writer = csv.writer(handle, lineterminator="\\r\\n")',
    "        writer.writerow(COLUMNS)",
    "        writer.writerows(rows)",
    "",
    "",
    'if __name__ == "__main__":',
    '    write_csv(sys.argv[1] if len(sys.argv) > 1 else "randomization_schedule_dynamic_output.csv", generate_rows())',
    "",
  ].join("\n");

  const companion = [
    "# -*- coding: utf-8 -*-",
    `# Companion test for ${DYNAMIC_PYTHON_SCRIPT_FILE}.`,
    `# Usage: python3 ${DYNAMIC_PYTHON_COMPANION_FILE}`,
    "# Checks both PRNG vectors, recomputes the schedule, and compares the CSV",
    "# it writes with test_data.csv byte for byte, then the row count. Exits",
    "# with status 1 on any difference.",
    "",
    "import os",
    "import sys",
    "import tempfile",
    "",
    "HERE = os.path.dirname(os.path.abspath(__file__))",
    "sys.path.insert(0, HERE)",
    "",
    "import randomization_schedule_dynamic as schedule  # noqa: E402",
    "",
    "",
    "def main():",
    "    rows = schedule.generate_rows()",
    '    handle, path = tempfile.mkstemp(suffix=".csv")',
    "    os.close(handle)",
    "    try:",
    "        schedule.write_csv(path, rows)",
    '        with open(path, "rb") as produced:',
    "            actual = produced.read()",
    "    finally:",
    "        os.remove(path)",
    '    with open(os.path.join(HERE, "test_data.csv"), "rb") as fixture:',
    "        expected = fixture.read()",
    "    failures = []",
    "    if len(rows) != schedule.ROW_COUNT:",
    '        failures.append("expected %d rows, computed %d" % (schedule.ROW_COUNT, len(rows)))',
    "    if actual != expected:",
    '        lines_a = actual.split(b"\\r\\n")',
    '        lines_e = expected.split(b"\\r\\n")',
    "        for index, (a, e) in enumerate(zip(lines_a, lines_e)):",
    "            if a != e:",
    '                failures.append("CSV differs from test_data.csv at line %d" % (index + 1))',
    "                break",
    "        else:",
    '            failures.append("CSV differs from test_data.csv in length")',
    "    if failures:",
    "        for failure in failures:",
    '            print("FAIL: " + failure)',
    "        sys.exit(1)",
    '    print("OK: %d recomputed rows match test_data.csv" % len(rows))',
    "",
    "",
    'if __name__ == "__main__":',
    "    main()",
    "",
  ].join("\n");
  return { script, companion };
}
