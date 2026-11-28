import {cpSync, existsSync, readFileSync, renameSync, rmSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, join} from "node:path";
import {spawn, spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const root=dirname(dirname(fileURLToPath(import.meta.url)));
const require=createRequire(import.meta.url);
const vitePackage=dirname(require.resolve("vite/package.json"));
const viteCli=join(vitePackage,"bin","vite.js");
if(!existsSync(viteCli))throw new Error(`Vite CLI was not found at ${viteCli}.`);
const [command="build",...args]=process.argv.slice(2);
const runVite=()=>spawnSync(process.execPath,[viteCli,command,...args],{cwd:root,stdio:"inherit"});

if(process.platform!=="win32"){
 const result=runVite();
 if(result.error)throw result.error;
 process.exitCode=result.status??1;
}else{
 const rollupPackage=require.resolve("rollup/package.json",{paths:[vitePackage]});
 const rollupDirectory=dirname(rollupPackage);
 const wasmPackage=require.resolve("@rollup/wasm-node/package.json");
 const wasmDirectory=dirname(wasmPackage);
 const rollupVersion=JSON.parse(readFileSync(rollupPackage,"utf8")).version;
 const wasmVersion=JSON.parse(readFileSync(wasmPackage,"utf8")).version;

 if(rollupVersion!==wasmVersion){
  throw new Error(`Rollup WASM ${wasmVersion} must match Vite's Rollup ${rollupVersion}.`);
 }
 if(!existsSync(rollupDirectory)||!existsSync(wasmDirectory)){
  throw new Error("Vite's Rollup or its matching WASM package is missing. Run npm install first.");
 }

 const backup=`${rollupDirectory}.native-${process.pid}`;
 if(existsSync(backup))throw new Error(`Refusing to overwrite existing temporary Rollup backup: ${backup}`);
 renameSync(rollupDirectory,backup);
 let buildResult;
 try{
  cpSync(wasmDirectory,rollupDirectory,{recursive:true});
  const child=spawn(process.execPath,[viteCli,command,...args],{cwd:root,stdio:"inherit"});
  const stopChild=signal=>{if(!child.killed)child.kill(signal)};
  const onInterrupt=()=>stopChild("SIGINT");
  const onTerminate=()=>stopChild("SIGTERM");
  process.on("SIGINT",onInterrupt);
  process.on("SIGTERM",onTerminate);
  try{
   buildResult=await new Promise((resolve,reject)=>{
    child.once("error",reject);
    child.once("exit",(code,signal)=>resolve({status:code??(signal?1:0)}));
   });
  }finally{
   process.removeListener("SIGINT",onInterrupt);
   process.removeListener("SIGTERM",onTerminate);
  }
 }finally{
  rmSync(rollupDirectory,{recursive:true,force:true});
  renameSync(backup,rollupDirectory);
 }
 process.exitCode=buildResult.status??1;
}
