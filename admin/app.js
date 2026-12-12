/* 智约管理后台（零构建单页应用）
 *
 * 路由：history 模式，Nginx 用 try_files 兜底，刷新子路由不会 404
 * 鉴权：登录后把 token 存 localStorage，所有请求带 Authorization: Bearer
 * 接口：与后端同域（/api），无跨域
 */

(function () {
  'use strict';

  var TOKEN_KEY = 'zhiyue_admin_token';

  var state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: null,
    route: location.pathname,
    overview: null,
    reservationQuery: { status: '', keyword: '', page: 1, pageSize: 10 },
    lastReservations: null
  };

  // ---------------- 工具 ----------------
  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, isError) {
    var el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  async function api(path, options) {
    options = options || {};
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      state.token ? { Authorization: 'Bearer ' + state.token } : {},
      options.headers || {}
    );

    var res = await fetch(path, Object.assign({}, options, { headers: headers }));

    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }

    if (res.status === 401) {
      logout();
      throw new Error('登录已过期，请重新登录');
    }

    if (!res.ok) {
      throw new Error((data && data.message) || ('请求失败（' + res.status + '）'));
    }

    return data;
  }

  function logout() {
    state.token = '';
    state.user = null;
    localStorage.removeItem(TOKEN_KEY);
    renderLogin();
  }

  function navigate(path, replace) {
    if (replace) history.replaceState({}, '', path);
    else history.pushState({}, '', path);
    state.route = path;
    render();
  }

  function statusTag(text) {
    var map = {
      '待使用': 'green', '已签到': 'green', '已完成': 'green',
      '已取消': 'grey', '已失效': 'grey',
      '已爽约': 'red', '待审核': 'amber', '已通过': 'green', '已驳回': 'red',
      '维护中': 'amber', '已停用': 'grey', '正常': 'green'
    };
    return '<span class="tag ' + (map[text] || 'grey') + '">' + esc(text) + '</span>';
  }

  // ---------------- 登录 ----------------
  function renderLogin() {
    document.getElementById('app').innerHTML =
      '<div class="login-wrap">' +
        '<form class="login-card" id="login-form">' +
          '<h1>智约 · 管理后台</h1>' +
          '<p>校园共享空间预约平台</p>' +
          '<div class="field"><label>账号（学号/工号）</label>' +
            '<input name="account" autocomplete="username" placeholder="例如 ADMIN001" required /></div>' +
          '<div class="field"><label>密码</label>' +
            '<input name="password" type="password" autocomplete="current-password" placeholder="请输入密码" required /></div>' +
          '<button class="btn btn-primary btn-block" type="submit">登录</button>' +
          '<div class="error" id="login-error"></div>' +
        '</form>' +
      '</div>';

    document.getElementById('login-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var form = event.target;
      var errorBox = document.getElementById('login-error');
      errorBox.textContent = '';

      try {
        var result = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ account: form.account.value, password: form.password.value })
        });

        state.token = result.data.token;
        state.user = result.data.user;
        localStorage.setItem(TOKEN_KEY, state.token);

        if (state.user.role === 'student') {
          logout();
          errorBox.textContent = '学生账号请使用小程序，后台仅限管理角色';
          return;
        }

        navigate('/', true);
      } catch (error) {
        errorBox.textContent = error.message;
      }
    });
  }

  // ---------------- 外壳 ----------------
  var NAV = [
    { path: '/', label: '概览' },
    { path: '/reservations', label: '预约管理' },
    { path: '/venues', label: '场地管理' },
    { path: '/appeals', label: '申诉审核' },
    { path: '/users', label: '用户与信用' },
    { path: '/slots', label: '时段规则' }
  ];

  function render() {
    if (!state.token || !state.user) {
      renderLogin();
      return;
    }

    var navHtml = NAV.map(function (item) {
      var active = state.route === item.path ? ' active' : '';
      var badge = '';

      if (item.path === '/appeals' && state.overview && state.overview.pendingAppeals > 0) {
        badge = '<span class="nav-badge">' + state.overview.pendingAppeals + '</span>';
      }

      return '<div class="nav-item' + active + '" data-link="' + item.path + '">' +
        '<span>' + item.label + '</span>' + badge + '</div>';
    }).join('');

    document.getElementById('app').innerHTML =
      '<div class="layout">' +
        '<aside class="sidebar">' +
          '<div class="brand">智约后台<small>共享空间预约平台</small></div>' +
          navHtml +
        '</aside>' +
        '<main class="main">' +
          '<div class="topbar">' +
            '<h2>' + esc(currentTitle()) + '</h2>' +
            '<div class="who">' + esc(state.user.name) + '（' + esc(roleText(state.user.role)) + '）' +
              ' <button class="btn" id="logout-btn" style="margin-left:10px">退出</button></div>' +
          '</div>' +
          '<div id="view"><div class="empty">加载中…</div></div>' +
        '</main>' +
      '</div>';

    document.querySelectorAll('[data-link]').forEach(function (el) {
      el.addEventListener('click', function () { navigate(el.getAttribute('data-link')); });
    });

    document.getElementById('logout-btn').addEventListener('click', logout);

    renderView();
  }

  function roleText(role) {
    return { student: '学生', venue_admin: '场地管理员', college_admin: '学院管理员' }[role] || role;
  }

  function currentTitle() {
    var hit = NAV.filter(function (item) { return item.path === state.route; })[0];
    return hit ? hit.label : '概览';
  }

  function view(html) {
    document.getElementById('view').innerHTML = html;
  }

  async function renderView() {
    try {
      if (state.route === '/reservations') return await renderReservations();
      if (state.route === '/venues') return await renderVenues();
      if (state.route === '/appeals') return await renderAppeals();
      if (state.route === '/users') return await renderUsers();
      if (state.route === '/slots') return await renderSlots();
      return await renderDashboard();
    } catch (error) {
      view('<div class="panel"><h3>加载失败</h3><p class="hint">' + esc(error.message) + '</p></div>');
    }
  }

  // ---------------- 概览 ----------------
  async function renderDashboard() {
    var res = await api('/api/admin/overview');
    var d = res.data;
    state.overview = d;

    var cards = [
      ['预约总数', d.totalReservations],
      ['待使用', d.confirmedCount],
      ['已签到', d.checkedInCount],
      ['已爽约', d.noShowCount],
      ['待审申诉', d.pendingAppeals],
      ['学生数', d.totalUsers],
      ['场地数', d.totalVenues],
      ['停权中', d.suspendedUsers]
    ].map(function (item) {
      return '<div class="card"><div class="k">' + item[0] + '</div><div class="v">' + item[1] + '</div></div>';
    }).join('');

    var rows = (d.todayReservations || []).map(function (r) {
      return '<tr><td>' + esc(r.reservation_no) + '</td><td>' + esc(r.user_name) + '</td>' +
        '<td>' + esc(r.venue_name) + '</td><td>' + esc(r.start_time) + ' ~ ' + esc(r.end_time) + '</td>' +
        '<td>' + statusTag(r.statusText) + '</td></tr>';
    }).join('') || '<tr><td colspan="5" class="empty">今天还没有预约</td></tr>';

    view(
      '<div class="cards">' + cards + '</div>' +
      '<div class="panel"><h3>今日预约</h3>' +
        '<table><thead><tr><th>预约号</th><th>用户</th><th>场地</th><th>时段</th><th>状态</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>'
    );
  }

  // ---------------- 预约管理 ----------------
  async function renderReservations() {
    var q = state.reservationQuery;
    var query = '/api/admin/reservations?page=' + q.page + '&pageSize=' + q.pageSize +
      (q.status ? '&status=' + encodeURIComponent(q.status) : '') +
      (q.keyword ? '&keyword=' + encodeURIComponent(q.keyword) : '');

    var res = await api(query);
    var d = res.data;
    state.lastReservations = d;

    var rows = d.list.map(function (r) {
      var canCancel = r.status === 'confirmed' || r.status === 'pending';
      return '<tr>' +
        '<td>' + esc(r.reservation_no) + '</td>' +
        '<td>' + esc(r.user_name) + '</td>' +
        '<td>' + esc(r.venue_name) + '</td>' +
        '<td>' + esc(r.start_time) + ' ~ ' + esc(r.end_time) + '</td>' +
        '<td>' + (r.people === null ? '-' : esc(r.people)) + '</td>' +
        '<td>' + statusTag(r.statusText) + '</td>' +
        '<td class="actions">' + (canCancel
          ? '<button class="btn btn-danger" data-cancel="' + r.id + '">取消</button>'
          : '<span class="hint">-</span>') + '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="7" class="empty">没有符合条件的预约</td></tr>';

    var totalPages = Math.max(1, Math.ceil(d.total / d.pageSize));

    view(
      '<div class="panel">' +
        '<div class="toolbar">' +
          '<select id="f-status">' +
            ['', 'confirmed', 'checked_in', 'cancelled', 'no_show'].map(function (s) {
              var label = { '': '全部状态', confirmed: '待使用', checked_in: '已签到', cancelled: '已取消', no_show: '已爽约' }[s];
              return '<option value="' + s + '"' + (q.status === s ? ' selected' : '') + '>' + label + '</option>';
            }).join('') +
          '</select>' +
          '<input id="f-keyword" placeholder="预约号 / 用户 / 场地" value="' + esc(q.keyword) + '" />' +
          '<button class="btn btn-primary" id="f-search">查询</button>' +
        '</div>' +
        '<table><thead><tr><th>预约号</th><th>用户</th><th>场地</th><th>时段</th><th>人数</th><th>状态</th><th>操作</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
        '<div class="pager">' +
          '<button class="btn" id="p-prev"' + (q.page <= 1 ? ' disabled' : '') + '>上一页</button>' +
          '<span class="hint">第 ' + q.page + ' / ' + totalPages + ' 页，共 ' + d.total + ' 条</span>' +
          '<button class="btn" id="p-next"' + (q.page >= totalPages ? ' disabled' : '') + '>下一页</button>' +
        '</div>' +
      '</div>'
    );

    document.getElementById('f-search').addEventListener('click', function () {
      q.status = document.getElementById('f-status').value;
      q.keyword = document.getElementById('f-keyword').value.trim();
      q.page = 1;
      renderView();
    });

    document.getElementById('p-prev').addEventListener('click', function () {
      if (q.page > 1) { q.page -= 1; renderView(); }
    });

    document.getElementById('p-next').addEventListener('click', function () {
      if (q.page < totalPages) { q.page += 1; renderView(); }
    });

    document.querySelectorAll('[data-cancel]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-cancel');
        var reason = window.prompt('取消原因（可留空）', '管理员取消');
        if (reason === null) return;

        try {
          await api('/api/admin/reservations/' + id + '/cancel', {
            method: 'POST',
            body: JSON.stringify({ reason: reason })
          });
          toast('已取消该预约');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  }

  // ---------------- 场地管理 ----------------
  async function renderVenues() {
    var res = await api('/api/admin/venues');
    var venues = res.data;

    var rows = venues.map(function (v) {
      var statusText = { available: '正常', maintenance: '维护中', disabled: '已停用' }[v.status] || v.status;

      return '<tr>' +
        '<td>' + esc(v.id) + '</td>' +
        '<td>' + esc(v.name) + '</td>' +
        '<td>' + esc(v.location) + '</td>' +
        '<td>' + esc(v.capacity) + '</td>' +
        '<td>' + esc(v.open_time) + ' ~ ' + esc(v.close_time) + '</td>' +
        '<td>' + statusTag(statusText) + '</td>' +
        '<td>' + (v.image_url
          ? '<img class="thumb" src="' + esc(v.image_url) + '" alt="场地图片" />'
          : '<span class="hint">无</span>') + '</td>' +
        '<td class="actions">' +
          '<label class="btn" style="margin-right:6px">上传图片' +
            '<input type="file" accept="image/png,image/jpeg,image/webp" data-upload="' + v.id + '" style="display:none" />' +
          '</label>' +
          '<button class="btn" data-toggle="' + v.id + '" data-status="' + v.status + '">' +
            (v.status === 'available' ? '设为维护' : '恢复可用') + '</button>' +
        '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="8" class="empty">暂无场地</td></tr>';

    view(
      '<div class="panel">' +
        '<h3>场地列表</h3>' +
        '<table><thead><tr><th>ID</th><th>名称</th><th>位置</th><th>容量</th><th>开放时间</th><th>状态</th><th>图片</th><th>操作</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
        '<p class="hint" style="margin-top:10px">图片上传后返回的 URL 会写入 venues.image_url，二进制不入库。</p>' +
      '</div>'
    );

    document.querySelectorAll('[data-toggle]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-toggle');
        var next = btn.getAttribute('data-status') === 'available' ? 'maintenance' : 'available';

        try {
          await api('/api/admin/venues/' + id, {
            method: 'PATCH',
            body: JSON.stringify({ status: next })
          });
          toast('状态已更新');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });

    document.querySelectorAll('[data-upload]').forEach(function (input) {
      input.addEventListener('change', async function () {
        var file = input.files && input.files[0];
        if (!file) return;

        var venueId = input.getAttribute('data-upload');

        try {
          var base64 = await readAsBase64(file);

          var result = await api('/api/uploads', {
            method: 'POST',
            body: JSON.stringify({
              filename: file.name,
              contentType: file.type,
              dataBase64: base64,
              scene: 'venue_image'
            })
          });

          var data = result.data;

          // S3 驱动返回预签名地址时，浏览器直传对象存储
          if (data.mode === 'presigned' && data.uploadUrl) {
            await fetch(data.uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': data.contentType || file.type },
              body: file
            });
          }

          await api('/api/admin/venues/' + venueId, {
            method: 'PATCH',
            body: JSON.stringify({ imageUrl: data.url })
          });

          toast('图片已上传');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  }

  function readAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.readAsDataURL(file);
    });
  }

  // ---------------- 申诉审核 ----------------
  async function renderAppeals() {
    var res = await api('/api/appeals/pending?adminId=' + encodeURIComponent(state.user.id));
    var list = res.data || [];

    var rows = list.map(function (a) {
      return '<tr>' +
        '<td>' + esc(a.id) + '</td>' +
        '<td>' + esc(a.user_name) + '</td>' +
        '<td>' + esc(a.reservation_id) + '</td>' +
        '<td>' + (a.appeal_type === 'no_show_appeal' ? '爽约申诉' : '取消申诉') + '</td>' +
        '<td style="max-width:280px">' + esc(a.reason) + '</td>' +
        '<td>' + esc(a.created_at) + '</td>' +
        '<td class="actions">' +
          '<button class="btn btn-primary" data-review="' + a.id + '" data-decision="approved">通过</button> ' +
          '<button class="btn btn-danger" data-review="' + a.id + '" data-decision="rejected">驳回</button>' +
        '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="7" class="empty">没有待审核的申诉</td></tr>';

    view(
      '<div class="panel"><h3>待审核申诉</h3>' +
        '<table><thead><tr><th>ID</th><th>申诉人</th><th>预约</th><th>类型</th><th>理由</th><th>提交时间</th><th>操作</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
      '</div>'
    );

    document.querySelectorAll('[data-review]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-review');
        var decision = btn.getAttribute('data-decision');
        var remark = window.prompt('审核意见（可留空）', decision === 'approved' ? '情况属实' : '不符合申诉条件');
        if (remark === null) return;

        try {
          await api('/api/appeals/' + id + '/review', {
            method: 'PUT',
            body: JSON.stringify({
              adminId: state.user.id,
              decision: decision,
              adminRemark: remark
            })
          });
          toast(decision === 'approved' ? '已通过' : '已驳回');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  }

  // ---------------- 用户与信用 ----------------
  async function renderUsers() {
    var res = await api('/api/admin/users');
    var list = res.data || [];

    var rows = list.map(function (u) {
      return '<tr>' +
        '<td>' + esc(u.id) + '</td>' +
        '<td>' + esc(u.name) + '</td>' +
        '<td>' + esc(u.student_no) + '</td>' +
        '<td>' + roleText(u.role) + '</td>' +
        '<td>' + esc(u.credit_score) + '</td>' +
        '<td>' + esc(u.no_show_count) + '</td>' +
        '<td>' + (u.isSuspended
          ? statusTag('停权至 ' + u.suspended_until)
          : statusTag('正常')) + '</td>' +
        '<td class="actions">' + (u.isSuspended
          ? '<button class="btn" data-unsuspend="' + u.id + '">解除停权</button>'
          : '<span class="hint">-</span>') + '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="8" class="empty">暂无用户</td></tr>';

    view(
      '<div class="panel"><h3>用户列表</h3>' +
        '<table><thead><tr><th>ID</th><th>姓名</th><th>学号/工号</th><th>角色</th><th>信用分</th><th>爽约次数</th><th>停权状态</th><th>操作</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
      '</div>'
    );

    document.querySelectorAll('[data-unsuspend]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-unsuspend');

        try {
          await api('/api/admin/users/' + id + '/unsuspend', { method: 'POST', body: '{}' });
          toast('已解除停权');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  }

  // ---------------- 时段规则 ----------------
  async function renderSlots() {
    var res = await api('/api/admin/slots');
    var list = res.data || [];

    var rows = list.map(function (s) {
      return '<tr>' +
        '<td>' + esc(s.id) + '</td>' +
        '<td>' + esc(s.name) + '</td>' +
        '<td>' + esc(s.start_time) + ' ~ ' + esc(s.end_time) + '</td>' +
        '<td>' + esc(s.min_duration) + ' 分钟</td>' +
        '<td>' + esc(s.max_duration) + ' 分钟</td>' +
        '<td>' + statusTag(s.enabled ? '已启用' : '已停用') + '</td>' +
        '<td>' + esc(s.note || '-') + '</td>' +
        '<td class="actions"><button class="btn" data-toggle-slot="' + s.id + '" data-enabled="' + (s.enabled ? 1 : 0) + '">' +
          (s.enabled ? '停用' : '启用') + '</button></td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="8" class="empty">暂无时段规则</td></tr>';

    view(
      '<div class="panel"><h3>时段规则</h3>' +
        '<table><thead><tr><th>ID</th><th>名称</th><th>时段</th><th>最短</th><th>最长</th><th>状态</th><th>备注</th><th>操作</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>' +
        '<p class="hint" style="margin-top:10px">时段规则用于管理端配置与展示；预约创建时的硬性校验仍以“20分钟粒度 / 3小时上限 / 15分钟间隔 / 场地开放时间”为准。</p>' +
      '</div>'
    );

    document.querySelectorAll('[data-toggle-slot]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-toggle-slot');
        var enabled = btn.getAttribute('data-enabled') === '1';

        try {
          await api('/api/admin/slots/' + id, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: !enabled })
          });
          toast('已更新');
          renderView();
        } catch (error) {
          toast(error.message, true);
        }
      });
    });
  }

  // ---------------- 启动 ----------------
  window.addEventListener('popstate', function () {
    state.route = location.pathname;
    if (state.token && state.user) render();
  });

  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[data-link]');
    if (!link) return;
    event.preventDefault();
    navigate(link.getAttribute('href'));
  });

  (async function boot() {
    if (!state.token) {
      renderLogin();
      return;
    }

    try {
      var res = await api('/api/auth/me');
      state.user = res.data;

      if (state.user.role === 'student') {
        logout();
        return;
      }

      render();
    } catch (error) {
      // 令牌失效或接口不可用时回到登录页，同时留下可排查的日志
      console.error('恢复登录态失败：', error && error.message ? error.message : error);
      logout();
    }
  })();
})();
