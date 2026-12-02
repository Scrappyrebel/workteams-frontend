import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
const runtimeEntry=process.env.WORKTEAMS_BILLING_NATIVE_RUNTIME_MODULE;
if(!runtimeEntry)throw Error('Set WORKTEAMS_BILLING_NATIVE_RUNTIME_MODULE to an isolated embedded-postgres 17.12.0-beta.19 dist/index.js');
const runtimeURL=pathToFileURL(path.resolve(runtimeEntry));
const runtimePackage=JSON.parse(await fs.readFile(new URL('../package.json',runtimeURL),'utf8'));
assert.equal(runtimePackage.version,'17.12.0-beta.19','Use the reviewed native test runtime');
const {default:EmbeddedPostgres}=await import(runtimeURL.href);
const {default:getBinaries}=await import(new URL('./binary.js',runtimeURL).href);

const source=path.resolve(process.env.WORKTEAMS_BILLING_SOURCE_ROOT??process.cwd());
const root=await fs.mkdtemp(path.join(os.tmpdir(),"wt-billing-native-"));
const portProbe=createServer();await new Promise(resolve=>portProbe.listen(0,"127.0.0.1",resolve));
const port=portProbe.address().port;await new Promise(resolve=>portProbe.close(resolve));
const pg=new EmbeddedPostgres({databaseDir:path.join(root,"data"),user:"postgres",
 password:"synthetic-local-billing-only",port,persistent:false,
 createPostgresUser:false,autoRehydrateSymlinks:true,postgresFlags:["-h","127.0.0.1","-c","unix_socket_directories="],
 onLog(message){console.log(String(message));},onError(message){console.error(String(message));}});
const clients=[];let checks=0;
let server;
async function connect(database="wt_billing_test"){
 const client=pg.getPgClient(database,"127.0.0.1");await client.connect();clients.push(client);return client;
}

try{
 console.log("Initializing disposable native cluster");
 await pg.initialise();console.log("Starting loopback-only native cluster");
 const {postgres}=await getBinaries();
 server=spawn(postgres,["-D",path.join(root,"data"),"-p",String(port),"-h","127.0.0.1","-c","unix_socket_directories="],{stdio:["ignore","ignore","pipe"]});
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error("Native startup deadline")),10000);
  server.once("error",error=>{clearTimeout(timer);reject(error);});
  server.once("exit",code=>{clearTimeout(timer);reject(Error("Native server exited before ready: "+code));});
  server.stderr.on("data",chunk=>{if(String(chunk).includes("database system is ready to accept connections")){clearTimeout(timer);resolve();}});
 });
 const setup=await connect("postgres");
 await setup.query("create database wt_billing_test");
 const main=await connect();
 const info=(await main.query("select version(),current_database(),inet_server_addr() as address")).rows[0];
 assert.equal(info.current_database,"wt_billing_test");assert.equal(info.address,"127.0.0.1");
 console.log("Native loopback-only PostgreSQL:",info.version.split(" on ")[0]);
 const fresh=(await main.query("select current_user as actor,(select count(*)::int from pg_tables where schemaname='public') as tables,(select count(*)::int from pg_roles where rolname in ('anon','authenticated','service_role')) as roles")).rows[0];
 assert.equal(fresh.actor,'postgres');assert.equal(fresh.tables,0);assert.equal(fresh.roles,0);checks++;
 await main.query("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create table public.companies(id uuid primary key,name text not null)");
 for(const name of ['workteams-purchase-attempts-review-candidate.sql','workteams-plan-changes-review-candidate.sql'])
  await main.query(await fs.readFile(path.join(source,'docs/billing',name),'utf8'));
 const A="00000000-0000-4000-8000-000000000101",B="00000000-0000-4000-8000-000000000102";
 await main.query("insert into companies(id,name) values($1,'Synthetic race A'),($2,'Synthetic race B')",[A,B]);
 const one=await connect(),two=await connect();
 await two.query("set application_name='wt_billing_competitor'");
 const purchaseSQL="insert into workteams_purchase_attempts(company_id,tier,price_id,customer_id,trial_eligible) values($1,'plus','price_fixture','cus_fixture',false)";
 const planSQL="insert into workteams_plan_changes(company_id,customer_id,subscription_id,item_id,previous_price_id,target_price_id,target_tier) values($1,'cus_fixture','sub_fixture','si_fixture','price_old','price_new','plus')";
 async function race(sql,table){
  await one.query("begin; set local role service_role");
  await one.query(sql,[A]);
  await two.query("begin; set local role service_role; set local statement_timeout='5s'");
  const contender=two.query(sql,[A]).then(()=>({ok:true}),error=>({code:error.code}));
  let waiting=false;
  for(let i=0;i<30;i++){
   const row=(await main.query("select wait_event_type from pg_stat_activity where application_name='wt_billing_competitor' and pid<>pg_backend_pid()")).rows[0];
   if(row?.wait_event_type==="Lock"){waiting=true;break;}
   await new Promise(resolve=>setTimeout(resolve,20));
  }
  assert.equal(waiting,true,"second session must actually contend on the reservation");checks++;
  await main.query("set role service_role");await main.query(sql,[B]);await main.query("reset role");checks++;
  await one.query("commit");
  assert.deepEqual(await contender,{code:"23505"});await two.query("rollback");checks++;
  assert.equal((await main.query("select count(*)::int n from "+table+" where company_id=$1",[A])).rows[0].n,1);checks++;
  console.log("PASS real two-session reservation race:",table);
 }
 await race(purchaseSQL,"workteams_purchase_attempts");
 await race(planSQL,"workteams_plan_changes");
 for(const role of ["anon","authenticated"]){
  await main.query("set role "+role);
  for(const table of ["workteams_purchase_attempts","workteams_plan_changes"]){
   await assert.rejects(main.query("select * from "+table),e=>e.code==="42501");checks++;
   await assert.rejects(main.query("insert into "+table+" default values"),e=>e.code==="42501");checks++;
  }
  await main.query("reset role");
 }
 await main.query("reset role; set role service_role");
 await assert.rejects(main.query("delete from workteams_purchase_attempts"),e=>e.code==="42501");checks++;
 await assert.rejects(main.query("delete from workteams_plan_changes"),e=>e.code==="42501");checks++;
 await main.query("reset role");
 await assert.rejects(main.query("insert into workteams_plan_changes(company_id,customer_id,subscription_id,item_id,previous_price_id,target_price_id,target_tier) values($1,'cus','sub','si','same','same','plus')",[B]),e=>e.code==="23514");checks++;
 const C="00000000-0000-4000-8000-000000000103",D="00000000-0000-4000-8000-000000000104";
 await main.query("insert into companies(id,name) values($1,'Synthetic constraint C'),($2,'Synthetic constraint D')",[C,D]);
 await assert.rejects(main.query("insert into workteams_purchase_attempts(company_id,tier,price_id,customer_id,trial_eligible,completed_at) values($1,'plus','price','cus',true,now())",[C]),e=>e.code==="23514");checks++;
 for(const table of ["workteams_purchase_attempts","workteams_plan_changes"]){
  assert.equal((await main.query("select relrowsecurity from pg_class where oid=$1::regclass",[table])).rows[0].relrowsecurity,true);checks++;
 }
 await main.query("insert into workteams_purchase_attempts(company_id,tier,price_id,customer_id,trial_eligible,stripe_subscription_id,completed_at) values($1,'plus','price','cus',true,'sub_unique',now())",[C]);
 await assert.rejects(main.query("insert into workteams_purchase_attempts(company_id,tier,price_id,customer_id,trial_eligible,stripe_subscription_id,completed_at) values($1,'plus','price','cus',true,'sub_unique',now())",[D]),e=>e.code==="23505");checks++;
 const schemaHashes={};
 for(const name of ["workteams-purchase-attempts-review-candidate.sql","workteams-plan-changes-review-candidate.sql"])
  schemaHashes[name]=createHash("sha256").update(await fs.readFile(path.join(source,"docs/billing",name))).digest("hex");
 console.log("BILLING_NATIVE_ACCEPTANCE_PASS "+JSON.stringify({nativeChecks:checks,schemaHashes,
  scope:"fresh-schema role/constraint checks plus actual two-session purchase/plan contention; synthetic local data; no Stripe or hosted DB calls"}));
}finally{
 for(const client of clients.reverse())await client.end().catch(()=>{});
 if(server&&server.exitCode===null&&server.signalCode===null){const stopped=new Promise(resolve=>server.once("exit",resolve));server.kill("SIGINT");await stopped;}
 await pg.stop().catch(()=>{});
 await fs.rm(root,{recursive:true,force:true});
}
