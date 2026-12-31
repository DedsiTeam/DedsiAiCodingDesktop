import { useMemo, useState } from "react";
import { Check, Copy, Sparkles } from "lucide-react";
import { Button, Dialog, Textarea, cx } from "../ui";
import { MERMAID_EXAMPLES, exportCanvasToMermaid } from "./mermaid";
import type { CanvasElement } from "./types";

interface MermaidDialogProps {
  items: CanvasElement[];
  selectedIds: Set<string>;
  onClose: () => void;
  onImport: (source: string) => void;
}

export function MermaidDialog({ items, selectedIds, onClose, onImport }: MermaidDialogProps) {
  const [tab, setTab] = useState<"export" | "import">("export");
  const [onlySelected, setOnlySelected] = useState(selectedIds.size >= 2);
  const [copied, setCopied] = useState(false);
  const [source, setSource] = useState(MERMAID_EXAMPLES[0].code);

  const exportCode = useMemo(() => {
    const target =
      onlySelected && selectedIds.size > 0
        ? items.filter((i) => selectedIds.has(i.id) || (i.kind === "arrow" && i.from && i.to && selectedIds.has(i.from) && selectedIds.has(i.to)))
        : items;
    return exportCanvasToMermaid(target);
  }, [items, onlySelected, selectedIds]);

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(exportCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Mermaid 双向互转"
      width={620}
      footer={
        tab === "export" ? (
          <>
            <Button onClick={onClose}>关闭</Button>
            <Button variant="primary" icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => void copyExport()}>
              {copied ? "已复制" : "复制 Mermaid"}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>取消</Button>
            <Button
              variant="primary"
              icon={<Sparkles size={14} />}
              disabled={!source.trim()}
              onClick={() => {
                onImport(source);
                onClose();
              }}
            >
              生成到画布
            </Button>
          </>
        )
      }
    >
      <div className="canvas-mermaid-tabs">
        <button type="button" className={cx("canvas-mermaid-tab", tab === "export" && "is-active")} onClick={() => setTab("export")}>
          导出为 Mermaid
        </button>
        <button type="button" className={cx("canvas-mermaid-tab", tab === "import" && "is-active")} onClick={() => setTab("import")}>
          从 Mermaid 生成画布
        </button>
      </div>

      {tab === "export" ? (
        <div className="canvas-mermaid-body">
          {selectedIds.size > 0 && (
            <div className="canvas-mermaid-opts">
              <Button size="sm" variant={!onlySelected ? "primary" : "default"} onClick={() => setOnlySelected(false)}>
                导出全部 ({items.filter((i) => i.kind !== "arrow").length})
              </Button>
              <Button size="sm" variant={onlySelected ? "primary" : "default"} onClick={() => setOnlySelected(true)}>
                仅导出选中 ({selectedIds.size})
              </Button>
            </div>
          )}
          <pre className="canvas-mermaid-pre">{exportCode}</pre>
        </div>
      ) : (
        <div className="canvas-mermaid-body">
          <div className="canvas-mermaid-opts">
            <span className="canvas-mermaid-hint">快速填入示例：</span>
            {MERMAID_EXAMPLES.map((ex) => (
              <Button key={ex.name} size="sm" onClick={() => setSource(ex.code)}>
                {ex.name}
              </Button>
            ))}
          </div>
          <Textarea
            className="canvas-mermaid-input"
            rows={11}
            maxHeight={320}
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="粘贴 flowchart TD / LR 或 graph 语句，支持 subgraph、菱形判断、数据库圆柱与连线标签…"
          />
        </div>
      )}
    </Dialog>
  );
}
