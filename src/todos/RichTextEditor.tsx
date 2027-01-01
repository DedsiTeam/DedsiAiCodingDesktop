import { useFileDrop } from "../fileDrop";
import { useEffect, useRef } from "react";
import {
  Bold,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  RemoveFormatting,
  Strikethrough,
  Underline,
} from "lucide-react";
import { backend } from "../backend";
import { IconButton } from "../ui";
import { htmlToPlainText, sanitizeTodoHtml } from "./types";

interface RichTextEditorProps {
  initialHtml: string;
  onChange: (html: string, text: string) => void;
  placeholder?: string;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function RichTextEditor({ initialHtml, onChange, placeholder = "输入详细内容，支持粘贴或插入图片…" }: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (editorRef.current && !initializedRef.current) {
      editorRef.current.innerHTML = sanitizeTodoHtml(initialHtml);
      initializedRef.current = true;
    }
  }, [initialHtml]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const html = sanitizeTodoHtml(el.innerHTML);
    onChange(html, htmlToPlainText(html));
  };

  const exec = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    emitChange();
  };

  const insertImageSrc = (src: string) => {
    const el = editorRef.current;
    if (!el || !src.startsWith("data:image/")) return;
    el.focus();
    const img = document.createElement("img");
    img.src = src;
    img.alt = "图片";
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(img);
      range.setStartAfter(img);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      el.appendChild(img);
    }
    emitChange();
  };

  useFileDrop(editorRef, async (paths) => {
    for (const path of paths) {
      try {
        insertImageSrc(await backend.readImageDataUrl(path));
      } catch {
        // Ignore non-image files in mixed drops.
      }
    }
  });

  const handlePickImage = async () => {
    try {
      const picked = await backend.pickImage();
      if (!picked) return;
      const dataUrl = await backend.readImageDataUrl(picked);
      insertImageSrc(dataUrl);
    } catch {
      // ignore cancelled or unreadable
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData.items);
    const imgItem = items.find((item) => item.type.startsWith("image/"));
    if (imgItem) {
      e.preventDefault();
      const file = imgItem.getAsFile();
      if (!file) return;
      try {
        const src = await fileToDataUrl(file);
        insertImageSrc(src);
      } catch {
        // ignore
      }
      return;
    }
    // Let text paste proceed, then sanitize on next tick
    window.setTimeout(emitChange, 0);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    e.preventDefault();
    for (const file of files) {
      try {
        const src = await fileToDataUrl(file);
        insertImageSrc(src);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div className="todo-rte">
      <div className="todo-rte-toolbar">
        <IconButton size="sm" label="加粗 (Ctrl+B)" icon={<Bold size={14} />} onClick={() => exec("bold")} />
        <IconButton size="sm" label="斜体 (Ctrl+I)" icon={<Italic size={14} />} onClick={() => exec("italic")} />
        <IconButton size="sm" label="下划线 (Ctrl+U)" icon={<Underline size={14} />} onClick={() => exec("underline")} />
        <IconButton size="sm" label="删除线" icon={<Strikethrough size={14} />} onClick={() => exec("strikeThrough")} />
        <span className="todo-rte-sep" />
        <IconButton size="sm" label="无序列表" icon={<List size={14} />} onClick={() => exec("insertUnorderedList")} />
        <IconButton size="sm" label="有序列表" icon={<ListOrdered size={14} />} onClick={() => exec("insertOrderedList")} />
        <span className="todo-rte-sep" />
        <IconButton size="sm" label="插入图片" icon={<ImagePlus size={14} />} onClick={handlePickImage} />
        <IconButton size="sm" label="清除格式" icon={<RemoveFormatting size={14} />} onClick={() => exec("removeFormat")} />
      </div>
      <div
        ref={editorRef}
        className="todo-rte-body"
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emitChange}
        onPaste={handlePaste}
        onDrop={handleDrop}
        onDragOver={(e) => e.preventDefault()}
      />
    </div>
  );
}
