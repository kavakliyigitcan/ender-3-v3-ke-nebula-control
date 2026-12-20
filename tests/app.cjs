const fs=require('fs'), vm=require('vm'),path=require('path')
const src=n=>fs.readFileSync(path.join(__dirname,'../js/',n+'.js'),'utf8')
const out=[]
function check(id,pass,observed){out.push({id,pass,observed})}
function env(){
 const nodes={},sent=[],workers=[],storage={},timers=[],noop=()=>{}
 const el=()=>({textContent:'',children:[],value:'',style:{},dataset:{},set innerHTML(v){this.html=v;this.children=[]},get innerHTML(){return this.html},appendChild(x){this.children.push(x)},addEventListener:noop,classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},querySelectorAll:()=>[],remove:noop})
 const $=id=>nodes[id]??=el()
 const c=vm.createContext({URL,document:{getElementById:$,body:el(),documentElement:el(),createElement:el,querySelectorAll:()=>[],addEventListener:noop},localStorage:{setItem:(k,v)=>storage[k]=v,getItem:k=>storage[k]||null,removeItem:k=>delete storage[k]},location:{hostname:'alpha.test'},t:x=>x, addEventListener(k,f){if(k==='DOMContentLoaded') c.init=f},setTimeout:(f,ms)=>timers.push({f,ms}),clearTimeout:noop,setInterval:noop,clearInterval:noop,TempChart:class{update(){}},BedMeshView:class{},WebSocket:class{constructor(url){this.url=url;this.readyState=0}send(s){sent.push([this.url,JSON.parse(s)])}close(){this.readyState=3}},Worker:class{postMessage(d){this.d=d;workers.push(this)}terminate(){this.terminated=true}done(){this.onmessage({data:{id:this.d.id,type:'done',data:{meta:{totalLayers:3},segCount:1,name:this.d.text||this.d.url}}})}}})
 c.window=c
 vm.runInContext(src('api'),c);vm.runInContext(src('viewer3d'),c)
 vm.runInContext(src('charts'),c); const meshProto=c.BedMeshView.prototype;c.BedMeshView=class{constructor(){return c.mesh=Object.assign(Object.create(meshProto),{disposeMeshes:noop})}};c.TempChart=class{update(){}};const proto=c.GcodeViewer3D.prototype
 const viewer=Object.assign(Object.create(proto),{reqId:0,clearModel(){this.parsed=null},syncLiveState(s){this.last=s},render2D:noop})
 c.GcodeViewer3D=class{constructor(){return viewer}}
 vm.runInContext(src('app').replace('const api = new window.NebulaAPI();','const api = window.api = new window.NebulaAPI(); window.h={loadLocalGcodeFile,loadGcodeIntoViewer,closePreview,fetchSysMetrics,pollEsp32Ai,system:()=>activeView="system",metrics:()=>sysMetrics,selected:()=>selectedFiles,preview:()=>previewingOtherFile};'),c)
 c.init()
 const open=()=>{c.api.ws.readyState=1;c.api.ws.onopen()}
 open()
 return {c,api:c.api,h:c.h,$,sent,viewer,workers,storage,open,timers}
}
async function run(){
 {const {api,open,$,storage}=env()
 api.merge({state:1,nozzleTemp:211,printProgress:72,curPosition:'X:3 Y:2 Z:4',hostname:'Alpha'})
 const old=api.ws,cb=old.onmessage
 api.setHost('beta.test');open()
 check('A01 host isolation',!api.state.curPosition.valid && !api.state.nozzleTemp,[$('val-nozzle').textContent,$('pos-x').textContent,$('prog-pct').textContent,$('top-device-name').textContent])
 cb({data:'{"nozzleTemp":250}'})
 check('C01 stale socket ignored',api.state.nozzleTemp!==250,api.state.nozzleTemp)
 check('C02 host persistence',storage.nc_printer_ip==='beta.test',storage.nc_printer_ip)}
 for(const state of [1,5]){const {api,$,sent}=env()
 $('btn-power').onclick();api.merge({state});$('modal-actions').children[0].onclick()
 check('A02 confirmation after state '+state,sent.length===0,sent)
 $('btn-power').onclick();check('C03 power locked '+state,$('modal-actions').children.length===1,$('modal-actions').children.length)}
 {const {api,$,sent}=env();$('btn-auto-level').onclick();api.disconnect();$('modal-actions').children.at(-1)?.onclick()
 const msg=$('toast-stack').children.at(-1)?.textContent
 check('A03 disconnected calibration feedback',!msg?.includes('başlatıldı'),[sent,msg])}
 {const {viewer,h,workers,$}=env();let resolve
 const slow=h.loadLocalGcodeFile({name:'old',text:()=>new Promise(r=>resolve=r)})
 const fast=h.loadLocalGcodeFile({name:'new',text:async()=>'new'})
 await new Promise(setImmediate);workers.at(-1).done();await fast
 resolve('old');await new Promise(setImmediate);workers.at(-1).done();await slow
 check('A04 delayed local file replaces model',viewer.parsed.name==='new',[$('job-name').textContent,viewer.parsed.name])}
 {const {viewer,h,workers,api}=env();api.merge({state:1,printFileName:'live',layer:2});workers[0].done();await new Promise(setImmediate)
 const p=h.loadGcodeIntoViewer('bad',true);workers[1].onerror({message:'fake'});await p
 api.merge({layer:3});check('A05 preview error blocks sync',viewer.last.layer===3,[h.preview(),viewer.last.layer,api.state.layer])}
 {const {api,h,$,sent,timers,open}=env()
 for (let i=0;i<3;i++)h.selected().add('/test/'+i)
 $('btn-files-bulk-del').onclick();$('modal-actions').children.at(-1)?.onclick()
 api.setHost('beta.test');open()
 for(let i=0;i<3;i++){timers.find(t=>t.ms===120&&!t.used&&(t.used=true))?.f();await new Promise(setImmediate)}
 check('A06 bulk queue host affinity',sent.every(([url])=>url.includes('alpha.test')),sent)
 const msg=$('toast-stack').children.at(-1)?.textContent
 check('A07 no delete ack',!msg?.includes('silindi'),msg)}
 {const {api,c,h,open}=env();h.system();let resolve
 c.fetch=()=>new Promise(r=>resolve=r);const p=h.fetchSysMetrics();api.setHost('beta.test');open()
 resolve({ok:true,json:async()=>({sn:'alpha'})});await p;check('A08 stale metrics',h.metrics()?.sn!=='alpha',[api.host,h.metrics()?.sn])}
 {const {api}=env();api.merge({state:1,layer:52});api.merge({state:'4',layer:0});check('A09 string state reset',!api.state.lastValidLayer,[api.state.state,api.state.lastValidLayer])}
 {const {api,$,c}=env();api.merge({probedMatrix:{val:[{x:0,y:0,z:-1},{x:1,y:0,z:0},{x:0,y:1,z:1},{x:1,y:1,z:0}]}})
 check("C04 valid mesh",$("ms-range").textContent==="2.00 mm",$("ms-range").textContent)
 api.merge({probedMatrix:null});check("X01 mesh cleared stats",!$("ms-range").textContent.includes("2.00"),[c.mesh.grid,$("ms-range").textContent,$("mesh-large-stats").innerHTML])}
 {const {api,$,sent}=env()
 api.merge({retGcodeFileInfo:"/test:abc:10:0.2:9:1:;/test:def:10:0.2:9:1:;"})
 $("file-search").value="abc";$("file-search").oninput();$("btn-files-select-all").onclick()
 $("file-search").value="def";$("file-search").oninput();$("btn-files-bulk-del").onclick();$("modal-actions").children.at(-1)?.onclick()
 check("X02 hidden selection",!sent.length,sent)}
 {const {api,viewer,c}=env(); delete viewer.syncLiveState;c.performance=performance
 Object.assign(viewer,{webglOk:true,nozzleGroup:{},nozzleHasPos:true,nozzleTarget:{set(){}},headSegIdx:-1,parsed:{meta:{totalLayers:2},segCount:2,segLayers:[1,2],segPos:[10,.2,-10,20,.2,-10,10,.4,-20,20,.4,-20],layerBounds:[0,0,0,1,1,2]}})
 const seq=[];for (const y of [20,10,20]){api.merge({state:1,layer:2,curPosition:'X:15 Y:'+y+' Z:0.4'});seq.push(viewer.activePrintLayer)}
 check('X03 layer cross-check',seq.every(l=>l===2),seq)}
 console.log(JSON.stringify(out,null,2))
}
run()



