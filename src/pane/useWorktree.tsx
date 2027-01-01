import { useEffect, useState } from "react";
import { GitBranch, Monitor, Plus } from "lucide-react";
import { backend, type WorktreeInfo } from "../backend";
import { Input, SectionLabel, Select } from "../ui";

const normPath = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();

export function useWorktree(
  path: string | null,
  initial: string | null | undefined,
  busy: boolean,
  setError: (error: string | null) => void,
  createOnly = false,
  options?: { requireWorktree?: boolean; occupiedTrees?: Set<string> },
) {
  const requireWorktree = Boolean(options?.requireWorktree);
  const occupiedTrees = options?.occupiedTrees;
  const [isolated, setIsolated] = useState(createOnly || requireWorktree || !!initial);
  const [tree, setTree] = useState(initial || "");
  const [info, setInfo] = useState<WorktreeInfo | null>(null);
  const [branch, setBranch] = useState("");
  const [base, setBase] = useState("");
  const [gitError, setGitError] = useState("");

  const effectiveIsolated = isolated || requireWorktree;

  useEffect(() => {
    if (requireWorktree) setIsolated(true);
  }, [requireWorktree]);

  const reset = (next: string | null) => {
    setInfo(null);
    setBranch("");
    setBase("");
    setGitError("");
    setTree(next || "");
    setError(null);
  };

  useEffect(() => {
    if (!path || !effectiveIsolated) return;
    let cancelled = false;
    setInfo(null);
    setGitError("");
    backend.worktreeInfo(path).then(
      (data) => { if (!cancelled) setInfo(data); },
      (e) => { if (!cancelled) setGitError(String(e)); },
    );
    return () => { cancelled = true; };
  }, [path, effectiveIsolated]);

  const selected = info?.trees.find((t) => t.path === tree);
  const selectedOccupied = Boolean(tree && occupiedTrees?.has(normPath(tree)));
  const duplicate = info?.branches.includes(branch.trim());
  const validBase = !base || info?.branches.includes(base);
  const canOpen = !effectiveIsolated || !!(info && (tree ? selected && !selectedOccupied : validBase && branch.trim() && !duplicate));

  const resolve = async () => {
    if (!effectiveIsolated) return null;
    if (!path || !canOpen) throw new Error("请先选择工作目录");
    if (tree) return tree;
    const cwd = await backend.createWorktree(path, branch.trim(), base || null);
    const created = { path: cwd, branch: branch.trim() };
    setInfo((prev) => prev && ({ ...prev, trees: [...prev.trees, created], branches: [...prev.branches, created.branch] }));
    setTree(cwd);
    return cwd;
  };

  const availableTrees = info?.trees ?? [];

  const fields = (
    <fieldset className="tree-settings" disabled={busy}>
      <div className="tree-card">
        {!createOnly && (
          <div className="tree-card-head">
            <div className="tree-card-title">
              <SectionLabel>工作目录</SectionLabel>
              {requireWorktree && (
                <span className="tree-card-note">同项目已有其他 AI 面板，需使用独立分支避免冲突</span>
              )}
            </div>
            {requireWorktree ? (
              <span className="tree-lock-badge">
                <GitBranch size={12} />
                独立分支
              </span>
            ) : (
              <div className="tree-mode-toggle" role="radiogroup" aria-label="工作目录模式">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!effectiveIsolated}
                  className={!effectiveIsolated ? "tree-mode-btn is-active" : "tree-mode-btn"}
                  onClick={() => { setIsolated(false); setError(null); }}
                >
                  <Monitor size={13} />
                  本地目录
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveIsolated}
                  className={effectiveIsolated ? "tree-mode-btn is-active" : "tree-mode-btn"}
                  onClick={() => { setIsolated(true); setError(null); }}
                >
                  <GitBranch size={13} />
                  独立分支
                </button>
              </div>
            )}
          </div>
        )}

        {effectiveIsolated && (
          <div className="tree-card-body">
            {gitError ? (
              <p className="setup-error">无法读取 Git 仓库，请检查项目根目录和 Git 安装。{gitError}</p>
            ) : !info ? (
              <small>正在读取 Git 分支…</small>
            ) : (
              <>
                {!createOnly && availableTrees.length > 0 && (
                  <div className="tree-row">
                    <span className="tree-label">分支目录</span>
                    <Select
                      label="选择分支目录"
                      align="end"
                      width={280}
                      value={tree}
                      options={[
                        { value: "", label: "新建独立分支", icon: <Plus size={14} /> },
                        ...availableTrees.map((t) => {
                          const occupied = Boolean(occupiedTrees?.has(normPath(t.path)));
                          return {
                            value: t.path,
                            label: t.branch,
                            description: occupied ? `已在其他面板使用 · ${t.path}` : t.path,
                            disabled: occupied,
                          };
                        }),
                      ]}
                      onChange={(v) => { setTree(v); setError(null); }}
                    />
                  </div>
                )}
                {tree ? (
                  selectedOccupied ? (
                    <p className="setup-error">该分支目录已在其他面板使用，请新建或选择其他分支。</p>
                  ) : (
                    <small>{selected ? `目录：${tree}` : "该目录已失效，请选择其他分支目录。"}</small>
                  )
                ) : (
                  <>
                    <div className="tree-row">
                      <span className="tree-label">基于分支</span>
                      <Select
                        width={260}
                        label="起始分支"
                        align="end"
                        value={base}
                        options={[{ value: "", label: `当前提交 · ${info.head}` }, ...info.branches]}
                        onChange={setBase}
                      />
                    </div>
                    {!validBase && <p className="setup-error">起始分支已失效，请重新选择。</p>}
                    <Input
                      prefix={<GitBranch size={14} />}
                      placeholder="输入新分支名，例如 feature/login"
                      aria-label="新分支名"
                      value={branch}
                      onChange={(e) => { setBranch(e.target.value); setError(null); }}
                    />
                    {duplicate ? (
                      <p className="setup-error">该分支已存在，请换一个名称。</p>
                    ) : (
                      <small>
                        {branch.trim()
                          ? `将在同级创建目录：${path}--${branch.trim().replaceAll("/", "-")}`
                          : "输入新分支名后将在项目同级创建独立目录，不影响当前本地改动。"}
                      </small>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </fieldset>
  );

  return { isolated: effectiveIsolated, tree, canOpen, fields, resolve, reset };
}
