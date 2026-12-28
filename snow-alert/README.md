# Snow alert

Every 5 minutes, around the clock, a GitHub Actions workflow checks every place on the
[Sella Ronda site](https://hamutaluziel.github.io/Hamutal/sella-new/) for snow and sends a
push notification through [ntfy](https://ntfy.sh) the moment snow starts somewhere.

- Places: read from the site's own `places.js`, so a place added to the site is checked too.
- Snow: Open-Meteo, with the same "snowing now" test the site uses (a snow weather code, or snowfall in the last 15 minutes).
- A place alerts again only after it has been dry for an hour.
- State lives on the `snow-alert-state` branch.
- Topic: the `NTFY_TOPIC` repository secret. Without it the checks run and send nothing.
