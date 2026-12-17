package session

import "testing"

func TestWebsocketURL(t *testing.T) {
	got, err := WebsocketURL("https://lucent.example/api/v1")
	if err != nil {
		t.Fatal(err)
	}
	if got != "wss://lucent.example/api/v1/runners/ws" {
		t.Fatalf("got %q", got)
	}
	got, err = WebsocketURL("http://localhost:3000/api/v1/")
	if err != nil {
		t.Fatal(err)
	}
	if got != "ws://localhost:3000/api/v1/runners/ws" {
		t.Fatalf("got %q", got)
	}
}
