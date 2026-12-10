# The lobby: nginx that serves one page and passes /play/... and /api/... to the other containers.
FROM nginxinc/nginx-unprivileged:alpine-slim
COPY lobby/nginx.conf /etc/nginx/conf.d/default.conf
COPY lobby/index.html lobby/lobby.js lobby/style.css lobby/icon.svg /usr/share/nginx/html/
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
