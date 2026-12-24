import sys
import threading
from pathlib import Path
from types import SimpleNamespace

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main
from rate_limit import RateLimitRule, SlidingWindowRateLimiter, enforce_rate_limit


class _FakeClock:
    def __init__(self, start: float = 100.0):
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def test_sliding_window_and_expiry():
    clock = _FakeClock()
    limiter = SlidingWindowRateLimiter(clock=clock)
    rule = RateLimitRule(name="test", max_requests=3, window_seconds=60.0)

    for _ in range(3):
        allowed, retry_after = limiter.check("user:a", rule)
        assert allowed is True and retry_after == 0

    allowed, retry_after = limiter.check("user:a", rule)
    assert allowed is False
    assert 1 <= retry_after <= 60

    # Advance past window -> allowed again
    clock.advance(61.0)
    allowed, retry_after = limiter.check("user:a", rule)
    assert allowed is True and retry_after == 0


def test_user_isolation_and_ip_fallback():
    clock = _FakeClock()
    limiter = SlidingWindowRateLimiter(clock=clock)
    user_a = {"id": "user-a"}
    user_b = {"id": "user-b"}

    # Exhaust User A's document_upload limit (10/min)
    for _ in range(10):
        enforce_rate_limit(rule_name="document_upload", user=user_a, limiter=limiter)

    try:
        enforce_rate_limit(rule_name="document_upload", user=user_a, limiter=limiter)
        raise AssertionError("Expected 429 for User A")
    except HTTPException as err:
        assert err.status_code == 429
        assert "Retry-After" in err.headers
        assert int(err.headers["Retry-After"]) >= 1

    # User B must NOT be blocked by User A
    enforce_rate_limit(rule_name="document_upload", user=user_b, limiter=limiter)

    # IP fallback when unauthenticated
    req = SimpleNamespace(client=SimpleNamespace(host="198.51.100.7"))
    enforce_rate_limit(rule_name="chat", user=None, request=req, limiter=limiter)


def test_bounded_state_cleanup():
    clock = _FakeClock()
    limiter = SlidingWindowRateLimiter(max_tracked_keys=16, clock=clock)
    rule = RateLimitRule(name="chat", max_requests=5, window_seconds=60.0)

    for i in range(40):
        limiter.check(f"user:{i}", rule)
        assert limiter.tracked_key_count() <= 16


def test_concurrent_requests():
    limiter = SlidingWindowRateLimiter()
    rule = RateLimitRule(name="conc", max_requests=10, window_seconds=60.0)
    results = []
    lock = threading.Lock()

    def worker():
        allowed, _ = limiter.check("user:shared", rule)
        with lock:
            results.append(allowed)

    threads = [threading.Thread(target=worker) for _ in range(25)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert results.count(True) == 10
    assert results.count(False) == 15


def test_cors_and_health():
    assert main._parse_cors_origins(None) == ["http://localhost:5173"]
    assert main._parse_cors_origins(
        " https://app.example.com/ , http://localhost:5173, https://app.example.com "
    ) == [
        "https://app.example.com",
        "http://localhost:5173",
    ]
    assert main._parse_cors_origins("http://127.0.0.1:3000/") == ["http://127.0.0.1:3000"]

    invalid_origins = [
        "*",
        "http://localhost:5173, *",
        "https://*.example.com",
        "https://app.example.com/subpath",
        "https://user:pass@app.example.com",
        "https://user@app.example.com",
        "https://app.example.com?foo=bar",
        "https://app.example.com#section",
        "https://",
        "http://:8000",
        "https://app.example.com:99999",
        "https://app.example.com:abc",
        "ftp://app.example.com",
        "example.com",
        " , , ",
    ]
    for bad in invalid_origins:
        try:
            main._parse_cors_origins(bad)
            raise AssertionError(f"Expected RuntimeError for {bad!r}")
        except RuntimeError:
            pass

    health = main.health_check()
    assert health == {"status": "ok", "service": "nexus-ai-backend"}


def test_endpoint_rate_limit_coverage():
    src = (Path(__file__).resolve().parent / "main.py").read_text(encoding="utf-8")
    assert 'enforce_rate_limit(rule_name="chat"' in src
    assert 'enforce_rate_limit(rule_name="media_upload"' in src
    assert 'enforce_rate_limit(rule_name="document_upload"' in src
    assert 'enforce_rate_limit(rule_name="audio_transcribe"' in src
    assert src.count('enforce_rate_limit(rule_name="chat"') == 2  # /chat and /chat/stream


if __name__ == "__main__":
    test_sliding_window_and_expiry()
    test_user_isolation_and_ip_fallback()
    test_bounded_state_cleanup()
    test_concurrent_requests()
    test_cors_and_health()
    test_endpoint_rate_limit_coverage()
    print("ALL_RATE_LIMIT_AND_CONFIG_TESTS_PASSED (6/6 groups)")
