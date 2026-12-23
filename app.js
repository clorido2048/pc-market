/* 刘转小站前端 — 状态收敛 + api() 统一封装 + esc() XSS 防线（制作思路第⑤节） */
const API = location.hostname.includes('github.io')
  ? 'https://pc-market-production.up.railway.app' : ''; /* GitHub Pages→Railway；同源→本地 */

const state = {
  me: null, view: 'home',
  items: [], favSet: new Set(), filters: { kw: '', cats: new Set(), price: '' }, sort: '',
  detail: null, detailImgs: [], dGIdx: 0,
  orders: [], orderTab: 'all', orderDetail: null,
  chatList: [], conv: null, msgs: [],
  pubEditId: null, pendingImgs: [], authMode: 'login',
};

async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    let msg = '请求失败 ' + res.status;
    try { msg = (await res.json()).detail || msg; } catch (e) {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}
function fmtPrice(p) {
  return p >= 10000 ? '¥' + (p / 10000).toFixed(3) + '万' : '¥' + Number(p).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}
function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200);
}
const STATUS_TXT = { pending_pay: '待付款', pending_ship: '待发货·已托管', pending_receive: '待收货·已托管', completed: '已完成', cancelled: '已取消', refunded: '已退款' };

/* 视图切换 */
function go(view) {
  state.view = view;
  document.querySelectorAll('.view').forEach(v => v.style.display = 'none');
  document.getElementById('view-' + view).style.display = '';
  document.querySelectorAll('.tabbar-btn').forEach(b =>
    b.classList.toggle('on', b.dataset.view === view));
  if (view === 'home') renderHome();
  if (view === 'chats') renderChatList();
  if (view === 'orders') renderOrders();
  if (view === 'profile') renderProfile();
  if (view === 'admin') renderAdmin();
}

/* ── 首页 ── */
const CATS = ['主板', '内存条', '硬盘', '显卡', '电源', '机箱', '笔电', '散热器', '显示器', '键盘', '鼠标', '未分类'];
async function loadItems() { state.items = (await api('/api/items')).items; }

async function renderHome() {
  await loadItems();
  const f = state.filters;
  let list = state.items.filter(it =>
    (!f.kw || (it.name + it.model + it.desc).toLowerCase().includes(f.kw.toLowerCase())) &&
    (!f.cats.size || f.cats.has(it.cat || '未分类')) &&
    (!f.price || (() => { const [lo, hi] = f.price.split('-');
      return it.price >= +lo && (!hi || it.price < +hi); })()));
  if (state.sort === 'asc') list.sort((a, b) => a.price - b.price);
  if (state.sort === 'desc') list.sort((a, b) => b.price - a.price);
  document.getElementById('grid').innerHTML = list.length
    ? list.map(it => `<div class="card" onclick="openDetail(${it.id})">
        <img src="${it.imgs && it.imgs[0] ? esc(it.imgs[0]) : ''}" onerror="this.style.visibility='hidden'">
        <div class="card-body">
          <div class="card-name">${esc(it.name)}</div>
          <div class="card-tags"><span class="tag">${esc(it.model || '型号未填')}</span><span class="tag cond">${esc(it.cond)}</span></div>
          <div class="price-row">
            <div class="price">${fmtPrice(it.price)}</div>
            <button class="fav-btn ${state.favSet.has(it.id) ? 'on' : ''}"
              onclick="event.stopPropagation();toggleFav(${it.id},this)">★</button>
          </div>
          <div class="card-seller">卖家 ${esc(it.seller ? it.seller.nick : '?')}</div>
        </div></div>`).join('')
    : '<div class="empty">没有匹配的商品，试试发布一件？</div>';
  renderChips();
}
function renderChips() {
  document.getElementById('catChips').innerHTML = CATS.map(c =>
    `<button class="chip ${state.filters.cats.has(c) ? 'on' : ''}" onclick="toggleCat('${esc(c)}')">${esc(c)}</button>`).join('');
}
function toggleCat(c) { state.filters.cats.has(c) ? state.filters.cats.delete(c) : state.filters.cats.add(c); renderChips(); }
function toggleFilter() {
  if (state.view !== 'home') go('home');
  const p = document.getElementById('filterPanel');
  p.style.display = p.style.display === 'none' ? '' : 'none';
  if (p.style.display === '') document.getElementById('priceRange').value = state.filters.price;
}
function applyFilter() {
  state.filters.price = document.getElementById('priceRange').value;
  document.getElementById('filterPanel').style.display = 'none';
  renderHome();
}
function clearFilter() {
  state.filters = { kw: '', cats: new Set(), price: '' };
  document.getElementById('kw').value = '';
  document.getElementById('priceRange').value = '';
  renderHome();
}

/* ── 商品详情（demo：图集轮播 + 星标） ── */
async function openDetail(id) {
  const it = await api('/api/items/' + id);
  state.detail = it; state.detailImgs = it.imgs || []; state.dGIdx = 0;
  const imgs = state.detailImgs;
  document.getElementById('detailBody').innerHTML = `
    <div class="d-gallery">
      <img src="${imgs[0] ? esc(imgs[0]) : ''}" onerror="this.style.display='none'" id="d_gimg">
      ${imgs.length > 1 ? `<button class="g-arrow l" onclick="gPrev()">‹</button><button class="g-arrow r" onclick="gNext()">›</button>` : ''}
      ${imgs.length > 1 ? `<div class="g-dots" id="g_dots">${imgs.map((_, k) => `<span class="${k === 0 ? 'on' : ''}"></span>`).join('')}</div>` : ''}
    </div>
    <div class="d-head">
      <div class="d-name">${esc(it.name)}</div>
      <button class="fav-btn ${state.favSet.has(it.id) ? 'on' : ''}" id="d_fav" onclick="toggleFav(${it.id},this)">★</button>
    </div>
    <div class="d-price">${fmtPrice(it.price)}</div>
    <div class="d-tags"><span class="tag">${esc(it.model || '型号未填')}</span><span class="tag cond">${esc(it.cond)}</span><span class="tag">${esc(it.cat || '未分类')}</span></div>
    <div class="d-desc">${esc(it.desc || '暂无描述')}</div>
    <div class="d-seller">卖家：${esc(it.seller ? it.seller.nick : '?')}（${esc(it.seller ? it.seller.uid : '')}）· 浏览 ${it.views}</div>
    <div class="d-actions">
      <button class="btn btn-primary" onclick="contactSeller(${it.id})">联系卖家</button>
      <button class="btn btn-primary" onclick="buyNow(${it.id})">立即购买</button>
      <button class="btn btn-ghost" onclick="reportItem(${it.id})">举报</button>
      <button class="btn btn-ghost" onclick="viewSeller(${it.seller_id})">卖家档案</button>
    </div>`;
  document.getElementById('detailMask').classList.add('show');
  if (state.me) api('/api/history/' + id).catch(() => {});
}
function closeDetail() { document.getElementById('detailMask').classList.remove('show'); }
function gPrev() { if (state.dGIdx > 0) { state.dGIdx--; gShow(); } }
function gNext() { if (state.dGIdx < state.detailImgs.length - 1) { state.dGIdx++; gShow(); } }
function gShow() {
  document.getElementById('d_gimg').src = state.detailImgs[state.dGIdx];
  document.getElementById('g_dots').innerHTML = state.detailImgs
    .map((_, k) => `<span class="${k === state.dGIdx ? 'on' : ''}"></span>`).join('');
}

/* 收藏（demo 卡片星标交互） */
async function toggleFav(id, btn) {
  if (!state.me) { openLogin('收藏需先登录'); return; }
  const has = state.favSet.has(id);
  try {
    if (has) await api('/api/favorites/' + id, { method: 'DELETE' });
    else await api('/api/favorites/' + id, { method: 'POST' });
  } catch (e) { toast(e.message); return; }
  has ? state.favSet.delete(id) : state.favSet.add(id);
  if (btn) btn.classList.toggle('on', !has);
  toast(has ? '已取消收藏' : '已收藏');
}
async function loadFavorites() {
  if (!state.me) return;
  try { state.favSet = new Set((await api('/api/favorites')).items.map(i => i.id)); }
  catch (e) {}
}

async function contactSeller(itemId) {
  if (!state.me) return openLogin('联系卖家需先登录');
  closeDetail();
  await api('/api/conversations', { method: 'POST', body: JSON.stringify({ item_id: itemId }) });
  go('chats'); await renderChatList();
  toast('已打开会话，可在消息页聊天');
}
async function buyNow(itemId) {
  if (!state.me) return openLogin('购买需先登录');
  closeDetail();
  try {
    const r = await api('/api/orders', { method: 'POST', body: JSON.stringify({ item_id: itemId }) });
    go('orders'); await openOrder(r.order.id);
    toast('下单成功，请完成支付');
  } catch (e) { toast(e.message); }
}

/* ── 登录/注册 ── */
function openLogin(hint) {
  if (hint) toast(hint);
  state.authMode = 'login';
  syncAuthUI();
  document.getElementById('loginMask').classList.add('show');
}
function closeLogin() { document.getElementById('loginMask').classList.remove('show'); }
function toggleAuthMode() {
  state.authMode = state.authMode === 'login' ? 'register' : 'login';
  syncAuthUI();
}
function syncAuthUI() {
  const reg = state.authMode === 'register';
  document.getElementById('loginTitle').textContent = reg ? '注册' : '登录';
  document.getElementById('lgSubmit').textContent = reg ? '注册' : '登录';
  document.getElementById('nickField').style.display = reg ? '' : 'none';
  document.getElementById('pwd2Field').style.display = reg ? '' : 'none';
  document.getElementById('lgSwitch').textContent = reg ? '已有账号？去登录' : '没有账号？去注册';
}
async function authSubmit() {
  const phone = document.getElementById('lg_phone').value.trim();
  const pwd = document.getElementById('lg_pwd').value;
  const body = { phone, pwd };
  if (state.authMode === 'register') {
    body.nick = document.getElementById('lg_nick').value.trim();
    body.pwd2 = document.getElementById('lg_pwd2').value;
    try { await api('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }); }
    catch (e) { return toast(e.message); }
  } else {
    try { await api('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }); }
    catch (e) { return toast(e.message); }
  }
  closeLogin();
  await loadMe();
  toast(state.authMode === 'register' ? '注册成功（已自动登录）' : '登录成功');
  go('profile');
}
async function loadMe() {
  try { state.me = await api('/api/me'); await loadFavorites(); }
  catch (e) { state.me = null; }
}
async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  state.me = null;
  go('home');
  toast('已退出登录');
}

/* ── 发布/编辑 ── */
function openPublish() {
  if (!state.me) return openLogin('发布需先登录');
  state.pubEditId = null; state.pendingImgs = [];
  document.getElementById('pubTitle').textContent = '发布物品';
  ['f_name', 'f_model', 'f_price', 'f_desc'].forEach(i => document.getElementById(i).value = '');
  document.getElementById('f_thumbs').innerHTML = '';
  document.getElementById('publishMask').classList.add('show');
}
function closePublish() { document.getElementById('publishMask').classList.remove('show'); }
async function previewImgs(input) {
  for (const f of [...input.files]) {
    const fd = new FormData(); fd.append('file', f);
    try {
      const r = await fetch(API + '/api/items/upload', { method: 'POST', credentials: 'include', body: fd });
      if (!r.ok) { const e = await r.json().catch(() => ({})); toast(e.detail || '上传失败'); continue; }
      state.pendingImgs.push((await r.json()).url);
    } catch (e) { toast('上传失败'); }
  }
  document.getElementById('f_thumbs').innerHTML = state.pendingImgs
    .map(u => `<img src="${esc(u)}">`).join('');
  input.value = '';
}
async function submitPublish() {
  const name = document.getElementById('f_name').value.trim();
  const price = parseFloat(document.getElementById('f_price').value);
  if (!name || !(price >= 0)) return toast('请填写物品名和价格');
  const body = {
    name, price,
    model: document.getElementById('f_model').value.trim(),
    cond: document.getElementById('f_cond').value,
    desc: document.getElementById('f_desc').value.trim(),
    imgs: state.pendingImgs,
  };
  try {
    if (state.pubEditId) await api('/api/items/' + state.pubEditId, { method: 'PATCH', body: JSON.stringify(body) });
    else await api('/api/items', { method: 'POST', body: JSON.stringify(body) });
    closePublish(); renderHome();
    toast('发布成功');
  } catch (e) { toast(e.message); }
}

/* ── 消息中心 ── */
async function renderChatList() {
  if (!state.me) return openLogin('查看消息需先登录');
  state.chatList = (await api('/api/conversations')).conversations;
  document.getElementById('chatList').style.display = '';
  document.getElementById('chatThread').style.display = 'none';
  document.getElementById('chatList').innerHTML = state.chatList.length
    ? state.chatList.map(c => `<div class="chat-row" onclick="openConv(${c.id})">
        <div class="chat-item">
          <div class="chat-name">${esc(c.item_name)} <span style="color:#999;font-weight:400">· ${esc(c.seller_nick)}</span></div>
          <div class="chat-last">${c.unread ? `你有 ${c.unread} 条未读消息` : '暂无新消息'}</div>
        </div>
        ${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</div>`).join('')
    : '<div class="empty">还没有会话，去商品详情点「联系卖家」</div>';
}
async function openConv(id) {
  state.conv = id;
  document.getElementById('chatList').style.display = 'none';
  document.getElementById('chatThread').style.display = '';
  const c = state.chatList.find(x => x.id === id);
  document.getElementById('threadTitle').textContent = c ? c.item_name : '';
  const r = await api('/api/conversations/' + id + '/messages');
  state.msgs = r.messages;
  await api('/api/conversations/' + id + '/read', { method: 'POST' });
  renderMsgs();
}
function backToChatList() { state.conv = null; renderChatList(); }
function renderMsgs() {
  document.getElementById('msgBox').innerHTML = state.msgs.map(m =>
    `<div class="msg ${m.sender_id === state.me.id ? 'out' : 'in'}">
      ${esc(m.content)}<div class="msg-time">${esc(m.sender_nick)} · ${fmtTime(m.created_at)}</div></div>`).join('')
    || '<div class="empty">还没有消息，打个招呼吧</div>';
}
async function sendMsg() {
  const input = document.getElementById('msgInput');
  const content = input.value.trim();
  if (!content || !state.conv) return;
  await api(`/api/conversations/${state.conv}/messages`, { method: 'POST', body: JSON.stringify({ content }) });
  input.value = '';
  const r = await api('/api/conversations/' + state.conv + '/messages');
  state.msgs = r.messages; renderMsgs();
  if (!state.conv) renderChatList();
}

/* ── 订单中心 ── */
async function renderOrders() {
  if (!state.me) return openLogin('查看订单需先登录');
  if (!state.orderDetail) {
    state.orders = (await api('/api/orders?role=' + state.orderTab)).orders;
    document.getElementById('orderList').style.display = '';
    document.getElementById('orderDetail').style.display = 'none';
    document.getElementById('orderList').innerHTML = state.orders.length
      ? state.orders.map(o => `<div class="order-card" onclick="openOrder(${o.id})">
          <div class="order-top">
            <div><div class="order-name">${esc(o.item_name)}</div>
              <div style="font-size:11px;color:#999;margin-top:4px">
                ${o.buyer_id === state.me.id ? '我买到的' : '我卖出的'} · ${o.carrier ? esc(o.carrier) + ' ' + esc(o.tracking_no) : '未发货'}</div></div>
            <div style="text-align:right">
              <div class="order-price">${fmtPrice(o.price)}</div>
              <span class="status st-${o.status}">${STATUS_TXT[o.status] || o.status}</span></div>
          </div></div>`).join('')
      : '<div class="empty">暂无订单</div>';
  }
}
function setOrderTab(role) {
  state.orderTab = role; state.orderDetail = null;
  document.querySelectorAll('#view-orders .tab').forEach(t =>
    t.classList.toggle('on', t.dataset.role === role));
  renderOrders();
}
async function openOrder(id) {
  state.orderDetail = (await api('/api/orders/' + id)).order;
  const o = state.orderDetail;
  const isBuyer = o.buyer_id === state.me.id, isSeller = o.seller_id === state.me.id;
  let actions = '';
  if (isBuyer && o.status === 'pending_pay') actions += `<button class="btn btn-primary" onclick="payOrder(${o.id})">支付 ${fmtPrice(o.price)}</button>`;
  if (isSeller && o.status === 'pending_ship') actions += `<button class="btn btn-primary" onclick="shipOrder(${o.id})">发货</button>`;
  if (isBuyer && o.status === 'pending_receive') actions += `<button class="btn btn-primary" onclick="confirmOrder(${o.id})">确认收货</button>`;
  if ((isBuyer || isSeller) && ['pending_pay', 'pending_ship'].includes(o.status))
    actions += `<button class="btn btn-ghost" onclick="cancelOrder(${o.id})">取消订单</button>`;
  if (isBuyer && o.status === 'completed') actions += `<button class="btn btn-ghost" onclick="reviewOrder(${o.id})">评价</button>`;
  if (['pending_receive', 'completed', 'refunded'].includes(o.status))
    actions += `<button class="btn btn-ghost btn-sm" onclick="showOrderLedger(${o.id})">担保流水 / 物流</button>`;
  document.getElementById('orderList').style.display = 'none';
  const d = document.getElementById('orderDetail');
  d.style.display = '';
  d.innerHTML = `<div class="order-card" style="margin-top:12px">
    <div class="order-top"><div class="order-name">${esc(o.item_name)}</div>
      <span class="status st-${o.status}">${STATUS_TXT[o.status] || o.status}</span></div>
    <div style="font-size:12px;color:#666;margin-top:6px">
      ${isBuyer ? '我买到的' : '我卖出的'} · 买家 ${esc(o.buyer_nick)} · 卖家 ${esc(o.seller_nick)}</div>
    <div class="order-price" style="margin-top:6px">${fmtPrice(o.price)}</div>
    ${actions ? `<div class="order-actions">${actions}</div>` : ''}
    <div id="orderExtra"></div>
    <button class="btn btn-ghost btn-sm" style="margin-top:10px" onclick="state.orderDetail=null;renderOrders()">‹ 返回列表</button>
  </div>`;
}
async function payOrder(id) {
  try { await api(`/api/orders/${id}/pay`, { method: 'POST' }); toast('支付成功，资金已托管'); openOrder(id); }
  catch (e) { toast(e.message); }
}
async function shipOrder(id) {
  const carrier = prompt('快递公司（如：顺丰速运）');
  if (!carrier) return;
  const tracking_no = prompt('运单号');
  if (!tracking_no) return;
  try { await api(`/api/orders/${id}/ship`, { method: 'POST', body: JSON.stringify({ carrier, tracking_no }) });
    toast('已发货'); openOrder(id); } catch (e) { toast(e.message); }
}
async function confirmOrder(id) {
  try { await api(`/api/orders/${id}/confirm`, { method: 'POST' }); toast('确认收货，放款给卖家'); openOrder(id); }
  catch (e) { toast(e.message); }
}
async function cancelOrder(id) {
  if (!confirm('确定取消该订单？已付款将原路退回。')) return;
  try { await api(`/api/orders/${id}/cancel`, { method: 'POST' }); toast('订单已取消'); openOrder(id); }
  catch (e) { toast(e.message); }
}
async function reviewOrder(id) {
  const stars = prompt('满意度（1-5）');
  if (!stars || +stars < 1 || +stars > 5) return toast('评分需 1-5');
  const content = prompt('评价内容（可留空）') || '';
  try { await api(`/api/orders/${id}/review`, { method: 'POST', body: JSON.stringify({ rating: +stars, content }) });
    toast('评价成功'); openOrder(id); } catch (e) { toast(e.message); }
}
async function showOrderLedger(id) {
  const t = await api(`/api/orders/${id}/tracking`);
  document.getElementById('orderExtra').innerHTML = `
    <div class="ledger">担保流水：买家付款入托管 · 确认收货放款给卖家（平台托管余额 = Σ入 − Σ出 − Σ退款）</div>
    <div class="f-title" style="margin-top:10px">物流时间轴${t.carrier ? ' · ' + esc(t.carrier) + ' ' + esc(t.tracking_no) : ''}</div>
    <div class="timeline">${t.nodes.map(n => `<div class="tl-node ${n.done ? 'done' : ''}">${esc(n.label)} · ${fmtTime(n.at)}</div>`).join('')}</div>`;
}

/* ── 我的 / 卖家档案 ── */
async function renderProfile() {
  const me = state.me;
  document.getElementById('profileMain').innerHTML = `
    <div class="profile-head">
      <div class="avatar">${esc((me.nick || '?').slice(0, 1))}</div>
      <div style="flex:1">
        <div class="profile-nick">${esc(me.nick)}</div>
        <div class="profile-uid">UID ${esc(me.uid)} ${me.is_admin ? '· 管理员' : ''}</div>
        <div class="profile-balance">钱包余额 ${fmtPrice(me.balance)}（模拟充值）</div>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="topup()">充值</button>
      <button class="btn btn-ghost btn-sm" onclick="logout()">退出</button>
    </div>
    <div class="profile-menu">
      <div class="menu-row" onclick="showMyItems()"><div><div class="mr-title">我的发布</div><div class="mr-sub">编辑 / 上下架 / 删除</div></div>›</div>
      <div class="menu-row" onclick="showFavs()"><div><div class="mr-title">收藏夹</div><div class="mr-sub">收藏的商品</div></div>›</div>
      <div class="menu-row" onclick="showHistory()"><div><div class="mr-title">浏览历史</div><div class="mr-sub">最近看过</div></div>›</div>
      <div class="menu-row" onclick="changeNick()"><div><div class="mr-title">修改昵称</div><div class="mr-sub">30 天一次</div></div>›</div>
    </div>
    <div id="profileExtra"></div>`;
}
async function showMyItems() {
  await loadItems();
  const list = state.items.filter(i => i.seller && i.seller.uid === state.me.uid);
  document.getElementById('profileExtra').innerHTML =
    `<div class="f-title" style="margin:12px 14px 6px">我的发布 · <button class="chip" onclick="renderProfile()">收起</button></div>` +
    (list.length ? list.map(it => `<div class="list-item">
      <img src="${it.imgs ? esc(it.imgs[0]) : ''}" onerror="this.style.display='none'">
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.name)}</div>
        <div style="font-size:12px;color:#e54545;font-weight:700;margin-top:3px">${fmtPrice(it.price)}</div>
        <div style="display:flex;gap:6px;margin-top:6px">
          <button class="btn btn-ghost btn-sm" onclick="openDetail(${it.id})">详情</button>
          <button class="btn btn-ghost btn-sm" onclick="toggleItem(${it.id})">${it.status === 'on' ? '下架' : '上架'}</button>
          <button class="btn btn-danger btn-sm" onclick="removeItem(${it.id},'${esc(it.name)}')">删除</button>
        </div></div></div>`).join('')
    : '<div class="empty" style="padding:20px">还没有发布过物品</div>');
}
async function toggleItem(id) {
  try { await api(`/api/items/${id}/toggle`, { method: 'POST' }); showMyItems(); } catch (e) { toast(e.message); }
}
async function removeItem(id, name) {
  if (!confirm(`删除「${name}」？不可恢复`)) return;
  try { await api(`/api/items/${id}`, { method: 'DELETE' }); showMyItems(); renderHome(); toast('已删除'); }
  catch (e) { toast(e.message); }
}
async function showFavs() {
  const list = (await api('/api/favorites')).items;
  document.getElementById('profileExtra').innerHTML =
    `<div class="f-title" style="margin:12px 14px 6px">收藏夹 · <button class="chip" onclick="renderProfile()">收起</button></div>` +
    (list.length ? list.map(it => `<div class="list-item" onclick="openDetail(${it.id});renderProfile()">
      <img src="${it.imgs ? esc(it.imgs[0]) : ''}" onerror="this.style.display='none'">
      <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">${esc(it.name)}</div>
      <div style="font-size:12px;color:#e54545;font-weight:700;margin-top:3px">${fmtPrice(it.price)}</div></div></div>`).join('')
    : '<div class="empty" style="padding:20px">还没有收藏</div>');
}
async function showHistory() {
  const list = (await api('/api/history')).items;
  document.getElementById('profileExtra').innerHTML =
    `<div class="f-title" style="margin:12px 14px 6px">浏览历史 · <button class="chip" onclick="renderProfile()">收起</button></div>` +
    (list.length ? list.map(it => `<div class="list-item" onclick="openDetail(${it.id});renderProfile()">
      <img src="${it.imgs ? esc(it.imgs[0]) : ''}" onerror="this.style.display='none'">
      <div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">${esc(it.name)}</div>
      <div style="font-size:12px;color:#e54545;font-weight:700;margin-top:3px">${fmtPrice(it.price)}</div></div></div>`).join('')
    : '<div class="empty" style="padding:20px">还没有浏览记录</div>');
}
async function changeNick() {
  const nick = prompt('新昵称（1-12 字，30 天一次）');
  if (!nick) return;
  try { await api('/api/me/nick', { method: 'PATCH', body: JSON.stringify({ nick }) });
    toast('昵称已修改'); await loadMe(); renderProfile(); } catch (e) { toast(e.message); }
}
async function topup() {
  const amt = prompt('充值金额（模拟钱包）');
  if (!amt || +amt <= 0) return;
  try { await api('/api/wallet/topup', { method: 'POST', body: JSON.stringify({ amount: +amt }) });
    toast('充值成功'); await loadMe(); renderProfile(); } catch (e) { toast(e.message); }
}
async function viewSeller(userId) {
  closeDetail();
  const p = await api('/api/users/' + userId + '/profile');
  document.getElementById('detailBody').innerHTML = `
    <div class="profile-head" style="border-radius:8px 8px 0 0">
      <div class="avatar">${esc((p.nick || '?').slice(0, 1))}</div>
      <div><div class="profile-nick">${esc(p.nick)}</div>
        <div class="profile-uid">UID ${esc(p.uid)}</div></div></div>
    <div style="padding:14px">
      <div class="cread"><div><div class="cread-num">${p.credit_score}</div><div style="font-size:11px;color:#999">信用分</div></div>
        <div><div class="cread-num" style="color:#0f9d6e">${p.good_rate === null ? '—' : p.good_rate + '%'}</div><div style="font-size:11px;color:#999">好评率</div></div>
        <div><div class="cread-num" style="color:#f7b500">${p.review_count}</div><div style="font-size:11px;color:#999">评价数</div></div>
        <div><div class="cread-num" style="color:#1a73e8">${p.completed_deals}</div><div style="font-size:11px;color:#999">成交数</div></div>
      </div>
      <div style="font-size:12px;color:#666;margin-top:8px">在售商品 ${p.item_count} 件 · 信用分 = 评价均值 × 20（实时聚合）</div>
    </div>`;
  document.getElementById('detailMask').classList.add('show');
}

/* ── 举报 / 管理员 ── */
async function reportItem(id) {
  if (!state.me) return openLogin('举报需先登录');
  const reason = prompt('举报原因（如：描述不符 / 违禁品）');
  if (!reason) return;
  const detail = prompt('补充说明（可留空）') || '';
  try { await api('/api/reports', { method: 'POST', body: JSON.stringify({ target_type: 'item', target_id: id, reason, detail }) });
    toast('举报已提交，管理员将处理'); } catch (e) { toast(e.message); }
}
async function renderAdmin() {
  if (!state.me || !state.me.is_admin) { go('profile'); return; }
  const r = await api('/api/reports?status=all');
  document.getElementById('adminBox').innerHTML =
    `<div class="f-title" style="margin:14px">举报后台（${r.reports.length} 条）</div>` +
    r.reports.map(x => `<div class="order-card">
      <div style="display:flex;justify-content:space-between">
        <div style="font-size:13px;font-weight:600">${x.target_type === 'item' ? '商品' : '用户'} · ${esc(x.reason)}</div>
        <span class="status ${x.status === 'pending' ? 'st-pending_pay' : 'st-completed'}">${x.status === 'pending' ? '待处理' : x.status === 'handled' ? '已处理' : '已解决'}</span></div>
      <div style="font-size:12px;color:#666;margin-top:6px">${esc(x.detail || '无补充')} · 来自 ${esc(x.reporter_nick)} · ${fmtTime(x.created_at)}</div>
      ${x.status === 'pending' ? `<div class="order-actions">
        <button class="btn btn-primary btn-sm" onclick="handleReport(${x.id},'handled')">标记已处理</button>
        <button class="btn btn-ghost btn-sm" onclick="handleReport(${x.id},'resolved')">标记已解决</button></div>` : ''}
    </div>`).join('') || '<div class="empty">暂无举报</div>';
}
async function handleReport(id, status) {
  const note = prompt('处理说明') || '';
  try { await api(`/api/admin/reports/${id}`, { method: 'PATCH', body: JSON.stringify({ status, note }) });
    toast('已处理'); renderAdmin(); } catch (e) { toast(e.message); }
}

/* ── 启动 ── */
(async function init() {
  try { state.me = await api('/api/me'); } catch (e) { state.me = null; }
  document.getElementById('adminBtn').style.display = state.me && state.me.is_admin ? '' : 'none';
  await renderHome();
})();
