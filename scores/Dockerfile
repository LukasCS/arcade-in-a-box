# The score service: Node on Alpine, no packages. The only container that keeps anything.
FROM node:24-alpine
WORKDIR /app
COPY scores/server.mjs scores/store.mjs ./
# A new volume mounted here takes over this folder's owner, so the service can write without being root.
RUN mkdir /data && chown node:node /data
USER node
ENV NODE_ENV=production
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
CMD ["node", "server.mjs"]
