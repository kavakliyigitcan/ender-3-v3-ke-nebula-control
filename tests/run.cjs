const {execFileSync}=require("node:child_process");
const path=require("node:path");
for(const [suite,expected] of Object.entries({app:18,ui:13,viewer:66,sync:4})){
 const rows=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,suite+".cjs")],{encoding:"utf8"}));
 const tests=suite==="viewer"?rows.flatMap(row=>row.tests):rows;
 const failed=tests.filter(t=>t.pass!==true);
 console.log(suite,tests.length-failed.length,"/",expected);
 if(failed.length || tests.length!==expected){console.error(failed);process.exitCode=1;}
}
