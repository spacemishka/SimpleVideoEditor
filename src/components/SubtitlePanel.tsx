import React, { useState, useEffect } from 'react';
import { Type, Sparkles, Sliders, Trash2, Plus, Settings, Palette } from 'lucide-react';
import type { CaptionPreset } from '../App';

const BACKEND_URL = 'http://localhost:8000';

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

interface SubtitlePanelProps {
  subtitles: SubtitleSegment[];
  setSubtitles: (subs: SubtitleSegment[]) => void;
  subStyle: SubtitleStyle;
  setSubStyle: (style: SubtitleStyle) => void;
  playhead: number;
  setPlayhead: (time: number) => void;
  onGenerateSubtitles: (lang: string | null) => void;
  isTranscribing: boolean;
  hasAudio: boolean;
  selectedClip: any;
  onUpdateClipProperties: (clipId: string, properties: any) => void;
}

export const SubtitlePanel: React.FC<SubtitlePanelProps> = ({
  subtitles,
  setSubtitles,
  subStyle,
  setSubStyle,
  playhead,
  setPlayhead,
  onGenerateSubtitles,
  isTranscribing,
  hasAudio,
  selectedClip,
  onUpdateClipProperties
}) => {
  const [activeTab, setActiveTab] = useState<'subs' | 'style' | 'settings' | 'properties'>('subs');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('auto');

  // Auto-focus the properties tab when a clip is selected on the timeline!
  useEffect(() => {
    if (selectedClip) {
      setActiveTab('properties');
    }
  }, [selectedClip?.id]);

  const [whisperModel, setWhisperModel] = useState<string>('deepdml/faster-whisper-large-v3-turbo-ct2');
  const [whisperDevice, setWhisperDevice] = useState<string>('cuda');
  const [whisperComputeType, setWhisperComputeType] = useState<string>('float16');
  const [isSavingSettings, setIsSavingSettings] = useState<boolean>(false);

  useEffect(() => {
    fetch(`${BACKEND_URL}/api/settings`)
      .then(res => res.json())
      .then(data => {
        if (data.whisper_model) setWhisperModel(data.whisper_model);
        if (data.whisper_device) setWhisperDevice(data.whisper_device);
        if (data.whisper_compute_type) setWhisperComputeType(data.whisper_compute_type);
      })
      .catch(err => console.error("Failed to load settings:", err));
  }, []);

  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    try {
      const response = await fetch(`${BACKEND_URL}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          whisper_model: whisperModel,
          whisper_device: whisperDevice,
          whisper_compute_type: whisperComputeType
        })
      });
      if (!response.ok) throw new Error(await response.text());
      alert('Settings saved successfully!');
    } catch (err: any) {
      alert(`Failed to save settings: ${err.message}`);
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Handle manual correction of subtitle text
  const handleTextChange = (id: number, text: string) => {
    setSubtitles(subtitles.map(sub => sub.id === id ? { ...sub, text } : sub));
  };

  // Adjust segment timestamps
  const handleTimeChange = (id: number, field: 'start' | 'end', value: number) => {
    setSubtitles(subtitles.map(sub => sub.id === id ? { ...sub, [field]: Math.max(0, value) } : sub));
  };


  // Delete individual subtitle card
  const deleteSub = (id: number) => {
    setSubtitles(subtitles.filter(sub => sub.id !== id));
  };

  // Add a new subtitle segment manually
  const addSub = () => {
    const newId = subtitles.length > 0 ? Math.max(...subtitles.map(s => s.id)) + 1 : 1;
    const newSub: SubtitleSegment = {
      id: newId,
      start: playhead,
      end: playhead + 3,
      text: 'New Subtitle'
    };
    setSubtitles([...subtitles, newSub].sort((a, b) => a.start - b.start));
  };

  return (
    <div className="side-panel">
      {/* Tab Selectors */}
      <div className="panel-tabs" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '2px' }}>
        <button 
          className={`tab-btn ${activeTab === 'subs' ? 'active' : ''}`}
          onClick={() => setActiveTab('subs')}
          style={{ padding: '6px 2px', fontSize: '0.75rem' }}
        >
          <Type size={14} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
          Subs
        </button>
        <button 
          className={`tab-btn ${activeTab === 'style' ? 'active' : ''}`}
          onClick={() => setActiveTab('style')}
          style={{ padding: '6px 2px', fontSize: '0.75rem' }}
        >
          <Palette size={14} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
          Style
        </button>
        <button 
          className={`tab-btn ${activeTab === 'properties' ? 'active' : ''}`}
          onClick={() => setActiveTab('properties')}
          style={{ padding: '6px 2px', fontSize: '0.75rem' }}
        >
          <Sliders size={14} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
          Clip
        </button>
        <button 
          className={`tab-btn ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
          style={{ padding: '6px 2px', fontSize: '0.75rem' }}
        >
          <Settings size={14} style={{ marginRight: '4px', verticalAlign: 'middle' }} />
          Whisper
        </button>
      </div>

      {/* Tab Contents */}
      <div className="panel-content">
        
        {/* Tab 1: Subtitle Text Management */}
        {activeTab === 'subs' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            
            {/* Generate Auto-Subtitles Controls */}
            {subtitles.length === 0 && (
              <div className="empty-state">
                <Sparkles size={48} />
                <h3>Auto-Subtitle Generator</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginBottom: '8px' }}>
                  Generate local AI subtitles using OpenAI's Whisper model (runs offline on your GPU/CPU).
                </p>
                
                <div style={{ display: 'flex', gap: '10px', width: '100%', marginBottom: '16px' }}>
                  <select 
                    className="style-select" 
                    style={{ flex: 1 }}
                    value={selectedLanguage}
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                  >
                    <option value="auto">Auto Detect Language</option>
                    <option value="en">English Only</option>
                    <option value="de">German Only</option>
                  </select>
                  
                  <button 
                    className="btn btn-primary"
                    disabled={isTranscribing || !hasAudio}
                    onClick={() => onGenerateSubtitles(selectedLanguage === 'auto' ? null : selectedLanguage)}
                    style={{ flex: 1 }}
                  >
                    {isTranscribing ? 'Transcribing...' : 'Generate'}
                  </button>
                </div>
                
                {!hasAudio && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--color-accent)' }}>
                    Please import a media clip with audio first
                  </span>
                )}
              </div>
            )}

            {/* Subtitles list */}
            {subtitles.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                    {subtitles.length} Segments
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button 
                      className="btn" 
                      style={{ padding: '6px 10px', fontSize: '0.8rem', background: 'rgba(139, 92, 246, 0.15)', borderColor: 'rgba(139, 92, 246, 0.3)' }} 
                      disabled={isTranscribing}
                      onClick={() => {
                        if (window.confirm("Regenerate subtitles? This will overwrite your current manual corrections.")) {
                          onGenerateSubtitles(selectedLanguage === 'auto' ? null : selectedLanguage);
                        }
                      }}
                    >
                      <Sparkles size={12} style={{ color: 'var(--color-primary)', marginRight: '4px' }} />
                      {isTranscribing ? 'Transcribing...' : 'Regenerate'}
                    </button>
                    <button className="btn" style={{ padding: '6px 10px', fontSize: '0.8rem' }} onClick={addSub}>
                      <Plus size={12} style={{ marginRight: '4px' }} /> Add
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', background: 'rgba(255,255,255,0.02)', padding: '6px 10px', borderRadius: '6px', marginBottom: '4px', border: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Auto-Subtitle Language:</span>
                  <select 
                    className="style-select" 
                    style={{ flex: 1, padding: '4px', fontSize: '0.75rem', height: '26px' }}
                    value={selectedLanguage}
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                  >
                    <option value="auto">Auto Detect</option>
                    <option value="en">English Only</option>
                    <option value="de">German Only</option>
                  </select>
                </div>

                <div style={{ maxHeight: 'calc(100vh - 380px)', overflowY: 'auto', paddingRight: '4px' }}>
                  {subtitles.map((sub) => {
                    const isActive = playhead >= sub.start && playhead <= sub.end;
                    return (
                      <div 
                        key={sub.id} 
                        className={`subtitle-card ${isActive ? 'active' : ''}`}
                        onClick={() => setPlayhead(sub.start)}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className="subtitle-time-row">
                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input 
                              type="number" 
                              step="0.1" 
                              value={sub.start} 
                              onChange={(e) => handleTimeChange(sub.id, 'start', Number(e.target.value))}
                              style={{ width: '50px', background: 'none', border: 'none', color: 'var(--color-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', outline: 'none' }}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span>→</span>
                            <input 
                              type="number" 
                              step="0.1" 
                              value={sub.end} 
                              onChange={(e) => handleTimeChange(sub.id, 'end', Number(e.target.value))}
                              style={{ width: '50px', background: 'none', border: 'none', color: 'var(--color-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', outline: 'none' }}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          
                          <button 
                            className="btn" 
                            style={{ padding: '2px', background: 'none', border: 'none' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteSub(sub.id);
                            }}
                          >
                            <Trash2 size={13} style={{ color: 'var(--color-accent)' }} />
                          </button>
                        </div>

                        <textarea 
                          className="subtitle-textarea"
                          rows={2}
                          value={sub.text}
                          onChange={(e) => handleTextChange(sub.id, e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            
          </div>
        )}

          {/* Tab 2: Style Dashboard */}
          {activeTab === 'style' && (
            <div className="style-grid">

              {/* Caption Preset Picker */}
              <div className="style-control-group" style={{ gridColumn: 'span 2' }}>
                <label>Caption Style Preset</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', marginTop: '4px' }}>
                  {([
                    { id: 'karaoke', label: '⚡ Karaoke', desc: 'Pop & scale' },
                    { id: 'submagic', label: '✨ Submagic', desc: 'Big word pop' },
                    { id: 'boxed', label: '🟨 Boxed', desc: 'Word boxes' },
                    { id: 'neon', label: '💜 Neon', desc: 'Glow effect' },
                    { id: 'classic', label: '📝 Classic', desc: 'Simple pill' },
                  ] as { id: CaptionPreset; label: string; desc: string }[]).map(p => (
                    <button
                      key={p.id}
                      onClick={() => setSubStyle({ ...subStyle, captionPreset: p.id })}
                      style={{
                        padding: '8px 4px',
                        borderRadius: '8px',
                        border: `2px solid ${subStyle.captionPreset === p.id ? 'var(--color-primary)' : 'var(--border-subtle)'}`,
                        background: subStyle.captionPreset === p.id ? 'rgba(139,92,246,0.18)' : 'rgba(255,255,255,0.03)',
                        color: subStyle.captionPreset === p.id ? 'var(--color-primary)' : 'var(--color-text-muted)',
                        fontSize: '0.72rem',
                        cursor: 'pointer',
                        textAlign: 'center',
                        transition: 'all 0.15s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>{p.label}</span>
                      <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>{p.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Highlight Color */}
              <div className="style-control-group">
                <label>Highlight Color</label>
                <input
                  type="color"
                  className="style-input"
                  style={{ padding: '2px', height: '38px', width: '100%', cursor: 'pointer' }}
                  value={subStyle.highlightColor}
                  onChange={(e) => setSubStyle({ ...subStyle, highlightColor: e.target.value })}
                />
              </div>

              <div className="style-control-group">
                <label>Text Color</label>
                <input 
                  type="color" 
                  className="style-input"
                  style={{ padding: '2px', height: '38px', width: '100%', cursor: 'pointer' }}
                  value={subStyle.color}
                  onChange={(e) => setSubStyle({ ...subStyle, color: e.target.value })}
                />
              </div>

              <div className="style-control-group" style={{ gridColumn: 'span 2' }}>
                <label>Font Family</label>
                <select 
                  className="style-select"
                  value={subStyle.fontFamily}
                  onChange={(e) => setSubStyle({ ...subStyle, fontFamily: e.target.value })}
                >
                  <option value="'Outfit', sans-serif">Outfit (Neon Default)</option>
                  <option value="Arial, sans-serif">Arial</option>
                  <option value="'JetBrains Mono', monospace">JetBrains Mono</option>
                  <option value="Impact, Charcoal, sans-serif">Impact (Meme Style)</option>
                  <option value="'Times New Roman', serif">Times New Roman</option>
                </select>
              </div>

              <div className="style-control-group" style={{ gridColumn: 'span 2' }}>
                <label>Font Size ({subStyle.fontSize}px)</label>
                <input 
                  type="range" 
                  min="14" 
                  max="64" 
                  value={subStyle.fontSize} 
                  onChange={(e) => setSubStyle({ ...subStyle, fontSize: Number(e.target.value) })}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
              </div>

              <div className="style-control-group">
                <label>Background</label>
                <select 
                  className="style-select"
                  value={subStyle.backgroundColor}
                  onChange={(e) => setSubStyle({ ...subStyle, backgroundColor: e.target.value })}
                >
                  <option value="rgba(0, 0, 0, 0.75)">Opaque Black (75%)</option>
                  <option value="rgba(0, 0, 0, 0.4)">Translucent Black (40%)</option>
                  <option value="transparent">None (Transparent)</option>
                  <option value="rgba(139, 92, 246, 0.6)">Translucent Violet</option>
                </select>
              </div>

              <div className="style-control-group" style={{ gridColumn: 'span 2', marginTop: '8px' }}>
                <label>Vertical Position (Bottom offset: {subStyle.verticalPosition}%)</label>
                <input 
                  type="range" 
                  min="5" 
                  max="85" 
                  value={subStyle.verticalPosition} 
                  onChange={(e) => setSubStyle({ ...subStyle, verticalPosition: Number(e.target.value) })}
                  style={{ accentColor: 'var(--color-primary)' }}
                />
              </div>

            </div>
          )}

        {/* Tab 3: Settings Panel */}
        {activeTab === 'settings' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="style-control-group">
              <label>Whisper Model ID / Repo ID</label>
              <input 
                type="text" 
                className="style-input"
                value={whisperModel}
                onChange={(e) => setWhisperModel(e.target.value)}
                placeholder="e.g. deepdml/faster-whisper-large-v3-turbo-ct2"
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', lineHeight: '1.3' }}>
                You can use any converted model (e.g. <code>deepdml/faster-whisper-large-v3-turbo-ct2</code> or <code>voxta/faster-whisper-large-v3-turbo-int8</code>).
              </span>
            </div>

            <div className="style-control-group">
              <label>Inference Device</label>
              <select 
                className="style-select"
                value={whisperDevice}
                onChange={(e) => setWhisperDevice(e.target.value)}
              >
                <option value="cuda">CUDA (Nvidia GPU - Fast)</option>
                <option value="cpu">CPU (Slow fallback)</option>
                <option value="auto">Auto-detect</option>
              </select>
            </div>

            <div className="style-control-group">
              <label>Compute Type</label>
              <select 
                className="style-select"
                value={whisperComputeType}
                onChange={(e) => setWhisperComputeType(e.target.value)}
              >
                <option value="float16">Float16 (Best for modern GPUs)</option>
                <option value="int8_float16">Int8 Float16 (Optimized memory)</option>
                <option value="int8">Int8 (Best for CPU / low VRAM)</option>
              </select>
            </div>

            <button 
              className="btn btn-primary"
              disabled={isSavingSettings}
              onClick={handleSaveSettings}
              style={{ marginTop: '8px' }}
            >
              {isSavingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        )}

        {/* Tab 4: Clip Properties Editor */}
        {activeTab === 'properties' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {selectedClip ? (
              <>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-main)', marginBottom: '8px' }}>
                  Clip Properties
                </h3>
                
                <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginBottom: '12px', wordBreak: 'break-all' }}>
                  <strong>Type:</strong> <span style={{ textTransform: 'capitalize', color: 'var(--color-primary)' }}>{selectedClip.type}</span>
                  <br />
                  <strong>File:</strong> {selectedClip.original_path.split('\\').pop()?.split('/').pop()}
                </div>

                {/* Video Rotation Control (only for video clips) */}
                {selectedClip.type === 'video' && (
                  <div className="style-control-group">
                    <label>Video Rotation</label>
                    <select
                      className="style-select"
                      value={selectedClip.rotation || 0}
                      onChange={(e) => onUpdateClipProperties(selectedClip.id, { rotation: Number(e.target.value) })}
                    >
                      <option value={0}>0° (Default)</option>
                      <option value={90}>90° Clockwise</option>
                      <option value={180}>180°</option>
                      <option value={270}>270° Clockwise</option>
                    </select>
                  </div>
                )}

                {/* Clip Volume Control */}
                <div className="style-control-group">
                  <label>Clip Volume multiplier ({Math.round((selectedClip.volume ?? 1.0) * 100)}%)</label>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={selectedClip.volume ?? 1.0}
                    onChange={(e) => onUpdateClipProperties(selectedClip.id, { volume: Number(e.target.value) })}
                    style={{ accentColor: 'var(--color-primary)' }}
                  />
                </div>

                {/* Timing controls */}
                <h4 style={{ fontSize: '0.85rem', color: 'var(--color-text-main)', marginTop: '12px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '4px' }}>
                  Timing Parameters (seconds)
                </h4>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div className="style-control-group">
                    <label>Timeline Start</label>
                    <input
                      type="number"
                      step="0.1"
                      className="style-input"
                      value={selectedClip.timeline_start}
                      onChange={(e) => onUpdateClipProperties(selectedClip.id, { timeline_start: Math.max(0, Number(e.target.value)) })}
                    />
                  </div>
                  <div className="style-control-group">
                    <label>Duration</label>
                    <input
                      type="number"
                      step="0.1"
                      className="style-input"
                      value={selectedClip.duration}
                      onChange={(e) => onUpdateClipProperties(selectedClip.id, { duration: Math.max(0.1, Number(e.target.value)) })}
                    />
                  </div>
                </div>

                <div className="style-control-group">
                  <label>Source Trim Start (In point)</label>
                  <input
                    type="number"
                    step="0.1"
                    className="style-input"
                    value={selectedClip.start_time}
                    onChange={(e) => onUpdateClipProperties(selectedClip.id, { start_time: Math.max(0, Number(e.target.value)) })}
                  />
                </div>
              </>
            ) : (
              <div className="empty-state">
                <Sliders size={48} />
                <h3>No Clip Selected</h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                  Click a clip on the timeline track below to edit its properties.
                </p>
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
};
