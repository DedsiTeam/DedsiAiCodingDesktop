import { useEffect, useRef } from "react";
import { Lock } from "lucide-react";
import { resolveContainer } from "./containers";
import { parseDddText, resolveDdd } from "./ddd";
import { buildShapeSvgPath, resolveShape, shapeTextPadding } from "./shapes";
import { resolveColors, type AnchorPort, type CanvasElement, type ResizeHandleDir } from "./types";

const RESIZE_DIRS: ResizeHandleDir[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const ANCHOR_PORTS: AnchorPort[] = ["top", "right", "bottom", "left"];

interface CanvasNodeViewProps {
  item: CanvasElement;
  selected: boolean;
  singleSelected: boolean;
  editing: boolean;
  isArrowTarget: boolean;
  onPointerDown: (e: React.PointerEvent, item: CanvasElement) => void;
  onDoubleClick: (e: React.MouseEvent, item: CanvasElement) => void;
  onContextMenu: (e: React.MouseEvent, item: CanvasElement) => void;
  onResizePointerDown: (e: React.PointerEvent, item: CanvasElement, dir: ResizeHandleDir) => void;
  onPortPointerDown: (e: React.PointerEvent, item: CanvasElement, port: AnchorPort) => void;
  onCommitText: (id: string, text: string) => void;
  onCancelEdit: () => void;
}

export function CanvasNodeView({
  item,
  selected,
  singleSelected,
  editing,
  isArrowTarget,
  onPointerDown,
  onDoubleClick,
  onContextMenu,
  onResizePointerDown,
  onPortPointerDown,
  onCommitText,
  onCancelEdit,
}: CanvasNodeViewProps) {
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && textRef.current) {
      textRef.current.focus();
      textRef.current.select();
    }
  }, [editing]);

  const colors = resolveColors(item);
  const fontSize = item.fontSize ?? 13;
  const textAlign = item.textAlign ?? (item.kind === "note" || item.kind === "text" ? "left" : "center");
  const textVAlign = item.textVAlign ?? (item.kind === "note" || item.kind === "text" ? "top" : "center");
  const justifyContent = textVAlign === "top" ? "flex-start" : textVAlign === "bottom" ? "flex-end" : "center";

  const renderInlineEditor = (value: string, extraStyle?: React.CSSProperties) => (
    <textarea
      ref={textRef}
      className="canvas-inline-editor"
      defaultValue={value}
      style={{
        fontSize,
        fontWeight: item.bold ? 700 : 400,
        textAlign,
        color: colors.text,
        ...extraStyle,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => onCommitText(item.id, e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancelEdit();
        } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.stopPropagation();
          onCommitText(item.id, e.currentTarget.value);
        }
      }}
    />
  );

  const renderBody = () => {
    if (item.kind === "container") {
      const def = resolveContainer(item);
      const fill = item.fillHex ?? def.fillHex;
      const border = item.borderHex ?? def.borderHex;
      const isDashed = item.dashed || def.key === "ddd_aggregate" || def.key === "section";
      return (
        <div
          className="canvas-node-container"
          style={{
            background: fill,
            borderColor: border,
            borderStyle: isDashed ? "dashed" : "solid",
          }}
        >
          <div className="canvas-container-head">
            {editing ? (
              renderInlineEditor(item.text || def.defaultTitle, {
                textAlign: "left",
                fontSize: 12,
                fontWeight: 600,
                height: 24,
                padding: "2px 4px",
              })
            ) : (
              <span className="canvas-container-title">{item.text || def.defaultTitle}</span>
            )}
          </div>
          {def.key === "swimlane_h" && (
            <div className="canvas-container-struct swimlane-h">
              <div className="lane">泳道 1</div>
              <div className="lane">泳道 2</div>
              <div className="lane">泳道 3</div>
            </div>
          )}
          {def.key === "swimlane_v" && (
            <div className="canvas-container-struct swimlane-v">
              <div className="lane">泳道 1</div>
              <div className="lane">泳道 2</div>
              <div className="lane">泳道 3</div>
            </div>
          )}
          {def.key === "quadrant" && (
            <svg className="canvas-container-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              <line x1="50" y1="4" x2="50" y2="96" stroke="#b0b0b0" strokeWidth="0.6" />
              <line x1="4" y1="50" x2="96" y2="50" stroke="#b0b0b0" strokeWidth="0.6" />
            </svg>
          )}
          {def.key === "matrix_2x2" && (
            <div className="canvas-container-struct matrix-2x2">
              <div className="cell" />
              <div className="cell" />
              <div className="cell" />
              <div className="cell" />
            </div>
          )}
          {def.key === "proto_web" && <div className="canvas-proto-bar">● ● ●</div>}
        </div>
      );
    }

    if (item.kind === "ddd") {
      const def = resolveDdd(item);
      const parsed = parseDddText(item.text, def.label);
      const border = item.borderHex ?? def.borderHex;
      return (
        <div
          className="canvas-node-ddd"
          style={{
            borderColor: border,
            boxShadow: def.isArray ? `4px 4px 0 #FFFFFF, 5px 5px 0 ${border}` : undefined,
          }}
        >
          <div className="canvas-ddd-head" style={{ background: def.headerBgHex, borderBottomColor: def.dividerHex }}>
            <span className="canvas-ddd-badge" style={{ background: def.badgeBgHex, color: def.accentHex }}>
              {def.badgeGlyph} {def.badgeText}
            </span>
            <span className="canvas-ddd-title" style={{ color: def.accentHex }}>
              {parsed.title}
            </span>
          </div>
          {editing ? (
            renderInlineEditor(item.text || def.defaultText, {
              textAlign: "left",
              fontSize: 12,
              fontFamily: "var(--mono)",
              padding: "8px 10px",
              flex: 1,
            })
          ) : (
            <div className="canvas-ddd-body">
              {parsed.lines.map((line, idx) =>
                line.trim() === "---" ? (
                  <hr key={idx} className="canvas-ddd-divider" style={{ borderColor: def.dividerHex }} />
                ) : (
                  <div key={idx} className="canvas-ddd-line">
                    {line}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      );
    }

    if (item.kind === "todo") {
      const status = item.todoStatusLabel ?? "待处理";
      const priority = item.todoPriorityLabel ?? "普通";
      return (
        <div className="canvas-node-todo">
          <div className="canvas-todo-accent" />
          <div className="canvas-todo-inner">
            <div className="canvas-todo-title">{item.todoTitle || item.text || "未命名待办"}</div>
            <div className="canvas-todo-meta">
              <span className="canvas-todo-tag">{status}</span>
              <span className="canvas-todo-tag">{priority}</span>
            </div>
          </div>
        </div>
      );
    }

    if (item.kind === "image") {
      return (
        <div className="canvas-node-image" style={{ borderColor: colors.border }}>
          {item.imagePath ? (
            <img src={item.imagePath} alt="" draggable={false} />
          ) : (
            <div className="canvas-image-empty">图片</div>
          )}
        </div>
      );
    }

    if (item.kind === "note") {
      return (
        <div
          className="canvas-node-note"
          style={{
            background: colors.fill,
            borderColor: colors.border,
            color: colors.text,
            justifyContent,
          }}
        >
          {editing ? (
            renderInlineEditor(item.text)
          ) : (
            <div
              className="canvas-node-text-content"
              style={{ fontSize, fontWeight: item.bold ? 700 : 400, textAlign }}
            >
              {item.text || <span className="canvas-placeholder">双击输入内容…</span>}
            </div>
          )}
        </div>
      );
    }

    if (item.kind === "text") {
      return (
        <div
          className="canvas-node-plain-text"
          style={{ color: colors.text, justifyContent }}
        >
          {editing ? (
            renderInlineEditor(item.text)
          ) : (
            <div
              className="canvas-node-text-content"
              style={{ fontSize, fontWeight: item.bold ? 700 : 400, textAlign }}
            >
              {item.text || <span className="canvas-placeholder">双击输入文字…</span>}
            </div>
          )}
        </div>
      );
    }

    // Vector shape (rectangle, ellipse, diamond, all 24 shapes)
    const shape = resolveShape(item);
    const { main, extra } = buildShapeSvgPath(shape.key, item.width, item.height);
    const pad = shapeTextPadding(shape.key, item.width, item.height);
    const sw = item.strokeWidth ?? 1.5;

    return (
      <div className="canvas-node-shape">
        <svg
          className="canvas-shape-svg"
          width={item.width}
          height={item.height}
          viewBox={`0 0 ${item.width} ${item.height}`}
        >
          <path
            d={main}
            fill={shape.isOpenStroke ? "none" : colors.fill}
            stroke={colors.border}
            strokeWidth={sw}
            strokeDasharray={item.dashed ? "6 4" : undefined}
          />
          {extra && <path d={extra} fill="none" stroke={colors.border} strokeWidth={sw} />}
        </svg>
        <div
          className="canvas-shape-text"
          style={{
            padding: `${pad.top}px ${pad.right}px ${pad.bottom}px ${pad.left}px`,
            justifyContent,
            color: colors.text,
          }}
        >
          {editing ? (
            renderInlineEditor(item.text)
          ) : (
            <div
              className="canvas-node-text-content"
              style={{ fontSize, fontWeight: item.bold ? 700 : 400, textAlign }}
            >
              {item.text}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`canvas-node ${selected ? "is-selected" : ""} ${isArrowTarget ? "is-arrow-target" : ""} ${item.locked ? "is-locked" : ""}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.width,
        height: item.height,
        zIndex: item.zIndex ?? 0,
      }}
      onPointerDown={(e) => onPointerDown(e, item)}
      onDoubleClick={(e) => onDoubleClick(e, item)}
      onContextMenu={(e) => onContextMenu(e, item)}
    >
      {renderBody()}
      {item.locked && (
        <span className="canvas-lock-badge" title="已锁定">
          <Lock size={10} />
        </span>
      )}
      {!editing && !item.locked && (
        <div className="canvas-ports">
          {ANCHOR_PORTS.map((port) => (
            <button
              key={port}
              type="button"
              className={`canvas-port port-${port}`}
              title="拖拽创建连线"
              onPointerDown={(e) => {
                e.stopPropagation();
                onPortPointerDown(e, item, port);
              }}
            />
          ))}
        </div>
      )}
      {singleSelected && !item.locked && !editing && (
        <>
          {RESIZE_DIRS.map((dir) => (
            <div
              key={dir}
              className={`canvas-resize-handle dir-${dir}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onResizePointerDown(e, item, dir);
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
