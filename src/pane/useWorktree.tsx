import { useEffect, useState } from "react";
import { GitBranch, Monitor, Plus } from "lucide-react";
import { backend, type WorktreeInfo } from "../backend";
import { Input, SectionLabel, Select } from "../ui";

export function useWorktree(
  path: string | null,
  initial: string | null | undefined,
  busy: boolean,
  setError: (error: string | null) => void,
  createOnly = false,
) {
  const [isolated, setIsolated] = useState(createOnly || !!initial);
  const [tree, setTree] = useState(initial || "");
  const [info, setInfo] = useState<WorktreeInfo | null>(null);
  const [branch, setBranch] = useState("");
  const [base, setBase] = useState("");
  const [gitError, setGitError] = useState("");

  const reset = (next: string | null) => {
    setInfo(null);
    setBranch("");
    setBase("");
    setGitError("");
    setTree(next || "");
    setError(null);
  };

  useEffect(() => {
    if (!path || !isolated) return;
    let cancelled = false;
    setInfo(null);
    setGitError("");
    backend.worktreeInfo(path).then(
      (data) => { if (!cancelled) setInfo(data); },
      (e) => { if (!cancelled) setGitError(String(e)); },
    );
    return () => { cancelled = true; };
  }, [path, isolated]);

  const selected = info?.trees.find((t) => t.path === tree);
  const duplicate = info?.branches.includes(branch.trim());
  const validBase = !base || info?.branches.includes(base);
  const canOpen = !isolated || !!(info && (tree ? selected : validBase && branch.trim() && !duplicate));

  const resolve = async () => {
    if (!isolated) return null;
    if (!path || !canOpen) throw new Error("请先选择工作目录");
    if (tree) return tree;
    const cwd = await backend.createWorktree(path, branch.trim(), base || null);
    const created = { path: cwd, branch: branch.trim() };
    setInfo((prev) => prev && ({ ...prev, trees: [...prev.trees, created], branches: [...prev.branches, created.branch] }));
    setTree(cwd);
    return cwd;
  };

  const fields = (
    <fieldset className="tree-settings" disabled={busy}>
      {!createOnly && (
        <div className="setup-row">
          <SectionLabel>工作目录</SectionLabel>
          <Select
            label="工作目录"
            icon={isolated ? <GitBranch size={14} /> : <Monitor size={14} />}
            value={isolated ? "tree" : "local"}
            options={[
              { value: "local", label: "本地", description: "直接在项目目录中工作" },
              { value: "tree", label: "Worktree", description: "在独立目录中处理另一个任务" },
            ]}
            onChange={(v) => { setIsolated(v === "tree"); setError(null); }}
            align="end"
            width={254}
          />
        </div>
      )}
      {isolated && (gitError ? (
        <p className="setup-error">无法读取 Git 仓库，请检查项目根目录和 Git 安装。{gitError}</p>
      ) : !info ? (
        <small>正在读取 Git 分支…</small>
      ) : (
        <>
          {!createOnly && (
            <div className="setup-row">
              <span>工作树</span>
              <Select
                label="选择 Worktree"
                align="end"
                width={300}
                value={tree}
                options={[
                  { value: "", label: "新建 Worktree", icon: <Plus size={14} /> },
                  ...info.trees.map((t) => ({ value: t.path, label: t.branch, description: t.path })),
                ]}
                onChange={(v) => { setTree(v); setError(null); }}
              />
            </div>
          )}
          {tree ? (
            <small>{selected ? tree : "该目录已失效，请选择其他 Worktree。"}</small>
          ) : (
            <>
              <div className="setup-row">
                <span>基于</span>
                <Select
                  width={280}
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
                placeholder="新分支名，例如 feature/login"
                aria-label="新分支名"
                value={branch}
                onChange={(e) => { setBranch(e.target.value); setError(null); }}
              />
              {duplicate ? <p className="setup-error">该分支已存在，请换一个名称。</p> : (
                <small>
                  {branch.trim() ? `将创建 ${path}--${branch.trim().replaceAll("/", "-")}。` : "将在项目同级目录创建独立工作树。"}
                  不复制未提交的改动，关闭面板后保留目录和分支。
                </small>
              )}
            </>
          )}
        </>
      ))}
    </fieldset>
  );

  return { isolated, tree, canOpen, fields, resolve, reset };
}
