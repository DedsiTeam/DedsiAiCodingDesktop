import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, bracketMatching, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export interface CodeMirrorHandle {
  focus: () => void;
  wrapSelection: (before: string, after?: string, fallback?: string) => void;
  prefixLines: (prefix: string) => void;
  insertBlock: (block: string) => void;
  getScrollElement: () => HTMLElement | null;
}

interface CodeMirrorEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onFileDrop: (files: FileList) => void;
  onScroll?: (ratio: number) => void;
}

const markdownHighlightStyle = HighlightStyle.define([
  { tag: t.heading1, color: "var(--theme-text)", fontWeight: "700", fontSize: "1.28em" },
  { tag: t.heading2, color: "var(--theme-text)", fontWeight: "700", fontSize: "1.16em" },
  { tag: t.heading3, color: "#333333", fontWeight: "700", fontSize: "1.06em" },
  { tag: [t.heading4, t.heading5, t.heading6], color: "#333333", fontWeight: "600" },
  { tag: t.strong, fontWeight: "700", color: "#222222" },
  { tag: t.emphasis, fontStyle: "italic", color: "#333333" },
  { tag: t.strikethrough, textDecoration: "line-through", color: "#757575" },
  { tag: [t.link, t.url], color: "var(--theme)", textDecoration: "underline" },
  { tag: t.quote, color: "#616161", fontStyle: "italic" },
  { tag: t.monospace, color: "#b73e00", backgroundColor: "#fafafa" },
  { tag: [t.meta, t.processingInstruction], color: "#9e9e9e" },
  { tag: t.keyword, color: "#983900", fontWeight: "600" },
  { tag: [t.string, t.special(t.string)], color: "#1b7f4b" },
  { tag: [t.number, t.bool, t.atom], color: "#0b63b6" },
  { tag: t.comment, color: "#8c8c8c", fontStyle: "italic" },
  { tag: [t.variableName, t.propertyName], color: "#333333" },
  { tag: [t.function(t.variableName), t.typeName, t.className], color: "#5e35b1" },
  { tag: t.operator, color: "#616161" },
]);

const flatEditorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--white)",
    color: "var(--g700)",
    fontSize: "14px",
    fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.7",
    fontFamily: "inherit",
  },
  ".cm-content": {
    padding: "18px 20px 80px 14px",
    caretColor: "var(--theme)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--g50)",
    color: "var(--g400)",
    borderRight: "1px solid var(--hair)",
    minWidth: "44px",
    userSelect: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 10px 0 8px",
    fontSize: "12px",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(0, 0, 0, 0.025)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--g100)",
    color: "var(--g600)",
    fontWeight: "600",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--theme)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--theme-soft)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "rgba(255, 103, 0, 0.16)",
  },
  ".cm-placeholder": {
    color: "var(--g400)",
    fontFamily: "inherit",
  },
  ".cm-panels": {
    backgroundColor: "var(--g50)",
    color: "var(--g700)",
    borderColor: "var(--line)",
  },
  ".cm-panels.cm-panels-top": {
    borderBottom: "1px solid var(--line)",
  },
  ".cm-panels.cm-panels-bottom": {
    borderTop: "1px solid var(--line)",
  },
  ".cm-search": {
    padding: "6px 10px",
    fontSize: "12px",
  },
  ".cm-textfield": {
    borderRadius: "0",
    border: "1px solid var(--line)",
    backgroundColor: "var(--white)",
    color: "var(--g700)",
    padding: "3px 6px",
  },
  ".cm-button": {
    borderRadius: "0",
    border: "1px solid var(--line)",
    backgroundImage: "none",
    backgroundColor: "var(--white)",
    color: "var(--g700)",
    cursor: "pointer",
  },
  ".cm-button:hover": {
    borderColor: "var(--g300)",
    backgroundColor: "var(--g100)",
  },
});

export const CodeMirrorEditor = forwardRef<CodeMirrorHandle, CodeMirrorEditorProps>(function CodeMirrorEditor(
  { value, onChange, onSave, onFileDrop, onScroll },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onFileDropRef = useRef(onFileDrop);
  const onScrollRef = useRef(onScroll);
  const syncingRef = useRef(false);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onFileDropRef.current = onFileDrop;
  onScrollRef.current = onScroll;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(markdownHighlightStyle),
        flatEditorTheme,
        placeholder("在此输入 Markdown 语法，或直接拖入 .md 文件..."),
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !syncingRef.current) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        EditorView.domEventHandlers({
          dragover: (event) => {
            if (event.dataTransfer?.types.includes("Files")) {
              event.preventDefault();
            }
          },
          drop: (event) => {
            const files = event.dataTransfer?.files;
            if (files && files.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              onFileDropRef.current(files);
              return true;
            }
            return false;
          },
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    const scroller = view.scrollDOM;
    const handleScroll = () => {
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max <= 0) return;
      onScrollRef.current?.(scroller.scrollTop / max);
    };
    scroller.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; external value updates are synced in the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    syncingRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
    syncingRef.current = false;
  }, [value]);

  useImperativeHandle(ref, () => ({
    focus: () => {
      viewRef.current?.focus();
    },
    wrapSelection: (before, after = before, fallback = "文本") => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const selected = view.state.sliceDoc(from, to);
      const inner = selected || fallback;
      const insert = `${before}${inner}${after}`;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + before.length, head: from + before.length + inner.length },
      });
      view.focus();
    },
    prefixLines: (prefix) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const startLine = view.state.doc.lineAt(from);
      const endLine = view.state.doc.lineAt(to);
      const changes: { from: number; to: number; insert: string }[] = [];
      for (let lineNo = startLine.number; lineNo <= endLine.number; lineNo++) {
        const line = view.state.doc.line(lineNo);
        changes.push({ from: line.from, to: line.from, insert: prefix });
      }
      view.dispatch({ changes });
      view.focus();
    },
    insertBlock: (block) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      const line = view.state.doc.lineAt(from);
      const needLeadingNewline = line.text.trim().length > 0 && from === line.to;
      const insert = `${needLeadingNewline ? "\n\n" : ""}${block}`;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
      });
      view.focus();
    },
    getScrollElement: () => viewRef.current?.scrollDOM ?? null,
  }));

  return <div ref={hostRef} className="md-cm-host" />;
});
