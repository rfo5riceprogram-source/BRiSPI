export function renderFieldSubmissionsPreview(): string {
    return `
        <section class="admin-panel admin-submissions-panel">
            <div class="admin-preview-banner" role="note">UI preview only · all report details below are sample content · no actions are connected</div>
            <header class="admin-section-title">
                <div><p class="admin-eyebrow">Core operations</p><h1>Field submissions</h1><p class="muted">Review LGU updates before they appear in published public totals.</p></div>
                <div class="admin-report-summary"><span><strong>2</strong> submitted</span><span><strong>1</strong> returned</span></div>
            </header>
            <div class="admin-board-toolbar">
                <p class="muted">Latest open reports</p>
                <div class="admin-view-switch" role="group" aria-label="Submission layout">
                    <button type="button" aria-pressed="true" disabled>Board</button>
                    <button type="button" aria-pressed="false" disabled>List</button>
                </div>
            </div>
            <div class="admin-kanban-board">
                <section class="admin-kanban-column" aria-label="Submitted reports">
                    <header><h2>Submitted</h2><span>2</span></header>
                    <div class="admin-kanban-cards">
                        <article class="admin-kanban-card">
                            <div class="admin-report-card-heading"><span class="admin-status">Submitted</span><span>Report #PREVIEW-014</span></div>
                            <h3>Demo Municipality A</h3>
                            <p class="admin-report-byline">Submitted by Sample LGU · Nov 17, 2026</p>
                            <p class="admin-report-note">Sample report note for preview purposes.</p>
                            <details class="admin-review-details"><summary>3 stress entries · 1 file</summary><p class="admin-empty">Sample barangay details and supporting file.</p></details>
                            <label class="admin-decision-note">Decision note<textarea rows="2" placeholder="Required for either decision" disabled></textarea></label>
                            <div class="admin-card-actions"><button class="btn sm" type="button" disabled>Accept &amp; publish</button><button class="btn danger sm" type="button" disabled>Return to LGU</button></div>
                        </article>
                        <article class="admin-kanban-card">
                            <div class="admin-report-card-heading"><span class="admin-status">Submitted</span><span>Report #PREVIEW-013</span></div>
                            <h3>Demo Municipality B</h3>
                            <p class="admin-report-byline">Submitted by Sample LGU · Nov 16, 2026</p>
                            <p class="admin-report-note">Another sample submission awaiting review.</p>
                            <details class="admin-review-details"><summary>2 stress entries · 0 files</summary><p class="admin-empty">Sample barangay details.</p></details>
                            <label class="admin-decision-note">Decision note<textarea rows="2" placeholder="Required for either decision" disabled></textarea></label>
                            <div class="admin-card-actions"><button class="btn sm" type="button" disabled>Accept &amp; publish</button><button class="btn danger sm" type="button" disabled>Return to LGU</button></div>
                        </article>
                    </div>
                </section>
                <section class="admin-kanban-column" aria-label="Returned to LGU reports">
                    <header><h2>Returned to LGU</h2><span>1</span></header>
                    <div class="admin-kanban-cards">
                        <article class="admin-kanban-card">
                            <div class="admin-report-card-heading"><span class="admin-status">Returned</span><span>Report #PREVIEW-012</span></div>
                            <h3>Demo Municipality C</h3>
                            <p class="admin-report-byline">Submitted by Sample LGU · Nov 14, 2026</p>
                            <p class="admin-report-note">Returned for clarification. This card shows how follow-up work remains visible.</p>
                            <details class="admin-review-details"><summary>Previous review note</summary><p class="admin-empty">Sample review note for preview purposes.</p></details>
                            <label class="admin-decision-note">Decision note<textarea rows="2" placeholder="Required for either decision" disabled></textarea></label>
                            <div class="admin-card-actions"><button class="btn sm" type="button" disabled>Accept &amp; publish</button><button class="btn danger sm" type="button" disabled>Return to LGU</button></div>
                        </article>
                    </div>
                </section>
            </div>
            <details class="admin-published-history">
                <summary>Published history <span>2 recent reports</span></summary>
                <div class="admin-published-list"><article><span class="admin-status">Published</span><strong>Report #PREVIEW-011</strong><span>Demo Municipality A</span><time>Nov 12, 2026</time></article></div>
            </details>
        </section>`;
}
