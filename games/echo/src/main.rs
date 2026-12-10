//! A web server for one small game, with the standard library only.
//! The three files of the game are compiled into the program, so the image holds one file.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;

const INDEX: &[u8] = include_bytes!("../www/index.html");
const SCRIPT: &[u8] = include_bytes!("../www/arcade.js");
const STYLE: &[u8] = include_bytes!("../www/arcade.css");
const TEXT: &str = "text/plain; charset=utf-8";

// Inside a container this program is process 1, and the kernel does not apply the default action
// of a signal to process 1. So SIGTERM gets a handler; without it `docker stop` waits 10 seconds.
extern "C" {
    fn signal(signum: i32, handler: extern "C" fn(i32)) -> usize;
    fn _exit(code: i32) -> !;
}

extern "C" fn stop(_: i32) {
    unsafe { _exit(0) }
}

fn respond(stream: &mut TcpStream, status: &str, kind: &str, body: &[u8], head: bool) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !head {
        let _ = stream.write_all(body);
    }
}

fn handle(mut stream: TcpStream) {
    let limit = Some(Duration::from_secs(3));
    let _ = stream.set_read_timeout(limit);
    let _ = stream.set_write_timeout(limit);
    let mut buffer = [0u8; 2048];
    let mut got = 0;
    while got < buffer.len() {
        match stream.read(&mut buffer[got..]) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                got += n;
                if buffer[..got].windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
        }
    }
    let text = String::from_utf8_lossy(&buffer[..got]);
    let mut words = text.split_whitespace();
    let method = words.next().unwrap_or("");
    let target = words.next().unwrap_or("");
    let head = method == "HEAD";
    if method != "GET" && !head {
        return respond(&mut stream, "405 Method Not Allowed", TEXT, b"only GET and HEAD\n", false);
    }
    match target.split('?').next().unwrap_or("") {
        "/" | "/index.html" => respond(&mut stream, "200 OK", "text/html; charset=utf-8", INDEX, head),
        "/arcade.js" => respond(&mut stream, "200 OK", "text/javascript; charset=utf-8", SCRIPT, head),
        "/arcade.css" => respond(&mut stream, "200 OK", "text/css; charset=utf-8", STYLE, head),
        "/health" => respond(&mut stream, "200 OK", TEXT, b"ok\n", head),
        _ => respond(&mut stream, "404 Not Found", TEXT, b"not found\n", head),
    }
}

/// `echo --health`: an image built FROM scratch has no shell and no curl, so the program asks itself.
fn healthy() -> bool {
    let Ok(mut stream) = TcpStream::connect("127.0.0.1:8080") else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut reply = String::new();
    stream.write_all(b"GET /health HTTP/1.0\r\n\r\n").is_ok() && stream.read_to_string(&mut reply).is_ok() && reply.contains(" 200 ")
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--health") {
        std::process::exit(if healthy() { 0 } else { 1 });
    }
    unsafe {
        signal(15, stop);
        signal(2, stop);
    }
    let listener = TcpListener::bind("0.0.0.0:8080").expect("port 8080");
    for stream in listener.incoming().flatten() {
        std::thread::spawn(move || handle(stream));
    }
}
