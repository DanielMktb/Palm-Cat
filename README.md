# Palm Cat

A web-based iPhone-compatible AR-style experiment using MediaPipe hand tracking. When an open palm is detected, a tiny dancing cat is drawn onto the centre of the palm with a magical phosphoric interface.

## Features

- iPhone Safari-compatible camera permission flow
- Front/back camera switch
- MediaPipe Hand Landmarker live tracking
- Open-palm heuristic using hand landmarks
- Dancing cat sprite anchored to the palm
- Palm-relative scaling
- Phosphoric glow, scanlines, wavy frame, and pixel particles

## Run locally

Because camera access and MediaPipe models work best through a local server, do not open `index.html` directly from the file system.

```bash
python3 -m http.server 8080
```

Then open:

```text
http://localhost:8080
```

On iPhone, deploy to an HTTPS host such as GitHub Pages, Netlify, or Vercel.

## Deploy to GitHub Pages

1. Create a new GitHub repository.
2. Upload all files from this folder.
3. Go to **Settings → Pages**.
4. Select **Deploy from a branch**.
5. Choose the `main` branch and `/root` folder.
6. Open the GitHub Pages URL on iPhone Safari.

## Notes

- iPhone Safari requires the user to tap a button before camera access starts.
- Camera access requires HTTPS except on localhost.
- The first load may take a moment because the MediaPipe WASM files and hand model load from CDN.
- The app uses the front camera by default and mirrors the camera preview.

## Key files

```text
index.html
src/main.js
src/styles.css
assets/cat-sprite.png
assets/cat-sprite.json
assets/original-cat.gif
```

## Next improvements

- Add stronger hand occlusion illusion.
- Add a calibration slider for cat scale.
- Add sound effects after a user gesture.
- Replace the sprite with a lightweight animated GLB model in Three.js.
