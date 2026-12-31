# TypeScript Playground

A TypeScript and JavaScript playground with CodeMirror, a console, and shareable URLs.

```sh
pnpm install
pnpm dev
```

Open http://localhost:3000. Use Option/Alt + Enter to run and Cmd/Ctrl + S to format.

The compiler worker uses TypeScript 7.1 WASM for diagnostics, completions, and Run. The versioned binary is served with an immutable HTTP cache policy. The JavaScript compiler handles formatting and provides a fallback if WASM fails to start.

```sh
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```
