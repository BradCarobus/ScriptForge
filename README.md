# ScriptForge

My YouTube HQ — every video idea from first thought to published video.

Open `index.html` (or host the folder on GitHub Pages / Firebase Hosting). Password: `brad` (set in `js/config.js`).

## Pipeline

| Tab | What it's for |
|---|---|
| **Hub** | Counts for everything (banked, awaiting vetting, approved, skeletons ready, in production, published), the pipeline bar, **On Deck** (the ideas you're working on now) and the **production queue**. |
| **Idea Bank** | Dump every idea. Hit Enter and it's saved. Add `#tags` inline. Search, filter, star. |
| **Research** | Reference videos from other creators, Shorts and long-form kept apart. Each gets an outlier multiplier (views ÷ the channel's typical views, falling back to subscribers) and a score: log₂(outlier) × freshness × your 1–5 ratings. Freshness halves every 30 days for Shorts and 180 for long-form (adjustable in ⚙ Settings). Sort, filter by tag, source, niche and age, link references to ideas, and export everything as CSV. Stored alongside ideas (`kind: "research"`) so it syncs under the same Firestore rules. |
| **Vetting** | Run each idea through a yes/no checklist (you can edit it in ⚙ Settings). Approve, park, or reject. |
| **Skeletons** | For approved ideas: title, thumbnail mockup (with live YouTube preview), hook, stakes, outline, payoff, target viewer. When the required parts are filled in, approve it for production. |
| **Production** | Title options + thumbnail mockups (pick the winners), the But/Therefore train, hook & resolution, the script (word count + runtime estimate), and a production checklist through to publishing. |
| **Shorts** | Shorts to post before a video drops. Brainstorm them fast, then give each one a shot list, hook, visual, audio and script. They sort themselves into *Brainstorm*, *Ready to shoot* (hook + script + at least one shot) and *Posted*. The script opens in Present mode too. |
| **Production → Project** | To-dos around the video that aren't the video itself (gear, props, emails, locations, sponsors), with due dates and notes. |
| **Profile** (avatar, top left) | Your published videos and posted shorts, kept separate. Log each one's analytics (views, CTR, retention, subs, …) and rank them by any metric. Each gets a badge comparing its views to your median: 🔥 Outlier, Above avg, Average, Below avg. You can also log videos and shorts made before ScriptForge. Long-form also ranks by **Overall score** = 0.25·z(CTR) + 0.30·z(avg % viewed) + 0.25·z(log₁₀ views) + 0.20·z(subs per 1K views), plus **Title/thumbnail score** = z(CTR) and **Structure score** = z(avg % viewed), with each z-score taken against your own logged long-form videos. Shorts rank by **Shorts score** = 0.35·hook + 0.30·retention + 0.25·engagement + 0.10·z(log₁₀ views), where hook = z(viewed vs swiped %), retention = ½·z(avg view duration) + ½·z(avg % viewed), and engagement = z(log₁₀ of (likes + 2·comments + 3·shares + 5·subs) per 1K views); each part can also be ranked on its own. Each past video or short can also hold its transcript: upload the `.sbv` from YouTube Studio (`.srt`/`.vtt` work too). It's stored with timestamps, fills in **Video length** if that's blank, and shows word count and speaking pace. |
| **Playbook** | The script fundamentals, condensed. The full version is in [`docs/script-fundamentals.md`](docs/script-fundamentals.md). |

## Data & Firebase

Until Firebase is configured, everything is saved in the browser you're using (use ⚙ Settings → Export backup to move it).

To sync across devices:

1. In the [Firebase console](https://console.firebase.google.com/), create a project and add a **Web app**.
2. Create a **Firestore Database**.
3. Paste the web app config into `js/config.js` (`SF_FIREBASE_CONFIG`).
4. Reload. The top-right indicator turns green ("Synced"). If the database is empty, the ideas already in this browser are uploaded automatically.

Data lives in two places: the `ideas` collection (one document per idea) and `meta/settings` (your vetting checklist).

**Heads-up on security:** the `brad` password is only checked in the browser. It doesn't protect the database. For Firestore to work without a login, the rules have to allow reads and writes, which means anyone who has your config could read or change your ideas. That's fine for a private idea board. If you want it properly locked down later, add Firebase Authentication and use rules like `allow read, write: if request.auth != null;`.

## Claude connector

`api/mcp.js` is a small MCP server that Vercel hosts next to the site. It lets Claude see everything (ideas, skeletons, scripts, research, stats, past Shorts), edit skeletons and research, log past videos, and edit any posted video or Short (title, hook, script, links, analytics). It writes to the same Firestore database, so changes show up in the open app live.

1. Vercel → Project → Settings → Environment Variables: add `SF_MCP_KEY` (a long random string), then redeploy.
2. Claude → Settings → Connectors → Add custom connector, URL: `https://<your-site>/api/mcp?key=<SF_MCP_KEY>`.

Keep that URL private: the key is what lets Claude (or anyone with it) in.

## Files

```
index.html                  app shell + lock screen
css/styles.css              styles
js/config.js                password + Firebase config
api/mcp.js                  Claude connector (MCP server, runs on Vercel)
js/store.js                 data layer (localStorage + Firestore)
js/app.js                   all views and interactions
docs/script-fundamentals.md the original 8-step script framework
```
