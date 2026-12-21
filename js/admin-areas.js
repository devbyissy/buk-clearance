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

const STAGE_LABELS = {
    1: 'Stage 1',
    2: 'Stage 2',
    3: 'Stage 3 (these five open together)',
    4: 'Final stage'
};

function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Trim the ends, turn any run of spaces into one space, and ignore capital letters
function keyOf(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function showPageError(text) {
    const box = document.getElementById('page-error');
    box.textContent = text;
    box.className = 'message err';
}

document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
});

const NOT_ASSIGNED = '<span style="color:var(--orange);">Not assigned yet</span>';

function names(people) {
    return people.length === 0 ? NOT_ASSIGNED : people.map(s => escapeHtml(s.name)).join(', ');
}

function line(label, people) {
    return `<div style="padding:2px 0;"><strong style="font-weight:500;">${escapeHtml(label)}:</strong> ${names(people)}</div>`;
}

// Collects every distinct name (ignoring capitals and extra spaces) from several lists.
// The first spelling seen is the one shown, so the official lists should be added first.
function collectNames(...lists) {
    const found = new Map();
    lists.forEach(list => list.forEach(value => {
        const key = keyOf(value);
        if (key && !found.has(key)) found.set(key, String(value).replace(/\s+/g, ' ').trim());
    }));
    return found;
}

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

        const [unitsRes, staffRes, facultiesRes, departmentsRes, studentsRes] = await Promise.all([
            supabaseClient.from('clearance_units').select('unit_id, unit_name, code, stage').order('unit_id'),
            supabaseClient.from('staff').select('id, name, unit_id, faculty, department, active').order('name'),
            supabaseClient.from('faculties').select('faculty_id, name').order('name'),
            supabaseClient.from('departments').select('department_id, faculty_id, name').order('name'),
            supabaseClient.from('students').select('faculty, department')
        ]);
        if (unitsRes.error) throw unitsRes.error;
        if (staffRes.error) throw staffRes.error;
        if (facultiesRes.error) throw facultiesRes.error;
        if (departmentsRes.error) throw departmentsRes.error;
        if (studentsRes.error) throw studentsRes.error;

        const staff = staffRes.data.filter(s => s.active);
        const students = studentsRes.data;
        const hodUnit = unitsRes.data.find(u => u.code === 'HOD');
        const deanUnit = unitsRes.data.find(u => u.code === 'DEAN');
        const hods = staff.filter(s => hodUnit && s.unit_id === hodUnit.unit_id);
        const deans = staff.filter(s => deanUnit && s.unit_id === deanUnit.unit_id);

        // Every department and faculty that exists anywhere, so one with nobody in charge stands out
        const allDepartments = collectNames(
            departmentsRes.data.map(d => d.name), hods.map(s => s.department), students.map(s => s.department));
        const allFaculties = collectNames(
            facultiesRes.data.map(f => f.name), deans.map(s => s.faculty), students.map(s => s.faculty));

        document.getElementById('areas-body').innerHTML = unitsRes.data.map((unit, i) => {
            const assigned = staff.filter(s => s.unit_id === unit.unit_id);
            let cell;

            if (unit.code === 'HOD') {
                cell = [...allDepartments].map(([key, label]) =>
                    line(label, assigned.filter(s => keyOf(s.department) === key))).join('');
                const unplaced = assigned.filter(s => !keyOf(s.department));
                if (unplaced.length) cell += line('No department set', unplaced);
            } else if (unit.code === 'DEAN') {
                cell = [...allFaculties].map(([key, label]) =>
                    line(label, assigned.filter(s => keyOf(s.faculty) === key))).join('');
                const unplaced = assigned.filter(s => !keyOf(s.faculty));
                if (unplaced.length) cell += line('No faculty set', unplaced);
            } else {
                cell = names(assigned);
            }

            return `<tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(DISPLAY_NAMES[unit.code] || unit.unit_name)}</td>
        <td>${escapeHtml(STAGE_LABELS[unit.stage] || '-')}</td>
        <td>${cell}</td>
      </tr>`;
        }).join('');
    } catch (err) {
        showPageError('Could not load this page: ' + err.message);
    }
}

loadPage();