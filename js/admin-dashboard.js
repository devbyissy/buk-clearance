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

const RING_LENGTH = 276.46; // the distance around the progress ring

const FIELD_LABELS = {
    'entry_category': 'Entry category',
    'graduating_level': 'Graduating level',
    'faculty': 'Faculty',
    'department': 'Department'
};

let studentsById = {};            // the students shown in the lists, so the Edit button knows which one was chosen
let currentStudent = null;        // the student whose details are being corrected
let suggestedDepartments = [];    // pairs of { faculty, department } offered while typing

function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Trim the ends and turn any run of spaces into one space
function tidy(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

function keyOf(value) {
    return tidy(value).toLowerCase();
}

function showPageError(text) {
    const box = document.getElementById('page-error');
    box.textContent = text;
    box.className = 'message err';
}

function showReviewMessage(text, type) {
    const box = document.getElementById('review-message');
    box.textContent = text;
    box.className = 'message ' + type;
}

document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
});

function showStats(stats) {
    const total = stats.total_students;
    const full = stats.fully_cleared;
    const pending = stats.pending_clearance;

    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-full').textContent = full;
    document.getElementById('stat-pending').textContent = pending;
    document.getElementById('stat-staff').textContent = stats.staff_accounts;

    document.getElementById('ring-num').textContent = full + '/' + total;
    const ring = document.getElementById('ring-bar');
    ring.style.opacity = full === 0 ? 0 : 1;
    ring.style.strokeDasharray = ((total === 0 ? 0 : full / total) * RING_LENGTH) + ' ' + RING_LENGTH;

    document.getElementById('welcome-sub').textContent = total === 0
        ? 'No students have registered yet.'
        : total + (total === 1 ? ' student has' : ' students have') + ' registered. ' +
        full + ' fully cleared and ' + pending + ' still in progress.';

    document.getElementById('areas-body').innerHTML = stats.areas.map(a => `
    <tr>
      <td>${escapeHtml(DISPLAY_NAMES[a.code] || a.unit_name)}</td>
      <td>${a.pending}</td>
      <td>${a.cleared}</td>
    </tr>`).join('');
}

// ---------- Students needing review, search, and corrections ----------

function formatWhen(iso) {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function notSet(text) {
    return '<span style="color:var(--orange);">' + escapeHtml(text) + '</span>';
}

function studentRow(s, showReasons) {
    studentsById[s.id] = s;
    const reasons = (s.reasons || []).map(r => `<span class="pill pill--Pending">${escapeHtml(r)}</span>`).join(' ');
    return `
    <tr>
      <td>${escapeHtml(s.matric_no)}</td>
      <td>${escapeHtml(s.name)}</td>
      <td>${escapeHtml(s.faculty)}<br><small style="color:var(--muted);">${escapeHtml(s.department)}</small></td>
      <td>${s.entry_category ? escapeHtml(s.entry_category) : notSet('Not set')}</td>
      <td>${s.graduating_level ? escapeHtml(s.graduating_level) : notSet('Not set')}</td>
      <td>${showReasons ? reasons : ''}</td>
      <td><button type="button" class="btn btn--outline btn--sm" data-edit="${escapeHtml(s.id)}">Edit</button></td>
    </tr>`;
}

async function loadReview() {
    const body = document.getElementById('review-body');
    try {
        const { data, error } = await supabaseClient.rpc('admin_students_needing_review');
        if (error) throw error;
        body.innerHTML = (data && data.length)
            ? data.map(s => studentRow(s, true)).join('')
            : '<tr><td colspan="7" style="text-align:center; color:var(--muted);">No student needs review.</td></tr>';
    } catch (err) {
        body.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--muted);">Could not load this list.</td></tr>';
        showReviewMessage('Could not load the review list: ' + err.message, 'err');
    }
}

async function loadChanges() {
    const body = document.getElementById('changes-body');
    try {
        const { data, error } = await supabaseClient
            .from('student_profile_changes')
            .select('changed_at, matric_no, student_name, field, old_value, new_value, reason, changed_by_name')
            .order('changed_at', { ascending: false })
            .limit(10);
        if (error) throw error;
        body.innerHTML = data.length === 0
            ? '<tr><td colspan="6" style="text-align:center; color:var(--muted);">No corrections have been made yet.</td></tr>'
            : data.map(c => `
        <tr>
          <td>${escapeHtml(formatWhen(c.changed_at))}</td>
          <td>${escapeHtml(c.student_name)}<br><small style="color:var(--muted);">${escapeHtml(c.matric_no)}</small></td>
          <td>${escapeHtml(FIELD_LABELS[c.field] || c.field)}</td>
          <td>${escapeHtml(c.old_value === null ? 'Not set' : c.old_value)} &rarr; ${escapeHtml(c.new_value)}</td>
          <td>${escapeHtml(c.reason)}</td>
          <td>${escapeHtml(c.changed_by_name || '')}</td>
        </tr>`).join('');
    } catch (err) {
        body.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--muted);">Could not load this list.</td></tr>';
    }
}

// Suggestions while typing. The Admin can still type anything.
function fillDepartmentSuggestions() {
    const typedFaculty = keyOf(document.getElementById('fix-faculty').value);
    const matching = typedFaculty ? suggestedDepartments.filter(d => keyOf(d.faculty) === typedFaculty) : [];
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
        if (error || !data) return;
        document.getElementById('faculty-list').innerHTML =
            (data.faculties || []).map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
        suggestedDepartments = data.departments || [];
        fillDepartmentSuggestions();
    } catch (err) {
        // ignore: the boxes still work without suggestions
    }
}
document.getElementById('fix-faculty').addEventListener('input', fillDepartmentSuggestions);

function openCorrection(studentId) {
    const s = studentsById[studentId];
    if (!s) return;
    currentStudent = s;

    document.getElementById('correction-title').textContent = 'Correct details for ' + s.name + ' (' + s.matric_no + ')';
    document.getElementById('correction-message').className = 'message';

    const categories = ['UTME', 'Direct Entry'];
    document.getElementById('fix-category').innerHTML =
        (s.entry_category ? '' : '<option value="">Not set (choose one)</option>') +
        categories.map(c => `<option value="${c}"${s.entry_category === c ? ' selected' : ''}>${c}</option>`).join('');

    const levels = [100, 200, 300, 400, 500, 600];
    document.getElementById('fix-level').innerHTML =
        (s.graduating_level ? '' : '<option value="">Not set (choose one)</option>') +
        levels.map(l => `<option value="${l}"${Number(s.graduating_level) === l ? ' selected' : ''}>${l} Level</option>`).join('');

    document.getElementById('fix-faculty').value = s.faculty || '';
    document.getElementById('fix-department').value = s.department || '';
    document.getElementById('fix-reason').value = '';
    fillDepartmentSuggestions();

    const card = document.getElementById('correction-card');
    card.style.display = 'block';
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeCorrection() {
    currentStudent = null;
    document.getElementById('correction-card').style.display = 'none';
}

['review-body', 'search-body'].forEach(id => {
    document.getElementById(id).addEventListener('click', (event) => {
        const button = event.target.closest('[data-edit]');
        if (button) openCorrection(button.getAttribute('data-edit'));
    });
});
document.getElementById('cancel-fix').addEventListener('click', closeCorrection);

document.getElementById('search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = tidy(document.getElementById('search-text').value).replace(/[%_,()]/g, ' ').trim();
    const results = document.getElementById('search-results');
    const body = document.getElementById('search-body');
    if (!text) return;
    try {
        const columns = 'id, matric_no, name, faculty, department, level, entry_category, graduating_level';
        const [byMatric, byName] = await Promise.all([
            supabaseClient.from('students').select(columns).ilike('matric_no', '%' + text + '%').limit(20),
            supabaseClient.from('students').select(columns).ilike('name', '%' + text + '%').limit(20)
        ]);
        if (byMatric.error) throw byMatric.error;
        if (byName.error) throw byName.error;
        const found = new Map();
        [...byMatric.data, ...byName.data].forEach(s => found.set(s.id, s));
        results.style.display = 'block';
        body.innerHTML = found.size === 0
            ? '<tr><td colspan="7" style="text-align:center; color:var(--muted);">No student found.</td></tr>'
            : [...found.values()].map(s => studentRow(s, false)).join('');
    } catch (err) {
        showReviewMessage('Search failed: ' + err.message, 'err');
    }
});

document.getElementById('correction-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentStudent) return;

    const box = document.getElementById('correction-message');
    const reason = tidy(document.getElementById('fix-reason').value);
    const faculty = tidy(document.getElementById('fix-faculty').value);
    const department = tidy(document.getElementById('fix-department').value);
    const category = document.getElementById('fix-category').value;
    const level = document.getElementById('fix-level').value;

    box.className = 'message';
    if (!faculty || !department) {
        box.textContent = 'The faculty and the department cannot be empty.';
        box.className = 'message err';
        return;
    }
    if (reason.length < 5) {
        box.textContent = 'Please give a reason for the correction (at least 5 characters).';
        box.className = 'message err';
        return;
    }

    const button = document.getElementById('save-fix');
    button.disabled = true;
    button.textContent = 'Saving...';
    try {
        const { data, error } = await supabaseClient.rpc('admin_update_student_profile', {
            p_student_id: currentStudent.id,
            p_entry_category: category || null,
            p_graduating_level: level ? Number(level) : null,
            p_faculty: faculty,
            p_department: department,
            p_reason: reason
        });
        if (error) throw error;

        const name = currentStudent.name;
        closeCorrection();
        if (data && data.changed > 0) {
            showReviewMessage('Saved. ' + data.changed + (data.changed === 1 ? ' detail was' : ' details were') +
                ' corrected for ' + name + ', and the change was recorded.', 'ok');
        } else {
            showReviewMessage('Nothing was different, so nothing was changed for ' + name + '.', 'ok');
        }
        await Promise.all([loadReview(), loadChanges(), loadSuggestions()]);
        document.getElementById('search-results').style.display = 'none';
    } catch (err) {
        box.textContent = 'Could not save: ' + err.message;
        box.className = 'message err';
    } finally {
        button.disabled = false;
        button.textContent = 'Save correction';
    }
});

async function loadAdmin() {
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
        document.getElementById('welcome-title').textContent = 'Welcome, ' + adminRes.data.name;

        const statsRes = await supabaseClient.rpc('admin_stats');
        if (statsRes.error) throw statsRes.error;
        showStats(statsRes.data);
    } catch (err) {
        showPageError('Could not load the figures: ' + err.message);
    }

    // The review tools load on their own, so a problem here never hides the figures above
    loadReview();
    loadChanges();
    loadSuggestions();
}

loadAdmin();