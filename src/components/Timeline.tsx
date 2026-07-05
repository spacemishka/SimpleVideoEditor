import React, { useRef } from 'react';
import { Scissors, Trash2, ZoomIn, Link, Link2Off } from 'lucide-react';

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

interface TimelineProps {
  videoClips: VideoClip[];
  audioClips: AudioClip[];
  playhead: number;
  setPlayhead: (time: number) => void;
  selectedClipId: string | null;
  setSelectedClipId: (id: string | null) => void;
  timelineDuration: number;
  onSplit: () => void;
  onDelete: () => void;
  zoom: number; // pixels per second
  setZoom: (zoom: number) => void;
  isLinked: boolean;
  setIsLinked: (linked: boolean) => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  videoClips,
  audioClips,
  playhead,
  setPlayhead,
  selectedClipId,
  setSelectedClipId,
  timelineDuration,
  onSplit,
  onDelete,
  zoom,
  setZoom,
  isLinked,
  setIsLinked
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Time formatting helper (MM:SS)
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 100);
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  };

  // Convert pixel coordinates to seconds
  const getSecondsFromX = (clientX: number): number => {
    if (!containerRef.current) return 0;
    const rect = containerRef.current.getBoundingClientRect();
    const scrollLeft = containerRef.current.scrollLeft;
    // Account for track label offset (80px)
    const x = clientX - rect.left - 80 + scrollLeft;
    return Math.max(0, Math.min(x / zoom, timelineDuration));
  };

  // Handle playhead scrubbing via drag
  const handleScrubStart = (e: React.MouseEvent) => {
    const handleMouseMove = (moveEvent: MouseEvent) => {
      setPlayhead(getSecondsFromX(moveEvent.clientX));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    setPlayhead(getSecondsFromX(e.clientX));
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Generate ruler tick marks
  const renderRulerTicks = () => {
    const ticks = [];
    // Draw tick marks every 5 seconds (or 1 second if highly zoomed)
    const interval = zoom > 20 ? 1 : 5;
    const totalTicks = Math.ceil(timelineDuration / interval);

    for (let i = 0; i <= totalTicks; i++) {
      const time = i * interval;
      const left = time * zoom;
      ticks.push(
        <div key={i} style={{ position: 'absolute', left: `${left}px`, height: '100%' }}>
          <div className="ruler-tick" />
          <span className="ruler-time">{formatTime(time).split('.')[0]}</span>
        </div>
      );
    }
    return ticks;
  };

  return (
    <div className="timeline-panel">
      {/* Timeline Action Header */}
      <div className="timeline-controls">
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <button 
            className="btn" 
            onClick={onSplit} 
            disabled={!selectedClipId}
            title="Split Clip at Playhead"
            style={{ opacity: selectedClipId ? 1 : 0.5 }}
          >
            <Scissors size={15} />
            Split
          </button>
          <button 
            className="btn" 
            onClick={onDelete} 
            disabled={!selectedClipId}
            title="Delete Selected Clip"
            style={{ opacity: selectedClipId ? 1 : 0.5 }}
          >
            <Trash2 size={15} className="color-accent" />
            Delete
          </button>
          
          <div style={{ width: '1px', height: '20px', background: 'var(--border-subtle)', margin: '0 8px' }} />

          <button 
            className="btn" 
            onClick={() => setIsLinked(!isLinked)}
            title={isLinked ? "Unlink Audio and Video tracks" : "Link Audio and Video tracks"}
            style={{ border: isLinked ? '1px solid var(--color-primary)' : '1px solid var(--border-subtle)' }}
          >
            {isLinked ? <Link size={15} className="color-primary" /> : <Link2Off size={15} />}
            {isLinked ? 'Linked' : 'Unlinked'}
          </button>
        </div>

        {/* Playhead position details */}
        <div className="timeline-time-info">
          <span style={{ color: 'var(--color-text-main)' }}>{formatTime(playhead)}</span>
          <span style={{ margin: '0 6px', color: 'rgba(255,255,255,0.2)' }}>/</span>
          <span>{formatTime(timelineDuration)}</span>
        </div>

        {/* Zoom controller */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>
          <ZoomIn size={14} />
          <input 
            type="range" 
            min="5" 
            max="60" 
            value={zoom} 
            onChange={(e) => setZoom(Number(e.target.value))}
            style={{ width: '80px', accentColor: 'var(--color-primary)' }}
          />
        </div>
      </div>

      {/* Tracks Container */}
      <div 
        ref={containerRef} 
        className="timeline-tracks-container"
      >
        <div style={{ position: 'relative', width: `${timelineDuration * zoom + 120}px`, height: '100%' }}>
          
          {/* Timeline Ruler */}
          <div className="timeline-ruler" onMouseDown={handleScrubStart} style={{ paddingLeft: '80px' }}>
            <div className="track-content" style={{ position: 'relative', height: '100%' }}>
              {renderRulerTicks()}
            </div>
          </div>

          {/* 1. Video Track */}
          <div className="timeline-track">
            <div className="track-label">Video 1</div>
            <div className="track-content" onMouseDown={handleScrubStart}>
              {videoClips.map((clip) => {
                const left = clip.timeline_start * zoom;
                const width = clip.duration * zoom;
                const isSelected = selectedClipId === clip.id;
                
                return (
                  <div
                    key={clip.id}
                    className={`timeline-clip clip-video ${isSelected ? 'selected' : ''}`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                    onMouseDown={(e) => {
                      e.stopPropagation(); // Avoid triggering playhead scrub
                      setSelectedClipId(clip.id);
                    }}
                  >
                    <span style={{ fontWeight: 600, marginRight: '6px' }}>{clip.original_path.split('\\').pop()?.split('/').pop()}</span>
                    <span>({clip.duration.toFixed(1)}s)</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Audio Track */}
          <div className="timeline-track" style={{ height: '70px' }}>
            <div className="track-label">Audio 1</div>
            <div className="track-content" onMouseDown={handleScrubStart}>
              {audioClips.map((clip) => {
                const left = clip.timeline_start * zoom;
                const width = clip.duration * zoom;
                const isSelected = selectedClipId === clip.id;
                
                // Audio clip waveform render
                return (
                  <div
                    key={clip.id}
                    className={`timeline-clip clip-audio ${isSelected ? 'selected' : ''}`}
                    style={{ left: `${left}px`, width: `${width}px`, padding: '0 4px', height: '80%', top: '10%' }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setSelectedClipId(clip.id);
                    }}
                  >
                    {/* Render visual waveform bars inside clip */}
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-around',
                      width: '100%',
                      height: '100%',
                      opacity: 0.5,
                      pointerEvents: 'none'
                    }}>
                      {clip.waveform.slice(0, Math.floor(clip.duration * 10)).map((peak, idx) => (
                        <div 
                          key={idx} 
                          style={{ 
                            width: '2px', 
                            height: `${peak * 100}%`, 
                            background: 'var(--color-secondary)', 
                            borderRadius: '1px' 
                          }} 
                        />
                      ))}
                    </div>
                    <div style={{ position: 'absolute', left: '10px', top: '4px', fontSize: '0.7rem', fontWeight: 600 }}>
                      Audio ({clip.duration.toFixed(1)}s)
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Playhead Overlay */}
          <div 
            className="playhead-line" 
            style={{ 
              left: `${playhead * zoom + 80}px` // 80px label offset
            }}
          >
            <div className="playhead-handle" />
          </div>

        </div>
      </div>
    </div>
  );
};
