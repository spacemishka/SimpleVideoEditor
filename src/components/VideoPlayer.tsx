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
  const [volume, setVolume] = useState<number>(1.0);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  // Track whether a user gesture has occurred so we can unblock audio
  const hasInteractedRef = useRef<boolean>(false);

  // Find current active video clip at playhead position
  const activeClip = videoClips.find(
    clip => playhead >= clip.timeline_start && playhead <= clip.timeline_end
  );

  // Map timeline time to clip's local source time
  const getSourceTime = (timelineTime: number, clip: VideoClip) => {
    const relativeTime = timelineTime - clip.timeline_start;
    return clip.start_time + relativeTime;
  };

  // Sync volume / mute state to the video element directly
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const clipVol = activeClip?.volume !== undefined ? activeClip.volume : 1.0;
    const computedVol = volume * clipVol;
    // HTML5 volume property must be strictly in [0.0, 1.0] range
    video.volume = isMuted ? 0 : Math.max(0, Math.min(1.0, computedVol));
  }, [volume, isMuted, activeClip?.volume, activeClip?.id]);

  // Sync play/pause state
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      // Unmute on first user-triggered play to satisfy browser autoplay policy
      video.muted = false;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          // Autoplay blocked — mute and retry once (browsers allow muted autoplay)
          console.warn('Autoplay blocked, retrying muted:', err);
          video.muted = true;
          video.play().catch(() => setIsPlaying(false));
        });
      }
    } else {
      video.pause();
    }
  }, [isPlaying, setIsPlaying]);

  // Sync playhead to video when it changes externally (e.g. timeline scrub)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip || isPlaying) return; // Don't seek while playing — timeupdate drives it

    const sourceTime = getSourceTime(playhead, activeClip);
    const diff = Math.abs(video.currentTime - sourceTime);
    if (diff > 0.15) {
      video.currentTime = sourceTime;
    }
  }, [playhead]);

  // Handle HTML5 video element time updates during playback
  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClip || !isPlaying) return;

    const currentSourceTime = video.currentTime;
    const localClipElapsed = currentSourceTime - activeClip.start_time;
    const newTimelineTime = activeClip.timeline_start + localClipElapsed;

    if (currentSourceTime >= activeClip.end_time) {
      const nextClip = videoClips.find(
        c => c.timeline_start === activeClip.timeline_end
      );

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
      setPlayhead(Math.min(newTimelineTime, timelineDuration));
    }
  }, [activeClip, isPlaying, volume, isMuted, videoClips, setIsPlaying, setPlayhead, timelineDuration]);

  // Switch video source when active clip changes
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
          video.play().catch(() => setIsPlaying(false));
        }
      }
    } else {
      video.pause();
      video.src = '';
    }
  }, [activeClip?.id]);

  // Find active subtitle to display
  const activeSub = subtitles.find(
    sub => playhead >= sub.start && playhead <= sub.end
  );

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', alignItems: 'center' }}>
      <div className="player-wrapper">
        {activeClip ? (
          <video
            ref={videoRef}
            className="player-video"
            onTimeUpdate={handleTimeUpdate}
            onEnded={() => setIsPlaying(false)}
            playsInline
            preload="auto"
            style={{
              transform: `rotate(${activeClip?.rotation || 0}deg) ${activeClip && (activeClip.rotation === 90 || activeClip.rotation === 270) ? 'scale(0.5625)' : ''}`,
              transformOrigin: 'center center',
              objectFit: 'contain'
            }}
          />
        ) : (
          <div className="empty-state" style={{ height: '100%', width: '100%', background: '#0a0a0f' }}>
            <span>No video clip in timeline</span>
          </div>
        )}

        {/* Subtitle / Caption Overlay with word highlighting */}
        <CaptionOverlay
          activeSub={activeSub}
          playhead={playhead}
          subStyle={subStyle}
        />
      </div>

      {/* Control Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '20px',
        marginTop: '16px',
        background: 'rgba(255, 255, 255, 0.03)',
        padding: '10px 24px',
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

        {/* Volume control — functional */}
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
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={isMuted ? 0 : volume}
            onChange={handleVolumeChange}
            style={{
              width: '70px',
              accentColor: 'var(--color-secondary)',
              cursor: 'pointer',
              verticalAlign: 'middle'
            }}
            title={`Volume: ${Math.round((isMuted ? 0 : volume) * 100)}%`}
          />
        </div>
      </div>
    </div>
  );
};
