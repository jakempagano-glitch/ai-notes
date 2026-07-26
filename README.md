# AI Notes — Phase 1 prototype

Handwritten and typed note capture with AI-driven organization. Write freely, tag a
subject whenever it suits you, and let the AI transcribe, summarize and file.

**This build uses a mock AI.** No API key is needed and nothing leaves your device.
The real Claude client arrives in task 7 of the implementation plan.

---

## Deploying to GitHub Pages

Hosting is required, not optional: Safari refuses persistent storage to a page opened
from the Files app, so notes would vanish between sessions on a local file.

### 1. Create a GitHub account
[github.com/signup](https://github.com/signup) — free. Skip if you have one.

### 2. Create a repository
1. Click **+** (top right) → **New repository**
2. Name it `ai-notes`
3. Set it to **Public** — GitHub Pages requires public on free accounts
4. Do **not** tick "Add a README" (this folder already has one)
5. **Create repository**

### 3. Upload these files
On the empty repo page, click **uploading an existing file**.

Drag in the **contents** of the `notes-app` folder — not the folder itself:

```
index.html
manifest.json
README.md
css/          (whole folder)
js/           (whole folder)
```

The folder structure must be preserved. Dragging the `css` and `js` folders directly
into the browser keeps it intact.

Then click **Commit changes**.

> **`.nojekyll` is not needed.** GitHub's Jekyll step only skips files and folders
> whose names begin with an underscore or a dot, and none here do. Ignore the hidden
> `.nojekyll` file in this folder — it does nothing for this project. If you ever want
> one, make it on GitHub directly: **Add file → Create new file**, name it
> `.nojekyll`, leave it empty, commit. No hidden-file wrangling in Finder.

### 4. Turn on Pages
1. Repo **Settings** → **Pages** (left sidebar)
2. Under **Source**, choose **Deploy from a branch**
3. Branch: **main**, folder: **/ (root)** → **Save**
4. Wait one or two minutes

Your URL will be:

```
https://<your-username>.github.io/ai-notes/
```

### 5. Install on the iPad
1. Open that URL in **Safari** on the iPad
2. **Share** → **Add to Home Screen**
3. Launch it from the home screen — it runs full screen, without Safari's chrome

Notes now persist across launches and force-quits.

---

## Updating later

Repo → the file you want to change → pencil icon → edit → **Commit changes**. The live
site updates in about a minute. For several files at once, use **Add file → Upload
files** and overwrite.

### Cache busting is automatic

Nothing to bump. `index.html` loads every script and stylesheet with the current
timestamp appended, so each load is a cache miss and whatever sits in the repo is
what runs. Overwrite the files on GitHub, reload, done.

The console prints `AI Notes — loaded fresh at <time>` on every load, so you can
confirm at a glance which build you're looking at.

**Trade-off:** this defeats caching entirely, so the app needs a connection to
*start*. Notes already captured are safe in IndexedDB regardless. Proper offline
launching needs a service worker with a real update flow, which belongs in the
native build rather than here, where fast iteration matters more.

### If an update still seems to do nothing

1. Confirm the upload landed — check the repo's commit history
2. Load a file directly (`.../js/ai.js`) to see whether the new code is served
3. Wait a minute; Pages deploys are not instant
4. Delete the home-screen icon and re-add it. This always works

---

## What to test on the iPad

The prototype exists to answer questions that discussion cannot. In rough priority:

1. **Does dragging a subject chip feel natural with a Pencil in your hand?** This is
   the highest-risk unknown in the whole design. A finger drag works too.
2. Does writing feel acceptable, or is the latency intolerable? Some lag is expected
   in a browser canvas and is fixed by a native build later.
3. Is palm rejection working — does resting your hand leave stray marks?
4. Is tagging a subject mid-note unobtrusive, or does it break your train of thought?
5. Do the split previews land where you expected?

Note what annoys you. Design changes are cheap now and expensive after a native build.

---

## Files

| File | Responsibility |
|---|---|
| `index.html` | Shell. Loads scripts in dependency order |
| `css/app.css` | All styling |
| `js/store.js` | IndexedDB persistence. No DOM access |
| `js/canvas.js` | Ink capture, pressure, palm rejection (canvas layer only) |
| `js/markers.js` | Subject chips and section markers |
| `js/textblocks.js` | Typed text blocks positioned on the page |
| `js/slice.js` | Band computation and image slicing. Pure logic |
| `js/mockai.js` | Fake AI. Swapped for `ai.js` in task 7 |
| `js/app.js` | Router and screens |

Scripts are classic (not ES modules) so the app also runs from a local file for quick
checks. Load order in `index.html` matters.

---

## Known limitations in this build

- Mock AI — transcripts and tags are placeholders
- No sync between devices
- Ask AI, search and synthesis are not built yet (tasks 11–13)
- Browser canvas handwriting is not as smooth as native PencilKit
