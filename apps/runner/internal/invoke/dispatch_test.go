package invoke

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/LuoMuLoyal/lucent/runner/internal/policy"
)

func TestDispatchDirListAndFileFetch(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "a.txt")
	if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	d := &Dispatcher{Workspace: root}

	params, _ := json.Marshal(map[string]any{"path": root})
	list := d.Handle(Request{ID: "1", Command: DirList, Params: params})
	if !list.OK {
		t.Fatalf("%+v", list)
	}

	params, _ = json.Marshal(map[string]any{"path": path})
	fetch := d.Handle(Request{ID: "2", Command: FileFetch, Params: params})
	if !fetch.OK {
		t.Fatalf("%+v", fetch)
	}

	stat := d.Handle(Request{ID: "3", Command: FileStat, Params: params})
	if !stat.OK {
		t.Fatalf("%+v", stat)
	}

	writePath := filepath.Join(root, "b.txt")
	writeParams, _ := json.Marshal(map[string]any{
		"path":          writePath,
		"contentBase64": base64.StdEncoding.EncodeToString([]byte("yy")),
		"overwrite":     true,
	})
	wrote := d.Handle(Request{ID: "4", Command: FileWrite, Params: writeParams})
	if !wrote.OK {
		t.Fatalf("%+v", wrote)
	}
}

func TestDispatchSystemRunAskDenied(t *testing.T) {
	d := &Dispatcher{Workspace: t.TempDir(), Tier: policy.TierAsk}
	params, _ := json.Marshal(map[string]any{"command": []string{"echo", "x"}})
	res := d.Handle(Request{ID: "5", Command: SystemRun, Params: params})
	if res.OK {
		t.Fatalf("expected deny: %+v", res)
	}
}

func TestDispatchMcpUnavailable(t *testing.T) {
	d := &Dispatcher{Workspace: t.TempDir()}
	params, _ := json.Marshal(map[string]any{"server": "docs", "tool": "search"})
	res := d.Handle(Request{ID: "6", Command: McpToolsCall, Params: params})
	if res.OK {
		t.Fatalf("expected unavailable: %+v", res)
	}
}
