# PrinceAI — v0.4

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
- List available models and switch models.
- Model reasoning display when Ollama sends a separate thinking field.
- Searchable browser-local chat history, deletion, Markdown export and copy.
- Safely rendered basic Markdown, fenced code and lists.
- Light/dark theme, temperature, context, system instructions.
- Responsive green-themed interface and local-only Node proxy.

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
- Chat supports text-only Ollama models. The separate Studio integrates optional local engines; image/video content is not fed directly into text-only chat. Server-side conversation history is not implemented; documents and generated media are persisted locally.
- GGUF template support depends on the model's import configuration in Ollama; if a model produces strange output, verify it works in `ollama run MODEL`.
- Both the UI and Ollama stay local. First-party code has no external resources.
- Run `npm test` to execute the proxy integration tests (using a mocked Ollama server).

## Layout
`server.mjs` local HTTP proxy; `router.mjs` portable local router; `public/` interface; `test/` integration tests.

## Studio v0.4

Open http://localhost:3000/studio.html or click **Studio & model manager** from chat. Models are not bundled. Install only the engines you need; the Mac's 16 GB memory is shared. Avoid running multiple heavy tasks at once.
Data is stored at `~/.princeai` by default. Use `PRINCE_DATA="/Volumes/YourSSD/PrinceAI-data" npm start` to relocate the server-side documents and media (ensure the SSD is mounted first). Ollama model storage is configured separately. Chat history remains browser-local.

### Advanced model manager
List installed/running models, unload, import a single GGUF by absolute path, download, or remove a model. Model actions run as cancellable jobs with command logs. The Ollama command must be available in the Node server's PATH. The GGUF import uses a temporary symlink/Modelfile, and Ollama may copy the weights into its own storage. Original GGUFs are not deleted. Removal requires confirmation. Downloading needs internet.

### Knowledge library
Upload text, Markdown, CSV, JSON, log, HTML, PDF, DOCX or RTF. PDF text extraction requires `brew install poppler`; DOCX/RTF require macOS textutil. Scanned PDFs need OCR beforehand. Limit: 12 MB / one million extracted characters. Use **Documents** checkbox in chat to retrieve the three best matching excerpts from uploaded files, with source names/offsets shown above the answer. This release uses lexical matching, not semantic/vector embeddings; a weak match may miss important material. Treat document text as untrusted reference data. Delete documents in Studio.

### ComfyUI image and video
Install the Apple Silicon version of [ComfyUI](https://www.comfy.org/) or use the manual instructions in [ComfyUI's docs](https://docs.comfy.org/installation/system_requirements). Start it on localhost:8188. Optionally set `COMFY_PORT=8189 npm start`.
- Image: put an SD 1.5 or SDXL checkpoint in ComfyUI/models/checkpoints, choose it in the Studio and start with 512x512. The built-in workflow uses standard SD nodes; FLUX and other architectures require a compatible API workflow.
- Video: create/open a supported short video workflow (e.g. Wan 2.1 1.3B) in ComfyUI, install its diffusion model, text encoders and VAE, test it there, then File → Export Workflow (API). Upload the JSON into PrinceAI, select the positive prompt node and its text input, enter your own prompt, and Generate. Image also accepts custom API workflows.
- Use trusted local workflows only, avoid cloud/provider nodes and unknown custom nodes. A workflow may use different node names and additional input files; configure those in ComfyUI. Progress is polled until completion while the studio is open. Cancel a running video from ComfyUI itself. Opened outputs up to 200 MB are copied into PrinceAI's media folder. Job handles live in server memory; ComfyUI retains its originals.

### Voice
```bash
brew install whisper.cpp ffmpeg
mkdir -p ~/AI/Whisper
curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin -o ~/AI/Whisper/ggml-small.bin
PRINCE_WHISPER_MODEL="$HOME/AI/Whisper/ggml-small.bin" npm start
```
Voice Studio accepts recorded microphone or audio/video file, converts to WAV and transcribes via whisper-cli. Select English, Nepali, Hindi or auto. In chat, use the microphone icon, stop recording, review the transcription, then Send. Click Listen on a chat answer for an offline installed macOS `say` voice (FFmpeg converts it to WAV). This is turn-based, not a real-time full-duplex call. Microphone permission needed. The server must be launched with the environment variable above. 

### Music and sound
Separate environments recommended because AudioCraft dependencies are restrictive. Music:
```bash
brew install uv ffmpeg
uv venv --python 3.12 ~/.venvs/prince-music
uv pip install --python ~/.venvs/prince-music/bin/python torch transformers scipy sentencepiece accelerate
PRINCE_AUDIO_PYTHON="$HOME/.venvs/prince-music/bin/python" npm start
```
Sound effects (optional, compatibility dependent):
```bash
uv venv --python 3.9 ~/.venvs/prince-sound
uv pip install --python ~/.venvs/prince-sound/bin/python audiocraft soundfile
PRINCE_SOUND_PYTHON="$HOME/.venvs/prince-sound/bin/python" PRINCE_AUDIO_PYTHON="$HOME/.venvs/prince-music/bin/python" npm start
```
Set all desired variables on the same npm start command. Music uses MusicGen Small through Transformers; sound uses AudioGen Medium via AudioCraft. First run downloads model weights through Hugging Face; offline repeated generation once cached. Uses CPU for compatibility, may be slow or fail if memory/dependency support is insufficient. Both model weights have non-commercial usage restrictions; don't assume monetised-video rights. Start with 3–5 second original prompts. Never use protected song or recording prompts.

### Desktop app
Run `xcode-select --install` if Swift/Xcode CLI tools are absent. From PrinceAI root:
```bash
./desktop/build-macos.sh
npm start
```
Then, in another Terminal, `open desktop/PrinceAI.app`. This builds an ad-hoc-signed Swift WebKit wrapper for local port 3000, not a notarized distribution or a self-contained server. Keep the local server running; browser and app history are in separate WebKit/browser profiles. The app is built on your Mac; Linux cannot compile or verify it. If the OS prompts for microphone permission, grant it only if you want to record. Browser downloads may be more convenient than the wrapper.
