import {readFile} from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {config} from '../backend/db.js';
import {migrate} from '../backend/migrations.js';
const dbName=config.database;
if(!/^[a-zA-Z0-9_]+$/.test(dbName))throw Error('DB_NAME không hợp lệ');
const db=await mysql.createConnection({...config,database:undefined,multipleStatements:true});
try{
 await db.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
 await db.query(`USE \`${dbName}\``);
 await db.query(await readFile(new URL('../database/schema.sql',import.meta.url),'utf8'));
 await migrate(db);
 await db.query(await readFile(new URL('../database/warehouse.sql',import.meta.url),'utf8'));
} finally{await db.end();}
