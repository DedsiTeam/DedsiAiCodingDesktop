import { useState } from "react";
import { cx } from "../ui";
import { CanvasEditor } from "./CanvasEditor";
import { CanvasList } from "./CanvasList";
import type { CanvasDocument } from "./types";
import "./Canvas.css";

interface CanvasWorkspaceProps {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
}

export function CanvasWorkspace({ onClose, leaving = false, onSlideEnd }: CanvasWorkspaceProps) {
  const [activeDoc, setActiveDoc] = useState<CanvasDocument | null>(null);

  return (
    <section
      className={cx("canvas-workspace", leaving && "is-leaving")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onSlideEnd?.();
      }}
    >
      {activeDoc ? (
        <CanvasEditor doc={activeDoc} onBack={() => setActiveDoc(null)} />
      ) : (
        <CanvasList onOpenCanvas={setActiveDoc} onCloseWorkspace={onClose} />
      )}
    </section>
  );
}
