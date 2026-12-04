/* ==========================================================
   db.js – Our "database" layer, stored in the browser (localStorage)
   Tables: users, students, classes, attendance, fees, exams, results
   ========================================================== */

const DB = (() => {
  const PREFIX = 'schoolpro_';
  const TABLES = ['users', 'students', 'classes', 'attendance', 'fees', 'exams', 'results'];

  // ---- Basic read / write helpers ----
  function readTable(name) {
    try { return JSON.parse(localStorage.getItem(PREFIX + name)) || []; }
    catch { return []; }
  }
  function writeTable(name, rows) {
    localStorage.setItem(PREFIX + name, JSON.stringify(rows));
  }
  // Generate the next id for a table
  function nextId(rows) {
    return rows.length ? Math.max(...rows.map(r => r.id)) + 1 : 1;
  }

  // ---- Password hashing (SHA-256 + random salt, via Web Crypto) ----
  // We NEVER store the real password. We store salt + hash.
  async function hashPassword(password, salt) {
    const data = new TextEncoder().encode(salt + ':' + password);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function randomSalt() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---- Seed demo data the first time the app opens ----
  async function seed() {
    if (localStorage.getItem(PREFIX + 'seeded')) return;

    const classes = [
      { id: 1, name: 'Grade 5', section: 'A', teacher: 'Mr. Khan', capacity: 30 },
      { id: 2, name: 'Grade 6', section: 'A', teacher: 'Ms. Sara', capacity: 30 },
      { id: 3, name: 'Grade 7', section: 'B', teacher: 'Mr. Ali', capacity: 30 },
    ];

    const students = [
      { id: 1, name: 'Ahmed Raza', rollNo: 'R-101', classId: 1, gender: 'Male', dob: '2014-03-12', parentName: 'Imran Raza', phone: '0300-1111111', address: 'Lahore', admittedOn: '2024-04-01', parentUser: 'parent1' },
      { id: 2, name: 'Fatima Noor', rollNo: 'R-102', classId: 1, gender: 'Female', dob: '2014-07-22', parentName: 'Noor Ahmad', phone: '0300-2222222', address: 'Lahore', admittedOn: '2024-04-01', parentUser: '' },
      { id: 3, name: 'Hassan Ali', rollNo: 'R-201', classId: 2, gender: 'Male', dob: '2013-11-05', parentName: 'Ali Usman', phone: '0300-3333333', address: 'Karachi', admittedOn: '2024-04-02', parentUser: '' },
      { id: 4, name: 'Zara Malik', rollNo: 'R-301', classId: 3, gender: 'Female', dob: '2012-01-18', parentName: 'Malik Saeed', phone: '0300-4444444', address: 'Islamabad', admittedOn: '2024-04-03', parentUser: '' },
    ];

    // Attendance: one row per student per date. status: Present / Absent / Late
    const attendance = [];
    const dates = ['2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10'];
    const pattern = {
      1: ['Present', 'Present', 'Absent', 'Present', 'Present'],
      2: ['Present', 'Late', 'Present', 'Present', 'Present'],
      3: ['Absent', 'Absent', 'Present', 'Present', 'Late'],
      4: ['Present', 'Present', 'Present', 'Present', 'Present'],
    };
    let aid = 1;
    for (const s of students) {
      dates.forEach((d, i) => attendance.push({ id: aid++, studentId: s.id, date: d, status: pattern[s.id][i] }));
    }

    // Fees: one row per fee item. amount = charged, paid = received
    const fees = [
      { id: 1, studentId: 1, term: 'Jan 2025', feeType: 'Tuition', amount: 5000, paid: 5000, dueDate: '2025-01-10' },
      { id: 2, studentId: 1, term: 'Jan 2025', feeType: 'Transport', amount: 1500, paid: 0, dueDate: '2025-01-10' },
      { id: 3, studentId: 2, term: 'Jan 2025', feeType: 'Tuition', amount: 5000, paid: 2000, dueDate: '2025-01-10' },
      { id: 4, studentId: 3, term: 'Jan 2025', feeType: 'Tuition', amount: 5500, paid: 5500, dueDate: '2025-01-10' },
      { id: 5, studentId: 4, term: 'Jan 2025', feeType: 'Tuition', amount: 6000, paid: 0, dueDate: '2025-01-10' },
    ];

    // Exams and results
    const exams = [
      { id: 1, name: 'Mid-Term 2025', classId: 1, subject: 'Mathematics', totalMarks: 100, passMarks: 40, date: '2025-02-10' },
      { id: 2, name: 'Mid-Term 2025', classId: 1, subject: 'English', totalMarks: 100, passMarks: 40, date: '2025-02-11' },
      { id: 3, name: 'Mid-Term 2025', classId: 2, subject: 'Science', totalMarks: 100, passMarks: 40, date: '2025-02-12' },
    ];
    const results = [
      { id: 1, examId: 1, studentId: 1, obtained: 88 },
      { id: 2, examId: 2, studentId: 1, obtained: 76 },
      { id: 3, examId: 1, studentId: 2, obtained: 35 },
      { id: 4, examId: 2, studentId: 2, obtained: 62 },
      { id: 5, examId: 3, studentId: 3, obtained: 91 },
    ];

    // Users (accounts). Passwords are hashed with a salt.
    const pwd = 'demo123';
    const users = [];
    const accounts = [
      { username: 'admin', role: 'admin', name: 'Principal Admin', studentId: null },
      { username: 'teacher1', role: 'teacher', name: 'Mr. Khan', classId: 1 },
      { username: 'student1', role: 'student', name: 'Ahmed Raza', studentId: 1 },
      { username: 'parent1', role: 'parent', name: 'Imran Raza', studentId: 1 },
    ];
    let uid = 1;
    for (const a of accounts) {
      const salt = randomSalt();
      users.push({ id: uid++, ...a, salt, passwordHash: await hashPassword(pwd, salt) });
    }

    writeTable('users', users);
    writeTable('students', students);
    writeTable('classes', classes);
    writeTable('attendance', attendance);
    writeTable('fees', fees);
    writeTable('exams', exams);
    writeTable('results', results);
    localStorage.setItem(PREFIX + 'seeded', '1');
  }

  // ---- Public CRUD API ----
  function all(table) { return readTable(table); }
  function find(table, id) { return readTable(table).find(r => r.id === Number(id)) || null; }
  function insert(table, data) {
    const rows = readTable(table);
    const row = { id: nextId(rows), ...data };
    rows.push(row);
    writeTable(table, rows);
    return row;
  }
  function update(table, id, data) {
    const rows = readTable(table);
    const i = rows.findIndex(r => r.id === Number(id));
    if (i === -1) throw new Error('Record not found');
    rows[i] = { ...rows[i], ...data, id: rows[i].id };
    writeTable(table, rows);
    return rows[i];
  }
  function remove(table, id) {
    const rows = readTable(table).filter(r => r.id !== Number(id));
    writeTable(table, rows);
  }
  function reset() {
    TABLES.forEach(t => localStorage.removeItem(PREFIX + t));
    localStorage.removeItem(PREFIX + 'seeded');
  }

  return { seed, all, find, insert, update, remove, reset, hashPassword, randomSalt, TABLES };
})();