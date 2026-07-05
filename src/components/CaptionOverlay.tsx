import React, { useRef, useEffect, useState } from 'react';
import type { CaptionPreset } from '../App';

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
  captionPreset: CaptionPreset;
  highlightColor: string;
}

interface CaptionOverlayProps {
  activeSub: SubtitleSegment | undefined;
  playhead: number;
  subStyle: SubtitleStyle;
}

/* ─── Preset Definitions ─── */
interface PresetConfig {
  containerStyle: (style: SubtitleStyle) => React.CSSProperties;
  wordStyle: (style: SubtitleStyle, isHighlighted: boolean, isSpoken: boolean) => React.CSSProperties;
  wrapperMode: 'inline' | 'word-per-line' | 'two-words';
  animateIn?: boolean;
}

const PRESETS: Record<CaptionPreset, PresetConfig> = {
  // ── Classic: plain white text on black pill
  classic: {
    containerStyle: (s) => ({
      background: s.backgroundColor,
      borderRadius: '8px',
      padding: '6px 16px',
      maxWidth: '80%',
      textAlign: 'center',
    }),
    wordStyle: (s, isHighlighted) => ({
      color: isHighlighted ? s.highlightColor : s.color,
      fontWeight: isHighlighted ? 700 : 500,
      transition: 'color 0.1s ease',
      display: 'inline-block',
      marginRight: '0.2em',
    }),
    wrapperMode: 'inline',
  },

  // ── Karaoke: words pop+scale when spoken (like captions.ai default)
  karaoke: {
    containerStyle: (_s) => ({
      background: 'transparent',
      textAlign: 'center',
      maxWidth: '85%',
      textShadow: '0 2px 8px rgba(0,0,0,0.95), 0 0 20px rgba(0,0,0,0.8)',
    }),
    wordStyle: (s, isHighlighted, isSpoken) => ({
      color: isHighlighted ? s.highlightColor : isSpoken ? 'rgba(255,255,255,0.6)' : s.color,
      fontWeight: isHighlighted ? 900 : 700,
      display: 'inline-block',
      marginRight: '0.25em',
      transform: isHighlighted ? 'scale(1.2)' : 'scale(1)',
      transition: 'transform 0.08s cubic-bezier(0.34,1.56,0.64,1), color 0.08s ease',
      transformOrigin: 'bottom center',
    }),
    wrapperMode: 'inline',
    animateIn: true,
  },

  // ── Boxed: each word in its own highlighted box (Submagic "boxed" style)
  boxed: {
    containerStyle: (_s) => ({
      background: 'transparent',
      textAlign: 'center',
      maxWidth: '85%',
      lineHeight: '1.6',
    }),
    wordStyle: (s, isHighlighted) => ({
      display: 'inline-block',
      marginRight: '4px',
      marginBottom: '4px',
      padding: '2px 10px',
      borderRadius: '6px',
      background: isHighlighted ? s.highlightColor : 'rgba(0,0,0,0.75)',
      color: isHighlighted ? '#000' : s.color,
      fontWeight: isHighlighted ? 800 : 600,
      transform: isHighlighted ? 'scale(1.08)' : 'scale(1)',
      transition: 'transform 0.1s ease, background 0.1s ease, color 0.1s ease',
    }),
    wrapperMode: 'inline',
  },

  // ── Neon: glowing highlight, dark background, vibrant
  neon: {
    containerStyle: (_s) => ({
      background: 'rgba(0,0,0,0.82)',
      borderRadius: '10px',
      padding: '8px 20px',
      maxWidth: '82%',
      textAlign: 'center',
      border: '1px solid rgba(139,92,246,0.3)',
      backdropFilter: 'blur(8px)',
    }),
    wordStyle: (s, isHighlighted) => ({
      display: 'inline-block',
      marginRight: '0.25em',
      color: isHighlighted ? s.highlightColor : s.color,
      fontWeight: isHighlighted ? 800 : 600,
      textShadow: isHighlighted
        ? `0 0 10px ${s.highlightColor}, 0 0 20px ${s.highlightColor}88`
        : 'none',
      transition: 'color 0.1s ease, text-shadow 0.1s ease',
    }),
    wrapperMode: 'inline',
  },

  // ── Submagic: one big centered word at a time, bold pop animation
  submagic: {
    containerStyle: (_s) => ({
      background: 'transparent',
      textAlign: 'center',
      textShadow: '0 3px 12px rgba(0,0,0,1)',
      maxWidth: '70%',
    }),
    wordStyle: (s, isHighlighted) => ({
      display: 'inline-block',
      marginRight: '0.2em',
      color: isHighlighted ? s.highlightColor : 'rgba(255,255,255,0.55)',
      fontWeight: 900,
      letterSpacing: '0.02em',
      transform: isHighlighted ? 'scale(1.3) translateY(-3px)' : 'scale(1)',
      transition: 'transform 0.12s cubic-bezier(0.34,1.56,0.64,1), color 0.1s ease',
      textShadow: isHighlighted
        ? `0 0 30px ${s.highlightColor}88, 0 4px 16px rgba(0,0,0,0.9)`
        : '0 2px 8px rgba(0,0,0,0.9)',
    }),
    wrapperMode: 'inline',
  },
};

/* ─── Component ─── */
export const CaptionOverlay: React.FC<CaptionOverlayProps> = ({ activeSub, playhead, subStyle }) => {
  const [animKey, setAnimKey] = useState(0);
  const prevSubId = useRef<number | undefined>(undefined);

  // Trigger slide-in animation when subtitle changes
  useEffect(() => {
    if (activeSub && activeSub.id !== prevSubId.current) {
      setAnimKey(k => k + 1);
      prevSubId.current = activeSub.id;
    }
  }, [activeSub?.id]);

  if (!activeSub) return null;

  const preset = PRESETS[subStyle.captionPreset] ?? PRESETS.karaoke;
  const hasWords = activeSub.words && activeSub.words.length > 0;

  const containerStyle: React.CSSProperties = {
    position: 'absolute',
    left: '50%',
    transform: 'translateX(-50%)',
    bottom: `${subStyle.verticalPosition}%`,
    fontFamily: subStyle.fontFamily,
    fontSize: `${subStyle.fontSize}px`,
    lineHeight: 1.4,
    zIndex: 10,
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'flex-end',
    animation: preset.animateIn ? `caption-slide-in 0.18s ease-out` : undefined,
    ...preset.containerStyle(subStyle),
  };

  return (
    <div key={animKey} style={containerStyle}>
      {hasWords ? (
        activeSub.words!.map((w, i) => {
          const isHighlighted = playhead >= w.start && playhead < w.end;
          const isSpoken = playhead >= w.end;
          const ws = preset.wordStyle(subStyle, isHighlighted, isSpoken);
          return (
            <span key={i} style={ws}>
              {w.word.trimStart()}
            </span>
          );
        })
      ) : (
        // Fallback: no word timestamps, show full text
        <span style={{ color: subStyle.color, fontWeight: 700 }}>{activeSub.text}</span>
      )}
    </div>
  );
};
