# Aim: the quick way. Python's built-in file server, nothing written, nothing compiled.
# It works, and it is by far the largest image of a game: a whole Python for three files.
FROM python:3.13-slim
COPY games/aim/index.html shared/arcade.js shared/arcade.css /www/
RUN echo ok > /www/health
USER 65534:65534
EXPOSE 8080
# Python answers SIGINT (it raises KeyboardInterrupt) but, as process 1, ignores SIGTERM.
STOPSIGNAL SIGINT
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --start-interval=1s --retries=3 CMD ["python", "-c", "import sys, urllib.request; sys.exit(urllib.request.urlopen('http://127.0.0.1:8080/health', timeout=2).status != 200)"]
CMD ["python", "-m", "http.server", "8080", "--directory", "/www"]
