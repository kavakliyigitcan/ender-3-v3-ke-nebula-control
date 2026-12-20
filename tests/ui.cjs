const fs=require('fs'),vm=require('vm'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('index.html'), app=read('js/app.js'), css=read('css/style.css');
const results=[];
const test=(name,pass,evidence)=>results.push({name,pass,evidence});
const texts=[],listener={};
const ctx=new Proxy({fillText(t){texts.push(t)},createLinearGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})});
const canvas=()=>({style:{},getContext:()=>ctx,removeEventListener:(k,f)=>{if(listener[k]===f)delete listener[k]},addEventListener:(k,f)=>listener[k]=f});
const sb={window:{addEventListener(){},removeEventListener(){}},document:{createElement:canvas},localStorage:{getItem:()=> 'en'}};
vm.createContext(sb);
vm.runInContext(read('js/i18n.js'),sb);
vm.runInContext(read('js/charts.js'),sb);
const matches=(s,r)=>[...s.matchAll(r)].map(m=>m[1]);
const ids=matches(html,/\sid="([^"]+)"/g);
test('unique ids',new Set(ids).size===ids.length,ids.length);
const bad=matches(app,/\$\("([^"]+)"\)/g).filter(k=>!ids.includes(k)&&!app.includes('id="'+k+'"'));
test('literal selector refs',!bad.length,[...new Set(bad)]);
const keys=matches(html,/data-i18n="([^"]+)"/g).concat(matches(app,/window.t\("([^"]+)"\)/g));
for(let lang of ['tr','en']){
const missing=keys.filter(k=>!sb.window.I18N[lang][k]);test('dictionary '+lang,!missing.length,{keys:keys.length,missing})}
const vars=new Set(matches(css,/(--[\w-]+)\s*:/g));
const unknown=matches(css,/var\((--[\w-]+)\)/g).filter(k=>!vars.has(k));
test('CSS custom properties',!unknown.length,[...new Set(unknown)]);
const mk=()=>new sb.window.BedMeshView({appendChild(){}},{seamlessBg:true});
const mesh=mk(); const pts=[{x:0,y:0,z:0},{x:1,y:0,z:0.2},{x:0,y:1,z:0.4}];
texts.length=0;mesh.setMatrix({val:pts});
test('visible 2D fallback',mesh.canvas2d.style.display!=='none',{mode:mesh.mode,display:mesh.canvas2d.style.display});
test('no numerical label on missing probe point',texts.length<=pts.length,{samples:pts.length,texts:[...texts]});
mesh.setMode('2d');test('manual fallback visible',mesh.canvas2d.style.display==='block',mesh.canvas2d.style.display);
const nodes={};sb.$=k=>nodes[k]??={};sb.meshMini=mesh;sb.meshLarge=mk();
vm.runInContext(app.slice(app.indexOf('function updateMeshViews('),app.indexOf('function updateBulkBtn(')),sb);
sb.updateMeshViews({val:pts.concat({x:1,y:1,z:0.6})});const old=nodes['ms-range'].textContent;
sb.updateMeshViews(null);test('stats clear on null',nodes['ms-range'].textContent!==old,{old,after:nodes['ms-range'].textContent,grid:mesh.grid});
sb.updateMeshViews({val:[]});test('stats clear on empty',nodes['ms-range'].textContent!==old,nodes['ms-range'].textContent);
const temp=new sb.window.TempChart(canvas());texts.length=0;temp.update([]);test('EN chart empty',!texts.at(-1).includes('sıcaklık'),texts.at(-1));
temp.hoverX=100;temp.update([{t:Date.now()-3000,n:220},{t:Date.now(),n:221}]);test('EN tooltip',!texts.at(-1).includes('Tabla'),texts.slice(-2));
temp.destroy();test('detach hover events on destroy',!listener.mouseleave,Object.keys(listener));
console.log(JSON.stringify(results,null,2));

