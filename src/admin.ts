import './admin.css';
import { getSupabaseClient } from './supabase';

type AdminSection = 'overview' | 'data' | 'applications' | 'reports' | 'copy-requests' | 'audit';

interface AdminOverviewSummary {
    physical_rice_area_ha: number | null;
    total_affected_area_ha: number;
    affected_farmers: number;
    record_count: number;
}

interface AdminProvinceTotal {
    province_name: string;
    physical_rice_area_ha: number | null;
    total_affected_area_ha: number;
}

interface AdminStressTotal {
    stress_code: string;
    stress_label: string;
    stress_color: string;
    total_area_ha: number;
}

interface Dataset {
    id: number;
    name: string;
    snapshot_date: string | null;
    valid_on: string | null;
}

interface StressRecord {
    id: number;
    dataset_id: number | null;
    barangay_pcode: string;
    stress_code: string;
    area_ha: number;
    farmers: number;
}

interface Profile {
    id: string;
    full_name: string;
    role: string;
    approval: string;
    municipality_pcode: string | null;
    requested_municipality_pcode: string | null;
    created_at: string;
}

interface ApplicationMunicipality {
    adm3_pcode: string;
    name: string;
    province_pcode: string;
}

interface ApplicationProvince {
    adm2_pcode: string;
    name: string;
}

interface Report {
    id: number;
    municipality_pcode: string;
    submitted_by: string;
    status: string;
    notes: string | null;
    submitted_at: string;
    review_notes: string | null;
}

interface ReportItem {
    id: number;
    report_id: number;
    barangay_pcode: string;
    stress_code: string;
    area_ha: number;
    farmers: number;
    season: string;
    year: number;
}

interface ReportFile {
    report_id: number;
    storage_path: string;
    file_name: string;
    mime_type: string;
    size_bytes: number;
}

interface SignedReportFile {
    file: ReportFile;
    url: string;
}

interface AuditEntry {
    id: number;
    actor_id: string | null;
    report_id: number | null;
    action: string;
    detail: string | null;
    created_at: string;
}

interface VerifiedCopyRequest {
    id: number;
    email: string;
    full_name: string;
    sector: string;
    sector_other: string | null;
    purpose: string;
    purpose_other: string | null;
    acknowledged: boolean;
    request_scope: Record<string, string | null>;
    status: string;
    decision_note: string | null;
    created_at: string;
}

interface UploadRecord {
    barangay_pcode: string;
    stress_code: string;
    area_ha: number;
    farmers: number;
}

interface UploadedCsv {
    records: UploadRecord[];
    rowCount: number;
    barangays: number;
    farmers: number;
    area: number;
}

interface CsvCategory {
    code: string;
    farmersColumns: string[];
    areaColumns: string[];
}

const categories: CsvCategory[] = [
    { code: 'F', farmersColumns: ['Flood_No', 'Flood - No'], areaColumns: ['Flood_Area', 'Flood - Ar'] },
    { code: 'S', farmersColumns: ['Salt_Aff_No', 'Salt Affec'], areaColumns: ['Salt_Aff_Area', 'Salt Aff_1'] },
    { code: 'D', farmersColumns: ['Drought_No', 'Drought -'], areaColumns: ['Drought_Area', 'Drought _1'] },
    { code: 'FD', farmersColumns: ['FD_No', 'Flood and'], areaColumns: ['FD_Area', 'Flood an_1'] },
    { code: 'FS', farmersColumns: ['FS_No', 'Flood an_2'], areaColumns: ['FS_Area', 'Flood an_3'] },
    { code: 'SD', farmersColumns: ['DS_No', 'Drought an'], areaColumns: ['DS_Area', 'Drought _2'] },
    { code: 'FSD', farmersColumns: ['MS_No', 'Multiple S'], areaColumns: ['MS_Area', 'Multiple_1'] },
];

const csvTemplateHeaders = [
    'ADM_PCODE_2', 'Province', 'ADM_PCODE_3', 'Municipality', 'ADM_PCODE_4', 'Barangay', 'ADM4_REF',
    ...categories.flatMap((category) => [category.farmersColumns[0], category.areaColumns[0]]),
    'Total_Area', 'Total_No',
];

const pageSize = 50;
const h = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character] ?? character));

export function renderAdminPage(): string {
    return `
        <div class="admin-console">
            <button class="admin-backdrop" type="button" data-sidebar-backdrop aria-label="Close admin navigation"></button>
            <aside class="admin-sidebar" aria-label="Admin dashboard navigation">
                <a class="admin-brand" href="#home">
                    <img src="/images/logo-da.png" alt="" width="42" height="42" />
                    <span><small>DA REGION V · ADMIN</small><strong>Bicol Rice Hub</strong></span>
                </a>
                <nav class="admin-navigation">
                    <p class="admin-nav-heading">Core operations</p>
                    <button class="admin-nav-item is-active" type="button" data-admin-tab="overview" aria-current="page" disabled><span aria-hidden="true">⌂</span>Overview dashboard</button>
                    <button class="admin-nav-item" type="button" data-admin-tab="data" disabled><span aria-hidden="true">▤</span>Published records</button>
                    <button class="admin-nav-item" type="button" data-admin-tab="reports" disabled><span aria-hidden="true">✓</span>Field submissions</button>
                    <p class="admin-nav-heading">Governance</p>
                    <button class="admin-nav-item" type="button" data-admin-tab="applications" disabled><span aria-hidden="true">♙</span>LGU registrations</button>
                    <button class="admin-nav-item" type="button" data-admin-tab="copy-requests" disabled><span aria-hidden="true">▧</span>Verified-copy requests</button>
                    <button class="admin-nav-item" type="button" data-admin-tab="audit" disabled><span aria-hidden="true">◷</span>Audit log &amp; data checks</button>
                </nav>
                <div class="admin-sidebar-note">
                    <span class="admin-online-dot" aria-hidden="true"></span>
                    <div><strong>Connected workspace</strong><small>Live reference data and admin actions</small></div>
                </div>
            </aside>
            <div class="admin-workspace">
                <header class="admin-topbar">
                    <button type="button" class="admin-menu-toggle" data-sidebar-toggle aria-expanded="false" aria-label="Open admin navigation">☰</button>
                    <div class="admin-topbar-title">
                        <span>Department of Agriculture Region 5</span>
                        <strong>Bicol Rice Stress Prone Information Hub</strong>
                    </div>
                    <div class="admin-topbar-actions">
                        <button class="btn ghost sm" type="button" data-admin-tab="reports" disabled>Review submissions</button>
                        <button class="btn sm" type="button" data-admin-logout disabled>Log out</button>
                    </div>
                </header>
                <main class="admin-main">
                    <section id="admin-root" class="admin-root" aria-live="polite">
                        <div class="admin-loading" role="status">Checking administrator access…</div>
                    </section>
                    <footer class="admin-footer">DA Regional Field Office V · San Agustin, Pili, Camarines Sur</footer>
                </main>
            </div>
        </div>`;
}

export function mountAdminPage(): void {
    const root = document.querySelector<HTMLElement>('#admin-root');
    const frame = root?.closest<HTMLElement>('.admin-console');
    if (!root || !frame) return;
    const adminRoot = root;
    const adminFrame = frame;

    let activeSection: AdminSection = 'overview';
    let datasets: Dataset[] = [];
    let selectedDataset = '';
    let stressCode = '';
    let searchTerm = '';
    let records: StressRecord[] = [];
    let page = 0;
    let pendingUpload: UploadedCsv | null = null;
    let uploadName = '';
    let profileNames = new Map<string, string>();
    let openReports: Report[] = [];
    let publishedReports: Report[] = [];
    let reportItemsById = new Map<number, ReportItem[]>();
    let reportFilesById = new Map<number, SignedReportFile[]>();
    let reportView: 'board' | 'list' = 'board';
    let applicationProfiles: Profile[] = [];
    let applicationMunicipalities: ApplicationMunicipality[] = [];
    let applicationProvinceNames = new Map<string, string>();
    let applicationSearch = '';
    let applicationStatus = 'Pending';
    let adminAuthorized = false;

    const client = getSupabaseClient();

    adminFrame.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('[data-sidebar-toggle]')) {
            const open = adminFrame.classList.toggle('is-sidebar-open');
            adminFrame.querySelector('[data-sidebar-toggle]')?.setAttribute('aria-expanded', String(open));
            return;
        }
        if (target.closest('[data-sidebar-backdrop]')) {
            adminFrame.classList.remove('is-sidebar-open');
            adminFrame.querySelector('[data-sidebar-toggle]')?.setAttribute('aria-expanded', 'false');
            return;
        }
        const navButton = target.closest<HTMLButtonElement>('[data-admin-tab]');
        const logoutButton = target.closest<HTMLButtonElement>('[data-admin-logout]');
        if (logoutButton && adminAuthorized) {
            void logoutAdmin(logoutButton);
            return;
        }
        if (!navButton || !adminAuthorized) return;
        const section = navButton.dataset.adminTab;
        if (section !== 'overview' && section !== 'data' && section !== 'applications'
            && section !== 'reports' && section !== 'copy-requests' && section !== 'audit') return;
        activeSection = section;
        page = 0;
        syncNavigation();
        adminFrame.classList.remove('is-sidebar-open');
        adminFrame.querySelector('[data-sidebar-toggle]')?.setAttribute('aria-expanded', 'false');
        void loadSection();
    });

    adminRoot.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        const viewButton = target.closest<HTMLButtonElement>('[data-report-view]');
        if (viewButton && (viewButton.dataset.reportView === 'board' || viewButton.dataset.reportView === 'list')) {
            reportView = viewButton.dataset.reportView;
            paintReports();
            return;
        }

        if (target.closest('[data-admin-retry]')) {
            void loadSection();
            return;
        }
        if (target.closest('[data-applications-refresh]')) {
            void loadSection();
            return;
        }

        const save = target.closest<HTMLButtonElement>('[data-save-record]');
        if (save) void saveRecord(save);
        const decision = target.closest<HTMLButtonElement>('[data-application-decision]');
        if (decision) void decideApplication(decision);
        const reportDecision = target.closest<HTMLButtonElement>('[data-report-decision]');
        if (reportDecision) void decideReport(reportDecision);
        const copyDecision = target.closest<HTMLButtonElement>('[data-copy-request-decision]');
        if (copyDecision) void decideCopyRequest(copyDecision);
        if (target.closest('[data-export-report]')) exportFilteredRecords();
        if (target.closest('[data-download-csv-template]')) downloadCsvTemplate();
        if (target.closest('[data-replace-dataset]')) void replaceDataset();

        const pageButton = target.closest<HTMLButtonElement>('[data-page-delta]');
        if (pageButton) {
            page = Math.max(0, page + Number(pageButton.dataset.pageDelta ?? 0));
            paintData();
        }
    });

    adminRoot.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof HTMLSelectElement && target.name === 'admin-dataset') {
            selectedDataset = target.value;
            page = 0;
            pendingUpload = null;
            void loadRecords();
        } else if (target instanceof HTMLSelectElement && target.name === 'admin-stress') {
            stressCode = target.value;
            page = 0;
            paintData();
        } else if (target instanceof HTMLInputElement && target.name === 'admin-search') {
            searchTerm = target.value.trim().toLowerCase();
            page = 0;
            paintData();
        } else if (target instanceof HTMLInputElement && target.name === 'application-search') {
            applicationSearch = target.value.trim().toLowerCase();
            paintApplications();
        } else if (target instanceof HTMLSelectElement && target.name === 'application-status') {
            applicationStatus = target.value;
            paintApplications();
        } else if (target instanceof HTMLInputElement && target.matches('[data-csv-file]')) {
            void selectAndParseCsv();
        }
    });

    adminRoot.addEventListener('input', (event) => {
        const target = event.target;
        if (target instanceof HTMLInputElement && target.name === 'admin-search') {
            searchTerm = target.value.trim().toLowerCase();
            page = 0;
            paintData();
            const search = adminRoot.querySelector<HTMLInputElement>('[name="admin-search"]');
            search?.focus();
            if (search) search.setSelectionRange(search.value.length, search.value.length);
        } else if (target instanceof HTMLInputElement && target.name === 'application-search') {
            applicationSearch = target.value.trim().toLowerCase();
            paintApplications();
            const search = adminRoot.querySelector<HTMLInputElement>('[name="application-search"]');
            search?.focus();
            if (search) search.setSelectionRange(search.value.length, search.value.length);
        }
    });

    adminRoot.addEventListener('submit', (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || !form.matches('[data-report-note-form]')) return;
        event.preventDefault();
    });

    void initialize();

    async function initialize(): Promise<void> {
        if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'field-submissions') {
            const { renderFieldSubmissionsPreview } = await import('./admin-preview');
            adminRoot.innerHTML = renderFieldSubmissionsPreview();
            return;
        }
        setLoading('Checking administrator access…');
        try {
            const { data: sessionData, error: sessionError } = await client.auth.getSession();
            if (sessionError) throw new Error(sessionError.message);
            const user = sessionData.session?.user;
            if (!user) {
                adminRoot.innerHTML = accessMessage('Please sign in with an approved administrator account.', '#login');
                return;
            }

            const { data: profileData, error: profileError } = await client
                .from('profiles').select('role,approval').eq('id', user.id).maybeSingle();
            if (profileError) throw new Error(profileError.message);
            const profile = profileData as { role: string; approval: string } | null;
            if (profile?.role !== 'Admin' || profile.approval !== 'Approved') {
                adminRoot.innerHTML = accessMessage('This page is available only to approved administrator accounts.', '#home');
                return;
            }

            adminAuthorized = true;
            adminFrame.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((button) => {
                button.disabled = false;
            });
            const logoutButton = adminFrame.querySelector<HTMLButtonElement>('[data-admin-logout]');
            if (logoutButton) logoutButton.disabled = false;
            await loadDatasets();
            await loadSection();
        } catch (error) {
            setError(`Administrator dashboard could not be loaded: ${message(error)}`);
        }
    }

    async function loadDatasets(): Promise<void> {
        const { data, error } = await client.from('datasets')
            .select('id,name,snapshot_date,valid_on').order('id', { ascending: false });
        if (error) throw new Error(error.message);
        datasets = (data ?? []) as Dataset[];
        selectedDataset = String(datasets[0]?.id ?? '');
    }

    async function loadSection(): Promise<void> {
        setLoading(`Loading ${activeSectionLabel()}…`);
        try {
            if (activeSection === 'overview') {
                await loadOverview();
            } else if (activeSection === 'data') {
                await loadRecords();
            } else if (activeSection === 'applications') {
                await loadApplications();
            } else if (activeSection === 'reports') {
                await loadReports();
            } else if (activeSection === 'copy-requests') {
                await loadCopyRequests();
            } else {
                await loadAudit();
            }
        } catch (error) {
            setError(`${activeSectionLabel()} could not be loaded: ${message(error)}`);
        }
    }

    async function loadOverview(): Promise<void> {
        const [summaryResult, provinceResult, stressResult] = await Promise.all([
            client.from('v_home_summary')
                .select('physical_rice_area_ha,total_affected_area_ha,affected_farmers,record_count').single(),
            client.from('v_province_totals')
                .select('province_name,physical_rice_area_ha,total_affected_area_ha').order('province_name'),
            client.from('v_stress_type_totals')
                .select('stress_code,stress_label,stress_color,total_area_ha').order('sort_order'),
        ]);
        const error = summaryResult.error ?? provinceResult.error ?? stressResult.error;
        if (error) throw new Error(error.message);
        const summary = summaryResult.data as AdminOverviewSummary | null;
        const provinces = (provinceResult.data ?? []) as AdminProvinceTotal[];
        const stressTypes = (stressResult.data ?? []) as AdminStressTotal[];
        if (!summary) throw new Error('The overview totals are not available.');
        paintOverview(summary, provinces, stressTypes);
    }

    function paintOverview(summary: AdminOverviewSummary, provinces: AdminProvinceTotal[], stressTypes: AdminStressTotal[]): void {
        const maximumProvinceArea = Math.max(1, ...provinces.map((province) => Number(province.total_affected_area_ha) || 0));
        const maximumStressArea = Math.max(1, ...stressTypes.map((stress) => Number(stress.total_area_ha) || 0));
        adminRoot.innerHTML = `
            <section class="admin-page-heading">
                <div><p class="admin-eyebrow">Regional overview</p><h1>Overview dashboard</h1><p>Published rice stress data across the six Bicol provinces.</p></div>
                <span class="admin-live-badge"><span aria-hidden="true"></span>Live data</span>
            </section>
            <section class="admin-kpi-grid" aria-label="Regional key figures">
                ${overviewCard('Total affected area', summary.total_affected_area_ha, 'hectares in published records', 'area')}
                ${overviewCard('Affected farmers', summary.affected_farmers, 'farmers represented', 'farmers')}
                ${overviewCard('Physical rice area', summary.physical_rice_area_ha, 'hectares in reference data', 'land')}
                ${overviewCard('Published records', summary.record_count, 'barangay stress entries', 'records')}
            </section>
            <section class="admin-overview-grid">
                <article class="admin-chart-card">
                    <div class="admin-card-heading"><div><p class="admin-eyebrow">Province comparison</p><h2>Rice stress exposure</h2></div><span class="admin-chart-unit">Affected hectares</span></div>
                    ${provinces.length ? `<div class="admin-bar-list">${provinces.map((province) => {
                        const area = Number(province.total_affected_area_ha) || 0;
                        const physical = Number(province.physical_rice_area_ha) || 0;
                        return `<div class="admin-bar-row"><div class="admin-bar-label"><span>${h(province.province_name)}</span><strong>${formatNumber(area)} ha</strong></div><div class="admin-bar-track" role="img" aria-label="${h(province.province_name)}: ${formatNumber(area)} affected hectares"><span style="width:${Math.min(100, area / maximumProvinceArea * 100)}%"></span></div><small>${physical > 0 ? `${formatNumber(area / physical * 100)}% of reference rice area` : 'Reference area unavailable'}</small></div>`;
                    }).join('')}</div>` : '<p class="admin-empty" role="status">No province totals are available.</p>'}
                </article>
                <article class="admin-chart-card">
                    <div class="admin-card-heading"><div><p class="admin-eyebrow">Published records</p><h2>By stress type</h2></div><span class="admin-chart-unit">Affected hectares</span></div>
                    ${stressTypes.length ? `<div class="admin-bar-list">${stressTypes.map((stress) => {
                        const area = Number(stress.total_area_ha) || 0;
                        return `<div class="admin-bar-row"><div class="admin-bar-label"><span><i class="admin-stress-dot" style="--stress-color:${safeColor(stress.stress_color)}"></i>${h(stress.stress_label)}</span><strong>${formatNumber(area)} ha</strong></div><div class="admin-bar-track admin-bar-track-stress" role="img" aria-label="${h(stress.stress_label)}: ${formatNumber(area)} affected hectares"><span style="width:${Math.min(100, area / maximumStressArea * 100)}%;--stress-color:${safeColor(stress.stress_color)}"></span></div><small>${h(stress.stress_code)} · ${summary.total_affected_area_ha > 0 ? `${formatNumber(area / summary.total_affected_area_ha * 100)}% of affected area` : 'No published area'}</small></div>`;
                    }).join('')}</div>` : '<p class="admin-empty" role="status">No stress totals are available.</p>'}
                </article>
            </section>
            <section class="admin-quick-links" aria-label="Admin shortcuts">
                <button type="button" data-admin-tab="data"><span aria-hidden="true">▤</span><strong>Manage stress data</strong><small>Edit records or replace a dataset from CSV</small></button>
                <button type="button" data-admin-tab="reports"><span aria-hidden="true">✓</span><strong>Review field submissions</strong><small>Publish or return LGU updates</small></button>
                <button type="button" data-admin-tab="applications"><span aria-hidden="true">♙</span><strong>LGU account requests</strong><small>Approve or reject registrations</small></button>
            </section>`;
    }

    function overviewCard(label: string, value: number | null, detail: string, icon: string): string {
        return `<article class="admin-kpi-card"><div class="admin-kpi-top"><span>${h(label)}</span><span class="admin-kpi-icon" data-icon="${h(icon)}" aria-hidden="true">${icon === 'area' ? '◫' : icon === 'farmers' ? '♙' : icon === 'land' ? '⌂' : '▤'}</span></div><strong>${value === null ? '—' : formatNumber(value)}</strong><small>${h(detail)}</small></article>`;
    }

    function safeColor(value: string): string {
        return /^#[0-9a-f]{6}$/i.test(value) ? value : '#4ade80';
    }

    async function loadRecords(): Promise<void> {
        if (!selectedDataset) {
            records = [];
            paintData();
            return;
        }
        setLoading('Loading dataset records…');
        const result: StressRecord[] = [];
        for (let from = 0; ; from += 1000) {
            const { data, error } = await client.from('stress_records')
                .select('id,dataset_id,barangay_pcode,stress_code,area_ha,farmers')
                .eq('dataset_id', Number(selectedDataset))
                .order('id')
                .range(from, from + 999);
            if (error) throw new Error(error.message);
            const batch = (data ?? []) as StressRecord[];
            result.push(...batch);
            if (batch.length < 1000) break;
        }
        records = result;
        paintData();
    }

    function paintData(): void {
        const selected = datasets.find((dataset) => String(dataset.id) === selectedDataset);
        const filtered = records.filter((record) =>
            (!stressCode || record.stress_code === stressCode)
            && (!searchTerm || record.barangay_pcode.toLowerCase().includes(searchTerm)
                || record.stress_code.toLowerCase().includes(searchTerm)),
        );
        const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
        page = Math.min(page, pages - 1);
        const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
        adminRoot.innerHTML = `
            <section class="admin-panel">
                <div class="admin-toolbar">
                    <label>Dataset
                        <select name="admin-dataset" aria-label="Dataset to manage">
                            ${datasets.map((dataset) => `<option value="${dataset.id}"${String(dataset.id) === selectedDataset ? ' selected' : ''}>${h(dataset.name)}${dataset.snapshot_date ? ` · ${h(dataset.snapshot_date)}` : ''}</option>`).join('')}
                        </select>
                    </label>
                    <label>Stress type
                        <select name="admin-stress" aria-label="Filter by stress type">
                            <option value="">All types</option>${['F', 'S', 'D', 'FD', 'FS', 'SD', 'FSD'].map((code) =>
                                `<option value="${code}"${stressCode === code ? ' selected' : ''}>${code}</option>`,
                            ).join('')}
                        </select>
                    </label>
                    <label class="admin-search">Search code
                        <input name="admin-search" type="search" value="${h(searchTerm)}" placeholder="Barangay PSA code" />
                    </label>
                    <button class="btn ghost" type="button" data-export-report>Export filtered CSV</button>
                </div>
                <div class="admin-data-summary">
                    <span><strong>${formatInteger(records.length)}</strong> records</span>
                    <span>${h(selected?.name ?? 'No dataset selected')}</span>
                    <span>${formatInteger(filtered.length)} matching filters</span>
                </div>
                ${records.length === 0 ? '<p class="admin-empty" role="status">No stress records are available in this dataset.</p>' : `
                    <div class="admin-table-wrap"><table class="admin-table">
                        <thead><tr><th>Barangay code</th><th>Stress type</th><th>Area (ha)</th><th>Farmers</th><th>Action</th></tr></thead>
                        <tbody>${visible.map((record) => `<tr data-record-id="${record.id}">
                            <td class="mono">${h(record.barangay_pcode)}</td><td>${h(record.stress_code)}</td>
                            <td><input aria-label="Area hectares for ${h(record.barangay_pcode)} ${h(record.stress_code)}" data-area type="number" min="0" step="0.01" value="${h(record.area_ha)}" /></td>
                            <td><input aria-label="Farmers for ${h(record.barangay_pcode)} ${h(record.stress_code)}" data-farmers type="number" min="0" step="0.1" value="${h(record.farmers)}" /></td>
                            <td><button type="button" class="btn sm" data-save-record="${record.id}">Save</button></td>
                        </tr>`).join('')}</tbody>
                    </table></div>
                    <div class="admin-pagination"><button class="btn ghost sm" type="button" data-page-delta="-1"${page === 0 ? ' disabled' : ''}>Previous</button>
                    <span>Page ${page + 1} of ${pages}</span>
                    <button class="btn ghost sm" type="button" data-page-delta="1"${page + 1 >= pages ? ' disabled' : ''}>Next</button></div>
                `}
                <section class="admin-upload">
                    <h2>Replace dataset records</h2>
                    <p class="muted">Upload the wide barangay CSV. Existing records in the selected dataset will be replaced in one transaction. The dataset itself remains in place.</p>
                    <div class="admin-upload-actions">
                        <button class="btn ghost" type="button" data-download-csv-template>Download CSV template</button>
                        <label class="btn ghost" for="admin-csv-file">Choose CSV file</label>
                        <input id="admin-csv-file" type="file" accept=".csv,text/csv" data-csv-file />
                        <button class="btn danger" type="button" data-replace-dataset${pendingUpload ? '' : ' disabled'}>Replace dataset records</button>
                    </div>
                    <p class="muted">Use one row per barangay and its 12-character PSA code. Fill in stress farmers and area columns; each row's totals must equal the sum of its categories. Blank numeric cells count as zero.</p>
                    <div class="admin-upload-preview" role="status" aria-live="polite">
                        ${pendingUpload ? `<strong>${h(uploadName)}</strong>: ${formatInteger(pendingUpload.rowCount)} CSV rows, ${formatInteger(pendingUpload.barangays)} barangays with stress, ${formatInteger(pendingUpload.records.length)} stress entries, ${formatNumber(pendingUpload.farmers)} farmers, ${formatNumber(pendingUpload.area)} ha.` : '<span class="muted">No CSV selected.</span>'}
                    </div>
                </section>
            </section>`;
    }

    async function saveRecord(button: HTMLButtonElement): Promise<void> {
        const row = button.closest<HTMLTableRowElement>('tr[data-record-id]');
        if (!row) return;
        const area = row.querySelector<HTMLInputElement>('[data-area]')?.value;
        const farmers = row.querySelector<HTMLInputElement>('[data-farmers]')?.value;
        const areaValue = Number(area);
        const farmerValue = Number(farmers);
        if (!Number.isFinite(areaValue) || areaValue < 0 || !Number.isFinite(farmerValue) || farmerValue < 0) {
            showStatus('Enter valid non-negative area and farmer values.', true);
            return;
        }
        button.disabled = true;
        try {
            const { error } = await client.rpc('rpc_admin_update_stress_record', {
                p_record_id: Number(button.dataset.saveRecord),
                p_area_ha: areaValue,
                p_farmers: farmerValue,
            });
            if (error) throw new Error(error.message);
            await loadRecords();
            showStatus('Record saved. The old and new values and your admin identity were added to the audit log.', false);
        } catch (error) {
            showStatus(`Record was not saved: ${message(error)}`, true);
            button.disabled = false;
        }
    }

    async function selectAndParseCsv(): Promise<void> {
        const input = adminRoot.querySelector<HTMLInputElement>('[data-csv-file]');
        if (!input?.files?.[0]) return;
        const file = input.files[0];
        if (file.size > 20 * 1024 * 1024) {
            pendingUpload = null;
            paintData();
            showStatus('The CSV is larger than the 20 MB upload limit.', true);
            return;
        }
        try {
            const csv = await file.text();
            pendingUpload = parseWideCsv(csv);
            uploadName = file.name;
            paintData();
            showStatus(`Validated ${pendingUpload.rowCount} rows. Review the totals below before replacing data.`, false);
        } catch (error) {
            pendingUpload = null;
            paintData();
            showStatus(`CSV validation failed: ${message(error)}`, true);
        }
    }

    async function replaceDataset(): Promise<void> {
        if (!pendingUpload || !selectedDataset) return;
        const dataset = datasets.find((item) => String(item.id) === selectedDataset);
        const confirmed = window.confirm(
            `Replace all current records for "${dataset?.name ?? 'the selected dataset'}" with ${pendingUpload.records.length} rows from "${uploadName}"? This cannot be undone from this screen. An audit entry will record the previous and new totals, time, and acting admin.`,
        );
        if (!confirmed) return;
        const button = adminRoot.querySelector<HTMLButtonElement>('[data-replace-dataset]');
        if (button) button.disabled = true;
        try {
            const { data, error } = await client.rpc('rpc_admin_replace_dataset_records', {
                p_dataset_id: Number(selectedDataset),
                p_records: pendingUpload.records,
                p_source_name: uploadName,
            });
            if (error) throw new Error(error.message);
            const inserted = Number(data ?? 0);
            pendingUpload = null;
            await loadRecords();
            showStatus(`Dataset replaced successfully with ${formatInteger(inserted)} stress records. The change was recorded in the audit log.`, false);
        } catch (error) {
            showStatus(`Dataset was not replaced: ${message(error)}`, true);
            if (button) button.disabled = false;
        }
    }

    async function loadApplications(): Promise<void> {
        const [profileResult, municipalityResult, provinceResult] = await Promise.all([
            client.from('profiles')
                .select('id,full_name,role,approval,municipality_pcode,requested_municipality_pcode,created_at')
                .eq('role', 'LGU').order('created_at', { ascending: false }).limit(500),
            client.from('municipalities').select('adm3_pcode,name,province_pcode').order('name'),
            client.from('provinces').select('adm2_pcode,name'),
        ]);
        const error = profileResult.error ?? municipalityResult.error ?? provinceResult.error;
        if (error) throw new Error(error.message);
        applicationProfiles = (profileResult.data ?? []) as Profile[];
        applicationMunicipalities = (municipalityResult.data ?? []) as ApplicationMunicipality[];
        applicationProvinceNames = new Map(
            ((provinceResult.data ?? []) as ApplicationProvince[]).map((province) => [province.adm2_pcode, province.name]),
        );
        paintApplications();
    }

    function paintApplications(): void {
        const filtered = applicationProfiles.filter((profile) => {
            const matchesStatus = applicationStatus === 'all' || profile.approval === applicationStatus;
            const searchText = `${profile.full_name} ${profile.requested_municipality_pcode ?? ''} ${profile.municipality_pcode ?? ''} ${profile.id}`.toLowerCase();
            return matchesStatus && (!applicationSearch || searchText.includes(applicationSearch));
        });
        const pendingCount = applicationProfiles.filter((profile) => profile.approval === 'Pending').length;
        const municipalityName = (code: string | null): string => {
            const municipality = applicationMunicipalities.find((item) => item.adm3_pcode === code);
            return municipality
                ? `${municipality.name}, ${applicationProvinceNames.get(municipality.province_pcode) ?? municipality.province_pcode}`
                : 'Not specified';
        };
        adminRoot.innerHTML = `<section class="admin-panel"><div class="admin-section-title"><div><p class="admin-eyebrow">Governance</p><h1>LGU registration requests</h1><p class="muted">Verify each applicant’s LGU affiliation independently. Assign the verified municipality before approving access. Stress reports are reviewed under Field submissions.</p></div><span class="admin-count">${pendingCount} pending · ${applicationProfiles.length} LGU accounts</span></div>
            <div class="admin-toolbar">
                <label class="admin-search">Search accounts
                    <input name="application-search" type="search" value="${h(applicationSearch)}" placeholder="Name, municipality code, or user ID" />
                </label>
                <label>Status
                    <select name="application-status">
                        <option value="all"${applicationStatus === 'all' ? ' selected' : ''}>All statuses</option>
                        <option value="Pending"${applicationStatus === 'Pending' ? ' selected' : ''}>Pending</option>
                        <option value="Approved"${applicationStatus === 'Approved' ? ' selected' : ''}>Approved</option>
                        <option value="Rejected"${applicationStatus === 'Rejected' ? ' selected' : ''}>Rejected</option>
                    </select>
                </label>
                <button class="btn ghost sm" type="button" data-applications-refresh>Refresh requests</button>
            </div>
            ${filtered.length ? `<div class="admin-card-list">${filtered.map((profile) => `<article class="admin-card">
                <div><h3>${h(profile.full_name)}</h3><p>Role: ${h(profile.role)} · Access: <span class="admin-status">${h(profile.approval)}</span></p><p>Applicant’s municipality claim: ${h(municipalityName(profile.requested_municipality_pcode))}</p><p>Assigned municipality: ${h(municipalityName(profile.municipality_pcode))}</p><p class="muted">${h(profile.id)} · Registered ${h(new Date(profile.created_at).toLocaleString())}</p></div>
                <div class="admin-card-actions">
                    ${profile.approval !== 'Approved' ? `<label class="admin-assignment-field">Verified municipality
                        <select data-application-municipality="${h(profile.id)}">
                            <option value="">Select after verification</option>
                            ${applicationMunicipalities.map((municipality) => `<option value="${h(municipality.adm3_pcode)}">${h(municipality.name)}, ${h(applicationProvinceNames.get(municipality.province_pcode) ?? municipality.province_pcode)}</option>`).join('')}
                        </select>
                    </label>` : ''}
                    ${profile.approval !== 'Approved' ? `<button class="btn sm" data-application-decision="Approved" data-user-id="${h(profile.id)}">Approve</button>` : ''}
                    ${profile.approval !== 'Rejected' ? `<button class="btn danger sm" data-application-decision="Rejected" data-decision-label="${profile.approval === 'Approved' ? 'Revoke access' : 'Disapprove'}" data-user-id="${h(profile.id)}">${profile.approval === 'Approved' ? 'Revoke access' : 'Disapprove'}</button>` : ''}
                </div>
            </article>`).join('')}</div>` : `<p class="admin-empty" role="status">${applicationProfiles.length ? 'No LGU accounts match these filters.' : 'No LGU accounts were found.'}</p>`}
        </section>`;
    }

    async function decideApplication(button: HTMLButtonElement): Promise<void> {
        const approval = button.dataset.applicationDecision;
        const userId = button.dataset.userId;
        if (!userId || (approval !== 'Approved' && approval !== 'Rejected')) return;
        const municipalitySelect = button.closest('.admin-card')?.querySelector<HTMLSelectElement>('[data-application-municipality]');
        const municipalityCode = approval === 'Approved' ? municipalitySelect?.value ?? '' : null;
        if (approval === 'Approved' && !municipalityCode) {
            showStatus('Select the municipality verified by the administrator before approving this account.', true);
            municipalitySelect?.focus();
            return;
        }
        const actionLabel = button.dataset.decisionLabel ?? approval;
        const note = window.prompt(`Optional note for this ${actionLabel.toLowerCase()} decision:`, '') ?? '';
        if (approval === 'Rejected' && !window.confirm(`${actionLabel} for this LGU account?`)) return;
        button.closest('.admin-card-actions')?.querySelectorAll<HTMLButtonElement>('button').forEach((action) => {
            action.disabled = true;
        });
        try {
            const { error } = await client.rpc('rpc_admin_decide_application', {
                p_user_id: userId,
                p_approval: approval,
                p_note: note,
                p_municipality_pcode: municipalityCode,
            });
            if (error) throw new Error(error.message);
            await loadApplications();
            showStatus(`LGU account access ${approval === 'Approved' ? 'approved' : 'rejected'}.`, false);
        } catch (error) {
            showStatus(`Application decision failed: ${message(error)}`, true);
            button.closest('.admin-card-actions')?.querySelectorAll<HTMLButtonElement>('button').forEach((action) => {
                action.disabled = false;
            });
        }
    }

    async function loadReports(): Promise<void> {
        const [openResult, publishedResult] = await Promise.all([
            client.from('reports')
                .select('id,municipality_pcode,submitted_by,status,notes,submitted_at,review_notes')
                .in('status', ['Submitted', 'Returned']).order('submitted_at', { ascending: false }).limit(100),
            client.from('reports')
                .select('id,municipality_pcode,submitted_by,status,notes,submitted_at,review_notes')
                .eq('status', 'Published').order('submitted_at', { ascending: false }).limit(100),
        ]);
        if (openResult.error) throw new Error(openResult.error.message);
        if (publishedResult.error) throw new Error(publishedResult.error.message);
        openReports = (openResult.data ?? []) as Report[];
        publishedReports = (publishedResult.data ?? []) as Report[];
        const userIds = [...new Set(openReports.map((report) => report.submitted_by))];
        profileNames = new Map();
        reportItemsById = new Map();
        reportFilesById = new Map();
        const reportIds = openReports.map((report) => report.id);
        if (userIds.length) {
            const { data: profileData, error: profileError } = await client.from('profiles')
                .select('id,full_name').in('id', userIds);
            if (profileError) throw new Error(profileError.message);
            for (const profile of profileData ?? []) {
                const item = profile as { id: string; full_name: string };
                profileNames.set(item.id, item.full_name);
            }
        }
        if (reportIds.length) {
            const [{ data: itemData, error: itemError }, { data: fileData, error: fileError }] = await Promise.all([
                client.from('report_items')
                    .select('id,report_id,barangay_pcode,stress_code,area_ha,farmers,season,year')
                    .in('report_id', reportIds),
                client.from('report_files')
                    .select('report_id,storage_path,file_name,mime_type,size_bytes')
                    .in('report_id', reportIds),
            ]);
            if (itemError) throw new Error(itemError.message);
            if (fileError) throw new Error(fileError.message);
            for (const rawItem of itemData ?? []) {
                const item = rawItem as ReportItem;
                const items = reportItemsById.get(item.report_id) ?? [];
                items.push(item);
                reportItemsById.set(item.report_id, items);
            }
            for (const rawFile of fileData ?? []) {
                const file = rawFile as ReportFile;
                const { data: signedData, error: signedError } = await client.storage
                    .from('report-files').createSignedUrl(file.storage_path, 300);
                if (signedError) throw new Error(`Supporting file ${file.file_name} could not be opened: ${signedError.message}`);
                const files = reportFilesById.get(file.report_id) ?? [];
                files.push({ file, url: signedData.signedUrl });
                reportFilesById.set(file.report_id, files);
            }
        }
        paintReports();
    }

    function paintReports(): void {
        const submitted = openReports.filter((report) => report.status === 'Submitted');
        const returned = openReports.filter((report) => report.status === 'Returned');
        adminRoot.innerHTML = `
            <section class="admin-panel admin-submissions-panel">
                <header class="admin-section-title">
                    <div><p class="admin-eyebrow">Core operations</p><h1>Field submissions</h1><p class="muted">Review LGU updates before they appear in published public totals.</p></div>
                    <div class="admin-report-summary"><span><strong>${submitted.length}</strong> submitted</span><span><strong>${returned.length}</strong> returned</span></div>
                </header>
                <div class="admin-board-toolbar">
                    <p class="muted">Showing the latest ${openReports.length} open reports</p>
                    <div class="admin-view-switch" role="group" aria-label="Submission layout">
                        <button type="button" data-report-view="board" aria-pressed="${reportView === 'board'}">Board</button>
                        <button type="button" data-report-view="list" aria-pressed="${reportView === 'list'}">List</button>
                    </div>
                </div>
                ${reportView === 'board'
                    ? `<div class="admin-kanban-board">
                        ${renderReportColumn('Submitted', submitted)}
                        ${renderReportColumn('Returned to LGU', returned)}
                    </div>`
                    : `<div class="admin-card-list admin-report-list">${openReports.length
                        ? openReports.map((report) => renderReportCard(report, false)).join('')
                        : '<p class="admin-empty" role="status">There are no submitted or returned LGU reports to review.</p>'}
                    </div>`}
                <details class="admin-published-history">
                    <summary>Published history <span>${publishedReports.length} recent reports</span></summary>
                    ${publishedReports.length
                        ? `<div class="admin-published-list">${publishedReports.map((report) => `<article><span class="admin-status">Published</span><strong>Report #${report.id}</strong><span>Municipality ${h(report.municipality_pcode)}</span><time datetime="${h(report.submitted_at)}">${h(new Date(report.submitted_at).toLocaleDateString())}</time></article>`).join('')}</div>`
                        : '<p class="admin-empty" role="status">No published reports are available.</p>'}
                </details>
            </section>`;
    }

    function renderReportColumn(title: string, reports: Report[]): string {
        return `<section class="admin-kanban-column" aria-label="${h(title)} reports">
            <header><h2>${h(title)}</h2><span>${reports.length}</span></header>
            <div class="admin-kanban-cards">${reports.length
                ? reports.map((report) => renderReportCard(report, true)).join('')
                : `<p class="admin-column-empty">No ${title.toLowerCase()} reports</p>`}
            </div>
        </section>`;
    }

    function renderReportCard(report: Report, compact: boolean): string {
        const items = reportItemsById.get(report.id) ?? [];
        const files = reportFilesById.get(report.id) ?? [];
        return `<article class="${compact ? 'admin-kanban-card' : 'admin-card admin-report admin-report-list-card'}">
            <div class="admin-report-card-heading"><span class="admin-status">${h(report.status)}</span><span>Report #${report.id}</span></div>
            <h3>Municipality ${h(report.municipality_pcode)}</h3>
            <p class="admin-report-byline">Submitted by ${h(profileNames.get(report.submitted_by) ?? report.submitted_by)} · ${h(new Date(report.submitted_at).toLocaleString())}</p>
            <p class="admin-report-note">${h(report.notes || 'No submission note.')}</p>
            ${report.review_notes ? `<p class="admin-report-previous-note">Previous review: ${h(report.review_notes)}</p>` : ''}
            <details class="admin-review-details"${compact ? '' : ' open'}>
                <summary>${formatInteger(items.length)} stress entries · ${files.length} files</summary>
                <div class="admin-report-items">
                    ${items.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Barangay</th><th>Stress</th><th>Area (ha)</th><th>Farmers</th><th>Season</th><th>Year</th></tr></thead><tbody>${items.map((item) => `<tr><td class="mono">${h(item.barangay_pcode)}</td><td>${h(item.stress_code)}</td><td>${h(item.area_ha)}</td><td>${h(item.farmers)}</td><td>${h(item.season)}</td><td>${h(item.year)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">This report contains no stress entries.</p>'}
                    ${files.map(({ file, url }) => `<p class="admin-report-file">Supporting file: <a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(file.file_name)}</a> · ${h(file.mime_type)} · ${formatInteger(file.size_bytes)} bytes</p>`).join('')}
                </div>
            </details>
            <label class="admin-decision-note">Decision note<textarea rows="2" maxlength="2000" data-report-note="${report.id}" required placeholder="Required for either decision"></textarea></label>
            <div class="admin-card-actions"><button class="btn sm" data-report-decision="publish" data-report-id="${report.id}">Accept &amp; publish</button><button class="btn danger sm" data-report-decision="return" data-report-id="${report.id}">Return to LGU</button></div>
        </article>`;
    }

    async function decideReport(button: HTMLButtonElement): Promise<void> {
        const decision = button.dataset.reportDecision;
        const reportId = Number(button.dataset.reportId);
        const note = adminRoot.querySelector<HTMLTextAreaElement>(`[data-report-note="${reportId}"]`)?.value.trim() ?? '';
        if ((decision !== 'publish' && decision !== 'return') || !reportId) return;
        if (!note) {
            showStatus('A note is required to accept or decline an LGU update.', true);
            adminRoot.querySelector<HTMLTextAreaElement>(`[data-report-note="${reportId}"]`)?.focus();
            return;
        }
        button.disabled = true;
        try {
            const { error } = await client.rpc('rpc_admin_decide_report', {
                p_report_id: reportId,
                p_decision: decision,
                p_note: note,
            });
            if (error) throw new Error(error.message);
            await loadReports();
            showStatus(decision === 'publish' ? 'LGU report accepted and published.' : 'LGU report declined and returned for correction.', false);
        } catch (error) {
            showStatus(`Report decision failed: ${message(error)}`, true);
            button.disabled = false;
        }
    }

    async function loadCopyRequests(): Promise<void> {
        const { data, error } = await client.from('verified_copy_requests')
            .select('id,email,full_name,sector,sector_other,purpose,purpose_other,acknowledged,request_scope,status,decision_note,created_at')
            .order('created_at', { ascending: false }).limit(500);
        if (error) throw new Error(error.message);
        const requests = (data ?? []) as VerifiedCopyRequest[];
        adminRoot.innerHTML = `<section class="admin-panel">
            <div class="admin-section-title"><div><h2>Verified-copy requests</h2><p class="muted">Review contact details, intended use, selected data scope, and acknowledgement. This dashboard records decisions; it does not generate or email a verified copy.</p></div><span class="admin-count">${requests.filter((request) => request.status === 'Pending').length} pending</span></div>
            ${requests.length ? `<div class="admin-card-list">${requests.map((request) => `<article class="admin-card admin-copy-request">
                <div><h3>Request #${request.id} <span class="admin-status">${h(request.status)}</span></h3>
                    <p><a href="mailto:${h(request.email)}">${h(request.email)}</a> · ${h(request.full_name)} · ${h(new Date(request.created_at).toLocaleString())}</p>
                    <p>Sector: ${h(request.sector)}${request.sector_other ? ` — ${h(request.sector_other)}` : ''}</p>
                    <p>Purpose: ${h(request.purpose)}${request.purpose_other ? ` — ${h(request.purpose_other)}` : ''}</p>
                    <p>Scope: ${h(Object.entries(request.request_scope).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join(' · ') || 'All published data')}</p>
                    <p class="muted">Acknowledgement accepted: ${request.acknowledged ? 'Yes' : 'No'}</p>
                    ${request.decision_note ? `<p class="muted">Decision note: ${h(request.decision_note)}</p>` : ''}
                    ${request.status === 'Pending' ? `<label>Decision note<textarea rows="2" maxlength="2000" data-copy-request-note="${request.id}" required placeholder="Required for either decision"></textarea></label>` : ''}
                </div>
                ${request.status === 'Pending' ? `<div class="admin-card-actions"><button class="btn sm" data-copy-request-decision="Fulfilled" data-request-id="${request.id}">Mark fulfilled</button><button class="btn danger sm" data-copy-request-decision="Declined" data-request-id="${request.id}">Decline</button></div>` : ''}
            </article>`).join('')}</div>` : '<p class="admin-empty" role="status">No verified-copy requests have been submitted.</p>'}
        </section>`;
    }

    async function decideCopyRequest(button: HTMLButtonElement): Promise<void> {
        const status = button.dataset.copyRequestDecision;
        const requestId = Number(button.dataset.requestId);
        const note = adminRoot.querySelector<HTMLTextAreaElement>(`[data-copy-request-note="${requestId}"]`)?.value.trim() ?? '';
        if ((status !== 'Fulfilled' && status !== 'Declined') || !requestId) return;
        if (!note) {
            showStatus('A decision note is required.', true);
            adminRoot.querySelector<HTMLTextAreaElement>(`[data-copy-request-note="${requestId}"]`)?.focus();
            return;
        }
        button.disabled = true;
        try {
            const { error } = await client.rpc('rpc_admin_decide_verified_copy_request', {
                p_request_id: requestId,
                p_status: status,
                p_note: note,
            });
            if (error) throw new Error(error.message);
            await loadCopyRequests();
            showStatus(`Verified-copy request marked ${status.toLowerCase()}.`, false);
        } catch (error) {
            showStatus(`Request decision failed: ${message(error)}`, true);
            button.disabled = false;
        }
    }

    async function loadAudit(): Promise<void> {
        const { data, error } = await client.from('audit_log')
            .select('id,actor_id,report_id,action,detail,created_at')
            .order('created_at', { ascending: false }).limit(500);
        if (error) throw new Error(error.message);
        const entries = (data ?? []) as AuditEntry[];
        const actorIds = [...new Set(entries.map((entry) => entry.actor_id).filter((id): id is string => Boolean(id)))];
        profileNames = new Map();
        if (actorIds.length) {
            const { data: profileData, error: profileError } = await client.from('profiles')
                .select('id,full_name').in('id', actorIds);
            if (profileError) throw new Error(profileError.message);
            for (const profile of profileData ?? []) {
                const item = profile as { id: string; full_name: string };
                profileNames.set(item.id, item.full_name);
            }
        }
        adminRoot.innerHTML = `<section class="admin-panel"><div class="admin-section-title"><div><p class="admin-eyebrow">Governance</p><h1>Audit log</h1><p class="muted">Most recent 500 account decisions, report reviews, and data changes.</p></div><span class="admin-count">${entries.length} entries</span></div>
            ${entries.length ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Time</th><th>Administrator</th><th>Action</th><th>Report</th><th>Details</th></tr></thead><tbody>${entries.map((entry) => `<tr>
                <td>${h(new Date(entry.created_at).toLocaleString())}</td><td>${h(profileNames.get(entry.actor_id ?? '') ?? 'System')}<br/><small class="mono">${h(entry.actor_id ?? '')}</small></td>
                <td>${h(entry.action)}</td><td>${h(entry.report_id ?? '—')}</td><td class="admin-audit-detail"><details><summary>View details</summary><pre>${h(entry.detail ?? '')}</pre></details></td>
            </tr>`).join('')}</tbody></table></div>` : '<p class="admin-empty" role="status">No audit entries yet.</p>'}
        </section>`;
    }

    function syncNavigation(): void {
        adminFrame.querySelectorAll<HTMLButtonElement>('[data-admin-tab]').forEach((button) => {
            const active = button.dataset.adminTab === activeSection;
            button.classList.toggle('is-active', active);
            if (active) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
    }

    function exportFilteredRecords(): void {
        const selected = datasets.find((dataset) => String(dataset.id) === selectedDataset);
        const rows = records.filter((record) =>
            (!stressCode || record.stress_code === stressCode)
            && (!searchTerm || record.barangay_pcode.toLowerCase().includes(searchTerm)
                || record.stress_code.toLowerCase().includes(searchTerm)),
        );
        if (!rows.length) {
            showStatus('There are no matching records to export.', true);
            return;
        }
        const csv = [
            ['dataset_id', 'dataset_name', 'barangay_pcode', 'stress_code', 'area_ha', 'farmers'],
            ...rows.map((record) => [
                String(record.dataset_id ?? ''),
                selected?.name ?? '',
                record.barangay_pcode,
                record.stress_code,
                String(record.area_ha),
                String(record.farmers),
            ]),
        ].map((row) => row.map(csvCell).join(',')).join('\r\n');
        downloadCsv(csv, `${slug(selected?.name ?? 'stress-data')}-filtered.csv`);
    }

    function showStatus(text: string, isError: boolean): void {
        let status = adminRoot.querySelector<HTMLElement>('[data-admin-message]');
        if (!status) {
            status = document.createElement('p');
            status.dataset.adminMessage = '';
            status.className = 'admin-message';
            status.setAttribute('role', isError ? 'alert' : 'status');
            adminRoot.prepend(status);
        }
        status.classList.toggle('is-error', isError);
        status.textContent = text;
    }

    function setLoading(text: string): void {
        adminRoot.innerHTML = `<div class="admin-loading" role="status">${h(text)}</div>`;
    }

    function setError(text: string): void {
        adminRoot.innerHTML = `<div class="admin-error" role="alert"><p>${h(text)}</p><button class="btn sm" data-admin-retry type="button">Retry</button></div>`;
    }

    async function logoutAdmin(button: HTMLButtonElement): Promise<void> {
        button.disabled = true;
        try {
            const { error } = await client.auth.signOut();
            if (error) throw new Error(error.message);
            adminAuthorized = false;
            window.location.hash = '#login';
        } catch (error) {
            showStatus(`Could not log out: ${message(error)}`, true);
            button.disabled = false;
        }
    }

    function accessMessage(text: string, href: string): string {
        return `<div class="card admin-access"><h2>Administrator access required</h2><p>${h(text)}</p><a class="btn" href="${href}">${href === '#login' ? 'Sign in' : 'Return home'}</a></div>`;
    }

    function activeSectionLabel(): string {
        return ({
            overview: 'regional overview',
            data: 'stress data',
            applications: 'registration applications',
            reports: 'LGU update requests',
            'copy-requests': 'verified-copy requests',
            audit: 'audit log',
        })[activeSection];
    }
}

function parseWideCsv(source: string): UploadedCsv {
    const rows = parseCsvRows(source.replace(/^\uFEFF/, ''));
    if (rows.length < 2) throw new Error('The CSV needs a header and at least one data row.');
    const headers = rows[0].map((header) => header.trim());
    const indexes = new Map(headers.map((header, index) => [header, index]));
    const pcodeIndex = findCsvColumn(indexes, ['ADM_PCODE_4', 'ADM4_PCODE'], 'barangay PSA code');
    const farmersTotalIndex = findCsvColumn(indexes, ['Total_No', 'Total - No'], 'total farmers');
    const areaTotalIndex = findCsvColumn(indexes, ['Total_Area', 'Total - Ar'], 'total area');
    const categoryColumns = categories.map((category) => ({
        category,
        farmersIndex: findCsvColumn(indexes, category.farmersColumns, `${category.code} farmers`),
        areaIndex: findCsvColumn(indexes, category.areaColumns, `${category.code} area`),
    }));

    const seenCodes = new Set<string>();
    const records: UploadRecord[] = [];
    let totalFarmers = 0;
    let totalArea = 0;
    let barangays = 0;
    for (let index = 1; index < rows.length; index += 1) {
        const row = rows[index];
        if (row.every((cell) => cell.trim() === '')) continue;
        const pcode = cell(row, pcodeIndex).trim();
        if (!/^PH\d{10}$/.test(pcode)) throw new Error(`Row ${index + 1}: barangay PSA code must be a 12-character code.`);
        if (seenCodes.has(pcode)) throw new Error(`Row ${index + 1}: duplicate barangay code ${pcode}.`);
        seenCodes.add(pcode);

        let categoryFarmers = 0;
        let categoryArea = 0;
        const rowRecords: UploadRecord[] = [];
        for (const { category, farmersIndex, areaIndex } of categoryColumns) {
            const farmers = numericCell(row, farmersIndex, index + 1, `${category.code} farmers`);
            const area = numericCell(row, areaIndex, index + 1, `${category.code} area`);
            if (farmers < 0 || area < 0) throw new Error(`Row ${index + 1}: stress values cannot be negative.`);
            categoryFarmers += farmers;
            categoryArea += area;
            if (farmers > 0 || area > 0) {
                rowRecords.push({ barangay_pcode: pcode, stress_code: category.code, area_ha: area, farmers });
            }
        }

        const statedFarmers = numericCell(row, farmersTotalIndex, index + 1, 'total farmers');
        const statedArea = numericCell(row, areaTotalIndex, index + 1, 'total area');
        if (!nearlyEqual(categoryFarmers, statedFarmers) || !nearlyEqual(categoryArea, statedArea)) {
            throw new Error(`Row ${index + 1} (${pcode}): category sums do not match the stated totals.`);
        }
        if ((statedFarmers > 0 || statedArea > 0) && rowRecords.length === 0) {
            throw new Error(`Row ${index + 1} (${pcode}): non-zero totals have no stress category.`);
        }
        if (rowRecords.length) {
            barangays += 1;
            records.push(...rowRecords);
            totalFarmers += categoryFarmers;
            totalArea += categoryArea;
        }
    }
    if (!records.length) throw new Error('The CSV has no stress entries to import.');
    return { records, rowCount: rows.length - 1, barangays, farmers: totalFarmers, area: totalArea };
}

function findCsvColumn(indexes: Map<string, number>, aliases: string[], label: string): number {
    const matches = aliases.filter((alias) => indexes.has(alias));
    if (matches.length === 0) throw new Error(`Required column missing for ${label}. Expected ${aliases.join(' or ')}.`);
    if (matches.length > 1) throw new Error(`Use only one column for ${label}: ${matches.join(' or ')}.`);
    return indexes.get(matches[0])!;
}

function parseCsvRows(source: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    for (let index = 0; index < source.length; index += 1) {
        const character = source[index];
        if (quoted) {
            if (character === '"' && source[index + 1] === '"') {
                cell += '"';
                index += 1;
            } else if (character === '"') {
                quoted = false;
            } else {
                cell += character;
            }
        } else if (character === '"') {
            quoted = true;
        } else if (character === ',') {
            row.push(cell);
            cell = '';
        } else if (character === '\n' || character === '\r') {
            if (character === '\r' && source[index + 1] === '\n') index += 1;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += character;
        }
    }
    if (quoted) throw new Error('The CSV contains an unclosed quoted value.');
    if (cell.length || row.length) {
        row.push(cell);
        rows.push(row);
    }
    return rows;
}

function cell(row: string[], index: number): string {
    return row[index] ?? '';
}

function numericCell(row: string[], index: number, line: number, column: string): number {
    const raw = cell(row, index).trim();
    if (!raw || raw === '-') return 0;
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`Row ${line}: ${column} must be numeric.`);
    return value;
}

function nearlyEqual(left: number, right: number): boolean {
    return Math.abs(left - right) <= Math.max(1e-8, Math.abs(right) * 1e-10);
}

function csvCell(value: string): string {
    const safeValue = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safeValue) ? `"${safeValue.replace(/"/g, '""')}"` : safeValue;
}

function downloadCsv(csv: string, filename: string): void {
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
}

function downloadCsvTemplate(): void {
    downloadCsv(csvTemplateHeaders.map(csvCell).join(','), 'bicol-rice-stress-upload-template.csv');
}

function slug(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dataset';
}

function formatInteger(value: number): string {
    return new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 }).format(value);
}

function formatNumber(value: number): string {
    return new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 }).format(value);
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : 'An unexpected error occurred.';
}
