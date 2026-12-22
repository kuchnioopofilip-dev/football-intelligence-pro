"""Small single-account authentication layer for the private FI PRO app."""
import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import OrderedDict
from http.cookies import SimpleCookie, CookieError

COOKIE = '__Host-fi_session'
SESSION_TTL = 12 * 60 * 60
MAX_SESSIONS = 256
ATTEMPT_WINDOW = 60
ATTEMPT_LIMIT = 8

class AuthStore:
    def __init__(self):
        self.lock = threading.Lock()
        self.sessions = OrderedDict()
        self.attempts = OrderedDict()

    def allowed(self, address):
        now = time.monotonic()
        with self.lock:
            attempts = self.attempts.get(address, [])
            attempts = [t for t in attempts if now - t < ATTEMPT_WINDOW]
            if len(attempts) >= ATTEMPT_LIMIT:
                return False
            attempts.append(now)
            self.attempts[address] = attempts
            self.attempts.move_to_end(address)
            while len(self.attempts) > 2048:
                self.attempts.popitem(last=False)
            return True

    def clear_attempts(self, address):
        with self.lock:
            self.attempts.pop(address, None)

    @staticmethod
    def digest(token):
        return hashlib.sha256(token.encode('ascii')).digest()

    def issue(self, password):
        token = secrets.token_urlsafe(32)
        # Bind every session to the currently configured password without
        # including password information in the opaque browser token.
        binding = hashlib.sha256(password.encode('utf-8')).digest()
        now = time.monotonic()
        with self.lock:
            for key, (expiry, _) in list(self.sessions.items()):
                if expiry <= now:
                    self.sessions.pop(key, None)
            self.sessions[self.digest(token)] = (now + SESSION_TTL, binding)
            while len(self.sessions) > MAX_SESSIONS:
                self.sessions.popitem(last=False)
        return token

    def valid(self, cookie_header, password):
        if not password or not cookie_header or len(cookie_header) > 8192:
            return False
        jar = SimpleCookie()
        try:
            jar.load(cookie_header)
            token = jar[COOKIE].value
            if re.fullmatch(r'[A-Za-z0-9_-]{43}', token) is None:
                return False
        except (CookieError, KeyError, TypeError):
            return False
        key = self.digest(token)
        binding = hashlib.sha256(password.encode('utf-8')).digest()
        with self.lock:
            session = self.sessions.get(key)
            if session is None:
                return False
            expiry, original = session
            if expiry <= time.monotonic() or not hmac.compare_digest(original, binding):
                self.sessions.pop(key, None)
                return False
            return True

    @staticmethod
    def cookie(token):
        return f'{COOKIE}={token}; Path=/; Max-Age={SESSION_TTL}; Secure; HttpOnly; SameSite=Lax'

def matches(username, supplied, password):
    if not password or not isinstance(username, str) or not isinstance(supplied, str):
        return False
    valid_user = hmac.compare_digest(username.encode('utf-8'), b'filip')
    valid_password = hmac.compare_digest(supplied.encode('utf-8'), password.encode('utf-8'))
    return valid_user and valid_password
