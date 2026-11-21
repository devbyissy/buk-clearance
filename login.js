const messageBox = document.getElementById('message');
const loginBtn = document.getElementById('login-btn');
const resendRow = document.getElementById('resend-row');

function showMessage(text, type) {
    messageBox.textContent = text;
    messageBox.className = 'message ' + type;
}

// Show or hide the password
document.getElementById('pw-toggle').addEventListener('click', () => {
    const input = document.getElementById('password');
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    document.getElementById('pw-toggle').textContent = isHidden ? 'HIDE' : 'SHOW';
});

// Find out whether this person is an admin, staff member or student
async function findRole(userId) {
    const tables = [['admins', 'admin'], ['staff', 'staff'], ['students', 'student']];
    for (const [table, role] of tables) {
        const { data, error } = await supabaseClient
            .from(table)
            .select('id')
            .eq('id', userId)
            .maybeSingle();
        if (error) throw error;
        if (data) return role;
    }
    return null;
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    messageBox.className = 'message';
    resendRow.style.display = 'none';
    loginBtn.disabled = true;
    loginBtn.textContent = 'Logging in...';

    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) {
            if (error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message)) {
                showMessage('Please verify your email first. Open the link we sent when you registered, or send it again below.', 'err');
                resendRow.style.display = 'block';
            } else {
                showMessage('Email or password is not correct.', 'err');
            }
            return;
        }

        const role = await findRole(data.user.id);
        if (!role) {
            await supabaseClient.auth.signOut();
            showMessage('Your account has no role yet. Please contact the administrator.', 'err');
            return;
        }

        if (role === 'student') {
            window.location.href = 'student-dashboard.html';
            return;
        }
        if (role === 'staff') {
            window.location.href = 'staff-dashboard.html';
            return;
        }
        if (role === 'admin') {
            window.location.href = 'admin-dashboard.html';
            return;
        }

        showMessage('Login successful. You are signed in as: ' + role, 'ok');
    } catch (err) {
        showMessage('Something went wrong: ' + err.message, 'err');
    } finally {
        loginBtn.disabled = false;
        loginBtn.textContent = 'Log in';
    }
});

// Send the verification email again
document.getElementById('resend-btn').addEventListener('click', async () => {
    const email = document.getElementById('email').value.trim();
    if (!email) {
        showMessage('Type your email address above first.', 'err');
        return;
    }
    const { error } = await supabaseClient.auth.resend({
        type: 'signup',
        email: email,
        options: { emailRedirectTo: new URL('index.html', window.location.href).href }
    });
    if (error) {
        showMessage('Could not send the email: ' + error.message, 'err');
    } else {
        showMessage('A new verification email has been sent. Check your inbox and your spam folder.', 'ok');
    }
});

// Messages after registering, and after clicking the link in the verification email
const pageParams = new URLSearchParams(window.location.search);
const linkParams = new URLSearchParams(window.location.hash.substring(1));

if (pageParams.get('registered') === '1') {
    showMessage('Account created. Please log in.', 'ok');
} else if (pageParams.get('registered') === 'verify') {
    showMessage('Account created. We sent a verification link to your email. Click it, then log in. Check your spam folder too.', 'ok');
}

if (linkParams.get('error_code') === 'otp_expired' || linkParams.get('error')) {
    showMessage('That verification link has expired or was already used. Type your email and password and log in, and we can send you a new one.', 'err');
    resendRow.style.display = 'block';
} else if (linkParams.get('type') === 'signup') {
    showMessage('Your email is verified. Please log in.', 'ok');
}