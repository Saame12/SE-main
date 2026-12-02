import { $, esc, money, api, field, select, modal, label, paymentLabel, customerOrderCard } from './client.js';
const normalize = value => String(value ?? '').toLocaleLowerCase('vi-VN').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').trim();
const displayStore = value => String(value ?? '').replace(/^V0 TECH\b/i, 'Pegasus');
const storeOptions = () => data.stores.map(s => [s.id, displayStore(s.name)]);

const route = location.pathname.replace(/\/$/, '') || '/';
const params = new URLSearchParams(location.search);
const page = $('#page');
const catalogUrl = '/tim-kiem';
const orderUrl = code => '/don-hang/' + encodeURIComponent(code);
const productUrl = id => '/san-pham/' + encodeURIComponent(id);
const cartKey = id => 'pegasus_cart_' + id;
const storeKey = 'pegasus_selected_store';
const savedStore = Number(localStorage.getItem(storeKey) || localStorage.getItem('v0_selected_store'));
let store = Number.isSafeInteger(savedStore) && savedStore > 0 ? savedStore : 1;
let user, data;
let cart = {};
let trackQuery = '';
const categoryNames = {VGA: 'Card đồ họa', SSD: 'Ổ cứng SSD', Mainboard: 'Bo mạch chủ'};
const categoryName = name => categoryNames[name] || name;
const specs = p => String(p.specs || '').split('·').map(s => s.trim()).filter(Boolean);
const image = p => '/' + (p?.image || 'IMG/placeholder.svg').replace(/^\/+/, '');
const currentStore = () => data?.stores.find(s => Number(s.id) === store);
const storeName = () => displayStore(currentStore()?.name);
const loginUrl = target => '/dang-nhap?next=' + encodeURIComponent(target);

function safeNext(value) {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/tai-khoan';
  const url = new URL(value, location.origin);
  return url.origin === location.origin && !/^\/(?:dang-nhap|dang-ky)(?:\/|$)/.test(url.pathname)
    ? url.pathname + url.search : '/tai-khoan';
}

function loadCart() {
  if (!user) return {};
  try {
    const stored = JSON.parse(localStorage.getItem(cartKey(user.id)) || '{}');
    return Object.fromEntries(Object.entries(stored || {}).filter(([key, quantity]) =>
      /^\d+$/.test(key) && Number.isInteger(quantity) && quantity > 0 && quantity <= 100));
  } catch {
    return {};
  }
}

function updateCount() {
  $('#cc').textContent = Object.values(cart).reduce((sum, qty) => sum + qty, 0);
  if (!$('#mc').hidden) renderMini();
}

function saveCart() {
  localStorage.setItem(cartKey(user.id), JSON.stringify(cart));
  updateCount();
}

function toast(message) {
  const node = $('#ts');
  node.textContent = message;
  node.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('on'), 4200);
}

function title(text) {
  document.title = text + ' | Pegasus';
}

function heading(text, sub = '', parent = '') {
  title(text);
  return `<nav class="breadcrumbs" aria-label="Đường dẫn"><a href="/">Trang chủ</a>${parent}<span aria-current="page">${esc(text)}</span></nav>
    <div class="page-heading"><h1>${esc(text)}</h1>${sub ? '<p>' + esc(sub) + '</p>' : ''}</div>`;
}

function empty(text, href = catalogUrl, link = 'Khám phá sản phẩm') {
  return `<div class="empty-state"><p>${esc(text)}</p><a class="btn-secondary" href="${esc(href)}">${esc(link)}</a></div>`;
}

async function loadCatalog() {
  const current = await api('/catalog?store=' + store);
  if (current.stores.length && !current.stores.some(s => Number(s.id) === store)) {
    store = Number(current.stores[0].id);
    data = await api('/catalog?store=' + store);
  } else {
    data = current;
  }
}

function changeStore(value) {
  localStorage.setItem(storeKey, value);
  location.reload();
}

const categoryUrl = category => catalogUrl + '?' + new URLSearchParams({category});
function matchesSearch(p, query) {
  const search = normalize([p.name, p.sku, p.brand, p.category, categoryName(p.category)].join(' '));
  return normalize(query).split(/\s+/).every(term => search.includes(term));
}

function stockLabel(p) {
  const available = Number(p.quantity);
  const message = available > 0 ? 'Còn ' + available
    : Number(p.on_hand) > 0 ? 'Tạm hết hàng · tồn đang giữ hoặc bị khóa' : 'Hết hàng';
  return `<span class="stock-label ${available > 0 ? '' : 'sold-out'}">● ${message}</span>`;
}

function productCard(p) {

  const teaserSpecs = specs(p).slice(0, 2);
  const url = productUrl(p.id);

  return `
    <article class="card">
      <a class="im" href="${url}" aria-label="Xem chi tiết ${esc(p.name)}">
        <span class="cat-badge">${esc(p.category)}</span>
        <img src="${esc(image(p))}" alt="${esc(p.name)}" loading="lazy">
      </a>
      <div class="bd">
        <div class="brand-meta">
          <span class="brand-name-tag">${esc(p.brand)}</span>
          ${stockLabel(p)}
        </div>
        <a class="view" href="${url}">${esc(p.name)}</a>

        <ul class="specs-teaser">
          ${teaserSpecs.map(s => `<li>${esc(s)}</li>`).join("")}
        </ul>

        <div class="price-block">
          <div class="price">${money(p.price)}</div>
        </div>
        <button class="add" type="button" data-action="add" data-id="${p.id}" ${p.quantity > 0 ? "" : "disabled"}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path></svg>
          <span>Thêm vào giỏ</span>
        </button>
      </div>
    </article>
  `;
}

function home() {
  page.hidden = true;
  $('#shop').hidden = false;
  $('#g').innerHTML = data.products.slice(0, 4).map(productCard).join('') || empty('Danh mục đang trống.');
}

function optionList(values, selected) {
  return values.map(([value, key]) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(key)}</option>`).join('');
}

function results() {
  const query = (params.get('q') || '').trim().slice(0, 120);
  const category = params.get('category') || '';
  const brand = params.get('brand') || '';
  const sorted = params.get('sort') || '';
  const min = (params.get('min') || '').trim();
  const max = (params.get('max') || '').trim();
  const lower = min === '' ? 0 : Number(min);
  const upper = max === '' ? Infinity : Number(max);
  const validRange = lower >= 0 && upper >= lower;
  const listed = validRange ? data.products.filter(p => {
    return (!category || p.category === category) && (!brand || p.brand === brand) &&
      p.price >= lower && p.price <= upper && matchesSearch(p, query);
  }) : [];
  if (sorted === 'asc') listed.sort((a, b) => a.price - b.price);
  if (sorted === 'desc') listed.sort((a, b) => b.price - a.price);
  const headline = query ? 'Kết quả cho “' + query + '”' : categoryName(category) || 'Tất cả sản phẩm';
  const resetParams = new URLSearchParams();
  if (query) resetParams.set('q', query);
  if (category) resetParams.set('category', category);
  const reset = resetParams.size ? catalogUrl + '?' + resetParams : catalogUrl;
  page.classList.add('listing-page');
  title(headline);
  const chips = [['', 'Tất cả'], ...data.categories.map(c => [c.name, categoryName(c.name)])];
  page.innerHTML = `<nav class="pd-crumb" aria-label="Đường dẫn"><a href="/">Trang chủ</a><span>/</span><b>${query ? 'Tìm kiếm' : esc(headline)}</b></nav>
    <div class="list-head">
      <div class="list-heading-row">
        <span class="sub-heading">${query ? 'TÌM KIẾM SẢN PHẨM' : 'DANH MỤC LINH KIỆN'}</span>
        <div class="list-branch">${select('listing-store', 'Cửa hàng giao hàng', storeOptions(), store)}</div>
      </div>
      <h1 class="section-title">${esc(headline)}</h1><p>${listed.length} sản phẩm · ${esc(storeName())}</p>
    </div>
    <div class="filter-toolbar">${chips.map(([name, label]) => {
      const url = new URL(catalogUrl, location.origin);
      if (query) url.searchParams.set('q', query);
      if (name) url.searchParams.set('category', name);
      return `<a class="chip" aria-pressed="${name === category}" href="${esc(url.pathname + url.search)}">${esc(label)}</a>`;
    }).join('')}</div>
    <div class="results-layout">
      <form class="surface filters-panel" id="results-filters" action="/tim-kiem" method="get">
        <h2>Bộ lọc</h2>${query ? `<input type="hidden" name="q" value="${esc(query)}">` : ''}
        ${category ? `<input type="hidden" name="category" value="${esc(category)}">` : ''}
        <label class="fl">Thương hiệu<select name="brand">${optionList([['', 'Tất cả'], ...data.brands.map(b => [b.name, b.name])], brand)}</select></label>
        <div class="price-fields"><label class="fl">Giá từ (₫)<input type="number" name="min" min="0" value="${esc(min)}"></label>
        <label class="fl">Giá đến (₫)<input type="number" name="max" min="0" value="${esc(max)}"></label></div>
        <button class="btn-primary" type="submit">Áp dụng bộ lọc</button><a class="text-link" href="${esc(reset)}">Xóa bộ lọc</a>
      </form>
      <section aria-label="Kết quả sản phẩm"><div class="results-toolbar"><label class="fl">Sắp xếp
        <select name="sort" form="results-filters" id="sort-products">${optionList([['', 'Mặc định'], ['asc','Giá thấp đến cao'], ['desc','Giá cao đến thấp']], sorted)}</select></label></div>
        ${validRange ? '' : '<p class="err">Khoảng giá không hợp lệ.</p>'}
        <div class="products-grid search-results">${listed.map(productCard).join('') || empty('Không tìm thấy sản phẩm phù hợp.', reset, 'Xóa bộ lọc')}</div>
      </section>
    </div>`;
  $('[name=listing-store]').onchange = event => changeStore(event.target.value);
  $('#sort-products').onchange = () => $('#results-filters').requestSubmit();
}

function product(id) {
  const p = data.products.find(x => String(x.id) === id);
  if (!p) { page.innerHTML = heading('Sản phẩm không khả dụng') + empty('Sản phẩm hiện không có tại cửa hàng đã chọn.'); return; }

  page.classList.add('product-page');
  title(p.name);
  const rest = data.products.filter(item => item.id !== p.id);
  const related = rest.sort((a, b) => Number(b.category === p.category) - Number(a.category === p.category)).slice(0, 4);
  // Dùng lại 4 cam kết đang có ở trang chủ
  const perks = [...document.querySelectorAll("#shop .trust-item")].map(e => e.outerHTML).join("");

  const el = page;
  el.innerHTML = `
    <nav class="pd-crumb" aria-label="Đường dẫn">
      <a href="/">Trang chủ</a><span>/</span>
      <a href="${esc(categoryUrl(p.category))}">${esc(p.category)}</a><span>/</span>
      <b>${esc(p.name)}</b>
    </nav>
    <button class="btn-secondary pd-back" id="pd-back">← Quay lại danh sách</button>

    <div class="pd-main">
      <div class="modal-img-col pd-gallery">
        <img src="${esc(image(p))}" alt="${esc(p.name)}">
      </div>

      <div class="pd-info">
        <div class="brand-meta">
          <span class="brand-name-tag">${esc(p.category)} · ${esc(p.brand)}</span>
          ${stockLabel(p)}
        </div>
        <h1 class="pd-title">${esc(p.name)}</h1>

        <div class="pd-price">
          <div class="price">${money(p.price)}</div>
        </div>

        <div class="store-field">
          ${select('detail-store', 'Kiểm tra tại cửa hàng', storeOptions(), store)}
        </div>
        <div class="pd-qty">
          <span>Số lượng</span>
          <button class="qty-btn" id="pd-minus" aria-label="Giảm số lượng">−</button>
          <output id="pd-n" aria-live="polite">1</output>
          <button class="qty-btn" id="pd-plus" aria-label="Tăng số lượng">+</button>
        </div>

        <div class="pd-actions">
          <button class="btn-secondary" id="pd-add">Thêm vào giỏ hàng</button>
          <button class="btn-primary" id="pd-buy">Mua ngay</button>
        </div>

        <div class="pd-specs">
          <h2>Thông số kỹ thuật</h2>
          <ul class="modal-specs-list">
            ${specs(p).map(s => `
              <li>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                <span>${esc(s)}</span>
              </li>
            `).join("")}
          </ul>
        </div>
      </div>
    </div>

    <div class="pd-section pd-perks">${perks}</div>

    <div class="pd-section">
      <h2 class="section-title">Sản phẩm khác</h2>
      <div class="products-grid">${related.map(productCard).join("")}</div>
    </div>
  `;

  const stockLimit = Math.min(Number(p.quantity), 100);
  let qty = 0;
  const setQty = n => {
    const available = Math.max(0, stockLimit - (cart[id] || 0));
    qty = available ? Math.min(available, Math.max(1, n)) : 0;
    $('#pd-n').textContent = qty;
    $('#pd-minus').disabled = qty <= 1;
    $('#pd-plus').disabled = qty >= available;
    $('#pd-add').disabled = $('#pd-buy').disabled = qty === 0;
  };
  setQty(1);
  $('#pd-minus').onclick = () => setQty(qty - 1);
  $('#pd-plus').onclick = () => setQty(qty + 1);
  $('#pd-add').onclick = () => {
    if (addProduct(id, qty)) setQty(qty);
  };
  $('#pd-buy').onclick = () => { if (addProduct(id, qty, '/gio-hang')) location.assign('/gio-hang'); };
  $('#pd-back').onclick = () => {
    const previous = new URL(document.referrer || '/', location.origin);
    location.assign(previous.origin === location.origin && previous.pathname === catalogUrl
      ? previous.pathname + previous.search : categoryUrl(p.category));
  };
  $('[name=detail-store]').onchange = event => changeStore(event.target.value);
  window.scrollTo({ top: 0, behavior: "instant" });
}

function addProduct(id, quantity = 1, next = route + location.search) {
  const p = data.products.find(p => String(p.id) === id);
  if (!p || !Number.isInteger(quantity) || quantity < 1 || (cart[id] || 0) + quantity > Math.min(Number(p.quantity), 100)) {
    toast('Số lượng vượt tồn kho tại cửa hàng.');
    return false;
  }
  if (!user) {
    sessionStorage.setItem('pegasus_pending_product', JSON.stringify({id, quantity, store}));
    location.assign(loginUrl(next));
    return false;
  }
  cart[id] = (cart[id] || 0) + quantity;
  saveCart();
  toast('Đã thêm ' + p.name + ' vào giỏ hàng.');
  return true;
}

const onlinePromos = () => data.promotions.filter(p => !p.channel || ['all', 'online'].includes(p.channel));
const promoKey = () => 'pegasus_promo_' + user.id + '_' + store;
const cartLines = () => Object.entries(cart).map(([id, quantity]) => ({
  id, quantity, product: data.products.find(p => String(p.id) === id)
}));

function cartTotals(lines) {
  const subtotal = lines.reduce((sum, line) => sum + Number(line.product?.price || 0) * line.quantity, 0);
  const promo = onlinePromos().find(p => p.code === sessionStorage.getItem(promoKey()));
  const discount = promo && subtotal >= promo.min_total
    ? Math.min(Math.floor(subtotal * promo.percent / 100), promo.max_discount) : 0;
  const shortage = lines.some(line => line.quantity > Number(line.product?.quantity || 0));
  return {subtotal, promo, discount, shortage, total: subtotal - discount};
}

function steps(active) {
  return `<ol class="purchase-steps" aria-label="Các bước đặt hàng">
    <li ${active === 1 ? 'aria-current="step"' : ''}><a href="/gio-hang">Giỏ hàng</a></li>
    <li ${active === 2 ? 'aria-current="step"' : ''}>Thanh toán</li>
    <li ${active === 3 ? 'aria-current="step"' : ''}>Xác nhận đơn</li>
  </ol>`;
}

function summary(lines, totals) {
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const promotions = totals.promotions ?? (totals.promo ? [{code:totals.promo.code,amount:totals.discount}] : []);
  return `<div class="summary-row"><span>Tạm tính (${count} sản phẩm)</span><strong>${money(totals.subtotal)}</strong></div>
    ${promotions.map(item=>`<div class="summary-row discount"><span>Ưu đãi · ${esc(item.code)}</span><strong>−${money(item.amount)}</strong></div>`).join('')}
    <div class="total-row"><span>Tổng dự kiến</span><strong>${money(totals.total)}</strong></div>
    <p class="summary-note">Hệ thống kiểm tra tồn kho, giá và tính các ưu đãi đủ điều kiện khi đặt hàng.</p>`;
}

function applyPromo(rawCode, subtotal) {
  const code = rawCode.trim().toUpperCase();
  const promo = onlinePromos().find(p => p.code === code);
  if (!promo) throw Error('Mã ưu đãi không áp dụng tại cửa hàng này.');
  if (subtotal < promo.min_total) throw Error('Đơn hàng cần đạt ' + money(promo.min_total) + ' để dùng mã này.');
  sessionStorage.setItem(promoKey(), code);
}

function renderCart(focusAction, focusId) {
  const header = heading('Giỏ hàng') + steps(1);
  const lines = cartLines();
  if (!user || !lines.length) {
    page.innerHTML = header + (user ? empty('Giỏ hàng đang trống.') : empty('Đăng nhập để xem giỏ hàng của bạn.', loginUrl(route + location.search), 'Đăng nhập'));
    return;
  }
  const requestedCode = new URLSearchParams(location.search).get('voucher');
  let promoError = '';
  if (requestedCode !== null) {
    try { applyPromo(requestedCode, cartTotals(lines).subtotal); } catch (error) { promoError = error.message; }
    history.replaceState(null, '', '/gio-hang');
  }
  const totals = cartTotals(lines);
  page.innerHTML = header + `<div class="cart-layout"><section class="cart-panel cart-lines">
    <div class="cart-branch">${select('cart-store', 'Cửa hàng xử lý đơn', storeOptions(), store)}<p class="summary-note">${esc(currentStore()?.address)}</p></div>
    ${lines.map(({id, quantity, product: p}) => {
      const available = Number(p?.quantity || 0);
      return `<article class="cart-row"><img src="${esc(image(p))}" alt="">
        <div><h2>${p ? `<a href="${productUrl(id)}">${esc(p.name)}</a>` : 'Sản phẩm không khả dụng'}</h2>
        <p class="summary-note">${p ? money(p.price) + ' / sản phẩm' : ''}</p>
        <p class="stock-label ${quantity > available ? 'sold-out' : ''}">Còn ${available} tại cửa hàng</p></div>
        <div class="cart-controls"><div class="quantity-controls">
          <button class="qty-btn" type="button" data-action="minus" data-id="${id}" aria-label="Giảm số lượng">−</button>
          <span>${quantity}</span><button class="qty-btn" type="button" data-action="add-cart" data-id="${id}" aria-label="Tăng số lượng" ${quantity >= Math.min(available, 100) ? 'disabled' : ''}>+</button>
        </div><button class="text-link" type="button" data-action="remove" data-id="${id}">Xóa</button></div>
        <strong class="line-total">${p ? money(p.price * quantity) : '—'}</strong></article>`;
    }).join('')}
    <a class="text-link" href="${catalogUrl}">Tiếp tục mua sắm</a>
    </section><aside class="cart-panel cart-side order-summary"><h2>Tóm tắt đơn hàng</h2>
      <form id="voucher-form"><label class="fl" for="pc">Mã ưu đãi</label><div class="promo-input-row"><input id="pc" name="voucher" maxlength="40" required value="${esc(totals.promo?.code || '')}" placeholder="Nhập mã"><button type="submit">Áp dụng</button></div>
      <p id="voucher-error" class="err" role="alert">${esc(promoError)}</p></form>
      <div class="summary-links"><a class="text-link" href="/uu-dai">Xem ưu đãi</a>${totals.promo ? '<button class="text-link" type="button" data-action="remove-promo">Gỡ mã</button>' : ''}</div>
      ${totals.promo && !totals.discount ? '<p class="err">Giỏ hàng chưa đạt giá trị tối thiểu của mã.</p>' : ''}
      ${summary(lines, totals)}
      ${totals.shortage ? '<p class="err">Đổi cửa hàng hoặc giảm số lượng để tiếp tục.</p><button class="btn-primary full" disabled>Tiến hành thanh toán</button>' : '<a class="btn-primary full" href="/thanh-toan">Tiến hành thanh toán</a>'}
    </aside></div>`;
  $('[name=cart-store]').onchange = event => changeStore(event.target.value);
  $('#voucher-form').onsubmit = event => {
    event.preventDefault();
    try {
      applyPromo($('#pc').value, totals.subtotal);
      renderCart();
      $('#pc').focus();
    } catch (error) { $('#voucher-error').textContent = error.message; }
  };
  if (focusAction && focusId) {
    const button = page.querySelector('[data-action="' + focusAction + '"][data-id="' + focusId + '"]:not(:disabled)');
    (button || $('[name=cart-store]'))?.focus();
  }
}

const paymentOptions = [
  {id: 'cash', method: 'cash', icon: '💵', name: 'Thanh toán khi nhận hàng (COD)', description: 'Trả tiền mặt khi nhận hàng.', note: 'Thanh toán khi nhận hàng hoặc khi đến cửa hàng lấy hàng.'},
  {id: 'bank_transfer', method: 'bank_transfer', icon: '🏦', name: 'Chuyển khoản ngân hàng', description: 'Mô phỏng chuyển khoản qua mã QR.', note: 'Màn hình thử nghiệm hiển thị mã đơn làm nội dung chuyển khoản.'},
  {id: 'card', method: 'card', icon: '💳', name: 'Thẻ Visa / Mastercard', description: 'Thanh toán bằng thẻ mẫu.', note: 'Dùng thẻ mẫu để thử quy trình thanh toán.'},
  {id: 'vnpay', method: 'bank_transfer', icon: '📲', name: 'VNPAY-QR', description: 'Mô phỏng thanh toán bằng mã QR.', note: 'Mã QR mẫu hiển thị sau khi đặt đơn.'},
  {id: 'momo', method: 'bank_transfer', icon: '👛', name: 'Ví MoMo', description: 'Mô phỏng thanh toán bằng ví điện tử.', note: 'Yêu cầu thanh toán ví mẫu hiển thị sau khi đặt đơn.'}
];
const paymentChoiceKey = 'pegasus_payment_choice';
const demoCardKey = () => 'pegasus_demo_card_' + user.id;
const demoCardNumber = '4242424242424242';
const bankQrPreview = '<figure class="bank-qr-preview"><img class="pay-qr" src="/IMG/qr-bank.png" alt="Mã QR chuyển khoản ngân hàng"><figcaption>Ảnh minh họa. Vui lòng không chuyển tiền trong lúc thử nghiệm.</figcaption></figure>';
const orderPaymentKey = code => 'pegasus_order_payment_' + user.id + '_' + code;
const optionForOrder = order => paymentOptions.find(option =>
  option.id === sessionStorage.getItem(orderPaymentKey(order.code)) && option.method === order.payment_method);

function checkout() {
  const header = heading('Thanh toán', '', ' <a href="/gio-hang">Giỏ hàng</a> ') + steps(2);
  if (!user) {
    location.replace(loginUrl('/thanh-toan'));
    return;
  }
  const lines = cartLines();
  if (!lines.length) {
    page.innerHTML = header + empty('Thêm sản phẩm vào giỏ hàng trước khi thanh toán.');
    return;
  }
  page.innerHTML = header + `<div class="cart-layout">
    <form id="checkout-form" class="cart-panel checkout-form">
      <h2>Thông tin nhận hàng</h2>
      ${select('store_id', 'Cửa hàng xử lý đơn', storeOptions(), store)}
      <p class="summary-note" id="checkout-address"></p>
      <div class="form-columns"><label class="fl">Họ tên người nhận<input name="customer_name" autocomplete="shipping name" required maxlength="120" value="${esc(user.name)}"></label>
      <label class="fl">Số điện thoại<input type="tel" name="phone" autocomplete="shipping tel" required maxlength="20" value="${esc(user.phone)}"></label></div>
      ${select('fulfillment', 'Hình thức nhận', [['pickup','Nhận tại cửa hàng'],['delivery','Giao tận nơi']], 'pickup')}
      <label class="fl" id="shipping-address" hidden>Địa chỉ giao hàng<input name="address" autocomplete="shipping street-address" maxlength="255" value="${esc(user.address)}"></label>
      <fieldset class="payment-options pay-section"><legend class="pay-title">Phương thức thanh toán</legend>
      <div class="pay-list">${paymentOptions.filter(option => data.paymentMethods.includes(option.method)).map(option => `
        <label class="pay-opt"><input type="radio" name="payment_method" value="${option.id}" required>
          <span class="pay-ico" aria-hidden="true">${option.icon}</span>
          <span class="pay-info"><b>${option.name}</b><small>${option.description}</small></span></label>`).join('')}</div>
      <div class="pay-note" id="pn"></div>
      <div id="checkout-bank-qr" hidden>${bankQrPreview}</div>
      <div class="card-form" id="demo-card-form" hidden>
        <p class="card-form-title">Thông tin thẻ Visa / Mastercard</p>
        <div class="card-field"><label for="cardNumber">Số thẻ mẫu</label><input id="cardNumber" type="text" inputmode="numeric" maxlength="19" autocomplete="off" placeholder="4242 4242 4242 4242" aria-describedby="demo-card-hint"></div>
        <p class="card-form-hint" id="demo-card-hint">Nhập 4242 4242 4242 4242 hoặc chọn “Dùng thẻ mẫu”.</p>
        <div class="card-field"><label for="cardName">Tên chủ thẻ mẫu</label><input id="cardName" readonly></div>
        <div class="card-row">
          <div class="card-field"><label for="cardExpiry">Ngày hết hạn</label><input id="cardExpiry" readonly placeholder="MM/YY"></div>
          <div class="card-field"><label for="cardCVV">CVV mẫu</label><input id="cardCVV" type="password" readonly></div>
        </div>
        <button class="btn-secondary" id="use-demo-card" type="button">Dùng thẻ mẫu</button>
        <label class="card-save"><input id="cardSave" type="checkbox"> Lưu lựa chọn thẻ mẫu cho lần sau</label>
      </div></fieldset>
    </form><aside class="cart-panel cart-side order-summary"><h2>Tóm tắt đơn hàng</h2><div id="checkout-summary"></div>
      <a class="text-link" href="/gio-hang">Chỉnh sửa giỏ hàng</a><p id="checkout-error" class="err" role="alert"></p>
      <button class="btn-primary full" id="place-order" type="submit" form="checkout-form">Đặt hàng</button></aside></div>`;
  const form = $('#checkout-form');
  const submit = $('#place-order');
  let busy = false;
  let quote = null;
  let quoteRequest = 0;
  const paymentRadios = [...form.querySelectorAll('[name=payment_method]')];
  const savedPayment = localStorage.getItem(paymentChoiceKey);
  const initialPayment = paymentRadios.find(radio => radio.value === savedPayment) || paymentRadios[0];
  if (initialPayment) initialPayment.checked = true;
  const selectedPayment = () => paymentOptions.find(option => option.id === form.elements.payment_method?.value);
  const cardNumber = $('#cardNumber');
  const cardDigits = () => cardNumber.value.replace(/\D/g, '').slice(0, 16);
  const refreshDemoCard = () => {
    const valid = cardDigits() === demoCardNumber;
    $('#cardName').value = valid ? 'PEGASUS DEMO' : '';
    $('#cardExpiry').value = valid ? '12/40' : '';
    $('#cardCVV').value = valid ? '123' : '';
  };
  const useDemoCard = () => {
    cardNumber.value = '4242 4242 4242 4242';
    refreshDemoCard();
  };
  const refreshPayment = () => {
    const option = selectedPayment();
    for (const radio of paymentRadios) radio.closest('.pay-opt').classList.toggle('on', radio.checked);
    $('#pn').textContent = option?.note || 'Cửa hàng chưa có phương thức thanh toán khả dụng.';
    $('#checkout-bank-qr').hidden = option?.id !== 'bank_transfer';
    $('#demo-card-form').hidden = option?.id !== 'card';
  };
  if (localStorage.getItem(demoCardKey()) === '1') {
    $('#cardSave').checked = true;
    useDemoCard();
  }
  $('#use-demo-card').onclick = () => {
    useDemoCard();
    if (quote) $('#checkout-error').textContent = '';
  };
  cardNumber.oninput = () => {
    const digits = cardDigits();
    if (cardNumber.value !== digits && cardNumber.value !== '4242 4242 4242 4242') cardNumber.value = digits;
    refreshDemoCard();
    if (digits === demoCardNumber && quote) $('#checkout-error').textContent = '';
  };
  for (const radio of paymentRadios) radio.onchange = () => {
    localStorage.setItem(paymentChoiceKey, radio.value);
    refreshPayment();
    if (quote) $('#checkout-error').textContent = '';
    submit.disabled = busy || !quote || !selectedPayment();
  };
  refreshPayment();
  async function updateSummary() {
    const version = ++quoteRequest;
    quote = null;
    submit.disabled = true;
    const current = cartLines();
    const totals = cartTotals(current);
    $('#checkout-address').textContent = currentStore()?.address || '';
    const items = `<ul class="checkout-items">${current.map(({quantity, product: p}) =>
      `<li><span>${esc(p?.name || 'Sản phẩm không khả dụng')}</span><strong>×${quantity}</strong></li>`).join('')}</ul>`;
    $('#checkout-summary').innerHTML = items;
    if (totals.shortage) {
      $('#checkout-error').textContent = 'Cửa hàng này không đủ hàng. Hãy chọn cửa hàng khác hoặc chỉnh sửa giỏ hàng.';
      return;
    }
    $('#checkout-error').textContent = 'Đang tính giá và ưu đãi…';
    try {
      const result = await api('/orders/quote','POST',{
        store_id:store,promo_code:sessionStorage.getItem(promoKey()) || '',
        items:current.map(({id,quantity})=>({product_id:Number(id),quantity}))
      });
      if (version!==quoteRequest) return;
      quote = result;
      $('#checkout-summary').innerHTML = items + summary(current, quote);
      $('#checkout-error').textContent = '';
      submit.disabled = busy || !selectedPayment();
    } catch (error) {
      if (version===quoteRequest) $('#checkout-error').textContent = error.message;
    }
  }
  function selectFulfillment() {
    const delivery = form.elements.fulfillment.value === 'delivery';
    $('#shipping-address').hidden = !delivery;
    form.elements.address.required = delivery;
  }
  form.elements.fulfillment.onchange = selectFulfillment;
  selectFulfillment();
  updateSummary();
  async function selectBranch(nextStore) {
    ++quoteRequest;
    quote = null;
    const previous = store;
    busy = true;
    submit.disabled = true;
    form.elements.store_id.disabled = true;
    try {
      data = await api('/catalog?store=' + Number(nextStore));
      store = Number(nextStore);
      localStorage.setItem(storeKey, store);
    } catch (error) {
      store = previous;
      toast(error.message);
    } finally {
      busy = false;
      form.elements.store_id.value = store;
      form.elements.store_id.disabled = false;
      updateSummary();
    }
  }
  form.elements.store_id.onchange = event => { if (!busy) void selectBranch(event.target.value); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || submit.disabled || !quote) return;
    const payload = Object.fromEntries(new FormData(form));
    const payment = selectedPayment();
    if (!payment) return;
    if (payment.id === 'card' && cardDigits() !== demoCardNumber) {
      $('#checkout-error').textContent = 'Nhập số thẻ mẫu 4242 4242 4242 4242 để tiếp tục.';
      cardNumber.focus();
      return;
    }
    submit.disabled = true;
    busy = true;
    form.elements.store_id.disabled = true;
    try {
      const current = cartLines();
      const result = await api('/orders', 'POST', {
        ...payload, payment_method: payment.method, store_id: store, expected_customer_id: user.id, expected_total:quote.total, promo_code:sessionStorage.getItem(promoKey()) || '',
        items: current.map(({id, quantity}) => ({product_id: Number(id), quantity}))
      });
      cart = {};
      saveCart();
      sessionStorage.removeItem(promoKey());
      sessionStorage.setItem(orderPaymentKey(result.code), payment.id);
      if (payment.id === 'card') {
        if ($('#cardSave').checked) localStorage.setItem(demoCardKey(), '1');
        else localStorage.removeItem(demoCardKey());
      }
      const base = payment.method === 'cash' ? '/dat-hang/' : '/thanh-toan/';
      location.replace(base + encodeURIComponent(result.code));
    } catch (error) {
      busy = false;
      form.elements.store_id.disabled = false;
      $('#checkout-error').textContent = error.message;
      if (error.status===409) {
        await updateSummary();
        if (quote) $('#checkout-error').textContent = error.message;
      }
      else submit.disabled = false;
    }
  };
}

let orderCache = [];
const loadOrders = async () => {
  orderCache = (await api('/orders')).map(order => ({...order, store_name: displayStore(order.store_name)}));
  return orderCache;
};
const authTarget = () => route + location.search;
const requireAccount = () => {
  if (user) return true;
  location.replace(loginUrl(authTarget()));
  return false;
};

function authentication(register) {
  const next = safeNext(params.get('next'));
  if (user) {
    location.replace(next);
    return;
  }
  const swap = (register ? '/dang-nhap' : '/dang-ky') + '?next=' + encodeURIComponent(next);
  const authField = (name, label, type = 'text', options = '') => field(name, label, '', type, options).replace('live-field', 'fl');
  title(register ? 'Đăng ký thành viên' : 'Đăng nhập tài khoản');
  page.innerHTML = `<div class="acard"><h1>${register ? 'Đăng ký thành viên' : 'Đăng nhập tài khoản'}</h1>
    <p class="summary-note">${register ? 'Tạo tài khoản để theo dõi đơn hàng và nhận ưu đãi tích điểm.' : 'Chào mừng bạn quay lại hệ thống Pegasus Company.'}</p>
    <form id="customer-auth">
      ${register ? authField('name', 'Họ và tên', 'text', 'autocomplete="name" maxlength="120"') : ''}
      ${authField('email', 'Email', 'email', 'autocomplete="username" maxlength="160"')}
      ${register ? authField('phone', 'Số điện thoại', 'tel', 'autocomplete="tel" maxlength="20"') : ''}
      ${authField('password', 'Mật khẩu', 'password', register ? 'autocomplete="new-password" minlength="8"' : 'autocomplete="current-password"')}
      ${register ? authField('confirm_password', 'Xác nhận mật khẩu', 'password', 'autocomplete="new-password"') : ''}
      <p class="err" role="alert"></p><button class="btn-primary" type="submit">${register ? 'Đăng ký' : 'Đăng nhập'}</button>
    </form><p class="account-switch">${register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}
      <a class="text-link" href="${esc(swap)}">${register ? 'Đăng nhập' : 'Tạo tài khoản'}</a></p><a class="btn-secondary full" href="/">Quay lại cửa hàng</a></div>`;
  $('#customer-auth').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('button');
    const values = Object.fromEntries(new FormData(form));
    submit.disabled = true;
    try {
      if (register && values.password !== values.confirm_password) throw Error('Mật khẩu xác nhận không trùng khớp.');
      await api('/auth/' + (register ? 'register' : 'login'), 'POST', values);
      location.replace(next);
    } catch (error) {
      $('.err', form).textContent = error.message;
      submit.disabled = false;
    }
  };
}

async function account() {
  if (!requireAccount()) return;
  const password = route === '/tai-khoan/mat-khau';
  const orders = route === '/tai-khoan/don-hang';
  if (orders) await loadOrders();
  const tab = (url, name) => `<a class="chip" href="${url}" ${url === route ? 'aria-current="page"' : ''}>${name}</a>`;
  const optional = (name, label, value, type) => field(name, label, value, type).replace(' required', '');
  const passwordForm = `<form id="account-form">
    ${field('current_password','Mật khẩu hiện tại','','password','autocomplete="current-password"')}
    ${field('new_password','Mật khẩu mới','','password','minlength="8" autocomplete="new-password"')}
    ${field('confirm_password','Xác nhận mật khẩu mới','','password','autocomplete="new-password"')}
    <p class="err" role="alert"></p><button class="btn-primary" type="submit">Đổi mật khẩu</button></form>`;
  const profileForm = `<p class="summary-note">Hạng thành viên ${esc(user.tier)} · Chi tiêu tích lũy ${money(user.spend)}${user.next_tier ? ` · Hạng ${esc(user.next_tier.name)} từ ${money(user.next_tier.threshold)}` : ""}</p>
    <form id="account-form">${field('name','Họ và tên',user.name)}${field('email','Email',user.email,'email')}
      ${field('phone','Số điện thoại',user.phone,'tel')}${optional('address','Địa chỉ giao hàng mặc định',user.address)}
      ${optional('dob','Ngày sinh',user.dob || '','date')}
      ${select('gender','Giới tính',[['','Chưa cung cấp'],['male','Nam'],['female','Nữ'],['other','Khác']],user.gender)}
      ${optional('occupation','Nghề nghiệp',user.occupation)}
      ${optional('school','Tên trường (học sinh hoặc sinh viên)',user.school)}
      <small class="summary-note">Một số ưu đãi có điều kiện về hồ sơ. Ngày sinh, giới tính và nghề nghiệp là thông tin tùy chọn.</small>
      <p class="err" role="alert"></p><button class="btn-primary" type="submit">Lưu hồ sơ</button>
    </form>`;
  const history = orderCache.map(o => `<article class="order-list-row"><div><a class="text-link" href="${orderUrl(o.code)}">${esc(o.code)}</a><p class="summary-note">${esc(o.store_name)} · ${esc(label(o.status))}</p></div><strong>${money(o.total)}</strong><a class="btn-secondary" href="${orderUrl(o.code)}">Xem đơn hàng</a></article>`).join('');
  page.innerHTML = heading(orders ? 'Lịch sử mua hàng' : password ? 'Đổi mật khẩu' : 'Tài khoản của bạn', user.name) + `
    <div class="acct-layout"><nav class="acct-side acct-nav" aria-label="Tài khoản">
      ${tab('/tai-khoan', 'Hồ sơ')}${tab('/tai-khoan/don-hang', 'Đơn hàng')}${tab('/tai-khoan/mat-khau', 'Đổi mật khẩu')}
      <button class="text-link" type="button" data-action="logout">Đăng xuất</button></nav>
      <section class="surface acct-main account-content">${orders ? history || empty('Bạn chưa có đơn hàng.') : password ? passwordForm : profileForm}</section>
    </div>`;
  const form = $('#account-form');
  if (!form) return;
  form.onsubmit = async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const submit = $('button', form);
    submit.disabled = true;
    try {
      if (password) {
        if (values.new_password !== values.confirm_password) throw Error('Mật khẩu xác nhận không trùng khớp.');
        await api('/me/password', 'POST', values);
        form.reset();
      } else {
        await api('/me', 'PUT', values);
      }
      $('.err', form).textContent = '';
      toast(password ? 'Đã đổi mật khẩu.' : 'Đã lưu hồ sơ.');
    } catch (error) { $('.err', form).textContent = error.message; }
    finally { submit.disabled = false; }
  };
}

const awaitingPayment = order => order.payment_method !== 'cash' && order.status === 'pending' && ['unpaid','failed'].includes(order.payment_status);

async function findOrder(code) {
  const list = await loadOrders();
  return list.find(order => order.code.toUpperCase() === code.toUpperCase());
}

function unavailableOrder() {
  page.innerHTML = heading('Không tìm thấy đơn hàng') + empty('Đơn hàng này không có trong tài khoản của bạn.', '/tai-khoan/don-hang', 'Xem lịch sử mua hàng');
}

async function orderPage(code) {
  if (!requireAccount()) return;
  const order = await findOrder(code);
  if (!order) return unavailableOrder();
  page.innerHTML = heading('Đơn hàng ' + order.code, '', ' <a href="/tai-khoan/don-hang">Đơn hàng của tôi</a> ') +
    `<div class="surface order-page">${customerOrderCard(order)}</div>`;
}

async function paymentPage(code) {
  if (!requireAccount()) return;
  const order = await findOrder(code);
  if (!order) return unavailableOrder();
  if (!awaitingPayment(order)) {
    location.replace(orderUrl(order.code));
    return;
  }
  const option = optionForOrder(order) || paymentOptions.find(item => item.id === order.payment_method);
  const method = option?.id;
  const note = method === 'card' ? 'Visa mẫu •••• 4242'
    : method === 'momo' ? 'Yêu cầu thanh toán ví MoMo mẫu'
      : 'Mã QR thử nghiệm · Nội dung: ' + order.code;
  page.innerHTML = heading('Thanh toán mô phỏng', 'Đơn hàng ' + order.code) + steps(2) + `
    <section class="cart-panel confirmation"><h2>${money(order.total)}</h2><p>${option?.icon || ''} ${esc(option?.name || paymentLabel(order.payment_method))}</p>
      <div class="pay-note payment-preview">
        ${method === 'bank_transfer' ? bankQrPreview : method === 'vnpay' ? '<div class="demo-qr"><b>QR MẪU VNPAY</b><small>Không dùng để quét</small></div>' : ''}
        <strong>${esc(note)}</strong><p>Chọn kết quả để thử quy trình. Giao dịch này không thu tiền thật.</p>
      </div>
      <p class="err" id="payment-error" role="alert"></p>
      <div class="account-actions"><button class="btn-primary" type="button" id="payment-ok">Mô phỏng thành công</button>
      <button class="btn-secondary" type="button" id="payment-fail">Mô phỏng thất bại</button>
      <a class="text-link" href="${orderUrl(order.code)}">Thanh toán sau</a></div></section>`;
  const buttons = [...page.querySelectorAll('#payment-ok, #payment-fail')];
  for (const [i, control] of buttons.entries()) control.onclick = async () => {
    buttons.forEach(button => { button.disabled = true; });
    try {
      const outcome = i === 0 ? 'success' : 'failure';
      await api('/orders/' + order.id + '/pay-simulate', 'POST', {outcome});
      if (outcome === 'success') {
        location.replace('/dat-hang/' + encodeURIComponent(order.code));
        return;
      }
      $('#payment-error').textContent = 'Thanh toán thất bại (mô phỏng). Bạn có thể thử lại.';
    } catch (error) { $('#payment-error').textContent = error.message; }
    buttons.forEach(button => { button.disabled = false; });
  };
}

async function confirmation(code) {
  if (!requireAccount()) return;
  const order = await findOrder(code);
  if (!order) return unavailableOrder();
  if (awaitingPayment(order)) {
    location.replace('/thanh-toan/' + encodeURIComponent(order.code));
    return;
  }
  if (['cancelling','cancelled','returned'].includes(order.status)) {
    location.replace(orderUrl(order.code));
    return;
  }
  page.innerHTML = heading('Đơn hàng đã được ghi nhận') + steps(3) + `
    <section class="surface confirmation"><p class="stock-label">${esc(label(order.status))}</p><h2>${esc(order.code)}</h2>
    <p>${esc(order.store_name)} · ${money(order.total)}</p>
    <p>${order.fulfillment === 'pickup' ? 'Nhận tại cửa hàng' : 'Giao tận nơi'} · ${esc(label(order.payment_status))}</p>
    <p>${esc(optionForOrder(order)?.name || paymentLabel(order.payment_method))}</p>
    <div class="account-actions"><a class="btn-primary" href="${orderUrl(order.code)}">Theo dõi đơn hàng</a><a class="btn-secondary" href="/tim-kiem">Tiếp tục mua sắm</a></div></section>`;
}

async function tracking() {
  page.innerHTML = heading('Tra cứu đơn hàng') + (user ? `<div class="surface order-page">
    <form id="tf"><label class="fl">Mã đơn hoặc số điện thoại<input id="tq" required maxlength="40" value="${esc(trackQuery)}"></label><button type="submit">Tra cứu</button></form>
    <div id="tracking-results"></div><a class="text-link" href="/tai-khoan/don-hang">Xem tất cả đơn hàng</a></div>`
    : empty('Đăng nhập để tra cứu đơn hàng của bạn.', loginUrl('/tra-cuu'), 'Đăng nhập'));
  if (!user) return;
  const form = $('#tf');
  async function searchOrders() {
    const normalizePhone = value => String(value).replace(/[^0-9]/g, '');
    const list = await loadOrders();
    const found = list.filter(o => o.code.toLowerCase() === trackQuery.toLowerCase() ||
      (/^[+0-9 ()-]{9,20}$/.test(trackQuery) && normalizePhone(o.phone) === normalizePhone(trackQuery)));
    $('#tracking-results').innerHTML = found.length
      ? found.map(order => customerOrderCard(order)).join('')
      : '<p class="empty-state">Không tìm thấy đơn phù hợp trong tài khoản của bạn.</p>';
  }
  form.onsubmit = event => {
    event.preventDefault();
    trackQuery = $('#tq').value.trim();
    if (trackQuery) searchOrders().catch(error => toast(error.message));
  };
  if (trackQuery) await searchOrders();
}

function promotions() {
  page.innerHTML = heading('Ưu đãi', storeName()) + `<div class="promo-grid">${onlinePromos().map(p => {
    const conditions = [
      p.min_age != null ? 'Từ ' + p.min_age + ' tuổi' : '', p.max_age != null ? 'Tối đa ' + p.max_age + ' tuổi' : '',
      ({male:'Nam',female:'Nữ',other:'Khác'})[p.gender], p.occupation
    ].filter(Boolean).join(' · ');
    return `<article class="surface promotion"><strong class="brand-name-tag">${esc(p.code)}</strong>
      <h2>${esc(p.name)}</h2><p>Giảm ${p.percent}% cho đơn từ ${money(p.min_total)}, tối đa ${money(p.max_discount)}.</p>
      ${conditions ? `<p class="summary-note">${esc(conditions)}</p>` : ''}
      <p class="summary-note">Hạn dùng ${esc(new Date(p.ends_at).toLocaleDateString('vi-VN'))}</p>
      <a class="btn-secondary" href="/gio-hang?voucher=${encodeURIComponent(p.code)}">Dùng mã trong giỏ hàng</a></article>`;
  }).join('') || empty('Cửa hàng này hiện chưa có ưu đãi.')}</div>`;
}

function requestOrder(type, order) {
  const title = type === 'cancel' ? 'Yêu cầu hủy đơn' : 'Yêu cầu trả hàng';
  const dialog = modal(title, `<form id="customer-order-request" class="customer-order-request-form">
    <p>Cửa hàng sẽ xem xét yêu cầu của bạn cho đơn ${esc(order.code)}.</p>
    ${field('reason', 'Lý do', '', 'text', 'maxlength="255"')}
    <p class="err" role="alert"></p><button type="submit">Gửi yêu cầu</button></form>`);
  const form = $('#customer-order-request', dialog);
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = $('button', form);
    submit.disabled = true;
    try {
      await api('/orders/' + order.id + '/requests', 'POST', {type, reason: form.elements.reason.value});
      dialog.close();
      if (route === '/tra-cuu') await tracking();
      else await orderPage(order.code);
      toast('Đã gửi yêu cầu cho cửa hàng.');
    } catch (error) { $('.err', form).textContent = error.message; }
    finally { submit.disabled = false; }
  };
}

async function handleAction({action, id}) {
  if (action === 'add') return addProduct(id);
  if (action === 'logout') {
    await api('/auth/logout', 'POST');
    location.replace('/');
    return;
  }
  if (['add-cart', 'minus', 'remove'].includes(action) && route === '/gio-hang' && user && cart[id]) {
    if (action === 'add-cart') addProduct(id);
    else {
      cart[id] -= 1;
      if (!cart[id] || action === 'remove') delete cart[id];
      saveCart();
    }
    renderCart(action, id);
    return;
  }
  if (action === 'remove-promo' && user) {
    sessionStorage.removeItem(promoKey());
    renderCart();
    $('#pc')?.focus();
    return;
  }
  const order = orderCache.find(item => String(item.id) === id);
  if (!order) return;
  if (action === 'pay-simulate') location.assign('/thanh-toan/' + encodeURIComponent(order.code));
  if (action === 'cancel' || action === 'return') requestOrder(action, order);
}

function resumeAdd() {
  if (!user) return;
  const pending = sessionStorage.getItem('pegasus_pending_product');
  sessionStorage.removeItem('pegasus_pending_product');
  if (!pending || !['/', '/index.html', '/index3.html', catalogUrl, '/gio-hang'].includes(route) && !route.startsWith('/san-pham/')) return;
  try {
    const intent = JSON.parse(pending);
    if (intent.store === store) addProduct(intent.id, intent.quantity || 1);
  } catch {}
}

/* ---------- Ô tìm kiếm: gợi ý khi gõ, Enter mở trang kết quả ---------- */
const qEl = $("#q"), sgEl = $("#sg");
let sgIdx = -1; // gợi ý đang chọn bằng phím mũi tên

function hideSuggest() {
  const box = $("#sg"), input = $("#q");
  box.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function renderSuggest() {
  const k = qEl.value.trim().toLowerCase();
  if (!k) { hideSuggest(); return; }
  const found = (data?.products || []).filter(p => matchesSearch(p, k));
  sgIdx = -1;

  sgEl.innerHTML = found.length ? `
    <div id="sg-list" role="listbox" aria-label="Gợi ý sản phẩm">
      ${found.slice(0, 6).map((p, i) => `
        <button type="button" class="sg-item" id="sg-${i}" role="option" aria-selected="false" tabindex="-1" data-id="${p.id}">
          <img src="${esc(image(p))}" alt="">
          <span class="sg-text"><b>${esc(p.name)}</b><small>${esc(p.category)} · ${esc(p.brand)}</small></span>
          <span class="item-price">${money(p.price)}</span>
        </button>`).join("")}
    </div>
    <button type="button" class="sg-all" tabindex="-1">Nhấn Enter để xem tất cả ${found.length} kết quả</button>
  ` : `<p class="mini-empty">Không tìm thấy sản phẩm phù hợp</p>`;

  sgEl.hidden = false;
  qEl.setAttribute("aria-expanded", "true");
  qEl.removeAttribute("aria-activedescendant");
  sgEl.querySelectorAll(".sg-item").forEach(b => b.onclick = () => pickSuggest(+b.dataset.id));
  const all = sgEl.querySelector(".sg-all");
  if (all) all.onclick = applySearch;
}

function pickSuggest(id) {
  qEl.blur();
  location.assign(productUrl(id));
}

/* Nhấn Enter: mở trang kết quả tìm kiếm */
function applySearch() {
  const q = qEl.value.trim();
  if (!q) return;
  qEl.blur();
  location.assign(catalogUrl + '?' + new URLSearchParams({q}));
}

qEl.form.onsubmit = event => { event.preventDefault(); applySearch(); };
qEl.oninput = renderSuggest;
qEl.onfocus = renderSuggest;
qEl.onkeydown = e => {
  if (e.isComposing) return; // đang gõ dấu tiếng Việt
  const items = sgEl.hidden ? [] : [...sgEl.querySelectorAll(".sg-item")];
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (sgEl.hidden) { renderSuggest(); return; }
    if (!items.length) return;
    const n = items.length + 1, step = e.key === "ArrowDown" ? 1 : -1;
    sgIdx = (sgIdx + 1 + step + n) % n - 1;
    items.forEach((b, i) => b.setAttribute("aria-selected", i === sgIdx));
    if (sgIdx < 0) qEl.removeAttribute("aria-activedescendant");
    else { qEl.setAttribute("aria-activedescendant", "sg-" + sgIdx); items[sgIdx].scrollIntoView({ block: "nearest" }); }
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (items[sgIdx]) pickSuggest(+items[sgIdx].dataset.id);
    else applySearch();
  } else if (e.key === "Escape" && !sgEl.hidden) {
    e.preventDefault();
    hideSuggest();
  }
};
sgEl.addEventListener("mousedown", e => e.preventDefault()); // bấm vào gợi ý không làm mất focus ô tìm kiếm
qEl.addEventListener("blur", hideSuggest);



function renderMini() {
  const ids = Object.keys(cart).filter(id => data?.products.some(p => String(p.id) === id));
  const count = ids.reduce((s, k) => s + cart[k], 0);
  const sub = ids.reduce((s, k) => s + data.products.find(p => String(p.id) === k).price * cart[k], 0);
  const mc = $("#mc");

  mc.innerHTML = ids.length ? `
    <div class="mini-title">Sản phẩm đã thêm (${count})</div>
    <ul class="mini-list">
      ${ids.map(k => {
        const p = data.products.find(x => String(x.id) === k);
        return `
          <li>
            <img src="${esc(image(p))}" alt="">
            <div>
              <b>${esc(p.name)}</b>
              <small>Số lượng: ${cart[k]}</small>
            </div>
            <span class="item-price">${money(p.price * cart[k])}</span>
          </li>`;
      }).join("")}
    </ul>
    <div class="summary-row"><span>Tạm tính</span><b>${money(sub)}</b></div>
    <div class="mini-actions">
      <button class="btn-secondary" id="mc-view">Xem chi tiết giỏ hàng</button>
      <button class="btn-primary" id="mc-pay">Thanh toán</button>
    </div>
  ` : `<p class="mini-empty">Giỏ hàng đang trống</p>`;

  if (ids.length) {
    $("#mc-view").onclick = () => location.assign('/gio-hang');
    $("#mc-pay").onclick = () => location.assign('/thanh-toan');
  }
}

let miniTimer;
function showMini() {
  clearTimeout(miniTimer);
  if (route === '/gio-hang' || route === '/thanh-toan') return;
  if ($("#mc").hidden) { renderMini(); $("#mc").hidden = false; }
}
function hideMini() {
  clearTimeout(miniTimer);
  $("#mc").hidden = true;
}

const cartWrap = $("#cw");
// Chỉ chuột mới có thao tác rê; trên màn hình cảm ứng, chạm vào nút sẽ mở giỏ đầy đủ
cartWrap.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") showMini(); });
cartWrap.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") miniTimer = setTimeout(hideMini, 200); });
// Người dùng bàn phím: Tab tới nút giỏ hàng cũng hiện bảng, Esc để đóng
cartWrap.addEventListener("focusin", e => { if (e.target.matches(":focus-visible")) showMini(); });
cartWrap.addEventListener("focusout", e => { if (!cartWrap.contains(e.relatedTarget) && !cartWrap.matches(":hover")) hideMini(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") hideMini(); });


const themeButton = $('#theme-btn');
function updateThemeButton() {
  const light = document.documentElement.dataset.theme === 'light';
  themeButton.setAttribute('aria-pressed', String(light));
  themeButton.setAttribute('aria-label', light ? 'Dùng giao diện tối' : 'Dùng giao diện sáng');
}
themeButton.onclick = () => {
  const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('v0theme', theme); } catch {}
  updateThemeButton();
};
updateThemeButton();

async function start() {
  $('#q').value = (params.get('q') || '').slice(0, 120);
  [user] = await Promise.all([api('/me'), loadCatalog()]);
  cart = loadCart();
  updateCount();
  if (user) $('#ub .btn-label').textContent = user.name.trim().split(/\s+/).pop();

  resumeAdd();
  if (/^\/(?:gio-hang|thanh-toan|dat-hang)(?:\/|$)/.test(route)) page.classList.add('cart-page');
  if (route === '/dang-nhap' || route === '/dang-ky') page.classList.add('auth-wrapper');
  if (route.startsWith('/tai-khoan')) page.classList.add('acct-wrapper');
  const tail = route.split('/').pop();
  switch (route) {
    case '/':
    case '/index.html':
    case '/index3.html': return home();
    case '/tim-kiem': return results();
    case '/gio-hang': return renderCart();
    case '/thanh-toan': return checkout();
    case '/tra-cuu': return tracking();
    case '/uu-dai': return promotions();
    case '/dang-nhap': return authentication(false);
    case '/dang-ky': return authentication(true);
    case '/tai-khoan':
    case '/tai-khoan/mat-khau':
    case '/tai-khoan/don-hang': return account();
    default:
      if (route.startsWith('/san-pham/')) return product(tail);
      if (route.startsWith('/don-hang/')) return orderPage(tail);
      if (route.startsWith('/dat-hang/')) return confirmation(tail);
      if (route.startsWith('/thanh-toan/')) return paymentPage(tail);
      page.innerHTML = heading('Không tìm thấy trang') + empty('Đường dẫn này không tồn tại.');
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) handleAction(button.dataset).catch(error => toast(error.message));
});
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
start().catch(() => {
  page.innerHTML = heading('Chưa tải được trang') + empty('Vui lòng thử lại.', location.pathname + location.search, 'Tải lại');
});
