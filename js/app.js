/* ==========================================================
   app.js – The main School Management app.
   - Role-based menus (admin / teacher / student / parent)
   - Dashboard with totals
   - Admissions (students), Classes, Attendance, Fees & Challans,
     Exams, Results & Result Cards
   - Add / Edit / Delete / Search on every feature
   - Printable reports
   ========================================================== */

const session = Auth.requireLogin();

// ---------- Small helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'PKR ' + Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const pct = (n) => (Number.isFinite(n) ? n.toFixed(1) + '%' : '—');
const today = () => new Date().toISOString().slice(0, 10);

// Lookups
const classById = (id) => DB.find('classes', id);
const studentById = (id) => DB.find('students', id);
const className = (id) => { const c = classById(id); return c ? `${c.name} ${c.section}` : '—'; };
const studentName = (id) => { const s = studentById(id); return s ? s.name : '—'; };

// ---------- Calculations (the "correct math") ----------

// Fee totals for a set of fee rows
function feeTotals(rows) {
  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const paid = rows.reduce((s, r) => s + Number(r.paid || 0), 0);
  return { total, paid, balance: total - paid };
}

// Attendance % = (Present + Late) / total recorded days × 100
// Late counts as attended. Returns NaN if no records (shown as "—").
function attendancePct(studentId) {
  const recs = DB.all('attendance').filter((a) => a.studentId === Number(studentId));
  if (!recs.length) return NaN;
  const attended = recs.filter((a) => a.status === 'Present' || a.status === 'Late').length;
  return (attended / recs.length) * 100;
}

// Grade from percentage
function gradeOf(p) {
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B';
  if (p >= 60) return 'C';
  if (p >= 50) return 'D';
  if (p >= 40) return 'E';
  return 'F';
}

// Exam result: pass if obtained >= passMarks
function examResult(exam, obtained) {
  const p = (obtained / exam.totalMarks) * 100;
  return { percent: p, grade: gradeOf(p), passed: obtained >= exam.passMarks };
}

// ---------- Role-based menu ----------
const MENUS = {
  admin: [
    ['dashboard', '📊 Dashboard'],
    ['students', '🧑‍🎓 Admissions'],
    ['classes', '🏫 Classes'],
    ['attendance', '✅ Attendance'],
    ['fees', '💵 Fees & Challans'],
    ['exams', '📝 Exams'],
    ['results', '🏆 Results'],
    ['users', '🔐 User Accounts'],
  ],
  teacher: [
    ['dashboard', '📊 Dashboard'],
    ['students', '🧑‍🎓 My Students'],
    ['attendance', '✅ Attendance'],
    ['exams', '📝 Exams'],
    ['results', '🏆 Results'],
  ],
  student: [
    ['dashboard', '📊 My Dashboard'],
    ['attendance', '✅ My Attendance'],
    ['fees', '💵 My Fees'],
    ['results', '🏆 My Results'],
  ],
  parent: [
    ['dashboard', '📊 Child Dashboard'],
    ['attendance', '✅ Attendance'],
    ['fees', '💵 Fees & Challans'],
    ['results', '🏆 Result Cards'],
  ],
};

const ROLE_LABEL = { admin: 'Admin', teacher: 'Teacher', student: 'Student', parent: 'Parent' };

// Which students does the logged-in user see?
function visibleStudents() {
  const all = DB.all('students');
  if (session.role === 'admin') return all;
  if (session.role === 'teacher') return all.filter((s) => s.classId === session.classId);
  if (session.role === 'student' || session.role === 'parent') return all.filter((s) => s.id === session.studentId);
  return [];
}
const visibleStudentIds = () => new Set(visibleStudents().map((s) => s.id));

// Can the user edit (add/edit/delete) in this area?
const canEdit = (area) => {
  if (session.role === 'admin') return true;
  if (session.role === 'teacher') return ['attendance', 'exams', 'results', 'students-read'].includes(area) || area === 'attendance';
  return false;
};

// ---------- Layout ----------
function renderNav(active) {
  const nav = $('#nav');
  nav.innerHTML = MENUS[session.role].map(([key, label]) =>
    `<button data-page="${key}" class="${key === active ? 'active' : ''}">${label}</button>`
  ).join('');
  nav.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    go(b.dataset.page);
    $('#sidebar').classList.remove('open');
  }));
}

function setUserInfo() {
  $('#user-info').innerHTML = `<strong>${esc(session.name)}</strong><br>${ROLE_LABEL[session.role]}`;
}

function go(page) {
  renderNav(page);
  const titles = Object.fromEntries(Object.values(MENUS).flat());
  $('#page-title').textContent = (titles[page] || page).replace(/^[^\w]+/, '');
  const pages = {
    dashboard: renderDashboard,
    students: renderStudents,
    classes: renderClasses,
    attendance: renderAttendance,
    fees: renderFees,
    exams: renderExams,
    results: renderResults,
    users: renderUsers,
  };
  (pages[page] || renderDashboard)();
  window.scrollTo(0, 0);
}

// Modal helper
function openModal(title, bodyHtml, onMount) {
  closeModal();
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.id = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
    <div class="page-head"><h3>${esc(title)}</h3><button class="btn btn-ghost btn-sm" data-close>✕</button></div>
    ${bodyHtml}
  </div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.dataset.close !== undefined) closeModal(); });
  document.body.appendChild(bg);
  if (onMount) onMount(bg);
}
function closeModal() { const m = $('#modal-bg'); if (m) m.remove(); }

// Confirm delete
function confirmDelete(table, id, label, after) {
  if (!confirm(`Delete ${label}? This cannot be undone.`)) return;
  DB.remove(table, id);
  after();
}

// Print helper: put HTML into the print area and print
function printDoc(html) {
  $('#print-area').innerHTML = html;
  window.print();
}

// Simple search filter for tables: filters rows whose text contains the query
function bindSearch(inputId, tbodyId) {
  const input = $('#' + inputId);
  if (!input) return;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    document.querySelectorAll(`#${tbodyId} tr[data-search]`).forEach((tr) => {
      tr.style.display = tr.dataset.search.includes(q) ? '' : 'none';
    });
  });
}

// ==========================================================
//  DASHBOARD
// ==========================================================
function renderDashboard() {
  const students = visibleStudents();
  const ids = new Set(students.map((s) => s.id));
  const fees = DB.all('fees').filter((f) => ids.has(f.studentId));
  const ft = feeTotals(fees);
  const attRecs = DB.all('attendance').filter((a) => ids.has(a.studentId));
  const attended = attRecs.filter((a) => a.status !== 'Absent').length;
  const overallAtt = attRecs.length ? (attended / attRecs.length) * 100 : NaN;

  let extraStats = '';
  if (session.role === 'admin' || session.role === 'teacher') {
    extraStats = `
      <div class="stat"><div class="label">Total Students</div><div class="value">${students.length}</div></div>
      <div class="stat green"><div class="label">Attendance Avg</div><div class="value">${pct(overallAtt)}</div></div>`;
  }

  // Recent fee defaulters (admin/parent) or my fee summary (student/parent)
  const recentRows = students.slice(0, 6).map((s) => {
    const sf = feeTotals(DB.all('fees').filter((f) => f.studentId === s.id));
    const ap = attendancePct(s.id);
    return `<tr>
      <td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td>
      <td>${pct(ap)}</td><td>${money(sf.balance)}</td>
    </tr>`;
  }).join('');

  $('#content').innerHTML = `
    <div class="page-head"><h2>Welcome, ${esc(session.name)} 👋</h2><span class="muted small">${today()}</span></div>
    <div class="stats">
      ${extraStats}
      <div class="stat amber"><div class="label">Fees Billed</div><div class="value">${money(ft.total)}</div></div>
      <div class="stat green"><div class="label">Fees Collected</div><div class="value">${money(ft.paid)}</div></div>
      <div class="stat red"><div class="label">Fees Due (Balance)</div><div class="value">${money(ft.balance)}</div></div>
      ${session.role === 'admin' ? `<div class="stat"><div class="label">Classes</div><div class="value">${DB.all('classes').length}</div></div>` : ''}
    </div>
    <div class="card">
      <h3>Students Overview</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Name</th><th>Class</th><th>Attendance</th><th>Fee Balance</th></tr></thead>
        <tbody>${recentRows || `<tr><td colspan="4" class="empty">No students yet.</td></tr>`}</tbody>
      </table></div>
    </div>
    <div class="card no-print">
      <button class="btn btn-primary" id="dash-print">🖨️ Printable Summary Report</button>
    </div>`;

  $('#dash-print').addEventListener('click', () => printSummary(students));
}

function printSummary(students) {
  const rows = students.map((s) => {
    const sf = feeTotals(DB.all('fees').filter((f) => f.studentId === s.id));
    return `<tr><td>${esc(s.rollNo)}</td><td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td>
      <td class="right">${pct(attendancePct(s.id))}</td><td class="right">${money(sf.total)}</td>
      <td class="right">${money(sf.paid)}</td><td class="right">${money(sf.balance)}</td></tr>`;
  }).join('');
  const ft = feeTotals(DB.all('fees').filter((f) => students.some((s) => s.id === f.studentId)));
  printDoc(`<div class="doc">
    <h2>SchoolPro – Summary Report</h2><p class="center">Generated on ${today()} by ${esc(session.name)}</p>
    <table><thead><tr><th>Roll</th><th>Name</th><th>Class</th><th>Attendance</th><th>Fee Total</th><th>Paid</th><th>Balance</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr class="total-row"><td colspan="4">TOTAL</td><td class="right">${money(ft.total)}</td><td class="right">${money(ft.paid)}</td><td class="right">${money(ft.balance)}</td></tr></tfoot>
    </table></div>`);
}

// ==========================================================
//  ADMISSIONS (students) – add / edit / delete / search
// ==========================================================
function renderStudents() {
  const canWrite = session.role === 'admin';
  const rows = visibleStudents();
  const classOpts = (sel) => DB.all('classes').map((c) =>
    `<option value="${c.id}" ${Number(sel) === c.id ? 'selected' : ''}>${esc(c.name)} ${esc(c.section)}</option>`).join('');

  $('#content').innerHTML = `
    <div class="page-head"><h2>${session.role === 'teacher' ? 'My Students' : 'Admissions'}</h2>
      ${canWrite ? '<button class="btn btn-primary" id="add-student">+ New Admission</button>' : ''}</div>
    <div class="card">
      <div class="toolbar"><input id="s-search" type="search" placeholder="🔍 Search name, roll no, parent…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Roll</th><th>Name</th><th>Class</th><th>Gender</th><th>Parent</th><th>Phone</th><th>Attendance</th><th></th></tr></thead>
        <tbody id="s-body">
          ${rows.map((s) => `<tr data-search="${esc((s.name + ' ' + s.rollNo + ' ' + s.parentName + ' ' + className(s.classId)).toLowerCase())}">
            <td>${esc(s.rollNo)}</td><td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td><td>${esc(s.gender)}</td>
            <td>${esc(s.parentName)}</td><td>${esc(s.phone)}</td><td>${pct(attendancePct(s.id))}</td>
            <td class="actions">
              <button class="btn btn-ghost btn-sm" data-view="${s.id}">View</button>
              ${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${s.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-del="${s.id}">Delete</button>` : ''}
            </td></tr>`).join('') || `<tr><td colspan="8" class="empty">No students found.</td></tr>`}
        </tbody></table></div>
    </div>`;

  bindSearch('s-search', 's-body');

  $('#add-student')?.addEventListener('click', () => studentForm());
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => studentView(Number(b.dataset.view))));
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => studentForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const s = studentById(b.dataset.del);
    confirmDelete('students', s.id, `student "${s.name}"`, () => {
      // Also remove this student's attendance, fees, results (keep data consistent)
      ['attendance', 'fees', 'results'].forEach((t) => DB.all(t).filter((r) => r.studentId === s.id).forEach((r) => DB.remove(t, r.id)));
      renderStudents();
    });
  }));

  function studentForm(id) {
    const s = id ? studentById(id) : { name: '', rollNo: '', classId: '', gender: 'Male', dob: '', parentName: '', phone: '', address: '', admittedOn: today(), parentUser: '' };
    openModal(id ? 'Edit Student' : 'New Admission', `
      <form id="s-form">
        <div class="form-grid">
          <label>Full Name<input name="name" required value="${esc(s.name)}"></label>
          <label>Roll No<input name="rollNo" required value="${esc(s.rollNo)}"></label>
          <label>Class<select name="classId" required>${classOpts(s.classId)}</select></label>
          <label>Gender<select name="gender">
            ${['Male', 'Female', 'Other'].map((g) => `<option ${s.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
          <label>Date of Birth<input name="dob" type="date" value="${esc(s.dob)}"></label>
          <label>Admission Date<input name="admittedOn" type="date" value="${esc(s.admittedOn)}"></label>
          <label>Parent Name<input name="parentName" required value="${esc(s.parentName)}"></label>
          <label>Phone<input name="phone" value="${esc(s.phone)}"></label>
          <label>Parent Username (login)<input name="parentUser" placeholder="e.g. parent1" value="${esc(s.parentUser)}"></label>
          <label>Address<input name="address" value="${esc(s.address)}"></label>
        </div>
        <p class="error" id="s-err"></p>
        <div class="form-actions"><button class="btn btn-primary" type="submit">Save</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`, (bg) => {
      bg.querySelector('#s-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target).entries());
        f.classId = Number(f.classId);
        if (!f.name.trim() || !f.rollNo.trim()) return ($('#s-err').textContent = 'Name and roll number are required.');
        const dup = DB.all('students').find((x) => x.rollNo.toLowerCase() === f.rollNo.trim().toLowerCase() && x.id !== id);
        if (dup) return ($('#s-err').textContent = 'That roll number already exists.');
        id ? DB.update('students', id, f) : DB.insert('students', f);
        closeModal(); renderStudents();
      });
    });
  }

  function studentView(id) {
    const s = studentById(id);
    const feeRows = DB.all('fees').filter((f) => f.studentId === id);
    const ft = feeTotals(feeRows);
    openModal(`Student: ${s.name}`, `
      <p><strong>Roll:</strong> ${esc(s.rollNo)} &nbsp; <strong>Class:</strong> ${esc(className(s.classId))} &nbsp; <strong>Gender:</strong> ${esc(s.gender)}</p>
      <p><strong>DOB:</strong> ${esc(s.dob || '—')} &nbsp; <strong>Admitted:</strong> ${esc(s.admittedOn || '—')}</p>
      <p><strong>Parent:</strong> ${esc(s.parentName)} (${esc(s.phone)}) &nbsp; <strong>Address:</strong> ${esc(s.address)}</p>
      <p><strong>Attendance:</strong> ${pct(attendancePct(id))}</p>
      <p><strong>Fees:</strong> Billed ${money(ft.total)} · Paid ${money(ft.paid)} · Balance <strong>${money(ft.balance)}</strong></p>
      <div class="form-actions no-print"><button class="btn btn-ghost" data-close>Close</button></div>`);
  }
}

// ==========================================================
//  CLASSES – add / edit / delete / search
// ==========================================================
function renderClasses() {
  const canWrite = session.role === 'admin';
  const rows = DB.all('classes');
  $('#content').innerHTML = `
    <div class="page-head"><h2>Classes</h2>
      <div class="form-actions no-print">
        ${canWrite ? '<button class="btn btn-primary" id="add-class">+ New Class</button>' : ''}
        <button class="btn btn-ghost" id="print-classes">🖨️ Print Report</button>
      </div></div>
    <div class="card">
      <div class="toolbar"><input id="c-search" type="search" placeholder="🔍 Search class or teacher…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Class</th><th>Section</th><th>Class Teacher</th><th>Capacity</th><th>Enrolled</th><th></th></tr></thead>
        <tbody id="c-body">
          ${rows.map((c) => {
            const enrolled = DB.all('students').filter((s) => s.classId === c.id).length;
            return `<tr data-search="${esc((c.name + ' ' + c.section + ' ' + c.teacher).toLowerCase())}">
              <td>${esc(c.name)}</td><td>${esc(c.section)}</td><td>${esc(c.teacher)}</td><td>${c.capacity}</td><td>${enrolled}</td>
              <td class="actions">${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${c.id}">Edit</button>
                <button class="btn btn-danger btn-sm" data-del="${c.id}">Delete</button>` : ''}</td></tr>`;
          }).join('') || `<tr><td colspan="6" class="empty">No classes yet.</td></tr>`}
        </tbody></table></div>
    </div>`;

  bindSearch('c-search', 'c-body');
  $('#print-classes').addEventListener('click', () => {
    printDoc(`<div class="doc"><h2>SchoolPro – Class List</h2><p class="center">${today()}</p>
      <table><thead><tr><th>Class</th><th>Section</th><th>Teacher</th><th>Capacity</th><th>Enrolled</th></tr></thead><tbody>
      ${rows.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.section)}</td><td>${esc(c.teacher)}</td><td>${c.capacity}</td>
        <td>${DB.all('students').filter((s) => s.classId === c.id).length}</td></tr>`).join('')}
      </tbody></table></div>`);
  });
  $('#add-class')?.addEventListener('click', () => classForm());
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => classForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const inUse = DB.all('students').some((s) => s.classId === Number(b.dataset.del));
    if (inUse) return alert('This class has students. Move them first.');
    confirmDelete('classes', b.dataset.del, 'this class', renderClasses);
  }));

  function classForm(id) {
    const c = id ? classById(id) : { name: '', section: '', teacher: '', capacity: 30 };
    openModal(id ? 'Edit Class' : 'New Class', `
      <form id="c-form"><div class="form-grid">
        <label>Class Name<input name="name" required value="${esc(c.name)}" placeholder="Grade 5"></label>
        <label>Section<input name="section" required value="${esc(c.section)}" placeholder="A"></label>
        <label>Class Teacher<input name="teacher" value="${esc(c.teacher)}"></label>
        <label>Capacity<input name="capacity" type="number" min="1" value="${c.capacity}"></label>
      </div><div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#c-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target).entries());
        f.capacity = Number(f.capacity);
        id ? DB.update('classes', id, f) : DB.insert('classes', f);
        closeModal(); renderClasses();
      }));
}

// ==========================================================
//  ATTENDANCE – mark / edit / delete / search + % per student
// ==========================================================
function renderAttendance() {
  const canWrite = session.role === 'admin' || session.role === 'teacher';
  const students = visibleStudents();
  const ids = new Set(students.map((s) => s.id));
  const recs = DB.all('attendance').filter((a) => ids.has(a.studentId)).sort((a, b) => b.date.localeCompare(a.date));

  $('#content').innerHTML = `
    <div class="page-head"><h2>Attendance</h2>
      <div class="form-actions no-print">
        ${canWrite ? '<button class="btn btn-primary" id="add-att">+ Mark Attendance</button>' : ''}
        <button class="btn btn-ghost" id="print-att">🖨️ Print Report</button>
      </div></div>
    <div class="card">
      <h3>Attendance % per student</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Student</th><th>Class</th><th>Present</th><th>Late</th><th>Absent</th><th>Total Days</th><th>Attendance %</th></tr></thead>
        <tbody>${students.map((s) => {
          const r = recs.filter((a) => a.studentId === s.id);
          const p = r.filter((a) => a.status === 'Present').length;
          const l = r.filter((a) => a.status === 'Late').length;
          const ab = r.filter((a) => a.status === 'Absent').length;
          const ap = attendancePct(s.id);
          return `<tr><td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td><td>${p}</td><td>${l}</td><td>${ab}</td><td>${r.length}</td>
            <td><div class="bar"><div style="width:${Number.isFinite(ap) ? ap : 0}%"></div></div> ${pct(ap)}</td></tr>`;
        }).join('') || `<tr><td colspan="7" class="empty">No students.</td></tr>`}</tbody></table></div>
    </div>
    <div class="card">
      <h3>Daily Records</h3>
      <div class="toolbar"><input id="a-search" type="search" placeholder="🔍 Search name, date or status…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Student</th><th>Status</th>${canWrite ? '<th></th>' : ''}</tr></thead>
        <tbody id="a-body">${recs.map((a) => `<tr data-search="${esc((a.date + ' ' + studentName(a.studentId) + ' ' + a.status).toLowerCase())}">
          <td>${esc(a.date)}</td><td>${esc(studentName(a.studentId))}</td>
          <td><span class="badge ${a.status === 'Absent' ? 'bad' : a.status === 'Late' ? 'warn' : 'ok'}">${a.status}</span></td>
          ${canWrite ? `<td class="actions"><button class="btn btn-ghost btn-sm" data-edit="${a.id}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del="${a.id}">Delete</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="4" class="empty">No records.</td></tr>`}
        </tbody></table></div>
    </div>`;

  bindSearch('a-search', 'a-body');
  $('#print-att').addEventListener('click', () => {
    printDoc(`<div class="doc"><h2>SchoolPro – Attendance Report</h2><p class="center">${today()}</p>
      <table><thead><tr><th>Student</th><th>Class</th><th>Present</th><th>Late</th><th>Absent</th><th>Total</th><th>%</th></tr></thead><tbody>
      ${students.map((s) => {
        const r = recs.filter((a) => a.studentId === s.id);
        return `<tr><td>${esc(s.name)}</td><td>${esc(className(s.classId))}</td>
          <td>${r.filter((a) => a.status === 'Present').length}</td><td>${r.filter((a) => a.status === 'Late').length}</td>
          <td>${r.filter((a) => a.status === 'Absent').length}</td><td>${r.length}</td><td>${pct(attendancePct(s.id))}</td></tr>`;
      }).join('')}</tbody></table></div>`);
  });
  $('#add-att')?.addEventListener('click', () => attForm());
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => attForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () =>
    confirmDelete('attendance', b.dataset.del, 'this attendance record', renderAttendance)));

  function attForm(id) {
    const a = id ? DB.find('attendance', id) : { studentId: students[0]?.id, date: today(), status: 'Present' };
    openModal(id ? 'Edit Attendance' : 'Mark Attendance', `
      <form id="a-form"><div class="form-grid">
        <label>Student<select name="studentId" required>${students.map((s) =>
          `<option value="${s.id}" ${a.studentId === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.rollNo)})</option>`).join('')}</select></label>
        <label>Date<input name="date" type="date" required value="${esc(a.date)}"></label>
        <label>Status<select name="status">${['Present', 'Absent', 'Late'].map((st) =>
          `<option ${a.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></label>
      </div><p class="error" id="a-err"></p>
      <div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#a-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target).entries());
        f.studentId = Number(f.studentId);
        // One record per student per date
        const dup = DB.all('attendance').find((x) => x.studentId === f.studentId && x.date === f.date && x.id !== id);
        if (dup) return ($('#a-err').textContent = 'Attendance for this student on this date already exists.');
        id ? DB.update('attendance', id, f) : DB.insert('attendance', f);
        closeModal(); renderAttendance();
      }));
}

// ==========================================================
//  FEES & CHALLANS – add / edit / delete / search / challan
// ==========================================================
function renderFees() {
  const canWrite = session.role === 'admin';
  const students = visibleStudents();
  const ids = new Set(students.map((s) => s.id));
  const rows = DB.all('fees').filter((f) => ids.has(f.studentId));
  const ft = feeTotals(rows);

  $('#content').innerHTML = `
    <div class="page-head"><h2>Fees & Challans</h2>
      <div class="form-actions no-print">
        ${canWrite ? '<button class="btn btn-primary" id="add-fee">+ Add Fee</button>' : ''}
        <button class="btn btn-ghost" id="print-fees">🖨️ Print Fee Report</button>
      </div></div>
    <div class="stats">
      <div class="stat"><div class="label">Total Billed</div><div class="value">${money(ft.total)}</div></div>
      <div class="stat green"><div class="label">Collected</div><div class="value">${money(ft.paid)}</div></div>
      <div class="stat red"><div class="label">Balance Due</div><div class="value">${money(ft.balance)}</div></div>
    </div>
    <div class="card">
      <div class="toolbar"><input id="f-search" type="search" placeholder="🔍 Search student, term or fee type…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Student</th><th>Term</th><th>Fee Type</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
        <tbody id="f-body">${rows.map((f) => {
          const bal = Number(f.amount) - Number(f.paid);
          const status = bal <= 0 ? '<span class="badge ok">Paid</span>' : f.paid > 0 ? '<span class="badge warn">Partial</span>' : '<span class="badge bad">Unpaid</span>';
          return `<tr data-search="${esc((studentName(f.studentId) + ' ' + f.term + ' ' + f.feeType).toLowerCase())}">
            <td>${esc(studentName(f.studentId))}</td><td>${esc(f.term)}</td><td>${esc(f.feeType)}</td>
            <td>${money(f.amount)}</td><td>${money(f.paid)}</td><td>${money(bal)}</td><td>${status}</td>
            <td class="actions">
              <button class="btn btn-ghost btn-sm" data-challan="${f.id}">Challan</button>
              ${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${f.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-del="${f.id}">Delete</button>` : ''}
            </td></tr>`;
        }).join('') || `<tr><td colspan="8" class="empty">No fee records.</td></tr>`}</tbody>
        <tfoot><tr class="total-row"><td colspan="3">TOTAL</td><td>${money(ft.total)}</td><td>${money(ft.paid)}</td><td>${money(ft.balance)}</td><td colspan="2"></td></tr></tfoot>
      </table></div>
    </div>`;

  bindSearch('f-search', 'f-body');
  $('#add-fee')?.addEventListener('click', () => feeForm());
  $('#print-fees').addEventListener('click', () => {
    printDoc(`<div class="doc"><h2>SchoolPro – Fee Report</h2><p class="center">${today()}</p>
      <table><thead><tr><th>Student</th><th>Term</th><th>Fee Type</th><th>Amount</th><th>Paid</th><th>Balance</th></tr></thead><tbody>
      ${rows.map((f) => `<tr><td>${esc(studentName(f.studentId))}</td><td>${esc(f.term)}</td><td>${esc(f.feeType)}</td>
        <td class="right">${money(f.amount)}</td><td class="right">${money(f.paid)}</td><td class="right">${money(f.amount - f.paid)}</td></tr>`).join('')}
      <tr class="total-row"><td colspan="3">TOTAL</td><td class="right">${money(ft.total)}</td><td class="right">${money(ft.paid)}</td><td class="right">${money(ft.balance)}</td></tr>
      </tbody></table></div>`);
  });
  document.querySelectorAll('[data-challan]').forEach((b) => b.addEventListener('click', () => printChallan(Number(b.dataset.challan))));
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => feeForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () =>
    confirmDelete('fees', b.dataset.del, 'this fee record', renderFees)));

  function feeForm(id) {
    const f = id ? DB.find('fees', id) : { studentId: students[0]?.id, term: 'Jan 2025', feeType: 'Tuition', amount: 0, paid: 0, dueDate: today() };
    openModal(id ? 'Edit Fee' : 'Add Fee', `
      <form id="f-form"><div class="form-grid">
        <label>Student<select name="studentId" required>${DB.all('students').map((s) =>
          `<option value="${s.id}" ${f.studentId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label>Term / Month<input name="term" required value="${esc(f.term)}"></label>
        <label>Fee Type<select name="feeType">${['Tuition', 'Transport', 'Library', 'Exam', 'Other'].map((t) =>
          `<option ${f.feeType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Amount (PKR)<input name="amount" type="number" min="0" step="1" required value="${f.amount}"></label>
        <label>Paid (PKR)<input name="paid" type="number" min="0" step="1" required value="${f.paid}"></label>
        <label>Due Date<input name="dueDate" type="date" value="${esc(f.dueDate)}"></label>
      </div><p class="error" id="f-err"></p>
      <div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#f-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target).entries());
        d.studentId = Number(d.studentId); d.amount = Number(d.amount); d.paid = Number(d.paid);
        if (d.paid > d.amount) return ($('#f-err').textContent = 'Paid cannot be more than the amount.');
        id ? DB.update('fees', id, d) : DB.insert('fees', d);
        closeModal(); renderFees();
      }));
}

// Fee challan (a printable payment slip)
function printChallan(feeId) {
  const f = DB.find('fees', feeId);
  const s = studentById(f.studentId);
  const bal = f.amount - f.paid;
  printDoc(`<div class="doc">
    <h2>FEE CHALLAN</h2>
    <p class="center">SchoolPro Academy · Challan No: CH-${String(f.id).padStart(5, '0')}</p>
    <table>
      <tr><th>Student</th><td>${esc(s.name)}</td><th>Roll No</th><td>${esc(s.rollNo)}</td></tr>
      <tr><th>Class</th><td>${esc(className(s.classId))}</td><th>Term</th><td>${esc(f.term)}</td></tr>
      <tr><th>Due Date</th><td>${esc(f.dueDate)}</td><th>Parent</th><td>${esc(s.parentName)}</td></tr>
    </table>
    <table style="margin-top:1rem">
      <thead><tr><th>Description</th><th class="right">Amount</th></tr></thead>
      <tbody>
        <tr><td>${esc(f.feeType)} Fee</td><td class="right">${money(f.amount)}</td></tr>
        <tr><td>Paid so far</td><td class="right">${money(f.paid)}</td></tr>
      </tbody>
      <tfoot><tr class="total-row"><td>Amount Payable</td><td class="right">${money(bal)}</td></tr></tfoot>
    </table>
    <p class="small">Payable at any bank before the due date. Keep this slip for your records.</p>
  </div>`);
}

// ==========================================================
//  EXAMS – add / edit / delete / search
// ==========================================================
function renderExams() {
  const canWrite = session.role === 'admin' || session.role === 'teacher';
  const rows = DB.all('exams');
  $('#content').innerHTML = `
    <div class="page-head"><h2>Exams</h2>
      <div class="form-actions no-print">
        ${canWrite ? '<button class="btn btn-primary" id="add-exam">+ New Exam</button>' : ''}
        <button class="btn btn-ghost" id="print-exams">🖨️ Print</button>
      </div></div>
    <div class="card">
      <div class="toolbar"><input id="e-search" type="search" placeholder="🔍 Search exam, subject or class…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Exam</th><th>Class</th><th>Subject</th><th>Total Marks</th><th>Pass Marks</th><th>Date</th><th></th></tr></thead>
        <tbody id="e-body">${rows.map((e) => `<tr data-search="${esc((e.name + ' ' + e.subject + ' ' + className(e.classId)).toLowerCase())}">
          <td>${esc(e.name)}</td><td>${esc(className(e.classId))}</td><td>${esc(e.subject)}</td>
          <td>${e.totalMarks}</td><td>${e.passMarks}</td><td>${esc(e.date)}</td>
          <td class="actions">${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${e.id}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del="${e.id}">Delete</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">No exams.</td></tr>`}
        </tbody></table></div>
    </div>`;

  bindSearch('e-search', 'e-body');
  $('#print-exams').addEventListener('click', () => printDoc(`<div class="doc"><h2>SchoolPro – Exam Schedule</h2>
    <table><thead><tr><th>Exam</th><th>Class</th><th>Subject</th><th>Total</th><th>Pass</th><th>Date</th></tr></thead><tbody>
    ${rows.map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(className(e.classId))}</td><td>${esc(e.subject)}</td><td>${e.totalMarks}</td><td>${e.passMarks}</td><td>${esc(e.date)}</td></tr>`).join('')}
    </tbody></table></div>`));
  $('#add-exam')?.addEventListener('click', () => examForm());
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => examForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const hasRes = DB.all('results').some((r) => r.examId === Number(b.dataset.del));
    if (hasRes && !confirm('This exam has results. Deleting it will also delete those results. Continue?')) return;
    DB.all('results').filter((r) => r.examId === Number(b.dataset.del)).forEach((r) => DB.remove('results', r.id));
    confirmDelete('exams', b.dataset.del, 'this exam', renderExams);
  }));

  function examForm(id) {
    const e = id ? DB.find('exams', id) : { name: '', classId: DB.all('classes')[0]?.id, subject: '', totalMarks: 100, passMarks: 40, date: today() };
    openModal(id ? 'Edit Exam' : 'New Exam', `
      <form id="e-form"><div class="form-grid">
        <label>Exam Name<input name="name" required value="${esc(e.name)}" placeholder="Mid-Term 2025"></label>
        <label>Class<select name="classId">${DB.all('classes').map((c) => `<option value="${c.id}" ${e.classId === c.id ? 'selected' : ''}>${esc(c.name)} ${esc(c.section)}</option>`).join('')}</select></label>
        <label>Subject<input name="subject" required value="${esc(e.subject)}"></label>
        <label>Total Marks<input name="totalMarks" type="number" min="1" required value="${e.totalMarks}"></label>
        <label>Pass Marks<input name="passMarks" type="number" min="0" required value="${e.passMarks}"></label>
        <label>Date<input name="date" type="date" value="${esc(e.date)}"></label>
      </div><p class="error" id="e-err"></p>
      <div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#e-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target).entries());
        d.classId = Number(d.classId); d.totalMarks = Number(d.totalMarks); d.passMarks = Number(d.passMarks);
        if (d.passMarks > d.totalMarks) return ($('#e-err').textContent = 'Pass marks cannot exceed total marks.');
        id ? DB.update('exams', id, d) : DB.insert('exams', d);
        closeModal(); renderExams();
      }));
}

// ==========================================================
//  RESULTS – enter marks / edit / delete / search + result cards
// ==========================================================
function renderResults() {
  const canWrite = session.role === 'admin' || session.role === 'teacher';
  const ids = visibleStudentIds();
  const exams = DB.all('exams');
  const rows = DB.all('results').filter((r) => ids.has(r.studentId));

  $('#content').innerHTML = `
    <div class="page-head"><h2>Results</h2>
      <div class="form-actions no-print">
        ${canWrite ? '<button class="btn btn-primary" id="add-res">+ Enter Marks</button>' : ''}
        ${session.role !== 'teacher' ? '<button class="btn btn-ghost" id="result-card">🪪 Result Card</button>' : ''}
      </div></div>
    <div class="card">
      <div class="toolbar"><input id="r-search" type="search" placeholder="🔍 Search student, subject or exam…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Student</th><th>Exam</th><th>Subject</th><th>Obtained</th><th>Total</th><th>%</th><th>Grade</th><th>Result</th><th></th></tr></thead>
        <tbody id="r-body">${rows.map((r) => {
          const ex = DB.find('exams', r.examId);
          if (!ex) return '';
          const res = examResult(ex, r.obtained);
          return `<tr data-search="${esc((studentName(r.studentId) + ' ' + ex.name + ' ' + ex.subject).toLowerCase())}">
            <td>${esc(studentName(r.studentId))}</td><td>${esc(ex.name)}</td><td>${esc(ex.subject)}</td>
            <td>${r.obtained}</td><td>${ex.totalMarks}</td><td>${pct(res.percent)}</td><td>${res.grade}</td>
            <td><span class="badge ${res.passed ? 'ok' : 'bad'}">${res.passed ? 'Pass' : 'Fail'}</span></td>
            <td class="actions">${canWrite ? `<button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
              <button class="btn btn-danger btn-sm" data-del="${r.id}">Delete</button>` : ''}</td></tr>`;
        }).join('') || `<tr><td colspan="9" class="empty">No results yet.</td></tr>`}</tbody></table></div>
    </div>`;

  bindSearch('r-search', 'r-body');
  $('#add-res')?.addEventListener('click', () => resForm());
  $('#result-card')?.addEventListener('click', () => resultCardPicker());
  document.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => resForm(Number(b.dataset.edit))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () =>
    confirmDelete('results', b.dataset.del, 'this result', renderResults)));

  function resForm(id) {
    const r = id ? DB.find('results', id) : { examId: exams[0]?.id, studentId: visibleStudents()[0]?.id, obtained: 0 };
    const studs = visibleStudents();
    openModal(id ? 'Edit Marks' : 'Enter Marks', `
      <form id="r-form"><div class="form-grid">
        <label>Exam<select name="examId">${exams.map((e) => `<option value="${e.id}" ${r.examId === e.id ? 'selected' : ''}>${esc(e.name)} – ${esc(e.subject)}</option>`).join('')}</select></label>
        <label>Student<select name="studentId">${studs.map((s) => `<option value="${s.id}" ${r.studentId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label>Marks Obtained<input name="obtained" type="number" min="0" required value="${r.obtained}"></label>
      </div><p class="error" id="r-err"></p>
      <div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#r-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.target).entries());
        d.examId = Number(d.examId); d.studentId = Number(d.studentId); d.obtained = Number(d.obtained);
        const ex = DB.find('exams', d.examId);
        if (d.obtained > ex.totalMarks) return ($('#r-err').textContent = `Marks cannot exceed ${ex.totalMarks}.`);
        const dup = DB.all('results').find((x) => x.examId === d.examId && x.studentId === d.studentId && x.id !== id);
        if (dup) return ($('#r-err').textContent = 'This student already has marks for this exam.');
        id ? DB.update('results', id, d) : DB.insert('results', d);
        closeModal(); renderResults();
      }));
}

function resultCardPicker() {
  const studs = visibleStudents();
  openModal('Result Card', `
    <form id="rc-form">
      <label>Student<select name="sid">${studs.map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.rollNo)})</option>`).join('')}</select></label>
      <div class="form-actions"><button class="btn btn-primary">Show Result Card</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div>
    </form>`, (bg) => bg.querySelector('#rc-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = Number(new FormData(e.target).get('sid'));
      closeModal();
      showResultCard(id);
    }));
}

// Result card: subject-wise marks, total, percentage, grade, overall status
function showResultCard(studentId) {
  const s = studentById(studentId);
  const rows = DB.all('results').filter((r) => r.studentId === studentId);
  let totalObt = 0, totalMax = 0, failed = 0;
  const lines = rows.map((r) => {
    const ex = DB.find('exams', r.examId);
    if (!ex) return '';
    const res = examResult(ex, r.obtained);
    totalObt += r.obtained; totalMax += ex.totalMarks;
    if (!res.passed) failed++;
    return `<tr><td>${esc(ex.name)}</td><td>${esc(ex.subject)}</td><td class="right">${ex.totalMarks}</td>
      <td class="right">${ex.passMarks}</td><td class="right">${r.obtained}</td><td class="right">${pct(res.percent)}</td>
      <td class="center">${res.grade}</td><td class="center">${res.passed ? 'Pass' : 'Fail'}</td></tr>`;
  }).join('');
  const overallPct = totalMax ? (totalObt / totalMax) * 100 : 0;
  const overall = failed === 0 && rows.length ? 'PASS' : rows.length ? 'FAIL' : '—';

  const html = `<div class="doc">
    <h2>RESULT CARD</h2>
    <p class="center">SchoolPro Academy</p>
    <table>
      <tr><th>Name</th><td>${esc(s.name)}</td><th>Roll No</th><td>${esc(s.rollNo)}</td></tr>
      <tr><th>Class</th><td>${esc(className(s.classId))}</td><th>Father/Guardian</th><td>${esc(s.parentName)}</td></tr>
    </table>
    <table style="margin-top:1rem">
      <thead><tr><th>Exam</th><th>Subject</th><th class="right">Total</th><th class="right">Pass</th><th class="right">Obtained</th><th class="right">%</th><th class="center">Grade</th><th class="center">Status</th></tr></thead>
      <tbody>${lines || `<tr><td colspan="8" class="center">No marks recorded.</td></tr>`}</tbody>
      <tfoot>
        <tr class="total-row"><td colspan="2">TOTAL</td><td class="right">${totalMax}</td><td></td><td class="right">${totalObt}</td>
          <td class="right">${pct(overallPct)}</td><td class="center">${gradeOf(overallPct)}</td><td class="center">${overall}</td></tr>
      </tfoot>
    </table>
    <p class="small">Grade scale: A+ ≥90, A ≥80, B ≥70, C ≥60, D ≥50, E ≥40, F &lt;40. Attendance: ${pct(attendancePct(studentId))}</p>
    <p class="small">Class Teacher: ____________ &nbsp;&nbsp;&nbsp; Principal: ____________</p>
  </div>`;

  openModal(`Result Card – ${s.name}`, html + `<div class="form-actions no-print"><button class="btn btn-primary" id="rc-print">🖨️ Print</button><button class="btn btn-ghost" data-close>Close</button></div>`,
    (bg) => bg.querySelector('#rc-print').addEventListener('click', () => printDoc(html)));
}

// ==========================================================
//  USER ACCOUNTS (admin only) – create / reset password / delete
// ==========================================================
function renderUsers() {
  const rows = DB.all('users');
  $('#content').innerHTML = `
    <div class="page-head"><h2>User Accounts</h2><button class="btn btn-primary" id="add-user">+ New Account</button></div>
    <div class="card">
      <div class="toolbar"><input id="u-search" type="search" placeholder="🔍 Search username, name or role…"></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Username</th><th>Name</th><th>Role</th><th></th></tr></thead>
        <tbody id="u-body">${rows.map((u) => `<tr data-search="${esc((u.username + ' ' + u.name + ' ' + u.role).toLowerCase())}">
          <td>${esc(u.username)}</td><td>${esc(u.name)}</td><td><span class="badge info">${u.role}</span></td>
          <td class="actions"><button class="btn btn-ghost btn-sm" data-reset="${u.id}">Reset Password</button>
          <button class="btn btn-danger btn-sm" data-del="${u.id}" ${u.username === session.username ? 'disabled' : ''}>Delete</button></td></tr>`).join('')}
        </tbody></table></div>
    </div>`;
  bindSearch('u-search', 'u-body');

  $('#add-user').addEventListener('click', () => userForm());
  document.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => userForm(Number(b.dataset.reset))));
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () =>
    confirmDelete('users', b.dataset.del, 'this account', renderUsers)));

  function userForm(id) {
    const u = id ? DB.find('users', id) : { username: '', name: '', role: 'student', studentId: null, classId: null };
    openModal(id ? `Reset password – ${u.username}` : 'New Account', `
      <form id="u-form"><div class="form-grid">
        ${id ? '' : `<label>Username<input name="username" required value=""></label>
          <label>Full Name<input name="name" required value=""></label>
          <label>Role<select name="role">${['admin', 'teacher', 'student', 'parent'].map((r) => `<option>${r}</option>`).join('')}</select></label>
          <label>Linked Student ID (for student/parent)<input name="studentId" type="number" value=""></label>
          <label>Linked Class ID (for teacher)<input name="classId" type="number" value=""></label>`}
        <label>${id ? 'New Password' : 'Password'} (min 6 chars)<input name="password" type="password" required minlength="6"></label>
      </div><p class="error" id="u-err"></p>
      <div class="form-actions"><button class="btn btn-primary">Save</button><button type="button" class="btn btn-ghost" data-close>Cancel</button></div></form>`,
      (bg) => bg.querySelector('#u-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(e.target).entries());
        if (d.password.length < 6) return ($('#u-err').textContent = 'Password must be at least 6 characters.');
        const salt = DB.randomSalt();
        const passwordHash = await DB.hashPassword(d.password, salt);
        if (id) {
          DB.update('users', id, { salt, passwordHash });
        } else {
          if (DB.all('users').some((x) => x.username === d.username.trim())) return ($('#u-err').textContent = 'Username already taken.');
          DB.insert('users', {
            username: d.username.trim(), name: d.name.trim(), role: d.role,
            studentId: d.studentId ? Number(d.studentId) : null,
            classId: d.classId ? Number(d.classId) : null,
            salt, passwordHash,
          });
        }
        closeModal(); renderUsers();
      }));
}

// ==========================================================
//  START
// ==========================================================
(async function init() {
  await Auth.ready;
  // Teachers only see their own class; students/parents only their own child
  setUserInfo();
  $('#logout-btn').addEventListener('click', Auth.logout);
  $('#menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  go('dashboard');
})();