import ts from "typescript";
import type { TranspileResponse } from "./ts-worker";

export function transpile(sourceCode: string): Omit<TranspileResponse, "id" | "kind"> {
  try {
    const result = ts.transpileModule(sourceCode, {
      compilerOptions: {
        sourceMap: true,
        inlineSources: true,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        strict: false,
        skipLibCheck: true,
        noEmit: false,
      },
      fileName: "playground.tsx",
      reportDiagnostics: true,
    });

    const errors: string[] = [];
    if (result.diagnostics && result.diagnostics.length > 0) {
      for (const diagnostic of result.diagnostics) {
        const message = ts.flattenDiagnosticMessageText(
          diagnostic.messageText,
          "\n"
        );
        if (diagnostic.file && diagnostic.start !== undefined) {
          const { line, character } =
            diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
          errors.push(`Line ${line + 1}:${character + 1} - ${message}`);
        } else {
          errors.push(message);
        }
      }
    }

    return {
      success: errors.length === 0,
      code: result.outputText,
      sourceMap: result.sourceMapText,
      errors,
    };
  } catch (error) {
    return {
      success: false,
      code: "",
      errors: [
        `Transpilation error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
}

export function format(sourceCode: string): Omit<TranspileResponse, "id" | "kind"> {
  try {
    const formatting = (ts as unknown as {
      formatting: {
        getFormatContext: (opts: ts.FormatCodeSettings) => unknown;
        formatDocument: (
          sourceFile: ts.SourceFile,
          ctx: unknown,
          sourceText: string
        ) => Array<{ span: { start: number; length: number }; newText: string }>;
      };
    }).formatting;

    const sourceFile = ts.createSourceFile(
      "temp.ts",
      sourceCode,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    );
    const formatContext = formatting.getFormatContext({
      indentSize: 2,
      tabSize: 2,
      convertTabsToSpaces: true,
      newLineCharacter: "\n",
      indentStyle: ts.IndentStyle.Smart,
      insertSpaceAfterConstructor: true,
      insertSpaceAfterCommaDelimiter: true,
      insertSpaceAfterFunctionKeywordForAnonymousFunctions: false,
      insertSpaceAfterKeywordsInControlFlowStatements: true,
      insertSpaceAfterOpeningAndBeforeClosingEmptyBraces: false,
      insertSpaceAfterOpeningAndBeforeClosingNonemptyBraces: true,
      insertSpaceAfterOpeningAndBeforeClosingNonemptyBrackets: false,
      insertSpaceAfterOpeningAndBeforeClosingNonemptyParenthesis: false,
      insertSpaceAfterSemicolonInForStatements: true,
      insertSpaceBeforeAndAfterBinaryOperators: true,
      insertSpaceBeforeFunctionParenthesis: false,
      placeOpenBraceOnNewLineForControlBlocks: false,
      placeOpenBraceOnNewLineForFunctions: false,
    });
    const changes = formatting.formatDocument(
      sourceFile,
      formatContext,
      sourceCode
    );
    if (changes.length === 0) return { success: true, code: sourceCode, errors: [] };
    const out = changes.reduceRight(
      (code: string, change: { span: { start: number; length: number }; newText: string }) =>
        code.slice(0, change.span.start) +
        change.newText +
        code.slice(change.span.start + change.span.length),
      sourceCode
    );
    return { success: true, code: out, errors: [] };
  } catch (error) {
    return {
      success: false,
      code: sourceCode,
      errors: [
        `Format error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
}
