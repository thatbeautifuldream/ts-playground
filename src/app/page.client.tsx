"use client";

import { EditingKeys } from "@/components/repl/editing-keys";
import { indentMore } from "@codemirror/commands";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { Terminal } from "@/components/repl/terminal";
import { Editor } from "@/components/repl/editor";
import { SnippetsMenu } from "@/components/repl/snippets-menu";
import { Header, SharePopover } from "@/components/ui/header";
import { Button } from "@/components/ui/button";
import { TouchTarget } from "@/components/ui/touch-target";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { useSandbox } from "@/hooks/use-sandbox";
import { useMediaQuery } from "@/hooks/use-media-query";
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import { formatTypeScript } from "@/lib/transpile-ts";
import { useReplStore } from "@/stores/repl-store";
import { cn } from "@/lib/utils";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHotkeys } from "@tanstack/react-hotkeys";
import type { EditorView } from "@codemirror/view";
import type { ImperativePanelHandle } from "react-resizable-panels";


type MobileView = "editor" | "console";

export function PageClient() {
  const code = useReplStore((s) => s.code);
  const setCode = useReplStore((s) => s.setCode);
  const running = useReplStore((s) => s.execution.status === "running");
  const { resolvedTheme, setTheme } = useTheme();

  const snapshotNotice = useReplStore((s) => s.snapshotNotice);
  const setSnapshotNotice = useReplStore((s) => s.setSnapshotNotice);
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const [keysOpen, setKeysOpen] = useState(false);
  const [mobileView, setMobileViewState] = useState<MobileView>("editor");
  const [terminalOpen, setTerminalOpen] = useState(true);
  const terminalPanelRef = useRef<ImperativePanelHandle>(null);
  const terminalRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<EditorView | null>(null);
  const editorScroll = useRef(0);
  const setMobileView = useCallback((next: MobileView, restoreScroll = true) => {
    if (mobileView === "editor" && next === "console") editorScroll.current = editorRef.current?.scrollDOM.scrollTop ?? 0;
    setMobileViewState(next);
    if (next === "editor" && restoreScroll) requestAnimationFrame(() => {
      const view = editorRef.current;
      view?.requestMeasure({ read: () => editorScroll.current, write: (top) => { view.scrollDOM.scrollTop = top; } });
    });
  }, [mobileView]);
  const jumpTo = (line: number, column = 1) => {
    setMobileView("editor", false);
    requestAnimationFrame(() => {
      const view = editorRef.current;
      if (!view) return;
      const target = view.state.doc.line(Math.min(line, view.state.doc.lines));
      view.dispatch({ selection: { anchor: Math.min(target.to, target.from + column - 1) }, scrollIntoView: true });
      view.focus();
    });
  };
  const workspaceRef = useRef<HTMLElement>(null);
  useVisualViewport(workspaceRef);
  const insertKey = (key: string) => {
    const view = editorRef.current;
    if (!view) return;
    if (key === "Tab") { indentMore(view); view.focus(); return; }
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, to);
    const pair = key.length === 2;
    const insert = pair ? key[0] + selected + key[1] : key;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + 1, head: pair ? from + 1 + selected.length : from + 1 }, scrollIntoView: true });
    view.focus();
  };

  const toggleTerminal = () => {
    const opening = isMobile ? mobileView !== "console" : !terminalOpen;
    if (isMobile) {
      setMobileView(opening ? "console" : "editor");
    } else if (opening) {
      terminalPanelRef.current?.expand();
    } else {
      terminalPanelRef.current?.collapse();
    }
    requestAnimationFrame(() => {
      if (opening) terminalRef.current?.focus();
      else workspaceRef.current?.querySelector<HTMLElement>(".cm-content")?.focus();
    });
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    const encoded = url.searchParams.get("code");
    if (encoded === null) return;
    const loaded = decompressFromEncodedURIComponent(encoded);
    if (loaded === null || (loaded === "" && encoded !== compressToEncodedURIComponent(""))) {
      setSnapshotNotice("This snapshot link is invalid. Your local draft is unchanged.");
    } else {
      useReplStore.getState().replaceCode(loaded);
      setSnapshotNotice("Snapshot opened. Your previous draft is in Recent snippets.");
    }
    // Once imported, edits belong to the local draft; refresh must not reload an old snapshot.
    url.searchParams.delete("code");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [setSnapshotNotice]);

  const { run, stop } = useSandbox();

  const runCode = useCallback(() => {
    if (running) { stop(); return; }
    run(code);
    if (isMobile) {
      setMobileView("console");
    } else {
      terminalPanelRef.current?.expand();
    }
  }, [code, run, stop, running, isMobile, setMobileView]);

  const handleFormat = useCallback(async () => {
    const result = await formatTypeScript(code);
    if (useReplStore.getState().code !== code) return;
    if (!result.success) {
      useReplStore.getState().pushLog({ type: "error", message: result.errors.join("\n") || "Could not format this snippet." });
      return;
    }
    if (result.code !== code) {
      setCode(result.code);
    }
  }, [code, setCode]);

  useHotkeys(
    [
      { hotkey: "Alt+Enter", callback: runCode, options: { meta: { name: "Run / Stop" } } },
      { hotkey: "Control+S", callback: handleFormat, options: { meta: { name: "Format code" } } },
      { hotkey: "Meta+S", callback: handleFormat, options: { meta: { name: "Format code" } } },
      { hotkey: "Control+`", callback: toggleTerminal, options: { meta: { name: "Toggle console" } } },
      { hotkey: "Meta+J", callback: toggleTerminal, options: { meta: { name: "Toggle console" } } },
    ],
    { ignoreInputs: false, capture: true, preventDefault: true, requireReset: true }
  );

  const getShareUrl = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("code", compressToEncodedURIComponent(code));
    return url.toString();
  }, [code]);

  const toggleTheme = () => setTheme(resolvedTheme === "light" ? "dark" : "light");
  const editorTheme = resolvedTheme === "light" ? "light" : "dark";

  return (
    <main ref={workspaceRef} className="isolate h-dvh pt-[env(safe-area-inset-top)] bg-background text-foreground overflow-hidden flex flex-col">
      {snapshotNotice && <div role="status" className="flex shrink-0 items-center justify-between gap-3 border-b border-rule px-3 py-2 text-base text-muted-foreground sm:text-sm"><p>{snapshotNotice}</p><Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setSnapshotNotice("")}>Dismiss</Button></div>}
      {isMobile ? (
        <>
          <MobileToolbar
            mobileView={mobileView}
            setMobileView={setMobileView}
            keysOpen={keysOpen}
            onToggleKeys={() => { setKeysOpen(value => !value); setMobileView("editor"); }}
            onRun={runCode}
            running={running}
            getShareUrl={getShareUrl}
            onFormat={handleFormat}
            onThemeToggle={toggleTheme}
          />
          <div className="flex-1 min-h-0 flex flex-col">
            <div
              className={cn(
                "flex-1 min-h-0 flex flex-col",
                mobileView !== "editor" && "hidden"
              )}
            >
              <div className="min-h-0 flex-1">
              <Editor
                onCreateEditor={(view) => { editorRef.current = view; }}
                value={code}
                onChange={(v) => setCode(v)}
                theme={editorTheme}
              />
              </div>
              {keysOpen && <EditingKeys onInsert={insertKey} />}
            </div>
            <div
              className={cn(
                "flex-1 min-h-0",
                mobileView === "console" ? "block" : "hidden"
              )}
            >
              <Terminal ref={terminalRef} onNavigate={jumpTo} />
            </div>
          </div>
        </>
      ) : (
        <>
          <Header
            onRun={runCode}
            running={running}
            onThemeToggle={toggleTheme}
            getShareUrl={getShareUrl}
            onFormat={handleFormat}
            onTerminalToggle={toggleTerminal}
            terminalOpen={terminalOpen}
          />
          <ResizablePanelGroup direction="vertical" className="flex-1">
            <ResizablePanel defaultSize={75} minSize={30} order={1}>
              <Editor
                onCreateEditor={(view) => { editorRef.current = view; }}
                value={code}
                onChange={(v) => setCode(v)}
                theme={editorTheme}
              />
            </ResizablePanel>

            <ResizableHandle className={terminalOpen ? undefined : "hidden"} />

            <ResizablePanel
              ref={terminalPanelRef}
              defaultSize={25}
              minSize={8}
              maxSize={60}
              order={2}
              collapsible
              collapsedSize={0}
              inert={!terminalOpen}
              aria-hidden={!terminalOpen}
              onCollapse={() => setTerminalOpen(false)}
              onExpand={() => setTerminalOpen(true)}
            >
              <Terminal ref={terminalRef} onNavigate={jumpTo} />
            </ResizablePanel>
          </ResizablePanelGroup>
        </>
      )}

    </main>
  );
}

function MobileToolbar({
  mobileView,
  setMobileView,
  keysOpen,
  onToggleKeys,
  onRun,
  running,
  getShareUrl,
  onFormat,
  onThemeToggle,
}: {
  mobileView: MobileView;
  setMobileView: (v: MobileView) => void;
  keysOpen: boolean;
  onToggleKeys: () => void;
  onRun: () => void;
  running: boolean;
  getShareUrl: () => string;
  onFormat: () => void;
  onThemeToggle: () => void;
}) {
  return (
    <header aria-label="Playground controls" className="flex shrink-0 items-center justify-between border-b border-border bg-background px-1 sm:px-3">
      <div className="flex shrink-0 items-center" role="group" aria-label="Workspace view">
        {(["editor", "console"] as const).map((view) => (
          <button
            key={view}
            type="button"
            onClick={() => setMobileView(view)}
            aria-pressed={mobileView === view}
            aria-controls={view === "console" ? "terminal-panel" : undefined}
            title={view === "console" ? "Toggle console (Ctrl+` / Cmd+J)" : "Show code"}
            className="group flex h-12 min-w-12 shrink-0 items-center justify-center rounded-md text-sm font-medium"
          >
            <span className="rounded-md px-1.5 py-1.5 text-muted-foreground group-hover:text-foreground group-aria-pressed:bg-muted group-aria-pressed:text-foreground">
              {view === "editor" ? "Code" : "Console"}
            </span>
          </button>
        ))}
      </div>
      <div className="flex shrink-0 items-center sm:gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={onToggleKeys} aria-pressed={keysOpen} aria-controls="editing-keys" className="h-12 min-w-12 px-1.5" title="Show editing keys">
          Keys
        </Button>
        <SharePopover getShareUrl={getShareUrl} />
        <SnippetsMenu onFormat={onFormat} onThemeToggle={onThemeToggle} />
        <Button type="button" size="sm" onClick={onRun} className="relative h-8 min-w-12 px-1.5" title="Run (Option/Alt+Enter)" aria-keyshortcuts="Alt+Enter">
          {running ? "Stop" : "Run"}<TouchTarget />
        </Button>
      </div>
    </header>
  );
}
