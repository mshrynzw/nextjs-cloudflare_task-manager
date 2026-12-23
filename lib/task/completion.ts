export type TicketClosePrompt = "choose_close" | "confirm_done";
export type TicketReopenStatus = "todo" | "in_progress";

export interface TicketCompletionSnapshot {
  id: string;
  status: string;
  allComplete: boolean;
  completedCount: number;
  totalCount: number;
  prompt: TicketClosePrompt | null;
  reopenStatus: TicketReopenStatus | null;
}

export function suggestReopenStatus(
  completedCount: number,
): TicketReopenStatus {
  return completedCount === 0 ? "todo" : "in_progress";
}

export function closePromptForTicket(
  status: string,
  allComplete: boolean,
): TicketClosePrompt | null {
  if (!allComplete || status === "done") {
    return null;
  }
  if (status === "review") {
    return "confirm_done";
  }
  return "choose_close";
}

export function buildTicketCompletionSnapshot(input: {
  id: string;
  status: string;
  completedCount: number;
  totalCount: number;
}): TicketCompletionSnapshot {
  const allComplete =
    input.totalCount > 0 && input.completedCount === input.totalCount;

  return {
    id: input.id,
    status: input.status,
    allComplete,
    completedCount: input.completedCount,
    totalCount: input.totalCount,
    prompt: closePromptForTicket(input.status, allComplete),
    reopenStatus: allComplete
      ? null
      : suggestReopenStatus(input.completedCount),
  };
}
