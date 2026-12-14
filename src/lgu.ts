import './lgu.css';
import { mountAdverseDataPage } from './adverse-data';
import { getSupabaseClient } from './supabase';

interface Profile {
    id: string;
    full_name: string;
    role: string;
    approval: string;
    municipality_pcode: string | null;
}

interface Municipality {
    adm3_pcode: string;
    name: string;
}

interface Barangay {
    adm4_pcode: string;
    name: string;
}

interface StressType {
    code: string;
    label: string;
}

interface ReportItem {
    report_id: number;
    barangay_pcode: string;
    stress_code: string;
    area_ha: number;
    farmers: number;
    season: string;
    year: number;
    barangays: { name: string }[] | null;
}

interface ReportFile {
    report_id: number;
    storage_path: string;
    file_name: string;
}

interface Report {
    id: number;
    status: string;
    notes: string | null;
    submitted_at: string;
    review_notes: string | null;
    items: ReportItem[];
    attachment: ReportFile | null;
    attachmentUrl: string | null;
    attachmentError: string | null;
}

interface SubmissionItem {
    barangay_pcode: string;
    stress_code: string;
    area_ha: number;
    farmers: number;
    season: string;
    year: number;
}

const maximumFileSize = 5 * 1024 * 1024;
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export function renderLguPage(): string {
    return `
        <section class="lgu-page public-page" aria-labelledby="lgu-title">
            <header class="lgu-heading">
                <div>
                    <p class="eyebrow">Local agriculture office</p>
                    <h1 id="lgu-title">LGU reporting</h1>
                    <p>Submit municipality-level rice stress observations and track their review status.</p>
                </div>
            </header>
            <div id="lgu-content">
                <div class="card" role="status"><p class="muted">Checking your LGU account...</p></div>
            </div>
            <section id="lgu-current-data" class="lgu-current-data" aria-label="Current published stress data" hidden>
                <div id="lgu-adverse-content">
                    <div class="card" role="status"><p class="muted">Loading your municipality's current stress data...</p></div>
                </div>
            </section>
        </section>`;
}

export function mountLguPage(): void {
    const rootElement = document.querySelector<HTMLElement>('#lgu-content');
    if (!rootElement) return;
    const root: HTMLElement = rootElement;

    let profile: Profile | null = null;
    let municipality: Municipality | null = null;
    let barangays: Barangay[] = [];
    let stressTypes: StressType[] = [];
    let reports: Report[] = [];
    let editingReport: Report | null = null;
    let message = '';
    let messageType: 'success' | 'error' = 'success';
    let loading = true;
    let submitting = false;
    let adverseTableMounted = false;

    root.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        if (target.closest('[data-lgu-signout]')) {
            void signOut();
            return;
        }
        if (target.closest('[data-lgu-retry]')) {
            void load();
            return;
        }
        if (target.closest('[data-lgu-add-item]')) {
            addItemRow();
            return;
        }
        const removeButton = target.closest<HTMLButtonElement>('[data-lgu-remove-item]');
        if (removeButton) {
            if (root.querySelectorAll('.lgu-item-row').length > 1) {
                removeButton.closest('.lgu-item-row')?.remove();
            }
            return;
        }
        const editButton = target.closest<HTMLButtonElement>('[data-lgu-edit]');
        if (editButton) {
            const report = reports.find((item) => item.id === Number(editButton.dataset.lguEdit));
            if (report) {
                editingReport = report;
                message = '';
                paint();
                root.querySelector('#lgu-report-form')?.scrollIntoView({
                    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                    block: 'start',
                });
            }
            return;
        }
        if (target.closest('[data-lgu-cancel-edit]')) {
            editingReport = null;
            message = '';
            paint();
        }
    });

    root.addEventListener('submit', (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || form.id !== 'lgu-report-form') return;
        event.preventDefault();
        void submit(form);
    });

    paint();
    void load();

    async function load(): Promise<boolean> {
        loading = true;
        message = '';
        paint();
        try {
            const client = getSupabaseClient();
            const { data: sessionData, error: sessionError } = await client.auth.getSession();
            if (sessionError) throw new Error(sessionError.message);
            const user = sessionData.session?.user;
            if (!user) {
                profile = null;
                loading = false;
                paint();
                return true;
            }

            const { data: profileData, error: profileError } = await client.from('profiles')
                .select('id,full_name,role,approval,municipality_pcode')
                .eq('id', user.id)
                .maybeSingle();
            if (profileError) throw new Error(profileError.message);
            if (!profileData) throw new Error('Your account profile could not be found.');
            profile = profileData as Profile;
            if (profile.role !== 'LGU') {
                loading = false;
                paint();
                return true;
            }
            if (profile.approval !== 'Approved' || !profile.municipality_pcode) {
                loading = false;
                paint();
                return true;
            }
            if (!adverseTableMounted) {
                const dataSection = document.querySelector<HTMLElement>('#lgu-current-data');
                if (dataSection) {
                    dataSection.hidden = false;
                    mountAdverseDataPage('#lgu-adverse-content', profile.municipality_pcode);
                    adverseTableMounted = true;
                }
            }

            const [municipalityResult, barangayResult, stressResult, reportResult] = await Promise.all([
                client.from('municipalities').select('adm3_pcode,name')
                    .eq('adm3_pcode', profile.municipality_pcode).single(),
                client.from('barangays').select('adm4_pcode,name')
                    .eq('municipality_pcode', profile.municipality_pcode).order('name'),
                client.from('stress_types').select('code,label').order('sort_order'),
                client.from('reports').select('id,status,notes,submitted_at,review_notes')
                    .eq('submitted_by', user.id).order('submitted_at', { ascending: false }).limit(100),
            ]);
            if (municipalityResult.error) throw new Error(municipalityResult.error.message);
            if (barangayResult.error) throw new Error(barangayResult.error.message);
            if (stressResult.error) throw new Error(stressResult.error.message);
            if (reportResult.error) throw new Error(reportResult.error.message);
            municipality = municipalityResult.data as Municipality;
            barangays = (barangayResult.data ?? []) as Barangay[];
            stressTypes = (stressResult.data ?? []) as StressType[];
            const reportRows = (reportResult.data ?? []) as Omit<Report, 'items' | 'attachment' | 'attachmentUrl' | 'attachmentError'>[];
            reports = reportRows.map((report) => ({
                ...report,
                items: [],
                attachment: null,
                attachmentUrl: null,
                attachmentError: null,
            }));

            if (reports.length) {
                const reportIds = reports.map((report) => report.id);
                const [itemsResult, filesResult] = await Promise.all([
                    client.from('report_items')
                        .select('report_id,barangay_pcode,stress_code,area_ha,farmers,season,year,barangays(name)')
                        .in('report_id', reportIds),
                    client.from('report_files').select('report_id,storage_path,file_name').in('report_id', reportIds),
                ]);
                if (itemsResult.error) throw new Error(itemsResult.error.message);
                if (filesResult.error) throw new Error(filesResult.error.message);
                for (const item of (itemsResult.data ?? []) as ReportItem[]) {
                    reports.find((report) => report.id === item.report_id)?.items.push(item);
                }
                for (const file of (filesResult.data ?? []) as ReportFile[]) {
                    const report = reports.find((item) => item.id === file.report_id);
                    if (!report) continue;
                    report.attachment = file;
                    const { data, error } = await client.storage.from('report-files')
                        .createSignedUrl(file.storage_path, 300);
                    if (error) {
                        report.attachmentError = error.message;
                    } else {
                        report.attachmentUrl = data.signedUrl;
                    }
                }
            }
            loading = false;
            paint();
            return true;
        } catch (error) {
            loading = false;
            message = errorMessage(error);
            messageType = 'error';
            paint();
            return false;
        }
    }

    function paint(): void {
        if (loading) {
            root.innerHTML = '<div class="card" role="status"><p class="muted">Loading your LGU workspace...</p></div>';
            return;
        }
        if (!profile) {
            root.innerHTML = `<section class="card lgu-access-state"><p class="eyebrow">Sign in required</p><h2>Access your reporting workspace</h2><p>Sign in with an LGU account to submit reports and see their review status.</p><a class="btn" href="#login">Sign in or register</a></section>`;
            return;
        }
        if (profile.role !== 'LGU') {
            root.innerHTML = `<section class="card lgu-access-state"><p class="eyebrow">LGU access only</p><h2>This workspace is for LGU accounts</h2><p>Your account does not have the LGU role.</p><a class="btn ghost" href="#home">Return to the public hub</a></section>`;
            return;
        }
        if (profile.approval !== 'Approved' || !profile.municipality_pcode) {
            const approvalText = profile.approval === 'Approved'
                ? 'Your account has no municipality assigned. Contact the project administrator.'
                : `Your account is ${escapeHtml(profile.approval.toLowerCase())} and cannot submit reports yet.`;
            root.innerHTML = `<section class="card lgu-access-state"><p class="eyebrow">Account approval</p><h2>Welcome, ${escapeHtml(profile.full_name)}</h2><p>${approvalText}</p><button class="btn ghost" type="button" data-lgu-signout>Sign out</button></section>`;
            return;
        }
        if (!municipality) {
            root.innerHTML = `<section class="card lgu-error" role="alert"><h2>Workspace unavailable</h2><p>${escapeHtml(message || 'Municipality reference data is missing.')}</p><button class="btn ghost sm" type="button" data-lgu-retry>Try again</button></section>`;
            return;
        }
        const pending = reports.filter((report) => report.status === 'Submitted').length;
        const returned = reports.filter((report) => report.status === 'Returned').length;
        const published = reports.filter((report) => report.status === 'Published').length;
        root.innerHTML = `
            <section class="lgu-welcome card">
                <div><p class="eyebrow">Your municipality</p><h2>${escapeHtml(municipality.name)}</h2><p>${escapeHtml(profile.full_name)} · reports are limited to your municipality</p></div>
                <div class="lgu-stats" aria-label="Report counts">
                    <div><strong>${pending}</strong><span>In review</span></div>
                    <div><strong>${returned}</strong><span>Returned</span></div>
                    <div><strong>${published}</strong><span>Published</span></div>
                </div>
                <button class="btn ghost sm" type="button" data-lgu-signout>Sign out</button>
            </section>
            <div class="lgu-layout">
                <section class="card lgu-form-card" aria-labelledby="lgu-form-title">
                    <div class="lgu-section-heading"><div><p class="eyebrow">${editingReport ? `Report #${editingReport.id}` : 'New submission'}</p><h2 id="lgu-form-title">${editingReport ? 'Update returned report' : 'Submit a stress report'}</h2></div></div>
                    ${editingReport?.review_notes ? `<p class="lgu-review-note"><strong>Reviewer feedback</strong>${escapeHtml(editingReport.review_notes)}</p>` : ''}
                    ${message ? `<p class="lgu-feedback lgu-feedback-${messageType}" role="${messageType === 'error' ? 'alert' : 'status'}">${escapeHtml(message)}</p>` : ''}
                    ${barangays.length && stressTypes.length ? renderForm() : `<p class="lgu-error" role="alert">Required reference data could not be loaded. ${barangays.length ? '' : 'No barangays are available for this municipality.'} ${stressTypes.length ? '' : 'No stress types are available.'}</p>`}
                </section>
                <section class="card lgu-reports-card" aria-labelledby="lgu-reports-title">
                    <div class="lgu-section-heading"><div><p class="eyebrow">Submission history</p><h2 id="lgu-reports-title">My reports</h2></div><button class="btn ghost sm" type="button" data-lgu-retry>Refresh</button></div>
                    ${renderReports()}
                </section>
            </div>`;
    }

    function renderForm(): string {
        const initialItems = editingReport?.items ?? [];
        return `<form id="lgu-report-form" class="lgu-form">
            <p class="lgu-form-intro">Only barangays in ${escapeHtml(municipality?.name ?? 'your municipality')} are selectable. Reports are reviewed by the Department of Agriculture before publication.</p>
            <div class="field"><label for="lgu-notes">Report notes <span class="lgu-optional">(optional)</span></label><textarea id="lgu-notes" name="notes" rows="3" maxlength="2000">${escapeHtml(editingReport?.notes ?? '')}</textarea></div>
            <fieldset class="lgu-items"><legend>Barangay stress observations</legend>
                <div class="lgu-item-head" aria-hidden="true"><span>Barangay</span><span>Stress type</span><span>Area (ha)</span><span>Farmers</span><span>Season</span><span>Year</span><span></span></div>
                <div id="lgu-item-rows">${initialItems.length ? initialItems.map(renderItemRow).join('') : renderItemRow()}</div>
                <button class="btn ghost sm" type="button" data-lgu-add-item>Add another barangay</button>
            </fieldset>
            ${editingReport
                ? `<p class="lgu-file-note">The existing attachment will remain with this report.</p>`
                : `<div class="field"><label for="lgu-file">Supporting file <span class="lgu-required">Required</span></label><input id="lgu-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" required /><small class="muted">PDF, JPG, or PNG · up to 5 MB</small></div>`}
            <div class="lgu-form-actions">
                ${editingReport ? '<button class="btn ghost" type="button" data-lgu-cancel-edit>Cancel</button>' : ''}
                <button class="btn" type="submit"${submitting ? ' disabled aria-busy="true"' : ''}>${submitting ? 'Submitting…' : editingReport ? 'Resubmit report' : 'Submit for review'}</button>
            </div>
        </form>`;
    }

    function renderItemRow(item?: ReportItem): string {
        const barangayOptions = barangays.map((barangay) => `<option value="${escapeHtml(barangay.adm4_pcode)}"${item?.barangay_pcode === barangay.adm4_pcode ? ' selected' : ''}>${escapeHtml(barangay.name)}</option>`).join('');
        const stressOptions = stressTypes.map((stress) => `<option value="${escapeHtml(stress.code)}"${item?.stress_code === stress.code ? ' selected' : ''}>${escapeHtml(stress.label)}</option>`).join('');
        return `<div class="lgu-item-row">
            <div class="field"><label class="lgu-mobile-label">Barangay</label><select name="barangay_pcode" required><option value="">Select barangay</option>${barangayOptions}</select></div>
            <div class="field"><label class="lgu-mobile-label">Stress type</label><select name="stress_code" required><option value="">Select stress</option>${stressOptions}</select></div>
            <div class="field"><label class="lgu-mobile-label">Area (ha)</label><input name="area_ha" type="number" min="0.01" step="0.01" required value="${item ? escapeHtml(String(item.area_ha)) : ''}" /></div>
            <div class="field"><label class="lgu-mobile-label">Farmers</label><input name="farmers" type="number" min="0.1" step="0.1" required value="${item ? escapeHtml(String(item.farmers)) : ''}" /></div>
            <div class="field"><label class="lgu-mobile-label">Season</label><select name="season" required><option value="Wet"${item?.season === 'Wet' ? ' selected' : ''}>Wet</option><option value="Dry"${item?.season === 'Dry' ? ' selected' : ''}>Dry</option></select></div>
            <div class="field"><label class="lgu-mobile-label">Year</label><input name="year" type="number" min="2000" max="2035" step="1" required value="${item ? escapeHtml(String(item.year)) : new Date().getFullYear()}" /></div>
            <button class="btn ghost sm lgu-remove-item" type="button" data-lgu-remove-item aria-label="Remove barangay row">Remove</button>
        </div>`;
    }

    function renderReports(): string {
        if (!reports.length) {
            return '<div class="lgu-empty" role="status"><h3>No reports yet</h3><p>Your submitted reports will appear here with their review status.</p></div>';
        }
        return `<div class="lgu-report-list">${reports.map((report) => `
            <article class="lgu-report">
                <div class="lgu-report-heading"><div><span class="lgu-status lgu-status-${escapeHtml(report.status.toLowerCase())}">${escapeHtml(report.status)}</span><h3>Report #${report.id}</h3></div><time datetime="${escapeHtml(report.submitted_at)}">${escapeHtml(new Date(report.submitted_at).toLocaleDateString())}</time></div>
                ${report.notes ? `<p class="lgu-report-notes">${escapeHtml(report.notes)}</p>` : ''}
                ${report.review_notes && report.status === 'Returned' ? `<p class="lgu-review-note"><strong>Reviewer feedback</strong>${escapeHtml(report.review_notes)}</p>` : ''}
                <ul class="lgu-report-items">${report.items.map((item) => `<li><strong>${escapeHtml(item.barangays?.[0]?.name ?? item.barangay_pcode)}</strong><span>${escapeHtml(item.stress_code)} · ${numberFormat.format(item.area_ha)} ha · ${numberFormat.format(item.farmers)} farmers · ${escapeHtml(item.season)} ${item.year}</span></li>`).join('')}</ul>
                ${report.attachment ? report.attachmentUrl
                    ? `<a class="lgu-attachment" href="${escapeHtml(report.attachmentUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(report.attachment.file_name)} <span aria-hidden="true">↗</span></a>`
                    : `<p class="lgu-file-note" role="status">Attachment unavailable: ${escapeHtml(report.attachmentError ?? 'a secure download link could not be created.')}</p>`
                    : ''}
                ${report.status === 'Returned' ? `<button class="btn ghost sm" type="button" data-lgu-edit="${report.id}">Edit and resubmit</button>` : ''}
            </article>`).join('')}</div>`;
    }

    function addItemRow(): void {
        const rows = root.querySelector<HTMLElement>('#lgu-item-rows');
        if (!rows) return;
        rows.insertAdjacentHTML('beforeend', renderItemRow());
        rows.lastElementChild?.querySelector<HTMLSelectElement>('select')?.focus();
    }

    async function submit(form: HTMLFormElement): Promise<void> {
        if (!profile || !municipality) return;
        if (!form.reportValidity()) return;
        message = '';
        const items = readItems(form);
        const notes = String(new FormData(form).get('notes') ?? '').trim();
        const fileInput = form.querySelector<HTMLInputElement>('#lgu-file');
        const file = fileInput?.files?.[0] ?? null;
        if (!items.length) {
            message = 'Add at least one complete barangay observation.';
            messageType = 'error';
            paint();
            return;
        }
        if (!editingReport && !file) {
            message = 'Choose a supporting PDF, JPG, or PNG file.';
            messageType = 'error';
            paint();
            return;
        }
        if (file && (file.size > maximumFileSize || !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))) {
            message = 'The supporting file must be a PDF, JPG, or PNG no larger than 5 MB.';
            messageType = 'error';
            paint();
            return;
        }
        submitting = true;
        paint();
        let uploadedPath: string | null = null;
        try {
            const client = getSupabaseClient();
            if (editingReport) {
                const { error } = await client.rpc('rpc_lgu_resubmit_report', {
                    p_report_id: editingReport.id,
                    p_notes: notes || null,
                    p_items: items,
                });
                if (error) throw new Error(error.message);
            } else {
                if (!file) throw new Error('Select a supporting file before submitting.');
                const extension = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : 'jpg';
                uploadedPath = `${profile.id}/${crypto.randomUUID()}.${extension}`;
                const { error: uploadError } = await client.storage.from('report-files').upload(uploadedPath, file, {
                    contentType: file.type,
                    upsert: false,
                });
                if (uploadError) throw new Error(uploadError.message);
                const { error } = await client.rpc('rpc_lgu_submit_report', {
                    p_notes: notes || null,
                    p_items: items,
                    p_file_path: uploadedPath,
                    p_file_name: file.name,
                    p_mime_type: file.type,
                    p_size_bytes: file.size,
                });
                if (error) throw new Error(error.message);
            }
            editingReport = null;
            submitting = false;
            message = 'Your report was submitted for review.';
            messageType = 'success';
            const refreshed = await load();
            if (refreshed) {
                message = 'Your report was submitted for review.';
                messageType = 'success';
                paint();
            }
        } catch (error) {
            if (uploadedPath) {
                const { error: cleanupError } = await getSupabaseClient().storage.from('report-files').remove([uploadedPath]);
                if (cleanupError) {
                    message = `${errorMessage(error)} The uploaded file could not be removed: ${cleanupError.message}`;
                } else {
                    message = errorMessage(error);
                }
            } else {
                message = errorMessage(error);
            }
            submitting = false;
            messageType = 'error';
            paint();
        }
    }

    function readItems(form: HTMLFormElement): SubmissionItem[] {
        const rows = [...form.querySelectorAll<HTMLElement>('.lgu-item-row')];
        return rows.map((row) => ({
            barangay_pcode: String(row.querySelector<HTMLSelectElement>('[name="barangay_pcode"]')?.value ?? ''),
            stress_code: String(row.querySelector<HTMLSelectElement>('[name="stress_code"]')?.value ?? ''),
            area_ha: Number(row.querySelector<HTMLInputElement>('[name="area_ha"]')?.value),
            farmers: Number(row.querySelector<HTMLInputElement>('[name="farmers"]')?.value),
            season: String(row.querySelector<HTMLSelectElement>('[name="season"]')?.value ?? ''),
            year: Number(row.querySelector<HTMLInputElement>('[name="year"]')?.value),
        })).filter((item) => item.barangay_pcode && item.stress_code
            && Number.isFinite(item.area_ha) && item.area_ha > 0
            && Number.isFinite(item.farmers) && item.farmers > 0
            && ['Wet', 'Dry'].includes(item.season)
            && Number.isInteger(item.year) && item.year >= 2000 && item.year <= 2035);
    }

    async function signOut(): Promise<void> {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) {
            message = error.message;
            messageType = 'error';
            paint();
            return;
        }
        window.location.hash = '#login';
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'An unexpected error occurred.';
}

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    })[character] ?? character);
}
