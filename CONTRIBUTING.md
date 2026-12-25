# Contributing

Bug reports and pull requests are welcome. For a large change, open an issue first.

```bash
npm install
npm run seed:demo -- demo en   # optional demo event in English
npm run dev                    # server :3000 + web :5173
```

Before opening a pull request, run:

```bash
npm test                      # server
npm run test:concurrency      # simultaneous referees
npm test -w web               # Arabic and English texts have the same keys
npm run build
cd obs-bridge && npm ci && npm test   # if you changed the bridge
```

- Add every new text to both `web/src/locales/ar.json` and `en.json`, and check the page right-to-left.
- Live match changes must go through `withMatchLock()` (see the README).
- Change the database only with a new migration; don't edit existing ones.
- Never commit `.env` files, databases, or referee/operator links.

Contributions are accepted under the [MIT licence](LICENSE).
