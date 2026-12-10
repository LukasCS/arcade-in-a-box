# Echo: a web server in Rust with the game compiled into it. On Alpine, Rust links statically by default.
FROM rust:1-alpine AS build
WORKDIR /src
COPY games/echo/Cargo.toml ./
COPY games/echo/src ./src
COPY games/echo/index.html shared/arcade.js shared/arcade.css ./www/
RUN cargo build --release

FROM scratch
COPY --from=build /src/target/release/echo /echo
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=2s --start-period=5s --start-interval=1s --retries=3 CMD ["/echo", "--health"]
ENTRYPOINT ["/echo"]
