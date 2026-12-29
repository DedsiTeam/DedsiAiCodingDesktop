import { useState, type ReactNode } from "react";
import { Expand } from "lucide-react";
import { Button, IconButton } from "../Button/Button";
import { CopyButton } from "../CopyButton/CopyButton";
import { Dialog } from "../Dialog/Dialog";
import { cx } from "../utils";
import "./CodeExpand.css";

export function CodeExpandButton({ onClick }: { onClick: () => void }) {
  return <IconButton label="放大查看" size="sm" icon={<Expand size={13} />} onClick={onClick} />;
}

export function CodeDialog({
  open,
  title,
  markdown,
  getText,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  markdown?: boolean;
  getText: () => string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      title={title}
      width="60dvw"
      className="ui-dialog--code"
      onClose={onClose}
      footer={
        <Button size="sm" onClick={onClose}>
          关闭
        </Button>
      }
    >
      <div className={cx("ui-code-modal", markdown && "ui-markdown")}>
        <div className="ui-code-modal__bar">
          <CopyButton label="复制代码" getText={getText} />
        </div>
        <pre className="ui-code-modal__body">{children}</pre>
      </div>
    </Dialog>
  );
}

export function useCodeDialog() {
  const [open, setOpen] = useState(false);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}
