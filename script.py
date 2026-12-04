import http.server
import socketserver
import webbrowser
import os
import threading

PORT = 8080

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

def start_server():
    os.chdir(os.path.dirname(os.path.abspath(__file__)) or '.')
    for port in range(PORT, PORT + 20):
        try:
            with socketserver.TCPServer(("", port), QuietHandler) as httpd:
                url = f"http://localhost:{port}/index.html"
                print(f"Hippo запущена: {url}")
                threading.Timer(0.4, lambda: webbrowser.open(url)).start()
                httpd.serve_forever()
                break
        except OSError:
            continue

if __name__ == "__main__":
    start_server()
