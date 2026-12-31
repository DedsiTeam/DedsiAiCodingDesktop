import { useState } from "react";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Expand } from "lucide-react";
import { Button, IconButton } from "../Button/Button";
import { CopyButton } from "../CopyButton/CopyButton";
import { Dialog } from "../Dialog/Dialog";
import { cx } from "../utils";
import { resolveLocalPath } from "../../paths";
import { backend } from "../../backend";
import { useStore } from "../../store";
import { parseDiff, type DiffRow, type ParsedDiff } from "./parseDiff";
import "./DiffView.css";

export interface DiffViewProps {
  text: string;
  basePath?: string | null;
  collapsible?: boolean;
  defaultExpanded?: boolean;
}

function openDiffPath(path: string, basePath?: string | null) {
  const resolved = resolveLocalPath(path, basePath) ?? path;
  void backend.openPath(resolved).catch((e) => useStore.getState().setError(String(e)));
}

function Line({ row, numbered }: { row: DiffRow; numbered: boolean }) {
  if (row.kind === "hunk" || row.kind === "meta") {
    return <div className={cx("ui-diff__line", `ui-diff__line--${row.kind}`)}>{row.text}</div>;
  }
  const mark = row.kind === "add" ? "+" : row.kind === "del" ? "−" : " ";
  return (
    <div className={cx("ui-diff__line", `ui-diff__line--${row.kind}`)}>
      {numbered && <span className="ui-diff__no">{row.oldNo ?? ""}</span>}
      {numbered && <span className="ui-diff__no">{row.newNo ?? ""}</span>}
      <span className="ui-diff__mark">{mark}</span>
      <span className="ui-diff__code">{row.text || " "}</span>
    </div>
  );
}

function fileKey(file: ParsedDiff["files"][number], index: number) {
  return `${file.path ?? "diff"}-${index}`;
}

function expandedFiles(diff: ParsedDiff | null, open: boolean) {
  if (!open || !diff) return {};
  return Object.fromEntries(diff.files.map((file, index) => [fileKey(file, index), true]));
}

function DiffFileBlock({
  file,
  diff,
  basePath,
  collapsible,
  open,
  onToggle,
}: {
  file: ParsedDiff["files"][number];
  diff: ParsedDiff;
  basePath?: string | null;
  collapsible: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const showBody = !collapsible || open;
  return (
    <section className={cx("ui-diff__file", collapsible && !open && "is-collapsed")}>
      {file.path && (
        <header className="ui-diff__path" title={file.path}>
          {collapsible && (
            <button
              type="button"
              className="ui-diff__fold"
              aria-expanded={open}
              aria-label={open ? `折叠 ${file.path}` : `展开 ${file.path}`}
              onClick={onToggle}
            >
              <ChevronRight size={14} />
            </button>
          )}
          <button type="button" className="path-link" onClick={() => openDiffPath(file.path!, basePath)}>
            {file.path}
          </button>
          {(collapsible || diff.files.length > 1) && (
            <em>
              +{file.added} −{file.removed}
            </em>
          )}
        </header>
      )}
      {showBody && (
        <div className={cx("ui-diff__body", diff.numbered && "is-numbered")}>
          {file.rows.map((row, rowIndex) => (
            <Line key={rowIndex} row={row} numbered={diff.numbered} />
          ))}
        </div>
      )}
    </section>
  );
}

function DiffBody({
  diff,
  basePath,
  collapsible = false,
  expanded,
  onToggle,
}: {
  diff: ParsedDiff;
  basePath?: string | null;
  collapsible?: boolean;
  expanded: Record<string, boolean>;
  onToggle: (key: string) => void;
}) {
  return (
    <>
      {diff.files.map((file, index) => {
        const key = fileKey(file, index);
        return (
          <DiffFileBlock
            key={key}
            file={file}
            diff={diff}
            basePath={basePath}
            collapsible={collapsible}
            open={!collapsible || !!expanded[key]}
            onToggle={() => onToggle(key)}
          />
        );
      })}
    </>
  );
}

export function DiffView({ text, basePath, collapsible = false, defaultExpanded = false }: DiffViewProps) {
  const diff = parseDiff(text);
  const openByDefault = collapsible && defaultExpanded;
  const [open, setOpen] = useState(false);
  const [fold, setFold] = useState(() => ({ text, openByDefault, expanded: expandedFiles(diff, openByDefault) }));
  const foldCurrent = fold.text === text && fold.openByDefault === openByDefault;
  const expanded = foldCurrent ? fold.expanded : expandedFiles(diff, openByDefault);
  if (!foldCurrent) setFold({ text, openByDefault, expanded: expandedFiles(diff, openByDefault) });
  if (!diff) return null;
  const toggleFile = (key: string) => {
    setFold((prev) => {
      const current = prev.text === text && prev.openByDefault === openByDefault ? prev.expanded : expandedFiles(diff, openByDefault);
      return { text, openByDefault, expanded: { ...current, [key]: !current[key] } };
    });
  };
  const collapseAll = () => setFold({ text, openByDefault, expanded: {} });
  const expandAll = () => setFold({ text, openByDefault, expanded: expandedFiles(diff, true) });
  const foldActions = collapsible ? (
    <>
      <IconButton label="全部折叠" size="sm" icon={<ChevronsDownUp size={13} />} onClick={collapseAll} />
      <IconButton label="全部展开" size="sm" icon={<ChevronsUpDown size={13} />} onClick={expandAll} />
    </>
  ) : null;
  return (
    <>
      <div className="ui-diff">
        <div className="ui-diff__bar">
          <span>
            <span className="ui-diff__stat-add">+{diff.added}</span>{" "}
            <span className="ui-diff__stat-del">−{diff.removed}</span>
          </span>
          <span className="ui-diff__actions">
            {foldActions}
            <CopyButton label="复制差异" text={text} />
            <IconButton label="放大查看" size="sm" icon={<Expand size={13} />} onClick={() => setOpen(true)} />
          </span>
        </div>
        <DiffBody diff={diff} basePath={basePath} collapsible={collapsible} expanded={expanded} onToggle={toggleFile} />
      </div>
      <Dialog
        open={open}
        title="差异"
        width="60dvw"
        className="ui-dialog--diff"
        onClose={() => setOpen(false)}
        footer={
          <Button size="sm" onClick={() => setOpen(false)}>
            关闭
          </Button>
        }
      >
        <div className="ui-diff ui-diff--modal">
          <div className="ui-diff__bar">
            <span>
              <span className="ui-diff__stat-add">+{diff.added}</span>{" "}
              <span className="ui-diff__stat-del">−{diff.removed}</span>
            </span>
            <span className="ui-diff__actions">
              {foldActions}
              <CopyButton label="复制差异" text={text} />
            </span>
          </div>
          <div className="ui-diff__scroll">
            <DiffBody diff={diff} basePath={basePath} collapsible={collapsible} expanded={expanded} onToggle={toggleFile} />
          </div>
        </div>
      </Dialog>
    </>
  );
}
