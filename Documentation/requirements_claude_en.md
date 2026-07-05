# Requirements: Lean, Fast Video Editor

## 1. Product Vision

A lightweight, high-performance video editor for content creators that focuses on the essentials: fast cutting, automatic subtitles, and export in social-media-optimized formats. No feature overload — the focus is on speed and ease of use.

## 2. Target Audience

- Content creators for YouTube and Instagram
- Users who want to produce quickly without needing complex NLE software (e.g., Premiere, DaVinci Resolve)
- Solo creators / small teams without dedicated editors

## 3. Non-Functional Requirements (apply to all versions)

| Requirement | Description |
|---|---|
| Performance | Fast load times, smooth timeline even with longer clips (goal: no stuttering with standard HD/4K material) |
| Leanness | Minimal feature scope in v1, no unnecessary UI elements or background processes |
| Resource efficiency | Low RAM/CPU usage compared to classic NLEs |
| Usability | Intuitive UI, short learning curve, few clicks for standard tasks |
| Stability | No data loss on crash (autosave/recovery) |

## 4. Functional Requirements – Version 1 (MVP)

### 4.1 Video and Audio Editing
- Import of common video and audio formats (e.g., MP4, MOV, MP3, WAV)
- Timeline with at least one video track and one audio track
- Basic editing functions:
  - Trim clip (shorten start/end)
  - Split clip
  - Delete clip
  - Move/reorder clips on the timeline
- Separation of a clip's video and audio track (e.g., to edit or remove sound separately)
- Volume control per audio track/clip
- Real-time preview (preview player)

### 4.2 Automatic Subtitles
- Automatic speech recognition (speech-to-text) to generate subtitles
- Subtitles are displayed as an editable text layer on the timeline
- Manual correction of automatically recognized text is possible
- Timing adjustment (start/end) of individual subtitle segments
- Basic subtitle styling (font, size, color, position) — no extensive design system needed
- Speech recognition runs **locally** (no cloud dependency, no transmission of user data to external services)
- Supported languages in v1: **German and English**
- Use of the available GPU to accelerate speech recognition wherever technically possible (see section 6, "Technical Constraints")

### 4.3 Export / Formats
- Export formats/presets for:
  - **YouTube**: 16:9, standard resolutions (e.g., 1080p, optionally 4K)
  - **Instagram**:
    - Feed (1:1 or 4:5)
    - Stories/Reels (9:16)
- Selection of the target format before or during export (presets, no manual resolution/codec setup needed)
- Export as MP4 (H.264) as the default codec

## 5. Out of Scope for Version 1 (deliberately excluded)

- **Templates** (pre-built cut/design templates) → planned for a later version
- Multi-track editing beyond a single video/audio track pair (only 1 video + 1 audio in v1, unless decided otherwise)
- Advanced color correction/color grading
- Transitions/effects (transitions, filters)
- Motion graphics/animations
- Multilingual automatic subtitle recognition (only one language pair in v1)
- Collaboration features (multi-user editing)
- Cloud sync / cloud rendering

## 6. Technical Constraints

- **Reference hardware**: Development/test system has an NVIDIA RTX 3070 Ti
- **Target platforms**: Desktop application for **Windows 11** and **Linux** (macOS is not planned for v1)
- **Note on GPU acceleration**: CUDA support must be ensured on both target platforms (NVIDIA drivers on Linux may need to be verified depending on distribution)
- **GPU usage**: Wherever technically feasible, the GPU should be used to offload the CPU — particularly for:
  - Speech-to-text inference (local model, e.g., Whisper-based with CUDA support)
  - Video decoding/encoding (hardware acceleration, e.g., NVENC/NVDEC), if available
  - Rendering/preview playback
- **Fallback**: If a GPU is missing or incompatible, a CPU fallback should be possible (performance degradation acceptable, functionality must be preserved)
- **Local processing**: Speech-to-text must be fully operable offline/locally; no internet connection required for this feature

### 6.1 Recommended Speech-to-Text Model

**Model**: Whisper **Large-v3-Turbo**, run via **faster-whisper** (CTranslate2 backend with native CUDA support)

Rationale:
- **Multilingual**: covers German and English simultaneously (unlike many distil variants, which primarily support English only)
- **VRAM requirement**: approx. 6 GB in FP16; with int8 quantization (faster-whisper) only approx. 1.5–3 GB → fits comfortably within the 8 GB VRAM of the RTX 3070 Ti and leaves headroom for parallel GPU use (e.g., video encoding/decoding)
- **Speed**: 6–8× faster than the full Large-v3 (decoder reduced from 32 to 4 layers, encoder identical)
- **Accuracy**: only 0.3–0.7 percentage points higher word error rate (WER) compared to Large-v3 — a good trade-off between speed and quality for subtitles
- **License**: MIT, fully operable locally without cloud dependency

**Technical parameters**:
- Library: `faster-whisper`
- Quantization: `int8` or `int8_float16` (balance of speed and VRAM efficiency)
- Optional/to evaluate: German fine-tuned variant (e.g., `primeline/whisper-large-v3-turbo-german`) for potentially higher accuracy on German-only content

**Fallback**: If accuracy is insufficient (e.g., heavily noisy audio material), the full `large-v3` model can be offered as an alternative (approx. 3 GB VRAM in int8, but slower than Turbo)

## 7. Outlook for Later Versions (not part of v1, for orientation only)

- Templates for faster creation of recurring formats
- Additional platform presets (e.g., TikTok, LinkedIn)
- Advanced audio editing (noise reduction, EQ)
- Effects, transitions, text animations
- Multilingual subtitles / translation

## 8. Open Questions (to be clarified before implementation starts)

- ~~Which speech-to-text engine/API will be used for automatic subtitle generation (local vs. cloud service)?~~ → **Resolved: local, see section 6**
- ~~Which language(s) must be supported in v1?~~ → **Resolved: German and English**
- ~~Specific choice of speech-to-text model~~ → **Resolved: Whisper Large-v3-Turbo via faster-whisper, see section 6**
- ~~Target platforms for the app itself (Desktop: Windows/Mac/Linux? Web app?)~~ → **Resolved: Windows 11 and Linux (see section 6)**
- Maximum supported resolution/file size in v1?
- Licensing model (free, freemium, one-time purchase, subscription)?

---
*Status: Draft — serves as preparation/discussion basis for further requirements definition.*
