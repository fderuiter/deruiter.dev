# Skill Folders

How skills are organized, which agent tools discover which directory, and how project engineering skills are bridged into Claude Code.

## Directory Roles and Tool Ownership

This repository maintains two distinct skill directories:

| Directory | Primary Purpose | Tools Reading This Folder |
| :--- | :--- | :--- |
| **`.agents/skills/`** | The canonical, shared catalog of tracked engineering and operational skills (34 workflows from the Matt Pocock skills suite under MIT, `humanizer` adapted under MIT, and first-party `run-portfolio` and `steward` under Apache-2.0). Contains 37 reusable workflows. | **Antigravity (Google DeepMind)**, Jules, and agent runtimes following open workspace standards. Antigravity discovers this directory by walking up from the workspace directory to the repository root. |
| **`.claude/skills/`** | Claude Code skills directory containing symbolic links to the 18 shared engineering and operational skills (active workflows and their transitive sub-skill closure) used in Claude Code sessions. | **Claude Code (Anthropic)**. Claude Code scans `.claude/skills/` and `~/.claude/skills/` exclusively; it does not inspect `.agents/skills/`. |

## Bridged Skills

To make core engineering workflows and every sub-skill they invoke available during Claude Code sessions without duplicating skill definitions or loading the remaining 19 unused skills into startup prompts, 18 skills are linked from `.claude/skills/` to `.agents/skills/`:

| Skill | Link Target | Workflow Purpose |
| :--- | :--- | :--- |
| **`code-review`** | `../../.agents/skills/code-review` | Two-axis Standards and Spec diff review using parallel sub-agents (referenced by `tdd`). |
| **`codebase-design`** | `../../.agents/skills/codebase-design` | Deep-module design vocabulary and interface seam principles (invoked by `tdd` and `improve-codebase-architecture`). |
| **`diagnosing-bugs`** | `../../.agents/skills/diagnosing-bugs` | Structured diagnosis loop for complex bugs and performance regressions before attempting a fix. |
| **`domain-modeling`** | `../../.agents/skills/domain-modeling` | Active glossary (`CONTEXT.md`) and ADR (`adr/`) modeling (invoked by `triage`, `grill-with-docs`, `improve-codebase-architecture`, and `wayfinder`). |
| **`grill-with-docs`** | `../../.agents/skills/grill-with-docs` | Design interview workflow pairing `grilling` with inline `domain-modeling` updates. |
| **`grilling`** | `../../.agents/skills/grilling` | Multi-round frontier interview for stress-testing plans and design trees (invoked by `triage`, `grill-with-docs`, `improve-codebase-architecture`, and `wayfinder`). |
| **`humanizer`** | `../../.agents/skills/humanizer` | Prose and writing style reviewer eliminating AI writing tells and enforcing portfolio voice. |
| **`improve-codebase-architecture`** | `../../.agents/skills/improve-codebase-architecture` | Architectural friction scan and HTML report workflow for module-deepening candidates. |
| **`prototype`** | `../../.agents/skills/prototype` | Throwaway logic or UI prototyping to settle open design questions (invoked by `wayfinder`). |
| **`research`** | `../../.agents/skills/research` | Primary-source investigation delegated to a background sub-agent (invoked by `wayfinder`). |
| **`resolving-merge-conflicts`** | `../../.agents/skills/resolving-merge-conflicts` | Step-by-step resolution of git merge and rebase conflicts preserving feature synthesis. |
| **`run-portfolio`** | `../../.agents/skills/run-portfolio` | Local development server manager, arcade playtester, and UI diagnostic tool. |
| **`setup-matt-pocock-skills`** | `../../.agents/skills/setup-matt-pocock-skills` | Repository issue-tracker, triage-label, and domain-doc configuration workflow (referenced by `triage`, `to-tickets`, `code-review`, and `wayfinder`). |
| **`steward`** | `../../.agents/skills/steward` | Pull request, merge-lane, hygiene, and repository invariant steward. |
| **`tdd`** | `../../.agents/skills/tdd` | Test-driven development workflow following the Red-Green-Refactor cycle. |
| **`to-tickets`** | `../../.agents/skills/to-tickets` | Decompose specifications or design plans into tracer-bullet tickets with explicit blocking edges. |
| **`triage`** | `../../.agents/skills/triage` | Move issues and external PRs through a state machine of triage roles, categorize, verify, and write agent-ready briefs. |
| **`wayfinder`** | `../../.agents/skills/wayfinder` | Multi-session planning workflow charting decision maps and frontier tickets on GitHub Issues. |

These links allow Claude Code to discover each skill upon session startup, exposing them both for autonomous model invocation and as interactive slash commands (such as `/tdd`, `/triage`, `/to-tickets`, `/wayfinder`, `/humanizer`, `/run-portfolio`, or `/steward`), while keeping every canonical skill definition in `.agents/skills/`.

## Symlink Mechanics and Fresh Clone Setup

All bridges in `.claude/skills/` are tracked as Git symbolic links (`mode 120000`) using relative paths (`../../.agents/skills/<name>`).

### Linux and macOS

Native POSIX filesystems support Git symbolic links by default (`core.symlinks = true`). A standard clone resolves all 18 links immediately:

```bash
git clone https://github.com/fderuiter/deruiter.dev.git
```

Verify link resolution with:

```bash
ls -la .claude/skills
```

### Windows Workstations

Git for Windows defaults to `core.symlinks = false`. When false, Git checks out symbolic links as small plain text files containing the target path string, which causes directory traversal tools to fail with `ENOTDIR`.

To resolve Git symlinks natively on Windows:

1. Enable **Developer Mode** in Windows Settings:
   - Go to **Settings** > **System** (or **Privacy & Security**) > **For developers**.
   - Set **Developer Mode** to **On**.
2. Clone with symlink support enabled:
   ```bash
   git clone -c core.symlinks=true https://github.com/fderuiter/deruiter.dev.git
   ```
   Or enable symlinks globally once:
   ```bash
   git config --global core.symlinks true
   ```
3. If the repository was already cloned with `core.symlinks = false`, convert text placeholders to active symbolic links:
   ```bash
   git config core.symlinks true
   git checkout HEAD -- .claude/skills/
   ```

> [!NOTE]
> NTFS Junctions (`mklink /J`) are local NTFS reparse points that Git treats as physical directories rather than links. Never commit NTFS junctions to Git staging, as Git will traverse them and stage duplicate copies of skill files.
