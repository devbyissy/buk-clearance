// Names shown on screen. Each office has a fixed code in the database, so renaming an office never breaks anything.
const DISPLAY_NAMES = {
    'HOD': 'HOD',
    'DEAN': 'Faculty Dean',
    'LIBRARY': 'Library',
    'HEALTH': 'Health / Clinic',
    'SPORTS': 'Sports (University Coach)',
    'HOSTEL': 'Hostel (Caretaker)',
    'BURSARY': 'Bursary',
    'HALL': 'Hall Administrator'
};

let units = [];
let staffList = [];
let suggestedDepartments = [];   // pairs of { faculty, department } offered while typing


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

function officeName(unitId) {
    const unit = units.find(u => u.unit_id === unitId);
    return unit ? (DISPLAY_NAMES[unit.code] || unit.unit_name) : 'Office';
}

// The department (for an HOD) or faculty (for a Dean) an officer is responsible for
function scopeName(staff) {
    const unit = units.find(u => u.unit_id === staff.unit_id);
    if (unit && unit.code === 'HOD') return staff.department || '';
    if (unit && unit.code === 'DEAN') return staff.faculty || '';
    return '';
}

function showPageError(text) {
    const box = document.getElementById('page-error');
    box.textContent = text;
    box.className = 'message err';
}

const formMessage = document.getElementById('form-message');
function showFormMessage(text, type) {
    formMessage.textContent = text;
    formMessage.className = 'message ' + type;
}

document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
});

function showStaff() {
    document.getElementById('staff-body').innerHTML = staffList.length === 0
        ? '<tr><td colspan="5" style="text-align:center; color:var(--muted);">No staff accounts yet.</td></tr>'
        : staffList.map(s => {
            const scope = scopeName(s);
            return `
      <tr>
        <td>${escapeHtml(s.name)}</td>
        <td>${escapeHtml(officeName(s.unit_id))}${scope ? ' &middot; ' + escapeHtml(scope) : ''}</td>
        <td>${escapeHtml(s.email)}</td>
        <td>${escapeHtml(s.staff_code)}</td>
        <td><span class="pill pill--Active">Active</span></td>
      </tr>`;
        }).join('');
}

function showOfficeChoices() {
    document.getElementById('staff-unit').innerHTML = units
        .map(u => `<option value="${u.unit_id}">${escapeHtml(DISPLAY_NAMES[u.code] || u.unit_name)}</option>`)
        .join('');
}

function selectedUnit() {
    return units.find(u => u.unit_id === Number(document.getElementById('staff-unit').value));
}

// Suggestions while typing. The Admin can still type anything; the lists only help with spelling.
function fillDepartmentSuggestions() {
    const typedFaculty = keyOf(document.getElementById('staff-faculty').value);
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
        if (error || !data) return;   // suggestions are optional
        document.getElementById('faculty-list').innerHTML =
            (data.faculties || []).map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
        suggestedDepartments = data.departments || [];
        fillDepartmentSuggestions();
    } catch (err) {
        // ignore: the boxes still work without suggestions
    }
}

// An HOD needs a faculty and a department, a Dean needs a faculty, and the other offices need neither.
function updateScopeFields() {
    const unit = selectedUnit();
    const box = document.getElementById('scope-fields');
    const facultyField = document.getElementById('faculty-field');
    const departmentField = document.getElementById('department-field');
    const facultyInput = document.getElementById('staff-faculty');
    const departmentInput = document.getElementById('staff-department');
    const hint = document.getElementById('scope-hint');

    const needsFaculty = !!unit && (unit.code === 'HOD' || unit.code === 'DEAN');
    const needsDepartment = !!unit && unit.code === 'HOD';

    box.style.display = needsFaculty ? 'block' : 'none';
    facultyField.style.display = needsFaculty ? 'block' : 'none';
    departmentField.style.display = needsDepartment ? 'block' : 'none';
    facultyInput.required = needsFaculty;
    departmentInput.required = needsDepartment;

    if (!needsFaculty) facultyInput.value = '';
    if (!needsDepartment) departmentInput.value = '';

    if (needsDepartment) {
        hint.textContent = 'This HOD will see and clear only the students of this department.';
    } else if (needsFaculty) {
        hint.textContent = 'This Dean will see and clear only the students of this faculty.';
    } else {
        hint.textContent = '';
    }
}
document.getElementById('staff-unit').addEventListener('change', updateScopeFields);
document.getElementById('staff-faculty').addEventListener('input', fillDepartmentSuggestions);

async function loadStaffList() {
    const staffRes = await supabaseClient
        .from('staff').select('id, name, staff_code, unit_id, email, faculty, department').order('name');
    if (staffRes.error) throw staffRes.error;
    staffList = staffRes.data;
    showStaff();
}

// Officers are created by a small server function, so the powerful server key never reaches the browser
async function createStaffAccount(name, staffCode, unitId, email, password, faculty, department) {
    const { data, error } = await supabaseClient.functions.invoke('create-staff', {
        body: {
            name: name,
            staff_code: staffCode,
            unit_id: unitId,
            email: email,
            password: password,
            faculty: faculty,
            department: department
        }
    });

    if (error) {
        // the server function explains what went wrong inside the response
        let message = 'Could not create the staff account.';
        try {
            const detail = await error.context.json();
            if (detail && detail.error) message = detail.error;
        } catch (e) {
            if (error.message) message = error.message;
        }
        throw new Error(message);
    }
    if (data && data.error) throw new Error(data.error);
}

document.getElementById('staff-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = tidy(document.getElementById('staff-name').value);
    const staffCode = tidy(document.getElementById('staff-code').value);
    const unit = selectedUnit();
    const email = document.getElementById('staff-email').value.trim().toLowerCase();
    const password = document.getElementById('staff-password').value;
    const confirmPassword = document.getElementById('staff-confirm').value;
    const faculty = tidy(document.getElementById('staff-faculty').value);
    const department = tidy(document.getElementById('staff-department').value);

    formMessage.className = 'message';

    if (unit.code === 'HOD' && (!faculty || !department)) {
        showFormMessage('Please type the faculty and the department this HOD is responsible for.', 'err');
        return;
    }
    if (unit.code === 'DEAN' && !faculty) {
        showFormMessage('Please type the faculty this Dean is responsible for.', 'err');
        return;
    }
    if (faculty.length > 100 || department.length > 100) {
        showFormMessage('The faculty and department names must be 100 characters or fewer.', 'err');
        return;
    }
    if (password.length < 8) {
        showFormMessage('The password must be at least 8 characters.', 'err');
        return;
    }
    if (password !== confirmPassword) {
        showFormMessage('The two passwords do not match.', 'err');
        return;
    }

    const button = document.getElementById('create-btn');
    button.disabled = true;
    button.textContent = 'Creating...';

    try {
        await createStaffAccount(name, staffCode, unit.unit_id, email, password,
            unit.code === 'HOD' || unit.code === 'DEAN' ? faculty : '',
            unit.code === 'HOD' ? department : '');
        document.getElementById('staff-form').reset();
        updateScopeFields();
        showFormMessage('Staff account created for ' + name + '. They can sign in with ' + email + '.', 'ok');
        await loadStaffList();
        loadSuggestions();
    } catch (err) {
        showFormMessage(err.message, 'err');
    } finally {
        button.disabled = false;
        button.textContent = 'Create Staff Account';
    }
});

async function loadPage() {
    try {
        const { data: sessionData } = await supabaseClient.auth.getSession();
        const session = sessionData.session;
        if (!session) {
            window.location.href = 'index.html';
            return;
        }

        const adminRes = await supabaseClient
            .from('admins').select('id, name').eq('id', session.user.id).maybeSingle();
        if (adminRes.error) throw adminRes.error;
        if (!adminRes.data) {
            showPageError('This page is for the administrator. Please log out and sign in with the administrator account.');
            return;
        }
        document.getElementById('side-name').textContent = adminRes.data.name;

        const unitsRes = await supabaseClient
            .from('clearance_units').select('unit_id, unit_name, code, stage').order('unit_id');
        if (unitsRes.error) throw unitsRes.error;
        units = unitsRes.data;

        showOfficeChoices();
        updateScopeFields();
        await loadStaffList();
        loadSuggestions();
    } catch (err) {
        showPageError('Could not load this page: ' + err.message);
    }
}

loadPage();
