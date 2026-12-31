import { ScriptTarget } from "@typescript/wasm-host/ast";
import { createFileSystemLayer, createFileSystemWithLib } from "@typescript/wasm-host/fs";
import { version } from "@typescript/wasm-host/package.json";
import {
  API, CompletionItemKind, DiagnosticCategory, JsxEmit, ModuleKind,
  type Diagnostic, type Snapshot, type SyntheticProjectId,
} from "@typescript/wasm-host/sync";
import { instantiateWasm, WasmTransport } from "@typescript/wasm-host/wasm";
import type { TypeCompletion } from "./completions";
import type { CodeDiagnostic } from "./diagnostics";
import type { TranspileRequest, TranspileResponse } from "./ts-worker";

type WasmRequest = TranspileRequest & { kind: Exclude<TranspileRequest["kind"], "format"> };
type WasmResponse = Partial<Omit<TranspileResponse, "id" | "kind">>;

const file = "/playground.tsx";
const compilerOptions = {
  target: ScriptTarget.ES2020,
  module: ModuleKind.ESNext,
  jsx: JsxEmit.React,
};
const completionTypes = {
  [CompletionItemKind.Method]: "method",
  [CompletionItemKind.Function]: "function",
  [CompletionItemKind.Field]: "property",
  [CompletionItemKind.Property]: "property",
  [CompletionItemKind.Keyword]: "keyword",
} as Partial<Record<CompletionItemKind, string>>;

function toDiagnostic(diagnostic: Diagnostic): CodeDiagnostic {
  return {
    from: Math.max(diagnostic.pos, 0),
    to: Math.max(diagnostic.end, 0),
    line: (diagnostic.startPosition?.line ?? 0) + 1,
    column: (diagnostic.startPosition?.character ?? 0) + 1,
    message: diagnostic.text,
    severity: diagnostic.category === DiagnosticCategory.Warning ? "warning" : "error",
  };
}

export class WasmCompiler {
  private snapshot?: Snapshot;
  private projectId?: SyntheticProjectId;
  private source?: string;

  constructor(private readonly api: API) {}

  private project(code: string) {
    if (this.snapshot && this.projectId) {
      if (code !== this.source) {
        const next = this.snapshot.update({
          fileSystem: createFileSystemLayer([[file, code]]),
          ensurePrograms: [this.projectId],
        });
        const previous = this.snapshot;
        this.snapshot = next;
        this.source = code;
        previous.dispose();
      }
    } else {
      const snapshot = this.api.createSnapshot({
        fileSystem: createFileSystemWithLib([[file, code]]),
        createPrograms: [{
          rootFiles: [file],
          compilerOptions: {
            ...compilerOptions,
            strict: true,
            skipLibCheck: true,
            lib: ["lib.es2020.d.ts", "lib.webworker.d.ts"],
          },
        }],
        userPreferences: { includeCompletionsForModuleExports: false },
      });
      this.projectId = snapshot.operation.createdPrograms[0].id;
      this.snapshot = snapshot;
      this.source = code;
    }
    const project = this.snapshot.getProject(this.projectId);
    if (!project) throw new Error("Could not open the TypeScript project.");
    return project;
  }

  request({ kind, code, position = code.length, label }: WasmRequest): WasmResponse {
    if (kind === "transpile") {
      const result = this.api.transpileModule(code, {
        compilerOptions: { ...compilerOptions, sourceMap: true, inlineSources: true },
        fileName: file,
        reportDiagnostics: true,
      });
      const errors = (result.diagnostics ?? []).map(diagnostic => {
        const { line, column, message } = toDiagnostic(diagnostic);
        return diagnostic.startPosition ? `Line ${line}:${column} - ${message}` : message;
      });
      return { success: errors.length === 0, code: result.outputText, sourceMap: result.sourceMapText, errors };
    }

    const { program, languageService, checker } = this.project(code);
    if (kind === "diagnose") {
      return {
        diagnostics: [
          ...program.getSyntacticDiagnostics(file),
          ...program.getSemanticDiagnostics(file),
        ].map(toDiagnostic),
      };
    }

    if (kind === "completionDetails") {
      const result = languageService.getCompletionsAtPosition(file, position, { includeSymbol: true });
      const entry = result?.entries.find(entry => entry.name === label);
      if (!entry?.symbol) return { details: entry?.detail ?? "" };
      const type = checker.typeToString(checker.getTypeOfSymbol(entry.symbol));
      const documentation = entry.symbol.getDocumentationComment(checker);
      return { details: [entry.detail ?? `${entry.name}: ${type}`, documentation].filter(Boolean).join("\n\n") };
    }

    const result = languageService.getCompletionsAtPosition(file, position);
    if (!result) return { completions: null };
    const prefix = code.slice(0, position).match(/[$\w]*$/)?.[0] ?? "";
    const from = position - prefix.length;
    const options: TypeCompletion[] = result.entries
      .filter(entry => entry.kind !== CompletionItemKind.Snippet)
      .map(entry => {
        const insertText = entry.insertText ?? entry.name;
        // The reactor returns bracket access text without its LSP text-edit range.
        let start = from;
        if (insertText.startsWith("?.[") && code.slice(from - 2, from) === "?.") start -= 2;
        if (insertText.startsWith("[") && code[from - 1] === "." && code[from - 2] !== "?") start--;
        return {
          label: entry.name,
          insertText,
          sortText: entry.sortText ?? entry.name,
          type: completionTypes[entry.kind ?? CompletionItemKind.Variable] ?? "variable",
          replacement: start === from ? undefined : { start, length: position - start },
        };
      });
    return { completions: { from, to: position, options } };
  }
}

export async function loadWasmCompiler(): Promise<WasmCompiler> {
  const response = await fetch(`/typescript/${version}/tsc.wasm`, {
    cache: "force-cache",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Compiler download failed (HTTP ${response.status}).`);
  const compiled = response.headers.get("Content-Type") === "application/wasm" && WebAssembly.compileStreaming
    ? await WebAssembly.compileStreaming(response)
    : await WebAssembly.compile(await response.arrayBuffer());
  const instance = await instantiateWasm(compiled);
  return new WasmCompiler(new API({ transport: new WasmTransport({ instance, cwd: "/" }) }));
}
