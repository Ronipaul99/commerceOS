#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "$0")"
exec 9>certificate-renewal.lock
flock -n 9 || exit 0

certbot_image=certbot/certbot:v5.8.0
source_volume=tiyas-jewel-dev_letsencrypt
tls_volume=wbs-web_tls-certificates
ingress=wbs-web-ui-1

docker run --rm --pull never \
  -v "$source_volume:/etc/letsencrypt" \
  -v wbs-web_acme-webroot:/var/www/acme \
  "$certbot_image" renew --cert-name dev.tiyasjewels.com --non-interactive --quiet

updated=$(docker run --rm --pull never \
  -v "$source_volume:/etc/letsencrypt:ro" -v "$tls_volume:/certificates" \
  --entrypoint sh "$certbot_image" -eu -c '
    src=/etc/letsencrypt/live/dev.tiyasjewels.com
    cd /certificates/tiyas-jewel-dev
    if cmp -s "$src/fullchain.pem" fullchain.pem && cmp -s "$src/privkey.pem" privkey.pem; then
      echo unchanged
      exit
    fi
    umask 027
    for file in fullchain.pem privkey.pem; do
      cp -p "$file" "$file.previous"
      cp -L "$src/$file" "$file.next"
      chown 0:101 "$file.next"
      chmod 0640 "$file.next"
    done
    mv fullchain.pem.next fullchain.pem
    mv privkey.pem.next privkey.pem
    echo updated
  ')

if [[ "$updated" == updated ]]; then
  if ! docker exec "$ingress" nginx -t || ! docker exec "$ingress" nginx -s reload; then
    docker run --rm --pull never -v "$tls_volume:/certificates" \
      --entrypoint sh "$certbot_image" -eu -c '
      cd /certificates/tiyas-jewel-dev
      mv fullchain.pem.previous fullchain.pem
      mv privkey.pem.previous privkey.pem
    '
    exit 1
  fi
  docker run --rm --pull never -v "$tls_volume:/certificates" \
    --entrypoint sh "$certbot_image" -eu -c '
    cd /certificates/tiyas-jewel-dev
    rm -f fullchain.pem.previous privkey.pem.previous
  '
fi
