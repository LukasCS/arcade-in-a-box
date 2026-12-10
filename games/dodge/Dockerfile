# Dodge: an own web server in C, linked statically, in an image that holds nothing else.
FROM alpine:3 AS build
RUN apk add --no-cache gcc musl-dev
COPY games/dodge/server.c /src/server.c
RUN gcc -Os -static -s -Wall -Wextra -Werror -o /server /src/server.c

FROM scratch
COPY --from=build /server /server
COPY games/dodge/index.html shared/arcade.js shared/arcade.css /www/
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["/server", "--health"]
ENTRYPOINT ["/server"]
