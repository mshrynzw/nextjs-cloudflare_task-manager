"use client";

import { useI18n } from "@/components/providers/locale-provider";
import type { BoardMember } from "@/features/task/types";

interface ChecklistItemView {
  id: string;
  title: string;
  completed: boolean;
  assigneeId: string;
  dueDate: string | null;
}

interface ChecklistItemRowProps {
  item: ChecklistItemView;
  members: BoardMember[];
  defaultDue: string;
  canEdit: boolean;
  canRemove: boolean;
  disabled: boolean;
  onComplete: () => void;
  onUncomplete: () => void;
  onRemove: () => void;
  onAssigneeChange: (assigneeId: string) => void;
  onDueDateChange: (dueDate: string) => void;
}

export function ChecklistItemRow({
  item,
  members,
  defaultDue,
  canEdit,
  canRemove,
  disabled,
  onComplete,
  onUncomplete,
  onRemove,
  onAssigneeChange,
  onDueDateChange,
}: ChecklistItemRowProps) {
  const { t } = useI18n();

  return (
    <li className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-950/50 px-3 py-2">
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={item.completed}
          disabled={disabled || !canEdit}
          aria-label={item.title}
          className="size-4 rounded border-zinc-700"
          onChange={(event) => {
            if (event.target.checked) {
              onComplete();
              return;
            }
            onUncomplete();
          }}
        />
        <span
          className={`min-w-0 flex-1 text-sm ${item.completed ? "text-zinc-500 line-through" : "text-zinc-200"}`}
        >
          {item.title}
        </span>
        {canEdit && canRemove ? (
          <button
            type="button"
            className="text-xs text-zinc-500 hover:text-rose-300"
            disabled={disabled}
            onClick={onRemove}
          >
            {t.common.remove}
          </button>
        ) : null}
      </div>
      {canEdit ? (
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label={t.task.assignee}
            defaultValue={item.assigneeId}
            disabled={disabled}
            className="h-8 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200"
            onChange={(event) => onAssigneeChange(event.target.value)}
          >
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name ?? member.id}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label={t.task.dueDate}
            defaultValue={item.dueDate?.slice(0, 10) ?? ""}
            max={defaultDue || undefined}
            required
            disabled={disabled}
            className="h-8 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200"
            onChange={(event) => onDueDateChange(event.target.value)}
          />
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          {members.find((member) => member.id === item.assigneeId)?.name ??
            t.task.assignee}{" "}
          · {item.dueDate?.slice(0, 10)}
        </p>
      )}
    </li>
  );
}
