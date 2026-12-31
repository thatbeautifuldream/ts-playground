/// <reference lib="webworker" />

import type { TypeCompletions } from "./completions";
import type { CodeDiagnostic } from "./diagnostics";
import type { WasmCompiler } from "./ts-wasm";

export interface TranspileRequest {
  id: number;
  kind: "transpile" | "format" | "diagnose" | "complete" | "completionDetails";
  code: string;
  position?: number;
  label?: string;
}

export interface TranspileResponse {
  id: number;
  kind: "transpile" | "format" | "diagnose" | "complete" | "completionDetails";
  success: boolean;
  code: string;
  errors: string[];
  diagnostics?: CodeDiagnostic[];
  sourceMap?: string;
  completions?: TypeCompletions | null;
  details?: string;
}

type CompilerResult = Omit<TranspileResponse, "id" | "kind">;
let wasmCompiler: Promise<WasmCompiler | undefined> | undefined;

function getWasmCompiler() {
  wasmCompiler ??= import("./ts-wasm")
    .then(({ loadWasmCompiler }) => loadWasmCompiler())
    .catch(error => {
      console.warn("TypeScript WASM could not start. Using the JavaScript compiler.", error);
      return undefined;
    });
  return wasmCompiler;
}

async function handleRequest(request: TranspileRequest): Promise<CompilerResult> {
  const { code, kind, position = code.length, label = "" } = request;
  if (kind === "format") {
    const { format } = await import("./ts-legacy");
    return format(code);
  }

  const compiler = await getWasmCompiler();
  const result = { success: true, code, errors: [] };
  if (compiler) return { ...result, ...compiler.request({ ...request, kind }) };

  if (kind === "transpile") {
    const { transpile } = await import("./ts-legacy");
    return transpile(code);
  }
  const { diagnose, complete, completionDetails } = await import("./type-service");
  if (kind === "diagnose") return { ...result, diagnostics: await diagnose(code) };
  if (kind === "complete") return { ...result, completions: await complete(code, position) };
  return { ...result, details: await completionDetails(code, position, label) };
}

self.onmessage = async (event: MessageEvent<TranspileRequest>) => {
  const { id, kind, code } = event.data;
  try {
    const result = await handleRequest(event.data);
    self.postMessage({ id, kind, ...result } satisfies TranspileResponse);
  } catch (error) {
    self.postMessage({ id, kind, code, success: false, errors: [String(error)] } satisfies TranspileResponse);
  }
};

self.postMessage({ type: "ready" });
