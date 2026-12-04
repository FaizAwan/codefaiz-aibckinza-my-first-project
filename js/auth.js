/* ==========================================================
   auth.js – Login, logout and the current session
   Passwords are checked by hashing the typed password with
   the user's salt and comparing it to the stored hash.
   ========================================================== */

const Auth = (() => {
  const SESSION_KEY = 'schoolpro_session';

  // Make sure demo data exists before anyone logs in
  const ready = DB.seed();

  async function login(role, username, password) {
    await ready;
    if (!username || !password) throw new Error('Please enter username and password.');

    const user = DB.all('users').find(u => u.username === username && u.role === role);
    // Same message for wrong user OR wrong password (don't reveal which one)
    if (!user) throw new Error('Invalid username, password or role.');

    const hash = await DB.hashPassword(password, user.salt);
    if (hash !== user.passwordHash) throw new Error('Invalid username, password or role.');

    // Store only safe session info (never the hash)
    const session = { id: user.id, username: user.username, role: user.role, name: user.name, studentId: user.studentId ?? null, classId: user.classId ?? null };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function current() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); }
    catch { return null; }
  }

  function logout() {
    sessionStorage.removeItem(SESSION_KEY);
    window.location.href = 'index.html';
  }

  // Redirect to login if not signed in
  function requireLogin() {
    const s = current();
    if (!s) { window.location.href = 'index.html'; return null; }
    return s;
  }

  return { login, current, logout, requireLogin, ready };
})();