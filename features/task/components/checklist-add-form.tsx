"use client";

import type { FormEvent, RefObject } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/components/providers/locale-provider";
import type { BoardMember } from "@/features/task/types";

interface ChecklistAddFormProps {
  formRef: RefObject<HTMLFormElement | null>;
  currentUserId: string;
  members: BoardMember[];
  defaultDue: string;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function ChecklistAddForm({
  formRef,
  currentUserId,
  members,
  defaultDue,
  pending,
  onSubmit,
}: ChecklistAddFormProps) {
  const { t } = useI18n();

  return (
    <form ref={formRef} className="space-y-2" onSubmit={onSubmit}>
      <label className="sr-only" htmlFor="checklist-new-item">
        {t.task.addChecklistItem}
      </label>
      <input
        id="checklist-new-item"
        name="title"
        required
        maxLength={200}
        placeholder={t.task.checklistPlaceholder}
        className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 text-sm text-zinc-100 outline-none focus-visible:border-violet-500/50 focus-visible:ring-2 focus-visible:ring-[color:var(--accent-ring)]"
      />
      <div className="grid grid-cols-2 gap-2">
        <select
          name="assigneeId"
          defaultValue={currentUserId}
          required
          aria-label={t.task.assignee}
          className="h-9 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2 text-sm text-zinc-100"
        >
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name ?? member.id}
            </option>
          ))}
        </select>
        <input
          type="date"
          name="dueDate"
          required
          defaultValue={defaultDue}
          max={defaultDue || undefined}
          aria-label={t.task.dueDate}
          className="h-9 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2 text-sm text-zinc-100"
        />
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? t.common.adding : t.common.add}
      </Button>
    </form>
  );
}
