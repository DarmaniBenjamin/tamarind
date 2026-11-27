// Live updates over Server-Sent Events (SSE): one long-lived HTTP response per open app.
// Customers get events about their own account; admins get every event.

const users = new Map(); // userId -> Set(res)
const admins = new Set(); // res

export function addClient(kind, id, res) {
  if (kind === 'admin') {
    admins.add(res);
    return () => admins.delete(res);
  }
  if (!users.has(id)) users.set(id, new Set());
  users.get(id).add(res);
  return () => {
    const set = users.get(id);
    if (!set) return;
    set.delete(res);
    if (!set.size) users.delete(id);
  };
}

const send = (res, event) => {
  try { res.write(`data: ${JSON.stringify(event)}\n\n`); } catch { /* connection already closed */ }
};

// Called after a database transaction commits, so the app never refetches stale data.
export function publish({ userId, action }) {
  const event = { action, userId: userId || null, at: Date.now() };
  if (userId && users.has(userId)) users.get(userId).forEach((res) => send(res, event));
  admins.forEach((res) => send(res, event));
}

export const liveCount = () => ({ admins: admins.size, users: users.size });
