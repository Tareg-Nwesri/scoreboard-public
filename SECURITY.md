# Security

Please don't open a public issue for a security problem. Use **Security → Report a vulnerability** on
this repository's GitHub page. Include the steps to reproduce it. Only the latest version of `main` is supported.

When you run a scoreboard: set a random `SESSION_SECRET`, use a strong admin password, serve it over
HTTPS when it is on the internet, and treat referee and operator links like passwords.
