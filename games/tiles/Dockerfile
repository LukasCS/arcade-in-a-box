# Tiles: the usual way. nginx on Alpine, in the variant that does not run as root.
FROM nginxinc/nginx-unprivileged:alpine-slim
COPY games/tiles/nginx.conf /etc/nginx/conf.d/default.conf
COPY games/tiles/index.html shared/arcade.js shared/arcade.css /usr/share/nginx/html/
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
