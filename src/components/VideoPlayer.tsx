import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Play, Pause, Volume2, VolumeX, SkipBack } from 'lucide-react';
import { CaptionOverlay } from './CaptionOverlay';

interface VideoClip {
  id: string;
  source_file: string;
  video_proxy_url: string;
  start_time: number;
  end_time: number;
  timeline_start: number;
  timeline_end: number;
  rotation?: number;
  volume?: number;
  width?: number;
  height?: number;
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

interface SubtitleStyle {
  fontFamily: string;
  fontSize: number;
  color: string;
  backgroundColor: string;
  verticalPosition: number;
  captionPreset: import('../App').CaptionPreset;
  highlightColor: string;
}

interface VideoPlayerProps {
  videoClips: VideoClip[];
  playhead: number;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  setPlayhead: (time: number) => void;
  subtitles: SubtitleSegment[];
  subStyle: SubtitleStyle;
  timelineDuration: number;
}

const BACKEND_URL = 'http://localhost:8000';

const ZOOM_OPTIONS = ['25%', '50%', '75%', '100%', '150%', '200%'];

const zoomToScale = (zoom: string): number => {
  switch (zoom) {
    case '25%':  return 0.25;
    case '50%':  return 0.5;
    case '75%':  return 0.75;
    case '100%': return 1.0;
    case '150%': return 1.5;
    case '200%': return 2.0;
    default:     return 1.0;
  }
};

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  videoClips,
  playhead,
  isPlaying,
  setIsPlaying,
  setPlayhead,
  subtitles,
  subStyle,
  timelineDuration
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const [volume, setVolume] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const hasInteractedRef = useRef<boolean>(false);

  // Default initial zoom level set to 100%
  const [zoomLevel, setZoomLevel] = useState<string>('100%');

  // Find current active video clip at playhead position
  const activeClip = videoClips.find(
    clip => playhead >= clip.timeline_start && playhead <= clip.timeline_end
  );

  // Center scroll area when zoom or active clip changes
  useEffect(() => {
    const area = scrollAreaRef.current;
    if (!area) return;
    setTimeout(() => {
      area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2;
      area.scrollTop  = (area.scrollHeight - area.clientHeight) / 2;
    }, 0);
  }, [zoomLevel, activeClip?.id]);

  // Map timeline time to clip's local source time
  const getSourceTime = (timelineTime: number, clip: VideoClip) =>
    clip.start_time + (timelineTime - clip.timeline_start);

  // Sync volume / mute
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const clipVol = activeClip?.volume !== undefined ? activeClip.volume : 1.0;
    video.volume = isMuted ? 0 : Math.max(0, Math.min(1.0, volume * clipVol));
  }, [volume, isMuted, activeClip?.volume, activeClip?.id]);

  // Sync play/pause
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    if (isPlaying) {
      if (!video.src || video.src === window.location.href) return;
      video.muted = false;
      video.play().catch(err => {
        if (err.name === 'NotAllowedError') {
          video.muted = true;
          video.play().catch(() => setIsPlaying(false));
        } else {
          console.log('Play interrupted:', err.message);
        }
      });
    } else {
      video.pause();
    }
  }, [isPlaying, setIsPlaying, activeClip?.id]);

  // Sync playhead when scrubbing
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip || isPlaying) return;
    const sourceTime = getSourceTime(playhead, activeClip);
    if (Math.abs(video.currentTime - sourceTime) > 0.15) {
      video.currentTime = sourceTime;
    }
  }, [playhead]);

  // Time update during playback
  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClip || !isPlaying) return;
    const localElapsed = video.currentTime - activeClip.start_time;
    const newTimeline = activeClip.timeline_start + localElapsed;
    if (video.currentTime >= activeClip.end_time) {
      const nextClip = videoClips.find(c => c.timeline_start === activeClip.timeline_end);
      if (nextClip) {
        video.src = `${BACKEND_URL}${nextClip.video_proxy_url}`;
        video.volume = isMuted ? 0 : volume;
        video.currentTime = nextClip.start_time;
        if (isPlaying) video.play().catch(() => setIsPlaying(false));
        setPlayhead(nextClip.timeline_start);
      } else {
        setIsPlaying(false);
        setPlayhead(timelineDuration);
      }
    } else {
      setPlayhead(Math.min(newTimeline, timelineDuration));
    }
  }, [activeClip, isPlaying, volume, isMuted, videoClips, setIsPlaying, setPlayhead, timelineDuration]);

  // Switch source when active clip changes
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (activeClip) {
      const srcUrl = `${BACKEND_URL}${activeClip.video_proxy_url}`;
      if (!video.src.endsWith(activeClip.video_proxy_url)) {
        const wasPlaying = isPlaying;
        video.pause();
        video.src = srcUrl;
        video.volume = isMuted ? 0 : volume;
        video.muted = false;
        video.currentTime = getSourceTime(playhead, activeClip);
        if (wasPlaying) {
          video.play().catch(err => {
            if (err.name === 'NotAllowedError') {
              video.muted = true;
              video.play().catch(() => setIsPlaying(false));
            } else {
              console.log('Source switch interrupted:', err.message);
            }
          });
        }
      }
    } else {
      video.pause();
      video.removeAttribute('src');
      try { video.load(); } catch (e) {}
    }
  }, [activeClip?.id]);

  const activeSub = subtitles.find(sub => playhead >= sub.start && playhead <= sub.end);

  const togglePlay = () => {
    if (videoClips.length === 0) return;
    hasInteractedRef.current = true;
    setIsPlaying(!isPlaying);
  };

  const handleReset = () => {
    setPlayhead(0);
    setIsPlaying(false);
    const video = videoRef.current;
    if (video) video.currentTime = 0;
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseFloat(e.target.value);
    setVolume(v);
    setIsMuted(v === 0);
    const video = videoRef.current;
    if (video) video.volume = v;
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    const video = videoRef.current;
    if (video) video.volume = next ? 0 : volume;
  };

  const scale = zoomToScale(zoomLevel);
  const isRotated = activeClip && (activeClip.rotation === 90 || activeClip.rotation === 270);

  // Use the original source resolution stored on the clip (set by ffprobe during import).
  // DO NOT use videoRef metadata — that reflects the proxy resolution, not the source.
  const activeW = activeClip?.width  || 1920;
  const activeH = activeClip?.height || 1080;

  // Outer dimensions of wrapper (swapped if rotated 90°/270°)
  const displayW = isRotated ? activeH : activeW;
  const displayH = isRotated ? activeW : activeH;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', overflow: 'hidden' }}>
      
      {/* Control Bar: Docked top, centered, sticky */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        padding: '12px 16px',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'var(--bg-panel)',
        zIndex: 10,
        flexShrink: 0
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '20px',
          background: 'rgba(255, 255, 255, 0.03)',
          padding: '8px 24px',
          borderRadius: '30px',
          border: '1px solid var(--border-subtle)'
        }}>
          {/* Reset to start */}
          <button className="btn" style={{ padding: '8px', borderRadius: '50%' }} onClick={handleReset}>
            <SkipBack size={18} />
          </button>

          {/* Play / Pause */}
          <button
            className="btn btn-primary"
            style={{ padding: '12px', borderRadius: '50%', boxShadow: '0 0 15px rgba(139, 92, 246, 0.4)' }}
            onClick={togglePlay}
          >
            {isPlaying ? <Pause size={20} fill="#fff" /> : <Play size={20} fill="#fff" />}
          </button>

          {/* Volume */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-text-muted)' }}>
            <button
              className="btn"
              style={{ padding: '4px', background: 'none', border: 'none' }}
              onClick={toggleMute}
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0
                ? <VolumeX size={16} style={{ color: 'var(--color-accent)' }} />
                : <Volume2 size={16} />
              }
            </button>
            <input
              type="range" min="0" max="1" step="0.01"
              value={isMuted ? 0 : volume}
              onChange={handleVolumeChange}
              style={{ width: '70px', accentColor: 'var(--color-secondary)', cursor: 'pointer', verticalAlign: 'middle' }}
              title={`Volume: ${Math.round((isMuted ? 0 : volume) * 100)}%`}
            />
          </div>

          {/* Zoom */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            paddingLeft: '16px', borderLeft: '1px solid rgba(255,255,255,0.1)',
            color: 'var(--color-text-muted)'
          }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-secondary)' }}>Zoom:</span>
            <select
              value={zoomLevel}
              onChange={(e) => setZoomLevel(e.target.value)}
              style={{
                background: 'rgba(255,255,255,0.05)',
                color: 'var(--color-text)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '6px',
                padding: '4px 8px',
                fontSize: '0.8rem',
                outline: 'none',
                cursor: 'pointer',
                fontWeight: 500
              }}
            >
              {ZOOM_OPTIONS.map(z => <option key={z} value={z}>{z}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* Internal Scrollable Viewport Stage */}
      <div 
        ref={scrollAreaRef}
        style={{
          flex: 1,
          width: '100%',
          overflow: 'auto',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '24px',
          background: 'rgba(10, 10, 15, 0.4)'
        }}
      >
        {/* Player window: size matches selected resolution zoom level directly */}
        <div
          className="player-wrapper"
          style={{
            width: `${displayW * scale}px`,
            height: `${displayH * scale}px`,
            maxWidth: 'none',
            aspectRatio: 'auto',
            background: '#000',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.5)',
            border: '1px solid var(--border-subtle)',
            position: 'relative',
            flexShrink: 0
          }}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              position: 'relative',
              overflow: 'hidden'
            }}
          >
            {activeClip ? (
              <video
                ref={videoRef}
                className="player-video"
                onTimeUpdate={handleTimeUpdate}
                onEnded={() => setIsPlaying(false)}
                playsInline
                preload="auto"
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: `${activeW}px`,
                  height: `${activeH}px`,
                  transform: `translate(-50%, -50%) scale(${scale}) rotate(${activeClip?.rotation || 0}deg)`,
                  transformOrigin: 'center center',
                  objectFit: 'fill',
                  display: 'block'
                }}
              />
            ) : (
              <div className="empty-state" style={{ height: '100%', width: '100%', background: '#0a0a0f' }}>
                <span>No video clip in timeline</span>
              </div>
            )}

            {/* Subtitle / Caption Overlay */}
            <CaptionOverlay activeSub={activeSub} playhead={playhead} subStyle={subStyle} />
          </div>
        </div>
      </div>
    </div>
  );
};
