import { useEffect, useRef, useState } from 'react';
import { FlipHorizontal2, RotateCcw, RotateCw, SlidersHorizontal, Sun, X, ZoomIn } from 'lucide-react';

interface ImageEditorModalProps {
  src: string;
  mode: 'avatar' | 'banner';
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}

export function ImageEditorModal({ src, mode, onCancel, onApply }: ImageEditorModalProps) {
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [showColorTools, setShowColorTools] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const frameW = mode === 'avatar' ? 240 : 320;
  const frameH = mode === 'avatar' ? 240 : 112;

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = src;
  }, [src]);

  // Base cover scale so image fills the crop frame at zoom = 1
  const isRotated90 = Math.abs(rotation % 180) === 90;
  const effW = imgSize ? (isRotated90 ? imgSize.h : imgSize.w) : 1;
  const effH = imgSize ? (isRotated90 ? imgSize.w : imgSize.h) : 1;
  const baseScale = imgSize ? Math.max(frameW / effW, frameH / effH) : 1;

  const clampOffset = (nx: number, ny: number, z = zoom) => {
    const renderedW = effW * baseScale * z;
    const renderedH = effH * baseScale * z;
    const maxX = Math.max(0, (renderedW - frameW) / 2);
    const maxY = Math.max(0, (renderedH - frameH) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleZoomChange = (nextZoom: number) => {
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
    setFlipH(false);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
  };

  const handleApply = () => {
    const img = imgRef.current;
    if (!img || !imgSize) return;

    const outW = mode === 'avatar' ? 512 : 1200;
    const outH = mode === 'avatar' ? 512 : 420;
    const ratioX = outW / frameW;
    const ratioY = outH / frameH;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0E1116';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
    ctx.translate(outW / 2 + offset.x * ratioX, outH / 2 + offset.y * ratioY);
    ctx.rotate((rotation * Math.PI) / 180);
    if (flipH) ctx.scale(-1, 1);

    const drawW = imgSize.w * baseScale * zoom * ratioX;
    const drawH = imgSize.h * baseScale * zoom * ratioY;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    onApply(canvas.toDataURL('image/jpeg', 0.88));
  };

  const filterCss = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;

  return (
    <div className="modal-backdrop" style={{ zIndex: 90 }} onClick={onCancel}>
      <div
        className="modal-sheet"
        style={{ maxWidth: 420, padding: 18, maxHeight: '92dvh', overflowY: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: 17, margin: 0 }}>
              {mode === 'avatar' ? 'Adjust Profile Picture' : 'Adjust Profile Banner'}
            </h2>
            <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
              Drag to reposition · Pinch/slide to zoom
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" aria-label="Close" onClick={onCancel}>
            <X size={18} />
          </button>
        </div>

        {/* Interactive Crop Viewport */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            background: '#090B0E',
            borderRadius: 12,
            padding: 16,
            marginBottom: 14,
            overflow: 'hidden',
            touchAction: 'none',
            userSelect: 'none',
          }}
        >
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              width: frameW,
              height: frameH,
              borderRadius: mode === 'avatar' ? '50%' : 10,
              overflow: 'hidden',
              position: 'relative',
              cursor: 'grab',
              boxShadow: '0 0 0 2px rgba(255,255,255,0.85), 0 0 0 9999px rgba(0,0,0,0.45)',
              background: '#111317',
            }}
          >
            {imgSize && (
              <img
                src={src}
                alt="Crop preview"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: imgSize.w * baseScale,
                  height: imgSize.h * baseScale,
                  maxWidth: 'none',
                  filter: filterCss,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom}) rotate(${rotation}deg) scaleX(${flipH ? -1 : 1})`,
                  transformOrigin: 'center center',
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>
        </div>

        {/* Zoom Slider */}
        <div className="field" style={{ marginBottom: 10 }}>
          <div className="row-between" style={{ fontSize: 12.5 }}>
            <span className="row muted" style={{ gap: 5 }}><ZoomIn size={14} /> Zoom</span>
            <span className="tabular muted">{zoom.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--safe-emerald)' }}
          />
        </div>

        {/* Transform & Tone Quick Bar */}
        <div className="row-wrap" style={{ gap: 6, marginBottom: 10 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setRotation((r) => (r - 90 + 360) % 360);
              setOffset({ x: 0, y: 0 });
            }}
          >
            <RotateCcw size={13} /> Rotate L
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setRotation((r) => (r + 90) % 360);
              setOffset({ x: 0, y: 0 });
            }}
          >
            <RotateCw size={13} /> Rotate R
          </button>
          <button
            type="button"
            className={`btn btn-sm ${flipH ? 'btn-safe' : 'btn-secondary'}`}
            onClick={() => setFlipH((v) => !v)}
          >
            <FlipHorizontal2 size={13} /> Flip
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showColorTools ? 'btn-safe' : 'btn-secondary'}`}
            onClick={() => setShowColorTools((v) => !v)}
          >
            <SlidersHorizontal size={13} /> Tone
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleReset}>
            Reset
          </button>
        </div>

        {showColorTools && (
          <div className="card-subtle form-stack" style={{ padding: 12, marginBottom: 12, gap: 8 }}>
            <div className="field">
              <div className="row-between" style={{ fontSize: 12 }}>
                <span className="row muted" style={{ gap: 4 }}><Sun size={12} /> Brightness</span>
                <span className="tabular muted">{brightness}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={140}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--safe-emerald)' }}
              />
            </div>
            <div className="field">
              <div className="row-between" style={{ fontSize: 12 }}>
                <span className="muted">Contrast</span>
                <span className="tabular muted">{contrast}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={140}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--safe-emerald)' }}
              />
            </div>
            <div className="field">
              <div className="row-between" style={{ fontSize: 12 }}>
                <span className="muted">Saturation</span>
                <span className="tabular muted">{saturation}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={160}
                value={saturation}
                onChange={(e) => setSaturation(Number(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--safe-emerald)' }}
              />
            </div>
          </div>
        )}

        <div className="grid-2" style={{ marginTop: 6 }}>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button id="btn-apply-crop" type="button" className="btn btn-primary" onClick={handleApply}>
            Apply Photo
          </button>
        </div>
      </div>
    </div>
  );
}
