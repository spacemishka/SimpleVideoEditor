# Implementation Plan: Undo/Redo & Clip Properties (Rotation/Volume)

This plan details how we will introduce Undo/Redo state management and basic clip property controls (Rotation and Volume adjustment) to the editor, from the React timeline state down to the FFmpeg rendering pipeline.

---

## User Review Required

> [!NOTE]
> *   **History Scope**: The Undo/Redo stack will track edits to the timeline structure (`videoClips`, `audioClips`) and subtitles. It will not track temporary cosmetic settings like player volume, zoom level, or panel tab selections.
> *   **Rotation Handling**: High-resolution source rendering will utilize FFmpeg's `transpose` filter. Since rotating a video changes its aspect ratio (e.g., from 16:9 to 9:16), the final export will dynamically scale and center clips to prevent squishing or clipping.

---

## Open Questions

- *Do we want to allow speed adjustments (e.g. 0.5x, 2.0x) in this phase, or stick to Rotation and Volume?*
  - **Proposed Action**: Let's stick to Rotation and Volume first to ensure robust FFmpeg rendering before adding speed/framerate scaling.

---

## Proposed Changes

### Component: Frontend

#### [MODIFY] [App.tsx](file:///d:/Projekte/SimpleVideoEditor/src/App.tsx)
*   **State History Stack**: Implement an Undo/Redo stack tracking:
    ```typescript
    interface HistoryState {
      videoClips: VideoClip[];
      audioClips: AudioClip[];
      subtitles: SubtitleSegment[];
    }
    ```
*   **Keyboard Shortcuts**: Bind `Ctrl+Z` (Undo) and `Ctrl+Y` / `Ctrl+Shift+Z` (Redo) listeners on the document root.
*   **Clip Selection**: Pass the currently selected clip object down to the Sidebar for configuration.

#### [MODIFY] [VideoPlayer.tsx](file:///d:/Projekte/SimpleVideoEditor/src/components/VideoPlayer.tsx)
*   **Visual Preview Transformations**: Apply CSS transforms matching the active clip's rotation:
    ```typescript
    style={{
      transform: `rotate(${activeClip.rotation || 0}deg)`,
      transformOrigin: 'center center',
      objectFit: 'contain'
    }}
    ```

#### [MODIFY] [SubtitlePanel.tsx](file:///d:/Projekte/SimpleVideoEditor/src/components/SubtitlePanel.tsx)
*   **Clip Properties Tab**: Add a new tab in the panel sidebar called **"Clip Properties"** (visible when a video or audio clip is selected) to configure:
    *   **Rotation**: 0°, 90° CW, 180°, 270° CW.
    *   **Volume**: 0% to 200%.
    *   **Trimming Details**: Precise start time, end time, and timeline position numeric boxes.

---

### Component: Backend

#### [MODIFY] [backend/services/video_engine.py](file:///d:/Projekte/SimpleVideoEditor/backend/services/video_engine.py)
*   Update the rendering pipeline (`VideoEngine.render`) to respect per-clip properties.
*   Incorporate `-vf` filters dynamically for each video stream segment:
    *   0°: No change.
    *   90° CW: `transpose=1`.
    *   180°: `transpose=2,transpose=2` or `hflip,vflip`.
    *   270° CW: `transpose=2` (90° CCW).
*   Adjust the audio render command to apply volume filters (e.g. `volume=1.5`) matching the clip settings.

#### [MODIFY] [backend/main.py](file:///d:/Projekte/SimpleVideoEditor/backend/main.py)
*   Extend the `/api/render` payload schema to include clip rotation and volume attributes:
    ```json
    {
      "video_clips": [{"source_file": "...", "start_time": 0.0, "end_time": 10.0, "rotation": 90}],
      "audio_clips": [{"source_file": "...", "start_time": 0.0, "end_time": 10.0, "volume": 1.5}]
    }
    ```

---

## Verification Plan

### Automated Tests
- Run `npm run build` to verify TypeScript compile safety.

### Manual Verification
1.  **Undo/Redo Stack**:
    *   Import a video clip, split it, and hit `Ctrl+Z` to undo the split.
    *   Press `Ctrl+Y` to redo the split. Verify the timeline track splits again.
2.  **Clip Property Editor**:
    *   Select a clip on the timeline, navigate to the Properties tab, and change rotation to 90°.
    *   Verify the player preview updates instantly and shows the video rotated.
3.  **Render & Export Check**:
    *   Export a project containing a rotated video clip.
    *   Open the output file and check that it is correctly rotated in a third-party player.
