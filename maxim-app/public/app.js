const $ = id => document.getElementById(id);
let signupMode = false;

function setMode(signup) {
    signupMode = signup;
    $('auth-title').textContent = signup ? 'Sign up' : 'Log in';
    $('submit').textContent = signup ? 'Create account' : 'Log in';
    $('switch-text').textContent = signup ? 'Already have an account?' : 'No account?';
    $('switch').textContent = signup ? 'Log in' : 'Sign up';
    $('confirm-row').hidden = !signup;
    $('confirm').required = signup;
    $('password').autocomplete = signup ? 'new-password' : 'current-password';
    $('error').textContent = '';
}

function showHome(email) {
    $('auth').hidden = true;
    $('home').hidden = false;
    $('user-email').textContent = email;
}

function showAuth() {
    $('home').hidden = true;
    $('auth').hidden = false;
    $('auth-form').reset();
    setMode(false);
}

async function api(path, options) {
    const response = await fetch(path, {
        method: options ? 'POST' : 'GET',
        headers: options ? { 'Content-Type': 'application/json' } : undefined,
        body: options ? JSON.stringify(options) : undefined
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, data };
}

$('switch').addEventListener('click', () => setMode(!signupMode));

$('auth-form').addEventListener('submit', async event => {
    event.preventDefault();
    $('error').textContent = '';
    if (signupMode && $('password').value !== $('confirm').value) {
        $('error').textContent = 'Passwords do not match.';
        return;
    }
    $('submit').disabled = true;
    const payload = { email: $('email').value, password: $('password').value };
    if (signupMode) payload.confirmPassword = $('confirm').value;
    const { ok, data } = await api(signupMode ? '/api/signup' : '/api/login', payload);
    $('submit').disabled = false;
    if (ok) showHome(data.email);
    else $('error').textContent = data.error || 'Something went wrong.';
});

$('logout').addEventListener('click', async () => {
    await api('/api/logout', {});
    showAuth();
});

api('/api/me').then(({ ok, data }) => (ok ? showHome(data.email) : showAuth()));
