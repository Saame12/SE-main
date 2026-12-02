// Minimal OOXML workbook writer. Numeric cells remain numeric in Excel.
const xml=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'})[c]);
const crc=buffer=>{let n=0xffffffff;for(const b of buffer){n^=b;for(let i=0;i<8;i++) n=n&1?(n>>>1)^0xedb88320:n>>>1;}return (n^0xffffffff)>>>0;};
function zip(files) {
  const parts=[],directory=[];let offset=0;
  for(const [name,value] of Object.entries(files)) {
    const filename=Buffer.from(name),data=Buffer.from(value),checksum=crc(data);
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt32LE(checksum,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(filename.length,26);
    parts.push(local,filename,data);
    const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(checksum,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(filename.length,28);central.writeUInt32LE(offset,42);
    directory.push(central,filename);offset+=local.length+filename.length+data.length;
  }
  const dir=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(files).length,8);end.writeUInt16LE(Object.keys(files).length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,dir,end]);
}
export function workbook(sheets) {
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const files={
    '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':`<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s,i)=>`<sheet name="${xml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}</Relationships>`
  };
  sheets.forEach((sheet,i)=>{
    const letter=index=>{let s='';for(let n=index+1;n;n=Math.floor((n-1)/26)) s=String.fromCharCode(65+(n-1)%26)+s;return s;};
    files[`xl/worksheets/sheet${i+1}.xml`]=`<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${Math.max(1,...sheet.rows.map(r=>r.length))}" width="28" customWidth="1"/></cols><sheetData>${sheet.rows.map((row,r)=>`<row r="${r+1}">${row.map((value,c)=>typeof value==='number'&&Number.isFinite(value)?`<c r="${letter(c)}${r+1}"><v>${value}</v></c>`:`<c r="${letter(c)}${r+1}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  });
  return zip(files);
}
export function reportRows(state,result,staff,kind) {
  if(kind==='inventory') return {title:'BÁO CÁO TỒN KHO',headers:['SKU','Sản phẩm','OnHand','Reserved','Blocked','Available'],rows:state.products.map(p=>[p.id,p.name,p.onHand,p.reserved,p.blocked,p.onHand-p.reserved-p.blocked])};
  if(kind==='staff') return {title:'KPI VÀ HOA HỒNG',headers:['Mã nhân sự','Họ tên','Doanh thu cá nhân (VND)','Mục tiêu (VND)','Hoàn thành (%)','Hoa hồng cơ sở (VND)','Hoa hồng được nhận (VND)','Doanh thu cửa hàng tính thưởng QLCH (VND)'],rows:staff.map(e=>[e.id,e.name,e.actual,e.target,Math.round(e.attained*10000)/100,e.base,e.commission,e.manager?e.storeRevenue:''])};
  return {title:'DOANH THU THUẦN',headers:['Chỉ tiêu','Giá trị'],rows:[['Doanh thu thuần (VND)',result.revenue],['Giá vốn (VND)',result.costComplete===false?'Chưa đủ dữ liệu':result.revenue-result.profit],['Lợi nhuận gộp (VND)',result.costComplete===false?'Chưa đủ dữ liệu':result.profit],['Đơn hoàn tất',result.count],['Doanh thu online (VND)',result.online],['Doanh thu tại quầy (VND)',result.revenue-result.online]]};
}
export function reportXLSX(state,result,staff,kind,month) {
  const data=reportRows(state,result,staff,kind);
  const sheets=[{name:'Thông tin',rows:[['Thuộc tính','Giá trị'],['Cửa hàng',state.store.name],['StoreID',state.store.id],['Báo cáo',data.title],['Kỳ',kind==='staff'?month:kind==='inventory'?'Tại thời điểm xuất':result.start+' đến trước '+result.end],['Múi giờ','Asia/Ho_Chi_Minh'],['Cơ sở doanh thu','Bill Finished sau giảm giá/hoàn tiền, không VAT/phí giao hàng']]},{name:'Tổng hợp',rows:[data.headers,...data.rows]}];
  if(kind==='revenue') {
    sheets.push({name:'Đơn nguồn',rows:[['Mã đơn','Khách hàng','Kênh','Ngày hoàn tất','Doanh thu thuần (VND)'],...result.orders.map(o=>[o.id,o.customer,o.channel,o.finished,o.total])]});
    sheets.push({name:'Theo thời gian',rows:[['Mốc thời gian','Doanh thu thuần (VND)'],...Object.entries(result.series)]});
  }
  return workbook(sheets);
}
