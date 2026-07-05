import os
import sys
import logging
from typing import List, Dict, Any

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("TranscriptionService")

# Global model cache to avoid reloading the model on every request
_model_instance = None
_current_model_id = None
_current_device = None
_current_compute_type = None

def get_whisper_model(model_size: str, device: str, compute_type: str):
    global _model_instance, _current_model_id, _current_device, _current_compute_type
    
    # Check if we can reuse the existing loaded model
    if (_model_instance is not None 
            and _current_model_id == model_size 
            and _current_device == device 
            and _current_compute_type == compute_type):
        return _model_instance

    logger.info(f"Loading/reloading Whisper model: size={model_size}, device={device}, compute_type={compute_type}")
    
    from faster_whisper import WhisperModel

    try:
        # Load the model with specified config
        _model_instance = WhisperModel(
            model_size,
            device=device,
            compute_type=compute_type
        )
        _current_model_id = model_size
        _current_device = device
        _current_compute_type = compute_type
        logger.info("Successfully loaded Whisper model.")
        return _model_instance
    except Exception as e:
        logger.warning(f"Failed to load Whisper on {device} ({compute_type}): {e}.")
        if device == "cuda":
            logger.info("Falling back to CPU...")
            # Try load on CPU as fallback
            return get_whisper_model(model_size, device="cpu", compute_type="int8")
        else:
            raise e


class TranscriptionService:
    @staticmethod
    def transcribe(
        audio_path: str, 
        language: str = None,
        model_size: str = "deepdml/faster-whisper-large-v3-turbo-ct2",
        device: str = "cuda",
        compute_type: str = "float16"
    ) -> List[Dict[str, Any]]:
        """
        Transcribe an audio file and return a list of segments with timing.
        """
        if not os.path.exists(audio_path):
            raise FileNotFoundError(f"Audio file not found: {audio_path}")
            
        logger.info(f"Transcribing audio file: {audio_path}")
        
        # Import dynamically here to delay importing heavy libraries until needed
        from faster_whisper import WhisperModel
        
        model = get_whisper_model(model_size, device, compute_type)
        
        # Transcribe with word-level timestamps for karaoke-style highlighting
        segments, info = model.transcribe(
            audio_path, 
            language=language,
            beam_size=5,
            word_timestamps=True  # Required for word-by-word highlighting
        )
        
        logger.info(f"Detected language '{info.language}' with probability {info.language_probability:.2f}")
        
        result = []
        for segment in segments:
            words = []
            if segment.words:
                for w in segment.words:
                    words.append({
                        "word": w.word,
                        "start": w.start,
                        "end": w.end,
                        "probability": w.probability
                    })
            result.append({
                "id": segment.id,
                "start": segment.start,
                "end": segment.end,
                "text": segment.text.strip(),
                "words": words
            })
            
        logger.info(f"Transcription completed. Generated {len(result)} segments with word timestamps.")
        return result

# Simple CLI test runner
if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python transcription.py <path_to_audio_file>")
        sys.exit(1)
        
    try:
        from faster_whisper import WhisperModel
        segments = TranscriptionService.transcribe(sys.argv[1])
        for seg in segments:
            print(f"[{seg['start']:.2f}s -> {seg['end']:.2f}s]: {seg['text']}")
    except Exception as ex:
        print(f"Error: {ex}")
