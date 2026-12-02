export function createLive(url) {
  let token;
  async function request(path, method='GET', body) {
    let response;
    try {
      response = await fetch(url+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),
        ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    } catch { throw Error('Không kết nối được máy chủ SMA. Kiểm tra địa chỉ và mạng Wi-Fi.'); }
    const data = await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || 'Không thể xử lý yêu cầu.'),{status:response.status});
    return data;
  }
  return {
    async login(email,password) { const result = await request('/login','POST',{email,password}); token = result.token; },
    async logout() { try { await request('/logout','POST'); } finally { token = undefined; } },
    async load() { return request('/workspace'); },
    async quote({cart,form,promoCode}) {
      return request('/quote','POST',{...form,promo_code:promoCode,items:Object.entries(cart).map(([id,quantity])=>({product_id:Number(id),quantity}))});
    },
    async submit({cart,form,promoCode,expectedTotal}) {
      const {simulation,...values} = form;
      return request('/orders','POST',{...values,promo_code:promoCode,expected_total:expectedTotal,
        items:Object.entries(cart).map(([id,quantity])=>({product_id:Number(id),quantity})),simulation});
    }
  };
}
