// Optional isolated UI check. Run from the repository root with jsdom, TypeScript and React 19 available. Uses synthetic data.
const {JSDOM}=require('jsdom'),fs=require('fs'),ts=require('typescript'),assert=require('node:assert');
global.window=new JSDOM('<div id="app"></div>',{url:'https://example.test'}).window;global.document=window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
const React=require('react'),{act}=React,root=require('react-dom/client').createRoot(document.querySelector('#app'));
let fail=true,company={id:'one',tier:'pro'},member={role:'owner'};
const rows=[{id:'1',client_name:'Ada',status:'draft',locations:{name:'North'}},{id:'2',client_name:'Bob',status:'signed',locations:{name:'South'}}];
const sb={from(table){let chain={select(){return chain},eq(){return chain},order(){return Promise.resolve({data:table==='contracts'?rows:[],error:fail?{}:null})}};return chain}};
function loadForms(){const out={};new Function('exports',ts.transpileModule(fs.readFileSync('lib/documents/starters.js','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(out);return out.STARTER_FORMS}
function load(p){let out={};new Function('exports','require',ts.transpileModule(fs.readFileSync(p,'utf8'),{fileName:'test.tsx',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText)(out,x=>x.startsWith('react')?require(x):x==='next/link'?{default:'a'}:{STARTER_FORMS:loadForms(),categoryLabel:x=>x,isManagerRole:()=>false,filterDocuments:()=>[],DOCUMENT_CATEGORIES:[],supabase:()=>sb,useCompany:()=>({company,member,loading:false}),canUseWithRole:()=>true});return out.default}
const find=s=>document.querySelector(s),body=()=>document.body.textContent;
async function type(x){let e=find('input[type=search]');await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(e,x);e.dispatchEvent(new window.Event('input',{bubbles:true}))})}
(async()=>{
let C=load('app/app/[companyId]/contracts/page.js');
await act(async()=>root.render(React.createElement(C)));assert.match(body(),/could not load/);assert.doesNotMatch(body(),/No contracts yet/);
fail=false;await act(async()=>find('button').click());assert.match(body(),/2 of 2/);await type('north ada');assert.match(body(),/1 of 2/);
company={...company,id:'two'};await act(async()=>root.render(React.createElement(C)));assert.equal(find('input[type=search]').value,'');
fail=true;C=load('app/app/[companyId]/documents/page.js');await act(async()=>root.render(React.createElement(C)));assert.match(body(),/could not be loaded/);await type('renewal deadline');assert.match(body(),/Contract Renewal Review/);assert.doesNotMatch(body(),/Incident Report/);fail=false;await act(async()=>find('[role=alert] button').click());assert.doesNotMatch(body(),/could not be loaded/);
console.log('Contract and document checks passed');
})().catch(e=>{console.error(e.message);process.exitCode=1})
