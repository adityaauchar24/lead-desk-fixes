// Who can see which leads.
//   admin   - every lead
//   manager - every lead in their team
//   member  - leads in their team that are assigned to them or unassigned
//
// Note: the SQL in /api/leads aliases the leads table as `l`,
// so the WHERE clause must reference l.team and l.owner_id.
export function leadScope(user) {
  if (user.role === 'admin') return { where: '1 = 1', params: [] };
  if (user.role === 'manager') {
    return { where: 'l.team = ?', params: [user.team] };
  }
  return {
    where: 'l.team = ? AND (l.owner_id = ? OR l.owner_id IS NULL)',
    params: [user.team, user.id],
  };
}

// FIX (Bug 4): single-lead access check for the detail and notes routes.
export function canAccessLead(user, lead) {
  if (!user || !lead) return false;
  if (user.role === 'admin') return true;
  if (user.team !== lead.team) return false;
  if (user.role === 'manager') return true;
  return lead.owner_id === user.id || lead.owner_id === null;
}