# OBS bridge

Connects the scoreboard to OBS. It only **listens** to the scoreboard's public live feed (no password,
no change to the scoreboard) and drives OBS through obs-websocket (built into OBS 28+).

| Scoreboard change | OBS does |
|---|---|
| `on_screen` → `running` (timer started on a fresh match) | Clears the clip list, switches to **02 Fight** (OBS plays the Fight stinger) |
| During the fight | **CAPTURE** (panel button or F7) saves a highlight clip: about 4.5 s before the press and 1.5 s after |
| `running`/`paused` → `judging` or `ko_pending` | Captures the last seconds automatically (optional), then cues **07 Replay** in Preview if any clip is ticked. You take it (Numpad Enter) or skip it. |
| **07 Replay** goes on air | Plays the ticked clips in order: each at normal speed, then its last 3 s in slow motion with the slow badge. Then **08 Face-off**. |
| → `finished` while still on 02 Fight (reel skipped) | Switches to **08 Face-off** |
| `paused` → `running` (resume), score changes | Nothing |

Transitions are chosen inside OBS by `obs/transition-rules.lua`; the bridge only switches scenes.

## Highlights panel

Open http://127.0.0.1:4460 while the bridge runs, or better, add it to OBS:
View → Docks → Custom Browser Docks → Name `Highlights`, URL `http://127.0.0.1:4460` → Apply.
Big CAPTURE button (Space also captures), this match's clips with tick boxes and ▲▼ order,
options (auto-capture at the end, slow motion), Play reel now, Clear clips.
Clips are remembered in `clips.json`, so restarting the bridge loses nothing.

Safety rules built in:

- It never acts while Program is on **99 Standby, 05 Break, 06 Closing or 01 Holding**.
- The reel is only cued from **02 Fight**; it is never put on air without you taking it (or pressing Play reel now).
- Cutting away from 07 Replay stops the reel at once.
- **AUTO switch:** hide the item **AUTO DIRECTOR** in the scene **_Control** and the bridge does nothing (hotkeys: OBS Settings → Hotkeys → `_Control` → Show/Hide "AUTO DIRECTOR").
- On start-up it ignores the state it finds, so starting the bridge mid-fight changes nothing.
- One action at a time; reconnects to OBS and the scoreboard by itself.

## Setup (once)

1. OBS → Tools → WebSocket Server Settings → **Enable WebSocket server**, port 4455, **Enable Authentication**, Show Connect Info → copy the password.
2. In this folder: `copy config.example.json config.json`, then edit `config.json`:
   - `scoreboard.url`: `http://localhost:3000` (scoreboard on this PC) or `https://<subdomain>` (VPS)
   - `scoreboard.slug`: leave it as `current`: the bridge then follows the **on-air event** you pick in the scoreboard's Admin → Settings, and switches by itself when you pick another one. Put an event slug here only to pin the bridge to one event.
   - `obs.password`: the password from step 1
3. `npm install` in this folder (needs internet once).
4. Double-click `start-obs-bridge.cmd` in the scoreboard folder. Keep the window open; it logs every decision.

Scene, source and transition names in `config.json` must match OBS exactly. No scene collection is
included, so create these in OBS (or change the names in `config.json`):

- Scenes: `01 Holding`, `02 Fight`, `05 Break`, `06 Closing`, `07 Replay`, `08 Face-off`, `99 Standby`, `_Control`
- In `07 Replay`: a Media Source `Replay Clip` and any source named `Replay Slow Badge`
- In `_Control`: any source named `AUTO DIRECTOR`
- For `obs/transition-rules.lua`: transitions `Stinger Fight Start`, `Stinger Replay`, and one or more whose name starts with `Normal`

Optional browser sources: `obs/countdown.html` (set `START`) and `obs/sponsors/index.html` (replace the
placeholder logos and edit `ITEMS`).

## Test

`npm test` runs the decision rules against the scoreboard's state machine.
