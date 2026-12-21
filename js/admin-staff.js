const DISPLAY_NAMES = { HOD: 'HOD', DEAN: 'Faculty Dean', LIBRARY: 'Library', HEALTH: 'Health / Clinic', SPORTS: 'Sports (University Coach)', HOSTEL: 'Hostel (Caretaker)', BURSARY: 'Bursary', HALL: 'Hall Administrator' };
const FIELD_LABELS = { name: 'Name', staff_code: 'Staff ID', email: 'Email', unit_id: 'Office', faculty: 'Faculty', department: 'Department', active: 'Status' };
let units = [], staffList = [], suggestedDepartments = [], editing = null;

const $ = id => document.getElementById(id);

function escapeHtml(v) {
    return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function tidy(v) {
    return String(v || '').replace(/\s+/g, ' ').trim();
}

function keyOf(v) {
    return tidy(v).toLowerCase();
}

function unitFor(id) {
    return units.find(u => u.unit_id === Number(id));
}

function officeName(id) {
    const u = unitFor(id);
    return u ? (DISPLAY_NAMES[u.code] || u.unit_name) : 'Office';
}

function scopeName(s) {
    const u = unitFor(s.unit_id);
    return u && u.code === 'HOD'
        ? (s.department || '')
        : u && u.code === 'DEAN'
            ? (s.faculty || '')
            : '';
}

function showMessage(id, text, type) {
    const b = $(id);
    b.textContent = text;
    b.className = 'message ' + type;
}

function clearMessage(id) {
    $(id).className = 'message';
    $(id).textContent = '';
}

function formatWhen(v) {
    const d = new Date(v);
    return isNaN(d) ? '' : d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

$('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    location.href = 'index.html';
});

function openModal(html) {
    $('modal-box').innerHTML = html;
    $('modal-backdrop').classList.add('show');
}

function closeModal() {
    $('modal-backdrop').classList.remove('show');
}

$('modal-backdrop').addEventListener('click', e => {
    if (e.target.id === 'modal-backdrop') closeModal();
});

function optionHtml(selected) {
    return units.map(u =>
        `<option value="${u.unit_id}"${u.unit_id === Number(selected) ? ' selected' : ''}>${escapeHtml(DISPLAY_NAMES[u.code] || u.unit_name)}</option>`
    ).join('');
}

function fillDepartmentSuggestions(facultyId) {
    const typed = keyOf($(facultyId).value);
    const matching = typed
        ? suggestedDepartments.filter(d => keyOf(d.faculty) === typed)
        : [];

    const list = matching.length ? matching : suggestedDepartments;
    const seen = new Set();
    const names = [];

    list.forEach(d => {
        const k = keyOf(d.department);
        if (k && !seen.has(k)) {
            seen.add(k);
            names.push(d.department);
        }
    });

    $('department-list').innerHTML = names.map(n =>
        `<option value="${escapeHtml(n)}"></option>`
    ).join('');
}

async function loadSuggestions() {
    try {
        const { data, error } = await supabaseClient.rpc('name_suggestions');
        if (error || !data) return;

        $('faculty-list').innerHTML = (data.faculties || []).map(n =>
            `<option value="${escapeHtml(n)}"></option>`
        ).join('');

        suggestedDepartments = data.departments || [];
        fillDepartmentSuggestions('staff-faculty');
    } catch (e) { }
}

function setScope(prefix) {
    const unit = unitFor($(prefix + '-unit').value);
    const add = prefix === 'staff';
    const box = $(add ? 'scope-fields' : 'edit-scope');
    const facField = $(add ? 'faculty-field' : 'edit-faculty-field');
    const depField = $(add ? 'department-field' : 'edit-department-field');
    const fac = $(prefix + '-faculty');
    const dep = $(prefix + '-department');

    const needsFac = unit && (unit.code === 'HOD' || unit.code === 'DEAN');
    const needsDep = unit && unit.code === 'HOD';

    box.style.display = needsFac ? 'block' : 'none';
    facField.style.display = needsFac ? 'block' : 'none';
    depField.style.display = needsDep ? 'block' : 'none';

    fac.required = !!needsFac;
    dep.required = !!needsDep;

    if (!needsFac) fac.value = '';
    if (!needsDep) dep.value = '';

    if (add) {
        $('scope-hint').textContent = needsDep
            ? 'This HOD will see only students of this department.'
            : needsFac
                ? 'This Dean will see only students of this faculty.'
                : '';
    }

    fillDepartmentSuggestions(prefix + '-faculty');
}

$('staff-unit').addEventListener('change', () => setScope('staff'));
$('edit-unit').addEventListener('change', () => setScope('edit'));
$('staff-faculty').addEventListener('input', () => fillDepartmentSuggestions('staff-faculty'));
$('edit-faculty').addEventListener('input', () => fillDepartmentSuggestions('edit-faculty'));

function showStaff() {
    $('staff-body').innerHTML = staffList.length
        ? staffList.map(s => {
            const scope = scopeName(s);

            return `<tr>
                <td>${escapeHtml(s.name)}</td>
                <td>${escapeHtml(officeName(s.unit_id))}${scope ? ' &middot; ' + escapeHtml(scope) : ''}</td>
                <td>${escapeHtml(s.email)}</td>
                <td>${escapeHtml(s.staff_code)}</td>
                <td><span class="pill pill--${s.active ? 'Active' : 'Inactive'}">${s.active ? 'Active' : 'Inactive'}</span></td>
                <td>
                    <div class="row-actions">
                        <button class="btn btn--outline btn--sm" data-edit="${s.id}">Edit</button>
                        <button class="btn ${s.active ? 'btn--danger' : 'btn--outline'} btn--sm" data-status="${s.id}">
                            ${s.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                    </div>
                </td>
            </tr>`;
        }).join('')
        : '<tr><td colspan="6" style="text-align:center;color:var(--muted);">No staff accounts yet.</td></tr>';
}

async function loadStaffList() {
    const { data, error } = await supabaseClient
        .from('staff')
        .select('id,name,staff_code,unit_id,email,faculty,department,active,deactivated_at,deactivation_reason')
        .order('name');

    if (error) throw error;

    staffList = data;
    showStaff();
}

async function loadChanges() {
    const { data, error } = await supabaseClient
        .from('staff_changes')
        .select('changed_at,staff_code,staff_name,field,old_value,new_value,reason,changed_by_name')
        .order('changed_at', { ascending: false })
        .limit(20);

    if (error) throw error;

    $('changes-body').innerHTML = data.length
        ? data.map(c => `<tr>
            <td>${escapeHtml(formatWhen(c.changed_at))}</td>
            <td>${escapeHtml(c.staff_name)}<br><small style="color:var(--muted);">${escapeHtml(c.staff_code)}</small></td>
            <td>${escapeHtml(FIELD_LABELS[c.field] || c.field)}</td>
            <td>${escapeHtml(c.old_value ?? 'Not set')} &rarr; ${escapeHtml(c.new_value ?? 'Not set')}</td>
            <td>${escapeHtml(c.reason)}</td>
            <td>${escapeHtml(c.changed_by_name)}</td>
        </tr>`).join('')
        : '<tr><td colspan="6" style="text-align:center;color:var(--muted);">No staff changes have been made yet.</td></tr>';
}

$('staff-body').addEventListener('click', e => {
    const edit = e.target.closest('[data-edit]');
    const status = e.target.closest('[data-status]');

    if (edit) openEdit(edit.dataset.edit);
    if (status) confirmStatus(status.dataset.status);
});

function openEdit(id) {
    editing = staffList.find(s => s.id === id);
    if (!editing) return;

    $('edit-title').textContent = 'Edit ' + editing.name;
    $('edit-name').value = editing.name;
    $('edit-code').value = editing.staff_code;
    $('edit-email').value = editing.email || '';
    $('edit-unit').innerHTML = optionHtml(editing.unit_id);
    $('edit-faculty').value = editing.faculty || '';
    $('edit-department').value = editing.department || '';
    $('edit-reason').value = '';

    clearMessage('edit-message');
    setScope('edit');

    $('edit-card').style.display = 'block';
    $('edit-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

$('cancel-edit').addEventListener('click', () => {
    $('edit-card').style.display = 'none';
    editing = null;
});

async function invokeFunction(name, body) {
    const { data, error } = await supabaseClient.functions.invoke(name, { body });

    if (error) {
        let msg = error.message || 'The server function failed.';

        try {
            const d = await error.context.json();
            if (d?.error) msg = d.error;
        } catch (e) { }

        throw new Error(msg);
    }

    if (data?.error) throw new Error(data.error);

    return data;
}

$('edit-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!editing) return;

    const unit = unitFor($('edit-unit').value);
    const reason = tidy($('edit-reason').value);
    const faculty = tidy($('edit-faculty').value);
    const department = tidy($('edit-department').value);

    if (reason.length < 5)
        return showMessage('edit-message', 'Please give a reason of at least 5 characters.', 'err');

    if (unit.code === 'HOD' && (!faculty || !department))
        return showMessage('edit-message', 'An HOD needs both a faculty and department.', 'err');

    if (unit.code === 'DEAN' && !faculty)
        return showMessage('edit-message', 'A Dean needs a faculty.', 'err');

    const b = $('save-edit');
    b.disabled = true;
    b.textContent = 'Saving...';

    try {
        const data = await invokeFunction('manage-staff', {
            staff_id: editing.id,
            name: tidy($('edit-name').value),
            staff_code: tidy($('edit-code').value),
            email: $('edit-email').value.trim().toLowerCase(),
            unit_id: unit.unit_id,
            faculty: (unit.code === 'HOD' || unit.code === 'DEAN') ? faculty : '',
            department: unit.code === 'HOD' ? department : '',
            reason
        });

        $('edit-card').style.display = 'none';
        editing = null;

        showMessage(
            'staff-message',
            data.changed
                ? 'Staff account updated and the changes were recorded.'
                : 'Nothing was different, so nothing was changed.',
            'ok'
        );

        await Promise.all([
            loadStaffList(),
            loadChanges(),
            loadSuggestions()
        ]);
    } catch (err) {
        showMessage('edit-message', 'Could not save: ' + err.message, 'err');
    } finally {
        b.disabled = false;
        b.textContent = 'Save changes';
    }
});

function confirmStatus(id) {
    const s = staffList.find(x => x.id === id);
    if (!s) return;

    const next = !s.active;
    const verb = next ? 'Reactivate' : 'Deactivate';

    openModal(`<h3>${verb} this officer?</h3>
        <p>${escapeHtml(s.name)} ${next
            ? 'will regain staff access.'
            : 'will immediately lose staff dashboard and clearance access. Past decisions remain recorded.'
        }</p>
        <div class="field">
            <label for="status-reason">Reason (required)</label>
            <textarea id="status-reason" rows="2"></textarea>
        </div>
        <div class="modal__actions">
            <button class="btn btn--outline btn--sm" id="status-cancel">Cancel</button>
            <button class="btn ${next ? '' : 'btn--danger'} btn--sm" id="status-confirm">${verb}</button>
        </div>`);

    $('status-cancel').onclick = closeModal;

    $('status-confirm').onclick = async e => {
        const reason = tidy($('status-reason').value);

        if (reason.length < 5)
            return alert('Please give a reason of at least 5 characters.');

        e.target.disabled = true;
        e.target.textContent = 'Saving...';

        const { data, error } = await supabaseClient.rpc('admin_set_staff_active', {
            p_staff_id: s.id,
            p_active: next,
            p_reason: reason
        });

        closeModal();

        if (error) {
            showMessage('staff-message', error.message, 'err');
        } else {
            showMessage(
                'staff-message',
                data?.changed
                    ? `${s.name} has been ${next ? 'reactivated' : 'deactivated'}.`
                    : 'Nothing changed.',
                'ok'
            );

            await Promise.all([
                loadStaffList(),
                loadChanges()
            ]);
        }
    };
}

async function createStaffAccount(body) {
    return invokeFunction('create-staff', body);
}

$('staff-form').addEventListener('submit', async e => {
    e.preventDefault();

    const unit = unitFor($('staff-unit').value);
    const name = tidy($('staff-name').value);
    const faculty = tidy($('staff-faculty').value);
    const department = tidy($('staff-department').value);
    const password = $('staff-password').value;

    if (unit.code === 'HOD' && (!faculty || !department))
        return showMessage('form-message', 'Please type the faculty and department for this HOD.', 'err');

    if (unit.code === 'DEAN' && !faculty)
        return showMessage('form-message', 'Please type the faculty for this Dean.', 'err');

    if (password.length < 8)
        return showMessage('form-message', 'The password must be at least 8 characters.', 'err');

    if (password !== $('staff-confirm').value)
        return showMessage('form-message', 'The two passwords do not match.', 'err');

    const b = $('create-btn');
    b.disabled = true;
    b.textContent = 'Creating...';

    try {
        await createStaffAccount({
            name,
            staff_code: tidy($('staff-code').value),
            unit_id: unit.unit_id,
            email: $('staff-email').value.trim().toLowerCase(),
            password,
            faculty: (unit.code === 'HOD' || unit.code === 'DEAN') ? faculty : '',
            department: unit.code === 'HOD' ? department : ''
        });

        $('staff-form').reset();
        setScope('staff');

        showMessage('form-message', 'Staff account created for ' + name + '.', 'ok');

        await Promise.all([
            loadStaffList(),
            loadSuggestions()
        ]);
    } catch (err) {
        showMessage('form-message', err.message, 'err');
    } finally {
        b.disabled = false;
        b.textContent = 'Create Staff Account';
    }
});

async function loadPage() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();

        if (!session) {
            location.href = 'index.html';
            return;
        }

        const { data: admin, error } = await supabaseClient
            .from('admins')
            .select('id,name')
            .eq('id', session.user.id)
            .maybeSingle();

        if (error) throw error;

        if (!admin) {
            showMessage('page-error', 'This page is for the administrator.', 'err');
            return;
        }

        $('side-name').textContent = admin.name;

        const { data: u, error: ue } = await supabaseClient
            .from('clearance_units')
            .select('unit_id,unit_name,code,stage')
            .order('unit_id');

        if (ue) throw ue;

        units = u;
        $('staff-unit').innerHTML = optionHtml();
        $('edit-unit').innerHTML = optionHtml();
        setScope('staff');

        await Promise.all([
            loadStaffList(),
            loadChanges(),
            loadSuggestions()
        ]);
    } catch (err) {
        showMessage('page-error', 'Could not load this page: ' + err.message, 'err');
    }
}

loadPage();