import { STAFF as DEFAULT_STAFF } from './constants';
import { apiFetch } from './apiFetch';

// A equipe fica no banco (/api/staff). O que estava salvo no aparelho é importado uma vez pelo admin.
const LEGACY_KEY = 'vcvisagismo_staff';
const MIGRATED_KEY = 'vcvisagismo_staff_migrated';

export function loadStaff() {
  return DEFAULT_STAFF.map((member) => ({ ...member, active: true }));
}

// Site público: só os profissionais ativos, sem e-mail.
export async function fetchPublicStaff() {
  const response = await fetch('/api/staff', { headers: { Accept: 'application/json' } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.staff) || !data.staff.length) throw new Error('Equipe indisponível.');
  return data.staff;
}

export async function fetchTeamStaff() {
  const { ok, data } = await apiFetch('/api/staff');
  if (!ok || !Array.isArray(data.staff)) throw new Error(data?.error || 'Não foi possível carregar a equipe.');
  return data.staff;
}

export async function importLegacyStaff() {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return;
    const raw = localStorage.getItem(LEGACY_KEY);
    const members = raw ? JSON.parse(raw) : [];
    if (Array.isArray(members) && members.length) {
      const { ok } = await apiFetch('/api/staff', { method: 'POST', body: JSON.stringify({ action: 'import', members }) });
      if (!ok) return; // funcionário (não admin) não importa; o admin importa quando abrir o painel
    }
    localStorage.setItem(MIGRATED_KEY, new Date().toISOString());
  } catch {
    // sem armazenamento local
  }
}

async function post(body) {
  const { ok, data } = await apiFetch('/api/staff', { method: 'POST', body: JSON.stringify(body) });
  if (!ok) throw new Error(data?.error || 'Não foi possível salvar.');
  return data;
}

export const addStaffMember = (member) => post({ action: 'add', member });
export const updateStaffMember = (id, member) => post({ action: 'update', id, member });
export const deleteStaffMember = (id) => post({ action: 'delete', id });
