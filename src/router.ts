import { mountPage, renderPage } from './pages';
import { mountAdminPage, renderAdminPage } from './admin';
import { mountLguPage, renderLguPage } from './lgu';
import { getSupabaseClient } from './supabase';

const routes = [
    { hash: '#home', label: 'Home' },
    { hash: '#data', label: 'Adverse Data' },
    { hash: '#map', label: 'Interactive Map' },
    { hash: '#practices', label: 'Farm Practices' },
    { hash: '#login', label: 'Login' },
    { hash: '#lgu', label: 'LGU Dashboard' },
    { hash: '#admin', label: 'Admin Dashboard' },
] as const;

let adminNavVisible = false;
let lguNavVisible = false;
let checkingRoleNavigation = false;

function render(): void {
    const app = document.querySelector<HTMLElement>('#app');
    const nav = document.querySelector<HTMLElement>('#nav');

    if (!app || !nav) {
        throw new Error('The application shell is missing its navigation or page container.');
    }

    let route = routes.find(({ hash }) => hash === window.location.hash);
    if (!route) {
        route = routes[0];
        window.history.replaceState(null, '', route.hash);
    }

    document.body.classList.toggle('admin-mode', route.hash === '#admin');
    document.body.classList.toggle('lgu-mode', route.hash === '#lgu');
    document.body.classList.toggle('map-mode', route.hash === '#map');

    nav.innerHTML = routes.filter(({ hash }) => (
        (hash !== '#admin' || adminNavVisible) && (hash !== '#lgu' || lguNavVisible)
    )).map(({ hash, label }) => `
    <a href="${hash}"${hash === route.hash ? ' aria-current="page"' : ''}>${label}</a>
  `).join('');
    if (route.hash === '#admin') {
        app.innerHTML = renderAdminPage();
        mountAdminPage();
    } else if (route.hash === '#lgu') {
        app.innerHTML = renderLguPage();
        mountLguPage();
    } else {
        app.innerHTML = renderPage(route.label);
        mountPage(route.label);
    }
    document.title = `${route.label} | Bicol Rice Stress Hub`;
}

async function refreshAdminNavigation(): Promise<void> {
    if (checkingRoleNavigation) return;
    checkingRoleNavigation = true;
    const previousAdminVisibility = adminNavVisible;
    const previousLguVisibility = lguNavVisible;
    try {
        const client = getSupabaseClient();
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw new Error(sessionError.message);
        const user = sessionData.session?.user;
        if (!user) {
            adminNavVisible = false;
        } else {
            const { data, error } = await client.from('profiles')
                .select('role,approval').eq('id', user.id).maybeSingle();
            if (error) throw new Error(error.message);
            const profile = data as { role: string; approval: string } | null;
            adminNavVisible = profile?.role === 'Admin' && profile.approval === 'Approved';
            lguNavVisible = profile?.role === 'LGU' && profile.approval === 'Approved';
        }
        if (adminNavVisible !== previousAdminVisibility || lguNavVisible !== previousLguVisibility) render();
    } catch (error) {
        adminNavVisible = false;
        lguNavVisible = false;
        console.error('Role-based navigation could not be checked.', error);
    } finally {
        checkingRoleNavigation = false;
    }
}

export function startRouter(): void {
    window.addEventListener('hashchange', () => {
        render();
        window.scrollTo(0, 0);
    });
    render();
    try {
        const client = getSupabaseClient();
        client.auth.onAuthStateChange(() => {
            void refreshAdminNavigation();
        });
    } catch (error) {
        console.error('Authentication navigation could not be initialized.', error);
    }
    void refreshAdminNavigation();
}