import gzip
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import urllib.error
import zlib
from pathlib import Path

import pytest

from dm import config, http

UA = "CRE-data-research-script research@example.org"
BIG = bytes(range(256)) * 20_000  # about 5 MB, many read chunks


class _State:
    def __init__(self):
        self.user_agents = []
        self.arrivals = []
        self.flaky_failures_left = 0
        self.posts = []
        self.heads = []


def _make_server(state):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            state.user_agents.append(self.headers.get("User-Agent"))
            state.arrivals.append(time.monotonic())
            if self.path == "/missing":
                self.send_response(404)
                self.end_headers()
                return
            if self.path == "/flaky" and state.flaky_failures_left > 0:
                state.flaky_failures_left -= 1
                self.send_response(503)
                self.end_headers()
                return
            if self.path == "/big":
                self.send_response(200)
                self.send_header("Content-Length", str(len(BIG)))
                self.end_headers()
                self.wfile.write(BIG)
                return
            if self.path == "/cut":
                # Promise 1000 bytes, send 10, then hang up.
                self.send_response(200)
                self.send_header("Content-Length", "1000")
                self.end_headers()
                self.wfile.write(b"0123456789")
                self.wfile.flush()
                self.close_connection = True
                return
            body = b"hello commuters"
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_HEAD(self):
            state.user_agents.append(self.headers.get("User-Agent"))
            state.heads.append(self.path)
            if self.path == "/missing":
                code = 404
            elif self.path == "/flaky" and state.flaky_failures_left > 0:
                state.flaky_failures_left -= 1
                code = 503
            else:
                code = 200
            self.send_response(code)
            self.send_header("Content-Length", "12345" if self.path == "/sized" else "0")
            self.end_headers()

        def do_POST(self):
            state.user_agents.append(self.headers.get("User-Agent"))
            length = int(self.headers.get("Content-Length", 0))
            state.posts.append(
                (self.headers.get("Content-Type"), self.rfile.read(length))
            )
            body = b"posted"
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


@pytest.fixture
def server_state(tmp_path, monkeypatch):
    state = _State()
    server = _make_server(state)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "cache")
    monkeypatch.setattr(http, "BACKOFF_BASE", 0.01)
    base = f"http://127.0.0.1:{server.server_address[1]}"
    state.base = base
    yield state
    server.shutdown()
    server.server_close()


def test_sends_user_agent(server_state):
    assert config.USER_AGENT == UA
    http.fetch(server_state.base + "/ok")
    assert server_state.user_agents == [UA]


def test_cache_hit_skips_network(server_state):
    url = server_state.base + "/ok"
    first = http.fetch(url, cache_key="sample/ok.txt")
    second = http.fetch(url, cache_key="sample/ok.txt")
    assert first == second == b"hello commuters"
    assert len(server_state.user_agents) == 1
    cached = config.CACHE_DIR / "raw" / "sample" / "ok.txt"
    assert gzip.decompress(cached.read_bytes()) == b"hello commuters"


def test_retries_then_succeeds_on_503(server_state):
    server_state.flaky_failures_left = 2
    body = http.fetch(server_state.base + "/flaky")
    assert body == b"hello commuters"
    assert len(server_state.user_agents) == 3


def test_min_interval_spacing(server_state):
    http.fetch(server_state.base + "/ok", min_interval=0.2)
    http.fetch(server_state.base + "/ok", min_interval=0.2)
    gap = server_state.arrivals[1] - server_state.arrivals[0]
    assert gap >= 0.2


def test_config_values():
    assert config.CACHE_DIR.parts[-3:] == ("Library", "Caches", "daytime-magnet")
    assert config.SITE_DATA == Path(__file__).resolve().parents[2] / "site" / "data"
    assert config.FIRST_YEAR == 2010
    assert config.LODES_BASE == "https://lehd.ces.census.gov/data/lodes/LODES8"
    assert len(config.STATES) == 51
    assert len(set(config.STATES)) == 51
    assert "dc" in config.STATES and "pr" not in config.STATES
    assert all(s == s.lower() and len(s) == 2 for s in config.STATES)
    assert config.MISSING["ak"].start == 2017 and 2016 not in config.MISSING["ak"]
    assert config.MISSING["mi"].start == 2022 and 2021 not in config.MISSING["mi"]
    assert 2024 in config.MISSING["ak"] and 2024 in config.MISSING["mi"]
    assert config.MISSING["ma"] == range(2010, 2011)  # ruling 15: a stub file, 4 rows
    assert config.STUB_BYTES == 10_000
    assert config.CHANGE_CUTS == (-15, -5, 5, 15)
    assert config.OUTSIDE_CUTS == (30, 45, 60, 75)
    assert config.SMALL_POP == 10_000
    assert config.MIN_FLOW == 10
    assert config.TOP_FLOWS == 15
    assert config.MS_FLAG == 0.02


def test_404_not_retried(server_state):
    with pytest.raises(urllib.error.HTTPError) as info:
        http.fetch(server_state.base + "/missing")
    assert info.value.code == 404
    assert len(server_state.user_agents) == 1


def test_retry_exhaustion(server_state):
    server_state.flaky_failures_left = 1000
    with pytest.raises(urllib.error.HTTPError) as info:
        http.fetch(server_state.base + "/flaky")
    assert info.value.code == 503
    assert len(server_state.user_agents) == 4


def test_corrupt_cache_refetches(server_state):
    url = server_state.base + "/ok"
    damaged = bytearray(gzip.compress(b"x" * 1000))  # valid header
    damaged[10] ^= 0x01  # first deflate byte: damages the stream itself
    with pytest.raises(zlib.error):
        gzip.decompress(bytes(damaged))  # precondition: zlib.error, not CRC
    payloads = [
        b"not gzip at all",
        gzip.compress(b"hello commuters")[:-6],  # truncated gzip
        bytes(damaged),
    ]
    for payload in payloads:
        cached = config.CACHE_DIR / "raw" / "sample" / "corrupt.txt"
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_bytes(payload)
        before = len(server_state.user_agents)
        assert http.fetch(url, cache_key="sample/corrupt.txt") == b"hello commuters"
        assert len(server_state.user_agents) == before + 1


def test_post_sends_body_and_headers(server_state):
    body = http.fetch(
        server_state.base + "/post",
        data=b'{"a": 1}',
        headers={"Content-Type": "application/json"},
    )
    assert body == b"posted"
    assert server_state.posts == [("application/json", b'{"a": 1}')]
    assert server_state.user_agents == [UA]


def test_fetch_to_file_streams(server_state):
    url = server_state.base + "/big"
    path = http.fetch_to_file(url, cache_key="lodes/big.bin")
    assert path == config.CACHE_DIR / "raw" / "lodes" / "big.bin"
    assert path.read_bytes() == BIG
    assert server_state.user_agents == [UA]
    assert not list(path.parent.glob("*.tmp"))
    again = http.fetch_to_file(url, cache_key="lodes/big.bin")
    assert again == path
    assert len(server_state.user_agents) == 1  # second call used the cache


def test_fetch_to_file_does_not_hold_body_in_memory(server_state, monkeypatch):
    # fetch_to_file must never call response.read() with no size.
    import urllib.request

    sizes = []
    real_urlopen = urllib.request.urlopen

    class Spy:
        def __init__(self, response):
            self._r = response

        def read(self, n=-1):
            sizes.append(n)
            return self._r.read(n)

        def __enter__(self):
            return self

        def __exit__(self, *a):
            self._r.close()

        def __getattr__(self, name):
            return getattr(self._r, name)

    monkeypatch.setattr(
        urllib.request, "urlopen", lambda *a, **k: Spy(real_urlopen(*a, **k))
    )
    http.fetch_to_file(server_state.base + "/big", cache_key="lodes/spy.bin")
    assert sizes and all(n is not None and n > 0 for n in sizes)
    assert len(sizes) > 1


def test_fetch_to_file_killed_download_leaves_no_file(server_state):
    with pytest.raises(Exception):
        http.fetch_to_file(server_state.base + "/cut", cache_key="lodes/cut.bin")
    target = config.CACHE_DIR / "raw" / "lodes" / "cut.bin"
    assert not target.exists()
    assert not list(target.parent.glob("*.tmp"))


def test_fetch_to_file_replaces_nothing_on_failure(server_state):
    target = config.CACHE_DIR / "raw" / "lodes" / "keep.bin"
    target.parent.mkdir(parents=True)
    target.write_bytes(b"good")
    with pytest.raises(urllib.error.HTTPError):
        http.fetch_to_file(
            server_state.base + "/missing", cache_key="lodes/keep.bin", refresh=True
        )
    assert target.read_bytes() == b"good"


def test_fetch_to_file_retries_503(server_state):
    server_state.flaky_failures_left = 2
    path = http.fetch_to_file(server_state.base + "/flaky", cache_key="lodes/f.bin")
    assert path.read_bytes() == b"hello commuters"


def test_head_ok_true_and_user_agent(server_state):
    assert http.head_ok(server_state.base + "/ok") is True
    assert server_state.user_agents == [UA]
    assert server_state.heads == ["/ok"]


def test_head_ok_false_on_404(server_state):
    assert http.head_ok(server_state.base + "/missing") is False
    assert server_state.heads == ["/missing"]  # not retried


def test_head_ok_retries_then_true(server_state):
    server_state.flaky_failures_left = 2
    assert http.head_ok(server_state.base + "/flaky") is True
    assert len(server_state.heads) == 3


def test_head_ok_raises_after_retries(server_state):
    server_state.flaky_failures_left = 1000
    with pytest.raises(urllib.error.HTTPError) as info:
        http.head_ok(server_state.base + "/flaky")
    assert info.value.code == 503
    assert len(server_state.heads) == 4


def test_head_size(server_state):
    assert http.head_size(server_state.base + "/sized") == 12345
    assert http.head_size(server_state.base + "/ok") == 0
    assert http.head_size(server_state.base + "/missing") is None
