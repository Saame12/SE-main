import {existsSync} from 'node:fs';
import PDFDocument from 'pdfkit';

const show=value=>value==null?'—':typeof value==='object'?JSON.stringify(value):String(value);
export function pdf(title,sections) {
  const font=[process.env.SMW_FONT_PATH,'C:/Windows/Fonts/arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(value=>value&&existsSync(value));
  if (!font) throw Object.assign(Error('Cấu hình SMW_FONT_PATH đến phông TTF tiếng Việt.'),{status:503});
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({margin:40,size:'A4',info:{Title:title}});
    const chunks=[];
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);
    doc.font(font);
    doc.fillColor('#321d5c').fontSize(19).text(title);
    doc.moveDown(.6);
    for (const [name,rows] of sections) {
      if (doc.y>doc.page.height-125) doc.addPage();
      doc.fillColor('#321d5c').fontSize(12).text(name);
      doc.moveDown(.3);
      for (const row of rows) {
        doc.fillColor('#221e2b').fontSize(9).text(row.map(show).join('  ·  '),{lineGap:2});
        doc.moveDown(.25);
      }
      doc.moveDown(.5);
    }
    doc.end();
  });
}
