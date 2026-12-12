#!/bin/sh
# Käynnistää paikallisen HTTP-palvelimen. ES-moduulit eivät toimi file://-osoitteesta.
cd "$(dirname "$0")"
PORTTI="${1:-8000}"
echo "Huoltolinja: avaa selaimessa http://localhost:$PORTTI/"
exec python3 -m http.server "$PORTTI"
