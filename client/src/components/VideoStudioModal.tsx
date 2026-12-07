import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Crop,
  EyeOff,
  Gauge,
  ImagePlus,
  Loader2,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Timer,
  Type,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { MediaSensitivitySheet, type MediaSensitivityFlag } from './PostControlsSheets';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl: string;
  previewUrl: string;
  durationSec: number;
}

export interface VideoStudioResult {
  file: File;
  musicTrack: MusicTrack | null;
  durationSec?: number;
}

interface VideoStudioModalProps {
  open: boolean;
  initialFile?: File | null;
  initialVideoUrl?: string | null;
  initialMusicTrack?: MusicTrack | null;
  initialDurationSec?: number | null;
  confirmLabel?: string;
  sensitivityFlags?: MediaSensitivityFlag[];
  onChangeSensitivity?: (next: MediaSensitivityFlag[]) => void;
  onClose: () => void;
  onSwitchToPost?: () => void;
  onComplete: (result: VideoStudioResult) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type StudioMode = 'reel' | 'live' | 'post';
type StudioStage = 'capture' | 'edit';
type EditorTool = 'crop' | 'cut' | 'sounds' | 'filters' | 'adjust' | 'speed' | 'text';
type TextPosition = 'top' | 'center' | 'bottom';
type CropAspect = 'original' | '1:1' | '4:5' | '16:9' | '9:16';

const CROP_ASPECT_RATIOS: Record<CropAspect, number | null> = {
  original: null,
  '1:1': 1,
  '4:5': 4 / 5,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};

const SAVED_SOUNDS_KEY = 'boo_saved_sounds_v1';

const VIDEO_FILTERS = [
  { id: 'none', label: 'Original', css: '', swatch: 'linear-gradient(135deg, #27272a, #52525b)' },
  { id: 'vibrant', label: 'Vibrant', css: 'saturate(1.38) contrast(1.08)', swatch: 'linear-gradient(135deg, #f97316, #ec4899)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.24) saturate(1.22) brightness(1.04)', swatch: 'linear-gradient(135deg, #f59e0b, #b45309)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(-14deg) saturate(1.14) brightness(1.02)', swatch: 'linear-gradient(135deg, #0ea5e9, #6366f1)' },
  { id: 'emerald', label: 'Boo Glow', css: 'hue-rotate(6deg) saturate(1.24) contrast(1.06) brightness(1.03)', swatch: 'linear-gradient(135deg, #10b981, #047857)' },
  { id: 'cinema', label: 'Cinema', css: 'contrast(1.18) saturate(0.84) brightness(0.95)', swatch: 'linear-gradient(135deg, #1e293b, #475569)' },
  { id: 'vintage', label: 'Vintage', css: 'sepia(0.38) contrast(1.08) brightness(0.96) saturate(0.9)', swatch: 'linear-gradient(135deg, #a16207, #78350f)' },
  { id: 'bw', label: 'B&W', css: 'grayscale(1) contrast(1.18)', swatch: 'linear-gradient(135deg, #18181b, #d4d4d8)' },
] as const;

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const DURATION_OPTIONS = [15, 30, 60] as const;
const TIMER_OPTIONS = [0, 3, 10] as const;
const TEXT_COLORS = ['#ffffff', '#10b981', '#fbbf24', '#f43f5e', '#38bdf8', '#111827'] as const;

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function loadSavedSounds(): MusicTrack[] {
  try {
    const raw = localStorage.getItem(SAVED_SOUNDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedSounds(tracks: MusicTrack[]) {
  try {
    localStorage.setItem(SAVED_SOUNDS_KEY, JSON.stringify(tracks.slice(0, 60)));
  } catch {
    // ignore quota errors
  }
}

function buildFilterString(
  filterId: string,
  brightness: number,
  contrast: number,
  saturation: number,
  retouch: boolean
): string {
  const preset = VIDEO_FILTERS.find((f) => f.id === filterId)?.css || '';
  const parts: string[] = [];
  if (preset) parts.push(preset);
  if (brightness !== 100) parts.push(`brightness(${(brightness / 100).toFixed(2)})`);
  if (contrast !== 100) parts.push(`contrast(${(contrast / 100).toFixed(2)})`);
  if (saturation !== 100) parts.push(`saturate(${(saturation / 100).toFixed(2)})`);
  if (retouch) parts.push('brightness(1.05) contrast(0.96) saturate(1.06)');
  return parts.join(' ').trim() || 'none';
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function VideoStudioModal({
  open,
  initialFile = null,
  initialVideoUrl = null,
  initialMusicTrack = null,
  initialDurationSec = null,
  confirmLabel = 'Next',
  sensitivityFlags,
  onChangeSensitivity,
  onClose,
  onSwitchToPost,
  onComplete,
  onToast,
}: VideoStudioModalProps) {
  const hasInitialMedia = Boolean(initialFile || initialVideoUrl);
  const bakedTrackIdRef = useRef<string | null>(null);
  const [localSensitivity, setLocalSensitivity] = useState<MediaSensitivityFlag[]>([]);
  const [sensitivitySheetOpen, setSensitivitySheetOpen] = useState(false);
  const activeSensitivity = sensitivityFlags ?? localSensitivity;
  const setSensitivity = onChangeSensitivity ?? setLocalSensitivity;

  const [studioMode, setStudioMode] = useState<StudioMode>('reel');
  const [stage, setStage] = useState<StudioStage>(hasInitialMedia ? 'edit' : 'capture');
  const [railExpanded, setRailExpanded] = useState(false);

  // Camera state
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [maxDuration, setMaxDuration] = useState<number>(30);
  const [timerSec, setTimerSec] = useState<number>(0);
  const [countdown, setCountdown] = useState<number>(0);
  const [recording, setRecording] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [captureQuickPanel, setCaptureQuickPanel] = useState<'none' | 'filters' | 'lighting'>('none');
  const [cameraZoom, setCameraZoom] = useState(1);
  const hwZoomRangeRef = useRef<{ min: number; max: number; supported: boolean }>({ min: 1, max: 5, supported: false });
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const lastCamTapRef = useRef<number>(0);

  // Media source for Stage 2 editor (supports both video and photo)
  const [sourceFile, setSourceFile] = useState<File | null>(initialFile);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [previewMuted, setPreviewMuted] = useState(false);

  // Editor controls
  const [activeTool, setActiveTool] = useState<EditorTool | null>(null);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [filterId, setFilterId] = useState<string>('none');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [retouch, setRetouch] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [overlayText, setOverlayText] = useState('');
  const [overlayColor, setOverlayColor] = useState<string>('#ffffff');
  const [overlayPos, setOverlayPos] = useState<TextPosition>('center');
  const [overlayPillBg, setOverlayPillBg] = useState(true);
  const [cropAspect, setCropAspect] = useState<CropAspect>('original');
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOffset, setCropOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [textCoords, setTextCoords] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const stageCanvasRef = useRef<HTMLDivElement | null>(null);
  const dragTextRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const isImageMedia = Boolean(
    sourceFile?.type.startsWith('image/') ||
      (videoObjectUrl && videoObjectUrl.startsWith('data:image/'))
  );

  // Music / Boo Sounds state (powered by Vibra_Music Apple Catalogue API)
  const [soundsOpen, setSoundsOpen] = useState(false);
  const [soundsTab, setSoundsTab] = useState<'for_you' | 'saved'>('for_you');
  const [soundQuery, setSoundQuery] = useState('');
  const [soundTracks, setSoundTracks] = useState<MusicTrack[]>([]);
  const [savedSounds, setSavedSounds] = useState<MusicTrack[]>(() => loadSavedSounds());
  const [loadingSounds, setLoadingSounds] = useState(false);
  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(null);
  const [originalVolume, setOriginalVolume] = useState(100);
  const [musicVolume, setMusicVolume] = useState(80);

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);

  // Refs
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const editVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgMusicAudioRef = useRef<HTMLAudioElement | null>(null);
  const createdUrlRef = useRef<string | null>(null);

  const filterCss = useMemo(
    () => buildFilterString(filterId, brightness, contrast, saturation, retouch),
    [filterId, brightness, contrast, saturation, retouch]
  );

  // Stop any audio preview helper
  const stopSoundPreview = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setPreviewingTrackId(null);
  }, []);

  const stopCameraStream = useCallback(() => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setRecording(false);
    setCountdown(0);
    setRecordElapsed(0);
    setCameraReady(false);
  }, []);

  // Reset state whenever modal opens
  useEffect(() => {
    if (!open) {
      stopCameraStream();
      stopSoundPreview();
      if (bgMusicAudioRef.current) {
        bgMusicAudioRef.current.pause();
      }
      if (createdUrlRef.current) {
        URL.revokeObjectURL(createdUrlRef.current);
        createdUrlRef.current = null;
      }
      return;
    }

    setStudioMode('reel');
    setRailExpanded(false);
    setCaptureQuickPanel('none');
    setSoundsOpen(false);
    setFilterId('none');
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setRetouch(false);
    setSpeed(1);
    setOverlayText('');
    setOverlayColor('#ffffff');
    setOverlayPos('center');
    setOverlayPillBg(true);
    const validInitialDur =
      typeof initialDurationSec === 'number' && Number.isFinite(initialDurationSec) && initialDurationSec > 0
        ? initialDurationSec
        : 0;
    const hasInitialMedia = Boolean(initialFile || initialVideoUrl);
    bakedTrackIdRef.current = hasInitialMedia ? (initialMusicTrack?.id || null) : null;
    setSelectedTrack(initialMusicTrack || null);
    setDuration(validInitialDur);
    setTrimStart(0);
    setTrimEnd(validInitialDur);
    setCurrentTime(0);
    setOriginalVolume(100);
    setMusicVolume(80);
    setActiveTool(null);
    setRotation(0);
    setExporting(false);
    setExportProgress(0);
    setIsPlaying(true);
    setPreviewMuted(false);

    if (initialFile) {
      const objUrl = URL.createObjectURL(initialFile);
      createdUrlRef.current = objUrl;
      setSourceFile(initialFile);
      setVideoObjectUrl(objUrl);
      setStage('edit');
    } else if (initialVideoUrl) {
      setSourceFile(null);
      setVideoObjectUrl(initialVideoUrl);
      setStage('edit');
    } else {
      setSourceFile(null);
      setVideoObjectUrl(null);
      setStage('capture');
    }
  }, [open, initialFile, initialVideoUrl, initialMusicTrack, initialDurationSec, stopCameraStream, stopSoundPreview]);

  // Android back button integration
  useEffect(() => {
    if (!open) return;
    const win = window as unknown as { __booSubBack?: (() => boolean) | null };
    const prev = win.__booSubBack;
    win.__booSubBack = () => {
      if (exporting) return true;
      if (soundsOpen) {
        stopSoundPreview();
        setSoundsOpen(false);
        return true;
      }
      if (stage === 'edit' && !hasInitialMedia) {
        if (bgMusicAudioRef.current) bgMusicAudioRef.current.pause();
        setStage('capture');
        return true;
      }
      onClose();
      return true;
    };
    return () => {
      win.__booSubBack = prev ?? null;
    };
  }, [open, exporting, soundsOpen, stage, hasInitialMedia, onClose, stopSoundPreview]);

  // Start camera stream in Stage 1 when mode is 'reel'
  useEffect(() => {
    if (!open || stage !== 'capture' || studioMode !== 'reel') {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);
    setCameraZoom(1);
    hwZoomRangeRef.current = { min: 1, max: 5, supported: false };

    const initCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera is not available on this device. Tap Add below to upload a video.');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode,
              width: { ideal: 1920 },
              height: { ideal: 1080 },
              frameRate: { ideal: 30, max: 60 },
            },
            audio: true,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: true,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode },
              audio: false,
            });
          }
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cameraStreamRef.current = stream;

        // Detect hardware camera zoom range if supported by device lens
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack && typeof vTrack.getCapabilities === 'function') {
          const caps = vTrack.getCapabilities() as MediaTrackCapabilities & { zoom?: { min?: number; max?: number } };
          if (caps?.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > 1) {
            hwZoomRangeRef.current = {
              min: Math.max(1, caps.zoom.min ?? 1),
              max: Math.min(8, caps.zoom.max),
              supported: true,
            };
          }
        }

        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          cameraVideoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          setCameraError('Camera permission denied. Tap Add below to pick a video from your gallery.');
        }
      }
    };

    initCamera();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [open, stage, studioMode, facingMode, stopCameraStream]);

  // Fetch trending sounds when Sounds sheet opens
  useEffect(() => {
    if (!soundsOpen) return;
    if (soundQuery.trim()) return;
    let cancelled = false;
    setLoadingSounds(true);
    apiRequest<{ tracks: MusicTrack[] }>('/api/music/trending')
      .then((res) => {
        if (!cancelled) setSoundTracks(res.tracks || []);
      })
      .catch(() => {
        if (!cancelled) onToast('Unable to load sounds right now.', true);
      })
      .finally(() => {
        if (!cancelled) setLoadingSounds(false);
      });
    return () => {
      cancelled = true;
    };
  }, [soundsOpen, soundQuery, onToast]);

  // Debounced search for Boo Sounds
  useEffect(() => {
    if (!soundsOpen) return;
    const q = soundQuery.trim();
    if (!q) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadingSounds(true);
      apiRequest<{ tracks: MusicTrack[] }>(`/api/music/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          if (!cancelled) setSoundTracks(res.tracks || []);
        })
        .catch(() => {
          if (!cancelled) onToast('Unable to search sounds right now.', true);
        })
        .finally(() => {
          if (!cancelled) setLoadingSounds(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [soundsOpen, soundQuery, onToast]);

  // Sync editor video playback speed & volume
  useEffect(() => {
    const vid = editVideoRef.current;
    if (!vid || stage !== 'edit') return;
    vid.playbackRate = speed;
    vid.muted = previewMuted || originalVolume === 0;
    vid.volume = Math.max(0, Math.min(1, originalVolume / 100));
  }, [stage, speed, previewMuted, originalVolume]);

  // Sync background music track in Stage 2 editor
  useEffect(() => {
    const audio = bgMusicAudioRef.current;
    if (!audio) return;
    const isAlreadyBaked = Boolean(selectedTrack && selectedTrack.id === bakedTrackIdRef.current);
    if (stage !== 'edit' || !selectedTrack || isAlreadyBaked || soundsOpen || exporting) {
      audio.pause();
      return;
    }
    if (audio.src !== selectedTrack.previewUrl) {
      audio.src = selectedTrack.previewUrl;
      audio.load();
    }
    audio.loop = true;
    audio.muted = previewMuted || musicVolume === 0;
    audio.volume = Math.max(0, Math.min(1, musicVolume / 100));
    if (isPlaying) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [stage, selectedTrack, soundsOpen, exporting, previewMuted, musicVolume, isPlaying]);

  const loadFileIntoEditor = useCallback((file: File) => {
    if (createdUrlRef.current) {
      URL.revokeObjectURL(createdUrlRef.current);
      createdUrlRef.current = null;
    }
    const objUrl = URL.createObjectURL(file);
    createdUrlRef.current = objUrl;
    setSourceFile(file);
    setVideoObjectUrl(objUrl);
    setDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    setCurrentTime(0);
    setIsPlaying(true);
    setStage('edit');
  }, []);

  const beginRecordingNow = useCallback(() => {
    const stream = cameraStreamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      onToast('Video recording is not supported here. Tap Add to upload a video.', true);
      return;
    }
    recordedChunksRef.current = [];
    const mime = pickSupportedRecorderMime();
    try {
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mime || 'video/webm' });
        if (blob.size > 0) {
          const ext = (mime || '').includes('mp4') ? 'mp4' : 'webm';
          const file = new File([blob], `boo-clip-${Date.now()}.${ext}`, { type: blob.type });
          loadFileIntoEditor(file);
        }
      };
      recorder.start(250);
      setRecording(true);
      setRecordElapsed(0);
      const startedAt = Date.now();
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        setRecordElapsed(elapsed);
        if (elapsed >= maxDuration) {
          if (recordTimerRef.current) {
            window.clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          }
          setRecording(false);
        }
      }, 100);
    } catch {
      onToast('Unable to start camera recording. Try uploading a video instead.', true);
    }
  }, [maxDuration, loadFileIntoEditor, onToast]);

  const handleRecordPress = () => {
    if (recording) {
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setRecording(false);
      return;
    }

    if (countdown > 0) {
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setCountdown(0);
      return;
    }

    if (timerSec > 0) {
      let rem = timerSec;
      setCountdown(rem);
      countdownTimerRef.current = window.setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          if (countdownTimerRef.current) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setCountdown(0);
          beginRecordingNow();
        } else {
          setCountdown(rem);
        }
      }, 1000);
    } else {
      beginRecordingNow();
    }
  };

  const handleGalleryPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      onToast('Please choose a video file.', true);
      return;
    }
    loadFileIntoEditor(file);
  };

  const toggleSaveSound = (track: MusicTrack) => {
    setSavedSounds((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      const next = exists ? prev.filter((t) => t.id !== track.id) : [track, ...prev];
      persistSavedSounds(next);
      return next;
    });
  };

  const togglePreviewTrack = (track: MusicTrack) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewingTrackId === track.id) {
      stopSoundPreview();
      return;
    }
    audio.src = track.previewUrl;
    audio.currentTime = 0;
    audio.play().catch(() => onToast('Unable to play sound preview.', true));
    setPreviewingTrackId(track.id);
  };

  const handleSelectTrack = (track: MusicTrack) => {
    stopSoundPreview();
    setSelectedTrack(track);
    setSoundsOpen(false);
    onToast(`Added "${track.title}"`);
  };

  const toggleEditPlayback = () => {
    const vid = editVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const handleExport = async () => {
    if (!videoObjectUrl || exporting) return;

    const effectiveEnd = trimEnd > 0 ? trimEnd : duration;
    const isTrimmed = duration > 0 && (trimStart > 0.15 || effectiveEnd < duration - 0.15);
    const hasVisualEdit =
      filterId !== 'none' ||
      brightness !== 100 ||
      contrast !== 100 ||
      saturation !== 100 ||
      retouch ||
      rotation !== 0 ||
      overlayText.trim().length > 0;
    const hasAudioOrSpeedEdit = speed !== 1 || Boolean(selectedTrack) || originalVolume !== 100;
    const hasEdits = isTrimmed || hasVisualEdit || hasAudioOrSpeedEdit;

    // Fast path: untouched uploaded File
    if (!hasEdits && sourceFile) {
      onComplete({ file: sourceFile, musicTrack: null });
      return;
    }

    // Image export path (filters, lighting, retouch, rotation, text overlay)
    if (isImageMedia) {
      setExporting(true);
      setExportProgress(25);
      try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Failed to load image for export.'));
          img.src = videoObjectUrl;
        });

        const rawW = img.naturalWidth || 1080;
        const rawH = img.naturalHeight || 1080;
        const swapped = rotation === 90 || rotation === 270;
        const rotatedW = swapped ? rawH : rawW;
        const rotatedH = swapped ? rawW : rawH;
        const desiredRatio = CROP_ASPECT_RATIOS[cropAspect];
        let targetRawW = rotatedW;
        let targetRawH = rotatedH;
        if (desiredRatio) {
          if (rotatedW / rotatedH > desiredRatio) {
            targetRawH = rotatedH;
            targetRawW = Math.round(rotatedH * desiredRatio);
          } else {
            targetRawW = rotatedW;
            targetRawH = Math.round(rotatedW / desiredRatio);
          }
        }
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(targetRawW, targetRawH));
        const canvasW = Math.max(2, Math.round(targetRawW * scale));
        const canvasH = Math.max(2, Math.round(targetRawH * scale));
        const drawW = Math.max(2, Math.round(rawW * scale * cropZoom));
        const drawH = Math.max(2, Math.round(rawH * scale * cropZoom));
        const panX = (cropOffset.x / 100) * canvasW;
        const panY = (cropOffset.y / 100) * canvasH;

        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable.');

        ctx.save();
        ctx.filter = filterCss;
        ctx.translate(canvasW / 2 + panX, canvasH / 2 + panY);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();

        if (overlayText.trim()) {
          const text = overlayText.trim();
          const fontSize = Math.max(22, Math.round(canvasW * 0.056));
          ctx.save();
          ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const xPos = Math.max(40, Math.min(canvasW - 40, (textCoords.x / 100) * canvasW));
          const yPos = Math.max(28, Math.min(canvasH - 28, (textCoords.y / 100) * canvasH));
          const metrics = ctx.measureText(text);
          const padX = Math.round(fontSize * 0.72);
          const padY = Math.round(fontSize * 0.42);
          if (overlayPillBg) {
            const boxW = Math.min(canvasW - 40, metrics.width + padX * 2);
            const boxH = fontSize + padY * 2;
            const rx = xPos - boxW / 2;
            const ry = yPos - boxH / 2;
            ctx.fillStyle = overlayColor === '#111827' ? 'rgba(255,255,255,0.94)' : 'rgba(5,6,8,0.72)';
            ctx.beginPath();
            ctx.roundRect(rx, ry, boxW, boxH, 14);
            ctx.fill();
          }
          ctx.fillStyle = overlayColor;
          ctx.fillText(text, xPos, yPos, canvasW - 56);
          ctx.restore();
        }

        setExportProgress(85);
        const outBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
        );
        setExportProgress(100);
        if (outBlob && outBlob.size > 0) {
          const outFile = new File([outBlob], `boo-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
          onComplete({ file: outFile, musicTrack: null });
        } else if (sourceFile) {
          onComplete({ file: sourceFile, musicTrack: null });
        } else {
          throw new Error('Empty image export.');
        }
      } catch {
        if (sourceFile) {
          onComplete({ file: sourceFile, musicTrack: null });
        } else {
          onToast('Unable to export edited photo.', true);
        }
      } finally {
        setExporting(false);
        setExportProgress(0);
      }
      return;
    }

    const mime = pickSupportedRecorderMime();
    const canBake =
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof MediaRecorder !== 'undefined' &&
      Boolean(mime) &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function';

    if (!canBake) {
      if (sourceFile) {
        onComplete({ file: sourceFile, musicTrack: selectedTrack });
      } else {
        try {
          const resp = await fetch(videoObjectUrl);
          const blob = await resp.blob();
          const file = new File([blob], `boo-video-${Date.now()}.mp4`, { type: blob.type || 'video/mp4' });
          onComplete({ file, musicTrack: selectedTrack });
        } catch {
          onToast('Unable to export video on this browser.', true);
        }
      }
      return;
    }

    setExporting(true);
    setExportProgress(5);
    if (editVideoRef.current) editVideoRef.current.pause();
    if (bgMusicAudioRef.current) bgMusicAudioRef.current.pause();

    let audioCtx: AudioContext | null = null;
    let musicEl: HTMLAudioElement | null = null;

    try {
      const renderVideo = document.createElement('video');
      renderVideo.src = videoObjectUrl;
      renderVideo.crossOrigin = 'anonymous';
      renderVideo.playsInline = true;
      renderVideo.muted = false;

      await new Promise<void>((resolve, reject) => {
        renderVideo.onloadedmetadata = () => resolve();
        renderVideo.onerror = () => reject(new Error('Failed to load video for export.'));
      });

      const naturalW = renderVideo.videoWidth || 1080;
      const naturalH = renderVideo.videoHeight || 1920;
      const isQuarterTurn = rotation === 90 || rotation === 270;
      const rotatedW = isQuarterTurn ? naturalH : naturalW;
      const rotatedH = isQuarterTurn ? naturalW : naturalH;
      const desiredRatio = CROP_ASPECT_RATIOS[cropAspect];
      let rawW = rotatedW;
      let rawH = rotatedH;
      if (desiredRatio) {
        if (rotatedW / rotatedH > desiredRatio) {
          rawH = rotatedH;
          rawW = Math.round(rotatedH * desiredRatio);
        } else {
          rawW = rotatedW;
          rawH = Math.round(rotatedW / desiredRatio);
        }
      }
      const maxDim = 1080;
      const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
      const canvasW = Math.max(2, Math.round((rawW * scale) / 2) * 2);
      const canvasH = Math.max(2, Math.round((rawH * scale) / 2) * 2);
      const drawW = Math.max(2, Math.round(naturalW * scale * cropZoom));
      const drawH = Math.max(2, Math.round(naturalH * scale * cropZoom));
      const panX = (cropOffset.x / 100) * canvasW;
      const panY = (cropOffset.y / 100) * canvasH;

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      const startSec = Math.max(0, trimStart);
      const endSec = Math.min(
        renderVideo.duration || effectiveEnd || 15,
        effectiveEnd > startSec + 0.3 ? effectiveEnd : renderVideo.duration || 15
      );
      const clipSpan = Math.max(0.4, endSec - startSec);

      renderVideo.currentTime = startSec;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          renderVideo.removeEventListener('seeked', onSeeked);
          resolve();
        };
        renderVideo.addEventListener('seeked', onSeeked);
        window.setTimeout(resolve, 600);
      });
      renderVideo.playbackRate = speed;

      const canvasStream = canvas.captureStream(30);
      const mixedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      // Mix original audio + optional Boo Sound track
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          const dest = audioCtx.createMediaStreamDestination();
          let hasAudioTrack = false;

          if (originalVolume > 0) {
            try {
              const vidSrc = audioCtx.createMediaElementSource(renderVideo);
              const vidGain = audioCtx.createGain();
              vidGain.gain.value = originalVolume / 100;
              vidSrc.connect(vidGain);
              vidGain.connect(dest);
              hasAudioTrack = true;
            } catch {
              // video might have no audio or cross-origin restriction
            }
          } else {
            renderVideo.muted = true;
          }

          const isAlreadyBaked = Boolean(selectedTrack && selectedTrack.id === bakedTrackIdRef.current);
          if (selectedTrack && !isAlreadyBaked && musicVolume > 0) {
            try {
              musicEl = new Audio();
              musicEl.crossOrigin = 'anonymous';
              musicEl.src = selectedTrack.previewUrl;
              musicEl.loop = true;
              const musSrc = audioCtx.createMediaElementSource(musicEl);
              const musGain = audioCtx.createGain();
              musGain.gain.value = musicVolume / 100;
              musSrc.connect(musGain);
              musGain.connect(dest);
              hasAudioTrack = true;
            } catch {
              musicEl = null;
            }
          }

          if (hasAudioTrack) {
            dest.stream.getAudioTracks().forEach((t) => mixedTracks.push(t));
          }
        }
      } catch {
        // Proceed with video-only stream if Web Audio mixing fails
      }

      const combinedStream = new MediaStream(mixedTracks);
      const chunks: Blob[] = [];
      // Keep exported payload safely under Vercel's 4.5 MB serverless JSON body limit (~2.4 MB raw => ~3.2 MB base64)
      const targetBitsPerSec = Math.min(
        2_000_000,
        Math.max(550_000, Math.floor((2_350_000 * 8) / Math.max(1, clipSpan)))
      );
      const recorder = new MediaRecorder(combinedStream, {
        mimeType: mime,
        videoBitsPerSecond: targetBitsPerSec,
      });

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const cleanMime = mime.includes('mp4') ? 'video/mp4' : 'video/webm';
      const stoppedPromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: cleanMime }));
        };
      });

      recorder.start(200);
      if (musicEl) {
        musicEl.play().catch(() => {});
      }
      await renderVideo.play();

      await new Promise<void>((resolve) => {
        let rafId = 0;
        const drawFrame = () => {
          ctx.save();
          ctx.filter = filterCss;
          ctx.translate(canvasW / 2 + panX, canvasH / 2 + panY);
          ctx.rotate((rotation * Math.PI) / 180);
          ctx.drawImage(renderVideo, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();

          if (overlayText.trim()) {
            const text = overlayText.trim();
            const fontSize = Math.max(18, Math.round(canvasW * 0.056));
            ctx.save();
            ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const xPos = Math.max(40, Math.min(canvasW - 40, (textCoords.x / 100) * canvasW));
            const yPos = Math.max(28, Math.min(canvasH - 28, (textCoords.y / 100) * canvasH));
            const metrics = ctx.measureText(text);
            const padX = 16;
            const padY = 10;
            if (overlayPillBg) {
              const boxW = Math.min(canvasW - 32, metrics.width + padX * 2);
              const boxH = fontSize + padY * 2;
              const rx = xPos - boxW / 2;
              const ry = yPos - boxH / 2;
              ctx.fillStyle = overlayColor === '#111827' ? 'rgba(255,255,255,0.92)' : 'rgba(5,6,8,0.68)';
              ctx.beginPath();
              ctx.roundRect(rx, ry, boxW, boxH, 12);
              ctx.fill();
            }
            ctx.fillStyle = overlayColor;
            ctx.fillText(text, xPos, yPos, canvasW - 48);
            ctx.restore();
          }

          const progress = Math.min(98, Math.max(5, Math.round(((renderVideo.currentTime - startSec) / clipSpan) * 95)));
          setExportProgress(progress);

          if (renderVideo.currentTime >= endSec - 0.04 || renderVideo.ended) {
            window.cancelAnimationFrame(rafId);
            resolve();
            return;
          }
          rafId = window.requestAnimationFrame(drawFrame);
        };
        rafId = window.requestAnimationFrame(drawFrame);
      });

      renderVideo.pause();
      if (musicEl) musicEl.pause();
      if (recorder.state !== 'inactive') recorder.stop();

      const outBlob = await stoppedPromise;
      setExportProgress(100);

      if (outBlob.size > 0) {
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const outFile = new File([outBlob], `boo-reel-${Date.now()}.${ext}`, { type: outBlob.type });
        onComplete({ file: outFile, musicTrack: selectedTrack, durationSec: clipSpan });
      } else if (sourceFile) {
        onComplete({ file: sourceFile, musicTrack: selectedTrack, durationSec: clipSpan });
      } else {
        throw new Error('Empty export output.');
      }
    } catch {
      if (sourceFile) {
        onToast('Applied fast export fallback for this device.');
        onComplete({
          file: sourceFile,
          musicTrack: selectedTrack,
          durationSec: Number.isFinite(duration) && duration > 0 ? duration : undefined,
        });
      } else {
        onToast('Unable to export edited video.', true);
      }
    } finally {
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
      if (musicEl) {
        musicEl.pause();
      }
      setExporting(false);
      setExportProgress(0);
    }
  };

  if (!open) return null;

  const displayedSounds = soundsTab === 'saved' ? savedSounds : soundTracks;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeTrimEnd = Number.isFinite(trimEnd) && trimEnd > 0 ? trimEnd : safeDuration;
  const clipDuration = Math.max(0, safeTrimEnd - trimStart);

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Boo Video Studio"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 160,
        background: '#050608',
        color: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: 'none',
      }}
    >
      {/* Hidden audio elements */}
      <audio
        ref={previewAudioRef}
        onEnded={() => setPreviewingTrackId(null)}
        style={{ display: 'none' }}
      />
      <audio ref={bgMusicAudioRef} style={{ display: 'none' }} />
      <input
        ref={galleryInputRef}
        type="file"
        accept="video/*"
        style={{ display: 'none' }}
        onChange={handleGalleryPick}
      />

      {/* ================================================================= */}
      {/* STAGE 1: CAMERA & CAPTURE STUDIO                                  */}
      {/* ================================================================= */}
      {stage === 'capture' && (
        <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Full-bleed Camera Feed or Live Coming Soon */}
          {studioMode === 'live' ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '32px 28px 120px',
                textAlign: 'center',
                background: '#050608',
              }}
            >
              <div
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: 16,
                  background: '#11141a',
                  border: '1px solid rgba(255,255,255,0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#10b981',
                  marginBottom: 16,
                }}
              >
                <Radio size={28} />
              </div>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#10b981',
                  marginBottom: 6,
                }}
              >
                Coming soon
              </span>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>
                Boo Live
              </h2>
              <p
                style={{
                  margin: '10px 0 24px',
                  fontSize: 14,
                  lineHeight: 1.55,
                  color: 'rgba(255,255,255,0.68)',
                  maxWidth: 300,
                }}
              >
                Stream live to your subscribers and community with real-time chat and safety controls.
              </p>
              <button
                type="button"
                onClick={() => setStudioMode('reel')}
                style={{
                  height: 40,
                  padding: '0 22px',
                  borderRadius: 999,
                  border: 'none',
                  background: '#10b981',
                  color: '#04120c',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Create a Reel instead
              </button>
            </div>
          ) : (
            <div
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom: cameraZoom };
                } else if (e.touches.length === 1 && !recording) {
                  const now = Date.now();
                  if (now - lastCamTapRef.current < 280) {
                    lastCamTapRef.current = 0;
                    setFacingMode((f) => (f === 'user' ? 'environment' : 'user'));
                  } else {
                    lastCamTapRef.current = now;
                  }
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 2 && pinchStartRef.current) {
                  const dx = e.touches[0].clientX - e.touches[1].clientX;
                  const dy = e.touches[0].clientY - e.touches[1].clientY;
                  const dist = Math.hypot(dx, dy);
                  const ratio = dist / Math.max(1, pinchStartRef.current.dist);
                  const range = hwZoomRangeRef.current;
                  const nextZoom = Math.min(range.max, Math.max(range.min, pinchStartRef.current.zoom * ratio));
                  setCameraZoom(nextZoom);
                  if (range.supported) {
                    const vTrack = cameraStreamRef.current?.getVideoTracks()[0];
                    if (vTrack && typeof vTrack.applyConstraints === 'function') {
                      vTrack.applyConstraints({ advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet] }).catch(() => {});
                    }
                  }
                }
              }}
              onTouchEnd={(e) => {
                if (e.touches.length < 2) {
                  pinchStartRef.current = null;
                }
              }}
              style={{ position: 'relative', flex: 1, background: '#050608', overflow: 'hidden', touchAction: 'none' }}
            >
              <video
                ref={cameraVideoRef}
                poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                playsInline
                muted
                autoPlay
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  transform: `${facingMode === 'user' ? 'scaleX(-1) ' : ''}${!hwZoomRangeRef.current.supported && cameraZoom > 1 ? `scale(${cameraZoom.toFixed(3)})` : ''}`.trim() || 'none',
                  filter: filterCss === 'none' ? undefined : filterCss,
                  opacity: cameraReady && !cameraError ? 1 : 0,
                  transition: 'opacity 0.18s ease',
                  display: cameraError ? 'none' : 'block',
                }}
              />

              {cameraError && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 32px 90px',
                    textAlign: 'center',
                    gap: 14,
                  }}
                >
                  <div
                    style={{
                      width: 60,
                      height: 60,
                      borderRadius: 18,
                      background: 'rgba(255,255,255,0.06)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#10b981',
                    }}
                  >
                    <ImagePlus size={28} />
                  </div>
                  <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.75)', lineHeight: 1.5, maxWidth: 280 }}>
                    {cameraError}
                  </p>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    style={{
                      height: 40,
                      padding: '0 22px',
                      borderRadius: 999,
                      border: 'none',
                      background: '#10b981',
                      color: '#04120c',
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Upload video from gallery
                  </button>
                </div>
              )}

              {/* Recording progress bar along top edge */}
              {recording && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'var(--safe-top, 6px)',
                    left: 12,
                    right: 12,
                    height: 4,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.22)',
                    overflow: 'hidden',
                    zIndex: 18,
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, (recordElapsed / maxDuration) * 100)}%`,
                      height: '100%',
                      background: '#10b981',
                      transition: 'width 0.1s linear',
                    }}
                  />
                </div>
              )}

              {/* Countdown overlay */}
              {countdown > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'rgba(0,0,0,0.25)',
                    zIndex: 20,
                    pointerEvents: 'none',
                  }}
                >
                  <span style={{ fontSize: 84, fontWeight: 800, color: '#ffffff', textShadow: '0 4px 24px rgba(0,0,0,0.6)' }}>
                    {countdown}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Top Floating Bar */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              paddingTop: 'calc(var(--safe-top, 10px) + 12px)',
              paddingLeft: 14,
              paddingRight: 14,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              zIndex: 15,
              pointerEvents: 'none',
            }}
          >
            <button
              type="button"
              aria-label="Close studio"
              onClick={onClose}
              style={{
                pointerEvents: 'auto',
                width: 40,
                height: 40,
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.08)',
                background: 'rgba(12,14,18,0.52)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={20} />
            </button>

            {studioMode === 'reel' ? (
              <button
                type="button"
                onClick={() => setSoundsOpen(true)}
                style={{
                  pointerEvents: 'auto',
                  height: 36,
                  maxWidth: 210,
                  padding: '0 14px',
                  borderRadius: 999,
                  border: selectedTrack ? '1px solid rgba(16,185,129,0.55)' : '1px solid rgba(255,255,255,0.08)',
                  background: 'rgba(12,14,18,0.52)',
                  backdropFilter: 'blur(12px)',
                  WebkitBackdropFilter: 'blur(12px)',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  cursor: 'pointer',
                }}
              >
                <Music size={14} style={{ color: '#10b981', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selectedTrack ? selectedTrack.title : 'Add sound'}
                </span>
              </button>
            ) : (
              <div />
            )}

            {studioMode === 'reel' ? (
              <button
                type="button"
                onClick={() => {
                  const idx = DURATION_OPTIONS.indexOf(maxDuration as 15 | 30 | 60);
                  setMaxDuration(DURATION_OPTIONS[(idx + 1) % DURATION_OPTIONS.length]);
                }}
                style={{
                  pointerEvents: 'auto',
                  height: 34,
                  minWidth: 44,
                  padding: '0 10px',
                  borderRadius: 999,
                  border: '1px solid rgba(255,255,255,0.16)',
                  background: 'rgba(15,17,21,0.58)',
                  backdropFilter: 'blur(10px)',
                  color: '#fff',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {maxDuration}s
              </button>
            ) : (
              <div style={{ width: 40 }} />
            )}
          </div>

          {/* Right-Side Collapsible Tool Rail (Reel Capture Mode) */}
          {studioMode === 'reel' && !recording && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(var(--safe-top, 10px) + 68px)',
                right: 12,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 14,
                padding: '12px 8px',
                borderRadius: 24,
                background: 'rgba(12,14,18,0.52)',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(255,255,255,0.08)',
                zIndex: 14,
              }}
            >
              <RailButton
                icon={<RefreshCw size={19} />}
                label="Flip"
                onClick={() => setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))}
              />
              <RailButton
                icon={<Timer size={19} />}
                label={timerSec > 0 ? `${timerSec}s` : 'Timer'}
                active={timerSec > 0}
                onClick={() => {
                  const idx = TIMER_OPTIONS.indexOf(timerSec as 0 | 3 | 10);
                  setTimerSec(TIMER_OPTIONS[(idx + 1) % TIMER_OPTIONS.length]);
                }}
              />
              <RailButton
                icon={<Sparkles size={19} />}
                label="Filters"
                active={filterId !== 'none' || captureQuickPanel === 'filters'}
                onClick={() => setCaptureQuickPanel((p) => (p === 'filters' ? 'none' : 'filters'))}
              />
              {railExpanded && (
                <>
                  <RailButton
                    icon={<Gauge size={19} />}
                    label={`${speed}x`}
                    active={speed !== 1}
                    onClick={() => {
                      const idx = SPEED_OPTIONS.indexOf(speed as (typeof SPEED_OPTIONS)[number]);
                      setSpeed(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
                    }}
                  />
                  <RailButton
                    icon={<Sun size={19} />}
                    label="Light"
                    active={brightness !== 100 || captureQuickPanel === 'lighting'}
                    onClick={() => setCaptureQuickPanel((p) => (p === 'lighting' ? 'none' : 'lighting'))}
                  />
                  <RailButton
                    icon={<Wand2 size={19} />}
                    label="Retouch"
                    active={retouch}
                    onClick={() => setRetouch((r) => !r)}
                  />
                </>
              )}
              <button
                type="button"
                aria-label={railExpanded ? 'Collapse tools' : 'Expand tools'}
                onClick={() => setRailExpanded((v) => !v)}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(255,255,255,0.1)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                {railExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            </div>
          )}

          {/* Optional Quick Filter or Lighting Drawer in Capture Mode */}
          {studioMode === 'reel' && !recording && captureQuickPanel !== 'none' && (
            <div
              style={{
                position: 'absolute',
                left: 12,
                right: 12,
                bottom: 'calc(154px + var(--safe-bottom, 0px))',
                padding: '12px 14px',
                borderRadius: 18,
                background: 'rgba(12,14,18,0.82)',
                backdropFilter: 'blur(14px)',
                border: '1px solid rgba(255,255,255,0.1)',
                zIndex: 16,
              }}
            >
              {captureQuickPanel === 'filters' ? (
                <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 2 }}>
                  {VIDEO_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterId(f.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 5,
                        background: 'none',
                        border: 'none',
                        color: filterId === f.id ? '#10b981' : 'rgba(255,255,255,0.8)',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 12,
                          background: f.swatch,
                          border: filterId === f.id ? '2px solid #10b981' : '2px solid transparent',
                        }}
                      />
                      <span style={{ fontSize: 11, fontWeight: 600 }}>{f.label}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <Sun size={16} style={{ color: '#10b981', flexShrink: 0 }} />
                  <input
                    type="range"
                    min={65}
                    max={145}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    style={{ flex: 1, accentColor: '#10b981' }}
                  />
                  <span style={{ fontSize: 12, fontWeight: 600, minWidth: 38, textAlign: 'right' }}>
                    {brightness}%
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Bottom Capture Action Bar + Mode Switcher */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              paddingTop: 18,
              paddingBottom: 'calc(14px + var(--safe-bottom, 0px))',
              background: 'linear-gradient(to top, rgba(5,6,8,0.92) 0%, rgba(5,6,8,0.55) 65%, rgba(5,6,8,0) 100%)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
              zIndex: 15,
            }}
          >
            {studioMode === 'reel' && (
              <div
                style={{
                  width: '100%',
                  maxWidth: 360,
                  padding: '0 28px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                {/* Add from Gallery */}
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => galleryInputRef.current?.click()}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 5,
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    cursor: 'pointer',
                    opacity: recording ? 0.35 : 1,
                    minWidth: 54,
                  }}
                >
                  <span
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.14)',
                      border: '1.5px solid rgba(255,255,255,0.28)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <ImagePlus size={20} />
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 600 }}>Add</span>
                </button>

                {/* Center Record Button */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  {recording && (
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: '#fff',
                        background: 'rgba(239,68,68,0.85)',
                        padding: '2px 10px',
                        borderRadius: 999,
                      }}
                    >
                      {formatSec(recordElapsed)} / {formatSec(maxDuration)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={recording ? 'Stop recording' : 'Start recording'}
                    disabled={!cameraReady && !recording}
                    onClick={handleRecordPress}
                    style={{
                      width: 76,
                      height: 76,
                      borderRadius: '50%',
                      border: '4px solid rgba(255,255,255,0.9)',
                      background: 'rgba(255,255,255,0.12)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: cameraReady || recording ? 'pointer' : 'not-allowed',
                      opacity: cameraReady || recording ? 1 : 0.45,
                      padding: 0,
                    }}
                  >
                    <span
                      style={{
                        width: recording ? 28 : 58,
                        height: recording ? 28 : 58,
                        borderRadius: recording ? 8 : '50%',
                        background: recording ? '#ef4444' : '#10b981',
                        transition: 'all 0.16s ease',
                      }}
                    />
                  </button>
                </div>

                {/* Right Symmetry: Sounds shortcut */}
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => setSoundsOpen(true)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 5,
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    cursor: 'pointer',
                    opacity: recording ? 0.35 : 1,
                    minWidth: 54,
                  }}
                >
                  <span
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      background: selectedTrack ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.14)',
                      border: selectedTrack ? '1.5px solid #10b981' : '1.5px solid rgba(255,255,255,0.28)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: selectedTrack ? '#10b981' : '#fff',
                    }}
                  >
                    <Music size={20} />
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 600 }}>Sounds</span>
                </button>
              </div>
            )}

            {/* Mode Switcher Pill: Reel | Live | Post */}
            {!recording && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: 4,
                  borderRadius: 999,
                  background: 'rgba(20,22,27,0.86)',
                  border: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {([
                  { id: 'reel', label: 'Reel' },
                  { id: 'live', label: 'Live' },
                  { id: 'post', label: 'Post' },
                ] as const).map((m) => {
                  const active = studioMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (m.id === 'post') {
                          if (onSwitchToPost) {
                            onSwitchToPost();
                          } else {
                            onClose();
                          }
                          return;
                        }
                        setStudioMode(m.id);
                      }}
                      style={{
                        height: 32,
                        padding: '0 18px',
                        borderRadius: 999,
                        border: 'none',
                        background: active ? '#ffffff' : 'transparent',
                        color: active ? '#050608' : 'rgba(255,255,255,0.72)',
                        fontSize: 13.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* STAGE 2: FULL-BLEED BOO MEDIA EDITOR (Photos & Videos)            */}
      {/* ================================================================= */}
      {stage === 'edit' && (
        <div style={{ position: 'relative', flex: 1, overflow: 'hidden', background: '#050608' }}>
          {/* Full-Bleed Edge-to-Edge Media Canvas */}
          <div
            onClick={() => {
              if (!isImageMedia) toggleEditPlayback();
            }}
            style={{
              position: 'absolute',
              inset: 0,
              background: '#050608',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: isImageMedia ? 'default' : 'pointer',
            }}
          >
            <div
              ref={stageCanvasRef}
              style={{
                position: 'relative',
                width: cropAspect === 'original' ? '100%' : cropAspect === '16:9' ? '100%' : 'auto',
                height: cropAspect === 'original' ? '100%' : cropAspect === '16:9' ? 'auto' : '82%',
                maxWidth: '100%',
                maxHeight: '100%',
                aspectRatio:
                  cropAspect === '1:1'
                    ? '1 / 1'
                    : cropAspect === '4:5'
                      ? '4 / 5'
                      : cropAspect === '16:9'
                        ? '16 / 9'
                        : cropAspect === '9:16'
                          ? '9 / 16'
                          : undefined,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: cropAspect === 'original' ? 0 : 12,
                boxShadow: cropAspect === 'original' ? 'none' : '0 0 0 1px rgba(255,255,255,0.18)',
              }}
            >
            {videoObjectUrl && isImageMedia && (
              <img
                src={videoObjectUrl}
                alt="Editing photo"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: cropAspect === 'original' ? 'contain' : 'cover',
                  transform: `translate(${cropOffset.x}%, ${cropOffset.y}%) scale(${cropZoom})${rotation ? ` rotate(${rotation}deg)` : ''}`,
                  transition: 'transform 0.12s ease-out',
                  filter: filterCss === 'none' ? undefined : filterCss,
                }}
              />
            )}

            {videoObjectUrl && !isImageMedia && (
              <video
                ref={editVideoRef}
                src={videoObjectUrl}
                playsInline
                autoPlay
                loop
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  const dur = vid.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setDuration(dur);
                    setTrimStart(0);
                    setTrimEnd(dur);
                  } else if (vid.seekable && vid.seekable.length > 0) {
                    const seekEnd = vid.seekable.end(vid.seekable.length - 1);
                    if (Number.isFinite(seekEnd) && seekEnd > 0) {
                      setDuration(seekEnd);
                      setTrimStart(0);
                      setTrimEnd(seekEnd);
                    }
                  }
                  vid.playbackRate = speed;
                }}
                onDurationChange={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setDuration(dur);
                    setTrimEnd((prev) => (Number.isFinite(prev) && prev > 0 ? Math.min(prev, dur) : dur));
                  }
                }}
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  const t = vid.currentTime;
                  setCurrentTime(t);
                  const finiteVidDur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
                  const endLimit =
                    Number.isFinite(trimEnd) && trimEnd > 0
                      ? trimEnd
                      : finiteVidDur;
                  if (endLimit > 0 && t >= endLimit) {
                    vid.currentTime = trimStart;
                    if (bgMusicAudioRef.current && selectedTrack && selectedTrack.id !== bakedTrackIdRef.current) {
                      bgMusicAudioRef.current.currentTime = 0;
                    }
                  }
                }}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  transform: `translate(${cropOffset.x}%, ${cropOffset.y}%) scale(${cropZoom})${rotation ? ` rotate(${rotation}deg)` : ''}`,
                  transition: 'transform 0.12s ease-out',
                  filter: filterCss === 'none' ? undefined : filterCss,
                }}
              />
            )}

            {/* Free-Draggable Text Overlay Preview */}
            {overlayText.trim() && (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragTextRef.current = {
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: textCoords.x,
                    origY: textCoords.y,
                  };
                }}
                onPointerMove={(e) => {
                  if (!dragTextRef.current || !stageCanvasRef.current) return;
                  const rect = stageCanvasRef.current.getBoundingClientRect();
                  if (!rect.width || !rect.height) return;
                  const dxPct = ((e.clientX - dragTextRef.current.startX) / rect.width) * 100;
                  const dyPct = ((e.clientY - dragTextRef.current.startY) / rect.height) * 100;
                  setTextCoords({
                    x: Math.max(8, Math.min(92, dragTextRef.current.origX + dxPct)),
                    y: Math.max(8, Math.min(92, dragTextRef.current.origY + dyPct)),
                  });
                }}
                onPointerUp={(e) => {
                  if (dragTextRef.current) {
                    dragTextRef.current = null;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                style={{
                  position: 'absolute',
                  left: `${textCoords.x}%`,
                  top: `${textCoords.y}%`,
                  transform: 'translate(-50%, -50%)',
                  maxWidth: '88%',
                  touchAction: 'none',
                  cursor: 'grab',
                  userSelect: 'none',
                  zIndex: 5,
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    color: overlayColor,
                    background: overlayPillBg
                      ? overlayColor === '#111827'
                        ? 'rgba(255,255,255,0.94)'
                        : 'rgba(5,6,8,0.72)'
                      : 'transparent',
                    padding: overlayPillBg ? '7px 16px' : '2px 4px',
                    borderRadius: 10,
                    fontSize: 19,
                    fontWeight: 700,
                    textAlign: 'center',
                    wordBreak: 'break-word',
                    textShadow: overlayPillBg ? 'none' : '0 2px 10px rgba(0,0,0,0.9)',
                    border: activeTool === 'text' ? '1px dashed rgba(255,255,255,0.45)' : 'none',
                  }}
                >
                  {overlayText.trim()}
                </span>
              </div>
            )}
            </div>

            {/* Paused indicator (video only) */}
            {!isImageMedia && !isPlaying && !exporting && (
              <div
                style={{
                  position: 'absolute',
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  background: 'rgba(0,0,0,0.48)',
                  backdropFilter: 'blur(10px)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  pointerEvents: 'none',
                }}
              >
                <Play size={28} fill="#fff" style={{ marginLeft: 3 }} />
              </div>
            )}
          </div>

          {/* Top Gradient Scrim + Floating Top Bar */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              paddingTop: 'calc(var(--safe-top, 10px) + 12px)',
              paddingLeft: 14,
              paddingRight: 14,
              paddingBottom: 28,
              background: 'linear-gradient(to bottom, rgba(0,0,0,0.68) 0%, rgba(0,0,0,0.22) 65%, transparent 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              zIndex: 15,
              pointerEvents: 'none',
            }}
          >
            <button
              type="button"
              aria-label="Back"
              disabled={exporting}
              onClick={() => {
                if (!hasInitialMedia) {
                  if (bgMusicAudioRef.current) bgMusicAudioRef.current.pause();
                  setStage('capture');
                } else {
                  onClose();
                }
              }}
              style={{
                pointerEvents: 'auto',
                width: 40,
                height: 40,
                borderRadius: '50%',
                border: 'none',
                background: 'rgba(10,12,16,0.52)',
                backdropFilter: 'blur(12px)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={20} />
            </button>

            {isImageMedia ? (
              <div />
            ) : (
              <button
                type="button"
                disabled={exporting}
                onClick={() => setSoundsOpen(true)}
                style={{
                  pointerEvents: 'auto',
                  height: 36,
                  maxWidth: 215,
                  padding: '0 14px',
                  borderRadius: 999,
                  border: selectedTrack ? '1px solid rgba(16,185,129,0.6)' : '1px solid rgba(255,255,255,0.18)',
                  background: 'rgba(10,12,16,0.58)',
                  backdropFilter: 'blur(14px)',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  cursor: 'pointer',
                }}
              >
                <Music size={14} style={{ color: '#10b981', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selectedTrack ? selectedTrack.title : 'Add sound'}
                </span>
              </button>
            )}

            {isImageMedia ? (
              <button
                type="button"
                aria-label="Rotate photo 90 degrees"
                onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
                style={{
                  pointerEvents: 'auto',
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(10,12,16,0.52)',
                  backdropFilter: 'blur(12px)',
                  color: rotation !== 0 ? '#10b981' : '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <RefreshCw size={18} />
              </button>
            ) : (
              <button
                type="button"
                aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                onClick={() => setPreviewMuted((m) => !m)}
                style={{
                  pointerEvents: 'auto',
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(10,12,16,0.52)',
                  backdropFilter: 'blur(12px)',
                  color: previewMuted ? '#f87171' : '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {previewMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            )}
          </div>

          {/* Right-Side Vertical Floating Tool Rail (YouTube Shorts / TikTok style) */}
          <div
            style={{
              position: 'absolute',
              right: 12,
              top: 'calc(var(--safe-top, 10px) + 74px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
              zIndex: 16,
            }}
          >
            {(isImageMedia
              ? ([
                  { id: 'crop', label: 'Crop', icon: Crop, dot: cropAspect !== 'original' || cropZoom !== 1 },
                  { id: 'text', label: 'Text', icon: Type, dot: overlayText.trim().length > 0 },
                  { id: 'filters', label: 'Filters', icon: Sparkles, dot: filterId !== 'none' },
                  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, dot: brightness !== 100 || contrast !== 100 || saturation !== 100 || retouch },
                ] as const)
              : ([
                  { id: 'crop', label: 'Crop', icon: Crop, dot: cropAspect !== 'original' || cropZoom !== 1 },
                  { id: 'text', label: 'Text', icon: Type, dot: overlayText.trim().length > 0 },
                  { id: 'cut', label: 'Trim', icon: Scissors, dot: trimStart > 0.1 || (duration > 0 && trimEnd < duration - 0.1) },
                  { id: 'filters', label: 'Filters', icon: Sparkles, dot: filterId !== 'none' },
                  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, dot: brightness !== 100 || contrast !== 100 || saturation !== 100 || retouch },
                  { id: 'speed', label: 'Speed', icon: Gauge, dot: speed !== 1 },
                  { id: 'sounds', label: 'Volume', icon: Music, dot: Boolean(selectedTrack) },
                ] as const)
            ).map((tool) => {
              const Icon = tool.icon;
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTool((prev) => (prev === tool.id ? null : tool.id));
                  }}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    background: 'none',
                    border: 'none',
                    color: active ? '#10b981' : '#ffffff',
                    cursor: 'pointer',
                    padding: 0,
                    filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
                  }}
                >
                  <span
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: '50%',
                      background: active ? 'rgba(16,185,129,0.26)' : 'rgba(10,12,16,0.48)',
                      backdropFilter: 'blur(12px)',
                      border: active ? '1.5px solid #10b981' : '1px solid rgba(255,255,255,0.14)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <Icon size={19} />
                  </span>
                  <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.01em' }}>
                    {tool.label}
                  </span>
                  {tool.dot && !active && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 2,
                        right: 2,
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: '#10b981',
                        border: '1.5px solid #050608',
                      }}
                    />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSensitivitySheetOpen(true);
              }}
              style={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                background: 'none',
                border: 'none',
                color: activeSensitivity.length > 0 ? '#10b981' : '#ffffff',
                cursor: 'pointer',
                padding: 0,
                filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
              }}
            >
              <span
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: '50%',
                  background: activeSensitivity.length > 0 ? 'rgba(16,185,129,0.26)' : 'rgba(10,12,16,0.48)',
                  backdropFilter: 'blur(12px)',
                  border: activeSensitivity.length > 0 ? '1.5px solid #10b981' : '1px solid rgba(255,255,255,0.14)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'all 0.15s ease',
                }}
              >
                <EyeOff size={19} />
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.01em' }}>
                Sensitive
              </span>
              {activeSensitivity.length > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: 2,
                    right: 2,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#10b981',
                    border: '1.5px solid #050608',
                  }}
                />
              )}
            </button>
          </div>
          <MediaSensitivitySheet
            open={sensitivitySheetOpen}
            flags={activeSensitivity}
            onChange={setSensitivity}
            onClose={() => setSensitivitySheetOpen(false)}
          />

          {/* Floating Bottom Bar (when no tool drawer is open) */}
          {!activeTool && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '32px 16px calc(18px + var(--safe-bottom, 0px))',
                background: 'linear-gradient(to top, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.36) 65%, transparent 100%)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                zIndex: 15,
              }}
            >
              {/* Slim Emerald Playback Scrubber (video only) */}
              {!isImageMedia && (
                <div
                  style={{
                    position: 'relative',
                    height: 3.5,
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.22)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width:
                        clipDuration > 0
                          ? `${Math.min(100, Math.max(0, ((currentTime - trimStart) / clipDuration) * 100))}%`
                          : '0%',
                      height: '100%',
                      background: '#10b981',
                      borderRadius: 999,
                      transition: 'width 0.1s linear',
                    }}
                  />
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'rgba(255,255,255,0.88)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {isImageMedia
                      ? `Photo${rotation !== 0 ? ` · ${rotation}°` : ''}`
                      : clipDuration > 0
                        ? `${formatSec(Math.max(0, currentTime - trimStart))} / ${formatSec(clipDuration)}${speed !== 1 ? ` · ${speed}x` : ''}`
                        : `${formatSec(Math.max(0, currentTime - trimStart))}${speed !== 1 ? ` · ${speed}x` : ''}`}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={exporting || !videoObjectUrl}
                  onClick={handleExport}
                  style={{
                    height: 38,
                    padding: '0 22px',
                    borderRadius: 999,
                    border: 'none',
                    background: '#10b981',
                    color: '#04120c',
                    fontSize: 14,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    cursor: exporting ? 'wait' : 'pointer',
                  }}
                >
                  {exporting ? (
                    <>
                      <Loader2 size={14} className="spin" />
                      <span>{exportProgress}%</span>
                    </>
                  ) : (
                    <span>{confirmLabel}</span>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Bottom Tool Drawer (slides up only when a tool is active) */}
          {activeTool && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '14px 16px calc(18px + var(--safe-bottom, 0px))',
                background: '#0e1015',
                borderTop: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '18px 18px 0 0',
                zIndex: 20,
              }}
            >
              {/* Drawer Header */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 700, color: '#ffffff', letterSpacing: '0.01em' }}>
                  {activeTool === 'crop'
                    ? 'Crop & Frame'
                    : activeTool === 'cut'
                    ? 'Trim clip'
                    : activeTool === 'sounds'
                      ? 'Audio & Sound mix'
                      : activeTool === 'filters'
                        ? 'Filters'
                        : activeTool === 'adjust'
                          ? 'Adjust & Retouch'
                          : activeTool === 'speed'
                            ? 'Playback speed'
                            : 'Text overlay (drag on media)'}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTool(null)}
                  style={{
                    height: 28,
                    padding: '0 13px',
                    borderRadius: 999,
                    border: 'none',
                    background: '#10b981',
                    color: '#04120c',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  Done
                </button>
              </div>

              {/* CROP & FRAME */}
              {activeTool === 'crop' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['original', '1:1', '4:5', '16:9', '9:16'] as const).map((ratio) => {
                      const active = cropAspect === ratio;
                      return (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setCropAspect(ratio)}
                          style={{
                            height: 30,
                            padding: '0 12px',
                            borderRadius: 999,
                            border: active ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.16)',
                            background: active ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.06)',
                            color: active ? '#10b981' : '#fff',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {ratio === 'original' ? 'Original' : ratio}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setCropAspect('original');
                        setCropZoom(1);
                        setCropOffset({ x: 0, y: 0 });
                      }}
                      style={{
                        height: 30,
                        padding: '0 10px',
                        borderRadius: 999,
                        border: 'none',
                        background: 'rgba(255,255,255,0.08)',
                        color: 'rgba(255,255,255,0.75)',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        marginLeft: 'auto',
                      }}
                    >
                      Reset
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'rgba(255,255,255,0.75)' }}>
                      <span>Zoom ({cropZoom.toFixed(1)}x)</span>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={cropZoom}
                        onChange={(e) => setCropZoom(Number(e.target.value))}
                        style={{ accentColor: '#10b981' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'rgba(255,255,255,0.75)' }}>
                      <span>Pan X ({cropOffset.x}%)</span>
                      <input
                        type="range"
                        min={-35}
                        max={35}
                        step={1}
                        value={cropOffset.x}
                        onChange={(e) => setCropOffset((prev) => ({ ...prev, x: Number(e.target.value) }))}
                        style={{ accentColor: '#10b981' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'rgba(255,255,255,0.75)' }}>
                      <span>Pan Y ({cropOffset.y}%)</span>
                      <input
                        type="range"
                        min={-35}
                        max={35}
                        step={1}
                        value={cropOffset.y}
                        onChange={(e) => setCropOffset((prev) => ({ ...prev, y: Number(e.target.value) }))}
                        style={{ accentColor: '#10b981' }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* CUT / TRIM */}
              {activeTool === 'cut' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'rgba(255,255,255,0.72)', fontWeight: 600 }}>
                      Selected length · <strong style={{ color: '#10b981' }}>{formatSec(clipDuration)}</strong>
                    </span>
                    {(trimStart > 0.1 || (duration > 0 && trimEnd < duration - 0.1)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTrimStart(0);
                          setTrimEnd(duration);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#10b981',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  {/* Visual trimmed timeline bar */}
                  <div
                    style={{
                      position: 'relative',
                      height: 10,
                      borderRadius: 999,
                      background: 'rgba(255,255,255,0.14)',
                      overflow: 'hidden',
                    }}
                  >
                    {duration > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${(trimStart / duration) * 100}%`,
                          width: `${Math.max(2, (((trimEnd || duration) - trimStart) / duration) * 100)}%`,
                          top: 0,
                          bottom: 0,
                          background: '#10b981',
                          borderRadius: 999,
                        }}
                      />
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>Start: {formatSec(trimStart)}</span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0.5, (trimEnd || duration) - 0.5)}
                        step={0.1}
                        value={trimStart}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimStart(v);
                          if (editVideoRef.current) editVideoRef.current.currentTime = v;
                        }}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>End: {formatSec(trimEnd || duration)}</span>
                      <input
                        type="range"
                        min={Math.min(duration, trimStart + 0.5)}
                        max={Math.max(0.5, duration)}
                        step={0.1}
                        value={trimEnd || duration}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTrimEnd(v);
                        }}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* SOUNDS / VOLUME MIX */}
              {activeTool === 'sounds' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    {selectedTrack ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                        <img
                          src={selectedTrack.artworkUrl}
                          alt={selectedTrack.title}
                          style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedTrack.title}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.62)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedTrack.artist}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.72)' }}>No background sound added</span>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      {selectedTrack && (
                        <button
                          type="button"
                          onClick={() => setSelectedTrack(null)}
                          style={{
                            height: 30,
                            padding: '0 12px',
                            borderRadius: 999,
                            border: '1px solid rgba(255,255,255,0.18)',
                            background: 'transparent',
                            color: 'rgba(255,255,255,0.84)',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Remove
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSoundsOpen(true)}
                        style={{
                          height: 30,
                          padding: '0 14px',
                          borderRadius: 999,
                          border: 'none',
                          background: 'rgba(16,185,129,0.2)',
                          color: '#10b981',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {selectedTrack ? 'Change' : 'Browse sounds'}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: selectedTrack ? '1fr 1fr' : '1fr', gap: 14 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>Original audio: {originalVolume}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={originalVolume}
                        onChange={(e) => setOriginalVolume(Number(e.target.value))}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                    {selectedTrack && (
                      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                        <span>Music volume: {musicVolume}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={musicVolume}
                          onChange={(e) => setMusicVolume(Number(e.target.value))}
                          style={{ accentColor: '#10b981', width: '100%' }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* FILTERS */}
              {activeTool === 'filters' && (
                <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
                  {VIDEO_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilterId(f.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 5,
                        background: 'none',
                        border: 'none',
                        color: filterId === f.id ? '#10b981' : 'rgba(255,255,255,0.8)',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          width: 50,
                          height: 50,
                          borderRadius: 12,
                          background: f.swatch,
                          border: filterId === f.id ? '2px solid #10b981' : '2px solid transparent',
                        }}
                      />
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>{f.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* ADJUST / LIGHTING */}
              {activeTool === 'adjust' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>Brightness: {brightness}%</span>
                      <input
                        type="range"
                        min={60}
                        max={150}
                        value={brightness}
                        onChange={(e) => setBrightness(Number(e.target.value))}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>Contrast: {contrast}%</span>
                      <input
                        type="range"
                        min={60}
                        max={150}
                        value={contrast}
                        onChange={(e) => setContrast(Number(e.target.value))}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <label style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5, color: 'rgba(255,255,255,0.74)' }}>
                      <span>Saturation: {saturation}%</span>
                      <input
                        type="range"
                        min={0}
                        max={180}
                        value={saturation}
                        onChange={(e) => setSaturation(Number(e.target.value))}
                        style={{ accentColor: '#10b981', width: '100%' }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setRetouch((r) => !r)}
                      style={{
                        height: 32,
                        padding: '0 12px',
                        borderRadius: 999,
                        border: retouch ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.2)',
                        background: retouch ? 'rgba(16,185,129,0.2)' : 'transparent',
                        color: retouch ? '#10b981' : '#fff',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Retouch
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBrightness(100);
                        setContrast(100);
                        setSaturation(100);
                        setRetouch(false);
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'rgba(255,255,255,0.68)',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}

              {/* SPEED */}
              {activeTool === 'speed' && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setSpeed(sp)}
                      style={{
                        flex: 1,
                        height: 38,
                        borderRadius: 12,
                        border: speed === sp ? '1.5px solid #10b981' : '1px solid rgba(255,255,255,0.14)',
                        background: speed === sp ? 'rgba(16,185,129,0.2)' : 'rgba(255,255,255,0.06)',
                        color: speed === sp ? '#10b981' : '#fff',
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              )}

              {/* TEXT OVERLAY */}
              {activeTool === 'text' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="Add text on video…"
                    value={overlayText}
                    onChange={(e) => setOverlayText(e.target.value)}
                    style={{
                      width: '100%',
                      height: 38,
                      borderRadius: 12,
                      border: '1px solid rgba(255,255,255,0.18)',
                      background: 'rgba(255,255,255,0.08)',
                      color: '#fff',
                      padding: '0 12px',
                      fontSize: 14,
                      outline: 'none',
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      {TEXT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Text color ${c}`}
                          onClick={() => setOverlayColor(c)}
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            background: c,
                            border: overlayColor === c ? '2px solid #10b981' : '1.5px solid rgba(255,255,255,0.35)',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      {(['top', 'center', 'bottom'] as const).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => {
                            setOverlayPos(pos);
                            setTextCoords({
                              x: 50,
                              y: pos === 'top' ? 18 : pos === 'bottom' ? 82 : 50,
                            });
                          }}
                          style={{
                            height: 26,
                            padding: '0 9px',
                            borderRadius: 999,
                            border: 'none',
                            background: overlayPos === pos ? '#10b981' : 'rgba(255,255,255,0.12)',
                            color: overlayPos === pos ? '#04120c' : '#fff',
                            fontSize: 11,
                            fontWeight: 700,
                            textTransform: 'capitalize',
                            cursor: 'pointer',
                          }}
                        >
                          {pos}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setOverlayPillBg((v) => !v)}
                        style={{
                          height: 26,
                          padding: '0 9px',
                          borderRadius: 999,
                          border: 'none',
                          background: overlayPillBg ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.08)',
                          color: '#fff',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Bg
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* BOO SOUNDS SHEET (Apple Catalogue API via Vibra_Music pattern)    */}
      {/* ================================================================= */}
      {soundsOpen && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 180,
            background: 'rgba(0,0,0,0.62)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
          }}
          onClick={() => {
            stopSoundPreview();
            setSoundsOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              height: '82dvh',
              background: '#0d0f14',
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              borderTop: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              paddingBottom: 'var(--safe-bottom, 0px)',
            }}
          >
            {/* Sheet Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px 10px',
              }}
            >
              <button
                type="button"
                aria-label="Close sounds"
                onClick={() => {
                  stopSoundPreview();
                  setSoundsOpen(false);
                }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'rgba(255,255,255,0.08)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <ArrowLeft size={18} />
              </button>
              <span style={{ fontSize: 16, fontWeight: 800 }}>Sounds</span>
              <div style={{ width: 34 }} />
            </div>

            {/* Search Input */}
            <div style={{ padding: '0 16px 12px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  height: 42,
                  padding: '0 14px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <Search size={16} style={{ color: 'rgba(255,255,255,0.55)', flexShrink: 0 }} />
                <input
                  type="text"
                  placeholder="Search songs or artists"
                  value={soundQuery}
                  onChange={(e) => setSoundQuery(e.target.value)}
                  style={{
                    flex: 1,
                    background: 'none',
                    border: 'none',
                    color: '#fff',
                    fontSize: 14,
                    outline: 'none',
                  }}
                />
                {soundQuery && (
                  <button
                    type="button"
                    onClick={() => setSoundQuery('')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'rgba(255,255,255,0.6)',
                      cursor: 'pointer',
                      display: 'flex',
                    }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>

            {/* Tabs: For you | Saved */}
            <div
              style={{
                display: 'flex',
                borderBottom: '1px solid rgba(255,255,255,0.08)',
                padding: '0 16px',
                gap: 20,
              }}
            >
              {([
                { id: 'for_you', label: soundQuery.trim() ? 'Results' : 'For you' },
                { id: 'saved', label: `Saved${savedSounds.length > 0 ? ` (${savedSounds.length})` : ''}` },
              ] as const).map((t) => {
                const active = soundsTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSoundsTab(t.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      borderBottom: active ? '2px solid #10b981' : '2px solid transparent',
                      color: active ? '#fff' : 'rgba(255,255,255,0.55)',
                      fontSize: 14,
                      fontWeight: active ? 700 : 600,
                      padding: '8px 2px 10px',
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Track List */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 16px 24px', WebkitOverflowScrolling: 'touch' }}>
              {loadingSounds && soundsTab === 'for_you' ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40, gap: 10, color: 'rgba(255,255,255,0.65)' }}>
                  <Loader2 size={18} className="spin" />
                  <span style={{ fontSize: 13.5 }}>Loading sounds…</span>
                </div>
              ) : displayedSounds.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '44px 20px', color: 'rgba(255,255,255,0.55)', fontSize: 13.5 }}>
                  {soundsTab === 'saved'
                    ? 'Tap the bookmark icon on any sound to save it here.'
                    : 'No sounds found. Try another artist or song title.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {displayedSounds.map((track) => {
                    const isPreviewing = previewingTrackId === track.id;
                    const isSaved = savedSounds.some((s) => s.id === track.id);
                    const isSelected = selectedTrack?.id === track.id;
                    return (
                      <div
                        key={track.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: '6px 8px',
                          borderRadius: 14,
                          background: isSelected || isPreviewing ? 'rgba(16,185,129,0.1)' : 'transparent',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => togglePreviewTrack(track)}
                          style={{
                            position: 'relative',
                            width: 48,
                            height: 48,
                            borderRadius: 10,
                            overflow: 'hidden',
                            border: 'none',
                            padding: 0,
                            background: '#1f232b',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          {track.artworkUrl && (
                            <img
                              src={track.artworkUrl}
                              alt={track.title}
                              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            />
                          )}
                          <span
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background: 'rgba(0,0,0,0.34)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#fff',
                            }}
                          >
                            {isPreviewing ? <Pause size={18} fill="#fff" /> : <Play size={18} fill="#fff" />}
                          </span>
                        </button>

                        <div
                          onClick={() => togglePreviewTrack(track)}
                          style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                        >
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              color: isSelected ? '#10b981' : '#fff',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {track.title}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'rgba(255,255,255,0.6)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              marginTop: 2,
                            }}
                          >
                            {track.artist} · {formatSec(Math.min(30, track.durationSec || 30))}
                          </div>
                        </div>

                        <button
                          type="button"
                          aria-label={isSaved ? 'Remove from saved' : 'Save sound'}
                          onClick={() => toggleSaveSound(track)}
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: '50%',
                            border: 'none',
                            background: 'transparent',
                            color: isSaved ? '#10b981' : 'rgba(255,255,255,0.65)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <Bookmark size={17} fill={isSaved ? '#10b981' : 'none'} />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSelectTrack(track)}
                          style={{
                            height: 32,
                            padding: '0 14px',
                            borderRadius: 999,
                            border: 'none',
                            background: isSelected ? 'rgba(16,185,129,0.22)' : '#10b981',
                            color: isSelected ? '#10b981' : '#04120c',
                            fontSize: 12.5,
                            fontWeight: 800,
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          {isSelected ? 'Using' : 'Use'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modalNode, document.body);
}

function RailButton({
  icon,
  label,
  active = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 3,
        background: 'none',
        border: 'none',
        color: active ? '#10b981' : '#ffffff',
        cursor: 'pointer',
        padding: 0,
      }}
    >
      {icon}
      <span style={{ fontSize: 10.5, fontWeight: 600 }}>{label}</span>
    </button>
  );
}
