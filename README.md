[README.md](https://github.com/user-attachments/files/36248992/README.md)
# Knight Rank

A static chess site: Google login, rated bullet/blitz/rapid/daily games, public and private (code) games, Stockfish bots from 400 to 3200 Elo, Stockfish 19 move review, custom pieces, sounds and board textures.
It runs entirely in the browser and uses your Firebase project (`mychess-954ad`) for login and the Realtime Database, so it works on GitHub Pages or any static host.

## 1. Firebase setup (one time)

Open https://console.firebase.google.com and pick the `mychess-954ad` project.

1. **Authentication → Sign-in method → Google → Enable.** Pick a support email and save.
2. **Authentication → Settings → Authorized domains → Add domain.** Add `YOURNAME.github.io` (just the host, no path). Later add your own domain here too (and the `www.` version if you use it). `localhost` is already allowed.
3. **Realtime Database → Create database** if you haven't (keep the default `mychess-954ad-default-rtdb` URL). Open the **Rules** tab, paste the whole contents of `database.rules.json`, and **Publish**.
4. Optional but recommended: in Google Cloud Console → APIs & Services → Credentials, open the browser API key and restrict it to HTTP referrers: `https://YOURNAME.github.io/*`, your custom domain, and `http://localhost:*`.

The values in `firebase-config.js` identify your project; they are not secrets. The database rules are what protect your data.

## 2. Put it on GitHub Pages

1. Create a new **public** repository on GitHub.
2. Upload everything in this folder (`index.html`, `app.js`, `style.css`, `firebase-config.js`, `database.rules.json`, and the `assets` folder). Drag the files and folders into the repo page, or use git.
3. Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save.**
4. After a minute your site is live at `https://YOURNAME.github.io/REPO/`.

To test on your computer first, run `python3 -m http.server 8000` in this folder and open http://localhost:8000. (Opening `index.html` by double-click won't work because browsers block module scripts from `file://`.)

## 3. Your own domain later

1. Buy the domain. In repo **Settings → Pages → Custom domain**, enter it and save.
2. At your registrar, add DNS records. For a subdomain like `play.example.com`: a `CNAME` pointing to `YOURNAME.github.io`. For the bare domain: four `A` records to `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`.
3. Tick **Enforce HTTPS** once it becomes available.
4. Add the domain to Firebase **Authorized domains** (step 1.2) and to the API key referrers (step 1.4).

## How it works

- Players: `players/{uid}` holds a name and one Elo rating per mode. Elo uses K=40 for the first 20 games in a mode, then K=24.
- Public games appear in `lobby`; private games are only reachable by their 6-character code.
- Each game is one node in `games/{id}`; moves are checked for legality in the players' browsers with chess.js.
- Clocks are timestamp based. If someone runs out of time, either player's browser records the timeout.
- Bots and move review use Stockfish 19 (lite, WebAssembly) running in your visitors' browsers. Custom pieces, sounds and textures are saved in the visitor's own browser.
- Typing `test` in Settings → Codes turns on engine assist (best moves and analysis). If used in a live game, that game is marked unrated.

## Limits worth knowing

- There is no game server. The rules stop outsiders from editing other people's games and cap rating swings, but players report their own results, so a determined cheater who edits the page's code could still claim wins or hide engine use. Stricter validation needs Cloud Functions (Firebase Blaze plan).
- Finished games are not kept in the database history list (they leave "My games").
- Draw offers and takebacks are not included. Pawns promote through a piece picker.

## Licenses

- Stockfish 19 is GPLv3 (`assets/stockfish/COPYING-GPLv3.txt`). Source: https://github.com/official-stockfish/Stockfish. WebAssembly build: https://github.com/nmrugg/stockfish.js. Keep the links and license file with your site.
- Piece art: Cburnett set (BSD/GPL tri-licensed).
- chess.js (BSD) is loaded from cdnjs; Firebase SDK is loaded from Google's CDN.
- Kode Mono (SIL Open Font License) is loaded from Google Fonts.
