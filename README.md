# Arcade in a Box

Five small games. Each one lives in its own Docker container, and each container is built a different way.
One command starts all of them, and a table ranks the images by size: the smallest wins.

**Play the static copy: https://lukascs.github.io/arcade-in-a-box/** (the same games as plain files; the containers run when you start it yourself)

```
git clone https://github.com/LukasCS/arcade-in-a-box
cd arcade-in-a-box
docker compose up
```

Then open http://localhost:8005. Another port: `ARCADE_PORT=9000 docker compose up`.

![The lobby: five games with their container's health, the size table and the high scores](docs/lobby.png)

![A game played inside the lobby, its score saved by the score container](docs/game.png)

## The size table

Measured on 2026-12-10 with Docker 29.9 (containerd image store), as the engine reports the images it built.
The lobby shows the same table for your machine: a container measures it at every start.

| Place | Image | What is inside | Size | Times the smallest |
|---|---|---|---:|---:|
| 1 | `arcade/dodge` | An own web server in C (140 lines), linked statically. `FROM scratch`. | 91.8 kB | 1 |
| 2 | `arcade/echo` | A Rust web server, standard library only, the game compiled in. `FROM scratch`. | 711 kB | 8 |
| 3 | `arcade/reflex` | Go's standard web server, the game embedded. `FROM scratch`. | 9.32 MB | 102 |
| 4 | `arcade/weigh` | Go program that measures this table once and exits. `FROM scratch`. | 9.58 MB | 104 |
| 5 | `arcade/tiles` | nginx on Alpine, not as root. | 29.4 MB | 320 |
| 6 | `arcade/lobby` | nginx on Alpine: the page and the way in. | 29.4 MB | 320 |
| 7 | `arcade/aim` | Python's built-in file server on Debian slim. Nothing written, nothing compiled. | 176.2 MB | 1,920 |
| 8 | `arcade/scores` | The score service: Node on Alpine, no packages. | 244.1 MB | 2,660 |

All five game servers do the same job: hand out three small files and answer `/health`.
The quickest one to write (Python, one line) is 1,920 times the size of the one that took 140 lines of C.

## How the containers are put together

```
your browser ── 127.0.0.1:8005 ──> lobby (nginx)
                                     ├─ /play/dodge/  ──> dodge   (C)
                                     ├─ /play/echo/   ──> echo    (Rust)
                                     ├─ /play/reflex/ ──> reflex  (Go)
                                     ├─ /play/tiles/  ──> tiles   (nginx)
                                     ├─ /play/aim/    ──> aim     (Python)
                                     ├─ /api/         ──> scores  (Node) ── volume "scores"
                                     └─ /sizes.json   <── volume "weights" <── weigh (runs once)
```

- **One door.** Only the lobby has a port on the computer, bound to 127.0.0.1. The games and the score service are on a network marked `internal`: they can talk to each other and to the lobby, not to the internet.
- **Every container is locked down the same way** (`x-hardened` in [`compose.yaml`](compose.yaml)): read-only file system, all Linux capabilities dropped, `no-new-privileges`, a memory limit, a limit on the number of processes. No long-running container runs as root.
- **Health checks without a shell.** An image built `FROM scratch` has no `curl` and no `sh`. So the C, Rust and Go servers can ask themselves: `HEALTHCHECK CMD ["/server", "--health"]`. The lobby starts only when all six services behind it report healthy.
- **Stopping on request.** Inside a container the program is process 1, and the kernel does not apply a signal's default action to process 1. A server that does not handle SIGTERM makes `docker stop` wait 10 seconds and then kill it. The C, Rust, Go and Node servers handle it; the Python image sets `STOPSIGNAL SIGINT`, which Python does answer. All seven stop in about 1 second together.
- **One volume for what must last.** The score service writes one JSON file (new file, then rename) to a named volume. `docker compose down` and `up` keep the scores; `docker compose down -v` deletes them.
- **Three ways to carry the game's files.** C reads them from `/www` in the image. Rust compiles them into the program (`include_bytes!`). Go embeds them (`//go:embed`). The Rust and Go images hold exactly one file.

## Decisions

- **The Docker socket, for one request.** The size table needs the engine's list of images, and that means the Docker socket. Whoever can talk to that socket controls the engine, and mounting it `:ro` does not change that. So only the `weigh` container gets it. It has no network, runs once, sends one request (`GET /images/json`), writes name and size of the `arcade/...` images to a volume, and exits. The lobby reads that file. The program is 67 lines: [`weigh/main.go`](weigh/main.go).
- **`weigh` runs as root**, because the socket belongs to root. It still has no capabilities and a read-only file system.
- **Build from the project folder.** Every image copies `shared/arcade.js` and `shared/arcade.css`, so the build context is the project root and [`.dockerignore`](.dockerignore) keeps the rest out.
- **`pull_policy: build`.** The image names exist only on your machine; compose never looks for them in a registry.
- **The Python image is in on purpose.** It is the honest "I just need it served" answer, and the table shows what that costs.
- **A static copy for visitors.** The games are plain files, so the same lobby page also works on GitHub Pages. There it says so, shows the sizes measured by the build, and keeps scores in the browser.

## The games

All five are original and small: Dodge (step aside from falling blocks), Echo (repeat a growing sequence), Reflex (press when it turns green), Tiles (a 3 by 3 sliding puzzle), Aim (ten targets). Each works with keyboard and touch.

## How it was checked

- `node --test "scores/test/*.test.mjs"`: 5 tests of the score rules (what is refused, best five, ties, the file on disk).
- `python tools/see_it_run.py`: 39 checks. It builds and starts the arcade as its own compose project, then:
  - asks Docker: seven containers healthy, `weigh` exited with 0, nobody long-running is root, read-only and no capabilities everywhere, one published port on 127.0.0.1, only `weigh` sees the socket;
  - tries from inside: a game container cannot reach the internet and cannot write its files; raw requests to the C server for `/../server` and `/%2e%2e/server` get 400 and 404;
  - plays every game to its end in Chrome, through the lobby, and saves a score (Tiles is solved by a breadth-first search, Echo by watching the pads);
  - times `docker compose stop` (1.1 s for all), runs `down` and `up`, and finds the five scores again;
  - builds the static copy and plays all five games there too.
- Both run on every push; the published page is built from that run.

## Limits

- Scores are whatever the browser sends. The service checks the form and a maximum per game, nothing more; anyone can post a top score with one request.
- The C server handles one visitor at a time and drops a silent one after 3 seconds. That is enough for a game on your own computer and would not be for a public site.
- The lobby looks up the other containers' addresses once, at start. A game container restarted alone gets a new address and the lobby must be restarted too.
- Sizes depend on the Docker version and how it stores images. The table above is from one machine; yours will differ a little.
- Base images are named by major version (`alpine:3`, `rust:1-alpine`, `golang:1-alpine`, `python:3.13-slim`, `node:24-alpine`), not pinned by digest. A later build can pull a newer base.
- Tested on Docker Desktop for Windows and on the GitHub Linux runner. Not tested on macOS or with Podman.

## License

MIT, see [LICENSE](LICENSE).
