const messageBox = document.getElementById('message');
const registerBtn = document.getElementById('register-btn');

let faculties = [];
let departments = [];

function showMessage(text, type) {
    messageBox.textContent = text;
    messageBox.className = 'message ' + type;
}

function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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

// The faculty and department lists come from the database, so everyone spells them the same way
async function loadFacultyChoices() {
    const [facultyRes, departmentRes] = await Promise.all([
        supabaseClient.from('faculties').select('faculty_id, name').order('name'),
        supabaseClient.from('departments').select('department_id, faculty_id, name').order('name')
    ]);
    if (facultyRes.error || departmentRes.error) {
        showMessage('Could not load the faculty list. Please refresh the page.', 'err');
        return;
    }
    faculties = facultyRes.data;
    departments = departmentRes.data;

    document.getElementById('faculty').innerHTML =
        '<option value="">Choose your faculty</option>' +
        faculties.map(f => `<option value="${f.faculty_id}">${escapeHtml(f.name)}</option>`).join('');
}

document.getElementById('faculty').addEventListener('change', () => {
    const facultyId = Number(document.getElementById('faculty').value);
    const choices = departments.filter(d => d.faculty_id === facultyId);
    document.getElementById('department').innerHTML = facultyId
        ? '<option value="">Choose your department</option>' +
        choices.map(d => `<option value="${d.department_id}">${escapeHtml(d.name)}</option>`).join('')
        : '<option value="">Choose a faculty first</option>';
});

document.getElementById('register-form').addEventListener('submit', async (event) => {
    event.preventDefault();

    const matric = document.getElementById('matric').value.trim().toUpperCase();
    const name = document.getElementById('name').value.trim();
    const facultyId = Number(document.getElementById('faculty').value);
    const departmentId = Number(document.getElementById('department').value);
    const level = document.getElementById('level').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    messageBox.className = 'message';

    const faculty = faculties.find(f => f.faculty_id === facultyId);
    const department = departments.find(d => d.department_id === departmentId);
    if (!faculty || !department) {
        showMessage('Please choose your faculty and your department.', 'err');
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
                    level: level,
                    department_id: department.department_id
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

loadFacultyChoices();