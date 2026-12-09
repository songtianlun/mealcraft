package store

import (
	"testing"
	"time"

	"github.com/songtianlun/mealcraft/internal/model"
)

func TestMailDeliveryStateParsesTimestamps(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	at := time.Date(2026, 12, 12, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 2; i++ {
		if _, err := st.InsertMailLog(model.MailLog{Kind: "weekly_summary", Trigger: model.MailTriggerSchedule, Status: model.MailStatusFailed, DedupeKey: "k", CreatedAt: at.Add(time.Duration(i) * time.Minute)}); err != nil {
			t.Fatal(err)
		}
	}
	state, err := st.GetMailDeliveryState("k")
	if err != nil {
		t.Fatal(err)
	}
	if state.Delivered || state.Attempts != 2 || !state.LastAttemptAt.Equal(at.Add(time.Minute)) {
		t.Fatalf("unexpected state: %+v", state)
	}
	if MaskEmail("alice@example.com") != "al***@example.com" || MaskEmail("a@x.io") != "a***@x.io" || MaskEmail("bad") != "" {
		t.Fatalf("mask email unexpected")
	}
}
