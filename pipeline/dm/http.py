"""Polite cached HTTP fetch.

Every request sends config.USER_AGENT. Calls to the same host are spaced at
least `min_interval` seconds apart. 429, 5xx, network errors and timeouts
are retried with exponential backoff. `fetch` gzip-caches small bodies under CACHE_DIR/raw. `fetch_to_file` streams
large files to CACHE_DIR/raw as they are, through a temp file and a rename, so
a killed download never leaves a partial file. `head_ok` probes whether a file
exists.
"""

from __future__ import annotations

import gzip
import http.client
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from pathlib import Path

from dm import config

RETRIES = 3
BACKOFF_BASE = 1.0  # seconds; attempt n waits BACKOFF_BASE * 2**n
TIMEOUT = 60  # seconds per request

CHUNK = 1 << 20  # bytes per read when streaming to disk

_last_done: dict[str, float] = {}


def _cache_path(cache_key: str) -> Path:
    return config.CACHE_DIR / "raw" / cache_key


def _read_cache(cache_key: str, max_age_days: float | None) -> bytes | None:
    path = _cache_path(cache_key)
    if not path.is_file():
        return None
    if max_age_days is not None:
        age_days = (time.time() - path.stat().st_mtime) / 86_400
        if age_days > max_age_days:
            return None
    try:
        return gzip.decompress(path.read_bytes())
    except (gzip.BadGzipFile, EOFError, OSError, zlib.error):
        return None  # corrupt or truncated: treat as a miss and refetch


def _write_cache(cache_key: str, body: bytes) -> None:
    path = _cache_path(cache_key)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(gzip.compress(body))
    os.replace(tmp, path)


def _wait_for_host(host: str, min_interval: float) -> None:
    last = _last_done.get(host)
    if last is not None:
        remaining = last + min_interval - time.monotonic()
        if remaining > 0:
            time.sleep(remaining)


def _retry_wait(host: str, attempt: int) -> None:
    """Sleep before retry number `attempt` (0 based) and note the host time."""
    _last_done[host] = time.monotonic()
    time.sleep(BACKOFF_BASE * 2**attempt)


def _retryable_http(err: urllib.error.HTTPError) -> bool:
    return err.code == 429 or 500 <= err.code < 600


_NETWORK_ERRORS = (
    urllib.error.URLError,
    TimeoutError,
    ConnectionError,
    http.client.IncompleteRead,
)


def _request(url: str, method: str | None = None, **kw) -> urllib.request.Request:
    return urllib.request.Request(
        url, method=method, headers={"User-Agent": config.USER_AGENT}, **kw
    )


def fetch_to_file(
    url: str,
    cache_key: str,
    refresh: bool = False,
    min_interval: float = 0.2,
) -> Path:
    """Stream `url` to CACHE_DIR/raw/<cache_key> and return the path.

    The body is written in chunks to a temp file and renamed into place only
    when the whole body arrived, so a killed or short download never leaves a
    partial file. An existing file is used as is unless `refresh` is True.
    """
    path = _cache_path(cache_key)
    if path.is_file() and not refresh:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    host = urllib.parse.urlsplit(url).netloc

    attempt = 0
    try:
        while True:
            _wait_for_host(host, min_interval)
            try:
                with urllib.request.urlopen(_request(url), timeout=TIMEOUT) as response:
                    expected = response.headers.get("Content-Length")
                    written = 0
                    with open(tmp, "wb") as out:
                        while chunk := response.read(CHUNK):
                            out.write(chunk)
                            written += len(chunk)
                    if expected is not None and written != int(expected):
                        raise http.client.IncompleteRead(b"", int(expected) - written)
                _last_done[host] = time.monotonic()
                break
            except urllib.error.HTTPError as err:
                err.close()
                if not _retryable_http(err) or attempt >= RETRIES:
                    _last_done[host] = time.monotonic()
                    raise
            except _NETWORK_ERRORS:
                if attempt >= RETRIES:
                    _last_done[host] = time.monotonic()
                    raise
            _retry_wait(host, attempt)
            attempt += 1
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return path


def head_ok(url: str, min_interval: float = 0.2) -> bool:
    """True if a HEAD request succeeds, False on 404."""
    return head_size(url, min_interval) is not None


def head_size(url: str, min_interval: float = 0.2) -> int | None:
    """Content-Length from a HEAD request, None on 404, -1 when no length is sent.

    429, 5xx and network errors are retried. Any other failure, or a retryable
    one that outlasts the retries, is raised.
    """
    host = urllib.parse.urlsplit(url).netloc
    attempt = 0
    while True:
        _wait_for_host(host, min_interval)
        try:
            with urllib.request.urlopen(_request(url, "HEAD"), timeout=TIMEOUT) as response:
                length = response.headers.get("Content-Length")
            _last_done[host] = time.monotonic()
            return int(length) if length is not None else -1
        except urllib.error.HTTPError as err:
            err.close()
            if err.code == 404:
                _last_done[host] = time.monotonic()
                return None
            if not _retryable_http(err) or attempt >= RETRIES:
                _last_done[host] = time.monotonic()
                raise
        except _NETWORK_ERRORS:
            if attempt >= RETRIES:
                _last_done[host] = time.monotonic()
                raise
        _retry_wait(host, attempt)
        attempt += 1


def fetch(
    url: str,
    cache_key: str | None = None,
    max_age_days: float | None = None,
    min_interval: float = 0.2,
    data: bytes | None = None,
    headers: dict[str, str] | None = None,
) -> bytes:
    """Return the body at `url`, using the cache when a fresh copy exists.

    Passing `data` makes the request a POST. `headers` are added to the
    request; the User-Agent from config always wins.
    """
    if cache_key is not None:
        cached = _read_cache(cache_key, max_age_days)
        if cached is not None:
            return cached

    host = urllib.parse.urlsplit(url).netloc
    request = urllib.request.Request(
        url,
        data=data,
        headers={**(headers or {}), "User-Agent": config.USER_AGENT},
    )

    attempt = 0
    while True:
        _wait_for_host(host, min_interval)
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
                body = response.read()
            _last_done[host] = time.monotonic()
            break
        except urllib.error.HTTPError as err:
            _last_done[host] = time.monotonic()
            err.close()
            retryable = err.code == 429 or 500 <= err.code < 600
            if not retryable or attempt >= RETRIES:
                raise
        except (urllib.error.URLError, TimeoutError):
            _last_done[host] = time.monotonic()
            if attempt >= RETRIES:
                raise
        time.sleep(BACKOFF_BASE * 2**attempt)
        attempt += 1

    if cache_key is not None:
        _write_cache(cache_key, body)
    return body
