import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Sparkles } from "lucide-react";
import { AGENTS } from "../agents";
import { resolveDefaultAi } from "../aiSettings";
import { backend } from "../backend";
import { useStore } from "../store";
import { Button, Dialog, Indicator, Textarea, cx } from "../ui";
import { parseMermaidToCanvas } from "./mermaid";

function buildAiDiagramPrompt(description: string): string {
  return [
    "你是一名资深系统架构师与 Mermaid 图表专家。请根据用户的自然语言描述，自动选择最合适的方向（flowchart TD 或 flowchart LR），生成可直接解析渲染到无限画布的 Mermaid flowchart 代码。",
    "",
    "严格语法与输出要求：",
    "1. 第一行必须为 flowchart TD 或 flowchart LR（禁止使用 sequenceDiagram、stateDiagram、classDiagram 等其他语法）。",
    "2. 所有节点 ID 必须使用简短英文字母或数字（如 A、GW、OrderSvc、DB1），显示文本使用简洁清晰的中文。",
    "3. 节点语法仅使用：A[矩形]、B(圆角)、C([起止])、D{判断?}、E[(数据库)]、F((圆形))，节点文本内不要嵌套方括号或花括号。",
    "4. 合理使用 subgraph SG1 [\"分组名称\"] ... end 进行分层或模块分组。",
    "5. 连线仅使用 -->、-.-> 或 <-->，带标签写成 A -->|标签| B 或 A -.->|标签| B。",
    "6. 每行只写一条连线或一个节点声明，严禁链式写法（例如禁止 A --> B --> C，必须拆成两行）。",
    "7. 节点总数控制在 6 到 16 个之间，结构清晰、层次分明。",
    "8. 只输出纯 Mermaid 代码本身，严禁包含 Markdown 代码围栏（不要 ```mermaid 或 ```）、不要开场白、不要任何解释文字。",
    "9. 不要调用任何工具，也不要读取任何本地文件。",
    "",
    "用户描述：",
    description.trim(),
  ].join("\n");
}

function extractMermaidCode(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";

  const fenced = /```(?:mermaid)?\s*\n([\s\S]*?)```/i.exec(normalized);
  const body = fenced ? fenced[1].trim() : normalized.replace(/^```(?:mermaid)?\s*/i, "").replace(/\s*```$/i, "").trim();

  const lines = body.split("\n");
  const startIdx = lines.findIndex((line) => /^\s*(?:flowchart|graph)\s+(?:TD|TB|LR|RL|BT)\b/i.test(line));
  if (startIdx < 0) return body;

  const sliced = lines.slice(startIdx);
  const result: string[] = [];
  for (const line of sliced) {
    if (/^\s*```/.test(line)) break;
    result.push(line);
  }
  return result.join("\n").trim();
}

interface AiDiagramDialogProps {
  onClose: () => void;
  onImport: (source: string) => void;
}

export function AiDiagramDialog({ onClose, onImport }: AiDiagramDialogProps) {
  const available = useStore((s) => s.available);
  const defaultAi = resolveDefaultAi(available);

  const [description, setDescription] = useState("");
  const [mermaidCode, setMermaidCode] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    return () => {
      seqRef.current += 1;
    };
  }, []);

  const parsedStats = useMemo(() => {
    if (!mermaidCode.trim()) {
      return { nodeCount: 0, edgeCount: 0, groupCount: 0 };
    }
    const elements = parseMermaidToCanvas(mermaidCode, 0, 0, 1, -1);
    let nodeCount = 0;
    let edgeCount = 0;
    let groupCount = 0;
    for (const el of elements) {
      if (el.kind === "arrow") edgeCount += 1;
      else if (el.kind === "container") groupCount += 1;
      else nodeCount += 1;
    }
    return { nodeCount, edgeCount, groupCount };
  }, [mermaidCode]);

  const handleClose = () => {
    seqRef.current += 1;
    onClose();
  };

  const handleGenerate = async () => {
    const text = description.trim();
    if (!defaultAi || !text || generating) return;
    const seq = ++seqRef.current;
    setGenerating(true);
    setError(null);
    try {
      const raw = await backend.aiComplete(defaultAi, buildAiDiagramPrompt(text));
      if (seq !== seqRef.current) return;
      const cleaned = extractMermaidCode(raw);
      if (!cleaned) {
        setError("AI 返回内容为空，请补充更具体的描述后重试。");
        return;
      }
      setMermaidCode(cleaned);
      const preview = parseMermaidToCanvas(cleaned, 0, 0, 1, -1);
      const nodes = preview.filter((el) => el.kind !== "arrow" && el.kind !== "container").length;
      if (nodes === 0) {
        setError("未能从生成结果中解析出有效节点，可在下方预览区微调 Mermaid 语法或重新生成。");
      }
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(`生成失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (seq === seqRef.current) setGenerating(false);
    }
  };

  const handleImport = () => {
    if (generating || parsedStats.nodeCount === 0) return;
    onImport(mermaidCode);
    handleClose();
  };

  return (
    <Dialog
      open
      onClose={handleClose}
      title="AI 一键生图"
      width={660}
      footer={
        <>
          <Button onClick={handleClose}>取消</Button>
          <Button
            variant="primary"
            icon={<Sparkles size={14} />}
            disabled={generating || parsedStats.nodeCount === 0}
            onClick={handleImport}
          >
            导入到画布
          </Button>
        </>
      }
    >
      <div className="canvas-ai-body">
        <div className="canvas-ai-field">
          <div className="canvas-ai-field-head">
            <span className={cx("canvas-ai-meta", !defaultAi && "is-warn")}>
              {defaultAi ? `默认 AI：${AGENTS[defaultAi].name}` : "未检测到可用 AI（请前往设置 → AI）"}
            </span>
            <Button
              size="sm"
              variant="primary"
              icon={generating ? <Indicator variant="loading" /> : <Sparkles size={13} />}
              disabled={!defaultAi || !description.trim() || generating}
              title={
                !defaultAi
                  ? "请先前往设置 → AI 确认可用的 AI"
                  : !description.trim()
                    ? "请先输入业务或架构描述"
                    : "由当前默认 AI 生成 Mermaid 图表代码"
              }
              onClick={() => void handleGenerate()}
            >
              {generating ? "生成中…" : "AI 一键生成"}
            </Button>
          </div>
          <Textarea
            className="canvas-ai-desc"
            rows={4}
            maxHeight={180}
            value={description}
            disabled={generating}
            placeholder="描述你想画的流程图、架构图或业务关系…（Ctrl/Cmd + Enter 快速生成）"
            onChange={(e) => {
              setDescription(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleGenerate();
              }
            }}
          />
        </div>

        {error && (
          <div className="canvas-ai-error" role="alert">
            <AlertCircle size={14} />
            <span>{error}</span>
          </div>
        )}

        <div className="canvas-ai-field">
          <div className="canvas-ai-field-head">
            <span className="canvas-ai-label">Mermaid 预览代码（可手动微调）</span>
            <span
              className={cx(
                "canvas-ai-stats",
                parsedStats.nodeCount > 0 ? "is-ok" : mermaidCode.trim() ? "is-warn" : "",
              )}
            >
              {parsedStats.nodeCount > 0 ? (
                <>
                  <CheckCircle2 size={13} />
                  <span>
                    已解析 {parsedStats.nodeCount} 个节点、{parsedStats.edgeCount} 条连线
                    {parsedStats.groupCount > 0 ? `、${parsedStats.groupCount} 个分组` : ""}
                  </span>
                </>
              ) : mermaidCode.trim() ? (
                <>
                  <AlertCircle size={13} />
                  <span>暂未识别到有效节点</span>
                </>
              ) : (
                <span>生成后将在此实时校验节点与连线数量</span>
              )}
            </span>
          </div>
          <Textarea
            className="canvas-mermaid-input"
            rows={8}
            maxHeight={240}
            value={mermaidCode}
            disabled={generating}
            placeholder="点击「AI 一键生成」自动生成 Mermaid flowchart 代码，也可在此直接微调后导入画布…"
            onChange={(e) => {
              setMermaidCode(e.target.value);
              if (error) setError(null);
            }}
          />
        </div>
      </div>
    </Dialog>
  );
}
