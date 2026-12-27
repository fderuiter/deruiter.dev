// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

const workspaceRoot = path.resolve(__dirname, "..");

/** Recursively collects .tsx files under a directory. */
function collectTsx(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectTsx(full);
    return entry.isFile() && entry.name.endsWith(".tsx") ? [full] : [];
  });
}

function getStaticStringValue(
  initializer: ts.JsxAttributeValue | undefined
): string | null {
  if (!initializer) return null;
  if (ts.isStringLiteral(initializer)) {
    return initializer.text;
  }
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    if (
      ts.isStringLiteral(initializer.expression) ||
      ts.isNoSubstitutionTemplateLiteral(initializer.expression)
    ) {
      return initializer.expression.text;
    }
  }
  return null;
}

function hasNonEmptyNameAttribute(
  initializer: ts.JsxAttributeValue | undefined
): boolean {
  if (!initializer) return false;
  if (ts.isStringLiteral(initializer)) {
    return initializer.text.trim().length > 0;
  }
  if (ts.isJsxExpression(initializer)) {
    const expr = initializer.expression;
    if (!expr) return false;
    if (ts.isIdentifier(expr) && expr.text === "undefined") return false;
    if (
      (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) &&
      expr.text.trim().length === 0
    ) {
      return false;
    }
    return true;
  }
  return true;
}

interface DialogScanResult {
  dialogCount: number;
  unnamedDialogs: Array<{ file: string; line: number; tag: string }>;
}

/**
 * Parses a TSX source string with the TypeScript compiler AST and reports
 * every JSX element declaring `role="dialog"` that lacks both `aria-labelledby`
 * and `aria-label`. Resilient to multiline JSX props, spread attributes,
 * comments, and CSS selector strings such as `querySelector('[role="dialog"]')`.
 */
function scanDialogsInSource(
  source: string,
  fileLabel: string
): DialogScanResult {
  const sourceFile = ts.createSourceFile(
    fileLabel,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

  let dialogCount = 0;
  const unnamedDialogs: Array<{ file: string; line: number; tag: string }> = [];

  function inspectAttributes(
    tagName: ts.JsxTagNameExpression,
    attributes: ts.JsxAttributes,
    node: ts.Node
  ) {
    let isDialog = false;
    let hasAccessibleName = false;

    for (const prop of attributes.properties) {
      if (!ts.isJsxAttribute(prop)) continue;
      const attrName = prop.name.getText(sourceFile);
      if (attrName === "role") {
        if (getStaticStringValue(prop.initializer) === "dialog") {
          isDialog = true;
        }
      } else if (attrName === "aria-labelledby" || attrName === "aria-label") {
        if (hasNonEmptyNameAttribute(prop.initializer)) {
          hasAccessibleName = true;
        }
      }
    }

    if (isDialog) {
      dialogCount += 1;
      if (!hasAccessibleName) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile)
        );
        unnamedDialogs.push({
          file: fileLabel,
          line: line + 1,
          tag: tagName.getText(sourceFile),
        });
      }
    }
  }

  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      inspectAttributes(node.tagName, node.attributes, node);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { dialogCount, unnamedDialogs };
}

describe("Dialog ARIA naming contract", () => {
  it('requires every role="dialog" element under components/ to declare aria-labelledby or aria-label', () => {
    const files = collectTsx(path.join(workspaceRoot, "components"));
    let totalDialogs = 0;
    const offenders: Array<{ file: string; line: number; tag: string }> = [];

    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      if (!source.includes("dialog")) continue;
      const relative = path.relative(workspaceRoot, file);
      const result = scanDialogsInSource(source, relative);
      totalDialogs += result.dialogCount;
      offenders.push(...result.unnamedDialogs);
    }

    expect(totalDialogs).toBeGreaterThan(0);
    expect(
      offenders,
      'Every role="dialog" element under components/ must declare aria-labelledby or aria-label (WCAG 2.2 SC 4.1.2)'
    ).toEqual([]);
  });

  it("flags unnamed multiline dialogs while accepting named dialogs with spread props and ignoring selector strings", () => {
    const sample = `
      function Example(props: Record<string, unknown>) {
        const q = document.querySelector('[role="dialog"]');
        return (
          <div>
            <div
              {...props}
              role="dialog"
              aria-modal="true"
            >
              Unnamed
            </div>
            <div
              {...props}
              role="dialog"
              aria-modal="true"
              aria-labelledby="dlg-title"
            >
              Named via labelledby
            </div>
            <motion.div
              role={"dialog"}
              {...props}
              aria-label="Named via label"
            />
          </div>
        );
      }
    `;

    const result = scanDialogsInSource(sample, "synthetic.tsx");
    expect(result.dialogCount).toBe(3);
    expect(result.unnamedDialogs).toHaveLength(1);
    expect(result.unnamedDialogs[0]).toMatchObject({
      file: "synthetic.tsx",
      tag: "div",
    });
  });
});
