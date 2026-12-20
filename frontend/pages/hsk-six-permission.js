
'use strict';

(() => {
  const API = '/api/exam-access';

  // ============================================
  // 1. AUTHENTICATION
  // ============================================

  function getToken() {
    const keys = [
      'hsk_token',
      'token',
      'authToken',
      'accessToken',
      'jwt'
    ];

    for (const key of keys) {
      const value =
        localStorage.getItem(key) ||
        sessionStorage.getItem(key);

      if (value) {
        return value.replace(/^Bearer\s+/i, '').trim();
      }
    }

    return '';
  }

  // ============================================
  // 2. API HELPER
  // ============================================

  async function api(path, method = 'GET', body = null) {
    const token = getToken();

    if (!token) {
      throw new Error('Please login again.');
    }

    const response = await fetch(API + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error('Invalid API response.');
    }

    if (!response.ok || data.success === false) {
      throw new Error(
        data.message || 'API request failed.'
      );
    }

    return data;
  }

  // ============================================
  // 3. DESIGN
  // ============================================

  const style = document.createElement('style');

  style.textContent = `
    #examPermission {
      margin: 22px 0;
      padding: 24px;
      background: #ffffff;
      border: 1px solid #dce6f2;
      border-radius: 18px;
      box-shadow: 0 5px 22px #123d770a;
      color: #172b49;
      font-family: Arial, sans-serif;
    }

    #examPermission h2 {
      margin: 0 0 12px;
      font-size: 21px;
    }

    #examPermission h3 {
      margin: 14px 0;
    }

    #examPermission p {
      color: #64748b;
      line-height: 1.7;
    }

    #examPermission label {
      display: block;
      margin-top: 14px;
      font-weight: 600;
    }

    #examPermission select {
      width: 100%;
      padding: 13px;
      margin: 10px 0;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      background: white;
      color: #172b49;
    }

    #examPermission button {
      border: 0;
      border-radius: 9px;
      padding: 12px 17px;
      cursor: pointer;
      margin: 5px;
      font-weight: 600;
      transition: .2s;
    }

    #examPermission button:disabled {
      opacity: .55;
      cursor: not-allowed;
    }

    #examPermission button:hover:not(:disabled) {
      filter: brightness(.95);
    }

    .ep-primary {
      background: #1556a5;
      color: white;
    }

    .ep-approve {
      background: #dcfce7;
      color: #166534;
    }

    .ep-reject {
      background: #fee2e2;
      color: #991b1b;
    }

    .ep-table-wrap {
      width: 100%;
      overflow-x: auto;
    }

    .ep-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 15px;
      min-width: 550px;
    }

    .ep-table th,
    .ep-table td {
      text-align: left;
      padding: 13px 10px;
      border-bottom: 1px solid #e2e8f0;
    }

    .ep-table th {
      color: #334155;
      font-weight: 700;
    }

    .ep-status {
      font-weight: 700;
      text-transform: capitalize;
    }

    .ep-approved {
      color: #15803d;
    }

    .ep-pending {
      color: #b7791f;
    }

    .ep-rejected {
      color: #dc2626;
    }

    .ep-message {
      margin-top: 14px;
      padding: 13px;
      border-radius: 10px;
      background: #eff6ff;
      color: #1e3a5f;
      line-height: 1.6;
    }

    .ep-message.error {
      background: #fee2e2;
      color: #991b1b;
    }

    .ep-message.success {
      background: #dcfce7;
      color: #166534;
    }

    .ep-hidden {
      display: none !important;
    }

    @media(max-width:600px) {
      #examPermission {
        padding: 15px;
      }

      .ep-table {
        font-size: 12px;
      }

      .ep-table th,
      .ep-table td {
        padding: 8px;
      }
    }
  `;

  document.head.appendChild(style);

  // ============================================
  // 4. CREATE PANEL
  // ============================================

  function createPanel() {
    const root = document.getElementById('root');

    if (!root ||
        document.getElementById('examPermission')) {
      return;
    }

    const panel = document.createElement('section');

    panel.id = 'examPermission';

    panel.innerHTML = `
      <h2>🎓 HSK Exam Permission</h2>

      <p>
        Request permission to take HSK Level 1–6.
        Admin approval is required before starting.
      </p>

      <!-- STUDENT PANEL -->

      <div id="epStudent" hidden>

        <label for="epLevel">
          Select HSK Level
        </label>

        <select id="epLevel">
          <option value="1">HSK Level 1</option>
          <option value="2">HSK Level 2</option>
          <option value="3">HSK Level 3</option>
          <option value="4">HSK Level 4</option>
          <option value="5">HSK Level 5</option>
          <option value="6">HSK Level 6</option>
        </select>

        <button class="ep-primary" id="epRequest">
          Request Exam Permission
        </button>

        <button id="epRefresh">
          Check Approval Status
        </button>

        <button id="epHistory">
          My Request History
        </button>

        <div id="epHistoryList"></div>

      </div>

      <!-- ADMIN PANEL -->

      <div id="epAdmin" hidden>

        <h3>Admin — Exam Requests</h3>

        <button class="ep-primary" id="epLoad">
          Refresh Requests
        </button>

        <div id="epRequests"></div>

      </div>

      <!-- MESSAGE -->

      <div
        id="epMessage"
        class="ep-message"
        role="status"
        aria-live="polite"
      >
        Loading permission system...
      </div>
    `;

    root.appendChild(panel);

    // ============================================
    // 5. MESSAGE HELPER
    // ============================================

    function message(text, type = '') {
      const box = document.getElementById('epMessage');

      box.textContent = text;
      box.className = 'ep-message ' + type;
    }

    // ============================================
    // 6. ROLE DETECTION
    // ============================================

    async function loadRole() {
      try {
        const response = await fetch(
          '/api/hsk6/overview',
          {
            headers: {
              Authorization: 'Bearer ' + getToken()
            },
            cache: 'no-store'
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.message || 'Login required.'
          );
        }

        const isAdmin = data.admin === true;

        document.getElementById('epAdmin').hidden =
          !isAdmin;

        document.getElementById('epStudent').hidden =
          isAdmin;

        if (isAdmin) {
          await loadRequests();
        } else {
          await checkStatus();
        }

      } catch (error) {
        message(error.message, 'error');
      }
    }

    // ============================================
    // 7. STUDENT REQUEST PERMISSION
    // ============================================

    async function requestPermission() {
      const button =
        document.getElementById('epRequest');

      const level = Number(
        document.getElementById('epLevel').value
      );

      if (level < 1 || level > 6) {
        message('Please select a valid HSK level.', 'error');
        return;
      }

      button.disabled = true;

      try {
        const data = await api(
          '/request',
          'POST',
          { level }
        );

        message(
          data.message || 'Permission request submitted.',
          'success'
        );

        await checkStatus();

      } catch (error) {
        message(error.message, 'error');
      } finally {
        button.disabled = false;
      }
    }

    // ============================================
    // 8. STUDENT CHECK STATUS
    // ============================================

    async function checkStatus() {
      const level = Number(
        document.getElementById('epLevel').value
      );

      try {
        const data = await api(
          '/' + level + '/status'
        );

        if (!data.has_request) {
          message(
            'No request yet. Please request permission.'
          );
          return;
        }

        const status = String(data.status || '')
          .toLowerCase();

        if (status === 'approved') {
          message(
            'HSK ' + level +
            ' APPROVED. You are authorized to proceed.',
            'success'
          );
        } else if (status === 'pending') {
          message(
            'HSK ' + level +
            ' is waiting for Admin approval.'
          );
        } else if (status === 'rejected') {
          message(
            'HSK ' + level +
            ' request was rejected. Please contact Admin.',
            'error'
          );
        } else {
          message(
            'HSK ' + level +
            ' Status: ' + status
          );
        }

      } catch (error) {
        message(error.message, 'error');
        console.error('STATUS ERROR:', error);
      }
    }

    // ============================================
    // 9. STUDENT REQUEST HISTORY
    // ============================================

    async function loadHistory() {
      const container =
        document.getElementById('epHistoryList');

      container.textContent = 'Loading history...';

      try {
        const data = await api('/my-requests');

        const requests = data.requests || [];

        if (!requests.length) {
          container.textContent =
            'No exam permission requests found.';
          return;
        }

        const table = document.createElement('table');

        table.className = 'ep-table';

        table.innerHTML = `
          <thead>
            <tr>
              <th>HSK Level</th>
              <th>Status</th>
              <th>Requested</th>
            </tr>
          </thead>
          <tbody></tbody>
        `;

        const tbody = table.querySelector('tbody');

        requests.forEach(item => {
          const tr = document.createElement('tr');

          const level = document.createElement('td');
          level.textContent = 'HSK ' + item.level;

          const status = document.createElement('td');
          status.textContent = item.status;
          status.className = 'ep-status';

          if (item.status === 'approved') {
            status.classList.add('ep-approved');
          }

          if (item.status === 'pending') {
            status.classList.add('ep-pending');
          }

          if (item.status === 'rejected') {
            status.classList.add('ep-rejected');
          }

          const date = document.createElement('td');

          date.textContent = item.requested_at
            ? new Date(item.requested_at).toLocaleString()
            : '-';

          tr.append(level, status, date);
          tbody.appendChild(tr);
        });

        container.replaceChildren(table);

      } catch (error) {
        container.textContent = error.message;
      }
    }

    // ============================================
    // 10. ADMIN LOAD REQUESTS
    // ============================================

    async function loadRequests() {
      const container =
        document.getElementById('epRequests');

      container.textContent = 'Loading requests...';

      try {
        const data = await api('/admin/requests');

        const requests = data.requests || [];

        if (!requests.length) {
          container.textContent =
            'No exam requests found.';
          return;
        }

        const table = document.createElement('table');

        table.className = 'ep-table';

        table.innerHTML = `
          <thead>
            <tr>
              <th>Student</th>
              <th>HSK</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody></tbody>
        `;

        const tbody = table.querySelector('tbody');

        requests.forEach(item => {
          const tr = document.createElement('tr');

          const student = document.createElement('td');

          student.textContent =
            (item.full_name || 'Student') +
            ' (' + (item.hsk_id || item.user_id) + ')';

          const level = document.createElement('td');

          level.textContent = 'HSK ' + item.level;

          const status = document.createElement('td');

          status.textContent = item.status;

          status.className = 'ep-status';

          if (item.status === 'approved') {
            status.classList.add('ep-approved');
          }

          if (item.status === 'pending') {
            status.classList.add('ep-pending');
          }

          if (item.status === 'rejected') {
            status.classList.add('ep-rejected');
          }

          const actions = document.createElement('td');

          if (item.status === 'pending') {

            const approve = document.createElement('button');

            approve.className = 'ep-approve';
            approve.textContent = 'Approve';

            approve.addEventListener('click', () => {
              review(item.id, 'approved');
            });

            const reject = document.createElement('button');

            reject.className = 'ep-reject';
            reject.textContent = 'Reject';

            reject.addEventListener('click', () => {
              review(item.id, 'rejected');
            });

            actions.append(approve, reject);

          } else {
            actions.textContent = '-';
          }

          tr.append(student, level, status, actions);

          tbody.appendChild(tr);
        });

        const wrapper = document.createElement('div');

        wrapper.className = 'ep-table-wrap';

        wrapper.appendChild(table);

        container.replaceChildren(wrapper);

      } catch (error) {
        container.textContent = error.message;
      }
    }

    // ============================================
    // 11. ADMIN APPROVE / REJECT
    // ============================================

    async function review(id, status) {
      let note = '';

      if (status === 'rejected') {
        note = prompt(
          'Enter reason for rejection:'
        ) || '';

        if (!note.trim()) {
          message(
            'Rejection reason is required.',
            'error'
          );
          return;
        }
      }

      const confirmed = confirm(
        'Are you sure you want to ' +
        status.toUpperCase() + ' this request?'
      );

      if (!confirmed) return;

      try {
        const data = await api(
          '/admin/' + encodeURIComponent(id),
          'PATCH',
          {
            status,
            admin_note: note
          }
        );

        message(
          data.message ||
          'Request ' + status + ' successfully.',
          'success'
        );

        await loadRequests();

      } catch (error) {
        message(error.message, 'error');
      }
    }

    // ============================================
    // 12. BUTTON EVENTS
    // ============================================

    document.getElementById('epRequest')
      .addEventListener(
        'click',
        requestPermission
      );

    document.getElementById('epRefresh')
      .addEventListener(
        'click',
        checkStatus
      );

    document.getElementById('epHistory')
      .addEventListener(
        'click',
        loadHistory
      );

    document.getElementById('epLoad')
      .addEventListener(
        'click',
        loadRequests
      );

    // ============================================
    // 13. INITIALIZE
    // ============================================

    loadRole();
  }

  // ============================================
  // 14. WATCH ROOT
  // ============================================

  function watchRoot() {
    const root = document.getElementById('root');

    if (!root) return;

    const observer = new MutationObserver(() => {
      if (!document.getElementById('examPermission')) {
        createPanel();
      }
    });

    observer.observe(root, {
      childList: true
    });
  }

  // ============================================
  // 15. START
  // ============================================

  function initialize() {
    watchRoot();
    createPanel();
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      initialize,
      { once: true }
    );
  } else {
    initialize();
  }

})();
