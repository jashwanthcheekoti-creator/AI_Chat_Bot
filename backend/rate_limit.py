import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable

from fastapi import HTTPException, Request

DEFAULT_MAX_TRACKED_KEYS = 4096


@dataclass(frozen=True)
class RateLimitRule:
    name: str
    max_requests: int
    window_seconds: float


# Initial process-local per-user limits (single-worker in-memory).
# Replace the backing store with Redis/Valkey when scaling horizontally.
DEFAULT_RATE_LIMITS: dict[str, RateLimitRule] = {
    "chat": RateLimitRule(name="chat", max_requests=20, window_seconds=60.0),
    "media_upload": RateLimitRule(name="media_upload", max_requests=15, window_seconds=60.0),
    "document_upload": RateLimitRule(name="document_upload", max_requests=10, window_seconds=60.0),
    "audio_transcribe": RateLimitRule(name="audio_transcribe", max_requests=12, window_seconds=60.0),
}


class SlidingWindowRateLimiter:
    """
    Thread-safe, bounded in-memory sliding-window rate limiter.

    LIMITATION: State is process-local and NOT shared across multiple backend
    workers or server instances. Swap this class behind the same check()
    interface for Redis/Valkey when deploying multiple workers.
    """

    def __init__(
        self,
        *,
        max_tracked_keys: int = DEFAULT_MAX_TRACKED_KEYS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_tracked_keys = max(16, int(max_tracked_keys))
        self._clock = clock
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def _prune_bucket(self, bucket: deque[float], cutoff: float) -> None:
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _evict_if_needed(self, now: float, max_window: float) -> None:
        if len(self._buckets) < self._max_tracked_keys:
            return
        # First drop buckets that are completely empty/expired
        cutoff = now - max_window
        stale_keys = [
            key
            for key, bucket in self._buckets.items()
            if not bucket or bucket[-1] <= cutoff
        ]
        for key in stale_keys:
            self._buckets.pop(key, None)

        # If still at capacity, evict oldest-activity keys (bounded memory guarantee)
        if len(self._buckets) >= self._max_tracked_keys:
            overflow = len(self._buckets) - self._max_tracked_keys + 1
            ordered = sorted(
                self._buckets.items(),
                key=lambda item: item[1][-1] if item[1] else 0.0,
            )
            for key, _ in ordered[:overflow]:
                self._buckets.pop(key, None)

    def check(self, key: str, rule: RateLimitRule) -> tuple[bool, int]:
        """
        Record one attempt for `key` against `rule`.
        Returns (allowed, retry_after_seconds).
        """
        now = self._clock()
        cutoff = now - rule.window_seconds

        with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                self._evict_if_needed(now, rule.window_seconds)
                bucket = deque()
                self._buckets[key] = bucket
            else:
                self._prune_bucket(bucket, cutoff)

            if len(bucket) >= rule.max_requests:
                oldest = bucket[0]
                retry_after = max(1, math.ceil((oldest + rule.window_seconds) - now))
                return False, retry_after

            bucket.append(now)
            return True, 0

    def tracked_key_count(self) -> int:
        with self._lock:
            return len(self._buckets)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def enforce_rate_limit(
    *,
    rule_name: str,
    user: dict | None = None,
    request: Request | None = None,
    limiter: SlidingWindowRateLimiter | None = None,
) -> None:
    """
    Enforce rate limit keyed by verified user ID when authenticated,
    falling back to client IP only when no verified user is present.
    Never logs user IDs, IPs, or tokens.
    """
    rule = DEFAULT_RATE_LIMITS.get(rule_name)
    if rule is None:
        raise ValueError(f"Unknown rate limit rule: {rule_name}")

    user_id = user.get("id") if isinstance(user, dict) else None
    if isinstance(user_id, str) and user_id.strip():
        subject = f"user:{user_id.strip()}"
    elif request is not None and request.client and request.client.host:
        subject = f"ip:{request.client.host}"
    else:
        subject = "ip:unknown"

    active_limiter = limiter or rate_limiter
    allowed, retry_after = active_limiter.check(f"{rule.name}:{subject}", rule)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please wait before trying again.",
            headers={"Retry-After": str(retry_after)},
        )
