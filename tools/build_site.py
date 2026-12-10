"""Builds the static copy of the arcade into site/ (for GitHub Pages).

The lobby page and the five games are plain files, so they also work without any container.
The image sizes come from measured/sizes.json (written by tools/see_it_run.py from the images it
just built), or from docs/sizes.json when nothing was measured on this machine.
"""
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
GAMES = ["dodge", "echo", "reflex", "tiles", "aim"]


def main():
    site = ROOT / "site"
    shutil.rmtree(site, ignore_errors=True)
    site.mkdir()
    for name in ["index.html", "lobby.js", "style.css", "icon.svg"]:
        shutil.copy(ROOT / "lobby" / name, site / name)
    for game in GAMES:
        folder = site / "play" / game
        folder.mkdir(parents=True)
        shutil.copy(ROOT / "games" / game / "index.html", folder / "index.html")
        for name in ["arcade.js", "arcade.css"]:
            shutil.copy(ROOT / "shared" / name, folder / name)
    measured = ROOT / "measured" / "sizes.json"
    source = measured if measured.exists() else ROOT / "docs" / "sizes.json"
    shutil.copy(source, site / "sizes.json")
    (site / ".nojekyll").write_text("")
    print(f"site/ built; sizes from {source.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
