import { useState, useCallback, useEffect } from 'react';
import {
  loadStaff, fetchTeamStaff, importLegacyStaff, addStaffMember, updateStaffMember, deleteStaffMember,
} from '../utils/staffService';

const ACCESS_NOTE = {
  'acesso bloqueado': 'O acesso dessa pessoa ao painel foi bloqueado.',
  'acesso liberado': 'O acesso dessa pessoa ao painel foi liberado.',
};

export function useStaff(enabled = true) {
  const [staff, setStaff] = useState(loadStaff);

  const reload = useCallback(async () => {
    try { setStaff(await fetchTeamStaff()); } catch (err) { console.error('[equipe]', err.message); }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    importLegacyStaff().finally(() => { if (active) reload(); });
    return () => { active = false; };
  }, [enabled, reload]);

  const run = useCallback(async (task) => {
    try {
      const result = await task();
      if (result?.access && ACCESS_NOTE[result.access]) window.alert(ACCESS_NOTE[result.access]);
      await reload();
    } catch (err) {
      window.alert(err.message);
    }
  }, [reload]);

  const addMember = useCallback((member) => run(() => addStaffMember(member)), [run]);
  const updateMember = useCallback((id, updates) => run(() => updateStaffMember(id, updates)), [run]);
  const deleteMember = useCallback((id) => run(() => deleteStaffMember(id)), [run]);

  return { staff, addMember, updateMember, deleteMember, reload };
}
