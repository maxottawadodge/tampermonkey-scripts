const PBKDF2_ITERATIONS = 100000; // Workers' maximum for PBKDF2
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = 'session';
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;
const MAX_FAILED_LOGINS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const encoder = new TextEncoder();

function toBase64(bytes) {
    return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

function fromBase64(text) {
    return Uint8Array.from(atob(text), char => char.charCodeAt(0));
}

function toHex(bytes) {
    return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function derive(password, salt, iterations) {
    const key = await crypto.subtle.importKey(
        'raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']
    );
    return crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256
    );
}

export async function hashPassword(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derive(password, salt, PBKDF2_ITERATIONS);
    return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let difference = 0;
    for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
    return difference === 0;
}

export async function verifyPassword(password, stored) {
    const [scheme, iterations, salt, expected] = stored.split('$');
    if (scheme !== 'pbkdf2') return false;
    const actual = await derive(password, fromBase64(salt), Number(iterations));
    return timingSafeEqual(new Uint8Array(actual), fromBase64(expected));
}

// Used so a login for an unknown email costs the same as one for a real account.
let dummyHashPromise;
function getDummyHash() {
    dummyHashPromise ??= hashPassword('dummy-password-for-timing');
    return dummyHashPromise;
}

async function hashToken(token) {
    return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
}

function json(body, status = 200, headers = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }
    });
}

function parseCookies(request) {
    const cookies = {};
    for (const part of (request.headers.get('Cookie') || '').split(';')) {
        const index = part.indexOf('=');
        if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    }
    return cookies;
}

function sessionCookie(value, maxAgeSeconds, request) {
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
    return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure}`;
}

async function createSession(env, userId, request) {
    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = toHex(tokenBytes);
    const now = Date.now();
    await env.DB.prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ).bind(await hashToken(token), userId, now, now + SESSION_TTL_MS).run();
    return sessionCookie(token, SESSION_TTL_MS / 1000, request);
}

export async function getSessionUser(request, env) {
    const token = parseCookies(request)[SESSION_COOKIE];
    if (!token) return null;
    return env.DB.prepare(
        `SELECT users.id, users.email FROM sessions
         JOIN users ON users.id = sessions.user_id
         WHERE sessions.token_hash = ? AND sessions.expires_at > ?`
    ).bind(await hashToken(token), Date.now()).first();
}

async function readCredentials(request) {
    try {
        const body = await request.json();
        return body && typeof body === 'object' ? body : null;
    } catch {
        return null;
    }
}

async function signup(request, env) {
    const body = await readCredentials(request);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const { password, confirmPassword } = body || {};

    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
        return json({ error: 'Enter a valid email address.' }, 400);
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, 400);
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
        return json({ error: 'Password is too long.' }, 400);
    }
    if (password !== confirmPassword) {
        return json({ error: 'Passwords do not match.' }, 400);
    }

    let userId;
    try {
        const result = await env.DB.prepare(
            'INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)'
        ).bind(email, await hashPassword(password), Date.now()).run();
        userId = result.meta.last_row_id;
    } catch (error) {
        if (String(error.message).includes('UNIQUE')) {
            return json({ error: 'An account with that email already exists.' }, 409);
        }
        throw error;
    }

    return json({ email }, 201, { 'Set-Cookie': await createSession(env, userId, request) });
}

async function login(request, env) {
    const body = await readCredentials(request);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!email || !password || password.length > MAX_PASSWORD_LENGTH) {
        return json({ error: 'Enter your email and password.' }, 400);
    }

    const now = Date.now();
    const recent = await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM login_attempts WHERE email = ? AND attempted_at > ?'
    ).bind(email, now - LOGIN_WINDOW_MS).first();
    if (recent.count >= MAX_FAILED_LOGINS) {
        return json({ error: 'Too many failed attempts. Try again in 15 minutes.' }, 429);
    }

    const user = await env.DB.prepare(
        'SELECT id, email, password_hash FROM users WHERE email = ?'
    ).bind(email).first();
    const valid = await verifyPassword(password, user ? user.password_hash : await getDummyHash());

    if (!user || !valid) {
        await env.DB.prepare('INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)')
            .bind(email, now).run();
        return json({ error: 'Incorrect email or password.' }, 401);
    }

    await env.DB.batch([
        env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email),
        env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now)
    ]);
    return json({ email: user.email }, 200, { 'Set-Cookie': await createSession(env, user.id, request) });
}

async function logout(request, env) {
    const token = parseCookies(request)[SESSION_COOKIE];
    if (token) {
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?')
            .bind(await hashToken(token)).run();
    }
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0, request) });
}

async function me(request, env) {
    const user = await getSessionUser(request, env);
    return user ? json({ email: user.email }) : json({ error: 'Not signed in.' }, 401);
}

// State-changing requests must come from this site, not another origin.
function isSameOrigin(request) {
    const origin = request.headers.get('Origin');
    return !origin || origin === new URL(request.url).origin;
}

const routes = {
    'POST /api/signup': signup,
    'POST /api/login': login,
    'POST /api/logout': logout,
    'GET /api/me': me
};

export default {
    async fetch(request, env) {
        const { pathname } = new URL(request.url);
        if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);

        const handler = routes[`${request.method} ${pathname}`];
        if (!handler) return json({ error: 'Not found.' }, 404);
        if (request.method !== 'GET' && !isSameOrigin(request)) {
            return json({ error: 'Cross-origin request blocked.' }, 403);
        }
        try {
            return await handler(request, env);
        } catch (error) {
            console.error('Request failed', error);
            return json({ error: 'Something went wrong.' }, 500);
        }
    }
};
