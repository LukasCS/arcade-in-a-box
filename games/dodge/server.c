// A web server for one small game, in one file of C.
// It serves the files in /www, answers /health, and can ask itself whether it is healthy
// (`server --health`), because an image built FROM scratch has no shell and no curl to do that.
//
// It handles SIGTERM itself: inside a container this program is process 1, and the kernel
// does not apply the default action of a signal to process 1. Without the handler,
// `docker stop` would wait 10 seconds and then kill it.
#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

#define PORT 8080
#define ROOT "/www"
#define TEXT "text/plain; charset=utf-8"

static void stop(int sig) {
  (void)sig;
  _exit(0);
}

static const char *type_of(const char *path) {
  const char *dot = strrchr(path, '.');
  if (!dot) return TEXT;
  if (!strcmp(dot, ".html")) return "text/html; charset=utf-8";
  if (!strcmp(dot, ".js")) return "text/javascript; charset=utf-8";
  if (!strcmp(dot, ".css")) return "text/css; charset=utf-8";
  if (!strcmp(dot, ".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

static void send_all(int fd, const char *data, size_t n) {
  while (n > 0) {
    ssize_t sent = write(fd, data, n);
    if (sent <= 0) return;
    data += sent;
    n -= (size_t)sent;
  }
}

static void answer(int fd, const char *status, const char *type, const char *body, size_t n, int head) {
  char header[256];
  int len = snprintf(header, sizeof header,
                     "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
                     status, type, n);
  send_all(fd, header, (size_t)len);
  if (!head) send_all(fd, body, n);
}

static void serve(int fd) {
  static char body[512 * 1024];
  char request[2048];
  size_t got = 0;
  request[0] = 0;
  while (got < sizeof request - 1) {
    ssize_t r = read(fd, request + got, sizeof request - 1 - got);
    if (r <= 0) break;
    got += (size_t)r;
    request[got] = 0;
    if (strstr(request, "\r\n\r\n")) break;
  }
  int head = !strncmp(request, "HEAD ", 5);
  if (strncmp(request, "GET ", 4) && !head) {
    answer(fd, "405 Method Not Allowed", TEXT, "only GET and HEAD\n", 18, 0);
    return;
  }
  char *path = request + (head ? 5 : 4);
  char *end = strpbrk(path, " ?\r\n");
  if (!end || path[0] != '/' || end - path > 200) {
    answer(fd, "400 Bad Request", TEXT, "bad request\n", 12, head);
    return;
  }
  *end = 0;
  if (!strcmp(path, "/health")) {
    answer(fd, "200 OK", TEXT, "ok\n", 3, head);
    return;
  }
  if (strstr(path, "..")) { // never leave /www
    answer(fd, "400 Bad Request", TEXT, "bad request\n", 12, head);
    return;
  }
  char file[256];
  snprintf(file, sizeof file, "%s%s", ROOT, !strcmp(path, "/") ? "/index.html" : path);
  struct stat info;
  int f = open(file, O_RDONLY);
  if (f < 0 || fstat(f, &info) || !S_ISREG(info.st_mode) || (size_t)info.st_size > sizeof body) {
    if (f >= 0) close(f);
    answer(fd, "404 Not Found", TEXT, "not found\n", 10, head);
    return;
  }
  size_t size = 0;
  for (;;) {
    ssize_t r = read(f, body + size, sizeof body - size);
    if (r <= 0) break;
    size += (size_t)r;
  }
  close(f);
  answer(fd, "200 OK", type_of(file), body, size, head);
}

static int healthy(void) {
  struct sockaddr_in to = {.sin_family = AF_INET, .sin_port = htons(PORT), .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
  char reply[64] = {0};
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0 || connect(fd, (struct sockaddr *)&to, sizeof to)) return 1;
  send_all(fd, "GET /health HTTP/1.0\r\n\r\n", 24);
  if (read(fd, reply, sizeof reply - 1) <= 0) return 1;
  return strstr(reply, " 200 ") ? 0 : 1;
}

int main(int argc, char **argv) {
  if (argc > 1 && !strcmp(argv[1], "--health")) return healthy();
  signal(SIGTERM, stop);
  signal(SIGINT, stop);
  signal(SIGPIPE, SIG_IGN);
  int one = 1;
  struct sockaddr_in at = {.sin_family = AF_INET, .sin_port = htons(PORT), .sin_addr.s_addr = htonl(INADDR_ANY)};
  int listener = socket(AF_INET, SOCK_STREAM, 0);
  setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  if (listener < 0 || bind(listener, (struct sockaddr *)&at, sizeof at) || listen(listener, 16)) {
    perror("listen on 8080");
    return 1;
  }
  for (;;) {
    int fd = accept(listener, NULL, NULL);
    if (fd < 0) continue;
    // One visitor at a time. A visitor who sends nothing is dropped after 3 seconds.
    struct timeval limit = {.tv_sec = 3};
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, sizeof limit);
    setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, sizeof limit);
    serve(fd);
    close(fd);
  }
}
