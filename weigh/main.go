// Weighs the arcade's images once and leaves.
// It asks the Docker engine (through its socket) for the list of images, keeps name and size of
// those called arcade/..., and writes them to /out/sizes.json for the lobby to show.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"sort"
	"strings"
	"time"
)

type image struct {
	RepoTags []string
	Size     int64
}

type weight struct {
	Image string `json:"image"`
	Bytes int64  `json:"bytes"`
}

func fail(what string, err error) {
	fmt.Fprintln(os.Stderr, what+":", err)
	os.Exit(1)
}

func main() {
	client := http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			var dialer net.Dialer
			return dialer.DialContext(ctx, "unix", "/var/run/docker.sock")
		}},
	}
	reply, err := client.Get("http://docker/images/json")
	if err != nil {
		fail("asking Docker for its images", err)
	}
	defer reply.Body.Close()
	var images []image
	if err := json.NewDecoder(reply.Body).Decode(&images); err != nil {
		fail("reading Docker's answer", err)
	}
	weights := []weight{}
	for _, img := range images {
		for _, tag := range img.RepoTags {
			if strings.HasPrefix(tag, "arcade/") && strings.HasSuffix(tag, ":latest") {
				weights = append(weights, weight{strings.TrimSuffix(tag, ":latest"), img.Size})
			}
		}
	}
	sort.Slice(weights, func(a, b int) bool { return weights[a].Bytes < weights[b].Bytes })
	text, _ := json.Marshal(weights)
	if err := os.WriteFile("/out/sizes.json.new", text, 0o644); err != nil {
		fail("writing the sizes", err)
	}
	if err := os.Rename("/out/sizes.json.new", "/out/sizes.json"); err != nil {
		fail("writing the sizes", err)
	}
	fmt.Printf("weighed %d images\n", len(weights))
}
