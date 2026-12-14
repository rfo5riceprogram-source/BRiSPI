import { getSupabaseClient } from './supabase';
import './verified-copy.css';

interface StressBreakdown {
    code: string;
    label: string;
    color: string;
    sort_order: number;
    area_ha: number;
    farmers: number;
    record_count: number;
}

interface MunicipalityRow {
    municipality_pcode: string;
    municipality_name: string;
    province_pcode: string;
    province_name: string;
    total_affected_area_ha: number;
    affected_farmers: number;
    record_count: number;
    barangay_names: string;
    stress_breakdown: StressBreakdown[];
}

interface BarangayRow {
    barangay_pcode: string;
    barangay_name: string;
    total_affected_area_ha: number;
    affected_farmers: number;
    record_count: number;
    stress_breakdown: StressBreakdown[];
}

interface AdverseSummary {
    municipality_count: number;
    affected_area_ha: number;
    affected_farmers: number;
}

type SortKey = 'province_name' | 'municipality_name' | 'area_ha' | 'farmers' | 'ha_per_farmer';
type MunicipalityDetail = { municipality: MunicipalityRow; barangays: BarangayRow[] | null; error: string | null };

const pageSize = 10;
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const integerFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const averageFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const stressTypes = ['F', 'S', 'D', 'FS', 'SD', 'FD', 'FSD'];

export function mountAdverseDataPage(
    containerSelector = '#adverse-content',
    municipalityPcode?: string,
): void {
    const container = document.querySelector<HTMLElement>(containerSelector);
    if (!container) {
        return;
    }
    const pageContainer: HTMLElement = container;

    let municipalities: MunicipalityRow[] = [];
    let summary: AdverseSummary | null = null;
    let search = '';
    let province = '';
    let stressCode = '';
    let sortKey: SortKey = 'province_name';
    let sortAscending = true;
    let page = 1;
    let detail: MunicipalityDetail | null = null;
    let summaryError = '';
    let summaryRequest = 0;
    let summaryTimer: number | undefined;
    let verifiedCopyOpen = false;
    let verifiedCopyContext: MunicipalityRow | null = null;
    let detailBeforeVerifiedCopy: MunicipalityDetail | null = null;
    let detailReturnFocusPcode: string | null = null;

    pageContainer.addEventListener('input', (event: Event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || target.name !== 'adverse-search') {
            return;
        }
        search = target.value;
        page = 1;
        summary = null;
        summaryError = '';
        paint();
        queueSummary();
    });

    pageContainer.addEventListener('change', (event: Event) => {
        const target = event.target;
        if (target instanceof HTMLSelectElement && (target.matches('[data-copy-sector]') || target.matches('[data-copy-purpose]'))) {
            const fieldName = target.matches('[data-copy-sector]') ? 'sector' : 'purpose';
            const otherField = pageContainer.querySelector<HTMLElement>(`[data-copy-other="${fieldName}"]`);
            if (otherField) {
                otherField.hidden = target.value !== 'Other';
                const otherInput = otherField.querySelector<HTMLInputElement>('input');
                if (otherInput) otherInput.required = target.value === 'Other';
            }
            return;
        }
        if (!(target instanceof HTMLSelectElement) || target.name !== 'province') {
            return;
        }
        province = target.value;
        page = 1;
        summary = null;
        summaryError = '';
        paint();
        queueSummary();
    });

    pageContainer.addEventListener('click', (event: MouseEvent) => {
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }

        if (target.closest('[data-open-verified-copy]')) {
            if (!detail) return;
            verifiedCopyContext = detail.municipality;
            detailBeforeVerifiedCopy = detail;
            detail = null;
            verifiedCopyOpen = true;
            paint();
            pageContainer.querySelector<HTMLButtonElement>('[data-close-verified-copy]')?.focus();
            return;
        }

        if (target.closest('[data-close-verified-copy]') || target.matches('.verified-copy-overlay')) {
            verifiedCopyOpen = false;
            detail = detailBeforeVerifiedCopy;
            detailBeforeVerifiedCopy = null;
            paint();
            pageContainer.querySelector<HTMLButtonElement>('[data-open-verified-copy]')?.focus();
            return;
        }

        const stressFilter = target.closest<HTMLButtonElement>('[data-stress-filter]');
        if (stressFilter) {
            const nextStressCode = stressFilter.dataset.stressFilter ?? '';
            stressCode = stressCode === nextStressCode ? '' : nextStressCode;
            page = 1;
            summary = null;
            summaryError = '';
            paint();
            pageContainer.querySelector<HTMLButtonElement>(`[data-stress-filter="${stressCode}"]`)?.focus();
            queueSummary();
            return;
        }

        if (target.closest('[data-clear-filters]')) {
            search = '';
            province = '';
            stressCode = '';
            page = 1;
            summary = null;
            summaryError = '';
            paint();
            pageContainer.querySelector<HTMLInputElement>('[name="adverse-search"]')?.focus();
            queueSummary();
            return;
        }

        const sortButton = target.closest<HTMLButtonElement>('[data-sort]');
        if (sortButton) {
            const nextKey = sortButton.dataset.sort as SortKey;
            if (nextKey === sortKey) {
                sortAscending = !sortAscending;
            } else {
                sortKey = nextKey;
                sortAscending = true;
            }
            paint();
            pageContainer.querySelector<HTMLButtonElement>(`[data-sort="${sortKey}"]`)?.focus();
            return;
        }

        const municipalityButton = target.closest<HTMLButtonElement>('[data-municipality]');
        if (municipalityButton) {
            const selected = municipalities.find((row) => row.municipality_pcode === municipalityButton.dataset.municipality);
            if (selected) {
                detailReturnFocusPcode = selected.municipality_pcode;
                void loadBarangays(selected);
            }
            return;
        }

        if (target.closest('[data-close-detail]') || target.matches('.adverse-overlay')) {
            detail = null;
            paint();
            focusDetailTrigger();
            return;
        }

        const pageButton = target.closest<HTMLButtonElement>('[data-page]');
        if (pageButton && !pageButton.disabled) {
            page += Number(pageButton.dataset.page);
            paint();
            pageContainer.querySelector<HTMLButtonElement>(`[data-page="${pageButton.dataset.page}"]`)?.focus();
            return;
        }

        if (target.closest('[data-export-csv]')) {
            downloadCsv(getVisibleRows(), stressCode);
            return;
        }

        if (target.closest('[data-retry-detail]') && detail) {
            void loadBarangays(detail.municipality);
        }
    });

    pageContainer.addEventListener('submit', (event: SubmitEvent) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || !form.matches('[data-verified-copy-form]')) {
            return;
        }
        event.preventDefault();
        void submitVerifiedCopyRequest(form);
    });

    pageContainer.addEventListener('keydown', (event: KeyboardEvent) => {
        if (!detail && !verifiedCopyOpen) {
            return;
        }
        if (event.key === 'Escape') {
            const closedVerifiedCopy = verifiedCopyOpen;
            detail = null;
            verifiedCopyOpen = false;
            if (closedVerifiedCopy) {
                detail = detailBeforeVerifiedCopy;
                detailBeforeVerifiedCopy = null;
            }
            paint();
            if (closedVerifiedCopy) {
                pageContainer.querySelector<HTMLButtonElement>('[data-open-verified-copy]')?.focus();
            } else {
                focusDetailTrigger();
            }
            return;
        }
        if (event.key !== 'Tab') {
            return;
        }
        const activeDialog = verifiedCopyOpen
            ? pageContainer.querySelector<HTMLElement>('.verified-copy-dialog')
            : pageContainer.querySelector<HTMLElement>('.adverse-dialog');
        const focusable = activeDialog ? [...activeDialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
        )] : [];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
        }
    });

    function filteredRows(): MunicipalityRow[] {
        const query = search.trim().toLocaleLowerCase();
        return municipalities.filter((row) => {
            if (row.record_count === 0) {
                return false;
            }
            if (province && row.province_pcode !== province) {
                return false;
            }
            if (stressCode && !row.stress_breakdown.some((stress) => stress.code === stressCode && stress.record_count > 0)) {
                return false;
            }
            if (query && !`${row.municipality_name} ${row.province_name} ${row.barangay_names}`.toLocaleLowerCase().includes(query)) {
                return false;
            }
            return true;
        }).sort((left, right) => {
            const leftValue = sortValue(left, sortKey, stressCode);
            const rightValue = sortValue(right, sortKey, stressCode);
            const comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
                ? leftValue - rightValue
                : String(leftValue).localeCompare(String(rightValue));
            return (comparison || left.municipality_name.localeCompare(right.municipality_name)) * (sortAscending ? 1 : -1);
        });
    }

    function getVisibleRows(): MunicipalityRow[] {
        return filteredRows();
    }

    function focusDetailTrigger(): void {
        if (!detailReturnFocusPcode) return;
        [...pageContainer.querySelectorAll<HTMLButtonElement>('[data-municipality]')]
            .find((button) => button.dataset.municipality === detailReturnFocusPcode)
            ?.focus();
    }

    function paint(): void {
        const activeElement = document.activeElement;
        const searchHasFocus = activeElement instanceof HTMLInputElement
            && activeElement.name === 'adverse-search'
            && pageContainer.contains(activeElement);
        const selection = searchHasFocus
            ? {
                start: activeElement.selectionStart,
                end: activeElement.selectionEnd,
                direction: activeElement.selectionDirection,
            }
            : null;
        const rows = filteredRows();
        const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
        page = Math.min(page, totalPages);
        const visibleRows = rows.slice((page - 1) * pageSize, page * pageSize);
        const provinces = [...new Map(municipalities.map((row): [string, string] => [row.province_pcode, row.province_name])).entries()]
            .sort((left, right) => left[1].localeCompare(right[1]));
        const municipalityName = municipalityPcode ? municipalities[0]?.municipality_name : null;
        const filtersActive = Boolean(search.trim() || province || stressCode);
        const averagePerFarmer = summary && summary.affected_farmers !== 0
            ? averageFormat.format(summary.affected_area_ha / summary.affected_farmers)
            : summary ? '—' : 'Updating…';

        pageContainer.innerHTML = `
            <header class="page-head adverse-head">
                <p class="eyebrow">${municipalityPcode ? 'Your municipality · Published records' : 'Bicol Region · Published records'}</p>
                <h1 id="adverse-data-title">${municipalityPcode ? 'Current municipality stress data' : 'Adverse Data'}</h1>
                <p>${municipalityPcode
        ? `Showing published stress data for ${escapeHtml(municipalityName ?? 'your municipality')}. Select the municipality to see its barangay breakdown.`
        : 'Explore reported rice areas affected by stress across the six Bicol provinces. Select a municipality to see its barangay breakdown.'}</p>
            </header>
            <section class="adverse-summary" aria-label="Current results summary" aria-live="polite">
                <div><span class="adverse-summary-label">Municipalities</span><strong>${summary ? integerFormat.format(summary.municipality_count) : '—'}</strong></div>
                <div><span class="adverse-summary-label">Affected area</span><strong>${summary ? `${numberFormat.format(summary.affected_area_ha)} <small>ha</small>` : 'Updating…'}</strong></div>
                <div><span class="adverse-summary-label">Affected farmers</span><strong>${summary ? numberFormat.format(summary.affected_farmers) : 'Updating…'}</strong></div>
                <div><span class="adverse-summary-label">Average per farmer</span><strong>${averagePerFarmer}<small>${averagePerFarmer === '—' || averagePerFarmer === 'Updating…' ? '' : ' ha'}</small></strong></div>
            </section>
            ${summaryError ? `<p class="adverse-inline-error" role="alert">${escapeHtml(summaryError)}</p>` : ''}
            <section class="card adverse-explorer" aria-label="Adverse data explorer">
                <div class="adverse-toolbar">
                    <div class="field searchbox adverse-search">
                        <label for="adverse-search">Search municipality or barangay</label>
                        <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
                        <input id="adverse-search" name="adverse-search" type="search" placeholder="Type a place name" value="${escapeHtml(search)}" autocomplete="off" />
                    </div>
                    <div class="field adverse-filter">
                        <label for="adverse-province">Province</label>
                        <select id="adverse-province" name="province">
                            <option value="">All provinces</option>
                            ${provinces.map(([code, name]) => `<option value="${escapeHtml(code)}"${code === province ? ' selected' : ''}>${escapeHtml(name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="adverse-toolbar-actions">
                        ${filtersActive ? '<button class="btn ghost adverse-clear" type="button" data-clear-filters>Clear filters</button>' : ''}
                        <button class="btn ghost adverse-export" type="button" data-export-csv ${rows.length === 0 ? 'disabled' : ''}>Export CSV</button>
                    </div>
                    <fieldset class="adverse-stress-filter">
                        <legend>Stress type</legend>
                        <div class="adverse-stress-toggles">
                            <button class="adverse-stress-toggle" type="button" data-stress-filter="" aria-pressed="${stressCode === ''}">All stress types</button>
                            ${stressTypes.map((code) => `<button class="adverse-stress-toggle" type="button" data-stress-filter="${code}" aria-pressed="${stressCode === code}">${escapeHtml(reportCategoryLabel(code))}</button>`).join('')}
                        </div>
                    </fieldset>
                </div>
                <div class="adverse-results-head">
                    <p>${rows.length === 1 ? '1 municipality' : `${rows.length} municipalities`} match the current filters</p>
                    <span>Area and farmer totals reflect published records.</span>
                </div>
                <div class="tw adverse-table-wrap">
                    <table class="adverse-table">
                        <caption class="sr-only">Published adverse rice area and farmer totals by municipality</caption>
                        <thead><tr>
                            ${municipalitySortHeader()}
                            <th scope="col">Stress types</th>
                            ${sortHeader('area_ha', 'Area (ha)', 'num')}
                            ${sortHeader('farmers', 'Farmers', 'num')}
                            ${sortHeader('ha_per_farmer', 'Ha per farmer', 'num')}
                        </tr></thead>
                        <tbody>${visibleRows.length ? visibleRows.map((row) => renderMunicipalityRow(row, stressCode)).join('') : `
                            <tr><td class="adverse-empty" colspan="5">
                                <strong>No municipalities found</strong>
                                <span>Try a different search or clear one of the filters.</span>
                            </td></tr>`}</tbody>
                    </table>
                </div>
                <nav class="pager adverse-pager" aria-label="Adverse data pages">
                    <span>Page <span class="mono">${page}</span> of <span class="mono">${totalPages}</span></span>
                    <div>
                        <button class="btn ghost sm" type="button" data-page="-1" ${page <= 1 ? 'disabled' : ''}>Previous</button>
                        <button class="btn ghost sm" type="button" data-page="1" ${page >= totalPages ? 'disabled' : ''}>Next</button>
                    </div>
                </nav>
            </section>
            ${detail ? renderDetail(detail) : ''}
            ${verifiedCopyOpen && verifiedCopyContext ? renderVerifiedCopyDialog(verifiedCopyContext) : ''}`;
        if (selection) {
            const input = pageContainer.querySelector<HTMLInputElement>('[name="adverse-search"]');
            input?.focus();
            if (selection.start !== null && selection.end !== null) {
                input?.setSelectionRange(selection.start, selection.end, selection.direction ?? undefined);
            }
        }
    }

    async function loadBarangays(selected: MunicipalityRow): Promise<void> {
        detail = { municipality: selected, barangays: null, error: null };
        paint();
        pageContainer.querySelector<HTMLButtonElement>('[data-close-detail]')?.focus();
        try {
            const { data, error } = await getSupabaseClient()
                .from('v_barangay_stress')
                .select('*')
                .eq('municipality_pcode', selected.municipality_pcode)
                .order('barangay_name');
            if (error) {
                throw new Error(error.message);
            }
            if (detail?.municipality.municipality_pcode === selected.municipality_pcode) {
                detail = { municipality: selected, barangays: (data ?? []) as BarangayRow[], error: null };
                paint();
                pageContainer.querySelector<HTMLButtonElement>('[data-close-detail]')?.focus();
            }
        } catch (error) {
            if (detail?.municipality.municipality_pcode === selected.municipality_pcode) {
                detail = {
                    municipality: selected,
                    barangays: [],
                    error: error instanceof Error ? error.message : 'An unexpected error occurred.',
                };
                paint();
            }
        }
    }

    function queueSummary(): void {
        summaryRequest += 1;
        window.clearTimeout(summaryTimer);
        summaryTimer = window.setTimeout(() => {
            void loadSummary();
        }, 200);
    }

    async function submitVerifiedCopyRequest(form: HTMLFormElement): Promise<void> {
        if (!form.reportValidity()) return;
        const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
        const messageElement = form.querySelector<HTMLElement>('[data-copy-message]');
        const values = new FormData(form);
        const sector = String(values.get('sector') ?? '');
        const purpose = String(values.get('purpose') ?? '');
        const scopeLevel = String(values.get('scope_level') ?? 'municipality');
        const copyContext = verifiedCopyContext;
        if (!copyContext || (scopeLevel !== 'municipality' && scopeLevel !== 'province')) {
            if (messageElement) messageElement.textContent = 'Choose a valid data coverage and try again.';
            return;
        }
        if (submit) {
            submit.disabled = true;
            submit.setAttribute('aria-busy', 'true');
        }
        if (messageElement) messageElement.textContent = '';

        try {
            const { data, error } = await getSupabaseClient().rpc('rpc_request_verified_copy', {
                p_email: String(values.get('email') ?? '').trim(),
                p_name: String(values.get('name') ?? '').trim(),
                p_sector: sector,
                p_sector_other: sector === 'Other' ? String(values.get('sector_other') ?? '').trim() : null,
                p_purpose: purpose,
                p_purpose_other: purpose === 'Other' ? String(values.get('purpose_other') ?? '').trim() : null,
                p_acknowledged: values.get('acknowledgement') === 'on',
                p_scope: {
                    level: scopeLevel,
                    province_pcode: copyContext.province_pcode,
                    province_name: copyContext.province_name,
                    municipality_pcode: scopeLevel === 'municipality' ? copyContext.municipality_pcode : null,
                    municipality_name: scopeLevel === 'municipality' ? copyContext.municipality_name : null,
                    stress_code: stressCode || null,
                },
            });
            if (error) throw new Error(error.message);
            verifiedCopyOpen = false;
            detail = null;
            detailBeforeVerifiedCopy = null;
            paint();
            const confirmation = document.createElement('p');
            confirmation.className = 'verified-copy-success';
            confirmation.setAttribute('role', 'status');
            confirmation.tabIndex = -1;
            confirmation.textContent = `Your verified-copy request${data ? ` (#${String(data)})` : ''} has been received. The Department of Agriculture Regional Field Office 5 will review it.`;
            pageContainer.prepend(confirmation);
            confirmation.focus();
        } catch (error) {
            if (messageElement) {
                messageElement.textContent = error instanceof Error
                    ? error.message
                    : 'The request could not be submitted. Please try again.';
            }
            if (submit) {
                submit.disabled = false;
                submit.removeAttribute('aria-busy');
            }
        }
    }

    async function loadSummary(): Promise<void> {
        const request = ++summaryRequest;
        summaryError = '';
        if (municipalityPcode) {
            const rows = filteredRows();
            summary = {
                municipality_count: rows.length,
                affected_area_ha: rows.reduce((total, row) => total + metricFor(row, stressCode, 'area_ha'), 0),
                affected_farmers: rows.reduce((total, row) => total + metricFor(row, stressCode, 'farmers'), 0),
            };
            paint();
            return;
        }
        try {
            const { data, error } = await getSupabaseClient().rpc('rpc_adverse_summary', {
                p_province_pcode: province || null,
                p_stress_code: stressCode || null,
                p_search: search.trim() || null,
            }).single();
            if (error) {
                throw new Error(error.message);
            }
            if (request === summaryRequest) {
                summary = data as AdverseSummary;
                paint();
            }
        } catch (error) {
            if (request === summaryRequest) {
                summaryError = error instanceof Error ? error.message : 'An unexpected error occurred.';
                paint();
            }
        }
    }

    async function load(): Promise<void> {
        pageContainer.innerHTML = '<div class="card" role="status"><p class="muted">Loading published adverse data...</p></div>';
        try {
            const client = getSupabaseClient();
            let totalsQuery = client.from('v_municipality_totals').select('*')
                .order('province_name').order('municipality_name');
            if (municipalityPcode) {
                totalsQuery = totalsQuery.eq('municipality_pcode', municipalityPcode);
            }
            const summaryQuery = municipalityPcode
                ? Promise.resolve({ data: null, error: null })
                : client.rpc('rpc_adverse_summary', {
                    p_province_pcode: null,
                    p_stress_code: null,
                    p_search: null,
                }).single();
            const [totalsResult, summaryResult] = await Promise.all([totalsQuery, summaryQuery]);
            const { data, error } = totalsResult;
            if (error) {
                throw new Error(error.message);
            }
            municipalities = (data ?? []) as MunicipalityRow[];
            if (municipalityPcode) {
                const rows = municipalities.filter((row) => row.record_count > 0);
                summary = {
                    municipality_count: rows.length,
                    affected_area_ha: rows.reduce((total, row) => total + row.total_affected_area_ha, 0),
                    affected_farmers: rows.reduce((total, row) => total + row.affected_farmers, 0),
                };
            } else {
                if (summaryResult.error) {
                    throw new Error(summaryResult.error.message);
                }
                summary = summaryResult.data as AdverseSummary;
            }
            paint();
            if (!municipalities.some((row) => row.record_count > 0)) {
                pageContainer.innerHTML = `
                    <header class="page-head adverse-head">
                        <p class="eyebrow">Bicol Region · Published records</p>
                        <h1 id="adverse-data-title">${municipalityPcode ? 'Current municipality stress data' : 'Adverse Data'}</h1>
                        <p>${municipalityPcode ? 'There are no published stress records for your municipality yet.' : 'Explore reported rice areas affected by stress across the six Bicol provinces.'}</p>
                    </header>
                    <div class="card adverse-empty-state" role="status">
                        <span class="adverse-empty-mark" aria-hidden="true">0</span>
                        <h2>No published adverse data yet</h2>
                        <p>Municipality totals will appear here when the published stress records are available.</p>
                    </div>`;
            }
        } catch (error) {
            const detail = error instanceof Error ? error.message : 'An unexpected error occurred.';
            const message = /schema cache/i.test(detail) && /v_municipality_totals|rpc_adverse_summary/.test(detail)
                ? 'The Adverse Data database objects are not available yet. Apply supabase/migrations/003_adverse_data.sql in Supabase, then reload this page.'
                : detail;
            pageContainer.innerHTML = `
                <div class="card adverse-load-error" role="alert">
                    <p class="eyebrow">Adverse Data</p>
                    <h1>Data could not be loaded</h1>
                    <p>${escapeHtml(message)}</p>
                    <button class="btn sm" type="button" data-retry>Retry</button>
                </div>`;
        }
    }

    pageContainer.addEventListener('click', (event: MouseEvent) => {
        const target = event.target;
        if (target instanceof Element && target.closest('[data-retry]')) {
            void load();
        }
    });

    function sortHeader(key: SortKey, label: string, className = ''): string {
        const active = sortKey === key;
        const direction = active ? (sortAscending ? 'ascending' : 'descending') : 'none';
        const indicator = active ? (sortAscending ? '↑' : '↓') : '↕';
        return `<th scope="col" class="${className}" aria-sort="${direction}"><button type="button" data-sort="${key}" aria-pressed="${active}">${label}<span aria-hidden="true">${indicator}</span></button></th>`;
    }

    function municipalitySortHeader(): string {
        const direction = sortAscending ? 'ascending' : 'descending';
        const municipalityIndicator = sortKey === 'municipality_name' ? (sortAscending ? '↑' : '↓') : '↕';
        const provinceIndicator = sortKey === 'province_name' ? (sortAscending ? '↑' : '↓') : '↕';
        return `<th scope="col" class="adverse-municipality-heading" aria-sort="${sortKey === 'municipality_name' ? direction : 'none'}">
            <button type="button" data-sort="municipality_name" aria-label="Sort by municipality" aria-pressed="${sortKey === 'municipality_name'}">Municipality<span aria-hidden="true">${municipalityIndicator}</span></button>
            <button class="adverse-province-sort" type="button" data-sort="province_name" aria-label="Sort by province" aria-pressed="${sortKey === 'province_name'}">Province<span aria-hidden="true">${provinceIndicator}</span></button>
        </th>`;
    }

    function renderMunicipalityRow(row: MunicipalityRow, selectedStress: string): string {
        const area = metricFor(row, selectedStress, 'area_ha');
        const farmers = metricFor(row, selectedStress, 'farmers');
        const haPerFarmer = farmers > 0 ? averageFormat.format(area / farmers) : '—';
        const categories = row.stress_breakdown.filter((entry) => entry.record_count > 0);
        return `<tr>
            <td><button class="linkbtn adverse-municipality-link" type="button" data-municipality="${escapeHtml(row.municipality_pcode)}" aria-haspopup="dialog">${escapeHtml(row.municipality_name)}<span aria-hidden="true">→</span></button>
                <span class="adverse-row-province">${escapeHtml(row.province_name)}</span>
            </td>
            <td><div class="adverse-stress-types">${categories.map((entry) => `<span class="adverse-stress-type"><i style="background:${escapeHtml(entry.color)}"></i>${escapeHtml(reportCategoryLabel(entry.code))}</span>`).join('')}</div></td>
            <td class="num mono">${numberFormat.format(area)}</td>
            <td class="num mono">${numberFormat.format(farmers)}</td>
            <td class="num mono">${haPerFarmer}</td>
        </tr>`;
    }

    void load();

    function renderDetail(selected: { municipality: MunicipalityRow; barangays: BarangayRow[] | null; error: string | null }): string {
        const { municipality, barangays, error } = selected;
        const visibleBarangays = barangays?.filter((barangay) => barangay.record_count > 0);
        const categories = [...municipality.stress_breakdown].sort((left, right) => left.sort_order - right.sort_order);
        return `<div class="ov adverse-overlay" role="presentation">
            <section class="dlg adverse-dialog" role="dialog" aria-modal="true" aria-labelledby="adverse-dialog-title">
                <button class="btn ghost sm adverse-dialog-close" type="button" data-close-detail aria-label="Close barangay details"><span aria-hidden="true">×</span> Close</button>
                <div class="adverse-report-head">
                    <img src="/images/logo-da.png" alt="Department of Agriculture Region 5 logo" width="84" height="75" />
                    <div>
                        <p>Republic of the Philippines</p>
                        <h2>DEPARTMENT OF AGRICULTURE</h2>
                        <h2>REGIONAL FIELD OFFICE 5</h2>
                        <p>San Agustin, Pili, Camarines Sur</p>
                    </div>
                </div>
                <p class="adverse-report-title">Project Title: Enhancing Resiliency and Food Security in Adverse Rice Areas in Bicol Region (Component 1)</p>
                <h3 id="adverse-dialog-title" class="adverse-report-municipality">Municipality: ${escapeHtml(municipality.municipality_name)}, ${escapeHtml(municipality.province_name)}</h3>
                <div class="verified-copy-entry"><span>Need an official copy of these published records?</span><button class="btn sm" type="button" data-open-verified-copy>Request a verified copy</button></div>
                ${error ? `<div class="adverse-inline-error" role="alert"><p>Barangay data could not be loaded: ${escapeHtml(error)}</p><button class="btn ghost sm" type="button" data-retry-detail style="margin-top:8px">Retry</button></div>`
                    : barangays === null ? '<p class="adverse-detail-loading" role="status">Loading barangay records...</p>'
                        : visibleBarangays?.length === 0 ? '<p class="adverse-detail-loading" role="status">No published stress records for this municipality.</p>'
                            : `<div class="tw adverse-detail-table-wrap"><table class="adverse-detail-table adverse-report-table">
                                <caption class="sr-only">Published affected area and farmer counts by barangay and stress type in ${escapeHtml(municipality.municipality_name)}, ${escapeHtml(municipality.province_name)}</caption>
                                <thead>
                                    <tr>
                                        <th scope="col" rowspan="2" class="adverse-report-no">No.</th>
                                        <th scope="col" rowspan="2" class="adverse-report-brgy">Barangay</th>
                                        ${categories.map((category) => `<th scope="col" colspan="2">${escapeHtml(reportCategoryLabel(category.code))}</th>`).join('')}
                                    </tr>
                                    <tr class="adverse-report-units">${categories.map(() => '<th scope="col"><i>Area (ha)</i></th><th scope="col"><i>Farmers</i></th>').join('')}</tr>
                                </thead>
                                <tbody>
                                    ${visibleBarangays?.map((barangay, index) => renderReportBarangayRow(barangay, index, categories)).join('')}
                                    <tr class="adverse-report-total">
                                        <th scope="row" colspan="2">TOTAL</th>
                                        ${categories.map((category) => {
                                            const totals = visibleBarangays?.reduce((sum, barangay) => {
                                                const item = barangay.stress_breakdown.find((stress) => stress.code === category.code);
                                                if (item?.record_count) {
                                                    sum.area += Number(item.area_ha);
                                                    sum.farmers += Number(item.farmers);
                                                }
                                                return sum;
                                            }, { area: 0, farmers: 0 }) ?? { area: 0, farmers: 0 };
                                            return `<td class="mono">${numberFormat.format(totals.area)}</td><td class="mono">${numberFormat.format(totals.farmers)}</td>`;
                                        }).join('')}
                                    </tr>
                                </tbody>
                            </table></div>`}
            </section>
        </div>`;
    }
}

function renderReportBarangayRow(
    barangay: BarangayRow,
    index: number,
    categories: StressBreakdown[],
): string {
    return `<tr>
        <td class="adverse-report-no">${index + 1}</td>
        <th scope="row" class="adverse-report-name">${escapeHtml(barangay.barangay_name)}</th>
        ${categories.map((category) => {
            const item = barangay.stress_breakdown.find((stress) => stress.code === category.code);
            return `<td class="mono">${item?.record_count ? numberFormat.format(item.area_ha) : ''}</td><td class="mono">${item?.record_count ? numberFormat.format(item.farmers) : ''}</td>`;
        }).join('')}
    </tr>`;
}

function renderVerifiedCopyDialog(municipality: MunicipalityRow): string {
    return `<div class="ov adverse-overlay verified-copy-overlay" role="presentation">
        <section class="dlg adverse-dialog verified-copy-dialog" role="dialog" aria-modal="true" aria-labelledby="verified-copy-title" aria-describedby="verified-copy-description">
            <button class="btn ghost sm adverse-dialog-close" type="button" data-close-verified-copy aria-label="Close verified copy request"><span aria-hidden="true">×</span> Close</button>
            <p class="eyebrow">Document request</p>
            <h2 id="verified-copy-title">Request a verified copy</h2>
            <p id="verified-copy-description" class="verified-copy-intro">Complete this form to request a verified copy of the currently published adverse rice area information.</p>
            <form class="verified-copy-form" data-verified-copy-form>
                <div class="verified-copy-fields">
                    <div class="field"><label for="copy-email">Email</label><input id="copy-email" name="email" type="email" autocomplete="email" maxlength="254" required /></div>
                    <div class="field"><label for="copy-name">Name</label><input id="copy-name" name="name" type="text" autocomplete="name" maxlength="160" required /></div>
                    <div class="field"><label for="copy-scope">Data coverage</label><select id="copy-scope" name="scope_level" required>
                        <option value="municipality" selected>This municipality — ${escapeHtml(municipality.municipality_name)}</option>
                        <option value="province">Entire province — ${escapeHtml(municipality.province_name)}</option>
                    </select></div>
                    <div class="field"><label for="copy-sector">Sector</label><select id="copy-sector" name="sector" data-copy-sector required>
                        <option value="">Select sector</option>
                        <option>Government</option>
                        <option>Farmer/Agricultural Cooperative</option>
                        <option>Academe</option>
                        <option>Researcher</option>
                        <option>Business/Private</option>
                        <option>Other</option>
                    </select></div>
                    <div class="field" data-copy-other="sector" hidden><label for="copy-sector-other">Please specify sector</label><input id="copy-sector-other" name="sector_other" type="text" maxlength="120" /></div>
                    <div class="field"><label for="copy-purpose">Purpose</label><select id="copy-purpose" name="purpose" data-copy-purpose required>
                        <option value="">Select purpose</option>
                        <option>For educational/research use</option>
                        <option>For policy and planning use</option>
                        <option>Other</option>
                    </select></div>
                    <div class="field" data-copy-other="purpose" hidden><label for="copy-purpose-other">Please specify purpose</label><input id="copy-purpose-other" name="purpose_other" type="text" maxlength="500" /></div>
                </div>
                <fieldset class="verified-copy-ack">
                    <legend>Acknowledgement</legend>
                    <p>I certify that I have truthfully accomplished this form; and hereby authorize the Department of Agriculture Regional Field Office 5 to collect and process the data indicated herein. I understand that my personal information is protected by RA 10173; Data Privacy Act of 2012.</p>
                    <label class="verified-copy-consent"><input id="copy-acknowledgement" name="acknowledgement" type="checkbox" required /> <span>By checking this means I agree and this is as good as affixing my signature.</span></label>
                </fieldset>
                <p class="verified-copy-message" data-copy-message role="alert" aria-live="assertive"></p>
                <div class="verified-copy-actions"><button class="btn" type="submit">Submit request</button><button class="btn ghost" type="button" data-close-verified-copy>Cancel</button></div>
            </form>
        </section>
    </div>`;
}

function reportCategoryLabel(code: string): string {
    const labels: Record<string, string> = {
        F: 'Flood',
        S: 'Salt-Affected',
        D: 'Drought',
        FD: 'Flood and Drought',
        FS: 'Flood and Salt-Affected',
        SD: 'Drought and Salt-Affected',
        FSD: 'Flood, Salt-Affected and Drought',
    };
    return labels[code] ?? code;
}

function metricFor(row: MunicipalityRow, code: string, metric: 'area_ha' | 'farmers'): number {
    if (!code) {
        return Number(metric === 'area_ha' ? row.total_affected_area_ha : row.affected_farmers);
    }
    return Number(row.stress_breakdown.find((stress) => stress.code === code)?.[metric] ?? 0);
}

function sortValue(row: MunicipalityRow, key: SortKey, stressCode: string): string | number {
    if (key === 'area_ha') {
        return metricFor(row, stressCode, 'area_ha');
    }
    if (key === 'farmers') {
        return metricFor(row, stressCode, 'farmers');
    }
    if (key === 'ha_per_farmer') {
        const farmers = metricFor(row, stressCode, 'farmers');
        return farmers > 0 ? metricFor(row, stressCode, 'area_ha') / farmers : Number.NEGATIVE_INFINITY;
    }
    return row[key];
}

function downloadCsv(rows: MunicipalityRow[], stressCode: string): void {
    const headings = ['municipality', 'province', 'stress_types', 'area_ha', 'farmers', 'ha_per_farmer'];
    const lines = [headings.join(','), ...rows.map((row) => [
        row.municipality_name,
        row.province_name,
        row.stress_breakdown
            .filter((stress) => stress.record_count > 0 && (!stressCode || stress.code === stressCode))
            .map((stress) => reportCategoryLabel(stress.code))
            .join('; '),
        metricFor(row, stressCode, 'area_ha'),
        metricFor(row, stressCode, 'farmers'),
        metricFor(row, stressCode, 'farmers') > 0
            ? averageFormat.format(metricFor(row, stressCode, 'area_ha') / metricFor(row, stressCode, 'farmers'))
            : '—',
    ].map(csvCell).join(','))];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'bicol-adverse-data.csv';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function csvCell(value: string | number): string {
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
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
