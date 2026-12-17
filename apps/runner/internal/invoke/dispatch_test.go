package invoke

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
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
}
