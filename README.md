# PrinceAI — v0.3

A private, local-first web workspace for Ollama on Apple Silicon. No API key, npm dependencies, or cloud service needed. Requires Node 20+; your Mac already has Node installed.

## Start on your Mac
1. Extract the ZIP and open Terminal in the extracted PrinceAI folder.
2. Verify Ollama is running: `ollama list`. If it is not running, use `ollama serve` in a separate Terminal tab (do not start another server if one is already running).
3. Run `npm start`.
4. Open http://localhost:3000 (the browser and Ollama must run on the same Mac).
5. Auto mode is enabled by default. PrinceAI selects a local model for each message. You may select any installed model manually from the dropdown. All models are discovered from Ollama dynamically. No model downloads are performed.
6. Press Ctrl+C in Terminal when finished.

Optional: `PORT=3001 npm start` if port 3000 is occupied. If Ollama is on a different local port, use `OLLAMA_PORT=11435 npm start`.

## Included
- Stream chat replies with Stop and Regenerate.
- Auto routing by task, with manual model override. The selected model and routing category appear above each response.
- Search installed models by name, family or quantization, switch models and remove them with confirmation.
- Model reasoning display when Ollama sends a separate thinking field.
- Searchable browser-local chat history, deletion, Markdown export and copy.
- Safely rendered basic Markdown, fenced code and lists.
- Light/dark theme, temperature, context, system instructions.
- Responsive green-themed interface and local-only Node proxy.

## Model management and GGUF import
Open **Installed models → Import GGUF**, select a trusted single-file GGUF (up to 64 GiB), choose an unused lowercase name such as `local-chat:q4` and click **Import into Ollama**. Keep the tab open. PrinceAI hashes a temporary local copy, uploads it to local Ollama and requests model creation. Allow disk space for both copies. Temporary files are cleaned up after the request. Ollama validates model compatibility. Choose **Use model** to chat.

**Remove** deletes the selected model from Ollama for all apps. It leaves your original GGUF and browser chat history intact.

## Planned
- Document uploads and knowledge bases
- AI image generation studio
- AI video generation studio
- Voice conversations
- Music and sound generation
- Desktop application

## Automatic model routing
- Programming and technical implementation: Qwen Coder.
- Math, complex reasoning and planning: DeepSeek R1.
- Short greetings and explicit quick answers: Llama 3.2 3B.
- Writing, translation, general questions: Qwen 3.
- The router uses local rules and recent user context. It is fast and does not load a separate AI model, but it may misclassify ambiguous requests; manually select a model if needed.
- PrinceAI caches the Ollama inventory for five minutes, refreshing immediately from the Refresh button. The selected model is announced before Ollama loads it; the response shows elapsed loading time. A missing model invalidates the cache for the next request. If a preferred family is missing, an available local chat model is selected instead. No cloud or embedding model is automatically selected.
- Previous conversations and settings are retained on upgrade at the same local URL. Auto is enabled once on upgrading, then your manual preference is remembered.

## Performance
The model decision is a lightweight local rule lookup, not a model inference. Ollama keeps a recently used model warm for five minutes when memory permits. Switching to another model or loading weights from a slow USB drive can still take time; activity status distinguishes the loading/first-token wait from reasoning and generation. To avoid memory pressure, continue to use only one chat request at a time.

## Notes
- This first release is deliberately standalone Node + browser JavaScript, rather than Angular/Laravel. It is easy to run and can be migrated to those frameworks later. No installation with npm is required.
- Chat history/settings are in the browser's localStorage, tied to the address and browser profile; export important conversations. Clearing browser site data deletes history. History includes model responses and may contain sensitive text.
- The proxy binds only to loopback, refuses unexpected origins/hosts, and does not expose file operations. It is not intended for public hosting or multi-user use.
- Context length defaults to 4096 to limit memory pressure on your 16 GB Mac. Very long conversations may be truncated by Ollama.
- Chat with text-only models is supported.
- GGUF template support depends on the model's import configuration in Ollama; if a model produces strange output, verify it works in `ollama run MODEL`.
- Both the UI and Ollama stay local. First-party code has no external resources.
- Run `npm test` to execute the proxy integration tests (using a mocked Ollama server).

## Layout
`server.mjs` local HTTP proxy; `router.mjs` portable local router; `public/` interface; `test/` integration tests.
