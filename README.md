# Skybridge

A tiny one-button arcade game for the browser. Hold to build the bridge, release to walk across, and land on the next tower.

**Play:** open `index.html`, or enable GitHub Pages for this repo (Settings → Pages → Deploy from branch `main`, folder `/`).

## How to play

1. Press and **hold** anywhere (or hold **Space**) to grow the bridge.
2. **Release** to walk across it.
3. If the bridge reaches the next tower, you score **+1**. Land right at the edge for a **PERFECT +2**.
4. Fall, and the run ends. Your best score is saved in your browser.

## Features

- One-file static site: no build step, no dependencies, no network calls.
- Works on phones and desktops (touch, mouse, keyboard).
- Endless towers with rising difficulty and a colour theme change every 4 points.
- Generated sound effects with a mute button. Particles, screen shake and score popups.
- Best score saved in `localStorage`. Share score button.

## Run locally

Open `skybridge/index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8080
# then open http://localhost:8080/
```

## Files

- `index.html` - page, HUD and menus
- `style.css` - layout, cards and overlays
- `game.js` - game loop, physics, drawing and sound

## License

MIT. See `LICENSE`.
