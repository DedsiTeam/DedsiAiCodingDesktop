import { useState } from "react";
import { Expand } from "lucide-react";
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

function DiffBody({ diff, basePath }: { diff: ParsedDiff; basePath?: string | null }) {
  return (
    <>
      {diff.files.map((file, index) => (
        <section key={`${file.path ?? "diff"}-${index}`} className="ui-diff__file">
          {file.path && (
            <header className="ui-diff__path" title={file.path}>
              <button type="button" className="path-link" onClick={() => openDiffPath(file.path!, basePath)}>
                {file.path}
              </button>
              {diff.files.length > 1 && (
                <em>
                  +{file.added} −{file.removed}
                </em>
              )}
            </header>
          )}
          <div className={cx("ui-diff__body", diff.numbered && "is-numbered")}>
            {file.rows.map((row, rowIndex) => (
              <Line key={rowIndex} row={row} numbered={diff.numbered} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function DiffView({ text, basePath }: DiffViewProps) {
  const diff = parseDiff(text);
  const [open, setOpen] = useState(false);
  if (!diff) return null;
  return (
    <>
      <div className="ui-diff">
        <div className="ui-diff__bar">
          <span>
            <span className="ui-diff__stat-add">+{diff.added}</span>{" "}
            <span className="ui-diff__stat-del">−{diff.removed}</span>
          </span>
          <span className="ui-diff__actions">
            <CopyButton label="复制差异" text={text} />
            <IconButton label="放大查看" size="sm" icon={<Expand size={13} />} onClick={() => setOpen(true)} />
          </span>
        </div>
        <DiffBody diff={diff} basePath={basePath} />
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
            <CopyButton label="复制差异" text={text} />
          </div>
          <div className="ui-diff__scroll">
            <DiffBody diff={diff} basePath={basePath} />
          </div>
        </div>
      </Dialog>
    </>
  );
}
