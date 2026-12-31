import { useState } from "react";
import { ListTodo } from "lucide-react";
import { backend, type TodoItemRecord } from "../backend";
import { PRIORITY_LABEL, STATUS_LABEL } from "../todos/types";
import type { Session } from "../types";
import { Dropdown, IconButton, type DropdownEntry } from "../ui";
import { sortAndFilterTodos } from "./todoMention";

export function TodoPicker({
  session,
  attachedIds,
  onToggle,
}: {
  session: Session;
  attachedIds: Set<string>;
  onToggle: (todo: TodoItemRecord) => void;
}) {
  const [todos, setTodos] = useState<TodoItemRecord[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = () => {
    void backend
      .todoList()
      .then((list) => {
        setTodos(sortAndFilterTodos(list, ""));
        setLoaded(true);
      })
      .catch(() => {
        setTodos([]);
        setLoaded(true);
      });
  };

  const items: DropdownEntry[] =
    !loaded
      ? [{ key: "loading", label: "正在加载待办…", disabled: true, onSelect: () => {} }]
      : todos.length > 0
        ? todos.slice(0, 30).map((todo) => {
            const active = attachedIds.has(todo.id);
            const meta = [STATUS_LABEL[todo.status], PRIORITY_LABEL[todo.priority], todo.dueDate].filter(Boolean).join(" · ");
            return {
              key: todo.id,
              label: active ? `✓ ${todo.title}` : todo.title,
              description: meta,
              disabled: !session.loaded,
              onSelect: () => onToggle(todo),
            };
          })
        : [{ key: "empty", label: "还没有待办事项", description: "在左侧待办事项里新建", disabled: true, onSelect: () => {} }];

  return (
    <Dropdown
      label="引用待办"
      placement="top"
      align="start"
      width={280}
      items={items}
      trigger={(props) => (
        <IconButton
          {...props}
          label="引用待办 (#)"
          active={attachedIds.size > 0}
          icon={<ListTodo size={15} />}
          disabled={!session.loaded}
          onClick={() => {
            refresh();
            props.onClick();
          }}
        />
      )}
    />
  );
}
