# Weigh: runs once, reads the image sizes from the Docker engine, writes them for the lobby, and exits.
FROM golang:1-alpine AS build
WORKDIR /src
COPY weigh/go.mod weigh/main.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /weigh .

FROM scratch
COPY --from=build /weigh /weigh
ENTRYPOINT ["/weigh"]
