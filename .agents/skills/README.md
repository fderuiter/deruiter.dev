# Agent skills

Each `SKILL.md` in this folder declares its `license` and `author` in YAML
frontmatter across three provenance groups:

- **First-party repository skills** (`run-portfolio`, `steward`): written by
  Frederick de Ruiter and licensed under the repository's Apache License 2.0
  (see [`../../LICENSE`](../../LICENSE) and [`../../NOTICE`](../../NOTICE)).
- **Matt Pocock engineering skills** (34 workflows): written by Matt Pocock and
  used under the MIT License (see [`LICENSE`](LICENSE)).
- **`humanizer`**: adapted for `deruiter.dev` from
  [blader/humanizer](https://github.com/blader/humanizer) under the MIT License
  (see [`humanizer/LICENSE`](humanizer/LICENSE) and
  [`humanizer/UPSTREAM.md`](humanizer/UPSTREAM.md)).

How this repository wires these skills up and bridges the active closure into
`.claude/skills/` is documented in [`docs/agents/`](../../docs/agents/).
