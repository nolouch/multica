import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@multica/core/i18n/react";
import type { Agent, AgentTask } from "@multica/core/types/agent";
import enIssues from "../../locales/en/issues.json";

const mocks = vi.hoisted(() => ({
  listTasksByIssue: vi.fn(),
  startIssueInteraction: vi.fn(),
  cancelTask: vi.fn(),
  listTaskMessages: vi.fn(),
}));

vi.mock("@multica/core/api", () => ({
  api: mocks,
  dispatchReasonCode: () => undefined,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

import { IssueInteractionConsole } from "./issue-interaction-console";

const agent = {
  id: "agent-1",
  workspace_id: "ws-1",
  runtime_id: "runtime-1",
  name: "Codex",
  description: "",
  instructions: "",
  avatar_url: null,
  runtime_mode: "local",
  runtime_config: {},
  custom_args: [],
} as unknown as Agent;

function queuedInteraction(prompt: string): AgentTask {
  return {
    id: "task-1",
    agent_id: agent.id,
    runtime_id: agent.runtime_id,
    issue_id: "issue-1",
    status: "queued",
    priority: 0,
    dispatched_at: null,
    started_at: null,
    completed_at: null,
    result: null,
    error: null,
    created_at: "2026-07-16T00:00:00Z",
    interaction_prompt: prompt,
  };
}

function renderConsole() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <I18nProvider locale="en" resources={{ en: { issues: enIssues } }}>
      <QueryClientProvider client={queryClient}>
        <IssueInteractionConsole issueId="issue-1" issueIdentifier="MUL-1" agent={agent} />
      </QueryClientProvider>
    </I18nProvider>,
  );
}

describe("IssueInteractionConsole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listTasksByIssue.mockResolvedValue([]);
    mocks.listTaskMessages.mockResolvedValue([]);
    mocks.startIssueInteraction.mockImplementation(
      (_issueId: string, _agentId: string, prompt: string) =>
        Promise.resolve(queuedInteraction(prompt)),
    );
  });

  it("opens the issue-agent session and sends a turn with Enter", async () => {
    renderConsole();

    fireEvent.click(screen.getByRole("button", { name: "Open interactive mode" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("MUL-1 · Codex · continues this issue's existing session")).toBeInTheDocument();

    const input = screen.getByPlaceholderText("Give Codex an instruction...");
    fireEvent.change(input, { target: { value: "run the focused tests" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(mocks.startIssueInteraction).toHaveBeenCalledWith(
        "issue-1",
        "agent-1",
        "run the focused tests",
      );
    });
    expect(await screen.findByText("run the focused tests")).toBeInTheDocument();
    expect(screen.getByText("This turn will start after the current run finishes.")).toBeInTheDocument();
  });
});
