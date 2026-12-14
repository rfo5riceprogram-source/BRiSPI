import L from 'leaflet';
import { getSupabaseClient } from './supabase';

interface Province {
    adm2_pcode: string;
    name: string;
}

interface Municipality {
    adm3_pcode: string;
    name: string;
    province_pcode: string;
}

interface StressType {
    code: string;
    label: string;
    color: string;
    sort_order: number;
}

interface MapProperties {
    barangay_pcode: string;
    barangay_name: string;
    municipality_name: string;
    province_name: string;
    dominant_code: string;
    dominant_label: string;
    dominant_color: string;
    total_affected_area_ha: number;
    affected_farmers: number;
    stresses: Array<{ code: string; label: string; color: string; area_ha: number; farmers: number }>;
}

interface MapFeatureCollection {
    type: 'FeatureCollection';
    features: Array<{ type: 'Feature'; geometry: GeoJSON.Geometry; properties: MapProperties }>;
}

interface Practice {
    id: number;
    stress_code: string | null;
    season: 'Wet' | 'Dry' | null;
    category: string;
    practice_text: string;
    source: string | null;
}

interface SeedRecommendation {
    stress_code: string | null;
    season: 'Wet' | 'Dry' | null;
    seed_type: string;
    variety: string;
    seeding_rate: string | null;
    notes: string | null;
}

interface YieldRecord {
    stress_code: string | null;
    season: 'Wet' | 'Dry' | null;
    avg_farm_size_ha: number | null;
    yield_t_ha: number | null;
}

const practiceTabs = ['Seeds', 'Land', 'Crop', 'Nutrients', 'Water', 'Pests', 'Harvest'] as const;
type PracticeTab = typeof practiceTabs[number];
const numericFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export function renderMapPage(): string {
    return `
        <section class="public-page map-page" aria-labelledby="map-page-title">
            <div class="map-workspace">
                <aside class="map-controls card" aria-label="Map layers and filters">
                    <a class="map-back-link" href="#home">Back to hub</a>
                    <div class="map-brand">
                        <img src="/images/logo-da.png" alt="Department of Agriculture Region 5" width="48" height="48" />
                        <p>Department of Agriculture<br />Regional Field Office V</p>
                    </div>
                    <div class="map-controls-heading">
                        <div>
                            <p class="lbl">Bicol Region</p>
                            <h1 id="map-page-title">Map of Stress-Prone Rice Areas</h1>
                        </div>
                        <button class="btn ghost sm map-reset" type="button" data-map-reset>Reset</button>
                        <button class="btn ghost sm map-drawer-close" type="button" data-map-close aria-label="Close map filters">Close</button>
                    </div>
                    <fieldset class="map-layer-list map-province-list">
                        <legend>Province</legend>
                        <div id="map-province-options"><p class="muted" role="status">Loading provinces...</p></div>
                    </fieldset>
                    <fieldset class="map-layer-list map-stress-list">
                        <legend>Stress type</legend>
                        <div id="map-stress-options"><p class="muted" role="status">Loading map layers...</p></div>
                    </fieldset>
                    <p class="map-record-count" id="map-record-count" aria-live="polite">Loading published barangays across Bicol...</p>
                    <div class="map-legend-note"><span></span>Color indicates the barangay's largest published stress category.</div>
                </aside>
                <div class="map-main">
                    <div class="map-mobile-toolbar"><span id="map-mobile-location">Bicol Region</span><button class="btn ghost sm" type="button" data-map-open aria-expanded="false">Map filters</button></div>
                    <div class="map-frame">
                        <div id="stress-map" class="stress-map" role="region" aria-label="Map of published rice stress by barangay"></div>
                        <div id="map-state" class="map-state" role="status">Loading map options...</div>
                        <section id="map-feature-panel" class="map-feature-panel" hidden aria-label="Selected barangay details"></section>
                    </div>
                </div>
            </div>
        </section>`;
}

export function renderPracticesPage(): string {
    return `
        <section class="public-page practices-page" aria-labelledby="practices-title">
            <header class="public-page-head">
                <p class="eyebrow">Field guidance · Bicol Region</p>
                <h1 id="practices-title">Farm Practices</h1>
                <p>Browse locally informed recommendations by province, growing condition, and season.</p>
            </header>
            <section class="card practices-explorer" aria-label="Farm practices filters">
                <div class="practices-filters">
                    <div class="field"><label for="practice-province">Province</label><select id="practice-province" name="practice-province"><option value="">Loading provinces...</option></select></div>
                    <div class="field"><label for="practice-stress">Growing condition</label><select id="practice-stress" name="practice-stress"><option value="all">All conditions</option><option value="normal">Normal conditions</option></select></div>
                    <div class="field"><label for="practice-season">Season</label><select id="practice-season" name="practice-season"><option value="">Any season</option><option value="Wet">Wet season</option><option value="Dry">Dry season</option></select></div>
                </div>
                <div class="practice-context" id="practice-context" role="status">Loading reference data...</div>
                <div class="tabs practice-tabs" role="tablist" aria-label="Farm practice category">
                    ${practiceTabs.map((tab, index) => `<button type="button" role="tab" id="practice-tab-${tab.toLowerCase()}" aria-controls="practice-panel" aria-selected="${index === 0}">${tab}</button>`).join('')}
                </div>
                <section id="practice-panel" role="tabpanel" aria-labelledby="practice-tab-seeds" aria-live="polite">
                    <div class="card practice-loading" role="status"><p class="muted">Loading farm practices...</p></div>
                </section>
            </section>
            <p class="practice-disclaimer">Recommendations are reference information. Follow current local advisories and consult your municipal agriculture office before making farm decisions.</p>
        </section>`;
}

export function renderLoginPage(): string {
    return `
        <section class="public-page login-page" aria-labelledby="login-title">
            <div class="login-story">
                <p class="eyebrow">For local agriculture offices</p>
                <h1 id="login-title">Local knowledge helps build a clearer picture.</h1>
                <p>LGU accounts can submit municipality-level stress reports for review by the Department of Agriculture.</p>
                <div class="login-steps" aria-label="Reporting process">
                    <div><span>01</span><p><strong>Register</strong><small>Use your LGU email and select your municipality.</small></p></div>
                    <div><span>02</span><p><strong>Wait for approval</strong><small>DA staff review new account requests.</small></p></div>
                    <div><span>03</span><p><strong>Submit reports</strong><small>Approved LGU accounts can send reports for review.</small></p></div>
                </div>
            </div>
            <div class="login-card card" id="login-content">
                <div class="login-switch" role="tablist" aria-label="Account access">
                    <button type="button" role="tab" id="login-tab-signin" aria-selected="true" data-auth-mode="signin">Sign in</button>
                    <button type="button" role="tab" id="login-tab-register" aria-selected="false" data-auth-mode="register">Register LGU</button>
                </div>
                <div id="login-panel" role="tabpanel" aria-labelledby="login-tab-signin"></div>
                <div id="login-message" role="status" aria-live="polite"></div>
            </div>
        </section>`;
}

export function mountMapPage(): void {
    const mapElement = document.querySelector<HTMLElement>('#stress-map');
    const provinceOptions = document.querySelector<HTMLElement>('#map-province-options');
    const stressContainer = document.querySelector<HTMLElement>('#map-stress-options');
    const state = document.querySelector<HTMLElement>('#map-state');
    const count = document.querySelector<HTMLElement>('#map-record-count');
    const panel = document.querySelector<HTMLElement>('#map-feature-panel');
    const controls = document.querySelector<HTMLElement>('.map-controls');
    const mapShell = document.querySelector<HTMLElement>('.map-workspace');
    const mobileLocation = document.querySelector<HTMLElement>('#map-mobile-location');
    if (!mapElement || !provinceOptions || !stressContainer || !state || !count || !panel || !controls || !mapShell || !mobileLocation) {
        return;
    }

    const provinceFilters: HTMLElement = provinceOptions;
    const layerOptions: HTMLElement = stressContainer;
    const mapState: HTMLElement = state;
    const mapCount: HTMLElement = count;
    const featurePanel: HTMLElement = panel;
    const mapControls: HTMLElement = controls;
    const workspace: HTMLElement = mapShell;
    const locationLabel: HTMLElement = mobileLocation;
    const leafletMap = L.map(mapElement, { zoomControl: false, minZoom: 6 }).setView([13.25, 123.5], 8);
    L.control.zoom({ position: 'bottomright' }).addTo(leafletMap);
    const mapboxToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN?.trim();
    if (mapboxToken) {
        L.tileLayer(`https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token=${encodeURIComponent(mapboxToken)}`, {
            maxZoom: 22,
            attribution: '&copy; <a href="https://www.mapbox.com/about/maps/">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> <a href="https://www.mapbox.com/map-feedback/">Improve this map</a>',
        }).addTo(leafletMap);
    } else {
        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
            subdomains: 'abcd',
            maxZoom: 19,
            attribution: '&copy; <a href="https://carto.com/attributions">CARTO</a> &copy; OpenStreetMap contributors',
        }).addTo(leafletMap);
    }

    let provinces: Province[] = [];
    let stressTypes: StressType[] = [];
    let selectedProvinces = new Set<string>();
    let selectedCodes = new Set<string>();
    let boundaryLayer: L.GeoJSON | null = null;
    let requestId = 0;

    mapControls.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }
        if (target.closest('[data-map-retry]')) {
            void loadFilters();
        } else if (target.closest('[data-map-reset]')) {
            selectedProvinces = new Set(provinces.map((item) => item.adm2_pcode));
            selectedCodes = new Set(stressTypes.map((item) => item.code));
            syncFilterInputs();
            updateLocationLabel();
            void loadBoundaries();
        }
    });
    workspace.querySelectorAll<HTMLButtonElement>('[data-map-open]').forEach((button) => {
        button.addEventListener('click', () => {
            workspace.classList.add('map-controls-open');
            button.setAttribute('aria-expanded', 'true');
            mapControls.querySelector<HTMLButtonElement>('[data-map-close]')?.focus();
        });
    });
    mapControls.querySelector<HTMLButtonElement>('[data-map-close]')?.addEventListener('click', () => {
        workspace.classList.remove('map-controls-open');
        workspace.querySelector<HTMLButtonElement>('[data-map-open]')?.setAttribute('aria-expanded', 'false');
        workspace.querySelector<HTMLButtonElement>('[data-map-open]')?.focus();
    });
    mapControls.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key === 'Escape' && workspace.classList.contains('map-controls-open')) {
            workspace.classList.remove('map-controls-open');
            workspace.querySelector<HTMLButtonElement>('[data-map-open]')?.setAttribute('aria-expanded', 'false');
            workspace.querySelector<HTMLButtonElement>('[data-map-open]')?.focus();
        }
    });

    provinceFilters.addEventListener('change', (event: Event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) {
            return;
        }
        if (target.hasAttribute('data-province-all')) {
            selectedProvinces = target.checked
                ? new Set(provinces.map((item) => item.adm2_pcode))
                : new Set();
        } else if (target.dataset.province) {
            if (target.checked) {
                selectedProvinces.add(target.dataset.province);
            } else {
                selectedProvinces.delete(target.dataset.province);
            }
        } else {
            return;
        }
        syncFilterInputs();
        updateLocationLabel();
        void loadBoundaries();
    });
    layerOptions.addEventListener('change', (event: Event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement) || !target.dataset.stress) {
            return;
        }
        if (target.checked) {
            selectedCodes.add(target.dataset.stress);
        } else {
            selectedCodes.delete(target.dataset.stress);
        }
        void loadBoundaries();
    });
    void loadFilters();

    async function loadFilters(): Promise<void> {
        mapState.textContent = 'Loading provinces and stress layers...';
        try {
            const client = getSupabaseClient();
            const [{ data: provinceData, error: provinceError }, { data: stressData, error: stressError }] = await Promise.all([
                client.from('provinces').select('adm2_pcode,name').order('name'),
                client.from('stress_types').select('code,label,color,sort_order').order('sort_order'),
            ]);
            if (provinceError) {
                throw new Error(provinceError.message);
            }
            if (stressError) {
                throw new Error(stressError.message);
            }
            provinces = (provinceData ?? []) as Province[];
            stressTypes = (stressData ?? []) as StressType[];
            selectedProvinces = new Set(provinces.map((item) => item.adm2_pcode));
            provinceFilters.innerHTML = `
                <label class="map-check-option map-select-all"><input type="checkbox" data-province-all checked /><span>All provinces</span></label>
                <div class="map-province-grid">${provinces.map((item) => `
                    <label class="map-check-option">
                        <input type="checkbox" data-province="${escapeHtml(item.adm2_pcode)}" checked />
                        <span>${escapeHtml(item.name)}</span>
                    </label>`).join('')}
                </div>`;
            layerOptions.innerHTML = stressTypes.map((item) => `
                <label class="map-layer-option">
                    <input type="checkbox" data-stress="${escapeHtml(item.code)}" checked />
                    <span class="map-layer-swatch" style="--layer-color:${escapeHtml(item.color)}"></span>
                    <span>${escapeHtml(item.label)}</span>
                </label>`).join('');
            selectedCodes = new Set(stressTypes.map((item) => item.code));
            updateLocationLabel();
            mapState.textContent = 'Loading published barangays across Bicol...';
            mapCount.textContent = 'Loading published barangays...';
            void loadBoundaries();
        } catch (error) {
            mapState.innerHTML = `Map layers could not be loaded: ${escapeHtml(errorMessage(error))}<br><button class="btn ghost sm" type="button" data-map-retry style="margin-top:8px">Retry</button>`;
            mapState.classList.add('map-state-error');
        }
    }

    async function loadBoundaries(): Promise<void> {
        const request = ++requestId;
        const provinceCodes = [...selectedProvinces];
        if (provinceCodes.length === 0) {
            boundaryLayer?.remove();
            boundaryLayer = null;
            mapState.hidden = false;
            mapState.classList.remove('map-state-error');
            mapState.textContent = 'Select at least one province to show its boundaries.';
            mapCount.textContent = '0 provinces selected';
            featurePanel.hidden = true;
            return;
        }
        if (selectedCodes.size === 0) {
            boundaryLayer?.remove();
            boundaryLayer = null;
            mapState.hidden = false;
            mapState.classList.remove('map-state-error');
            mapState.textContent = 'Select at least one stress type to show barangays.';
            mapCount.textContent = '0 barangays shown';
            featurePanel.hidden = true;
            return;
        }

        const selectedProvinceNames = provinces
            .filter((item) => selectedProvinces.has(item.adm2_pcode))
            .map((item) => item.name);
        const areaLabel = selectedProvinceNames.length === provinces.length
            ? 'Bicol'
            : selectedProvinceNames.join(', ');
        mapState.hidden = false;
        mapState.classList.remove('map-state-error');
        mapState.textContent = `Loading ${areaLabel} boundaries...`;
        mapCount.textContent = 'Loading published barangays...';
        featurePanel.hidden = true;
        try {
            const { data, error } = await getSupabaseClient().rpc('rpc_map_barangays', {
                p_provinces: provinceCodes,
                p_stress_codes: [...selectedCodes],
            });
            if (error) {
                throw new Error(error.message);
            }
            if (request !== requestId) {
                return;
            }
            const collection = data as MapFeatureCollection;
            boundaryLayer?.remove();
            boundaryLayer = null;
            if (!collection?.features?.length) {
                mapState.hidden = false;
                mapState.textContent = `No published barangay stress records found for ${areaLabel}.`;
                mapCount.textContent = '0 barangays shown';
                return;
            }
            boundaryLayer = L.geoJSON(collection as GeoJSON.GeoJsonObject, {
                style: (feature) => ({
                    color: '#34433b',
                    weight: 0.7,
                    opacity: 0.8,
                    fillColor: String(feature?.properties?.dominant_color ?? '#54715f'),
                    fillOpacity: 0.88,
                }),
                onEachFeature: (feature, layer) => {
                    const properties = feature.properties as MapProperties;
                    layer.on('click', () => showFeature(properties, featurePanel));
                    layer.on('mouseover', () => (layer as L.Path).setStyle({ weight: 2.5, fillOpacity: 0.85 }));
                    layer.on('mouseout', () => boundaryLayer?.resetStyle(layer));
                },
            }).addTo(leafletMap);
            leafletMap.fitBounds(boundaryLayer.getBounds(), {
                paddingTopLeft: [window.matchMedia('(max-width: 640px)').matches ? 24 : 300, 24],
                paddingBottomRight: [24, 24],
                maxZoom: provinceCodes.length > 1 ? 9 : 11,
            });
            mapState.hidden = true;
            mapCount.textContent = `${integerFormat(collection.features.length)} barangays shown`;
        } catch (error) {
            if (request === requestId) {
                mapState.hidden = false;
                mapState.classList.add('map-state-error');
                mapState.textContent = /schema cache/i.test(errorMessage(error)) && /rpc_map_barangays/.test(errorMessage(error))
                    ? 'The map RPC is not installed yet. Apply supabase/migrations/004_map_rpc.sql, then reload.'
                    : `Map boundaries could not be loaded: ${errorMessage(error)}`;
                mapCount.textContent = 'Map data is unavailable.';
            }
        }
    }

    function syncFilterInputs(): void {
        const allProvinces = provinceFilters.querySelector<HTMLInputElement>('[data-province-all]');
        if (allProvinces) {
            allProvinces.checked = provinces.length > 0 && selectedProvinces.size === provinces.length;
        }
        provinceFilters.querySelectorAll<HTMLInputElement>('[data-province]').forEach((input) => {
            input.checked = selectedProvinces.has(input.dataset.province ?? '');
        });
        layerOptions.querySelectorAll<HTMLInputElement>('[data-stress]').forEach((input) => {
            input.checked = selectedCodes.has(input.dataset.stress ?? '');
        });
    }

    function updateLocationLabel(): void {
        const selectedNames = provinces
            .filter((item) => selectedProvinces.has(item.adm2_pcode))
            .map((item) => item.name);
        locationLabel.textContent = selectedNames.length === provinces.length
            ? 'Bicol Region'
            : selectedNames.length === 1
                ? selectedNames[0]
                : `${selectedNames.length} provinces selected`;
    }

    function showFeature(properties: MapProperties, target: HTMLElement): void {
        target.hidden = false;
        target.innerHTML = `
            <div class="map-feature-heading">
                <div><p class="eyebrow">${escapeHtml(properties.municipality_name)} · ${escapeHtml(properties.province_name)}</p><h2>${escapeHtml(properties.barangay_name)}</h2></div>
                <button class="map-feature-close" type="button" aria-label="Close barangay details">×</button>
            </div>
            <p class="map-dominant-badge"><i style="background:${escapeHtml(properties.dominant_color)}"></i>${escapeHtml(properties.dominant_label)}</p>
            <div class="map-feature-totals"><div><span>Affected area</span><strong>${numericFormat.format(properties.total_affected_area_ha)} ha</strong></div><div><span>Affected farmers</span><strong>${numericFormat.format(properties.affected_farmers)}</strong></div></div>
            <h3>Published stress records</h3>
            <ul class="map-stress-list">${properties.stresses.map((item) => `<li><i style="background:${escapeHtml(item.color)}"></i><span>${escapeHtml(item.label)}</span><strong>${numericFormat.format(item.area_ha)} ha</strong><small>${numericFormat.format(item.farmers)} farmers</small></li>`).join('')}</ul>`;
        target.querySelector<HTMLButtonElement>('.map-feature-close')?.addEventListener('click', () => {
            target.hidden = true;
        });
        target.querySelector<HTMLButtonElement>('.map-feature-close')?.focus();
    }
}

export function mountPracticesPage(): void {
    const provinceSelect = document.querySelector<HTMLSelectElement>('#practice-province');
    const stressSelect = document.querySelector<HTMLSelectElement>('#practice-stress');
    const seasonSelect = document.querySelector<HTMLSelectElement>('#practice-season');
    const panel = document.querySelector<HTMLElement>('#practice-panel');
    const context = document.querySelector<HTMLElement>('#practice-context');
    const tabs = document.querySelector<HTMLElement>('.practice-tabs');
    if (!provinceSelect || !stressSelect || !seasonSelect || !panel || !context || !tabs) {
        return;
    }

    const provinceFilter: HTMLSelectElement = provinceSelect;
    const stressFilter: HTMLSelectElement = stressSelect;
    const seasonFilter: HTMLSelectElement = seasonSelect;
    const practicePanel: HTMLElement = panel;
    const practiceContext: HTMLElement = context;
    const practiceTabsElement: HTMLElement = tabs;
    let selectedTab: PracticeTab = 'Seeds';
    let loadingRequest = 0;
    const filters = [provinceFilter, stressFilter, seasonFilter];
    filters.forEach((select) => select.addEventListener('change', () => void load()));
    practiceTabsElement.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLButtonElement) || !practiceTabs.includes(target.textContent as PracticeTab)) {
            return;
        }
        selectedTab = target.textContent as PracticeTab;
        practiceTabsElement.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((tab) => tab.setAttribute('aria-selected', String(tab === target)));
        practicePanel.setAttribute('aria-labelledby', target.id);
        void load();
    });
    practiceTabsElement.addEventListener('keydown', (event: KeyboardEvent) => {
        if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) {
            return;
        }
        const buttons = [...practiceTabsElement.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
        const activeIndex = buttons.findIndex((button) => button.getAttribute('aria-selected') === 'true');
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
            : (activeIndex + (event.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length;
        event.preventDefault();
        buttons[nextIndex]?.click();
        buttons[nextIndex]?.focus();
    });
    void loadFilters();

    async function loadFilters(): Promise<void> {
        try {
            const client = getSupabaseClient();
            const [{ data: provinceData, error: provinceError }, { data: stressData, error: stressError }] = await Promise.all([
                client.from('provinces').select('adm2_pcode,name').order('name'),
                client.from('stress_types').select('code,label,sort_order').order('sort_order'),
            ]);
            if (provinceError) {
                throw new Error(provinceError.message);
            }
            if (stressError) {
                throw new Error(stressError.message);
            }
            const provinces = (provinceData ?? []) as Province[];
            const stressTypes = stressData as Array<Pick<StressType, 'code' | 'label' | 'sort_order'>> | null;
            provinceFilter.innerHTML = `<option value="">Select a province</option>${provinces.map((item) => `<option value="${escapeHtml(item.adm2_pcode)}">${escapeHtml(item.name)}</option>`).join('')}`;
            stressFilter.innerHTML = `<option value="all">All conditions</option><option value="normal">Normal conditions</option>${(stressTypes ?? []).map((item) => `<option value="${escapeHtml(item.code)}">${escapeHtml(item.label)}</option>`).join('')}`;
            if (provinces.length) {
                provinceFilter.value = provinces[0].adm2_pcode;
            }
            practiceContext.textContent = 'Recommendations are filtered to the selected province, condition, and season.';
            await load();
        } catch (error) {
            practicePanel.innerHTML = `<div class="card practice-error" role="alert"><h2>Reference data could not be loaded</h2><p>${escapeHtml(errorMessage(error))}</p><button class="btn ghost sm" type="button" data-practice-retry>Retry</button></div>`;
            practicePanel.querySelector<HTMLButtonElement>('[data-practice-retry]')?.addEventListener('click', () => void loadFilters());
        }
    }

    async function load(): Promise<void> {
        const request = ++loadingRequest;
        if (!provinceFilter.value) {
            practicePanel.innerHTML = '<div class="practice-empty" role="status"><h2>Select a province</h2><p>Choose a province to see its farm practice reference information.</p></div>';
            return;
        }
        practicePanel.innerHTML = '<div class="card practice-loading" role="status"><p class="muted">Loading farm practices...</p></div>';
        const selectedCondition = stressFilter.value;
        const stress = selectedCondition === 'all' || selectedCondition === 'normal' ? null : selectedCondition;
        const season = seasonFilter.value || null;
        const client = getSupabaseClient();
        const basePractices = client.from('practices').select('id,stress_code,season,category,practice_text,source')
            .eq('province_pcode', provinceFilter.value).eq('category', selectedTab).order('sort_order');
        const practiceQuery = selectedCondition === 'all'
            ? basePractices
            : stress
                ? basePractices.eq('stress_code', stress)
                : basePractices.is('stress_code', null);
        const seasonQuery = season
            ? practiceQuery.eq('season', season)
            : practiceQuery;
        try {
            const [{ data: practiceData, error: practiceError }, seedResult, yieldResult] = await Promise.all([
                seasonQuery,
                selectedTab === 'Seeds'
                    ? client.from('seed_recommendations').select('stress_code,season,seed_type,variety,seeding_rate,notes')
                        .eq('province_pcode', provinceFilter.value)
                        .order('variety')
                    : Promise.resolve({ data: [], error: null }),
                client.from('baseline_yields').select('stress_code,season,avg_farm_size_ha,yield_t_ha')
                    .eq('province_pcode', provinceFilter.value)
                    .order('season'),
            ]);
            if (practiceError) {
                throw new Error(practiceError.message);
            }
            if (seedResult.error) {
                throw new Error(seedResult.error.message);
            }
            if (yieldResult.error) {
                throw new Error(yieldResult.error.message);
            }
            if (request !== loadingRequest) {
                return;
            }
            const practices = (practiceData ?? []) as Practice[];
            const matchesCondition = (record: { stress_code: string | null }): boolean => selectedCondition === 'all'
                || (selectedCondition === 'normal' ? record.stress_code === null : record.stress_code === stress);
            const seeds = ((seedResult.data ?? []) as SeedRecommendation[]).filter((seed) =>
                matchesCondition(seed) && (!season || seed.season === season),
            );
            const yieldRecords = ((yieldResult.data ?? []) as YieldRecord[]).filter((record) =>
                matchesCondition(record) && (!season || record.season === season),
            );
            const conditionLabel = stressFilter.selectedOptions[0]?.textContent ?? 'All conditions';
            practicePanel.innerHTML = renderPracticeResults(selectedTab, practices, seeds, yieldRecords, stress, conditionLabel);
        } catch (error) {
            if (request === loadingRequest) {
                practicePanel.innerHTML = `<div class="card practice-error" role="alert"><h2>Farm practices could not be loaded</h2><p>${escapeHtml(errorMessage(error))}</p><button class="btn ghost sm" type="button" data-practice-retry>Retry</button></div>`;
                practicePanel.querySelector<HTMLButtonElement>('[data-practice-retry]')?.addEventListener('click', () => void load());
            }
        }
    }
}

function renderPracticeResults(
    tab: PracticeTab,
    practices: Practice[],
    seeds: SeedRecommendation[],
    yieldRecords: YieldRecord[],
    stress: string | null,
    conditionLabel: string,
): string {
    if (!practices.length && !seeds.length && !yieldRecords.length) {
        return `<div class="practice-empty" role="status">
            <span class="practice-empty-icon" aria-hidden="true">+</span>
            <p class="eyebrow">FGD baseline data</p>
            <h2>Province-specific guidance is coming soon</h2>
            <p>No ${escapeHtml(tab.toLowerCase())} recommendations are available for this selection yet. Content will be added when the province FGD baseline is ready.</p>
        </div>`;
    }
    return `<div class="practice-results">
        ${stress || conditionLabel === 'Normal conditions' ? `<p class="practice-selected-condition">Showing recommendations for <strong>${escapeHtml(conditionLabel)}</strong></p>` : ''}
        ${yieldRecords.length ? `<section class="yield-list"><h2>Baseline yield reference</h2>${yieldRecords.map((yieldRecord) => `<article class="yield-summary">${yieldRecord.stress_code ? `<span class="badge">${escapeHtml(yieldRecord.stress_code)}</span>` : '<span class="badge">Normal conditions</span>'}${yieldRecord.season ? `<span class="yield-season">${escapeHtml(yieldRecord.season)} season</span>` : ''}<div>${yieldRecord.avg_farm_size_ha === null ? '' : `<span><strong>${numericFormat.format(yieldRecord.avg_farm_size_ha)} ha</strong><small>Average farm size</small></span>`}${yieldRecord.yield_t_ha === null ? '' : `<span><strong>${numericFormat.format(yieldRecord.yield_t_ha)} t/ha</strong><small>Baseline yield</small></span>`}</div></article>`).join('')}</section>` : ''}
        ${seeds.length ? `<section class="seed-list"><h2>Seed recommendations</h2>${seeds.map((seed) => `<article class="seed-card"><div><p class="lbl">${escapeHtml(seed.seed_type)}</p><h3>${escapeHtml(seed.variety)}</h3></div>${seed.seeding_rate ? `<p><span>Seeding rate</span><strong>${escapeHtml(seed.seeding_rate)}</strong></p>` : ''}${seed.notes ? `<p class="muted">${escapeHtml(seed.notes)}</p>` : ''}</article>`).join('')}</section>` : ''}
        ${practices.length ? `<section class="practice-advice-list"><h2>${escapeHtml(tab)} guidance</h2>${practices.map((practice) => `<article class="practice-advice-card"><span class="practice-advice-marker" aria-hidden="true"></span><div><p>${escapeHtml(practice.practice_text)}</p>${practice.source ? `<small>Source: ${escapeHtml(practice.source)}</small>` : ''}</div></article>`).join('')}</section>` : ''}
    </div>`;
}

export function mountLoginPage(): void {
    const container = document.querySelector<HTMLElement>('#login-content');
    const panel = document.querySelector<HTMLElement>('#login-panel');
    const message = document.querySelector<HTMLElement>('#login-message');
    if (!container || !panel || !message) {
        return;
    }
    const loginContainer: HTMLElement = container;
    const loginPanel: HTMLElement = panel;
    const loginMessage: HTMLElement = message;
    const modes = [...loginContainer.querySelectorAll<HTMLButtonElement>('[data-auth-mode]')];
    let mode: 'signin' | 'register' | 'reset' | 'recovery' = 'signin';
    let provinces: Province[] = [];
    let municipalities: Municipality[] = [];
    let locationDataState: 'loading' | 'ready' | 'error' = 'loading';

    loginContainer.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) {
            return;
        }
        const modeButton = target.closest<HTMLButtonElement>('[data-auth-mode]');
        if (modeButton) {
            mode = modeButton.dataset.authMode as 'signin' | 'register' | 'reset' | 'recovery';
            setMode();
            return;
        }
        if (target.closest('[data-reset-password]')) {
            mode = 'reset';
            setMode();
        }
        if (target.closest('[data-auth-signout]')) {
            void signOut();
        }
    });
    loginContainer.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof HTMLSelectElement && target.id === 'auth-province') {
            updateMunicipalityOptions(target.value);
        }
    });
    loginContainer.addEventListener('submit', (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) {
            return;
        }
        event.preventDefault();
        void submitAuth(form);
    });

    void initialize();

    async function initialize(): Promise<void> {
        setMode();
        try {
            const client = getSupabaseClient();
            const { data: sessionData, error: sessionError } = await client.auth.getSession();
            if (sessionError) {
                throw new Error(sessionError.message);
            }
            await showSession(sessionData.session?.user.id ?? null);
            client.auth.onAuthStateChange((event, session) => {
                if (event === 'PASSWORD_RECOVERY') {
                    mode = 'recovery';
                    setMode();
                } else {
                    void showSession(session?.user.id ?? null);
                }
            });
            const [provinceResult, municipalityResult] = await Promise.all([
                client.from('provinces').select('adm2_pcode,name').order('name'),
                client.from('municipalities').select('adm3_pcode,name,province_pcode').order('name'),
            ]);
            if (provinceResult.error || municipalityResult.error) {
                const errors = [
                    provinceResult.error ? `Provinces: ${provinceResult.error.message}` : '',
                    municipalityResult.error ? `Municipalities: ${municipalityResult.error.message}` : '',
                ].filter(Boolean);
                throw new Error(`Registration location data could not be loaded. ${errors.join(' ')}`);
            }
            provinces = (provinceResult.data ?? []) as Province[];
            municipalities = (municipalityResult.data ?? []) as Municipality[];
            locationDataState = 'ready';
            populateLocationFields();
        } catch (error) {
            locationDataState = 'error';
            populateLocationFields();
            showMessage(errorMessage(error), 'error');
        }
    }

    function setMode(): void {
        modes.forEach((button) => button.setAttribute('aria-selected', String(button.dataset.authMode === mode)));
        const heading = mode === 'signin' ? 'Welcome back'
            : mode === 'register' ? 'Request an LGU account'
                : mode === 'recovery' ? 'Choose a new password' : 'Reset your password';
        const intro = mode === 'signin' ? 'Sign in to your approved account.'
            : mode === 'register' ? 'Register with your municipality. Your account is pending approval by DA.'
                : mode === 'recovery' ? 'Choose a new password for your account.'
                    : 'We’ll email you a secure link to choose a new password.';
        loginPanel.setAttribute('aria-labelledby', mode === 'register' ? 'login-tab-register' : 'login-tab-signin');
        loginPanel.innerHTML = `
            <div class="auth-form-heading"><p class="eyebrow">Secure LGU access</p><h2>${heading}</h2><p>${intro}</p></div>
            <form class="auth-form" data-mode="${mode}">
                ${mode === 'register' ? `<div class="field"><label for="auth-name">Full name</label><input id="auth-name" name="full_name" type="text" autocomplete="name" required maxlength="120" /></div>
                    <div class="field"><label for="auth-province">Province</label><select id="auth-province" name="province_pcode" required disabled><option value="">Loading provinces...</option></select></div>
                    <div class="field"><label for="auth-municipality">Municipality</label><select id="auth-municipality" name="municipality_pcode" required disabled><option value="">Select a province first</option></select></div>` : ''}
                ${mode !== 'recovery' ? '<div class="field"><label for="auth-email">Work email</label><input id="auth-email" name="email" type="email" autocomplete="email" required /></div>' : ''}
                ${mode !== 'reset' ? `<div class="field"><label for="auth-password">${mode === 'recovery' ? 'New password' : 'Password'}</label><input id="auth-password" name="password" type="password" autocomplete="${mode === 'signin' ? 'current-password' : 'new-password'}" required minlength="8" /></div>` : ''}
                <div id="auth-form-error" class="err" role="alert" aria-live="assertive"></div>
                <button class="btn auth-submit" type="submit">${mode === 'signin' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'recovery' ? 'Update password' : 'Send reset link'}<span aria-hidden="true">→</span></button>
                ${mode === 'signin' ? '<button class="auth-text-button" type="button" data-reset-password>Forgot password?</button>' : ''}
                ${mode === 'reset' ? '<button class="auth-text-button" type="button" data-auth-mode="signin">Back to sign in</button>' : ''}
            </form>
            <p class="auth-security-note"><span aria-hidden="true">▣</span> Access is secured by Supabase authentication. Never share your password.</p>`;
        populateLocationFields();
    }

    function populateLocationFields(): void {
        const provinceSelect = loginPanel.querySelector<HTMLSelectElement>('#auth-province');
        if (!provinceSelect) return;

        const selectedProvince = provinces.some(({ adm2_pcode }) => adm2_pcode === provinceSelect.value)
            ? provinceSelect.value
            : '';
        const provincePlaceholder = locationDataState === 'loading'
            ? 'Loading provinces...'
            : locationDataState === 'error'
                ? 'Province list unavailable'
                : provinces.length ? 'Select your province' : 'No provinces available';
        provinceSelect.innerHTML = `<option value="">${provincePlaceholder}</option>${provinces.map((province) =>
            `<option value="${escapeHtml(province.adm2_pcode)}">${escapeHtml(province.name)}</option>`,
        ).join('')}`;
        provinceSelect.disabled = locationDataState !== 'ready' || provinces.length === 0;
        provinceSelect.value = selectedProvince;
        updateMunicipalityOptions(selectedProvince);
    }

    function updateMunicipalityOptions(provinceCode: string): void {
        const municipalitySelect = loginPanel.querySelector<HTMLSelectElement>('#auth-municipality');
        if (!municipalitySelect) return;

        if (locationDataState !== 'ready') {
            municipalitySelect.innerHTML = `<option value="">${locationDataState === 'loading' ? 'Loading municipalities...' : 'Municipality list unavailable'}</option>`;
            municipalitySelect.disabled = true;
            return;
        }
        if (!provinceCode) {
            municipalitySelect.innerHTML = '<option value="">Select a province first</option>';
            municipalitySelect.disabled = true;
            return;
        }

        const provinceMunicipalities = municipalities.filter(({ province_pcode }) => province_pcode === provinceCode);
        municipalitySelect.innerHTML = `<option value="">${provinceMunicipalities.length ? 'Select your municipality' : 'No municipalities available'}</option>${provinceMunicipalities.map((municipality) =>
            `<option value="${escapeHtml(municipality.adm3_pcode)}">${escapeHtml(municipality.name)}</option>`,
        ).join('')}`;
        municipalitySelect.disabled = provinceMunicipalities.length === 0;
    }

    async function submitAuth(form: HTMLFormElement): Promise<void> {
        const errorElement = form.querySelector<HTMLElement>('#auth-form-error');
        const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
        const data = new FormData(form);
        const email = String(data.get('email') ?? '').trim();
        if (!email && mode !== 'recovery') {
            if (errorElement) errorElement.textContent = 'Enter your email address.';
            return;
        }
        if (submit) {
            submit.disabled = true;
            submit.setAttribute('aria-busy', 'true');
        }
        if (errorElement) errorElement.textContent = '';
        loginMessage.textContent = '';
        try {
            const client = getSupabaseClient();
            if (mode === 'signin') {
                const password = String(data.get('password') ?? '');
                const { error } = await client.auth.signInWithPassword({ email, password });
                if (error) throw new Error(error.message);
                showMessage('You are signed in. Checking account approval...', 'success');
                await showSession((await client.auth.getUser()).data.user?.id ?? null);
            } else if (mode === 'register') {
                const fullName = String(data.get('full_name') ?? '').trim();
                const municipalityCode = String(data.get('municipality_pcode') ?? '');
                const password = String(data.get('password') ?? '');
                if (password.length < 8) {
                    throw new Error('Use a password with at least 8 characters.');
                }
                if (!fullName || !municipalityCode) {
                    throw new Error('Enter your name and select your municipality.');
                }
                const { data: result, error } = await client.auth.signUp({
                    email,
                    password,
                    options: {
                        emailRedirectTo: `${window.location.origin}/#login`,
                        data: { full_name: fullName, requested_municipality_pcode: municipalityCode },
                    },
                });
                if (error) throw new Error(error.message);
                showMessage(result.session
                    ? 'Registration received. Check your email to verify your address; your LGU access is pending administrator approval.'
                    : 'Registration received. Check your email to verify your address. Your LGU access remains pending administrator approval.',
                'success');
                form.reset();
                populateLocationFields();
            } else if (mode === 'recovery') {
                    const password = String(data.get('password') ?? '');
                    if (password.length < 8) {
                        throw new Error('Use a password with at least 8 characters.');
                    }
                    const { error } = await client.auth.updateUser({ password });
                    if (error) throw new Error(error.message);
                    mode = 'signin';
                    setMode();
                    showMessage('Your password has been updated. Sign in with your new password.', 'success');
                    form.reset();
            } else {
                const { error } = await client.auth.resetPasswordForEmail(email, {
                    redirectTo: `${window.location.origin}/#login`,
                });
                if (error) throw new Error(error.message);
                showMessage('If an account exists for this address, a password reset link will arrive by email.', 'success');
                form.reset();
            }
        } catch (error) {
            if (errorElement) {
                errorElement.textContent = errorMessage(error);
            }
        } finally {
            if (submit) {
                submit.disabled = false;
                submit.removeAttribute('aria-busy');
            }
        }
    }

    async function showSession(userId: string | null): Promise<void> {
        if (!userId) {
            if (loginPanel.querySelector('[data-auth-signout]')) {
                setMode();
            }
            return;
        }
        try {
            const { data, error } = await getSupabaseClient()
                .from('profiles')
                .select('full_name,role,approval,municipality_pcode')
                .eq('id', userId)
                .maybeSingle();
            if (error) {
                throw new Error(error.message);
            }
            if (!data) {
                showMessage('You are signed in, but the account profile is not available yet. Contact the project administrator.', 'error');
                return;
            }
            const profile = data as { role: string; approval: string; municipality_pcode: string | null };
            if (profile.role === 'Admin' && profile.approval === 'Approved' && window.location.hash === '#login') {
                window.location.hash = '#admin';
                return;
            }
            if (profile.role === 'LGU' && profile.approval === 'Approved' && window.location.hash === '#login') {
                window.location.hash = '#lgu';
                return;
            }
            const municipalityCode = profile.municipality_pcode;
            const municipalityName = municipalityCode
                ? await getSupabaseClient().from('municipalities').select('name').eq('adm3_pcode', municipalityCode).maybeSingle()
                : { data: null, error: null };
            if (municipalityName.error) {
                throw new Error(municipalityName.error.message);
            }
            loginPanel.innerHTML = `
                <div class="account-welcome">
                    <span class="account-mark" aria-hidden="true">${escapeHtml(String((data as { full_name: string }).full_name).slice(0, 1).toUpperCase())}</span>
                    <p class="eyebrow">Account status</p>
                    <h2>Welcome, ${escapeHtml((data as { full_name: string }).full_name)}</h2>
                    <span class="role-chip">${escapeHtml((data as { role: string }).role)}</span>
                    <div class="account-status-card"><span>Approval</span><strong>${escapeHtml((data as { approval: string }).approval)}</strong></div>
                    ${municipalityName.data ? `<p class="muted">Municipality: ${escapeHtml((municipalityName.data as { name: string }).name)}</p>` : ''}
                    ${(data as { approval: string }).approval === 'Pending' ? '<p class="account-pending-note">Your account is waiting for administrator approval. You can sign in again after you receive confirmation.</p>' : ''}
                    ${(data as { role: string }).role === 'LGU' && (data as { approval: string }).approval === 'Approved' ? '<a class="btn" href="#lgu">Open LGU reporting workspace</a>' : ''}
                    <button class="btn ghost" type="button" data-auth-signout>Sign out</button>
                </div>`;
            showMessage('', 'success');
        } catch (error) {
            showMessage(errorMessage(error), 'error');
        }
    }

    async function signOut(): Promise<void> {
        const { error } = await getSupabaseClient().auth.signOut();
        if (error) {
            showMessage(error.message, 'error');
            return;
        }
        setMode();
        showMessage('You have signed out.', 'success');
    }

    function showMessage(text: string, type: 'success' | 'error'): void {
        loginMessage.className = text ? `auth-message auth-message-${type}` : '';
        loginMessage.textContent = text;
    }
}

function integerFormat(value: number): string {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value);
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
