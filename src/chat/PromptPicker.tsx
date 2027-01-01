import { MessageSquareText } from "lucide-react";
import { useStore } from "../store";
import type { Session } from "../types";
import { Dropdown, IconButton, type DropdownEntry } from "../ui";

export function PromptPicker({ session, onInsert }: { session: Session; onInsert: (text: string) => void }) {
  const prompts = useStore((s) => s.prompts);
  const items: DropdownEntry[] = prompts.length
    ? prompts.map((prompt) => {
        const label = prompt.title.trim() || (prompt.text.split("\n").find((part) => part.trim())?.trim() ?? prompt.text);
        return {
          key: prompt.id,
          label,
          disabled: !session.loaded,
          onSelect: () => onInsert(prompt.text),
        };
      })
    : [{ key: "empty", label: "还没有常用提示词", description: "在左侧常用提示词里新建", disabled: true, onSelect: () => {} }];

  return (
    <Dropdown
      label="常用提示词"
      placement="top"
      align="start"
      width={200}
      items={items}
      trigger={(props) => (
        <IconButton {...props} label="常用提示词" icon={<MessageSquareText size={15} />} disabled={!session.loaded} />
      )}
    />
  );
}
