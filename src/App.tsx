import React, { useState, useEffect } from 'react';
import { VideoPlayer } from './components/VideoPlayer';
import { Timeline } from './components/Timeline';
import { SubtitlePanel } from './components/SubtitlePanel';
import { FolderOpen, Save, Film, Undo2, Redo2 } from 'lucide-react';

interface VideoClip {
  id: string;
  source_file: string;
  original_path: string;
  video_proxy_url: string;
  start_time: number;
  end_time: number;
  duration: number;
  timeline_start: number;
  timeline_end: number;
  rotation?: number; // 0, 90, 180, 270 degrees
  volume?: number;    // 0.0 to 2.0
  width?: number;
  height?: number;
}

interface AudioClip {
  id: string;
  source_file: string;
  original_path: string;
  audio_proxy_url: string;
  start_time: number;
  end_time: number;
  duration: number;
  timeline_start: number;
  timeline_end: number;
  volume: number;
  waveform: number[];
}

interface WordTimestamp {
  word: string;
  start: number;
  end: number;
  probability: number;
}

interface SubtitleSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  words?: WordTimestamp[];
}

export type CaptionPreset = 'classic' | 'karaoke' | 'boxed' | 'neon' | 'submagic';

interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  verticalPosition: number;
  captionPreset: CaptionPreset;
  highlightColor: string;
}

const BACKEND_URL = 'http://localhost:8000';

interface HistoryState {
  videoClips: VideoClip[];
  audioClips: AudioClip[];
  subtitles: SubtitleSegment[];
}

const App: React.FC = () => {
  // Timeline State
  const [videoClips, setVideoClips] = useState<VideoClip[]>([]);
  const [audioClips, setAudioClips] = useState<AudioClip[]>([]);
  const [subtitles, setSubtitles] = useState<SubtitleSegment[]>([]);
  const [subStyle, setSubStyle] = useState<SubtitleStyle>({
    fontFamily: "'Outfit', sans-serif",
    fontSize: 24,
    color: '#ffffff',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    verticalPosition: 12,
    captionPreset: 'karaoke',
    highlightColor: '#FFE600'
  });

  // Editor States
  const [playhead, setPlayhead] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(15); // Pixels per second
  const [isLinked, setIsLinked] = useState<boolean>(true);
  const [projectPath, setProjectPath] = useState<string>('');

  // Undo / Redo History States
  const [past, setPast] = useState<HistoryState[]>([]);
  const [future, setFuture] = useState<HistoryState[]>([]);

  // Loading States
  const [filePathInput, setFilePathInput] = useState<string>('');
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  // Save previous state to history
  const pushToHistory = (
    currentVideo: VideoClip[],
    currentAudio: AudioClip[],
    currentSubs: SubtitleSegment[]
  ) => {
    setPast(prev => [
      ...prev.slice(-49), // Keep max 50 items
      { videoClips: currentVideo, audioClips: currentAudio, subtitles: currentSubs }
    ]);
    setFuture([]);
  };

  const handleUndo = () => {
    if (past.length === 0) return;
    
    const previous = past[past.length - 1];
    const newPast = past.slice(0, -1);
    
    setFuture(prev => [
      { videoClips, audioClips, subtitles },
      ...prev
    ]);
    setPast(newPast);
    
    setVideoClips(previous.videoClips);
    setAudioClips(previous.audioClips);
    setSubtitles(previous.subtitles);
    setSelectedClipId(null);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    
    const next = future[0];
    const newFuture = future.slice(1);
    
    setPast(prev => [
      ...prev,
      { videoClips, audioClips, subtitles }
    ]);
    setFuture(newFuture);
    
    setVideoClips(next.videoClips);
    setAudioClips(next.audioClips);
    setSubtitles(next.subtitles);
    setSelectedClipId(null);
  };

  // Keyboard listeners for Undo/Redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.ctrlKey && !e.shiftKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          handleUndo();
        } else if (e.key.toLowerCase() === 'y') {
          e.preventDefault();
          handleRedo();
        }
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [past, future, videoClips, audioClips, subtitles]);

  // Compute total timeline duration
  const timelineDuration = Math.max(
    videoClips.reduce((max, c) => Math.max(max, c.timeline_end), 0),
    audioClips.reduce((max, c) => Math.max(max, c.timeline_end), 0),
    0
  );

  // Auto-pause if playhead exceeds timeline duration
  useEffect(() => {
    if (isPlaying && playhead >= timelineDuration && timelineDuration > 0) {
      setIsPlaying(false);
      setPlayhead(timelineDuration);
    }
  }, [playhead, timelineDuration, isPlaying]);

  const importFilePath = async (absolutePath: string) => {
    setIsImporting(true);
    setStatusMessage('Processing media file and generating editing proxies...');

    try {
      const response = await fetch(`${BACKEND_URL}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_path: absolutePath })
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const data = await response.json();
      
      // Save current state to history before editing tracks
      pushToHistory(videoClips, audioClips, subtitles);

      // Add clips at the end of the current timeline
      const currentEnd = timelineDuration;
      const newVideoClipId = `v_${Date.now()}`;
      const newAudioClipId = `a_${Date.now()}`;

      if (data.has_video) {
        const newVideo: VideoClip = {
          id: newVideoClipId,
          source_file: data.original_path,
          original_path: data.original_path,
          video_proxy_url: data.video_proxy_url,
          start_time: 0,
          end_time: data.duration,
          duration: data.duration,
          timeline_start: currentEnd,
          timeline_end: currentEnd + data.duration,
          rotation: 0,
          volume: 1.0,
          width: data.width,
          height: data.height
        };
        setVideoClips(prev => [...prev, newVideo]);
      }

      if (data.has_audio) {
        const newAudio: AudioClip = {
          id: newAudioClipId,
          source_file: data.original_path,
          original_path: data.original_path,
          audio_proxy_url: data.audio_proxy_url,
          start_time: 0,
          end_time: data.duration,
          duration: data.duration,
          timeline_start: currentEnd,
          timeline_end: currentEnd + data.duration,
          volume: 1.0,
          waveform: data.waveform
        };
        setAudioClips(prev => [...prev, newAudio]);
      }

      setStatusMessage('Import completed successfully!');
    } catch (err: any) {
      console.error(err);
      alert(`Import failed: ${err.message}`);
    } finally {
      setIsImporting(false);
    }
  };

  // Import Media File
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    // Special Electron property to get the native absolute path
    const absolutePath = (file as any).path;

    if (!absolutePath || !(absolutePath.includes('\\') || absolutePath.includes('/'))) {
      alert(
        "Browser Sandbox Detected:\n\n" +
        "Standard web browsers cannot provide absolute file paths for local processing.\n\n" +
        "Please paste the FULL path of the file (e.g., D:\\Videos\\myvideo.mp4) in the text box next to the Import button."
      );
      setFilePathInput(file.name);
      return;
    }

    await importFilePath(absolutePath);
  };



  // Split Clip Action
  const handleSplit = () => {
    if (!selectedClipId) return;

    // Save previous state to history
    pushToHistory(videoClips, audioClips, subtitles);

    // Find the selected clip in video or audio tracks
    const vIdx = videoClips.findIndex(c => c.id === selectedClipId);
    const aIdx = audioClips.findIndex(c => c.id === selectedClipId);

    if (vIdx !== -1) {
      const clip = videoClips[vIdx];
      if (playhead <= clip.timeline_start || playhead >= clip.timeline_end) return;

      const splitTimeSec = playhead;
      const sourceSplitPoint = clip.start_time + (splitTimeSec - clip.timeline_start);

      // Create two clips
      const clip1: VideoClip = {
        ...clip,
        id: `${clip.id}_s1`,
        end_time: sourceSplitPoint,
        duration: sourceSplitPoint - clip.start_time,
        timeline_end: splitTimeSec
      };

      const clip2: VideoClip = {
        ...clip,
        id: `${clip.id}_s2`,
        start_time: sourceSplitPoint,
        duration: clip.end_time - sourceSplitPoint,
        timeline_start: splitTimeSec
      };

      const updatedVideoClips = [...videoClips];
      updatedVideoClips.splice(vIdx, 1, clip1, clip2);
      setVideoClips(updatedVideoClips);
      setSelectedClipId(clip2.id);

      // Split corresponding audio clip if linked
      if (isLinked) {
        const matchingAudioIdx = audioClips.findIndex(
          ac => ac.original_path === clip.original_path && 
                Math.abs(ac.timeline_start - clip.timeline_start) < 0.1
        );
        if (matchingAudioIdx !== -1) {
          const audio = audioClips[matchingAudioIdx];
          const audioSplit1: AudioClip = {
            ...audio,
            id: `${audio.id}_s1`,
            end_time: sourceSplitPoint,
            duration: sourceSplitPoint - audio.start_time,
            timeline_end: splitTimeSec
          };
          const audioSplit2: AudioClip = {
            ...audio,
            id: `${audio.id}_s2`,
            start_time: sourceSplitPoint,
            duration: audio.end_time - sourceSplitPoint,
            timeline_start: splitTimeSec
          };
          const updatedAudioClips = [...audioClips];
          updatedAudioClips.splice(matchingAudioIdx, 1, audioSplit1, audioSplit2);
          setAudioClips(updatedAudioClips);
        }
      }
    } else if (aIdx !== -1) {
      const clip = audioClips[aIdx];
      if (playhead <= clip.timeline_start || playhead >= clip.timeline_end) return;

      const splitTimeSec = playhead;
      const sourceSplitPoint = clip.start_time + (splitTimeSec - clip.timeline_start);

      const clip1: AudioClip = {
        ...clip,
        id: `${clip.id}_s1`,
        end_time: sourceSplitPoint,
        duration: sourceSplitPoint - clip.start_time,
        timeline_end: splitTimeSec
      };

      const clip2: AudioClip = {
        ...clip,
        id: `${clip.id}_s2`,
        start_time: sourceSplitPoint,
        duration: clip.end_time - sourceSplitPoint,
        timeline_start: splitTimeSec
      };

      const updatedAudioClips = [...audioClips];
      updatedAudioClips.splice(aIdx, 1, clip1, clip2);
      setAudioClips(updatedAudioClips);
      setSelectedClipId(clip2.id);
    }
  };

  // Ripple Delete Clip Action
  const handleDelete = () => {
    if (!selectedClipId) return;

    // Save previous state to history
    pushToHistory(videoClips, audioClips, subtitles);

    const vIdx = videoClips.findIndex(c => c.id === selectedClipId);
    const aIdx = audioClips.findIndex(c => c.id === selectedClipId);

    if (vIdx !== -1) {
      const targetClip = videoClips[vIdx];
      const duration = targetClip.duration;

      // Filter out deleted clip, shift everything after it to the left
      const nextClips = videoClips
        .filter(c => c.id !== targetClip.id)
        .map(c => {
          if (c.timeline_start >= targetClip.timeline_end) {
            return {
              ...c,
              timeline_start: c.timeline_start - duration,
              timeline_end: c.timeline_end - duration
            };
          }
          return c;
        });
      
      setVideoClips(nextClips);
      setSelectedClipId(null);

      // Ripple delete matching audio track if linked
      if (isLinked) {
        const matchingAudioIdx = audioClips.findIndex(
          ac => ac.original_path === targetClip.original_path && 
                Math.abs(ac.timeline_start - targetClip.timeline_start) < 0.1
        );
        if (matchingAudioIdx !== -1) {
          const targetAudio = audioClips[matchingAudioIdx];
          const nextAudioClips = audioClips
            .filter(ac => ac.id !== targetAudio.id)
            .map(ac => {
              if (ac.timeline_start >= targetAudio.timeline_end) {
                return {
                  ...ac,
                  timeline_start: ac.timeline_start - duration,
                  timeline_end: ac.timeline_end - duration
                };
              }
              return ac;
            });
          setAudioClips(nextAudioClips);
        }
      }
    } else if (aIdx !== -1) {
      const targetClip = audioClips[aIdx];
      const duration = targetClip.duration;

      const nextClips = audioClips
        .filter(c => c.id !== targetClip.id)
        .map(c => {
          if (c.timeline_start >= targetClip.timeline_end) {
            return {
              ...c,
              timeline_start: c.timeline_start - duration,
              timeline_end: c.timeline_end - duration
            };
          }
          return c;
        });

      setAudioClips(nextClips);
      setSelectedClipId(null);
    }

    setPlayhead(0);
  };

  // Generate local Whisper Speech-to-Text Subtitles
  const handleGenerateSubtitles = async (lang: string | null) => {
    if (audioClips.length === 0) return;

    // Use the first audio clip's extracted audio proxy
    const activeAudio = audioClips[0];
    setIsTranscribing(true);
    setStatusMessage('Whisper is parsing audio locally on your RTX 3070 GPU...');

    try {
      const response = await fetch(`${BACKEND_URL}/api/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audio_path: activeAudio.original_path,
          language: lang
        })
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const data = await response.json();
      
      // Save previous state to history before loading subtitles
      pushToHistory(videoClips, audioClips, subtitles);

      setSubtitles(data.segments);
      setStatusMessage('Subtitles generated successfully!');
    } catch (err: any) {
      console.error(err);
      alert(`Whisper transcription failed: ${err.message}`);
    } finally {
      setIsTranscribing(false);
    }
  };

  // Compile Render output (Export)
  const handleExport = async () => {
    if (videoClips.length === 0 && audioClips.length === 0) {
      alert('Timeline is empty. Please import media first.');
      return;
    }

    let outputPath = 'render_output.mp4';
    
    // Check if running in Electron and use native save file picker dialog
    if (typeof window.require !== 'undefined') {
      try {
        const { ipcRenderer } = window.require('electron');
        const result = await ipcRenderer.invoke('show-save-dialog', {
          title: 'Export Rendered Video',
          defaultPath: 'render_output.mp4',
          filters: [
            { name: 'MP4 Video Files', extensions: ['mp4'] },
            { name: 'All Files', extensions: ['*'] }
          ]
        });
        
        if (result.canceled || !result.filePath) {
          return; // User cancelled
        }
        outputPath = result.filePath;
      } catch (err) {
        console.error('Failed to show native save dialog, falling back:', err);
      }
    } else {
      // Browser fallback (prompt is allowed in standard browsers)
      const input = prompt('Enter name of exported MP4 file:', 'render_output.mp4');
      if (!input) return;
      outputPath = input;
    }

    setIsRendering(true);
    setStatusMessage('FFmpeg compiling timeline edits using NVENC GPU accelerated H.264...');

    try {
      const response = await fetch(`${BACKEND_URL}/api/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_clips: videoClips.map(vc => ({
            source_file: vc.source_file,
            start_time: vc.start_time,
            end_time: vc.end_time,
            rotation: vc.rotation || 0,
            volume: vc.volume !== undefined ? vc.volume : 1.0
          })),
          audio_clips: audioClips.map(ac => ({
            source_file: ac.source_file,
            start_time: ac.start_time,
            end_time: ac.end_time,
            volume: ac.volume !== undefined ? ac.volume : 1.0
          })),
          output_path: outputPath,
          preset: 'youtube_1080p',
          subtitles: subtitles,
          sub_style: subStyle
        })
      });

      if (!response.ok) throw new Error(await response.text());

      const data = await response.json();
      alert(`Render complete! File saved as: ${data.output_path}`);
    } catch (err: any) {
      console.error(err);
      alert(`Render failed: ${err.message}`);
    } finally {
      setIsRendering(false);
    }
  };

  // Save Project state (Clips, edits, subtitles) to a local JSON file
  const handleSaveProject = async () => {
    let chosenPath = projectPath;

    // Check if running in Electron and use native save file picker dialog
    if (typeof window.require !== 'undefined') {
      try {
        const { ipcRenderer } = window.require('electron');
        const result = await ipcRenderer.invoke('show-save-dialog', {
          title: 'Save Project File',
          defaultPath: projectPath || 'project.sve',
          filters: [
            { name: 'Simple Video Editor Project (*.sve)', extensions: ['sve'] },
            { name: 'All Files', extensions: ['*'] }
          ]
        });

        if (result.canceled || !result.filePath) {
          return; // User cancelled
        }
        chosenPath = result.filePath;
      } catch (err) {
        console.error('Failed to show native save dialog, falling back:', err);
      }
    }

    if (!chosenPath) {
      if (typeof window.require !== 'undefined') {
        alert('Failed to show native save dialog. Please close and restart the desktop app to apply the new file pickers.');
        return;
      }
      // Browser fallback (prompt is allowed in standard browsers)
      const input = prompt('Enter project file path to save:', projectPath || 'project.sve');
      if (!input) return;
      chosenPath = input;
    }

    const data = {
      videoClips,
      audioClips,
      subtitles,
      subStyle,
      projectPath: chosenPath
    };

    try {
      const response = await fetch(`${BACKEND_URL}/api/project/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_path: chosenPath,
          project_data: data
        })
      });

      if (!response.ok) throw new Error(await response.text());
      setProjectPath(chosenPath);
      alert('Project saved successfully!');
    } catch (err: any) {
      alert(`Failed to save project: ${err.message}`);
    }
  };

  // Load Project state
  const handleLoadProject = async () => {
    let chosenPath = '';

    // Check if running in Electron and use native open file picker dialog
    if (typeof window.require !== 'undefined') {
      try {
        const { ipcRenderer } = window.require('electron');
        const result = await ipcRenderer.invoke('show-open-dialog', {
          title: 'Load Project File',
          defaultPath: projectPath || '',
          filters: [
            { name: 'Simple Video Editor Project (*.sve)', extensions: ['sve'] },
            { name: 'All Files', extensions: ['*'] }
          ],
          properties: ['openFile']
        });

        if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
          return; // User cancelled
        }
        chosenPath = result.filePaths[0];
      } catch (err) {
        console.error('Failed to show native open dialog, falling back:', err);
      }
    }

    if (!chosenPath) {
      if (typeof window.require !== 'undefined') {
        alert('Failed to show native open dialog. Please close and restart the desktop app to apply the new file pickers.');
        return;
      }
      // Browser fallback (prompt is allowed in standard browsers)
      const input = prompt('Enter project file path to load:', projectPath || 'project.sve');
      if (!input) return;
      chosenPath = input;
    }

    try {
      const response = await fetch(`${BACKEND_URL}/api/project/load?project_path=${encodeURIComponent(chosenPath)}`);
      if (!response.ok) throw new Error(await response.text());
      
      const data = await response.json();
      
      // Reset history when loading a new project
      setPast([]);
      setFuture([]);
      
      setVideoClips(data.videoClips || []);
      setAudioClips(data.audioClips || []);
      setSubtitles(data.subtitles || []);
      setSubStyle(data.subStyle || {
        fontFamily: "'Outfit', sans-serif",
        fontSize: 24,
        color: '#ffffff',
        backgroundColor: 'rgba(0,0,0,0.6)',
        verticalPosition: 12,
        captionPreset: 'karaoke',
        highlightColor: '#FFE600'
      });
      setProjectPath(chosenPath);
      alert('Project loaded successfully!');
    } catch (err: any) {
      alert(`Failed to load project: ${err.message}`);
    }
  };

  // Helper to intercept setSubtitles and record undo state
  const handleSetSubtitles = (newSubs: SubtitleSegment[]) => {
    pushToHistory(videoClips, audioClips, subtitles);
    setSubtitles(newSubs);
  };

  // Update properties of a specific clip
  const handleUpdateClipProperties = (
    clipId: string,
    properties: { rotation?: number; volume?: number; timeline_start?: number; duration?: number; start_time?: number }
  ) => {
    pushToHistory(videoClips, audioClips, subtitles);

    let updatedVideo = [...videoClips];
    let updatedAudio = [...audioClips];

    // Find if it's a video clip
    const videoIdx = videoClips.findIndex(c => c.id === clipId);
    if (videoIdx !== -1) {
      const clip = videoClips[videoIdx];
      const newClip = { ...clip, ...properties };
      if (properties.duration !== undefined || properties.timeline_start !== undefined) {
        newClip.timeline_end = newClip.timeline_start + newClip.duration;
      }
      updatedVideo[videoIdx] = newClip;

      // If linked, also update matching audio track properties
      if (isLinked) {
        const audioIdx = audioClips.findIndex(
          ac => ac.original_path === clip.original_path && 
                Math.abs(ac.timeline_start - clip.timeline_start) < 0.1
        );
        if (audioIdx !== -1) {
          const audioClip = audioClips[audioIdx];
          const audioProps: any = {};
          if (properties.volume !== undefined) audioProps.volume = properties.volume;
          if (properties.timeline_start !== undefined) audioProps.timeline_start = properties.timeline_start;
          if (properties.duration !== undefined) audioProps.duration = properties.duration;
          if (properties.start_time !== undefined) audioProps.start_time = properties.start_time;

          const newAudioClip = { ...audioClip, ...audioProps };
          if (audioProps.duration !== undefined || audioProps.timeline_start !== undefined) {
            newAudioClip.timeline_end = newAudioClip.timeline_start + newAudioClip.duration;
          }
          updatedAudio[audioIdx] = newAudioClip;
        }
      }
    } else {
      // It's an audio clip
      const audioIdx = audioClips.findIndex(c => c.id === clipId);
      if (audioIdx !== -1) {
        const clip = audioClips[audioIdx];
        const newClip = { ...clip, ...properties };
        if (properties.duration !== undefined || properties.timeline_start !== undefined) {
          newClip.timeline_end = newClip.timeline_start + newClip.duration;
        }
        updatedAudio[audioIdx] = newClip;

        // If linked, also update matching video track properties
        if (isLinked) {
          const videoIdx = videoClips.findIndex(
            vc => vc.original_path === clip.original_path && 
                  Math.abs(vc.timeline_start - clip.timeline_start) < 0.1
          );
          if (videoIdx !== -1) {
            const videoClip = videoClips[videoIdx];
            const videoProps: any = {};
            if (properties.volume !== undefined) videoProps.volume = properties.volume;
            if (properties.timeline_start !== undefined) videoProps.timeline_start = properties.timeline_start;
            if (properties.duration !== undefined) videoProps.duration = properties.duration;
            if (properties.start_time !== undefined) videoProps.start_time = properties.start_time;

            const newVideoClip = { ...videoClip, ...videoProps };
            if (videoProps.duration !== undefined || videoProps.timeline_start !== undefined) {
              newVideoClip.timeline_end = newVideoClip.timeline_start + newVideoClip.duration;
            }
            updatedVideo[videoIdx] = newVideoClip;
          }
        }
      }
    }

    setVideoClips(updatedVideo);
    setAudioClips(updatedAudio);
  };

  // Compute currently selected clip details
  const selectedVideoClip = videoClips.find(c => c.id === selectedClipId);
  const selectedAudioClip = audioClips.find(c => c.id === selectedClipId);
  const selectedClip = selectedVideoClip
    ? { ...selectedVideoClip, type: 'video' }
    : selectedAudioClip
      ? { ...selectedAudioClip, type: 'audio' }
      : null;

  return (
    <div className="app-container">
      {/* 1. Header Toolbar */}
      <header className="app-header">
        <div className="logo">
          <Film size={22} className="color-primary" />
          Simple Video Editor
        </div>
        
        <div className="header-actions">
          {/* Native Folder Loader */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <label className="btn">
              <FolderOpen size={16} />
              Import File
              <input 
                type="file" 
                accept="video/*,audio/*" 
                style={{ display: 'none' }} 
                onChange={handleFileImport}
              />
            </label>
            <input 
              type="text"
              placeholder="Or paste absolute file path..."
              value={filePathInput}
              onChange={(e) => setFilePathInput(e.target.value)}
              className="style-input"
              style={{ width: '220px', height: '34px', fontSize: '0.8rem' }}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  let path = filePathInput.trim();
                  path = path.replace(/^["']|["']$/g, "");
                  if (path) {
                    await importFilePath(path);
                    setFilePathInput('');
                  }
                }
              }}
            />
          </div>
          
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
            {projectPath ? (
              <span 
                style={{ 
                  fontSize: '0.75rem', 
                  color: 'var(--color-text-secondary)', 
                  fontWeight: 500,
                  maxWidth: '120px', 
                  overflow: 'hidden', 
                  textOverflow: 'ellipsis', 
                  whiteSpace: 'nowrap',
                  background: 'rgba(255, 255, 255, 0.05)',
                  padding: '4px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-subtle)'
                }} 
                title={projectPath}
              >
                {projectPath.split(/[\\/]/).pop()}
              </span>
            ) : (
              <span 
                style={{ 
                  fontSize: '0.75rem', 
                  color: 'var(--color-text-muted)', 
                  fontStyle: 'italic',
                  marginRight: '4px'
                }}
              >
                Untitled Project
              </span>
            )}
            <button className="btn" style={{ padding: '8px' }} onClick={handleSaveProject} title="Save Project As...">
              <Save size={16} />
            </button>
            <button className="btn" style={{ padding: '8px' }} onClick={handleLoadProject} title="Load Project File...">
              <FolderOpen size={16} />
            </button>
          </div>

          {/* Undo / Redo Toolbar Controls */}
          <div style={{ display: 'flex', gap: '4px', alignItems: 'center', borderLeft: '1px solid var(--border-subtle)', paddingLeft: '8px', marginRight: '8px' }}>
            <button 
              className="btn" 
              style={{ padding: '8px', opacity: past.length === 0 ? 0.4 : 1 }} 
              onClick={handleUndo} 
              disabled={past.length === 0} 
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={16} />
            </button>
            <button 
              className="btn" 
              style={{ padding: '8px', opacity: future.length === 0 ? 0.4 : 1 }} 
              onClick={handleRedo} 
              disabled={future.length === 0} 
              title="Redo (Ctrl+Y)"
            >
              <Redo2 size={16} />
            </button>
          </div>
          
          <button className="btn btn-primary" onClick={handleExport}>
            Export Render
          </button>
        </div>
      </header>

      {/* 2. Workspace grid */}
      <main className="workspace-grid">
        {/* Left Side: Video Preview Player */}
        <section className="preview-container">
          {isImporting || isTranscribing || isRendering ? (
            <div className="loading-overlay">
              <div className="spinner" />
              <div style={{ fontWeight: 600, color: 'var(--color-text-main)' }}>{statusMessage}</div>
            </div>
          ) : null}
          
          <VideoPlayer 
            videoClips={videoClips}
            playhead={playhead}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            setPlayhead={setPlayhead}
            subtitles={subtitles}
            subStyle={subStyle}
            timelineDuration={timelineDuration}
          />
        </section>

        {/* Right Side: Subtitles & Styles Tabs */}
        <SubtitlePanel 
          subtitles={subtitles}
          setSubtitles={handleSetSubtitles}
          subStyle={subStyle}
          setSubStyle={setSubStyle}
          playhead={playhead}
          setPlayhead={setPlayhead}
          onGenerateSubtitles={handleGenerateSubtitles}
          isTranscribing={isTranscribing}
          hasAudio={audioClips.length > 0}
          selectedClip={selectedClip}
          onUpdateClipProperties={handleUpdateClipProperties}
        />
      </main>

      {/* 3. Timeline Tracks */}
      <Timeline 
        videoClips={videoClips}
        audioClips={audioClips}
        playhead={playhead}
        setPlayhead={setPlayhead}
        selectedClipId={selectedClipId}
        setSelectedClipId={setSelectedClipId}
        timelineDuration={timelineDuration}
        onSplit={handleSplit}
        onDelete={handleDelete}
        zoom={zoom}
        setZoom={setZoom}
        isLinked={isLinked}
        setIsLinked={setIsLinked}
      />
    </div>
  );
};

export default App;


