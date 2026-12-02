import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
import { businessDate } from './data-model.mjs';

const money=n=>n==null?'Chưa đủ giá vốn':new Intl.NumberFormat('vi-VN').format(n)+' VND';
const shortDate=s=>s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
export function revenuePDF(store,report) {
  const font=[process.env.SMW_FONT_PATH,'C:/Windows/Fonts/arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(p=>p&&existsSync(p));
  if (!font) throw Object.assign(new Error('Chưa tìm thấy phông tiếng Việt. Cấu hình SMW_FONT_PATH đến tệp TTF.'),{status:503});
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:44,info:{Title:'Báo cáo doanh thu '+store.name}});
    const chunks=[];
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
    doc.font(font);
    const text=(value,size=10,color='#182236')=>doc.fontSize(size).fillColor(color).text(value,44,doc.y,{width:507});
    const last=new Date(report.end+'T00:00:00Z'); last.setUTCDate(last.getUTCDate()-1);
    text('PEGASUS · BÁO CÁO DOANH THU',19); doc.moveDown(.5);
    text(store.name+' · '+store.id,12);
    text(({day:'Ngày',month:'Tháng',quarter:'Quý',year:'Năm'})[report.period]+' · '+shortDate(report.start)+' – '+shortDate(last.toISOString().slice(0,10)));
    text('Xuất lúc: '+new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}).format(new Date()),9,'#5b687e');
    doc.moveDown();
    for (const [label,value] of [['Doanh thu',money(report.revenue)],['Lợi nhuận gộp',money(report.profit)],['Đơn hoàn tất',report.count],['Doanh thu online',money(report.online)],['Doanh thu tại quầy',money(report.revenue-report.online)]]) text(label+': '+value,12);
    doc.moveDown();
    text('Bill Finished sau giảm giá/hoàn tiền, không gồm VAT/phí giao hàng. Giờ Việt Nam.',9,'#5b687e');
    text('Lợi nhuận gộp = doanh thu trừ giá vốn; chưa trừ chi phí vận hành.',9,'#5b687e');
    doc.moveDown();
    text('PHÂN BỔ DOANH THU TRONG KỲ',12); doc.moveDown(.5);
    const points=[];
    if (report.period==='day') for(let i=0;i<24;i++) points.push([String(i).padStart(2,'0'),i+'h']);
    else for(const cursor=new Date(report.start+'T00:00:00Z');cursor<new Date(report.end+'T00:00:00Z');) {
      const iso=cursor.toISOString();
      points.push([report.period==='month'?iso.slice(0,10):iso.slice(0,7),report.period==='month'?iso.slice(8,10):'T'+(cursor.getUTCMonth()+1)]);
      if(report.period==='month') cursor.setUTCDate(cursor.getUTCDate()+1); else cursor.setUTCMonth(cursor.getUTCMonth()+1);
    }
    const top=Math.max(1,...points.map(([key])=>report.series[key]||0));
    const y=doc.y, width=505/points.length;
    points.forEach(([key,label],i)=>{
      const h=(report.series[key]||0)/top*95;
      doc.fillColor('#be7b25').rect(46+i*width,y+100-h,Math.max(2,width-4),h).fill();
      if(i%Math.ceil(points.length/12)===0) doc.fontSize(8).fillColor('#5b687e').text(label,46+i*width,y+106,{width:width+8,lineBreak:false});
    });
    doc.y=y+132;
    if(!report.count) text('Không có doanh thu trong kỳ đã chọn.',10);
    if(report.quarters.length) {
      text('CÁC QUÝ / '+report.start.slice(0,4),12);
      for(const q of report.quarters) text('Quý '+q.quarter+': '+money(q.revenue)+' · '+q.count+' đơn',10);
    }
    doc.addPage(); text('CHI TIẾT DOANH THU',15); doc.moveDown();
    for(const [key,label] of points) text(label+' · '+key+': '+money(report.series[key]||0),10);
    doc.moveDown(); text('ĐƠN HÀNG HOÀN TẤT TRONG KỲ',12); doc.moveDown(.5);
    if(!report.orders.length) text('Không có đơn hàng.');
    for(const order of report.orders) text(order.id+' · '+shortDate(businessDate(order.finished))+' · '+(order.channel==='online'?'Online':'Tại quầy')+' · '+money(order.total));
    doc.end();
  });
}

export function tablePDF(store,title,headers,rows,caption) {
  const font=[process.env.SMW_FONT_PATH,'C:/Windows/Fonts/arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(p=>p&&existsSync(p));
  if(!font) throw Object.assign(new Error('Cần cấu hình phông tiếng Việt SMW_FONT_PATH.'),{status:503});
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:44}),chunks=[];
    doc.on('data',c=>chunks.push(c));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
    doc.font(font).fontSize(18).text(title).moveDown(.5);
    doc.fontSize(11).text(store.name+' · '+store.id).text(caption).moveDown();
    if(!rows.length) doc.text('Không có dữ liệu.');
    for(const row of rows) {
      const content=row.map((v,i)=>headers[i]+': '+(typeof v==='number'?new Intl.NumberFormat('vi-VN').format(v):v)).join('\n');
      const height=doc.fontSize(10).heightOfString(content,{width:507})+16;
      if(doc.y+height>790) doc.addPage();
      doc.text(content,{width:507}).moveDown();
    }
    doc.end();
  });
}
