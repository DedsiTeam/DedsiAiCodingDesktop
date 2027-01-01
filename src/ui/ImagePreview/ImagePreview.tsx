import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minimize2, RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "../Button/Button";
import { cx } from "../utils";
import "./ImagePreview.css";

const MIN_SCALE = 0.25;
const MAX_SCALE = 8;
const ZOOM_STEP = 1.25;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function isSafeImageSrc(src: unknown): src is string {
  return typeof src === "string" && /^(data:|blob:|https?:)/i.test(src.trim());
}

export interface ImagePreviewProps {
  open: boolean;
  src: string;
  alt?: string;
  onClose: () => void;
}

function ImagePreviewPanel({ src, alt, onClose }: Omit<ImagePreviewProps, "open">) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  const stateRef = useRef({ scale, offset });
  stateRef.current = { scale, offset };

  const resetView = useCallback(() => {
    setAnimating(true);
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setRotation(0);
  }, []);

  const zoomTo = useCallback((nextScaleRaw: number, focal?: { x: number; y: number }, animate = false) => {
    const { scale: prevScale, offset: prevOffset } = stateRef.current;
    const nextScale = clamp(nextScaleRaw, MIN_SCALE, MAX_SCALE);
    setAnimating(animate);
    if (nextScale <= 1.001) {
      setScale(nextScale);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const stage = stageRef.current;
    const cx = stage ? stage.clientWidth / 2 : window.innerWidth / 2;
    const cy = stage ? stage.clientHeight / 2 : window.innerHeight / 2;
    const mx = (focal?.x ?? cx) - cx;
    const my = (focal?.y ?? cy) - cy;
    const ratio = nextScale / prevScale;
    setScale(nextScale);
    setOffset({
      x: mx - (mx - prevOffset.x) * ratio,
      y: my - (my - prevOffset.y) * ratio,
    });
  }, []);

  const getActualPixelScale = useCallback(() => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.offsetWidth) return 2;
    return clamp(img.naturalWidth / img.offsetWidth, MIN_SCALE, MAX_SCALE);
  }, []);

  const toggleActualSize = useCallback(() => {
    const actual = getActualPixelScale();
    if (Math.abs(stateRef.current.scale - actual) < 0.05 || (actual <= 1.05 && stateRef.current.scale > 1.05)) {
      zoomTo(1, undefined, true);
    } else {
      zoomTo(actual > 1.05 ? actual : 2, undefined, true);
    }
  }, [getActualPixelScale, zoomTo]);

  const rotate = useCallback(() => {
    setAnimating(true);
    setRotation((r) => r + 90);
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomTo(stateRef.current.scale * ZOOM_STEP, undefined, true);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomTo(stateRef.current.scale / ZOOM_STEP, undefined, true);
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      } else if (e.key === "1") {
        e.preventDefault();
        toggleActualSize();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        rotate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [resetView, rotate, toggleActualSize, zoomTo]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const intensity = e.ctrlKey ? 0.012 : 0.0022;
      const factor = Math.exp(-e.deltaY * intensity);
      zoomTo(stateRef.current.scale * factor, { x: e.clientX, y: e.clientY }, false);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomTo]);

  const onPointerDown = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (e.button !== 0 || scale <= 1.001) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setAnimating(false);
    setDragging(true);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
      moved: false,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    setOffset({ x: drag.originX + dx, y: drag.originY + dy });
  };

  const endDrag = (e: ReactPointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.moved) suppressClickRef.current = true;
    dragRef.current = null;
    setDragging(false);
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLImageElement>) => {
    e.stopPropagation();
    if (scale > 1.05) {
      zoomTo(1, undefined, true);
    } else {
      const actual = getActualPixelScale();
      const target = actual > 1.3 ? Math.min(actual, 4) : 2.5;
      zoomTo(target, { x: e.clientX, y: e.clientY }, true);
    }
  };

  const isActualSize =
    naturalSize != null &&
    imgRef.current != null &&
    imgRef.current.offsetWidth > 0 &&
    Math.abs(scale - getActualPixelScale()) < 0.05 &&
    scale > 1.05;
  const percent = Math.round(scale * 100);
  const canPan = scale > 1.001;
  const isTransformed = Math.abs(scale - 1) > 0.005 || rotation % 360 !== 0 || offset.x !== 0 || offset.y !== 0;

  return createPortal(
    <div
      className="ui-image-preview"
      role="dialog"
      aria-modal="true"
      aria-label={alt || "查看图片"}
    >
      <div
        ref={stageRef}
        className="ui-image-preview__stage"
        onClick={(e) => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <img
          ref={imgRef}
          className={cx(
            "ui-image-preview__img",
            animating && "is-animating",
            canPan && "is-pannable",
            dragging && "is-dragging",
          )}
          src={src}
          alt={alt || "图片"}
          draggable={false}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale}) rotate(${rotation}deg)`,
          }}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={onDoubleClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      </div>

      <IconButton
        className="ui-image-preview__close"
        label="关闭 (Esc)"
        icon={<X size={16} />}
        onClick={onClose}
      />

      <div className="ui-image-preview__toolbar" onClick={(e) => e.stopPropagation()}>
        <IconButton
          label="缩小 (-)"
          icon={<ZoomOut size={15} />}
          disabled={scale <= MIN_SCALE + 0.001}
          onClick={() => zoomTo(scale / ZOOM_STEP, undefined, true)}
        />
        <button
          type="button"
          className="ui-image-preview__percent"
          title="点击重置为适应窗口 (0)"
          onClick={resetView}
        >
          {percent}%
        </button>
        <IconButton
          label="放大 (+)"
          icon={<ZoomIn size={15} />}
          disabled={scale >= MAX_SCALE - 0.001}
          onClick={() => zoomTo(scale * ZOOM_STEP, undefined, true)}
        />
        <span className="ui-image-preview__sep" aria-hidden />
        <IconButton
          label={isActualSize ? "适应窗口 (0)" : "原始尺寸 (1)"}
          icon={isActualSize ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          onClick={toggleActualSize}
        />
        <IconButton
          label="顺时针旋转 90° (R)"
          icon={<RotateCw size={14} />}
          onClick={rotate}
        />
        <IconButton
          label="重置视图 (0)"
          icon={<RotateCcw size={14} />}
          disabled={!isTransformed}
          onClick={resetView}
        />
        {naturalSize && (
          <>
            <span className="ui-image-preview__sep" aria-hidden />
            <span className="ui-image-preview__meta" title="原图分辨率">
              {naturalSize.w} × {naturalSize.h}
            </span>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ImagePreview({ open, ...props }: ImagePreviewProps) {
  return open ? <ImagePreviewPanel {...props} /> : null;
}

export interface PreviewImageProps {
  src: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
}

export function PreviewImage({ src, alt, className, imgClassName }: PreviewImageProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={cx("ui-preview-image", className)}
        aria-label="查看图片"
        onClick={() => setOpen(true)}
      >
        <img className={imgClassName} src={src} alt={alt || "图片"} />
      </button>
      <ImagePreview open={open} src={src} alt={alt} onClose={() => setOpen(false)} />
    </>
  );
}
