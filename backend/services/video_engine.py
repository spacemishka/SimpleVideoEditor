import os
import subprocess
import json
import logging
import re
from typing import List, Dict, Any, Tuple, Optional

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("VideoEngine")

class VideoEngine:
    CACHE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "cache")
    
    @classmethod
    def ensure_cache_dir(cls):
        os.makedirs(cls.CACHE_DIR, exist_ok=True)

    @classmethod
    def check_nvenc_support(cls) -> bool:
        """
        Check if Nvidia hardware acceleration (nvenc) is available in ffmpeg.
        """
        try:
            result = subprocess.run(
                ["ffmpeg", "-encoders"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                check=True
            )
            return "h264_nvenc" in result.stdout
        except Exception as e:
            logger.warning(f"Failed to query ffmpeg encoders: {e}")
            return False

    @classmethod
    def get_media_info(cls, file_path: str) -> Dict[str, Any]:
        """
        Retrieve media info (duration, resolution, fps) using ffprobe.
        """
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"Media file not found: {file_path}")

        cmd = [
            "ffprobe",
            "-v", "quiet",
            "-print_format", "json",
            "-show_format",
            "-show_streams",
            file_path
        ]
        
        try:
            result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=True)
            data = json.loads(result.stdout)
            
            info = {
                "duration": 0.0,
                "has_video": False,
                "has_audio": False,
                "width": 0,
                "height": 0,
                "fps": 0.0
            }
            
            # Format info
            if "format" in data and "duration" in data["format"]:
                info["duration"] = float(data["format"]["duration"])
                
            # Streams info
            for stream in data.get("streams", []):
                codec_type = stream.get("codec_type")
                if codec_type == "video":
                    info["has_video"] = True
                    info["width"] = int(stream.get("width", 0))
                    info["height"] = int(stream.get("height", 0))
                    
                    # FPS calculation
                    fps_str = stream.get("r_frame_rate", "0/0")
                    if "/" in fps_str:
                        num, den = map(int, fps_str.split("/"))
                        if den > 0:
                            info["fps"] = num / den
                elif codec_type == "audio":
                    info["has_audio"] = True
                    
            return info
        except Exception as e:
            logger.error(f"Failed to probe file {file_path}: {e}")
            raise e

    @classmethod
    def generate_proxy(cls, input_path: str, progress_callback=None) -> Tuple[str, str]:
        """
        Generate a 720p H.264 video proxy and a WAV audio proxy.
        Returns (video_proxy_path, audio_proxy_path).
        """
        cls.ensure_cache_dir()
        base_name = os.path.splitext(os.path.basename(input_path))[0]
        video_proxy_path = os.path.join(cls.CACHE_DIR, f"{base_name}_proxy.mp4")
        audio_proxy_path = os.path.join(cls.CACHE_DIR, f"{base_name}_proxy.wav")

        info = cls.get_media_info(input_path)
        
        # 1. Generate Video Proxy if it doesn't exist
        if not os.path.exists(video_proxy_path) and info["has_video"]:
            logger.info(f"Generating video proxy for: {input_path}")
            
            # Hardware acceleration check
            has_nvenc = cls.check_nvenc_support()
            
            # Base command
            cmd = ["ffmpeg", "-y"]
            if has_nvenc:
                # Use hardware-accelerated decode & encode
                # Note: -hwaccel cuda can speed up decoding but requires specific stream support.
                # To be safe, we just use h264_nvenc for fast encoding.
                cmd += ["-i", input_path, "-vf", "scale=-2:720", "-c:v", "h264_nvenc", "-preset", "fast", "-c:a", "aac", "-b:a", "128k", video_proxy_path]
            else:
                # CPU encode
                cmd += ["-i", input_path, "-vf", "scale=-2:720", "-c:v", "libx264", "-crf", "26", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k", video_proxy_path]

            logger.info(f"Executing: {' '.join(cmd)}")
            subprocess.run(cmd, check=True)
            logger.info("Video proxy created successfully.")
        elif not info["has_video"]:
            # If input is purely audio, we don't make a video proxy
            video_proxy_path = ""

        # 2. Generate Audio Proxy (WAV) if it doesn't exist
        if not os.path.exists(audio_proxy_path) and info["has_audio"]:
            logger.info(f"Generating audio proxy for: {input_path}")
            cmd = [
                "ffmpeg", "-y",
                "-i", input_path,
                "-vn",
                "-acodec", "pcm_s16le",
                "-ar", "16000", # 16kHz for Whisper and visual waveform
                "-ac", "1",
                audio_proxy_path
            ]
            logger.info(f"Executing: {' '.join(cmd)}")
            subprocess.run(cmd, check=True)
            logger.info("Audio proxy created successfully.")
        elif not info["has_audio"]:
            audio_proxy_path = ""

        return video_proxy_path, audio_proxy_path

    @classmethod
    def get_audio_waveform(cls, audio_path: str, num_peaks: int = 500) -> List[float]:
        """
        Reads the audio file, downsamples, and extracts waveform peaks.
        Returns a list of floats representing volume levels (between 0.0 and 1.0).
        """
        if not os.path.exists(audio_path):
            return []

        # Run ffmpeg to dump mono 16-bit PCM at 8000Hz to stdout
        cmd = [
            "ffmpeg",
            "-v", "quiet",
            "-i", audio_path,
            "-f", "s16le",
            "-ac", "1",
            "-ar", "8000",
            "-"
        ]
        
        try:
            process = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
            
            # Read all raw PCM bytes
            raw_data = process.stdout.read()
            process.wait()
            
            import numpy as np
            # Convert bytes to 16-bit integers
            samples = np.frombuffer(raw_data, dtype=np.int16)
            
            if len(samples) == 0:
                return []
                
            # Normalize to absolute values between 0.0 and 1.0
            abs_samples = np.abs(samples) / 32768.0
            
            # Split samples into chunks and find max in each chunk
            chunks = np.array_split(abs_samples, num_peaks)
            peaks = [float(np.max(chunk)) if len(chunk) > 0 else 0.0 for chunk in chunks]
            
            return peaks
        except Exception as e:
            logger.error(f"Error extracting waveform: {e}")
            return []

    @staticmethod
    def _format_srt_time(seconds: float) -> str:
        hours = int(seconds // 3600)
        minutes = int((seconds % 3600) // 60)
        secs = int(seconds % 60)
        milliseconds = int((seconds - int(seconds)) * 1000)
        return f"{hours:02d}:{minutes:02d}:{secs:02d},{milliseconds:03d}"

    @classmethod
    def _generate_srt_content(cls, subtitles: List[Dict[str, Any]]) -> str:
        content = ""
        for i, sub in enumerate(subtitles):
            start = sub.get("start", 0.0)
            end = sub.get("end", 0.0)
            text = sub.get("text", "")
            content += f"{i+1}\n"
            content += f"{cls._format_srt_time(start)} --> {cls._format_srt_time(end)}\n"
            content += f"{text}\n\n"
        return content

    # ------------------------------------------------------------------ #
    # Local fonts cache directory  (cache/fonts/ next to the backend)    #
    # ------------------------------------------------------------------ #
    FONTS_DIR = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "cache", "fonts"
    )

    # Mapping: normalised family name  →  Google Fonts family query string
    _GOOGLE_FONT_FAMILIES = {
        "outfit":        "Outfit",
        "jetbrainsmono": "JetBrains+Mono",
        "inter":         "Inter",
    }

    @classmethod
    def _download_google_font(cls, family_query: str, clean_name: str) -> Optional[str]:
        """
        Download a Google Font TTF via the Google Fonts CSS2 API.
        Returns the local file path on success, or None on failure.
        """
        import urllib.request
        os.makedirs(cls.FONTS_DIR, exist_ok=True)

        for weight in ("700", "400"):
            dest_name = f"{clean_name}_{weight}.ttf"
            dest_path = os.path.join(cls.FONTS_DIR, dest_name)
            if os.path.exists(dest_path) and os.path.getsize(dest_path) > 1000:
                return dest_path

            css_url = (
                f"https://fonts.googleapis.com/css2?family={family_query}"
                f":wght@{weight}&display=swap"
            )
            try:
                req = urllib.request.Request(css_url)
                with urllib.request.urlopen(req, timeout=10) as resp:
                    css_text = resp.read().decode("utf-8")

                # Extract the font file URL from the CSS
                font_url_match = re.search(
                    r"src:\s*url\(([^)]+\.(?:ttf|otf))\)", css_text
                )
                if not font_url_match:
                    font_url_match = re.search(
                        r"src:\s*url\(([^)]+\.(?:woff2|woff))\)", css_text
                    )
                if not font_url_match:
                    logger.warning(
                        f"Could not parse font URL from Google Fonts CSS for {family_query}"
                    )
                    continue

                font_url = font_url_match.group(1)
                logger.info(f"Downloading Google Font: {font_url} -> {dest_path}")
                urllib.request.urlretrieve(font_url, dest_path)  # noqa: S310
                if os.path.exists(dest_path) and os.path.getsize(dest_path) > 1000:
                    return dest_path
                else:
                    if os.path.exists(dest_path):
                        os.remove(dest_path)
            except Exception as exc:
                logger.warning(
                    f"Failed to download Google Font {family_query} weight {weight}: {exc}"
                )

        return None

    @classmethod
    def _get_font_path(cls, font_family: str) -> str:
        """
        Resolve a CSS font-family string to a .ttf/.otf file path.

        Resolution order:
          1. Local fonts cache  (cache/fonts/)  — downloaded on first use
          2. Download from Google Fonts API     — auto on first use
          3. Windows system fonts  (C:\\Windows\\Fonts)
          4. Windows user fonts    (%LOCALAPPDATA%\\Microsoft\\Windows\\Fonts)
          5. Hard fallback  → bold Arial
        """
        clean_name = (
            font_family.split(",")[0]
            .strip()
            .replace("'", "")
            .replace('"', "")
            .lower()
            .replace(" ", "")
        )

        # ── 1. Check local fonts cache ─────────────────────────────────
        if os.path.isdir(cls.FONTS_DIR):
            cached = None
            for fname in os.listdir(cls.FONTS_DIR):
                if not fname.lower().endswith((".ttf", ".otf")):
                    continue
                fname_norm = fname.lower().replace("-", "").replace("_", "").replace(" ", "")
                if clean_name in fname_norm:
                    full = os.path.join(cls.FONTS_DIR, fname)
                    if "700" in fname_norm or "bold" in fname_norm:
                        return full          # bold found → done
                    cached = full           # remember regular weight
            if cached:
                return cached

        # ── 2. Try downloading from Google Fonts ───────────────────────
        gf_family = cls._GOOGLE_FONT_FAMILIES.get(clean_name)
        if gf_family:
            result = cls._download_google_font(gf_family, clean_name)
            if result:
                logger.info(f"Using downloaded Google Font: {result}")
                return result

        # ── 3 & 4. Search system + user font directories ───────────────
        font_dirs = [
            "C:\\Windows\\Fonts",
            os.path.join(
                os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts"
            ),
        ]

        def _scan(dirs, prefer_bold: bool) -> Optional[str]:
            for font_dir in dirs:
                if not font_dir or not os.path.isdir(font_dir):
                    continue
                try:
                    entries = os.listdir(font_dir)
                except Exception:
                    continue
                for fname in entries:
                    if not fname.lower().endswith((".ttf", ".otf")):
                        continue
                    fname_norm = (
                        fname.lower()
                        .replace("-", "").replace("_", "").replace(" ", "")
                    )
                    if clean_name not in fname_norm:
                        continue
                    is_bold = "bold" in fname_norm
                    if prefer_bold and is_bold:
                        return os.path.join(font_dir, fname)
                    if not prefer_bold and not is_bold:
                        return os.path.join(font_dir, fname)
            return None

        result = _scan(font_dirs, prefer_bold=True) or _scan(font_dirs, prefer_bold=False)
        if result:
            return result

        # ── 5. Hard fallback ───────────────────────────────────────────
        fallback = "C:\\Windows\\Fonts\\arialbd.ttf"
        return fallback if os.path.exists(fallback) else "C:\\Windows\\Fonts\\arial.ttf"

    @classmethod
    def _parse_css_color(cls, color_str: str) -> Tuple[int, int, int, int]:
        if not color_str:
            return (255, 255, 255, 255)
        color_str = color_str.strip()
        if color_str.startswith("#"):
            h = color_str.lstrip("#")
            if len(h) == 6:
                return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
            elif len(h) == 8:
                return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16))
        elif color_str.startswith("rgb"):
            import re
            m = re.match(r'rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)', color_str)
            if m:
                r = int(m.group(1))
                g = int(m.group(2))
                b = int(m.group(3))
                a_str = m.group(4)
                a = int(float(a_str) * 255) if a_str else 255
                return (r, g, b, a)
        return (255, 255, 255, 255)

    @classmethod
    def _generate_overlay_images(
        cls,
        subtitles: List[Dict[str, Any]],
        width: int,
        height: int,
        sub_style: Optional[Dict[str, Any]],
        video_clips: List[Dict[str, Any]],
        temp_dir: str
    ) -> str:
        """
        Generate transparent overlay PNGs for subtitles and create the concat script file.
        Returns the path to the concat_list.txt file.
        """
        from PIL import Image, ImageDraw, ImageFont
        
        # 1. Ensure temp dir exists
        os.makedirs(temp_dir, exist_ok=True)
        
        # 2. Get font and styling options
        preset_name = sub_style.get("captionPreset", "boxed") if sub_style else "boxed"
        font_family = sub_style.get("fontFamily", "Arial") if sub_style else "Arial"
        css_px = float(sub_style.get("fontSize", 52)) if sub_style else 52
        
        # We use 2x supersampling to achieve smooth, high-quality anti-aliasing
        scale_factor = 2
        super_width = width * scale_factor
        super_height = height * scale_factor
        
        # Scale font size relative to video height (design reference: 1080p height)
        font_size = max(8, int(css_px * super_height / 1080))
        
        # Find bold/regular font paths
        font_path = cls._get_font_path(font_family)
        logger.info(f"Subtitle font resolved: '{font_family}' -> {font_path}")
        
        # Load fonts
        try:
            # Default to drawing with bold for subtitle styling impact
            font = ImageFont.truetype(font_path, font_size)
            font_active = ImageFont.truetype(font_path, int(font_size * 1.08))
        except Exception as e:
            logger.warning(f"Failed to load true font {font_path}: {e}. Falling back to default.")
            font = ImageFont.load_default()
            font_active = font
            
        # Parse colors
        text_color = cls._parse_css_color(sub_style.get("color", "#ffffff") if sub_style else "#ffffff")
        bg_color = cls._parse_css_color(sub_style.get("backgroundColor", "rgba(0,0,0,0.75)") if sub_style else "rgba(0,0,0,0.75)")
        highlight_color = cls._parse_css_color(sub_style.get("highlightColor", "#FFE600") if sub_style else "#FFE600")
        
        # Padding & spacing params
        pad_x = int(font_size * 0.4)
        pad_y = int(font_size * 0.12)
        margin_x = int(font_size * 0.18)
        margin_y = int(font_size * 0.3)
        
        # Compute video total duration from clips
        video_duration = 0.0
        for clip in video_clips:
            dur = clip.get("end_time", 0.0) - clip.get("start_time", 0.0)
            video_duration += dur
            
        # 3. Create list of timed subtitle states
        states = []
        current_time = 0.0
        sorted_subs = sorted(subtitles, key=lambda x: x.get("start", 0.0))
        
        for sub in sorted_subs:
            sub_start = sub.get("start", 0.0)
            sub_end = sub.get("end", 0.0)
            
            # Clamp to video duration
            if sub_start >= video_duration:
                break
            if sub_end > video_duration:
                sub_end = video_duration
                
            # Silence gap
            if sub_start > current_time:
                states.append({
                    "start": current_time,
                    "end": sub_start,
                    "is_blank": True,
                    "sub": None,
                    "active_word_idx": None
                })
                current_time = sub_start
                
            words = sub.get("words", [])
            if not words:
                states.append({
                    "start": sub_start,
                    "end": sub_end,
                    "is_blank": False,
                    "sub": sub,
                    "active_word_idx": None
                })
                current_time = sub_end
            else:
                N = len(words)
                for idx in range(N):
                    # We stretch word intervals so highlighting stays continuous
                    w_start = sub_start if idx == 0 else words[idx].get("start", sub_start)
                    w_end = sub_end if idx == N - 1 else words[idx+1].get("start", sub_end)
                    
                    # Ensure non-zero duration
                    if w_start >= w_end:
                        w_end = w_start + 0.05
                        
                    # Clamp word timings
                    if w_start >= video_duration:
                        break
                    if w_end > video_duration:
                        w_end = video_duration
                        
                    states.append({
                        "start": w_start,
                        "end": w_end,
                        "is_blank": False,
                        "sub": sub,
                        "active_word_idx": idx
                    })
                current_time = sub_end
                
        # Final gap to end of video
        if video_duration > current_time:
            states.append({
                "start": current_time,
                "end": video_duration,
                "is_blank": True,
                "sub": None,
                "active_word_idx": None
            })
            
        # 4. Generate subtitle images
        # Write blank.png (shared across all silent states)
        blank_img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        blank_img.save(os.path.join(temp_dir, "blank.png"), "PNG")
        
        # Keep track of unique image files generated
        generated_count = 0
        
        for state_idx, state in enumerate(states):
            if state["is_blank"]:
                continue
                
            sub = state["sub"]
            active_word_idx = state["active_word_idx"]
            
            # Create a transparent overlay image at supersampled resolution
            img = Image.new("RGBA", (super_width, super_height), (0, 0, 0, 0))
            draw = ImageDraw.Draw(img)
            
            # Get words
            sub_words = sub.get("words", [])
            if not sub_words:
                sub_words = [{"word": sub.get("text", "")}]
                
            # Perform word-wrapping and absolute layout positioning
            lines = []
            current_line = []
            current_line_w = 0
            max_line_width = int(super_width * 0.85)
            
            line_h = font_size * 1.45

            # Compute a uniform box height from a reference string that covers
            # both full ascenders (A) and descenders (g). This keeps every word
            # box the same height, regardless of whether the word has commas,
            # descender letters (g/j/p/q/y), periods, etc.
            ref_bbox = draw.textbbox((0, 0), "Ag", font=font)
            ref_h = ref_bbox[3] - ref_bbox[1]
            ref_top = ref_bbox[1]
            uniform_block_h = ref_h + 2 * pad_y
            
            # Baseline offset for standard font
            dy_font = (line_h - ref_h) // 2 - ref_top
            
            # Reference metrics and baseline offset for active font
            ref_bbox_active = draw.textbbox((0, 0), "Ag", font=font_active)
            ref_h_active = ref_bbox_active[3] - ref_bbox_active[1]
            ref_top_active = ref_bbox_active[1]
            dy_font_active = (line_h - ref_h_active) // 2 - ref_top_active
            
            for idx, w_info in enumerate(sub_words):
                word_text = w_info.get("word", "").strip()
                if not word_text:
                    continue
                    
                is_active = (idx == active_word_idx)
                w_font = font_active if (is_active and preset_name in ("karaoke", "submagic")) else font
                
                # Measure size using textbbox
                bbox = draw.textbbox((0, 0), word_text, font=w_font)
                w_w = bbox[2] - bbox[0]
                w_h = bbox[3] - bbox[1]
                
                # Word layout box size (including padding for boxed mode)
                if preset_name == "boxed":
                    block_w = w_w + 2 * pad_x
                    block_h = uniform_block_h  # uniform: same height for all words
                else:
                    block_w = w_w
                    block_h = w_h
                    
                # Wrapping check
                if current_line_w + block_w > max_line_width and current_line:
                    lines.append((current_line, current_line_w - margin_x))
                    current_line = []
                    current_line_w = 0
                    
                current_line.append({
                    "text": word_text,
                    "idx": idx,
                    "w": w_w,
                    "h": w_h,
                    "block_w": block_w,
                    "block_h": block_h,
                    "is_active": is_active,
                    "font": w_font
                })
                current_line_w += block_w + margin_x
                
            if current_line:
                lines.append((current_line, current_line_w - margin_x))
                
            # Calculate lines total block height
            line_h = font_size * 1.45
            total_h = len(lines) * line_h + (len(lines) - 1) * margin_y
            vertical_pos = float(sub_style.get("verticalPosition", 12)) if sub_style else 12
            margin_bottom = int(super_height * (vertical_pos / 100.0))
            start_y = super_height - margin_bottom - total_h
            
            # --- Draw the elements ---
            # Draw single large backing box for classic or neon presets
            if preset_name in ("classic", "neon"):
                # Use standard bg_color for classic, and dark semi-transparent black for neon
                box_bg = bg_color if preset_name == "classic" else (0, 0, 0, 210)
                if box_bg[3] > 0:
                    padding_block = int(font_size * 0.4)
                    box_y0 = start_y - padding_block
                    box_y1 = start_y + total_h + padding_block
                    box_x0 = int(super_width * 0.08)
                    box_x1 = int(super_width * 0.92)
                    
                    if preset_name == "neon":
                        # neon style has a subtle violet border: rgba(139,92,246,0.3)
                        border_color = (139, 92, 246, 76)
                        draw.rounded_rectangle(
                            [box_x0, box_y0, box_x1, box_y1], 
                            radius=int(font_size * 0.35), 
                            fill=box_bg,
                            outline=border_color,
                            width=max(1, int(font_size * 0.03))
                        )
                    else:
                        draw.rounded_rectangle(
                            [box_x0, box_y0, box_x1, box_y1], 
                            radius=padding_block, 
                            fill=box_bg
                        )
                
            for line_idx, (line_words, line_w) in enumerate(lines):
                line_y = start_y + line_idx * (line_h + margin_y)
                x_pos = (super_width - line_w) // 2
                
                for w_item in line_words:
                    is_active = w_item["is_active"]
                    w_font = w_item["font"]
                    
                    if preset_name == "boxed":
                        # Draw individual rounded rectangle box for this word
                        w_bg = highlight_color if is_active else bg_color
                        w_fg = (0, 0, 0, 255) if is_active else text_color
                        
                        rx0 = x_pos
                        ry0 = line_y
                        rx1 = x_pos + w_item["block_w"]
                        ry1 = line_y + w_item["block_h"]
                        
                        # Draw word box background with rounded corners
                        draw.rounded_rectangle(
                            [rx0, ry0, rx1, ry1], 
                            radius=int(font_size * 0.2), 
                            fill=w_bg
                        )
                        
                        # Draw text centered inside the box using the reference baseline
                        if is_active and preset_name in ("karaoke", "submagic"):
                            ty = ry0 + (uniform_block_h - ref_h_active) // 2 - ref_top_active
                        else:
                            ty = ry0 + (uniform_block_h - ref_h) // 2 - ref_top
                        
                        tb = draw.textbbox((0, 0), w_item["text"], font=w_font)
                        tx = rx0 + pad_x - tb[0]
                        draw.text((tx, ty), w_item["text"], fill=w_fg, font=w_font)
                    else:
                        # Classic, Karaoke, Neon, Submagic (Text-only layouts)
                        # Determine word color
                        if is_active:
                            w_fg = highlight_color
                        elif preset_name in ("karaoke", "submagic") and w_item["idx"] < active_word_idx:
                            # Dim already spoken words (60% transparent)
                            w_fg = (text_color[0], text_color[1], text_color[2], 130)
                        elif preset_name == "submagic" and w_item["idx"] > active_word_idx:
                            # Dim upcoming words too (60% transparent)
                            w_fg = (text_color[0], text_color[1], text_color[2], 130)
                        else:
                            w_fg = text_color
                            
                        # Shared font-level vertical baseline alignment
                        if is_active and preset_name in ("karaoke", "submagic"):
                            ty = line_y + dy_font_active
                        else:
                            ty = line_y + dy_font
                            
                        # Neon glow (offsets scaled for 2x supersampling)
                        if preset_name == "neon" and is_active:
                            glow_color = (highlight_color[0], highlight_color[1], highlight_color[2], 90)
                            for ox, oy in [(-4,-4), (4,-4), (-4,4), (4,4), (0,-6), (0,6), (-6,0), (6,0)]:
                                draw.text((x_pos + ox, ty + oy), w_item["text"], fill=glow_color, font=w_font)
                                
                        # Simple drop shadow for readability (offsets scaled for 2x)
                        if preset_name in ("classic", "karaoke", "submagic"):
                            draw.text((x_pos + 4, ty + 4), w_item["text"], fill=(0, 0, 0, 200), font=w_font)
                            
                        draw.text((x_pos, ty), w_item["text"], fill=w_fg, font=w_font)
                        
                    x_pos += w_item["block_w"] + margin_x
                    
            # Downsample to target resolution using high-quality Lanczos filter for perfect antialiasing
            final_img = img.resize((width, height), Image.Resampling.LANCZOS)
            img_path = os.path.join(temp_dir, f"state_{state_idx}.png")
            final_img.save(img_path, "PNG")
            generated_count += 1
            
        # 5. Write the concat_list.txt script
        concat_lines = []
        for state_idx, state in enumerate(states):
            dur = state["end"] - state["start"]
            if dur <= 0:
                continue
            filename = f"state_{state_idx}.png" if not state["is_blank"] else "blank.png"
            concat_lines.append(f"file '{filename}'")
            concat_lines.append(f"duration {dur:.3f}")
            
        # Duplicate last line to satisfy concat demuxer format
        if concat_lines:
            concat_lines.append(concat_lines[-2])
            
        concat_script_path = os.path.join(temp_dir, "concat_list.txt")
        with open(concat_script_path, "w", encoding="utf-8") as f:
            f.write("\n".join(concat_lines))
            
        logger.info(f"Generated {generated_count} transparent overlay PNGs in {temp_dir}.")
        return concat_script_path

    @classmethod
    def compile_render(cls, video_clips: List[Dict[str, Any]], audio_clips: List[Dict[str, Any]], output_path: str, preset: str = "youtube_1080p", subtitles: Optional[List[Dict[str, Any]]] = None, sub_style: Optional[Dict[str, Any]] = None) -> str:
        """
        Compile the timeline clips using FFmpeg filtergraph.
        
        video_clips: list of { "source_file": str, "start_time": float, "end_time": float }
        audio_clips: list of { "source_file": str, "start_time": float, "end_time": float, "volume": float }
        """
        if not video_clips and not audio_clips:
            raise ValueError("No video or audio clips provided for rendering.")
            
        # Parse output resolutions from presets
        # Preset values: "youtube_1080p", "youtube_4k", "instagram_feed_1_1", "instagram_feed_4_5", "instagram_story_9_16"
        res_map = {
            "youtube_1080p": ("1920", "1080"),
            "youtube_4k": ("3840", "2160"),
            "instagram_feed_1_1": ("1080", "1080"),
            "instagram_feed_4_5": ("1080", "1350"),
            "instagram_story_9_16": ("1080", "1920")
        }
        
        width_str, height_str = res_map.get(preset, ("1920", "1080"))
        width = int(width_str)
        height = int(height_str)
        
        # Swap target width and height if the clips are rotated 90 or 270 degrees
        if video_clips:
            first_clip_rotation = video_clips[0].get("rotation", 0)
            if first_clip_rotation in (90, 270):
                width, height = height, width
                
        cls.ensure_cache_dir()
        temp_sub_dir = os.path.join(cls.CACHE_DIR, "temp_sub_render")
        concat_script_path = None
        
        if subtitles:
            try:
                concat_script_path = cls._generate_overlay_images(
                    subtitles, width, height, sub_style, video_clips, temp_sub_dir
                )
            except Exception as e:
                logger.error(f"Failed to generate subtitle overlay images: {e}", exc_info=True)
                
        cmd = ["ffmpeg", "-y"]
        
        # Build inputs list and assign input indices
        inputs = []
        input_index_map = {} # path -> index
        
        # Collect unique files to input them only once
        all_files = []
        for c in video_clips + audio_clips:
            file_path = c["source_file"]
            if file_path not in all_files:
                all_files.append(file_path)
                
        for file_path in all_files:
            cmd += ["-i", file_path]
            input_index_map[file_path] = len(input_index_map)
            
        # Add subtitles overlay input if present
        concat_input_idx = None
        if subtitles and concat_script_path:
            concat_input_idx = len(all_files)
            cmd += ["-f", "concat", "-safe", "0", "-i", concat_script_path]
            
        filter_complex = []
        video_outputs = []
        audio_outputs = []
        
        # 1. Process Video Clips
        for i, clip in enumerate(video_clips):
            in_idx = input_index_map[clip["source_file"]]
            start = clip["start_time"]
            end = clip["end_time"]
            rotation = clip.get("rotation", 0)
            
            # Map rotation degrees to FFmpeg filters
            rot_filter = ""
            if rotation == 90:
                rot_filter = "transpose=1,"
            elif rotation == 180:
                rot_filter = "hflip,vflip,"
            elif rotation == 270:
                rot_filter = "transpose=2,"
            
            # Trim, set PTS, apply rotation, and scale/pad to fit the preset canvas
            v_label = f"v{i}"
            # Scale preserving aspect ratio, then pad to exact canvas size (black bars if needed)
            # Using force_original_aspect_ratio=decrease ensures no stretching
            # iw/ih expression in pad keeps content centred
            filter_complex.append(
                f"[{in_idx}:v]trim=start={start}:end={end},setpts=PTS-STARTPTS,{rot_filter}"
                f"scale={width}:{height}:force_original_aspect_ratio=decrease:flags=lanczos,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black[{v_label}]"
            )
            video_outputs.append(f"[{v_label}]")
            
        # 2. Process Audio Clips
        for i, clip in enumerate(audio_clips):
            in_idx = input_index_map[clip["source_file"]]
            start = clip["start_time"]
            end = clip["end_time"]
            vol = clip.get("volume", 1.0)
            
            a_label = f"a{i}"
            filter_complex.append(
                f"[{in_idx}:a]atrim=start={start}:end={end},asetpts=PTS-STARTPTS,"
                f"volume={vol}[{a_label}]"
            )
            audio_outputs.append(f"[{a_label}]")
            
        # Concat video clips
        if video_outputs:
            v_concat_in = "".join(video_outputs)
            filter_complex.append(f"{v_concat_in}concat=n={len(video_outputs)}:v=1:a=0[v_out]")
        else:
            # Create a black background stream if no video clips
            filter_complex.append(f"color=c=black:s={width}x{height}:d=10[v_out]") # 10s default black
            
        # Concat or mix audio clips
        if audio_outputs:
            a_concat_in = "".join(audio_outputs)
            filter_complex.append(f"{a_concat_in}concat=n={len(audio_outputs)}:v=0:a=1[a_out]")
        else:
            # Create a silent audio stream if no audio clips
            filter_complex.append("anullsrc=r=44100:cl=stereo:d=10[a_out]")
            
        if subtitles and concat_input_idx is not None:
            # Overlay the transparent PNG subtitle stream onto the video stream
            filter_complex.append(f"[v_out][{concat_input_idx}:v]overlay=x=0:y=0[v_final_out]")
            video_map_label = "[v_final_out]"
            logger.info("Added FFmpeg overlay filter for subtitles PNG sequence.")
        else:
            video_map_label = "[v_out]"
            
        # Write filter graph to a script file to avoid Windows 32K command-line length limit.
        filter_script_path = os.path.join(
            os.path.dirname(output_path), "temp_render_filter.txt"
        )
        with open(filter_script_path, "w", encoding="utf-8") as f:
            f.write(";".join(filter_complex))

        cmd += ["-filter_complex_script", filter_script_path]
        cmd += ["-map", video_map_label, "-map", "[a_out]"]
        
        # Hardware acceleration encode fallback
        has_nvenc = cls.check_nvenc_support()
        if has_nvenc:
            cmd += ["-c:v", "h264_nvenc", "-preset", "fast"]
        else:
            cmd += ["-c:v", "libx264", "-preset", "veryfast"]
            
        cmd += ["-c:a", "aac", "-b:a", "192k", output_path]
        
        logger.info(f"Executing render (filter script: {filter_script_path})")
        try:
            subprocess.run(cmd, check=True)
        finally:
            # Always clean up the temporary filter script
            try:
                if os.path.exists(filter_script_path):
                    os.remove(filter_script_path)
            except Exception:
                pass
            # Always clean up the temporary subtitle PNG directory
            if temp_sub_dir and os.path.exists(temp_sub_dir):
                import shutil
                try:
                    shutil.rmtree(temp_sub_dir)
                except Exception:
                    pass
                 
        logger.info("Render finished successfully.")
        return output_path
