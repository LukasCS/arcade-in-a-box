# Reflex: Go's standard web server, the game embedded, no C library needed.
FROM golang:1-alpine AS build
WORKDIR /src
COPY games/reflex/go.mod games/reflex/main.go ./
COPY games/reflex/index.html shared/arcade.js shared/arcade.css ./www/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /reflex .

FROM scratch
COPY --from=build /reflex /reflex
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["/reflex", "--health"]
ENTRYPOINT ["/reflex"]
