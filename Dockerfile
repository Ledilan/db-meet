# db_meet — image locale : seuls les fichiers de l'application sont copiés (pas de docs, tests ni outils).
FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html 404.html manifest.webmanifest robots.txt sw.js /usr/share/nginx/html/
COPY css /usr/share/nginx/html/css
COPY js /usr/share/nginx/html/js
COPY icones /usr/share/nginx/html/icones
EXPOSE 80
HEALTHCHECK CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
