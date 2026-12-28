import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton } from "../Button/Button";
import "./Toast.css";

export interface ToastProps {
  message: string | null;
  onClose: () => void;
  duration?: number;
}

export function Toast({ message, onClose, duration = 8000 }: ToastProps) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, duration);
    return () => clearTimeout(t);
  }, [message, duration, onClose]);

  if (!message) return null;
  return createPortal(
    <div className="ui-toast" role="alert">
      <span>{message}</span>
      <IconButton size="sm" label="关闭提示" icon={<X size={13} />} onClick={onClose} />
    </div>,
    document.body,
  );
}
