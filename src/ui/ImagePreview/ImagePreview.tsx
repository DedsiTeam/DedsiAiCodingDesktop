import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../Button/Button";
import { cx } from "../utils";
import "./ImagePreview.css";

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

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  return createPortal(
    <div
      className="ui-image-preview"
      role="dialog"
      aria-modal="true"
      aria-label={alt || "查看图片"}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <Button className="ui-image-preview__close" variant="default" onClick={onClose}>
        关闭
      </Button>
      <img className="ui-image-preview__img" src={src} alt={alt || "图片"} onClick={(e) => e.stopPropagation()} />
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
