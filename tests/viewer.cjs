const fs=require("fs"),vm=require("vm"),path=require("path");
const read=p=>fs.readFileSync(path.resolve(__dirname,'../',p),'utf8');
let time=0,frame;
const c=vm.createContext({window:{},localStorage:{getItem(){}},self:{},document:{hidden:false},performance:{now:()=>time},requestAnimationFrame:f=>{frame=f}});
vm.runInContext(read('workers/gcode-worker.js'),c);
vm.runInContext(read('js/viewer3d.js'),c);
const V=c.window.GcodeViewer3D;
const build=(text,perf=false)=>c.parseAndBuild3D(text,perf);
const head='M83\n;LAYER:0\nG0 X20 Y20 Z0.2\n';
const passes=[];let tests;
function test(id,expected,actual){tests.push({id,expected,actual,pass:JSON.stringify(expected)===JSON.stringify(actual)})}
function init(parsed){
 const v=Object.create(V.prototype),u={};
 for(const name of 'uHeadSeq uMaxVisLayer uExcludedCount uDoneLayer uDoneSeq uColorMode uIsPrinting'.split(' '))u[name]={};
 Object.assign(v,{headSegIdx:-1,headSegT:0,parsed,solidMat:{uniforms:u},ghostMat:{uniforms:u},excludedBuf:new Float32Array(64),ghostMesh:{},followLive:true,webglOk:true,nozzleGroup:{position:new c.THREE.Vector3()},nozzleTarget:new c.THREE.Vector3(),nozzleCurrent:new c.THREE.Vector3(),renderer:{render(){}},lastTick:time});
 v.sync=(x,layer,z=layer*0.2,y=20,name='')=>{time+=200;v.syncLiveState({isPrinting:true,layer,progress:50,curPosition:{x,y,z,valid:true},currentObject:name});return [v.activePrintLayer,v.headSegIdx,+u.uHeadSeq.value.toFixed(3)]};
 return v;
}
for(let i=1;i<=5;i++){
 tests=[];passes.push({i,tests});
 if(i===1){let fail='';try{new V({})}catch(e){fail=e.message}test('fallback without THREE','',fail);
 c.THREE=require('../vendor/three.min.js');}
 const n=[0,3,5,10,2,8][i],len=20+n;
 const parsed=build(head+'G1 X40 E1\n;LAYER:1\nG0 X70 Z0.4\nG1 X90 E1\nG1 X110 E1');
 const v=init(parsed);let hist=[v.sync(80,2),v.sync(len,2),v.sync(95,2)];
 test('L2 stays printed during return travel at Z0.4', [2,2,2],hist.map(r=>r[0]));passes.at(-1).history=hist;
 test('worker layer counts', [1,2,2],Array.from(parsed.segLayers));
 const w=init(build(head+'G1 X40 E1\nG1 X60 E1\nG1 X80 E1'));w.sync(55,1);test('same layer progress does not retract on travel',true,w.sync(len,1)[1]>=1);
 const z=init(parsed);z.sync(70,2);z.sync(90,2);z.lastTick=time;z.startLoop();let t=0,ts=time;
 while(z.nozzleCurrent.x<89&&t<400){t+=1000/[0,60,90,120,30,144][i];frame(ts+t)}
 passes.at(-1).ms95=t;
 const f=init(parsed);f.webglOk=false;const strokes=[];f.ctx2d={fillRect(){},strokeRect(){},stroke(){},beginPath(){},moveTo(){},lineTo(x,y){strokes.push([x,y])},arc(){},fill(){}};f.canvas2d={width:260,height:260};f.syncLiveState({isPrinting:true,layer:1,curPosition:{valid:true,x:30,y:20,z:.2}});test('2D all endpoint X',[60,110,130],strokes.map(q=>q[0]));test('2D nozzle visible',true,!!f.nozzleHasPos);
 if(i===1) continue;
 const g=build('M83\n; LAYER_CHANGE\nG0 X20 Y20 Z0.2\nG1 X40 E1\n; LAYER_CHANGE\nG0 Z0.4\nG1 X50 E1');test('spaced layer comments', [1,2],Array.from(g.segLayers));
 test('closed fine path retained',true,build(head+'G1 X20.1 E1\nG1 Y20.1 E1\nG1 X20 E1\nG1 Y20 E1',i%2===0).segCount>0);
 const p=build(head+'G1 X40 E1\nG1 X60 E1');const o=init(p);test('next segment not printed at prior endpoint',true,o.sync(40,1)[2]<1);
 const ab=init(build(head+'EXCLUDE_OBJECT_START NAME=A\nG1 X40 E1\nEXCLUDE_OBJECT_END\nG0 X20\nEXCLUDE_OBJECT_START NAME=B\nG1 X40 E1'));ab.sync(len,1,.2,20,'A');test('object changed at same coordinates',1,ab.sync(len,1,.2,20,'B')[1]);
 const cap=i%2===0?80000:240000;const big=build(head+'G1 X40 E1\nG1 X20 E1\n'.repeat(cap/2)+';LAYER:1\nG0 Z0.4\nG1 X45 E1',cap===80000);
 test('truncation flag',true,big.meta.truncated);test('outer wall after cap represented',2,big.segLayers.at(-1));
 const arc=build(head+'G3 X40 Y20 I10 J0 E1');test('arc end',[40,-20],[arc.segPos.at(-3),arc.segPos.at(-1)]);
 const lines=Array.from({length:n},(_,j)=>'G1 X'+(21+j)+' E1').join('\n');
 const simple=build(head+lines);test('count straight lines',n,simple.segCount);
 test('bounded geometry',true,simple.positions.every(Number.isFinite)&&simple.indices.every(a=>a<simple.positions.length/3));
 test('absolute equivalent',Array.from(simple.segPos),Array.from(build(head+'M82\n'+lines.split('\n').map((l,j)=>l.replace('E1','E'+(j+1))).join('\n')).segPos));
}
console.log(JSON.stringify(passes,null,2))

