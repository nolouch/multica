package service

import (
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

func TestParseIssueInteractionContext(t *testing.T) {
	task := db.AgentTaskQueue{
		IssueID: pgtype.UUID{Valid: true},
		Context: []byte(`{"type":"issue_interaction","prompt":"continue the fix"}`),
	}

	interaction, ok := ParseIssueInteractionContext(task)
	if !ok {
		t.Fatal("expected issue interaction context to parse")
	}
	if interaction.Prompt != "continue the fix" {
		t.Fatalf("prompt = %q, want %q", interaction.Prompt, "continue the fix")
	}
}

func TestParseIssueInteractionContextRejectsOtherTaskContexts(t *testing.T) {
	tests := []db.AgentTaskQueue{
		{Context: []byte(`{"type":"issue_interaction","prompt":"missing issue"}`)},
		{IssueID: pgtype.UUID{Valid: true}, Context: []byte(`{"type":"quick_create","prompt":"wrong type"}`)},
		{IssueID: pgtype.UUID{Valid: true}, Context: []byte(`{"type":"issue_interaction","prompt":"  "}`)},
		{IssueID: pgtype.UUID{Valid: true}, Context: []byte(`not-json`)},
	}

	for i, task := range tests {
		if _, ok := ParseIssueInteractionContext(task); ok {
			t.Errorf("case %d: expected context to be rejected", i)
		}
	}
}
