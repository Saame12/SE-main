import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View} from 'react-native';
import {SafeAreaProvider,SafeAreaView} from 'react-native-safe-area-context';
import {cartLines,isShort,money,normalized,paymentLabels,promoError,promoNeedsCheck,statusLabels,totals,validateSale} from './domain.mjs';
import {createLive} from './data.mjs';

const serverUrl = (process.env.EXPO_PUBLIC_SMA_API_URL || '').trim().replace(/\/+$/,'');
const photos = {cpu:require('../assets/cpu.png'),vga:require('../assets/vga.png'),ram:require('../assets/ram.png'),ssd:require('../assets/ssd.png')};
const categories = {VGA:'Card đồ họa',Mainboard:'Bo mạch chủ',SSD:'Lưu trữ'};
const tabs = [['home','Tổng quan','⌂'],['pos','Bán hàng','+'],['stock','Tồn kho','▦'],['orders','Đơn hàng','≡'],['profile','Cá nhân','○']];
const visits = {home:'Tổng quan',pos:'Bán tại quầy',stock:'Tồn kho cửa hàng',orders:'Đơn được giao',profile:'Hồ sơ cá nhân',promos:'Ưu đãi tại quầy',checkout:'Xác nhận đơn',receipt:'Đơn đã tạo'};
const emptyForm = {customer_name:'',phone:'',payment_method:'cash',simulation:'',dob:'',gender:'',occupation:'',school:'',member_tier:'',eligibility_confirmed:false};
const branch = snapshot=>String(snapshot.store.name).replace(/^V0 TECH\b/i,'Pegasus');
const labelDate = value=>value?new Date(value.includes('T')?value:value.replace(' ','T')).toLocaleDateString('vi-VN'):'';
const unitsIn = cart=>Object.values(cart).reduce((sum,n)=>sum+n,0);

function Button({label,onPress,variant='primary',disabled=false}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({pressed})=>[styles.button,styles[variant],(pressed||disabled)&&styles.dim]}>
    <Text style={[styles.buttonText,variant==='primary'&&styles.white]}>{label}</Text>
  </Pressable>;
}
function Input({label,...props}) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor="#726984" style={styles.input} {...props}/></View>;
}
function Pill({children,tone='purple'}) {
  return <Text style={[styles.pill,styles[tone+'Pill']]}>{children}</Text>;
}
function Panel({children}) { return <View style={styles.panel}>{children}</View>; }
function Section({title,children}) {
  return <View style={styles.section}><Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>{children}</View>;
}
function Empty({children}) { return <Text style={styles.empty}>{children}</Text>; }

function ProductList({items,cart,onChange,readOnly}) {
  const [query,setQuery] = useState('');
  const [category,setCategory] = useState('');
  const [details,setDetails] = useState(null);
  const terms = normalized(query).split(/\s+/).filter(Boolean);
  const shown = items.filter(p=>(!category || category===p.category) &&
    terms.every(term=>normalized([p.name,p.sku,p.brand,p.category,categories[p.category]].join(' ')).includes(term)));
  return <>
    <Input label="Tìm sản phẩm" placeholder="Tên, mã SKU hoặc thương hiệu" value={query} onChangeText={setQuery} autoCapitalize="none"/>
    <View style={styles.chips}>{['',...new Set(items.map(p=>p.category))].map(key=>
      <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:category===key}} onPress={()=>setCategory(key)} style={[styles.chip,category===key&&styles.selectedChip]}>
        <Text style={styles.chipText}>{categories[key] || key || 'Tất cả'}</Text>
      </Pressable>)}</View>
    {shown.map(p=>{
      const count = cart[p.id] || 0;
      const asset = photos[p.photo || ({CPU:'cpu',VGA:'vga',RAM:'ram',SSD:'ssd'})[p.category]];
      return <Panel key={p.id}>
        <Pressable accessibilityRole="button" accessibilityState={{expanded:details===p.id}} accessibilityLabel={'Thông tin '+p.name}
          onPress={()=>setDetails(details===p.id?null:p.id)} style={styles.row}>
          {asset ? <Image source={asset} style={styles.productImage}/> : <View style={styles.productPlaceholder}><Text style={styles.brandText}>SKU</Text></View>}
          <View style={styles.flex}><Text style={styles.itemName}>{p.name}</Text><Text style={styles.caption}>{p.sku} · {p.brand}</Text>
            <Text style={styles.price}>{money(p.price)}</Text></View>
        </Pressable>
        <View style={styles.between}>
          <Pill tone={Number(p.quantity)>0?'green':'red'}>{Number(p.quantity)>0?'Khả dụng '+p.quantity:'Tạm hết hàng'}</Pill>
          {!readOnly && (count===0
            ? <Button variant="secondary" label="Thêm" disabled={Number(p.quantity)<=0} onPress={()=>onChange(p.id,1)}/>
            : <View style={styles.row}><Button variant="secondary" label="−" onPress={()=>onChange(p.id,-1)}/>
              <Text style={styles.itemName}>{count}</Text><Button variant="secondary" label="+" disabled={count>=Math.min(Number(p.quantity),100)} onPress={()=>onChange(p.id,1)}/></View>)}
        </View>
        {details===p.id && <Text style={styles.caption}>{p.specs || 'Chưa có thông số kỹ thuật.'}</Text>}
      </Panel>;
    })}
    {!shown.length && <Empty>Không tìm thấy sản phẩm phù hợp.</Empty>}
  </>;
}

function Promotion({promo}) {
  const condition = [promo.min_age!=null?'Từ '+promo.min_age+' tuổi':'',promo.max_age!=null?'Tối đa '+promo.max_age+' tuổi':'',
    ({male:'Nam',female:'Nữ',other:'Khác'})[promo.gender],promo.occupation,promo.school,promo.member_tier].filter(Boolean).join(' · ');
  return <>
    <View style={styles.between}><Pill>{promo.code}</Pill><Text style={styles.price}>−{promo.percent}%</Text></View>
    <Text style={styles.itemName}>{promo.name}</Text>
    <Text style={styles.caption}>Đơn từ {money(promo.min_total)} · Giảm tối đa {money(promo.max_discount)}</Text>
    {Boolean(condition)&&<Text style={styles.caption}>{condition} · Đối chiếu thủ công tại quầy</Text>}
  </>;
}

function OrderCard({order}) {
  return <Panel>
    <View style={styles.between}><Text style={styles.itemName}>{order.code}</Text><Pill tone={order.status==='completed'?'green':order.status==='cancelled'?'red':'purple'}>{statusLabels[order.status] || order.status}</Pill></View>
    <Text style={styles.caption}>{order.channel==='offline'?'Tại quầy':'Online'} · {labelDate(order.created_at)} · {order.customer_name}</Text>
    {(order.items || []).map((line,i)=><Text style={styles.caption} key={i}>{line.quantity} × {line.name}</Text>)}
    <View style={styles.between}><Text style={styles.caption}>{paymentLabels[order.payment_method] || order.payment_method}</Text><Text style={styles.price}>{money(order.total)}</Text></View>
  </Panel>;
}

function Orders({orders}) {
  const [filter,setFilter] = useState('all');
  const [query,setQuery] = useState('');
  const list = orders.filter(o=>(filter==='all'||o.channel===filter)&&normalized(o.code+' '+o.customer_name).includes(normalized(query)));
  return <>
    <Input label="Tìm đơn hàng" placeholder="Mã đơn hoặc tên khách" value={query} onChangeText={setQuery}/>
    <View style={styles.chips}>{[['all','Tất cả'],['offline','Tại quầy'],['online','Online']].map(([key,name])=>
      <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:filter===key}} onPress={()=>setFilter(key)} style={[styles.chip,filter===key&&styles.selectedChip]}><Text style={styles.chipText}>{name}</Text></Pressable>)}</View>
    <Text style={styles.caption}>Quản lý cửa hàng ghi nhận đã nhận hàng và hoàn tất đơn.</Text>
    {list.map(o=><OrderCard key={o.id} order={o}/>)}
    {!list.length && <Empty>Chưa có đơn phù hợp.</Empty>}
  </>;
}

function KPI({row}) {
  if (!row) return <Empty>Chưa có dữ liệu KPI tháng này.</Empty>;
  const percent = Math.round((Number(row.ratio) || 0)*100);
  return <>
    <View style={styles.between}><Text style={styles.itemName}>{money(row.actual || 0)} / {money(row.target || 0)}</Text><Pill>{percent}%</Pill></View>
    <View accessibilityLabel={'Đạt '+percent+' phần trăm KPI'} style={styles.track}><View style={[styles.trackFill,{width:Math.max(0,Math.min(100,percent))+'%'}]}/></View>
    <View style={styles.between}><Text style={styles.caption}>Hoa hồng cá nhân</Text><Text style={styles.price}>{money(row.commission)}</Text></View>
  </>;
}

function Checkout({snapshot,cart,form,setForm,promoCode,setPromoCode,onQuantity,onSubmit,busy,quote}) {
  const lines = cartLines(cart,snapshot.products);
  const promo = snapshot.promotions.find(p=>p.code===promoCode);
  const amount = quote?.total!=null?quote:totals(lines,null);
  const issue = promoError(promo,form,amount.subtotal);
  function edit(key,value) {
    setForm(previous=>({...previous,[key]:value,
      ...(['dob','gender','occupation','school','member_tier'].includes(key)?{eligibility_confirmed:false}:{}),
      ...(key==='payment_method'?{simulation:''}:{})}));
  }
  function choosePromo(code) {
    if (code === promoCode) return;
    setPromoCode(code);
    setForm(previous=>({...previous,eligibility_confirmed:false,dob:'',gender:'',occupation:''}));
  }
  return <>
    <Section title="Sản phẩm">
      {lines.map(l=><Panel key={l.id}><Text style={styles.itemName}>{l.product?.name || 'SKU không khả dụng'}</Text>
        <View style={styles.between}><Text style={styles.price}>{money(l.product?.price)}</Text>
          <View style={styles.row}><Button variant="secondary" label="−" onPress={()=>onQuantity(l.id,-1)} disabled={busy}/>
            <Text style={styles.itemName}>{l.quantity}</Text><Button variant="secondary" label="+" disabled={busy||l.quantity>=Math.min(100,Number(l.product?.quantity || 0))} onPress={()=>onQuantity(l.id,1)}/></View></View></Panel>)}
      {!lines.length&&<Empty>Chưa thêm sản phẩm.</Empty>}
      {isShort(lines)&&<Text style={styles.error}>Tồn khả dụng đã thay đổi. Giảm số lượng hoặc chọn SKU khác.</Text>}
    </Section>
    <Section title="Thông tin khách tại quầy"><Panel>
      <Input label="Tên khách hàng" value={form.customer_name} onChangeText={v=>edit('customer_name',v)} maxLength={120}/>
      <Input label="Số điện thoại" value={form.phone} onChangeText={v=>edit('phone',v)} keyboardType="phone-pad" maxLength={20}/>
    </Panel></Section>
    <Section title="Khuyến mãi"><Panel><Text style={styles.caption}>Máy chủ tự xét ưu đãi doanh nghiệp trước cửa hàng. Mã chọn chỉ là yêu cầu xét điều kiện; tổng tiền theo báo giá chung.</Text>
      <Button variant={promo?'secondary':'primary'} label="Không chọn mã riêng" onPress={()=>choosePromo('')}/>
      {snapshot.promotions.map(p=><Pressable key={p.code} accessibilityRole="button" accessibilityState={{selected:p.code===promoCode}}
        onPress={()=>choosePromo(p.code)} style={[styles.promoOption,p.code===promoCode&&styles.selectedChip]}><Promotion promo={p}/></Pressable>)}
      {snapshot.promotions.some(p=>p.min_age!=null||p.max_age!=null) ? <Input label="Ngày sinh (YYYY-MM-DD)" value={form.dob} onChangeText={v=>edit('dob',v)} maxLength={10}/> : null}
      {snapshot.promotions.some(p=>Boolean(p.gender)) && <View style={styles.chips}>{[['male','Nam'],['female','Nữ'],['other','Khác']].map(([value,label])=>
        <Button key={value} variant={form.gender===value?'primary':'secondary'} label={label} onPress={()=>edit('gender',value)}/>)}</View>}
      {snapshot.promotions.some(p=>Boolean(p.occupation)) && <Input label="Nghề nghiệp" value={form.occupation} onChangeText={v=>edit('occupation',v)} maxLength={80}/>}
      {snapshot.promotions.some(p=>Boolean(p.school)) && <Input label="Tên trường" value={form.school} onChangeText={v=>edit('school',v)} maxLength={160}/>}
      {snapshot.promotions.some(p=>Boolean(p.member_tier)) && <Input label="Hạng thành viên" value={form.member_tier} onChangeText={v=>edit('member_tier',v)} maxLength={20}/>}
      {snapshot.promotions.some(promoNeedsCheck) && <Button variant={form.eligibility_confirmed?'primary':'secondary'}
        label={form.eligibility_confirmed?'Đã đối chiếu điều kiện ✓':'Xác nhận đã đối chiếu điều kiện'}
        onPress={()=>edit('eligibility_confirmed',!form.eligibility_confirmed)}/>}
      {Boolean(issue)&&<Text style={styles.error}>{issue}</Text>}
    </Panel></Section>
    <Section title="Thanh toán"><Panel>
      {Object.entries(paymentLabels).map(([key,value])=><Button key={key} variant={form.payment_method===key?'primary':'secondary'} label={value} onPress={()=>edit('payment_method',key)}/>)}
      {form.payment_method!=='cash' && <>
        <Text style={styles.caption}>Chọn kết quả mô phỏng cho giao dịch tại quầy.</Text>
        <View style={styles.chips}><Button variant={form.simulation==='success'?'primary':'secondary'} label="Thành công" onPress={()=>edit('simulation','success')}/>
          <Button variant={form.simulation==='failure'?'primary':'secondary'} label="Thất bại" onPress={()=>edit('simulation','failure')}/></View>
        {form.simulation==='failure' && <Text style={styles.error}>Thanh toán mô phỏng thất bại. Đơn chưa được tạo.</Text>}
      </>}
    </Panel></Section>
    <Panel>
      <View style={styles.between}><Text style={styles.caption}>Tạm tính</Text><Text>{money(amount.subtotal)}</Text></View>
      <View style={styles.between}><Text style={styles.caption}>Giảm giá theo máy chủ</Text><Text>{money(amount.discount)}</Text></View>
      <View style={styles.between}><Text style={styles.itemName}>Tổng theo báo giá</Text><Text style={styles.price}>{money(amount.total)}</Text></View>
      {quote?.pending&&<Text style={styles.caption}>Đang lấy báo giá mới…</Text>}{quote?.error&&<Text style={styles.error}>{quote.error}</Text>}{quote?.promotions?.map(p=><Text key={p.code} style={styles.caption}>{p.code}: −{money(p.amount)}</Text>)}
      <Button label={busy?'Đang xác nhận…':'Xác nhận đơn tại quầy'} disabled={busy||!lines.length||isShort(lines)||quote?.total==null||quote?.pending||Boolean(quote?.error)} onPress={onSubmit}/>
    </Panel>
  </>;
}

function Workspace() {
  const [adapter] = useState(()=>serverUrl?createLive(serverUrl):null);
  const [snapshot,setSnapshot] = useState(null);
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [screen,setScreen] = useState('home');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [cart,setCart] = useState({});
  const [form,setForm] = useState(emptyForm);
  const [promoCode,setPromoCode] = useState('');
  const [quote,setQuote] = useState(null);
  const [receipt,setReceipt] = useState(null);
  const inFlight = useRef(false);
  const scroll = useRef(null);
  const count = unitsIn(cart);
  const subpage = ['checkout','receipt','promos'].includes(screen);

  function navigate(next) {
    setScreen(next);
    setError('');
    scroll.current?.scrollTo({y:0,animated:false});
  }
  useEffect(()=>{
    const listener = BackHandler.addEventListener('hardwareBackPress',()=>{
      if (!snapshot || screen==='home') return false;
      if (!inFlight.current) navigate(screen==='checkout'?'pos':screen==='receipt'?'orders':'home');
      return true;
    });
    return ()=>listener.remove();
  },[screen,snapshot]);

  async function action(work) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await work(); }
    catch (failure) {
      if (failure.status===401 && snapshot) {
        clear();
        setError('Phiên đã hết hạn. Vui lòng đăng nhập lại.');
      } else setError(failure.message);
    } finally { inFlight.current = false; setBusy(false); }
  }
  function clear() {
    setSnapshot(null);setCart({});setForm(emptyForm);setPromoCode('');setReceipt(null);
    setPassword('');navigate('home');
  }
  function signIn(userEmail,userPassword) {
    return action(async()=>{
      await adapter.login(userEmail,userPassword);
      const data = await adapter.load();
      setSnapshot(data);setPassword('');navigate('home');
    });
  }
  function changeQuantity(id,by) {
    setCart(previous=>{
      const next = (previous[id] || 0)+by;
      const available = Number(snapshot.products.find(p=>Number(p.id)===Number(id))?.quantity || 0);
      if (by>0 && (next>Math.min(100,available) || (!previous[id] && Object.keys(previous).length>=30))) return previous;
      const result = {...previous};
      if (next>0) result[id]=next;
      else delete result[id];
      return result;
    });
  }
  useEffect(()=>{
    let cancelled=false;
    if(screen!=='checkout'||!Object.keys(cart).length||!adapter){setQuote(null);return;}
    setQuote({pending:true});
    const timer=setTimeout(()=>adapter.quote({cart,form,promoCode}).then(value=>{if(!cancelled)setQuote(value);}).catch(error=>{if(!cancelled)setQuote({error:error.message});}),300);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[screen,cart,form,promoCode]);
  function submit() {
    return action(async()=>{
      const lines = cartLines(cart,snapshot.products);
      const promo = snapshot.promotions.find(p=>p.code===promoCode);
      const problem = promoCode&&!promo ? 'Ưu đãi đã thay đổi. Chọn lại mã.' : validateSale(lines,promo,form);
      if (problem) throw Error(problem);
      if(quote?.total==null||quote.pending||quote.error)throw Error('Chờ báo giá hợp lệ trước khi xác nhận.');
      let result;
      try { result = await adapter.submit({cart,form,promoCode,expectedTotal:quote.total}); }
      catch (failure) {
        if (failure.status===409) {
          const refreshed = await adapter.load().catch(()=>null);
          if (refreshed) setSnapshot(refreshed);
        }
        throw failure;
      }
      setReceipt(result);setCart({});setForm(emptyForm);setPromoCode('');navigate('receipt');
      const refreshed = await adapter.load().catch(()=>null);
      if (refreshed) setSnapshot(refreshed);
      else setError('Đơn đã ghi nhận. Kéo xuống ở danh sách đơn để cập nhật dữ liệu.');
    });
  }

  const refresh = ()=>action(async()=>setSnapshot(await adapter.load()));
  const dayMonth = snapshot?.commission?.[0];
  const errorNote = error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null;
  if (!snapshot) return <SafeAreaView style={styles.safe}>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.loginScroll}>
        <View style={styles.loginHero}>
          <View style={styles.logo}><Text style={styles.logoText}>P</Text></View>
          <Text style={styles.heroSub}>PEGASUS</Text><Text style={styles.heroTitle}>Ứng dụng nhân viên</Text>
          <Text style={styles.heroSub}>Bán tại quầy, tra cứu tồn kho và theo dõi KPI cá nhân.</Text>
        </View>
        <Panel>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Đăng nhập nhân viên</Text>
          <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address"/>
          <Input label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password"/>
          {errorNote}
          <Button label={busy?'Đang đăng nhập…':'Đăng nhập'} disabled={!adapter||busy||!email.trim()||!password} onPress={()=>signIn(email,password)}/>
          {!serverUrl && <Text style={styles.error}>Cần cấu hình EXPO_PUBLIC_SMA_API_URL để kết nối máy chủ.</Text>}
        </Panel>
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;

  let content;
  if (screen==='home') content = <>
    <View style={styles.hero}>
      <Text style={styles.heroSub}>{branch(snapshot)}</Text>
      <Text style={styles.heroTitle}>Chào, {snapshot.staff.name.split(' ').at(-1)}</Text>
      <Text style={styles.heroSub}>{snapshot.staff.position || 'Nhân viên bán hàng'}</Text>
    </View>
    <View style={styles.quick}>
      <Button label="Tạo đơn tại quầy" onPress={()=>navigate('pos')}/>
      <Button label="Xem ưu đãi" variant="secondary" onPress={()=>navigate('promos')}/>
    </View>
    <Section title="KPI tháng này"><Panel><KPI row={dayMonth}/></Panel></Section>
    <Section title="Đơn được giao gần đây">
      {snapshot.orders.slice(0,2).map(o=><OrderCard key={o.id} order={o}/>)}
      {!snapshot.orders.length && <Empty>Chưa có đơn được giao.</Empty>}
      <Button label="Xem danh sách đơn" variant="secondary" onPress={()=>navigate('orders')}/>
    </Section>
  </>;
  if (screen==='pos'||screen==='stock') content = <ProductList key={screen} items={snapshot.products} cart={cart} onChange={changeQuantity} readOnly={screen==='stock'}/>;
  if (screen==='orders') content = <Orders orders={snapshot.orders}/>;
  if (screen==='promos') content = <>
    {snapshot.promotions.map(p=><Panel key={p.code}><Promotion promo={p}/></Panel>)}
    {!snapshot.promotions.length&&<Empty>Cửa hàng chưa có khuyến mãi tại quầy.</Empty>}
  </>;
  if (screen==='checkout') content = <Checkout {...{snapshot,cart,form,setForm,promoCode,setPromoCode,busy,quote}} onQuantity={changeQuantity} onSubmit={submit}/>;
  if (screen==='profile') content = <>
    <Panel><Text style={styles.sectionTitle}>{snapshot.staff.name}</Text><Text style={styles.caption}>{snapshot.staff.position}</Text>
      <Text style={styles.itemName}>{branch(snapshot)}</Text><Text style={styles.caption}>{snapshot.staff.email}</Text></Panel>
    <Section title="KPI và hoa hồng tháng này"><Panel><KPI row={dayMonth}/>
      {dayMonth&&<Text style={styles.caption}>Đơn hoàn tất {dayMonth.orders_count} · Doanh thu {money(dayMonth.revenue)}</Text>}</Panel>
      <Text style={styles.caption}>KPI tính theo sản phẩm bán trong các đơn đã hoàn tất.</Text></Section>
    <Button label="Đăng xuất" variant="secondary" disabled={busy} onPress={()=>action(async()=>{try{await adapter.logout();}finally{clear();}})}/>
  </>;
  if (screen==='receipt'&&receipt) content = <Panel>
    <Pill tone="green">Đã xác nhận</Pill><Text style={styles.sectionTitle}>{receipt.code}</Text>
    <Text style={styles.price}>{money(receipt.total)}</Text><Text style={styles.caption}>Đơn tại quầy đã được ghi nhận và chuyển sang danh sách đơn được giao.</Text>
    <Button label="Xem danh sách đơn" onPress={()=>navigate('orders')}/><Button variant="secondary" label="Tạo đơn mới" onPress={()=>navigate('pos')}/>
  </Panel>;

  return <SafeAreaView style={styles.safe}>
    <View style={styles.top}><View style={[styles.row,styles.flex]}>{subpage&&<Button label="←" variant="secondary" disabled={busy} onPress={()=>navigate(screen==='checkout'?'pos':screen==='receipt'?'orders':'home')}/>}
      <View style={styles.flex}><Text numberOfLines={1} style={styles.brandText}>{branch(snapshot)}</Text>
        <Text accessibilityRole="header" style={styles.screenTitle}>{visits[screen]}</Text></View></View>
    </View>
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
        refreshControl={!subpage?<RefreshControl refreshing={busy} onRefresh={refresh} tintColor="#613fd5"/>:undefined}>
        {screen!=='checkout' ? errorNote : null}{busy&&subpage&&<ActivityIndicator color="#613fd5"/>}{content}
        {screen==='checkout' ? errorNote : null}
      </ScrollView>
    </KeyboardAvoidingView>
    {screen==='pos'&&count>0&&<View style={styles.cartBar}>
      <View style={styles.flex}><Text style={styles.itemName}>{count} sản phẩm</Text><Text style={styles.caption}>{money(totals(cartLines(cart,snapshot.products)).subtotal)}</Text></View>
      <Button label="Kiểm tra đơn →" onPress={()=>navigate('checkout')}/>
    </View>}
    {!subpage&&<View style={styles.nav}>{tabs.map(([key,label,glyph])=>
      <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:screen===key}} onPress={()=>navigate(key)}
        style={[styles.tab,screen===key&&styles.tabActive]}>
        <Text style={[styles.tabGlyph,screen===key&&styles.tabInk]}>{glyph}</Text>
        <Text numberOfLines={1} style={[styles.tabLabel,screen===key&&styles.tabInk]}>{label}</Text>
      </Pressable>)}</View>}
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><StatusBar barStyle="dark-content"/><Workspace/></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:'#f6f4fa'},flex:{flex:1},
  content:{padding:16,gap:12,paddingBottom:24,width:'100%',maxWidth:690,alignSelf:'center'},
  loginScroll:{padding:19,gap:14,paddingTop:46,width:'100%',maxWidth:530,alignSelf:'center'},
  hero:{backgroundColor:'#241b3e',padding:19,borderRadius:19,gap:5},
  loginHero:{backgroundColor:'#241b3e',padding:23,borderRadius:20,gap:9},
  logo:{height:49,width:49,borderRadius:15,backgroundColor:'#704be5',justifyContent:'center',alignItems:'center',marginBottom:3},
  logoText:{color:'white',fontSize:29,fontStyle:'italic',fontWeight:'900'},
  heroTitle:{color:'#fff',fontSize:30,fontWeight:'900',letterSpacing:-.8},
  heroSub:{color:'#e4d8fa',fontWeight:'700',lineHeight:21},
  top:{minHeight:69,paddingHorizontal:15,paddingVertical:10,backgroundColor:'#fff',borderBottomWidth:1,borderColor:'#e6dff1',alignItems:'center',flexDirection:'row',justifyContent:'space-between',gap:8},
  screenTitle:{fontSize:21,color:'#1e1930',fontWeight:'850'},
  brandText:{color:'#6746bf',fontSize:12,fontWeight:'800',letterSpacing:.5},
  row:{flexDirection:'row',alignItems:'center',gap:8,flexShrink:1},
  between:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
  panel:{padding:12,backgroundColor:'#fff',borderWidth:1,borderColor:'#e8e0f0',borderRadius:14,gap:9},
  section:{gap:8},sectionTitle:{fontSize:19,color:'#1f1731',fontWeight:'850'},
  quick:{flexDirection:'row',gap:8,flexWrap:'wrap'},
  caption:{fontSize:13,lineHeight:18,color:'#615970'},itemName:{fontWeight:'800',color:'#211930',fontSize:15,flexShrink:1},
  price:{color:'#5635b4',fontSize:16,fontWeight:'850'},empty:{padding:14,color:'#615970',textAlign:'center'},
  pill:{borderRadius:7,overflow:'hidden',paddingHorizontal:7,paddingVertical:3,fontSize:11,fontWeight:'800',alignSelf:'flex-start'},
  purplePill:{backgroundColor:'#eee7fb',color:'#52349b'},greenPill:{backgroundColor:'#e5f6eb',color:'#176147'},redPill:{backgroundColor:'#fae7ed',color:'#9d2c50'},
  button:{borderRadius:9,paddingHorizontal:10,paddingVertical:8,minHeight:44,alignItems:'center',justifyContent:'center'},
  primary:{backgroundColor:'#603bd2'},secondary:{backgroundColor:'#f0eafa'},
  buttonText:{color:'#4d309b',fontWeight:'800',fontSize:13,textAlign:'center'},white:{color:'#fff'},dim:{opacity:.56},
  field:{gap:4},fieldLabel:{color:'#373047',fontWeight:'750',fontSize:13},
  input:{minHeight:45,borderWidth:1,borderColor:'#ddd3ea',borderRadius:9,backgroundColor:'#fff',paddingHorizontal:10,paddingVertical:7,color:'#211930',fontSize:15},
  chips:{flexDirection:'row',gap:6,flexWrap:'wrap'},chip:{borderRadius:8,borderWidth:1,borderColor:'#dfd6eb',backgroundColor:'#fff',paddingHorizontal:10,paddingVertical:8},
  selectedChip:{backgroundColor:'#ede4fd',borderColor:'#bcacf3'},chipText:{color:'#4c366e',fontSize:13,fontWeight:'750'},
  productImage:{width:69,height:69,borderRadius:9,resizeMode:'contain',backgroundColor:'#eeeaf2'},
  productPlaceholder:{width:69,height:69,borderRadius:9,backgroundColor:'#f1eafa',justifyContent:'center',alignItems:'center'},
  promoOption:{borderWidth:1,borderColor:'#e6e0ed',borderRadius:10,padding:9,gap:5},
  track:{height:8,borderRadius:5,backgroundColor:'#ece7f7',overflow:'hidden'},trackFill:{height:'100%',backgroundColor:'#704be5'},
  error:{color:'#9b254b',backgroundColor:'#fceaf1',padding:9,borderRadius:8,fontWeight:'650'},
  cartBar:{padding:10,backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e8e0f0',flexDirection:'row',alignItems:'center',gap:8},
  nav:{flexDirection:'row',backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e8e0f0',justifyContent:'space-evenly',padding:4,gap:2},
  tab:{flex:1,minHeight:47,alignItems:'center',justifyContent:'center',borderRadius:9},tabActive:{backgroundColor:'#efe8fc'},
  tabGlyph:{fontSize:20,fontWeight:'800',color:'#62556f',lineHeight:23},tabLabel:{fontSize:10,fontWeight:'720',color:'#62556f'},tabInk:{color:'#542db7'}
});
