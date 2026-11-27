import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  ImagePlus,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CinemaPresetId,
  GradeSettings,
  INITIAL_GRADE_SETTINGS,
  PRESET_CONFIGS,
  renderCinematicToCanvas,
} from './utils/cinematicGrade';

type ViewMode = 'compare' | 'cinematic' | 'original';

interface PhotoItem {
  id: string;
  name: string;
  originalUrl: string;
  pregradedUrl?: string;
  width: number;
  height: number;
  isSample?: boolean;
}

const SAMPLE_ORIGINAL_URL = '/assets/aistudio/7666_copy_ba196335.jpg';
const SAMPLE_CINEMATIC_URL = '/src/assets/images/cinematic_portrait_grade_1795782475566.jpg';

const SAMPLE_PHOTO: PhotoItem = {
  id: 'sample-hafezieh',
  name: 'عکس نمونه',
  originalUrl: SAMPLE_ORIGINAL_URL,
  pregradedUrl: SAMPLE_CINEMATIC_URL,
  width: 4,
  height: 3,
  isSample: true,
};

const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

export default function App() {
  const [photos, setPhotos] = useState<PhotoItem[]>([SAMPLE_PHOTO]);
  const [activePhotoId, setActivePhotoId] = useState<string>(SAMPLE_PHOTO.id);
  const [photoSettingsMap, setPhotoSettingsMap] = useState<Record<string, GradeSettings>>({});

  const [viewMode, setViewMode] = useState<ViewMode>('compare');
  const [splitPercent, setSplitPercent] = useState<number>(54);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [isFileDraggingOver, setIsFileDraggingOver] = useState<boolean>(false);
  const [isPickingFocus, setIsPickingFocus] = useState<boolean>(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [gradedPreviewUrl, setGradedPreviewUrl] = useState<string>(SAMPLE_CINEMATIC_URL);
  const [isRenderingPreview, setIsRenderingPreview] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const controlsRef = useRef<HTMLElement | null>(null);
  const loadedImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const objectUrlsRef = useRef<string[]>([]);

  const activePhoto = photos.find((p) => p.id === activePhotoId) ?? photos[0];
  const activeSettings: GradeSettings =
    photoSettingsMap[activePhoto.id] ?? INITIAL_GRADE_SETTINGS;

  // Determine whether the sample photo is using untouched default pre-graded view
  const isSampleDefault =
    Boolean(activePhoto.isSample) && photoSettingsMap[activePhoto.id] === undefined;

  const updateActiveSettings = useCallback(
    (updater: (prev: GradeSettings) => GradeSettings) => {
      setPhotoSettingsMap((prev) => {
        const current = prev[activePhoto.id] ?? INITIAL_GRADE_SETTINGS;
        return {
          ...prev,
          [activePhoto.id]: updater(current),
        };
      });
    },
    [activePhoto.id]
  );

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  // Render live cinematic preview whenever active photo or settings change
  useEffect(() => {
    let cancelled = false;

    if (isSampleDefault && activePhoto.pregradedUrl) {
      setGradedPreviewUrl(activePhoto.pregradedUrl);
      setIsRenderingPreview(false);
      return;
    }

    const loadImage = (url: string): Promise<HTMLImageElement> => {
      const cached = loadedImageCacheRef.current.get(url);
      if (cached && cached.complete && cached.naturalWidth > 0) {
        return Promise.resolve(cached);
      }
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
        img.onload = () => {
          loadedImageCacheRef.current.set(url, img);
          resolve(img);
        };
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = url;
      });
    };

    setIsRenderingPreview(true);
    const raf = requestAnimationFrame(() => {
      loadImage(activePhoto.originalUrl)
        .then((img) => {
          if (cancelled) return;
          const offscreen = document.createElement('canvas');
          renderCinematicToCanvas(img, offscreen, activeSettings, 1400);
          const dataUrl = offscreen.toDataURL('image/jpeg', 0.92);
          if (!cancelled) {
            setGradedPreviewUrl(dataUrl);
            setIsRenderingPreview(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setGradedPreviewUrl(activePhoto.pregradedUrl ?? activePhoto.originalUrl);
            setIsRenderingPreview(false);
          }
        });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [activePhoto, activeSettings, isSampleDefault]);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const container = stageRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(4, Math.min(96, raw)));
  }, []);

  useEffect(() => {
    if (!isDraggingSplit) return;

    const handleMove = (e: PointerEvent) => updateSplitFromClientX(e.clientX);
    const handleUp = () => setIsDraggingSplit(false);

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);

    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [isDraggingSplit, updateSplitFromClientX]);

  useEffect(() => {
    if (!isLightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLightboxOpen]);

  const processFiles = useCallback((fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);

    const files = Array.from(fileList);
    const validFiles = files.filter((f) => ACCEPTED_MIME_TYPES.has(f.type));

    if (validFiles.length === 0) {
      setUploadError('لطفاً فقط فایل تصویری با فرمت JPG، PNG یا WebP انتخاب کنید.');
      return;
    }

    validFiles.forEach((file, index) => {
      if (file.size > 30 * 1024 * 1024) {
        setUploadError('حجم هر تصویر نباید بیشتر از ۳۰ مگابایت باشد.');
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(objectUrl);

      const probe = new Image();
      probe.onload = () => {
        loadedImageCacheRef.current.set(objectUrl, probe);
        const newId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'تصویر جدید';
        const newItem: PhotoItem = {
          id: newId,
          name: cleanName,
          originalUrl: objectUrl,
          width: probe.naturalWidth || 4,
          height: probe.naturalHeight || 3,
        };

        setPhotos((prev) => [...prev, newItem]);
        if (index === 0) {
          setActivePhotoId(newId);
          setViewMode('compare');
          setSplitPercent(54);
        }
      };
      probe.onerror = () => {
        setUploadError('خواندن یکی از تصاویر ناموفق بود. لطفاً فایل دیگری امتحان کنید.');
      };
      probe.src = objectUrl;
    });
  }, []);

  const handleRemovePhoto = (id: string) => {
    const target = photos.find((p) => p.id === id);
    if (!target || target.isSample) return;

    setPhotos((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (activePhotoId === id && next.length > 0) {
        setActivePhotoId(next[next.length - 1].id);
      }
      return next;
    });
    setPhotoSettingsMap((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handlePresetSelect = (presetId: CinemaPresetId) => {
    const preset = PRESET_CONFIGS[presetId].settings;
    updateActiveSettings((prev) => ({
      ...preset,
      focusX: prev.focusX,
      focusY: prev.focusY,
    }));
  };

  const handleResetSettings = () => {
    setIsPickingFocus(false);
    setPhotoSettingsMap((prev) => {
      const copy = { ...prev };
      delete copy[activePhoto.id];
      return copy;
    });
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = stageRef.current;
    if (!container) return;

    if (isPickingFocus) {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const fx = Math.max(0.1, Math.min(0.9, (e.clientX - rect.left) / rect.width));
        const fy = Math.max(0.1, Math.min(0.9, (e.clientY - rect.top) / rect.height));
        updateActiveSettings((prev) => ({ ...prev, focusX: fx, focusY: fy }));
      }
      setIsPickingFocus(false);
      return;
    }

    if (viewMode === 'compare') {
      setIsDraggingSplit(true);
      updateSplitFromClientX(e.clientX);
    }
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSplitPercent((prev) => Math.max(4, prev - 3));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSplitPercent((prev) => Math.min(96, prev + 3));
    }
  };

  const handleDownload = async () => {
    if (isExporting) return;
    setIsExporting(true);

    try {
      const downloadName = `${activePhoto.name.replace(/\s+/g, '-')}-cinematic.jpg`;

      if (isSampleDefault && activePhoto.pregradedUrl) {
        const link = document.createElement('a');
        link.href = activePhoto.pregradedUrl;
        link.download = downloadName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setIsExporting(false);
        return;
      }

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const cached = loadedImageCacheRef.current.get(activePhoto.originalUrl);
        if (cached && cached.complete && cached.naturalWidth > 0) {
          resolve(cached);
          return;
        }
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.referrerPolicy = 'no-referrer';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Export load failed'));
        el.src = activePhoto.originalUrl;
      });

      const fullCanvas = document.createElement('canvas');
      renderCinematicToCanvas(img, fullCanvas, activeSettings);
      const dataUrl = fullCanvas.toDataURL('image/jpeg', 0.96);

      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setIsExporting(false);
    }
  };

  const aspectRatioStyle: React.CSSProperties = {
    aspectRatio: `${activePhoto.width} / ${activePhoto.height}`,
  };

  return (
    <div className="min-h-screen bg-[#050505] text-zinc-100 flex flex-col">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        multiple
        className="hidden"
        onChange={(e) => {
          processFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Bar: 3-Zone Contract */}
      <header className="w-full border-b border-zinc-800/90 bg-[#050505]/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#stage"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705] rounded"
          >
            استودیو رنگ سینمایی
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400">
            <button
              type="button"
              onClick={() => setViewMode('compare')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                viewMode === 'compare' ? 'text-white border-[#F2B705]' : 'border-transparent'
              }`}
            >
              مقایسه قبل و بعد
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cinematic')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                viewMode === 'cinematic' ? 'text-white border-[#F2B705]' : 'border-transparent'
              }`}
            >
              نتیجه سینمایی
            </button>
            <button
              type="button"
              onClick={() => setViewMode('original')}
              className={`hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
                viewMode === 'original' ? 'text-white border-[#F2B705]' : 'border-transparent'
              }`}
            >
              تصویر اصلی
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="hover:text-[#F2B705] text-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 border-transparent"
            >
              آپلود عکس جدید
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-zinc-950 bg-[#F2B705] rounded-lg hover:bg-[#ffd038] active:scale-[0.99] transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] disabled:opacity-60"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isExporting ? 'در حال ذخیره...' : 'دانلود تصویر نهایی'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="stage" className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Title & Mode Toolbar */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              تصحیح رنگ و نور سینمایی با حفظ کامل جزئیات
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs sm:text-sm text-zinc-400">
              <span>حفظ ۱۰۰٪ جزئیات تصویر</span>
              <span aria-hidden="true">·</span>
              <span>فوکوس نوری روی سوژه‌های مرکزی</span>
              <span aria-hidden="true">·</span>
              <span>پشتیبانی از آپلود تصاویر دلخواه</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[#121214] hover:bg-zinc-900 border border-zinc-700 hover:border-[#F2B705]/70 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ImagePlus className="w-4 h-4 text-[#F2B705] shrink-0" aria-hidden="true" />
              <span>آپلود عکس جدید</span>
            </button>

            <div
              role="tablist"
              aria-label="حالت نمایش تصویر"
              className="flex items-center gap-1 p-1 bg-[#121214] border border-zinc-800 rounded-lg"
            >
              <button
                role="tab"
                aria-selected={viewMode === 'compare'}
                type="button"
                onClick={() => setViewMode('compare')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'compare'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                مقایسه
              </button>
              <button
                role="tab"
                aria-selected={viewMode === 'cinematic'}
                type="button"
                onClick={() => setViewMode('cinematic')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'cinematic'
                    ? 'bg-[#F2B705] text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                سینمایی
              </button>
              <button
                role="tab"
                aria-selected={viewMode === 'original'}
                type="button"
                onClick={() => setViewMode('original')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'original'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                اصلی
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsLightboxOpen(true)}
              aria-label="نمایش تمام‌صفحه"
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#121214] border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705]"
            >
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="mb-5 px-4 py-3 rounded-xl bg-red-950/50 border border-red-800/70 text-red-200 text-xs sm:text-sm flex items-center justify-between gap-4"
          >
            <span>{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              aria-label="بستن پیام خطا"
              className="text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Two-Column Gallery Stage + Darkroom Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Media Stage + Photo Strip */}
          <div className="lg:col-span-8 xl:col-span-9 flex flex-col gap-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsFileDraggingOver(true);
              }}
              onDragLeave={() => setIsFileDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsFileDraggingOver(false);
                processFiles(e.dataTransfer.files);
              }}
              className="relative w-full flex justify-center bg-[#0c0c0e] border border-zinc-800/90 rounded-2xl p-2 sm:p-3 overflow-hidden"
            >
              <div
                ref={stageRef}
                dir="ltr"
                style={aspectRatioStyle}
                onPointerDown={handleStagePointerDown}
                className={`relative w-full max-h-[72vh] rounded-xl overflow-hidden bg-[#121214] select-none mx-auto ${
                  isPickingFocus
                    ? 'cursor-crosshair'
                    : viewMode === 'compare'
                    ? 'cursor-ew-resize touch-none'
                    : ''
                }`}
              >
                {/* Layer 1: Base Image */}
                {viewMode === 'original' ? (
                  <img
                    src={activePhoto.originalUrl}
                    alt={activePhoto.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain block"
                    draggable={false}
                  />
                ) : (
                  <img
                    src={gradedPreviewUrl}
                    alt={`${activePhoto.name} - فضای سینمایی`}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-contain block transition-opacity duration-150 ${
                      isRenderingPreview ? 'opacity-85' : 'opacity-100'
                    }`}
                    draggable={false}
                  />
                )}

                {/* Layer 2: Clipped Original on Left Side during Compare Mode */}
                {viewMode === 'compare' && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                  >
                    <img
                      src={activePhoto.originalUrl}
                      alt="نمای قبل از تصحیح رنگ"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain block"
                      draggable={false}
                    />
                  </div>
                )}

                {/* Focus Point Marker when picking focus */}
                {isPickingFocus && (
                  <div
                    style={{
                      left: `${activeSettings.focusX * 100}%`,
                      top: `${activeSettings.focusY * 100}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none w-12 h-12 rounded-full border-2 border-[#F2B705] bg-[#F2B705]/15 flex items-center justify-center"
                  >
                    <div className="w-2 h-2 rounded-full bg-[#F2B705]" />
                  </div>
                )}

                {/* Split Divider Handle */}
                {viewMode === 'compare' && !isPickingFocus && (
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label="اسلایدر مقایسه قبل و بعد"
                    aria-valuemin={4}
                    aria-valuemax={96}
                    aria-valuenow={Math.round(splitPercent)}
                    onKeyDown={handleSliderKeyDown}
                    style={{ left: `${splitPercent}%` }}
                    className="absolute inset-y-0 -translate-x-1/2 w-8 flex items-center justify-center focus-visible:outline-none group"
                  >
                    <div className="w-0.5 h-full bg-white/85 shadow-[0_0_12px_rgba(0,0,0,0.8)]" />
                    <div className="absolute w-9 h-9 rounded-full bg-[#050505]/90 border border-[#F2B705] flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
                      <span className="text-[11px] font-mono-tabular text-[#F2B705] font-semibold">
                        ↔
                      </span>
                    </div>
                  </div>
                )}

                {/* Measured Scrim Labels */}
                <div
                  dir="rtl"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-end justify-between px-5 pb-3.5 text-xs text-zinc-200"
                >
                  {isPickingFocus ? (
                    <span className="font-medium text-[#F2B705]">
                      روی سوژه اصلی کلیک کنید تا مرکز نور و فوکوس تنظیم شود
                    </span>
                  ) : viewMode === 'compare' ? (
                    <>
                      <span className="font-medium text-white">بعد · فضای سینمایی</span>
                      <span className="font-medium text-zinc-300">قبل · تصویر اصلی</span>
                    </>
                  ) : viewMode === 'cinematic' ? (
                    <>
                      <span className="font-medium text-white">نمای نهایی سینمایی</span>
                      <span className="text-zinc-300 font-mono-tabular">
                        {activePhoto.width}×{activePhoto.height}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-medium text-zinc-200">تصویر اصلی بدون تغییر</span>
                      <span className="text-zinc-400 font-mono-tabular">Original</span>
                    </>
                  )}
                </div>
              </div>

              {/* Drag-and-Drop File Overlay */}
              {isFileDraggingOver && (
                <div className="absolute inset-0 z-20 bg-[#050505]/90 border-2 border-dashed border-[#F2B705] rounded-2xl flex flex-col items-center justify-center gap-3 pointer-events-none">
                  <Upload className="w-8 h-8 text-[#F2B705]" aria-hidden="true" />
                  <p className="text-sm font-semibold text-white">
                    تصویر را اینجا رها کنید تا وارد فضای سینمایی شود
                  </p>
                </div>
              )}
            </div>

            {/* Uploaded Photos Strip + Quick Upload Trigger */}
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 h-20 w-28 rounded-xl border border-dashed border-zinc-700 hover:border-[#F2B705] bg-[#121214] hover:bg-zinc-900 flex flex-col items-center justify-center gap-1.5 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                <ImagePlus className="w-5 h-5 text-[#F2B705]" aria-hidden="true" />
                <span className="text-[11px] font-medium whitespace-nowrap">افزودن عکس</span>
              </button>

              {photos.map((item) => {
                const isActive = item.id === activePhoto.id;
                return (
                  <div
                    key={item.id}
                    className={`relative shrink-0 h-20 w-28 rounded-xl overflow-hidden border transition-all ${
                      isActive
                        ? 'border-[#F2B705] ring-1 ring-[#F2B705]/40'
                        : 'border-zinc-800 hover:border-zinc-600 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePhotoId(item.id);
                        setIsPickingFocus(false);
                      }}
                      className="w-full h-full block cursor-pointer focus-visible:outline-none"
                    >
                      <img
                        src={item.pregradedUrl ?? item.originalUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2 py-1 text-right">
                        <span className="block text-[10px] font-medium text-white truncate">
                          {item.name}
                        </span>
                      </div>
                    </button>

                    {!item.isSample && (
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(item.id)}
                        aria-label={`حذف ${item.name}`}
                        className="absolute top-1 left-1 w-5 h-5 rounded-md bg-black/75 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Darkroom Controls Column */}
          <aside
            ref={controlsRef}
            className="lg:col-span-4 xl:col-span-3 bg-[#121214] border border-zinc-800 rounded-2xl p-5 flex flex-col gap-5"
          >
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#F2B705]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-white">تنظیمات رنگ و نور</h2>
              </div>
              <button
                type="button"
                onClick={handleResetSettings}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>بازنشانی</span>
              </button>
            </div>

            {/* Presets */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-zinc-300">حال‌وهوای سینمایی</span>
              <div className="grid grid-cols-1 gap-1.5">
                {(Object.keys(PRESET_CONFIGS) as CinemaPresetId[]).map((presetKey) => {
                  const isSelected = !isSampleDefault && activeSettings.preset === presetKey;
                  return (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => handlePresetSelect(presetKey)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border text-right transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#F2B705]/15 border-[#F2B705] text-[#F2B705]'
                          : 'bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
                      }`}
                    >
                      {PRESET_CONFIGS[presetKey].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Focus Target Button */}
            <div className="flex items-center justify-between gap-2 py-2 border-y border-zinc-800/80">
              <div className="text-xs">
                <span className="block font-medium text-zinc-200">مرکز فوکوس سوژه</span>
                <span className="text-[11px] text-zinc-400 font-mono-tabular">
                  {Math.round(activeSettings.focusX * 100)}%, {Math.round(activeSettings.focusY * 100)}%
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsPickingFocus((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isPickingFocus
                    ? 'bg-[#F2B705] text-zinc-950 border-[#F2B705]'
                    : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-600'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isPickingFocus ? 'روی عکس کلیک کنید' : 'انتخاب روی عکس'}</span>
              </button>
            </div>

            {/* Sliders */}
            <div className="flex flex-col gap-3.5">
              <SliderControl
                id="contrast-range"
                label="کنتراست و عمق فیلم"
                value={activeSettings.contrast}
                unit="%"
                min={85}
                max={135}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, contrast: v }))}
              />
              <SliderControl
                id="saturation-range"
                label="غنای رنگ"
                value={activeSettings.saturation}
                unit="%"
                min={80}
                max={140}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, saturation: v }))}
              />
              <SliderControl
                id="teal-range"
                label="سایه‌های زمردی-آبی"
                value={activeSettings.tealShadows}
                unit="%"
                min={0}
                max={100}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, tealShadows: v }))}
              />
              <SliderControl
                id="amber-range"
                label="نور گرم طلایی"
                value={activeSettings.amberHighlights}
                unit="%"
                min={0}
                max={100}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, amberHighlights: v }))}
              />
              <SliderControl
                id="halation-range"
                label="هاله نوری سینمایی"
                value={activeSettings.halation}
                unit="%"
                min={0}
                max={100}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, halation: v }))}
              />
              <SliderControl
                id="focus-light-range"
                label="نور متمرکز سوژه وسط"
                value={activeSettings.centerFocusLight}
                unit="%"
                min={0}
                max={100}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, centerFocusLight: v }))}
              />
              <SliderControl
                id="vignette-range"
                label="تیرگی حاشیه برای فوکوس"
                value={activeSettings.vignette}
                unit="%"
                min={0}
                max={100}
                onChange={(v) => updateActiveSettings((p) => ({ ...p, vignette: v }))}
              />
            </div>

            <button
              type="button"
              onClick={handleDownload}
              disabled={isExporting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-zinc-950 bg-[#F2B705] hover:bg-[#ffd038] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isExporting ? 'در حال ذخیره...' : 'ذخیره تصویر با کیفیت کامل'}</span>
            </button>
          </aside>
        </div>
      </main>

      {/* Fullscreen Lightbox Modal */}
      {isLightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="نمایش بزرگ تصویر سینمایی"
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4 sm:p-8"
          onClick={() => setIsLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setIsLightboxOpen(false)}
            aria-label="بستن نمایش تمام‌صفحه"
            className="absolute top-5 left-5 w-10 h-10 rounded-full bg-zinc-900/90 border border-zinc-700 text-white hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          <div
            className="relative max-w-6xl max-h-[88vh] w-full flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={viewMode === 'original' ? activePhoto.originalUrl : gradedPreviewUrl}
              alt="نمای تمام‌صفحه"
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[86vh] object-contain rounded-xl border border-zinc-800 bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}

interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

function SliderControl({ id, label, value, unit, min, max, onChange }: SliderControlProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="text-zinc-200 font-medium">
          {label}
        </label>
        <span className="font-mono-tabular text-[#F2B705]">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="cinema-slider w-full"
      />
    </div>
  );
}
