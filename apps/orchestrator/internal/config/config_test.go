package config

import (
	"strings"
	"testing"
	"time"
)

// loader 用 map 模拟环境。
func loader(kv map[string]string) Loader {
	return func(key string) (string, bool) {
		v, ok := kv[key]
		return v, ok
	}
}

func TestDisabledByDefault(t *testing.T) {
	// Nothing configured: the orchestrator must not start a new process on a
	// deployment that never asked for one.
	cfg, err := Load(loader(nil))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.Enabled {
		t.Fatal("expected the orchestrator to be disabled when unset")
	}
}

func TestEnabledRejectsNonBoolean(t *testing.T) {
	_, err := Load(loader(map[string]string{EnvEnabled: "yes"}))
	if err == nil {
		t.Fatal("expected an error for a non-boolean value")
	}
	if !strings.Contains(err.Error(), EnvEnabled) {
		t.Fatalf("error should name the offending key, got %v", err)
	}
}

func TestEnabledRequiresRedisAddress(t *testing.T) {
	_, err := Load(loader(map[string]string{EnvEnabled: "true"}))
	if err == nil {
		t.Fatal("expected an error when enabled without a Redis address")
	}
	if !strings.Contains(err.Error(), EnvRedisAddr) {
		t.Fatalf("error should name the missing key, got %v", err)
	}
}

func TestDisabledToleratesMissingRedis(t *testing.T) {
	// A disabled orchestrator must not fail startup over an address it will
	// never dial.
	if _, err := Load(loader(map[string]string{EnvEnabled: "false"})); err != nil {
		t.Fatalf("Load: %v", err)
	}
}

func TestDefaults(t *testing.T) {
	cfg, err := Load(loader(map[string]string{
		EnvEnabled:   "true",
		EnvRedisAddr: "127.0.0.1:6379",
	}))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.RedisPrefix != "bull" {
		t.Fatalf("RedisPrefix = %q, want bull", cfg.RedisPrefix)
	}
	if cfg.SampleInterval != 30*time.Second {
		t.Fatalf("SampleInterval = %s, want 30s", cfg.SampleInterval)
	}
	if cfg.ListenAddr != "0.0.0.0:3100" {
		t.Fatalf("ListenAddr = %q, want 0.0.0.0:3100", cfg.ListenAddr)
	}
	if len(cfg.Queues) != len(DefaultQueues) {
		t.Fatalf("got %d default queues, want %d", len(cfg.Queues), len(DefaultQueues))
	}
}

func TestParseQueuesRejectsEmptyAndDuplicate(t *testing.T) {
	cases := map[string]string{
		"empty item":      "a,,b",
		"duplicate":       "a,b,a",
		"trailing spacey": "a, ,b",
	}
	for name, raw := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := Load(loader(map[string]string{
				EnvEnabled:   "true",
				EnvRedisAddr: "127.0.0.1:6379",
				EnvQueues:    raw,
			}))
			if err == nil {
				t.Fatalf("expected an error for %q", raw)
			}
		})
	}
}

func TestParseQueuesTrimsAndKeepsOrder(t *testing.T) {
	cfg, err := Load(loader(map[string]string{
		EnvEnabled:   "true",
		EnvRedisAddr: "127.0.0.1:6379",
		EnvQueues:    " clinic-summary-pdf , export ",
	}))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	want := []string{"clinic-summary-pdf", "export"}
	if len(cfg.Queues) != len(want) {
		t.Fatalf("got %d queues, want %d", len(cfg.Queues), len(want))
	}
	for i := range want {
		if cfg.Queues[i] != want[i] {
			t.Fatalf("Queues[%d] = %q, want %q", i, cfg.Queues[i], want[i])
		}
	}
}

func TestSampleIntervalRejectsTooSmall(t *testing.T) {
	_, err := Load(loader(map[string]string{
		EnvEnabled:          "true",
		EnvRedisAddr:        "127.0.0.1:6379",
		EnvSampleIntervalMs: "100",
	}))
	if err == nil {
		t.Fatal("expected an error for a sub-second sample interval")
	}
}

func TestSampleIntervalRejectsNonNumeric(t *testing.T) {
	_, err := Load(loader(map[string]string{
		EnvEnabled:          "true",
		EnvRedisAddr:        "127.0.0.1:6379",
		EnvSampleIntervalMs: "30s",
	}))
	if err == nil {
		t.Fatal("expected an error for a non-numeric interval")
	}
}

func TestRedisDBRejectsNegative(t *testing.T) {
	_, err := Load(loader(map[string]string{
		EnvEnabled:   "true",
		EnvRedisAddr: "127.0.0.1:6379",
		EnvRedisDB:   "-1",
	}))
	if err == nil {
		t.Fatal("expected an error for a negative DB index")
	}
}

func TestParseCeilingsAcceptsValidInput(t *testing.T) {
	cfg, err := Load(loader(map[string]string{
		EnvEnabled:       "true",
		EnvRedisAddr:     "127.0.0.1:6379",
		EnvQuotaQueues:   "clinic-summary-pdf,export",
		EnvQuotaCeilings: "clinic-summary-pdf=3, export=2",
	}))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.Quota.Ceilings["clinic-summary-pdf"] != 3 {
		t.Fatalf("clinic-summary-pdf ceiling = %d, want 3", cfg.Quota.Ceilings["clinic-summary-pdf"])
	}
	if cfg.Quota.Ceilings["export"] != 2 {
		t.Fatalf("export ceiling = %d, want 2", cfg.Quota.Ceilings["export"])
	}
}

func TestParseCeilingsRejectsMalformedInput(t *testing.T) {
	cases := map[string]string{
		// 把 = 写成 : 会让编排器以为「没有天花板」，然后设一个 Node 达不到的
		// 配额 —— 症状是「调高了却没提速」，且没有任何报错。
		"colon separator": "clinic-summary-pdf:3",
		"missing value":   "clinic-summary-pdf=",
		"missing name":    "=3",
		"zero value":      "clinic-summary-pdf=0",
		"duplicate":       "a=3,a=4",
		"empty entry":     "a=3,,b=4",
		"non numeric":     "a=three",
	}
	for name, raw := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := Load(loader(map[string]string{
				EnvEnabled:       "true",
				EnvRedisAddr:     "127.0.0.1:6379",
				EnvQuotaCeilings: raw,
			}))
			if err == nil {
				t.Fatalf("expected an error for %q", raw)
			}
		})
	}
}
