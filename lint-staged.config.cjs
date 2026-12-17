/* eslint-disable @typescript-eslint/no-require-imports */

const {
  FORMATTING_EXCLUDED_ARTIFACTS,
} = require("./lib/dx/generated-artifacts.ts");

const GENERATED_ARTIFACTS = new Set(FORMATTING_EXCLUDED_ARTIFACTS);

const CODE_FILE = /\.(?:[cm]?[jt]s|jsx|tsx)$/u;
const MARKDOWN_FILE = /\.md$/u;
const README_LINT_ROOT_FILES = new Set([
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
]);
const README_LINT_SVG = /^docs\/assets\/[^/]+\.svg$/u;
const README_LINT_SYNTHETIC_ROOT =
  /^(?:[A-Za-z]:)?\/[^/]+\/(?:README|CONTRIBUTING|SECURITY)\.md$/u;
const README_LINT_SYNTHETIC_SVG = /(?:^|\/)docs\/assets\/[^/]+\.svg$/u;

function quote(file) {
  return JSON.stringify(file);
}

function isReadmeLintTarget(file) {
  const normalized = file.replaceAll("\\", "/");
  const repoRoot = process.cwd().replaceAll("\\", "/").replace(/\/+$/u, "");
  const repoPrefix = `${repoRoot}/`;
  if (normalized.startsWith(repoPrefix)) {
    const relativePath = normalized.slice(repoPrefix.length);
    return (
      README_LINT_ROOT_FILES.has(relativePath) ||
      README_LINT_SVG.test(relativePath)
    );
  }
  if (
    README_LINT_ROOT_FILES.has(normalized) ||
    README_LINT_SVG.test(normalized)
  ) {
    return true;
  }
  return (
    README_LINT_SYNTHETIC_ROOT.test(normalized) ||
    README_LINT_SYNTHETIC_SVG.test(normalized)
  );
}

/**
 * A single staged-file task makes formatting finish before ESLint and Markdown linters begin.
 * Generated files are verified by their own generators, never reformatted.
 */
module.exports = {
  "*": (files) => {
    const authoredFiles = files.filter(
      (file) =>
        !GENERATED_ARTIFACTS.has(
          file
            .replaceAll("\\", "/")
            .replace(/^(?:.*\/)?(app|public|lib|config|scripts)\//u, "$1/")
        )
    );
    const codeFiles = authoredFiles.filter((file) => CODE_FILE.test(file));
    const markdownFiles = authoredFiles.filter((file) =>
      MARKDOWN_FILE.test(file)
    );
    const needsReadmeLint = authoredFiles.some(isReadmeLintTarget);
    const commands = [];

    if (authoredFiles.length > 0) {
      commands.push(
        `prettier --ignore-unknown --write ${authoredFiles.map(quote).join(" ")}`
      );
    }
    if (codeFiles.length > 0) {
      commands.push(
        `eslint --fix --no-warn-ignored --max-warnings=0 ${codeFiles.map(quote).join(" ")}`
      );
    }
    if (markdownFiles.length > 0) {
      commands.push(`markdownlint ${markdownFiles.map(quote).join(" ")}`);
    }
    if (needsReadmeLint) {
      commands.push("npm run lint:readme");
    }

    return commands;
  },
};
