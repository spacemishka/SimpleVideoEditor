import os
import json
import logging
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import List, Optional, Dict, Any

from services.transcription import TranscriptionService
from services.video_engine import VideoEngine

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("SimpleVideoEditorAPI")

SETTINGS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "settings.json")

def load_settings_dict() -> dict:
    defaults = {
        "whisper_model": "deepdml/faster-whisper-large-v3-turbo-ct2",
        "whisper_device": "cuda",
        "whisper_compute_type": "float16"
    }
    if not os.path.exists(SETTINGS_FILE):
        return defaults
    try:
        with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            for k, v in defaults.items():
                if k not in data:
                    data[k] = v
            return data
    except Exception as e:
        logger.error(f"Failed to read settings: {e}")
        return defaults

def save_settings_dict(data: dict):
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except Exception as e:
        logger.error(f"Failed to write settings: {e}")

class SettingsModel(BaseModel):
    whisper_model: str
    whisper_device: str
    whisper_compute_type: str

app = FastAPI(title="Simple Video Editor API")

# Configure CORS so Electron window can communicate
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Ensure cache directory exists and mount it
VideoEngine.ensure_cache_dir()
cache_absolute_path = VideoEngine.CACHE_DIR
app.mount("/cache", StaticFiles(directory=cache_absolute_path), name="cache")

class ImportRequest(BaseModel):
    file_path: str

class TranscribeRequest(BaseModel):
    audio_path: str
    language: Optional[str] = None

class VideoClipModel(BaseModel):
    source_file: str
    start_time: float
    end_time: float
    rotation: Optional[int] = 0
    volume: Optional[float] = 1.0

class AudioClipModel(BaseModel):
    source_file: str
    start_time: float
    end_time: float
    volume: float

class RenderRequest(BaseModel):
    video_clips: List[VideoClipModel]
    audio_clips: List[AudioClipModel]
    output_path: str
    preset: str
    subtitles: Optional[List[Dict[str, Any]]] = None
    sub_style: Optional[Dict[str, Any]] = None

class SaveProjectRequest(BaseModel):
    project_path: str
    project_data: Dict[str, Any]

@app.get("/health")
def health():
    return {"status": "ok", "cuda_available": VideoEngine.check_nvenc_support()}

@app.post("/api/import")
def import_media(req: ImportRequest):
    clean_path = req.file_path.strip('\'"')
    logger.info(f"Import request received for: {clean_path}")
    if not os.path.exists(clean_path):
        raise HTTPException(status_code=404, detail="File not found on system")
        
    try:
        # Get details
        info = VideoEngine.get_media_info(clean_path)
        
        # Generate proxies
        video_proxy, audio_proxy = VideoEngine.generate_proxy(clean_path)
        
        # Extract visual waveform peaks
        waveform_peaks = []
        if audio_proxy:
            waveform_peaks = VideoEngine.get_audio_waveform(audio_proxy, num_peaks=500)
            
        # Standardize paths to urls / relative cache keys for web view access
        video_proxy_url = f"/cache/{os.path.basename(video_proxy)}" if video_proxy else ""
        audio_proxy_url = f"/cache/{os.path.basename(audio_proxy)}" if audio_proxy else ""
        
        return {
            "original_path": clean_path,
            "video_proxy_path": video_proxy,
            "audio_proxy_path": audio_proxy,
            "video_proxy_url": video_proxy_url,
            "audio_proxy_url": audio_proxy_url,
            "duration": info["duration"],
            "width": info["width"],
            "height": info["height"],
            "fps": info["fps"],
            "has_video": info["has_video"],
            "has_audio": info["has_audio"],
            "waveform": waveform_peaks
        }
    except Exception as e:
        logger.error(f"Error importing media: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/transcribe")
def transcribe_media(req: TranscribeRequest):
    logger.info(f"Transcription request for: {req.audio_path}")
    if not os.path.exists(req.audio_path):
        raise HTTPException(status_code=404, detail="Audio file not found on system")
        
    try:
        settings = load_settings_dict()
        segments = TranscriptionService.transcribe(
            audio_path=req.audio_path,
            language=req.language,
            model_size=settings.get("whisper_model", "deepdml/faster-whisper-large-v3-turbo-ct2"),
            device=settings.get("whisper_device", "cuda"),
            compute_type=settings.get("whisper_compute_type", "float16")
        )
        return {"segments": segments}
    except Exception as e:
        logger.error(f"Error in transcription: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/settings")
def get_settings():
    return load_settings_dict()

@app.post("/api/settings")
def update_settings(settings: SettingsModel):
    save_settings_dict(settings.model_dump())
    return {"status": "success", "settings": load_settings_dict()}

@app.post("/api/render")
def render_timeline(req: RenderRequest):
    logger.info(f"Render timeline request. Preset: {req.preset}, Output: {req.output_path}")
    try:
        video_clips_dict = [clip.model_dump() for clip in req.video_clips]
        audio_clips_dict = [clip.model_dump() for clip in req.audio_clips]
        
        output_file = VideoEngine.compile_render(
            video_clips_dict,
            audio_clips_dict,
            req.output_path,
            req.preset,
            subtitles=req.subtitles,
            sub_style=req.sub_style
        )
        return {"status": "success", "output_path": output_file}
    except Exception as e:
        logger.error(f"Error in rendering: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/project/save")
def save_project(req: SaveProjectRequest):
    logger.info(f"Saving project configuration to: {req.project_path}")
    try:
        with open(req.project_path, "w", encoding="utf-8") as f:
            json.dump(req.project_data, f, indent=2)
        return {"status": "success"}
    except Exception as e:
        logger.error(f"Error saving project: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/project/load")
def load_project(project_path: str):
    logger.info(f"Loading project configuration from: {project_path}")
    if not os.path.exists(project_path):
        raise HTTPException(status_code=404, detail="Project file not found")
    try:
        with open(project_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data
    except Exception as e:
        logger.error(f"Error loading project: {e}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    # Start on localhost:8000
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=False)
