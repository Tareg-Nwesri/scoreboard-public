# Scoreboard

A live scoreboard for robot fights and other head-to-head events. Referees score on their phones, one
person runs the clock, OBS shows the graphics on the stream, and the audience follows on a public page.
Everything updates at once. The interface is in Arabic (right-to-left) and English.

![Full-screen scoreboard as OBS shows it](docs/images/overlay-full.jpg)

- **Scoring:** one referee, a shared counter, or a separate card for each referee
- **Running fights:** clock, KO calls, corrections, full history and undo
- **Stream graphics:** full screen, lower bar, leaderboard, draw wheel and finals bracket
- **Audience:** public live page, leaderboard page, and a board to embed in a website
- **OBS automation (optional):** scene changes and highlight replays with the [OBS bridge](obs-bridge/README.md)

## Contents

1. [Try it in five minutes](#1-try-it-in-five-minutes)
2. [Install it for a real event](#2-install-it-for-a-real-event)
3. [Set up your event](#3-set-up-your-event)
4. [Run a fight](#4-run-a-fight)
5. [What referees do](#5-what-referees-do)
6. [Add it to OBS](#6-add-it-to-obs)
7. [Leaderboard, draw and finals](#7-leaderboard-draw-and-finals)
8. [Pages for the audience](#8-pages-for-the-audience)
9. [Event-day checklist](#9-event-day-checklist)
10. [Back up and restore](#10-back-up-and-restore)
11. [Troubleshooting](#11-troubleshooting)
12. [Settings reference](#12-settings-reference)
13. [Advanced: server, backup copy, Cloudflare](#13-advanced)
14. [Development](#14-development)

## 1. Try it in five minutes

You need [Node.js](https://nodejs.org) 20.9 or newer (22 recommended) and Git.

```bash
git clone https://github.com/Tareg-Nwesri/scoreboard-public.git scoreboard
cd scoreboard
npm install
npm run build
npm run seed:demo -- demo en
npm start
```

`seed:demo -- demo en` makes a sample event in English (leave out `-- demo en` for Arabic) and prints the **admin password** and the links
for four referees and an operator. Copy them: they are shown only once.

Open http://localhost:3000/admin and sign in as `admin`. The button at the top switches between Arabic and
English. On **Live**, press **Show on screen** next to a match, then **Start**.

The referee links printed by the demo start with `http://localhost:5173`. Change that part to
`http://localhost:3000`, or set `PUBLIC_URL` as in the next section.

Your data is in `server/data`. To start again from nothing, stop the server and delete that folder.

## 2. Install it for a real event

| Way | Choose it when |
|---|---|
| [A: Node.js on a laptop](#a-nodejs-on-a-laptop) | Everyone is on the same Wi-Fi and you want the simplest setup |
| [B: Docker](#b-docker) | You already use Docker |
| [C: Internet server](#deploy-on-a-server-ubuntu-nginx-pm2) | Phones or the audience connect over the internet |

### A: Node.js on a laptop

1. Do `git clone`, `npm install` and `npm run build` as in section 1.
2. Find the laptop's address on the Wi-Fi: `ipconfig` on Windows, `ip addr` on Linux,
   `ipconfig getifaddr en0` on a Mac. The examples use `192.168.1.20`.
3. Create the file `server/.env` (in the `server` folder, not the main one):

   ```ini
   # Let phones connect, not only this computer
   HOST=0.0.0.0
   PORT=3000
   # Used to make the referee links: put your own address here
   PUBLIC_URL=http://192.168.1.20:3000
   # Your own long random text
   SESSION_SECRET=replace-with-64-random-characters
   # Used once, when the database is first created
   ADMIN_USERNAME=admin
   ADMIN_PASSWORD=choose-a-strong-password
   ```

   To make a random secret:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

4. Run `npm start` and keep the window open.
5. On a phone on the same Wi-Fi, open `http://192.168.1.20:3000/admin`. If Windows asks, allow Node.js on
   private networks.

`ADMIN_PASSWORD` only works for a new database. If you already ran the demo, change the password in
**Settings**, or stop the server and delete `server/data` first.

Give the laptop a fixed address in your router, so the referee links keep working all day.

### B: Docker

```bash
cp .env.docker.example .env      # Windows PowerShell: copy .env.docker.example .env
# edit .env: set SESSION_SECRET, ADMIN_PASSWORD and PUBLIC_URL
docker compose up -d --build
```

With Docker, `.env` goes in the main folder. For phones, set `PUBLIC_URL` to the computer's Wi-Fi address,
for example `http://192.168.1.20:3000`. If port 3000 is taken, set `SCOREBOARD_PORT=3001`.

| Task | Command |
|---|---|
| See the log | `docker compose logs -f` |
| Stop / start | `docker compose stop` / `docker compose start` |
| Update after `git pull` | `docker compose up -d --build` |
| Add the demo event | `docker compose exec scoreboard node src/db/seeds/demo.js demo en` (or without `demo en` for Arabic) |

The data is in the `scoreboard-data` volume and survives restarts and rebuilds.
**`docker compose down -v` deletes all of it.**

## 3. Set up your event

Work through the admin menu in this order.

### Step 1: Events

Enter a name and a **link name** (small letters, numbers and `-`, for example `robots-2027`), then press
**New event**. The link name is part of every public address. You can't use `current`.

### Step 2: Settings

- Set the event logo, the language and digits for the stream, the default match length and the colours.
- **Show points to viewers during the match:** turn it off to keep the score secret until the end.
- Press **Put this event on air**. OBS links that contain `current` follow the on-air event, so you don't
  have to edit OBS for the next event.
- Change your admin password here too.

### Step 3: Teams

Add each team's name, short name (up to 6 characters), colour and logo (PNG, JPEG or WebP, under 2 MB).

For many teams, press **Import CSV**. The file needs a `name` or `team` column. `slug` and `status` are optional:

```csv
name,slug,status
Iron Jaw,iron-jaw,active
Volt Hammer,volt-hammer,active
```

You see what will happen to each row before anything is saved. Rows with another status are skipped unless
you choose to include them. From Excel, save as **CSV UTF-8** first.

### Step 4: Criteria

![Scoring criteria page](docs/images/criteria.jpg)

**Who enters the points?**

| Choice | How it works |
|---|---|
| Single scorer | Only the head referee scores; the others watch |
| Shared counter | All referees add to one score |
| Separate scorecards | Each referee fills in their own card, then the cards are combined |

Separate cards can be **summed**, **averaged** or **not combined** (the team that wins more cards wins).

**Points type** is either **Criteria** (for example Damage 0–5, Aggression 0–3) or **Point counter** (one number
per team). Each criterion can have up to six **quick-add buttons**, such as `+5 Strong hit`.

Choose the scoring method before you create the matches.

### Step 5: Referees

Add each referee, and an operator if you need one. Copy the link **right away** and send it to that person:
it is shown only once. They open it and are signed in, with no password.

| Role | Can do |
|---|---|
| Referee | Score, and call a KO |
| Head referee | The one who scores in *Single scorer* mode |
| Referee with **Runs fights** | Also create fights, run the clock, and decide KOs and winners from their phone |
| Stream operator | Run the clock, choose what OBS shows, and finish a match that isn't tied. Can't decide KOs or ties |
| Admin | Everything |

Treat these links like passwords. If one is lost or shared, press **New link**: the old one stops at once.

### Step 6: Matches

Pick the red team and the blue team, and add a round name or a different match length if you want.
You can also make matches with the [draw wheel](#draw-wheel).

## 4. Run a fight

Use **Live** in the admin menu, or the operator's link.

![Live control page](docs/images/live-control.jpg)

1. Next to the match, press **Show on screen**. It appears in OBS and on the public page.
2. Press **Start**. Referees can now score.
3. Use **Pause**, **−10 s** and **+10 s** when needed. **Reset** works while the clock isn't running.
4. The match goes to judging when the time runs out, or when you press **End time**. Referees can still finish
   their cards.
5. Press **Finish match and show winner**.

| Situation | What to do |
|---|---|
| A referee hasn't finished their card | You get a warning. Wait for them, or the admin presses **Finish despite missing cards** |
| The score is tied | The admin picks the winner or saves a draw |
| A referee calls a KO | The clock stops. The admin presses **Confirm**, or **Reject and resume** |
| A score is wrong | Press **Correct** next to the card and give a reason. This also works after the match |
| The wrong winner was announced | **Reopen fight**: the scores stay and you decide again |
| The fight must be repeated | **Abort fight** once it is in judging: scores and clock are cleared and it goes back in the queue |

**Reject and resume** leaves the clock paused; press **Resume** to continue.

**Keyboard:** `Space` starts and pauses the clock. `L` shows or hides the leaderboard in OBS.

**History** lists every action with the time and the person. The admin can undo score changes there.

## 5. What referees do

<img src="docs/images/referee-pad.jpg" alt="Referee pad on a phone" width="300">

1. Open your personal link on your phone. Wait: the fight appears by itself.
2. When the clock starts, tap the points for each team. Every tap is saved at once; look for the ✓.
3. Made a mistake? Tap the right number, or **Undo last tap** within 10 seconds.
4. For a KO, **press and hold** *Call a KO*, then choose the team that **won**. The admin decides.
5. After time is up, check that it says **Everything is saved**.

*Both teams* and *One team* change the layout on that phone only. If the connection drops, keep scoring:
taps are kept and sent when it comes back. Don't close the page.

## 6. Add it to OBS

In OBS, add **Sources → + → Browser**, paste a link, and set the width to **1920** and the height to **1080**.
The backgrounds are transparent. These links assume that OBS runs on the same computer as the scoreboard:

| Shows | Link |
|---|---|
| Full-screen score | `http://localhost:3000/overlay/current?layout=full` |
| Lower bar | `http://localhost:3000/overlay/current?layout=bar` |
| Whichever you pick on Live | `http://localhost:3000/overlay/current` |
| Leaderboard | `http://localhost:3000/overlay/current/board` |
| Draw wheel | `http://localhost:3000/overlay/current/draw` |
| Finals bracket | `http://localhost:3000/overlay/current/bracket` |

![Lower bar](docs/images/overlay-bar.jpg)

`current` is the on-air event from **Settings**. To stay on one event, use its link name instead.

**OBS shows** on the Live page controls the full-screen graphic:

- **Auto:** the match; then "Referee check"; then the final points, the winner and the leaderboard
- **Match** or **Leaderboard:** always that one
- **Off:** hides the scoreboard. The match continues

Add these to the end of a link (the first with `?`, the next with `&`):

| Option | Effect |
|---|---|
| `lang=en` or `lang=ar` | Use this language |
| `top=5` | Show only the first 5 teams on the leaderboard |
| `anim=off` | No animation on the score graphics |
| `enterDelay=450` | Milliseconds to wait before the graphic enters, to match your transition |

**Control panel inside OBS:** go to **Docks → Custom Browser Docks**, add `http://localhost:3000/admin/dock` and
sign in once.

**Automatic scenes and replays:** see the [OBS bridge guide](obs-bridge/README.md). It is optional.

## 7. Leaderboard, draw and finals

![Leaderboard](docs/images/leaderboard.jpg)

### Leaderboard

Each team's points from today's finished fights are added up. Teams with equal points are ordered by wins,
then KO wins. Finals fights don't count.

- **Manual points** gives or takes points without a fight, for example for a design award. You can undo it.
- **Reset today** saves the day's standings and starts a new day from zero. The matches stay.

### Draw wheel

Open **Draw**, choose the teams and press **Put on the wheel**. Each spin picks one team: the first of a pair is
red, the second is blue. At the end, save the pairs as fights. The wheel in OBS spins with yours.

### Finals bracket

![Finals bracket](docs/images/bracket.jpg)

Open **Finals**, choose 2 to 32 teams, and order them from the leaderboard, by hand or at random. If the
bracket isn't full, the top teams go straight to round two. A fight for 3rd place is optional.

Run these fights as usual, and winners move on by themselves. You can also type a result directly, and change
it until the next-round fight has started.

## 8. Pages for the audience

<img src="docs/images/public-page.jpg" alt="Public live page on a phone" width="300">

Replace `<event>` with your event's link name:

| Page | Address |
|---|---|
| Live score, next matches and results | `/live/<event>` |
| Leaderboard | `/board/<event>` |
| Finals bracket | `/bracket/<event>` |
| Draw wheel | `/draw/<event>` |
| Small board for another website | `/embed/<event>` |

The Live page in admin has a ready `<iframe>` to copy. **Settings → Download results (CSV)** gives you all the
results for Excel.

## 9. Event-day checklist

**The day before**

- [ ] Teams, criteria, referees and matches are entered
- [ ] The right event is **on air**
- [ ] Every referee has opened their link on their own phone
- [ ] All OBS sources show the right graphics
- [ ] You ran a full test fight, including a KO and a correction
- [ ] You made a backup and know how to restore it

**On the day**

- [ ] The laptop is plugged in and sleep is off
- [ ] The laptop's address hasn't changed
- [ ] The Referees page shows everyone online
- [ ] Test fights are cleared: use **Reset today** so they don't count
- [ ] You make a backup during breaks

If the server restarts during a fight, start it again: the data is saved and a running clock is restored.

## 10. Back up and restore

A backup is safe to make while the scoreboard is running. It includes the logos, and the newest 48 are kept.

| Setup | Back up | Saved in |
|---|---|---|
| Laptop | `npm run backup -w server` | `server/data/backups` |
| Docker | `docker compose exec scoreboard node src/db/backup.js` | `/data/backups` in the volume |
| Server | `deploy/backup.sh` | `/var/lib/scoreboard/backups` |

Copy backups to another computer or a USB stick. In Docker:
`docker compose cp scoreboard:/data/backups ./backups`

**Restore on a laptop or in Docker**

1. Make a folder with the backup in it, renamed to `scoreboard.db`. Put its logos folder next to it, renamed to
   `uploads`.
2. Stop the scoreboard.
3. Run the command for your setup, with the full path to that folder:

   ```bash
   # Laptop
   npm run backup -w server -- restore /full/path/to/folder

   # Docker
   docker compose run --rm -v "/full/path/to/folder:/import" scoreboard node src/db/backup.js restore /import
   ```

4. Start the scoreboard again. The database that was there before is backed up first.

**Restore on a server:** `deploy/restore.sh <backup.db> [uploads.tgz]`

## 11. Troubleshooting

| Problem | Try this |
|---|---|
| Phones can't open the page | Same Wi-Fi? `HOST=0.0.0.0` in `server/.env`? Is Node.js allowed in the firewall? Guest Wi-Fi often blocks devices from each other |
| Referee links start with the wrong address | Correct `PUBLIC_URL` and restart. Old links still work if you change the address part by hand |
| Settings in `.env` do nothing | With Node.js on a laptop the file is `server/.env`; with Docker it is in the main folder. Restart after a change |
| "This link no longer works" | On **Referees**, turn the link on or press **New link** |
| Lost admin password | The first password is printed only once. If you have no data to keep, delete `server/data` and start again |
| "Too many tries" at sign-in | Wait one minute |
| Port 3000 is in use | Set another `PORT`, and use it in `PUBLIC_URL` and the OBS links |
| Nothing shows in OBS | Is a match on screen? Is **OBS shows** set to *Off*? Is the right event on air? Then refresh the browser source |
| The page says `Cannot GET /admin` | Run `npm run build`, then restart |
| A referee can't score | Scoring opens when the clock starts. In *Single scorer* mode only the head referee can score |
| Another match can't be shown | Finish the current one first |

## 12. Settings reference

These go in `server/.env` (Node.js), `.env` in the main folder (Docker), or `/opt/scoreboard/.env` (server).
Docker only uses the ones listed in `.env.docker.example`.

| Setting | Default | Meaning |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:5173` | The address people open; used in referee links |
| `HOST` | `127.0.0.1` | `0.0.0.0` lets other devices connect |
| `PORT` | `3000` | Port |
| `SESSION_SECRET` | an unsafe test value | Long random text that protects sign-ins. Always set your own |
| `ADMIN_USERNAME` | `admin` | First admin; used once |
| `ADMIN_PASSWORD` | random, printed once | First admin's password; used once |
| `NODE_ENV` | `development` | `production` on a server |
| `TRUST_PROXY` | `0` | `1` behind Nginx or another proxy |
| `DB_CLIENT` | `better-sqlite3` | or `pg` for PostgreSQL |
| `DB_FILE` | `server/data/scoreboard.db` | SQLite file |
| `DATABASE_URL` | | PostgreSQL address, with `DB_CLIENT=pg` |
| `UPLOAD_DIR` | `server/data/uploads` | Logos |
| `WEB_DIST` | `web/dist` | Built web pages |
| `BACKUP_DB_CLIENT`, `BACKUP_DB_URL`, `BACKUP_EVERY_MIN` | off | [Copy to a second database](#backup-copy-to-mariadb-or-mysql) |
| `MIRROR_URL`, `MIRROR_SECRET` | off | [Cloudflare mirror](#public-mirror-on-cloudflare) |

## 13. Advanced

### Deploy on a server (Ubuntu, Nginx, PM2)

Point your domain at the server and install Node.js 22 first.

```bash
sudo apt install -y nginx sqlite3 certbot python3-certbot-nginx
sudo npm i -g pm2
sudo mkdir -p /opt/scoreboard /var/lib/scoreboard/uploads /var/lib/scoreboard/backups
sudo chown -R "$USER" /opt/scoreboard /var/lib/scoreboard
git clone https://github.com/Tareg-Nwesri/scoreboard-public.git /opt/scoreboard && cd /opt/scoreboard
cp .env.example .env && nano .env            # PUBLIC_URL, SESSION_SECRET, ADMIN_PASSWORD
npm ci && npm run build
pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup
sudo cp deploy/nginx.conf /etc/nginx/sites-available/scoreboard   # edit server_name
sudo ln -s /etc/nginx/sites-available/scoreboard /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d score.example.org
sudo ufw allow 22,80,443/tcp && sudo ufw enable
```

**Update:** `git pull && npm ci && npm run build && pm2 restart scoreboard`. The database is updated on start.

**Automatic backups:** run `crontab -e` and add `*/30 * * * * /opt/scoreboard/deploy/backup.sh`.

**If the server or the internet fails:** restore the newest backup on a laptop (section 10) and start it as in
section 2A. Referee links stay the same except for the address part.

### Backup copy to MariaDB or MySQL

The scoreboard's own SQLite stays the main database. Optionally it also copies everything to a
MariaDB/MySQL database (for example on a home server) every `BACKUP_EVERY_MIN` minutes and about
10 seconds after each match finishes or a day is reset. The copy is backup only: the app never
reads from it, and if the home server is slow or offline, live scoring carries on and the copy
retries by itself.

1. On the home server, make an empty database and a user just for this:
   ```sql
   CREATE DATABASE scoreboard_backup CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'sb_backup'@'%' IDENTIFIED BY 'a-long-password';
   GRANT ALL ON scoreboard_backup.* TO 'sb_backup'@'%';
   ```
2. In `.env`: `BACKUP_DB_URL=mysql://sb_backup:a-long-password@HOME-SERVER:3306/scoreboard_backup`
   (special characters in the password must be URL-encoded), then restart the scoreboard.
3. Admin → Settings shows the last good copy, any error, and a "Copy now" button.

Tables are created by themselves as `sb_teams`, `sb_matches`, `sb_score_cells`, `sb_score_events`,
`sb_leaderboard_days`, ... with the same columns; each copy replaces the previous one in a single
transaction, and `sb_backup_runs` logs every copy. Password hashes and link secrets are not copied.
Logos are files: keep them with the regular file backup.

### Public mirror on Cloudflare

Viewers (public page, OBS overlays, leaderboard) can be served from Cloudflare so a crowd of phones
never touches the event server. This server stays the only source of truth: admin, referees,
the database and the locking all stay here. It pushes what public screens may see to a Worker +
Durable Object (`worker/`), which keeps the latest snapshot, logos, and fans live updates out over
WebSockets (hibernation API, free plan). The mirror is read-only: it has no admin pages and no
login, and only accepts pushes signed with `PUSH_SECRET`. If it is down, scoring is not affected.

First set your own domain in `worker/wrangler.jsonc` (see the comment there; without one the mirror
is served on `*.workers.dev` and you can skip step 1). The examples use `score.example.org`.

One-time setup (Cloudflare dashboard; deploys run through Cloudflare Workers Builds):
1. Cloudflare → `example.org` → DNS → Add record: type `AAAA`, name `score`, IPv6 `100::`,
   Proxy status **Proxied** (orange cloud).
2. Workers & Pages → `scoreboard` → Settings → Build (the Git link to this repo):
   *Root directory* `worker`, *Build command* `npm run build`, *Deploy command* `npx wrangler deploy`,
   production branch `main`. (The build installs the repo, builds the viewer pages into
   `worker/public`, then deploys the Worker, its Durable Object and the `score.example.org/*` route.)
3. Make a push secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   Workers & Pages → `scoreboard` → Settings → Variables and Secrets → Add → type **Secret**,
   name `PUSH_SECRET`, value = that secret. It stays across deploys.
4. Merge to `main`; Workers Builds deploys it (the "Workers Builds: scoreboard" check turns green).
5. On the event server, in `.env`: `MIRROR_URL=https://score.example.org` and
   `MIRROR_SECRET=<the same secret>`, then restart. The log says `Public mirror on`.

Viewer links on the mirror: `https://score.example.org/live/<slug>`, `/overlay/<slug>`,
`/overlay/<slug>/board`, `/board/<slug>`, `/embed/<slug>`. The draw wheel and finals bracket
pages aren't on the mirror. Referee and admin links stay on the event server. Test locally: `cd worker && npm install && npm run build && npx wrangler dev`
(put `PUSH_SECRET=...` in `worker/.dev.vars`, and point `MIRROR_URL` at http://127.0.0.1:8787).

## 14. Development

```bash
npm install
npm run seed:demo -- demo en   # optional; without "-- demo en" it is in Arabic
npm run dev                    # server on :3000, web on http://localhost:5173 with live reload
```

```bash
npm test                  # server
npm run test:concurrency  # several referees scoring at the same moment
npm test -w web           # Arabic and English have the same texts
```

| Folder | What is in it |
|---|---|
| `server/` | Node.js, Express, Socket.IO and Knex; SQLite by default |
| `web/` | React + Vite: all the pages |
| `obs-bridge/` | Optional program that controls OBS |
| `worker/` | Optional Cloudflare mirror |
| `deploy/` | Nginx, PM2 and backup scripts |

**How live changes stay safe:** every live action runs through `withMatchLock()` (`server/src/db/tx.js`). One
transaction locks the match, checks that the action wasn't applied before, applies it and writes the history.
Screens are told only after it is saved, so a retry never counts twice.

## Contributing, security and licence

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately: [SECURITY.md](SECURITY.md).

[MIT](LICENSE). The Cairo font files in `obs-bridge/obs/sponsors/fonts` are under the
[SIL Open Font License 1.1](obs-bridge/obs/sponsors/fonts/OFL.txt).
