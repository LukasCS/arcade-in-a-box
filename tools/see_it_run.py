"""Starts the arcade and uses it the way a visitor would, in Chrome.

    python tools/see_it_run.py                                            builds and starts the containers, checks them,
                                                                           then builds site/ and checks the static copy
    python tools/see_it_run.py https://lukascs.github.io/arcade-in-a-box/  checks only the published static copy

The containers run as their own compose project ("arcade-check", port 8105), so an arcade you
started yourself and its high scores are not touched. The project and its volumes are removed at the end.

Needs Docker with compose, Playwright and an installed Chrome. Exit code 1 when a check fails.
"""
import collections
import functools
import http.server
import json
import os
import pathlib
import socket
import subprocess
import sys
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8105
PROJECT = "arcade-check"
GAMES = ["dodge", "echo", "reflex", "tiles", "aim"]
SERVICES = GAMES + ["scores", "lobby"]
results = []


def check(name, good, detail=""):
    results.append(bool(good))
    print(("ok   " if good else "FAIL ") + name, detail)


def compose(*args, timeout=120, quiet=True):
    env = dict(os.environ, ARCADE_PORT=str(PORT))
    return subprocess.run(["docker", "compose", "-p", PROJECT, *args], cwd=ROOT, env=env, timeout=timeout,
                          capture_output=quiet, text=True, encoding="utf-8", errors="replace")


def port_free():
    with socket.socket() as probe:
        return probe.connect_ex(("127.0.0.1", PORT)) != 0


def get(path):
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=10) as answer:
        return json.loads(answer.read())


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# ------------------------------------------------------------------ playing the games

def solve(cells):
    """Shortest way to order a 3x3 sliding puzzle: the positions to press, one after the other."""
    def near(i):
        return [j for j, ok in ((i - 1, i % 3 > 0), (i + 1, i % 3 < 2), (i - 3, i > 2), (i + 3, i < 6)) if ok]
    seen = {cells: None}
    queue = collections.deque([cells])
    while queue:
        now = queue.popleft()
        if now == "123456780":
            break
        gap = now.index("0")
        for tile in near(gap):
            after = list(now)
            after[gap], after[tile] = after[tile], "0"
            after = "".join(after)
            if after not in seen:
                seen[after] = (now, tile)
                queue.append(after)
    path, now = [], "123456780"
    while seen[now]:
        now, tile = seen[now]
        path.append(tile)
    return path[::-1]


def play(page, game):
    """Plays one game to its end inside the lobby. Returns the points."""
    page.click(f"[data-play={game}]")
    box = page.frame_locator("#frame")
    box.locator("body[data-state=ready]").wait_for(timeout=15000)
    # The lobby scrolls smoothly to the game. A click computed while the page still moves lands beside
    # its target, so wait until the page has stood still for 300 ms.
    page.evaluate("""() => new Promise((done) => {
        let last = scrollY, still = 0;
        const timer = setInterval(() => {
            still = scrollY === last ? still + 1 : 0;
            last = scrollY;
            if (still >= 3) { clearInterval(timer); done(); }
        }, 100);
    })""")
    if game == "reflex":
        for _ in range(3):
            box.locator("#pad").click()
            box.locator("body[data-state=go]").wait_for(timeout=6000)
            box.locator("#pad").click()
    elif game == "aim":
        box.locator("#start").click()
        for n in range(1, 11):
            box.locator(f"#target[data-n='{n}']").click()
    elif game == "tiles":
        box.locator("#start").click()
        for tile in solve(box.locator("#board").get_attribute("data-cells")):
            box.locator(f"#board button[data-at='{tile}']").click()
    elif game == "dodge":
        box.locator("#start").click()  # then stand still: every third block aims at the player
    elif game == "echo":
        frame = next(f for f in page.frames if f"/play/{game}/" in f.url)
        frame.evaluate("""() => {
            window.seen = [];
            new MutationObserver((changes) => {
                for (const change of changes) {
                    if (document.body.dataset.state === 'show' && change.target.classList.contains('lit') && !change.oldValue?.includes('lit')) window.seen.push(Number(change.target.dataset.pad));
                }
            }).observe(document.getElementById('pads'), { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
        }""")
        box.locator("#start").click()
        for round_ in range(1, 5):
            box.locator("body[data-state=listen]").wait_for(timeout=15000)
            order = frame.evaluate("() => window.seen.splice(0)")
            assert len(order) == round_, (round_, order)
            if round_ == 4:
                box.locator(f"[data-pad='{(order[0] + 1) % 4}']").click()  # a wrong pad ends the game after 3 rounds
            else:
                for pad in order:
                    box.locator(f"[data-pad='{pad}']").click()
                # The last press lights its pad while the next round is already announced; that is not part of the sequence.
                frame.evaluate("() => window.seen.splice(0)")
    box.locator("body[data-state=over]").wait_for(timeout=60000)
    return int(box.locator("body").get_attribute("data-points"))


def save(page, name):
    box = page.frame_locator("#frame")
    box.locator("#name").fill(name)
    box.locator("#save").click()
    box.locator("body[data-saved]").wait_for(timeout=10000)
    return box.locator("body").get_attribute("data-saved")


# ------------------------------------------------------------------ the containers

def inspect(service):
    ident = compose("ps", "-a", "-q", service).stdout.strip()
    return json.loads(subprocess.run(["docker", "inspect", ident], capture_output=True, text=True, timeout=30).stdout)[0]


def docker_checks():
    states = {row["Service"]: row for row in map(json.loads, compose("ps", "-a", "--format", "json").stdout.splitlines())}
    check("seven containers run and report healthy", all(states[s]["State"] == "running" and states[s]["Health"] == "healthy" for s in SERVICES),
          ", ".join(f"{s} {states[s]['Health']}" for s in SERVICES))
    check("the weigh container did its one job and left", states["weigh"]["State"] == "exited" and states["weigh"]["ExitCode"] == 0)

    info = {service: inspect(service) for service in SERVICES + ["weigh"]}
    users = {service: info[service]["Config"]["User"] for service in SERVICES}
    check("no long-running container runs as root", all(user and user.split(":")[0] not in ("0", "root") for user in users.values()), str(users))
    check("every container: read-only file system, no capabilities, no new privileges",
          all(i["HostConfig"]["ReadonlyRootfs"] and i["HostConfig"]["CapDrop"] == ["ALL"] and "no-new-privileges:true" in i["HostConfig"]["SecurityOpt"] for i in info.values()))
    published = {service: [f"{b['HostIp']}:{b['HostPort']}" for binds in (i["HostConfig"]["PortBindings"] or {}).values() for b in binds] for service, i in info.items()}
    check("only the lobby has a port on the computer, and only on 127.0.0.1",
          published["lobby"] == [f"127.0.0.1:{PORT}"] and not any(ports for service, ports in published.items() if service != "lobby"), str(published["lobby"]))
    with_socket = [service for service, i in info.items() if any("docker.sock" in mount["Source"] for mount in i["Mounts"])]
    check("only weigh sees the Docker socket, and weigh has no network", with_socket == ["weigh"] and info["weigh"]["HostConfig"]["NetworkMode"] == "none")
    check("the Python game stops on SIGINT", info["aim"]["Config"]["StopSignal"] == "SIGINT")

    away = compose("exec", "-T", "tiles", "wget", "-q", "-T", "3", "-O", "/dev/null", "http://1.1.1.1/", timeout=30)
    check("a game container cannot reach the internet", away.returncode != 0, (away.stderr or "").strip()[:60])
    write = compose("exec", "-T", "tiles", "touch", "/usr/share/nginx/html/x", timeout=30)
    check("a game container cannot change its own files", write.returncode != 0, (write.stderr or "").strip()[:60])
    # Raw requests to the C server, sent from a neighbour container (Python is at hand in the Aim image).
    raw = "import socket,sys\nfor line in sys.argv[1:]:\n    s=socket.create_connection(('dodge',8080),3); s.sendall(line.encode()+b' HTTP/1.0\\r\\n\\r\\n'); print(s.recv(64).split(b'\\r\\n')[0].decode()); s.close()"
    lines = compose("exec", "-T", "aim", "python", "-c", raw, "GET /../server", "GET /%2e%2e/server", "POST /", "GET /arcade.css", "GET /nothing", "junk", timeout=30).stdout.split("\n")
    check("the C server stays inside /www and refuses what it does not serve",
          [line[9:12] for line in lines[:6]] == ["400", "404", "405", "200", "404", "405"], " | ".join(lines[:6]))

    sizes = get("/sizes.json")
    names = [row["image"] for row in sizes]
    check("eight images were weighed; the C game is the smallest and under 200 kB", len(sizes) == 8 and names[0] == "arcade/dodge" and sizes[0]["bytes"] < 200_000,
          ", ".join(f"{row['image'][7:]} {row['bytes']:,}" for row in sizes))
    check("scratch images beat the ones with a system inside", names.index("arcade/reflex") < names.index("arcade/tiles") < names.index("arcade/aim"))
    (ROOT / "measured").mkdir(exist_ok=True)
    (ROOT / "measured" / "sizes.json").write_text(json.dumps(sizes), encoding="utf-8")


def container_visit(p):
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 1000})
    problems = []
    page.on("pageerror", lambda e: problems.append(str(e)))
    url = f"http://127.0.0.1:{PORT}/"
    page.goto(url)
    page.wait_for_selector("body[data-ready=true]")
    check("the lobby says it talks to the containers", page.get_attribute("body", "data-mode") == "containers")
    check("five games, each container reported healthy", page.locator(".health[data-ok=true]").count() == 5)
    rows = page.locator("#sizes tbody tr")
    check("the size table lists eight images, smallest first", rows.count() == 8 and rows.first.locator("th").inner_text() == "arcade/dodge"
          and rows.first.locator("td").last.inner_text() == "1", rows.first.inner_text().replace("\t", " | "))
    points = {}
    for game in GAMES:
        points[game] = play(page, game)
        where = save(page, "Check")
        page.wait_for_function("(game) => document.querySelector(`.score[data-game=${game}] li`)?.textContent.includes('Check')", arg=game, timeout=10000)
        check(f"{game}: played to the end, score saved by the score container and shown in the lobby", where == "server" and points[game] >= 0, f"{points[game]} points")
        if game == "tiles":
            page.screenshot(path=ROOT / "docs" / "game.png")
        page.click("#close")
    check("the games score as designed", points["echo"] == 300 and 0 < points["reflex"] <= 1000 and 690 <= points["tiles"] <= 1000 and 0 < points["aim"] <= 2000 and 10 <= points["dodge"] <= 200, str(points))
    bad = page.request.post(url + "api/scores", data={"game": "dodge", "name": "<b>x</b>", "points": 5})
    huge = page.request.post(url + "api/scores", data={"game": "reflex", "name": "Check", "points": 99999})
    check("the score container refuses a bad name and impossible points", bad.status == 400 and huge.status == 400 and "name needs" in bad.json()["error"], bad.json()["error"])
    page.goto(url)
    page.wait_for_selector("body[data-ready=true]")
    page.screenshot(path=ROOT / "docs" / "lobby.png", full_page=True)
    page.locator("#sizes").screenshot(path=ROOT / "docs" / "sizes.png")
    page.set_viewport_size({"width": 390, "height": 800})
    check("the lobby fits a phone", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    check("no script errors", not problems, "; ".join(problems))
    browser.close()
    return points


def restart_checks(points):
    started = time.monotonic()
    compose("stop", timeout=120)
    took = time.monotonic() - started
    check("all containers stop when asked, none has to be killed after 10 seconds", took < 8, f"{took:.1f} s")
    compose("down", timeout=120)  # removes the containers, keeps the volumes
    compose("up", "-d", "--wait", timeout=300)
    kept = get("/api/scores")
    check("the high scores are still there after `down` and `up`", all(kept[game] and kept[game][0]["name"] == "Check" and kept[game][0]["points"] == points[game] for game in GAMES),
          ", ".join(f"{game} {kept[game][0]['points'] if kept[game] else '-'}" for game in GAMES))


# ------------------------------------------------------------------ the static copy

def static_visit(p, url, shots):
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 1000})
    problems = []
    page.on("pageerror", lambda e: problems.append(str(e)))
    page.goto(url)
    page.wait_for_selector("body[data-ready=true]")
    check("static copy: the page says it is a copy without containers", page.get_attribute("body", "data-mode") == "static" and "static copy" in page.inner_text("#mode"))
    rows = page.locator("#sizes tbody tr")
    check("static copy: the size table has eight images, the C game first", rows.count() == 8 and rows.first.locator("th").inner_text() == "arcade/dodge",
          rows.first.inner_text().replace("\t", " | "))
    for game in GAMES:
        points = play(page, game)
        where = save(page, "Visitor")
        page.wait_for_function("(game) => document.querySelector(`.score[data-game=${game}] li`)?.textContent.includes('Visitor')", arg=game, timeout=10000)
        check(f"static copy: {game} plays to the end and the score stays in the browser", where == "browser", f"{points} points")
        page.click("#close")
    page.reload()
    page.wait_for_selector("body[data-ready=true]")
    check("static copy: the scores are still shown after a reload", page.locator(".score li").count() == 5)
    if shots:
        page.screenshot(path=ROOT / "docs" / "static.png")
    alone = browser.new_page(viewport={"width": 390, "height": 800})
    alone.goto(url + "play/aim/")
    alone.click("#start")
    alone.locator("#target").click()
    check("static copy: a game opens alone and fits a phone", alone.evaluate("document.documentElement.scrollWidth <= innerWidth") and "Target 2 of 10" in alone.inner_text("#status"))
    check("static copy: no script errors", not problems, "; ".join(problems))
    browser.close()


def main():
    live = sys.argv[1] if len(sys.argv) > 1 else None
    if live:
        with sync_playwright() as p:
            static_visit(p, live, shots=False)
        print(sum(results), "of", len(results))
        return 0 if all(results) else 1

    check(f"port {PORT} is free before the start", port_free())
    static = None
    try:
        up = compose("up", "-d", "--build", "--wait", timeout=1500)
        check("`docker compose up` builds and starts everything", up.returncode == 0, (up.stderr or "")[-300:] if up.returncode else "")
        if up.returncode == 0:
            docker_checks()
            with sync_playwright() as p:
                points = container_visit(p)
            restart_checks(points)
        subprocess.run([sys.executable, str(ROOT / "tools" / "build_site.py")], check=True, timeout=60)
        static = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
        threading.Thread(target=static.serve_forever, daemon=True).start()
        with sync_playwright() as p:
            static_visit(p, f"http://127.0.0.1:{static.server_address[1]}/", shots=True)
    finally:
        if static:
            static.shutdown()
        compose("down", "-v", "--remove-orphans", timeout=180)
        for _ in range(25):
            if port_free():
                break
            time.sleep(0.2)
        check(f"port {PORT} is free again and the check project is gone", port_free() and not compose("ps", "-a", "-q").stdout.strip())
    print(sum(results), "of", len(results))
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
