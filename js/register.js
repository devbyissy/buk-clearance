const messageBox = document.getElementById('message');
const registerBtn = document.getElementById('register-btn');

let suggestedDepartments = [];   // pairs of { faculty, department } offered while typing

function showMessage(text, type) {
    messageBox.textContent = text;
    messageBox.className = 'message ' + type;
}

function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Trim the ends and turn any run of spaces into one space
function tidy(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

// The same idea the database uses to compare names: tidy, then ignore capital letters
function keyOf(value) {
    return tidy(value).toLowerCase();
}

function setupToggle(buttonId, inputId) {
    const button = document.getElementById(buttonId);
    const input = document.getElementById(inputId);
    button.addEventListener('click', () => {
        const isHidden = input.type === 'password';
        input.type = isHidden ? 'text' : 'password';
        button.textContent = isHidden ? 'HIDE' : 'SHOW';
    });
}
setupToggle('pw-toggle', 'password');
setupToggle('pw-toggle-2', 'confirm-password');

// Suggestions while typing. Students can still type anything; the lists only help with spelling.
function fillDepartmentSuggestions() {
    const typedFaculty = keyOf(document.getElementById('faculty').value);
    const matching = typedFaculty
        ? suggestedDepartments.filter(d => keyOf(d.faculty) === typedFaculty)
        : [];
    const list = matching.length ? matching : suggestedDepartments;
    const seen = new Set();
    const names = [];
    list.forEach(d => {
        const key = keyOf(d.department);
        if (!seen.has(key)) {
            seen.add(key);
            names.push(d.department);
        }
    });
    document.getElementById('department-list').innerHTML =
        names.map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
}

async function loadSuggestions() {
    try {
        const { data, error } = await supabaseClient.rpc('name_suggestions');
        if (error || !data) return;   // suggestions are optional, so a problem here never blocks registration
        document.getElementById('faculty-list').innerHTML =
            (data.faculties || []).map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
        suggestedDepartments = data.departments || [];
        fillDepartmentSuggestions();
    } catch (err) {
        // ignore: the boxes still work without suggestions
    }
}

document.getElementById('faculty').addEventListener('input', fillDepartmentSuggestions);

document.getElementById('register-form').addEventListener('submit', async (event) => {
    event.preventDefault();

    const matric = tidy(document.getElementById('matric').value).toUpperCase();
    const name = tidy(document.getElementById('name').value);
    const faculty = tidy(document.getElementById('faculty').value);
    const department = tidy(document.getElementById('department').value);
    const entryCategory = document.getElementById('entry-category').value;
    const graduatingLevel = Number(document.getElementById('graduating-level').value);
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    messageBox.className = 'message';

    if (!matric || !name) {
        showMessage('Please enter your matric number and your full name.', 'err');
        return;
    }
    if (!faculty || !department) {
        showMessage('Please type your faculty and your department.', 'err');
        return;
    }
    if (faculty.length > 100 || department.length > 100) {
        showMessage('The faculty and department names must be 100 characters or fewer.', 'err');
        return;
    }
    if (entryCategory !== 'UTME' && entryCategory !== 'Direct Entry') {
        showMessage('Please choose your entry category: UTME or Direct Entry.', 'err');
        return;
    }
    if (![100, 200, 300, 400, 500, 600].includes(graduatingLevel)) {
        showMessage('Please choose your current or graduating level.', 'err');
        return;
    }
    if (password.length < 8) {
        showMessage('Password must be at least 8 characters.', 'err');
        return;
    }
    if (password !== confirmPassword) {
        showMessage('The two passwords do not match.', 'err');
        return;
    }

    registerBtn.disabled = true;
    registerBtn.textContent = 'Creating account...';

    try {
        // Is this matric number already registered?
        const check = await supabaseClient.rpc('matric_available', { p_matric: matric });
        if (!check.error && check.data === false) {
            showMessage('That matric number is already registered.', 'err');
            return;
        }

        // The student's details travel with the sign-up. The database saves them as soon as the account exists,
        // so nothing is left half-made, even before the email has been verified.
        const { data, error } = await supabaseClient.auth.signUp({
            email: email,
            password: password,
            options: {
                emailRedirectTo: new URL('index.html', window.location.href).href,
                data: {
                    signup_type: 'student',
                    matric_no: matric,
                    name: name,
                    faculty: faculty,
                    department: department,
                    entry_category: entryCategory,
                    graduating_level: graduatingLevel,
                    level: String(graduatingLevel)
                }
            }
        });

        if (error) {
            if (/already registered/i.test(error.message)) {
                showMessage('An account with this email already exists. Please log in, or use "Forgot password?".', 'err');
            } else if (/database error/i.test(error.message)) {
                showMessage('Could not create your account. Please check your details. Your matric number may already be registered.', 'err');
            } else {
                showMessage(error.message, 'err');
            }
            return;
        }

        // When email verification is on, an email that already exists comes back with no identities
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            showMessage('An account with this email already exists. Please log in, or use "Forgot password?".', 'err');
            return;
        }

        if (data.session) {
            // Email verification is off: the student is already signed in, so sign out and go to the login page
            await supabaseClient.auth.signOut();
            window.location.href = 'index.html?registered=1';
        } else {
            // Email verification is on: a verification link has been emailed
            window.location.href = 'index.html?registered=verify';
        }
    } catch (err) {
        showMessage('Something went wrong: ' + err.message, 'err');
    } finally {
        registerBtn.disabled = false;
        registerBtn.textContent = 'Create Account';
    }
});

loadSuggestions();