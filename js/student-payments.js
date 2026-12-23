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

let student = null;   // the logged-in student
let units = [];       // the eight offices
let payments = [];    // this student's fees
let submissions = []; // this student's current transfer-evidence submissions
let bankAccount = null; // returned privately only when this student has an eligible unpaid fee
let bankTransferAllowed = false;

function officeName(unitId) {
    const unit = units.find(u => u.unit_id === unitId);
    return unit ? (DISPLAY_NAMES[unit.code] || unit.unit_name) : 'Office';
}

function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatNaira(amount) {
    return '₦' + Number(amount).toLocaleString('en-NG');
}

function formatDate(value) {
    if (!value) return '';
    return new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function showPageError(text) {
    const box = document.getElementById('page-error');
    box.textContent = text;
    box.className = 'message err';
}

function showToast(text) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.className = 'toast';
        document.body.appendChild(toast);
    }
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function openModal(html) {
    document.getElementById('modal-box').innerHTML = html;
    document.getElementById('modal-backdrop').classList.add('show');
}
function closeModal() {
    document.getElementById('modal-backdrop').classList.remove('show');
}
document.getElementById('modal-backdrop').addEventListener('click', (event) => {
    if (event.target.id === 'modal-backdrop') closeModal();
});

function showPayments() {
    const outstanding = payments.filter(p => p.status === 'Unpaid').reduce((sum, p) => sum + Number(p.amount), 0);
    const paid = payments.filter(p => p.status === 'Paid').reduce((sum, p) => sum + Number(p.amount), 0);
    document.getElementById('stat-outstanding').textContent = formatNaira(outstanding);
    document.getElementById('stat-paid').textContent = formatNaira(paid);

    const body = document.getElementById('payments-body');
    if (payments.length === 0) {
        body.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--muted);">
      You have no fees to pay. A fee appears here if an office charges you, for example for a lost card.
    </td></tr>`;
        return;
    }

    body.innerHTML = payments.map(p => {
        const submission = submissions.find(s => String(s.payment_id) === String(p.payment_id) && s.is_current);
        let action;
        if (p.status === 'Unpaid') {
            if (submission && submission.status === 'Pending') {
                action = `<span class="pill pill--Pending">Verification pending</span>
                    <span class="submission-note">Reference: ${escapeHtml(submission.transfer_reference)}</span>`;
            } else if (!bankTransferAllowed || !bankAccount) {
                action = '<span class="paid-note">Bank transfer is temporarily unavailable. Please contact the administrator.</span>';
            } else {
                const rejected = submission && submission.status === 'Rejected';
                action = `<button class="btn btn--sm" data-pay="${p.payment_id}">${rejected ? 'Resubmit evidence' : 'Pay Now'}</button>
                    ${rejected ? `<span class="submission-note submission-rejected">Rejected: ${escapeHtml(submission.review_reason || 'Please submit clearer evidence.')}</span>` : ''}`;
            }
        } else if (p.status === 'Waived') {
            action = `<span class="paid-note">Waived on ${escapeHtml(formatDate(p.waived_at))}. You do not need to pay this fee.</span>
                <span class="paid-note">Reason: ${escapeHtml(p.waive_reason)}</span>`;
        } else {
            const verifiedReference = submission && submission.status === 'Approved'
                ? submission.transfer_reference : null;
            const referenceLine = verifiedReference
                ? `<span class="rrr">Bank reference ${escapeHtml(verifiedReference)}</span>`
                : (p.rrr ? `<span class="rrr">Legacy RRR ${escapeHtml(p.rrr)}</span>` : '');
            action = `${referenceLine}<span class="paid-note">Paid on ${escapeHtml(formatDate(p.date_paid))}</span>`;
        }
        return `<tr>
      <td>${escapeHtml(officeName(p.unit_id))}</td>
      <td>${escapeHtml(p.reason)}</td>
      <td>${formatNaira(p.amount)}</td>
      <td><span class="pill pill--${escapeHtml(p.status)}">${escapeHtml(p.status)}</span></td>
      <td>${action}</td>
    </tr>`;
    }).join('');
}

document.getElementById('payments-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-pay]');
    if (button) openBankTransfer(button.dataset.pay);
});

function openBankTransfer(paymentId) {
    const payment = payments.find(p => String(p.payment_id) === String(paymentId));
    if (!payment || !bankTransferAllowed || !bankAccount) {
        showToast('Bank transfer is temporarily unavailable. Please contact the administrator.');
        return;
    }

    openModal(`
    <h3>Submit bank-transfer evidence</h3>
    <div class="demo-payment-note"><strong>Bank-transfer payment</strong>Transfer the exact amount shown below, then submit your transaction reference and receipt for verification.</div>
    <div class="bank-details">
      <div class="bank-details__row"><span>Bank</span><strong>${escapeHtml(bankAccount.bank)}</strong></div>
      <div class="bank-details__row"><span>Account name</span><strong>${escapeHtml(bankAccount.accountName)}</strong></div>
      <div class="bank-details__row"><span>Account number</span><strong>${escapeHtml(bankAccount.accountNumber)}</strong></div>
      <div class="bank-details__row"><span>Amount</span><strong>${formatNaira(payment.amount)}</strong></div>
      <div class="bank-details__row"><span>Office</span><strong>${escapeHtml(officeName(payment.unit_id))}</strong></div>
    </div>
    <div class="payment-proof-form">
      <div class="field"><label for="transfer-reference">Bank transaction reference</label>
        <input id="transfer-reference" type="text" maxlength="100" placeholder="Enter the reference from your transfer receipt"></div>
      <div class="field"><label for="payment-proof">Transfer evidence (JPG, PNG or PDF; maximum 5 MB)</label>
        <input id="payment-proof" type="file" accept="image/jpeg,image/png,application/pdf"></div>
    </div>
    <button class="btn btn--block" id="transfer-submit">Submit for verification</button>
    <div class="modal__actions"><button class="btn btn--outline btn--sm" id="transfer-cancel">Cancel</button></div>
  `);
    document.getElementById('transfer-cancel').addEventListener('click', closeModal);
    document.getElementById('transfer-submit').addEventListener('click', event => submitTransferEvidence(payment, event.target));
}

function safeFilename(name) {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120);
}

async function submitTransferEvidence(payment, button) {
    const reference = document.getElementById('transfer-reference').value.trim();
    const input = document.getElementById('payment-proof');
    const file = input.files && input.files[0];
    if (reference.length < 4) { showToast('Enter the bank transaction reference.'); return; }
    if (!file) { showToast('Choose the transfer evidence file.'); return; }
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
        showToast('Choose a JPG, PNG or PDF file.'); return;
    }
    if (file.size < 1 || file.size > 5 * 1024 * 1024) {
        showToast('The evidence file must be no larger than 5 MB.'); return;
    }

    button.disabled = true;
    button.textContent = 'Uploading...';
    const path = `${student.id}/${payment.payment_id}/${Date.now()}-${safeFilename(file.name)}`;
    const upload = await supabaseClient.storage.from('payment-proofs').upload(path, file, {
        cacheControl: '3600', contentType: file.type, upsert: false
    });
    if (upload.error) {
        showToast('Upload failed: ' + upload.error.message);
        button.disabled = false;
        button.textContent = 'Submit for verification';
        return;
    }

    button.textContent = 'Submitting...';
    const saved = await supabaseClient.rpc('submit_payment_proof', {
        p_payment_id: payment.payment_id,
        p_transfer_reference: reference,
        p_storage_path: path,
        p_original_name: file.name
    });
    if (saved.error) {
        await supabaseClient.storage.from('payment-proofs').remove([path]);
        closeModal();
        showToast(saved.error.message);
        await loadPayments();
        return;
    }

    openModal(`
    <h3>Evidence submitted</h3>
    <p>Your transfer has <strong>not</strong> been marked Paid yet. The responsible officer must verify the evidence first.</p>
    <div class="modal__actions"><button class="btn btn--sm" id="submission-close">Close</button></div>
  `);
    document.getElementById('submission-close').addEventListener('click', closeModal);
    await loadPayments();
}

document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
});

async function loadPayments() {
    try {
        const { data: sessionData } = await supabaseClient.auth.getSession();
        const session = sessionData.session;
        if (!session) {
            window.location.href = 'index.html';
            return;
        }
        const userId = session.user.id;

        const [studentRes, unitsRes, paymentsRes, submissionsRes, allowedRes] = await Promise.all([
            supabaseClient.from('students').select('id, name, matric_no').eq('id', userId).maybeSingle(),
            supabaseClient.from('clearance_units').select('unit_id, unit_name, code').order('unit_id'),
            supabaseClient.from('payments')
                .select('payment_id, unit_id, reason, amount, status, rrr, date_paid, waived_at, waive_reason')
                .eq('student_id', userId).order('payment_id'),
            supabaseClient.from('payment_submissions')
                .select('submission_id, payment_id, transfer_reference, status, review_reason, is_current, submitted_at')
                .eq('student_id', userId).eq('is_current', true),
            supabaseClient.rpc('can_submit_bank_payment')
        ]);

        const problem = studentRes.error || unitsRes.error || paymentsRes.error || submissionsRes.error || allowedRes.error;
        if (problem) throw problem;

        if (!studentRes.data) {
            showPageError('This page is for student accounts. Please log out and sign in with a student account.');
            return;
        }
        student = studentRes.data;
        units = unitsRes.data;
        payments = paymentsRes.data;
        submissions = submissionsRes.data || [];
        bankTransferAllowed = allowedRes.data === true;
        bankAccount = null;

        if (bankTransferAllowed) {
            const accountRes = await supabaseClient.rpc('get_bank_payment_account');
            if (accountRes.error) throw accountRes.error;
            bankAccount = accountRes.data;
            if (!bankAccount || !bankAccount.bank || !bankAccount.accountName || !bankAccount.accountNumber) {
                throw new Error('The bank-transfer account is unavailable. Do not make a transfer.');
            }
        }

        document.getElementById('side-name').textContent = student.name;
        document.getElementById('side-matric').textContent = student.matric_no;
        const notice = document.getElementById('payment-notice');
        if (notice) {
            notice.innerHTML = bankTransferAllowed
                ? '<strong>Bank transfer available</strong>Select Pay Now beside an unpaid fee, transfer the exact amount and submit your receipt for verification.'
                : '<strong>No payment required</strong>Bank transfer becomes available automatically when Library or Health / Clinic creates an unpaid fee for you.';
        }
        showPayments();
    } catch (err) {
        showPageError('Could not load your payments: ' + err.message);
    }
}

loadPayments();
