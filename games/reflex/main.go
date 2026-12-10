// A web server for one small game, with Go's standard library. The game's files are embedded in the program.
package main

import (
	"context"
	"embed"
	"io/fs"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

//go:embed www
var files embed.FS

func main() {
	// `reflex --health`: an image built FROM scratch has no shell and no curl, so the program asks itself.
	if len(os.Args) > 1 && os.Args[1] == "--health" {
		client := http.Client{Timeout: 2 * time.Second}
		reply, err := client.Get("http://127.0.0.1:8080/health")
		if err != nil || reply.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	www, err := fs.Sub(files, "www")
	if err != nil {
		panic(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("ok\n"))
	})
	static := http.FileServerFS(www)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		static.ServeHTTP(w, r)
	})
	server := &http.Server{Addr: ":8080", Handler: mux, ReadHeaderTimeout: 3 * time.Second}

	// Finish open requests when Docker says stop, then leave.
	done := make(chan struct{})
	go func() {
		stop := make(chan os.Signal, 1)
		signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		server.Shutdown(ctx)
		close(done)
	}()
	if err := server.ListenAndServe(); err != http.ErrServerClosed {
		os.Exit(1)
	}
	<-done
}
