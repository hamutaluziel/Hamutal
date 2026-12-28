# Snow alert

Every 5 minutes, around the clock, a GitHub Actions workflow checks every place on the
[Sella Ronda site](https://hamutaluziel.github.io/Hamutal/sella-new/) for snow and, the moment snow starts somewhere,
opens an issue here. GitHub emails each new issue to the repository owner (and pushes it
in the GitHub app). With the `NTFY_TOPIC` secret set it also sends an [ntfy](https://ntfy.sh) push.

- Places: read from the site's own `places.js`, so a place added to the site is checked too.
- Snow: Open-Meteo, with the same "snowing now" test the site uses (a snow weather code, or snowfall in the last 15 minutes).
- A place alerts again only after it has been dry for an hour.
- State lives on the `snow-alert-state` branch.
- ntfy is optional: set the `NTFY_TOPIC` repository secret to turn it on.
