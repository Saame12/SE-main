import 'dotenv/config';
import mysql from 'mysql2/promise';
export const config = {host:process.env.DB_HOST || '127.0.0.1',port:Number(process.env.DB_PORT || 3306),user:process.env.DB_USER || 'root',password:process.env.DB_PASSWORD || '',database:process.env.DB_NAME || 'pegasus_bew',decimalNumbers:true,dateStrings:true,charset:'utf8mb4',timezone:'+07:00'};
export const pool=mysql.createPool({...config,connectionLimit:10});
export async function tx(fn){const c=await pool.getConnection();try{await c.query("SET time_zone='+07:00'");await c.beginTransaction();const result=await fn(c);await c.commit();return result;}catch(e){await c.rollback();throw e;}finally{c.release();}}
export async function rows(sql,args=[],db=pool){if(db===pool){const c=await pool.getConnection();try{await c.query("SET time_zone='+07:00'");const [r]=await c.execute(sql,args);return r;}finally{c.release();}}const [r]=await db.execute(sql,args);return r;}
