import { useState } from "react";
import { ClipboardList, MessageCircleQuestion } from "lucide-react";
import { useStore } from "../store";
import type { ChatItem } from "../types";
import { Button, Input, Markdown, OptionList, Surface, cx } from "../ui";

type Of<K extends ChatItem["kind"]> = Extract<ChatItem, { kind: K }>;

export function QuestionCard({ item, sessionId }: { item: Of<"question">; sessionId: string }) {
  const reply = useStore((s) => s.reply);
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const [custom, setCustom] = useState<Record<number, string>>({});

  const answers = item.questions.map((q, i) => {
    const extra = custom[i]?.trim();
    const chosen = picked[i] ?? [];
    if (!extra) return chosen;
    return q.multiSelect ? [...chosen, extra] : [extra];
  });
  const complete = answers.every((a) => a.length > 0);

  const submit = () => {
    if (!complete) return;
    const map = Object.fromEntries(item.questions.map((q, i) => [q.question, answers[i]]));
    void reply(sessionId, item.id, { type: "answers", answers: map }, answers.map((a) => a.join("、")).join("；"));
  };

  return (
    <Surface variant={item.decision ? "subtle" : "card"} className={cx("permission", item.decision && "resolved")}>
      <div className="permission-head">
        <MessageCircleQuestion size={15} />
        <strong>{item.questions.length === 1 ? item.questions[0].question : "需要你的选择"}</strong>
      </div>
      {item.decision ? (
        <div className="interaction-answer">{item.decision}</div>
      ) : (
        <>
          {item.questions.map((q, i) => (
            <div className="question" key={i}>
              {item.questions.length > 1 && <div className="question-title">{q.question}</div>}
              <OptionList
                label={q.question}
                multiple={q.multiSelect}
                options={q.options.map((o) => ({ value: o.label, label: o.label, description: o.description }))}
                value={picked[i] ?? []}
                onChange={(v) => {
                  setPicked((p) => ({ ...p, [i]: v }));
                  if (!q.multiSelect) setCustom((c) => ({ ...c, [i]: "" }));
                }}
              />
              <Input
                size="sm"
                aria-label="其他回答"
                placeholder="其他回答"
                value={custom[i] ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustom((c) => ({ ...c, [i]: v }));
                  if (!q.multiSelect && v) setPicked((p) => ({ ...p, [i]: [] }));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
                }}
              />
            </div>
          ))}
          <div className="permission-actions">
            <Button variant="primary" size="sm" disabled={!complete} onClick={submit}>
              提交
            </Button>
            <Button variant="ghost" size="sm" onClick={() => reply(sessionId, item.id, { type: "skip" }, "已跳过")}>
              跳过
            </Button>
          </div>
        </>
      )}
    </Surface>
  );
}

export function PlanApprovalCard({
  item,
  sessionId,
  onLink,
  basePath,
}: {
  item: Of<"planApproval">;
  sessionId: string;
  basePath?: string | null;
  onLink: (href: string) => void;
}) {
  const reply = useStore((s) => s.reply);
  const [feedback, setFeedback] = useState("");

  const revise = () =>
    void reply(sessionId, item.id, { type: "plan", approved: false, feedback: feedback.trim() || undefined }, "已要求修改");

  return (
    <Surface variant={item.decision ? "subtle" : "card"} className={cx("permission", item.decision && "resolved")}>
      <div className="permission-head">
        <ClipboardList size={15} />
        <strong>{item.title}</strong>
        {item.decision && <span className="permission-result">{item.decision}</span>}
      </div>
      {!item.decision && (
        <>
          <div className="plan-content">
            <Markdown basePath={basePath} onLink={onLink}>{item.content}</Markdown>
          </div>
          <Input
            size="sm"
            aria-label="修改意见"
            placeholder="修改意见（可选）"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && feedback.trim()) revise();
            }}
          />
          <div className="permission-actions">
            <Button
              variant="primary"
              size="sm"
              onClick={() => reply(sessionId, item.id, { type: "plan", approved: true }, "已批准")}
            >
              批准计划
            </Button>
            <Button size="sm" onClick={revise}>
              继续修改
            </Button>
          </div>
        </>
      )}
    </Surface>
  );
}
