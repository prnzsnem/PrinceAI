# PrinceAI — v0.1

A private, local-first web workspace for Ollama on Apple Silicon. No API key, npm dependencies, or cloud service needed. Requires Node 20+; your Mac already has Node installed.

## Start on your Mac
1. Extract the ZIP and open Terminal in the extracted PrinceAI folder.
2. Verify Ollama is running: `ollama list`. If it is not running, use `ollama serve` in a separate Terminal tab (do not start another server if one is already running).
3. Run `npm start`.
4. Open http://localhost:3000 (the browser and Ollama must run on the same Mac).
5. Select qwen3:8b, qwen2.5-coder:7b, deepseek-r1:8b, or llama3.2:3b. All models are discovered from Ollama dynamically. No model downloads are performed.
6. Press Ctrl+C in Terminal when finished.

Optional: `PORT=3001 npm start` if port 3000 is occupied. If Ollama is on a different local port, use `OLLAMA_PORT=11435 npm start`.

## Included
- Stream chat replies with Stop and Regenerate.
- List available models and switch models.
- Model reasoning display when Ollama sends a separate thinking field.
- Searchable browser-local chat history, deletion, Markdown export and copy.
- Safely rendered basic Markdown, fenced code and lists.
- Light/dark theme, temperature, context, system instructions.
- Responsive green-themed interface and local-only Node proxy.

## Notes
- This first release is deliberately standalone Node + browser JavaScript, rather than Angular/Laravel. It is easy to run and can be migrated to those frameworks later. No installation with npm is required.
- Chat history/settings are in the browser's localStorage, tied to the address and browser profile; export important conversations. Clearing browser site data deletes history. History includes model responses and may contain sensitive text.
- The proxy binds only to loopback, refuses unexpected origins/hosts, and does not expose file operations. It is not intended for public hosting or multi-user use.
- Context length defaults to 4096 to limit memory pressure on your 16 GB Mac. Very long conversations may be truncated by Ollama.
- Chat with text-only models is supported. Image/video/music studios, file uploads, persistent server-side history and GGUF imports from the UI have not been implemented yet.
- GGUF template support depends on the model's import configuration in Ollama; if a model produces strange output, verify it works in `ollama run MODEL`.
- Both the UI and Ollama stay local. First-party code has no external resources.
- Run `npm test` to execute the proxy integration tests (using a mocked Ollama server).

## Layout
`server.mjs` local HTTP proxy; `public/` interface; `test/` integration tests.
